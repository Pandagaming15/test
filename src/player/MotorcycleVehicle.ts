import * as THREE from 'three';

/**
 * Rideable real-scale Philippine commuter motorcycle (1 unit = 1 meter).
 * Supports animated wheel spin, steering handlebar rotation, body lean during turns,
 * headlight glow, and brake light highlight.
 */
export class MotorcycleVehicle {
  public readonly root: THREE.Group;
  public readonly leanGroup: THREE.Group;
  public readonly frontWheel: THREE.Mesh;
  public readonly rearWheel: THREE.Mesh;
  public readonly steerGroup: THREE.Group;

  public position = new THREE.Vector3();
  public yaw = 0; // Facing -Z when yaw = 0

  private readonly materials: THREE.Material[] = [];

  constructor() {
    this.root = new THREE.Group();
    this.root.name = 'player_motorcycle';

    this.leanGroup = new THREE.Group();
    this.root.add(this.leanGroup);

    const tireMat = new THREE.MeshStandardMaterial({ color: 0x1e2022, roughness: 0.9 });
    const rimMat = new THREE.MeshStandardMaterial({ color: 0xbac0c6, roughness: 0.35, metalness: 0.78 });
    const redPaint = new THREE.MeshStandardMaterial({ color: 0xb62b26, roughness: 0.32, metalness: 0.45 });
    const darkMetal = new THREE.MeshStandardMaterial({ color: 0x2c3136, roughness: 0.5, metalness: 0.65 });
    const seatMat = new THREE.MeshStandardMaterial({ color: 0x1d1e20, roughness: 0.85 });
    const lampMat = new THREE.MeshStandardMaterial({ color: 0xfff8dc, emissive: 0xffe49e, emissiveIntensity: 0.9 });
    const tailMat = new THREE.MeshStandardMaterial({ color: 0xd92626, emissive: 0x991111, emissiveIntensity: 0.6 });
    this.materials.push(tireMat, rimMat, redPaint, darkMetal, seatMat, lampMat, tailMat);

    // Wheels (radius 0.31 m)
    const wheelGeo = new THREE.CylinderGeometry(0.31, 0.31, 0.12, 16);
    wheelGeo.rotateZ(Math.PI / 2);
    const rimGeo = new THREE.CylinderGeometry(0.19, 0.19, 0.135, 10);
    rimGeo.rotateZ(Math.PI / 2);

    this.rearWheel = new THREE.Mesh(wheelGeo, tireMat);
    this.rearWheel.position.set(0, 0.31, 0.68);
    this.rearWheel.castShadow = true;
    this.rearWheel.add(new THREE.Mesh(rimGeo, rimMat));
    this.leanGroup.add(this.rearWheel);

    // Steering fork + front wheel + handlebars + headlight
    this.steerGroup = new THREE.Group();
    this.steerGroup.position.set(0, 0.31, -0.68);
    this.leanGroup.add(this.steerGroup);

    this.frontWheel = new THREE.Mesh(wheelGeo, tireMat);
    this.frontWheel.castShadow = true;
    this.frontWheel.add(new THREE.Mesh(rimGeo, rimMat));
    this.steerGroup.add(this.frontWheel);

    for (const fx of [-0.08, 0.08]) {
      const fork = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.72, 6), rimMat);
      fork.position.set(fx, 0.36, 0.08);
      fork.rotation.x = -0.22;
      this.steerGroup.add(fork);
    }

    const handlebar = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.72, 8), darkMetal);
    handlebar.rotation.z = Math.PI / 2;
    handlebar.position.set(0, 0.72, 0.16);
    this.steerGroup.add(handlebar);

    const headlight = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.14, 0.12), lampMat);
    headlight.position.set(0, 0.62, 0.06);
    this.steerGroup.add(headlight);

    // Engine & lower frame
    const engine = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.36, 0.56), darkMetal);
    engine.position.set(0, 0.44, 0.06);
    engine.castShadow = true;
    this.leanGroup.add(engine);

    // Sculpted tank & underbone cowling
    const tank = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.28, 0.62), redPaint);
    tank.position.set(0, 0.76, -0.22);
    tank.castShadow = true;
    this.leanGroup.add(tank);

    // Dual seat
    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.12, 0.78), seatMat);
    seat.position.set(0, 0.76, 0.34);
    seat.castShadow = true;
    this.leanGroup.add(seat);

    // Rear fender, tail light & exhaust pipe
    const fender = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.12, 0.34), redPaint);
    fender.position.set(0, 0.66, 0.78);
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.09, 0.06), tailMat);
    tail.position.set(0, 0.7, 0.94);
    const exhaust = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.055, 0.85, 8), rimMat);
    exhaust.rotation.x = Math.PI / 2 - 0.1;
    exhaust.position.set(0.2, 0.34, 0.42);
    this.leanGroup.add(fender, tail, exhaust);
  }

  public updateVisual(dt: number, speedMs: number, steerAmount: number, groundPitch = 0): void {
    this.root.position.copy(this.position);
    this.root.rotation.order = 'YXZ';
    this.root.rotation.y = this.yaw;
    this.root.rotation.x = THREE.MathUtils.damp(this.root.rotation.x, groundPitch, 10, dt);

    // Spin wheels proportionally to real circumference (r = 0.31 m)
    const wheelDelta = (speedMs * dt) / 0.31;
    this.frontWheel.rotation.x -= wheelDelta;
    this.rearWheel.rotation.x -= wheelDelta;

    // Steer handlebars & lean motorcycle naturally into turns
    this.steerGroup.rotation.y = THREE.MathUtils.damp(this.steerGroup.rotation.y, steerAmount * 0.42, 12, dt);
    const targetLean = steerAmount * Math.min(1, Math.abs(speedMs) / 14) * 0.28;
    this.leanGroup.rotation.z = THREE.MathUtils.damp(this.leanGroup.rotation.z, targetLean, 9, dt);
  }

  public dispose(): void {
    this.materials.forEach((m) => m.dispose());
    this.root.traverse((o) => {
      if (o instanceof THREE.Mesh) o.geometry.dispose();
    });
  }
}
