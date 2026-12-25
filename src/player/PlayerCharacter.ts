import * as THREE from 'three';
import type { PlayerAnimState } from '../types/game';

/**
 * Properly proportioned, articulated 1.75 m tall humanoid 3D player character.
 * Bottom-center pivot sits strictly at y = 0 (soles of shoes) so character feet
 * always rest flush on terrain with zero floating.
 *
 * Designed as a clean, replaceable rig ready for future GLTF/FBX avatars.
 */
export class PlayerCharacter {
  public readonly root: THREE.Group;

  private readonly bodyTilt: THREE.Group;
  private readonly torso: THREE.Group;
  private readonly headGroup: THREE.Group;
  private readonly leftArmPivot: THREE.Group;
  private readonly rightArmPivot: THREE.Group;
  private readonly leftForearmPivot: THREE.Group;
  private readonly rightForearmPivot: THREE.Group;
  private readonly leftLegPivot: THREE.Group;
  private readonly rightLegPivot: THREE.Group;
  private readonly leftShinPivot: THREE.Group;
  private readonly rightShinPivot: THREE.Group;

  private readonly materials: THREE.Material[] = [];
  private readonly geometries: THREE.BufferGeometry[] = [];
  private animPhase = 0;
  private landSquash = 0;
  private prevState: PlayerAnimState = 'idle';

  constructor() {
    this.root = new THREE.Group();
    this.root.name = 'player_character_rig';

    const mkMat = (color: number, roughness = 0.72, metalness = 0.05) => {
      const m = new THREE.MeshStandardMaterial({ color, roughness, metalness });
      this.materials.push(m);
      return m;
    };
    const mkMesh = (geo: THREE.BufferGeometry, mat: THREE.Material, castShadow = true) => {
      this.geometries.push(geo);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.castShadow = castShadow;
      mesh.receiveShadow = true;
      return mesh;
    };

    const skinMat = mkMat(0xc99c7c, 0.78, 0.02);
    const shirtMat = mkMat(0x2f5a75, 0.82, 0.04); // muted coastal slate-blue field shirt
    const pantsMat = mkMat(0x3a3f46, 0.88, 0.02); // dark utility trousers
    const shoeMat = mkMat(0x25282c, 0.55, 0.08);
    const packMat = mkMat(0x8c6d46, 0.86, 0.03); // canvas exploration daypack
    const hairMat = mkMat(0x1f1b18, 0.85, 0.04);
    const beltMat = mkMat(0x4a3b2c, 0.50, 0.15);

    this.bodyTilt = new THREE.Group();
    this.root.add(this.bodyTilt);

    // Hips anchored at 0.90 m (total height ~1.75 m)
    const hipGeo = new THREE.BoxGeometry(0.28, 0.14, 0.18);
    const hips = mkMesh(hipGeo, pantsMat);
    hips.position.y = 0.90;
    this.bodyTilt.add(hips);

    const belt = mkMesh(new THREE.BoxGeometry(0.295, 0.045, 0.195), beltMat);
    belt.position.y = 0.96;
    this.bodyTilt.add(belt);

    // Torso pivot
    this.torso = new THREE.Group();
    this.torso.position.y = 0.97;
    this.bodyTilt.add(this.torso);

    const chest = mkMesh(new THREE.BoxGeometry(0.32, 0.44, 0.20), shirtMat);
    chest.position.y = 0.22;
    this.torso.add(chest);

    const collar = mkMesh(new THREE.CylinderGeometry(0.085, 0.105, 0.05, 10), shirtMat);
    collar.position.y = 0.455;
    this.torso.add(collar);

    // Subtle field daypack (accent silhouette distinguishing forward/back clearly)
    const pack = mkMesh(new THREE.BoxGeometry(0.23, 0.31, 0.11), packMat);
    pack.position.set(0, 0.23, 0.15);
    this.torso.add(pack);

    // Head & Neck
    this.headGroup = new THREE.Group();
    this.headGroup.position.y = 0.46;
    this.torso.add(this.headGroup);

    const neck = mkMesh(new THREE.CylinderGeometry(0.058, 0.068, 0.09, 10), skinMat);
    neck.position.y = 0.045;
    this.headGroup.add(neck);

    const head = mkMesh(new THREE.SphereGeometry(0.115, 14, 12), skinMat);
    head.scale.set(0.95, 1.08, 0.98);
    head.position.y = 0.19;
    this.headGroup.add(head);

    const hair = mkMesh(new THREE.SphereGeometry(0.118, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.58), hairMat);
    hair.position.set(0, 0.20, 0.01);
    hair.rotation.x = 0.18;
    this.headGroup.add(hair);

    // Arms (Left/Right shoulder pivots)
    const makeArm = (side: -1 | 1) => {
      const shoulder = new THREE.Group();
      shoulder.position.set(side * 0.21, 0.40, 0);
      this.torso.add(shoulder);

      const upper = mkMesh(new THREE.CapsuleGeometry(0.05, 0.21, 4, 8), shirtMat);
      upper.position.y = -0.14;
      shoulder.add(upper);

      const forearmPivot = new THREE.Group();
      forearmPivot.position.y = -0.28;
      shoulder.add(forearmPivot);

      const lower = mkMesh(new THREE.CapsuleGeometry(0.042, 0.20, 4, 8), skinMat);
      lower.position.y = -0.12;
      forearmPivot.add(lower);

      const hand = mkMesh(new THREE.BoxGeometry(0.06, 0.075, 0.05), skinMat);
      hand.position.y = -0.255;
      forearmPivot.add(hand);

      return { shoulder, forearmPivot };
    };

    const lArm = makeArm(-1);
    const rArm = makeArm(1);
    this.leftArmPivot = lArm.shoulder;
    this.leftForearmPivot = lArm.forearmPivot;
    this.rightArmPivot = rArm.shoulder;
    this.rightForearmPivot = rArm.forearmPivot;

    // Legs (anchored at hip height 0.86 m; foot bottom strictly at y = 0.0 m)
    const makeLeg = (side: -1 | 1) => {
      const hip = new THREE.Group();
      hip.position.set(side * 0.095, 0.86, 0);
      this.bodyTilt.add(hip);

      const thigh = mkMesh(new THREE.CapsuleGeometry(0.066, 0.30, 4, 8), pantsMat);
      thigh.position.y = -0.20;
      hip.add(thigh);

      const shinPivot = new THREE.Group();
      shinPivot.position.y = -0.42;
      hip.add(shinPivot);

      const shin = mkMesh(new THREE.CapsuleGeometry(0.054, 0.28, 4, 8), pantsMat);
      shin.position.y = -0.19;
      shinPivot.add(shin);

      // Shoe sole bottom sits cleanly at y = -0.44 relative to knee => 0.86 - 0.42 - 0.44 = 0.00 m!
      const shoe = mkMesh(new THREE.BoxGeometry(0.098, 0.08, 0.22), shoeMat);
      shoe.position.set(0, -0.40, -0.045);
      shinPivot.add(shoe);

      return { hip, shinPivot };
    };

    const lLeg = makeLeg(-1);
    const rLeg = makeLeg(1);
    this.leftLegPivot = lLeg.hip;
    this.leftShinPivot = lLeg.shinPivot;
    this.rightLegPivot = rLeg.hip;
    this.rightShinPivot = rLeg.shinPivot;
  }

  public updateAnimation(dt: number, state: PlayerAnimState, speedMs: number, turnRate: number): void {
    if (state === 'land' && this.prevState !== 'land') {
      this.landSquash = 1.0;
    }
    this.prevState = state;
    this.landSquash = Math.max(0, this.landSquash - dt * 5.0);

    const k = Math.min(1, dt * 12);

    if (state === 'idle') {
      this.animPhase += dt * 1.9;
      const breath = Math.sin(this.animPhase);
      this.bodyTilt.position.y = THREE.MathUtils.lerp(this.bodyTilt.position.y, -this.landSquash * 0.09, k);
      this.bodyTilt.rotation.x = THREE.MathUtils.lerp(this.bodyTilt.rotation.x, 0, k);
      this.bodyTilt.rotation.z = THREE.MathUtils.lerp(this.bodyTilt.rotation.z, THREE.MathUtils.clamp(-turnRate * 0.05, -0.12, 0.12), k);
      this.torso.position.y = THREE.MathUtils.lerp(this.torso.position.y, 0.97 + breath * 0.008, k);
      this.headGroup.rotation.x = THREE.MathUtils.lerp(this.headGroup.rotation.x, -breath * 0.025, k);
      this.leftArmPivot.rotation.x = THREE.MathUtils.lerp(this.leftArmPivot.rotation.x, 0.05 + breath * 0.02, k);
      this.rightArmPivot.rotation.x = THREE.MathUtils.lerp(this.rightArmPivot.rotation.x, -0.05 - breath * 0.02, k);
      this.leftForearmPivot.rotation.x = THREE.MathUtils.lerp(this.leftForearmPivot.rotation.x, -0.18, k);
      this.rightForearmPivot.rotation.x = THREE.MathUtils.lerp(this.rightForearmPivot.rotation.x, -0.18, k);
      this.leftLegPivot.rotation.x = THREE.MathUtils.lerp(this.leftLegPivot.rotation.x, 0, k);
      this.rightLegPivot.rotation.x = THREE.MathUtils.lerp(this.rightLegPivot.rotation.x, 0, k);
      this.leftShinPivot.rotation.x = THREE.MathUtils.lerp(this.leftShinPivot.rotation.x, this.landSquash * 0.25, k);
      this.rightShinPivot.rotation.x = THREE.MathUtils.lerp(this.rightShinPivot.rotation.x, this.landSquash * 0.25, k);
      return;
    }

    if (state === 'jump' || state === 'fall') {
      const up = state === 'jump';
      this.bodyTilt.rotation.x = THREE.MathUtils.lerp(this.bodyTilt.rotation.x, up ? 0.12 : 0.20, k);
      this.leftArmPivot.rotation.x = THREE.MathUtils.lerp(this.leftArmPivot.rotation.x, up ? -0.9 : -0.45, k);
      this.rightArmPivot.rotation.x = THREE.MathUtils.lerp(this.rightArmPivot.rotation.x, up ? -0.75 : -0.55, k);
      this.leftLegPivot.rotation.x = THREE.MathUtils.lerp(this.leftLegPivot.rotation.x, up ? -0.55 : -0.25, k);
      this.rightLegPivot.rotation.x = THREE.MathUtils.lerp(this.rightLegPivot.rotation.x, up ? 0.25 : 0.15, k);
      this.leftShinPivot.rotation.x = THREE.MathUtils.lerp(this.leftShinPivot.rotation.x, 0.55, k);
      this.rightShinPivot.rotation.x = THREE.MathUtils.lerp(this.rightShinPivot.rotation.x, 0.35, k);
      return;
    }

    // Walk / Run / Sprint cycle scaled cleanly to real speed
    const isSprint = state === 'sprint';
    const isRun = state === 'run' || isSprint;
    const freq = isSprint ? 13.0 : isRun ? 9.5 : 6.2;
    const stride = isSprint ? 0.92 : isRun ? 0.68 : 0.42;
    const bob = isSprint ? 0.06 : isRun ? 0.04 : 0.02;
    this.animPhase += dt * freq * Math.max(0.65, Math.min(1.4, speedMs / (isSprint ? 8.8 : isRun ? 4.8 : 2.2)));

    const s = Math.sin(this.animPhase);
    const c = Math.cos(this.animPhase);

    this.bodyTilt.position.y = Math.abs(c) * bob - this.landSquash * 0.08;
    this.bodyTilt.rotation.x = THREE.MathUtils.lerp(this.bodyTilt.rotation.x, isSprint ? 0.22 : isRun ? 0.12 : 0.03, k);
    this.bodyTilt.rotation.z = THREE.MathUtils.lerp(this.bodyTilt.rotation.z, THREE.MathUtils.clamp(-turnRate * 0.06, -0.15, 0.15), k);

    this.leftLegPivot.rotation.x = s * stride;
    this.rightLegPivot.rotation.x = -s * stride;
    this.leftShinPivot.rotation.x = Math.max(0, -c) * (isRun ? 0.85 : 0.42);
    this.rightShinPivot.rotation.x = Math.max(0, c) * (isRun ? 0.85 : 0.42);

    this.leftArmPivot.rotation.x = -s * (stride * 0.82);
    this.rightArmPivot.rotation.x = s * (stride * 0.82);
    this.leftForearmPivot.rotation.x = -(isRun ? 0.95 : 0.35);
    this.rightForearmPivot.rotation.x = -(isRun ? 0.95 : 0.35);
  }

  public dispose(): void {
    this.geometries.forEach((g) => g.dispose());
    this.materials.forEach((m) => m.dispose());
  }
}
