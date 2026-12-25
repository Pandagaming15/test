import * as THREE from 'three';
import type { BuildingRecord, DaunganBuildingRecord, DaunganEnvironment } from '../../types/game';
import type { TerrainSystem } from '../TerrainSystem';
import type { CollisionSystem } from '../../game/CollisionSystem';

function makeSignTexture(text: string, bg: string, fg: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 256, 64);
  ctx.strokeStyle = fg;
  ctx.lineWidth = 4;
  ctx.strokeRect(3, 3, 250, 58);
  ctx.fillStyle = fg;
  ctx.font = 'bold 20px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text.slice(0, 22), 128, 32);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makeFacadeCanvasTex(baseHex: string, isWood: boolean, isShop: boolean): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 256, 256);

  if (isWood) {
    for (let y = 0; y < 256; y += 16) {
      ctx.fillStyle = 'rgba(0,0,0,0.14)';
      ctx.fillRect(0, y, 256, 2);
    }
  } else {
    for (let i = 0; i < 1200; i++) {
      ctx.fillStyle = Math.random() > 0.5 ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.04)';
      ctx.fillRect(Math.random() * 256, Math.random() * 256, 2, 2);
    }
  }

  // Windows & doors upright
  if (isShop) {
    // Sari-sari / carinderia open counter window with wire mesh + hanging snacks tint
    ctx.fillStyle = '#332920';
    ctx.fillRect(34, 92, 188, 92);
    ctx.fillStyle = '#c4975a';
    ctx.fillRect(28, 178, 200, 14);
    const cols = ['#e04f3e', '#f2b830', '#38a3d1', '#54b054', '#e87a2e'];
    for (let i = 0; i < 8; i++) {
      ctx.fillStyle = cols[i % cols.length];
      ctx.fillRect(46 + i * 21, 102, 14, 24);
    }
  } else {
    for (const wx of [34, 154]) {
      ctx.fillStyle = '#2d353c';
      ctx.fillRect(wx - 3, 56, 68, 60);
      ctx.fillStyle = '#4f6d80';
      ctx.fillRect(wx, 59, 62, 54);
      ctx.fillStyle = '#3b4a54';
      ctx.fillRect(wx + 30, 59, 2, 54);
      ctx.fillRect(wx, 85, 62, 2);
    }
    // Front wooden door
    ctx.fillStyle = '#5a3b26';
    ctx.fillRect(108, 150, 42, 92);
    ctx.fillStyle = '#d4b36a';
    ctx.fillRect(140, 196, 5, 5);
  }

  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makeRoofTex(baseHex: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 128, 128);
  for (let x = 0; x < 128; x += 8) {
    ctx.fillStyle = 'rgba(0,0,0,0.16)';
    ctx.fillRect(x, 0, 2, 128);
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.fillRect(x + 2, 0, 2, 128);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function buildStaticTricycle(bodyMat: THREE.Material, sideMat: THREE.Material, tireMat: THREE.Material, roofMat: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  // Motorcycle side
  const bike = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.72, 1.7), bodyMat);
  bike.position.set(-0.35, 0.62, 0);
  // Passenger sidecar cab
  const cab = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.85, 1.25), sideMat);
  cab.position.set(0.38, 0.68, -0.05);
  // Curved canopy roof over rider + sidecar
  const canopy = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.08, 1.55), roofMat);
  canopy.position.set(0.12, 1.62, -0.05);
  for (const [px, pz] of [[-0.5, -0.7], [-0.5, 0.62], [0.78, -0.62], [0.78, 0.55]]) {
    const p = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.85, 6), tireMat);
    p.position.set(px, 1.2, pz);
    g.add(p);
  }
  // 3 wheels
  for (const [wx, wz] of [[-0.35, 0.62], [-0.35, -0.62], [0.78, -0.15]]) {
    const w = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.12, 10), tireMat);
    w.rotation.z = Math.PI / 2;
    w.position.set(wx, 0.28, wz);
    g.add(w);
  }
  bike.castShadow = true;
  cab.castShadow = true;
  g.add(bike, cab, canopy);
  return g;
}

function buildStaticMotorcycle(bodyMat: THREE.Material, tireMat: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.52, 1.42), bodyMat);
  body.position.set(0, 0.64, 0);
  const handle = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.06, 0.06), tireMat);
  handle.position.set(0, 0.98, 0.45);
  for (const wz of [-0.58, 0.58]) {
    const w = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.27, 0.11, 10), tireMat);
    w.rotation.z = Math.PI / 2;
    w.position.set(0, 0.27, wz);
    g.add(w);
  }
  body.castShadow = true;
  g.add(body, handle);
  return g;
}

/**
 * Dedicated, permanently mounted Barangay 2 Daungan (Pob.) reconstruction.
 * Never unloaded by chunk streaming so Daungan always stays complete and collidable.
 * Clearly distinguishes estimated residential infill (since OSM has 0 digitized buildings
 * inside Daungan) from real verified PSA boundaries, OSM roads, rivers & landmarks.
 */
export class DaunganSystem {
  public readonly root: THREE.Group;
  private readonly textures: THREE.Texture[] = [];
  private readonly materials: THREE.Material[] = [];

  constructor(env: DaunganEnvironment, terrain: TerrainSystem, collision: CollisionSystem) {
    this.root = new THREE.Group();
    this.root.name = 'barangay_daungan_permanent';

    const poleMat = new THREE.MeshStandardMaterial({ color: 0x8f8e88, roughness: 0.92 });
    const wireMat = new THREE.LineBasicMaterial({ color: 0x1e2226 });
    const fenceMat = new THREE.MeshStandardMaterial({ color: 0xaca89d, roughness: 0.94 });
    const pathMat = new THREE.MeshStandardMaterial({
      color: 0xa6a298,
      roughness: 0.93,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    const woodMat = new THREE.MeshStandardMaterial({ color: 0x6b472d, roughness: 0.88 });
    const metalMat = new THREE.MeshStandardMaterial({ color: 0x3b4248, roughness: 0.55, metalness: 0.55 });
    const lampMat = new THREE.MeshStandardMaterial({ color: 0xfff0c2, emissive: 0xffd175, emissiveIntensity: 0.7 });
    const tireMat = new THREE.MeshStandardMaterial({ color: 0x202224, roughness: 0.9 });
    const trikeYellow = new THREE.MeshStandardMaterial({ color: 0xd49a2a, roughness: 0.55, metalness: 0.25 });
    const trikeBlue = new THREE.MeshStandardMaterial({ color: 0x2a6196, roughness: 0.55, metalness: 0.25 });
    const motoRed = new THREE.MeshStandardMaterial({ color: 0xb03028, roughness: 0.45, metalness: 0.35 });
    const barkMat = new THREE.MeshStandardMaterial({ color: 0x6b5743, roughness: 0.95 });
    const leafMat = new THREE.MeshStandardMaterial({ color: 0x3a6e2d, roughness: 0.88 });
    const potMat = new THREE.MeshStandardMaterial({ color: 0xa65e3a, roughness: 0.88 });
    this.materials.push(
      poleMat, wireMat, fenceMat, pathMat, woodMat, metalMat, lampMat,
      tireMat, trikeYellow, trikeBlue, motoRed, barkMat, leafMat, potMat,
    );

    const bldgColliders: BuildingRecord[] = [];
    const baseHeights = new Map<string, number>();
    const treeColliders: Array<{ x: number; z: number; radius: number }> = [];

    // 1. Geographically constrained Filipino residential houses, sari-sari stores, carinderias & estimated Barangay Hall
    for (const b of env.buildings) {
      const [cx, cz] = b.centerXZ;
      const cosR = Math.cos(b.rotationRad);
      const sinR = Math.sin(b.rotationRad);
      const hw = b.widthM * 0.5;
      const hd = b.depthM * 0.5;
      let minY = terrain.getSurfaceY(cx, cz);
      let maxY = minY;
      for (const [lx, lz] of [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]]) {
        const wx = cx + lx * cosR - lz * sinR;
        const wz = cz + lx * sinR + lz * cosR;
        const y = terrain.getSurfaceY(wx, wz);
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
      const gy = maxY + 0.06;
      const plinthH = Math.max(1.5, gy - minY + 1.45);
      const grp = new THREE.Group();
      grp.position.set(cx, gy, cz);
      grp.rotation.y = -b.rotationRad;
      grp.name = b.id;

      const isWood = b.variant === 'traditional_wood';
      const isShop = b.variant === 'sari_sari_store' || b.variant === 'carinderia';
      const isHall = b.variant === 'barangay_hall';

      const fTex = makeFacadeCanvasTex(b.wallColor, isWood, isShop);
      const rTex = makeRoofTex(b.roofColor);
      this.textures.push(fTex, rTex);

      const wallMat = new THREE.MeshStandardMaterial({ map: fTex, roughness: isWood ? 0.88 : 0.85 });
      const roofMat = new THREE.MeshStandardMaterial({ map: rTex, roughness: 0.56, metalness: 0.34, side: THREE.FrontSide });
      this.materials.push(wallMat, roofMat);

      // Grounded leveled concrete plinth spanning below lowest terrain corner up to level first floor
      const plinth = new THREE.Mesh(new THREE.BoxGeometry(b.widthM + 0.34, plinthH, b.depthM + 0.34), fenceMat);
      plinth.position.y = -plinthH * 0.5;
      plinth.receiveShadow = true;
      grp.add(plinth);

      // Main structure walls
      const body = new THREE.Mesh(new THREE.BoxGeometry(b.widthM, b.heightM, b.depthM), wallMat);
      body.position.y = b.heightM * 0.5;
      body.castShadow = true;
      body.receiveShadow = true;
      grp.add(body);

      // Mixed concrete-wood second-story overhang band
      if (b.variant === 'mixed_concrete_wood') {
        const upper = new THREE.Mesh(new THREE.BoxGeometry(b.widthM + 0.45, 0.32, b.depthM + 0.45), woodMat);
        upper.position.y = b.heightM * 0.55;
        grp.add(upper);
      }

      // Upright pitched hip GI metal roof (guaranteed upward normals via ConeGeometry!)
      const roofH = isHall ? 2.4 : isShop ? 1.45 : 1.95;
      const roofGeo = new THREE.ConeGeometry(1.0, roofH, 4);
      roofGeo.rotateY(Math.PI / 4);
      roofGeo.scale((b.widthM + 1.05) * 0.72, 1, (b.depthM + 1.05) * 0.72);
      const roof = new THREE.Mesh(roofGeo, roofMat);
      roof.position.y = b.heightM + roofH * 0.5 - 0.08;
      roof.castShadow = true;
      grp.add(roof);

      // Covered front porch / shop awning
      if (b.hasPorch || isShop || isHall) {
        const awning = new THREE.Mesh(new THREE.BoxGeometry(b.widthM * 0.82, 0.14, 1.95), roofMat);
        awning.position.set(0, isHall ? 3.55 : 2.55, b.depthM * 0.5 + 0.92);
        awning.rotation.x = 0.16;
        grp.add(awning);
        for (const px of [-b.widthM * 0.36, b.widthM * 0.36]) {
          const post = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, isHall ? 3.4 : 2.5, 6), isWood ? woodMat : fenceMat);
          post.position.set(px, isHall ? 1.7 : 1.25, b.depthM * 0.5 + 1.75);
          grp.add(post);
        }
      }

      // Residential concrete fence & gate around front/sides
      if (b.hasFence && !isShop) {
        const fw = b.widthM + 2.4;
        const fd = b.depthM + 2.6;
        const sideL = new THREE.Mesh(new THREE.BoxGeometry(0.18, 1.25, fd), fenceMat);
        sideL.position.set(-fw * 0.5, 0.62, 0);
        const sideR = new THREE.Mesh(new THREE.BoxGeometry(0.18, 1.25, fd), fenceMat);
        sideR.position.set(fw * 0.5, 0.62, 0);
        const gateL = new THREE.Mesh(new THREE.BoxGeometry(fw * 0.32, 1.25, 0.18), fenceMat);
        gateL.position.set(-fw * 0.34, 0.62, fd * 0.5);
        const gateR = new THREE.Mesh(new THREE.BoxGeometry(fw * 0.32, 1.25, 0.18), fenceMat);
        gateR.position.set(fw * 0.34, 0.62, fd * 0.5);
        grp.add(sideL, sideR, gateL, gateR);
      }

      // Store signage for sari-sari / carinderia / Barangay Hall
      if (isShop || isHall) {
        const lbl = isHall ? 'BRGY. 2 DAUNGAN HALL' : b.variant === 'sari_sari_store' ? 'SARI-SARI STORE' : 'CARINDERIA';
        const sTex = makeSignTexture(lbl, isHall ? '#1d4066' : b.variant === 'sari_sari_store' ? '#b83c2b' : '#2f6f46', '#fff6dc');
        this.textures.push(sTex);
        const sMat = new THREE.MeshBasicMaterial({ map: sTex });
        this.materials.push(sMat);
        const sign = new THREE.Mesh(new THREE.BoxGeometry(isHall ? 4.8 : 2.8, isHall ? 1.1 : 0.72, 0.12), sMat);
        sign.position.set(0, isHall ? 4.4 : 3.25, b.depthM * 0.5 + 0.16);
        grp.add(sign);
      }

      // Click-to-inspect metadata (honestly marked estimated!)
      grp.userData = {
        inspectKind: 'building',
        building: this.toInspectBuildingRecord(b),
      };
      this.root.add(grp);

      bldgColliders.push(this.toInspectBuildingRecord(b));
      baseHeights.set(b.id, gy);
    }

    // 2. Concrete electrical posts + streetlights + connected sagging overhead wires
    const poleTops: THREE.Vector3[] = [];
    for (const p of env.poles) {
      const gy = terrain.getSurfaceY(p.x, p.z);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.17, 8.6, 8), poleMat);
      pole.position.set(p.x, gy + 4.3, p.z);
      pole.castShadow = true;
      const cross = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.12, 0.14), woodMat);
      cross.position.set(p.x, gy + 8.15, p.z);
      cross.rotation.y = p.rotY;
      this.root.add(pole, cross);

      if (p.hasStreetlight) {
        const arm = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 1.3), metalMat);
        arm.position.set(p.x, gy + 6.8, p.z + 0.5);
        arm.rotation.y = p.rotY;
        const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.15, 8, 6), lampMat);
        bulb.position.set(p.x, gy + 6.72, p.z + 1.0);
        this.root.add(arm, bulb);
      }

      poleTops.push(new THREE.Vector3(p.x, gy + 8.15, p.z));
      treeColliders.push({ x: p.x, z: p.z, radius: 0.24 });
    }

    for (const [aIdx, bIdx] of env.wires) {
      const a = poleTops[aIdx], b = poleTops[bIdx];
      if (!a || !b) continue;
      for (const off of [-0.55, 0.55]) {
        const pts: THREE.Vector3[] = [];
        for (let i = 0; i <= 6; i++) {
          const t = i / 6;
          const sag = Math.sin(t * Math.PI) * 0.72;
          pts.push(new THREE.Vector3(
            a.x + (b.x - a.x) * t + off * 0.5,
            a.y + (b.y - a.y) * t - sag,
            a.z + (b.z - a.z) * t + off * 0.5,
          ));
        }
        const geo = new THREE.BufferGeometry().setFromPoints(pts);
        this.root.add(new THREE.Line(geo, wireMat));
      }
    }

    // 3. Street props (waiting sheds, barangay signboards, road signs, tricycles, motorcycles, potted plants, benches)
    for (const sp of env.streetProps) {
      const gy = terrain.getSurfaceY(sp.x, sp.z);
      if (sp.kind === 'waiting_shed') {
        const shed = new THREE.Group();
        shed.position.set(sp.x, gy, sp.z);
        shed.rotation.y = sp.rotY;
        const base = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.2, 2.0), fenceMat);
        base.position.y = 0.1;
        const roof = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.14, 2.4), trikeBlue);
        roof.position.y = 2.45;
        roof.rotation.x = 0.12;
        const bench = new THREE.Mesh(new THREE.BoxGeometry(3.0, 0.12, 0.5), woodMat);
        bench.position.set(0, 0.5, -0.5);
        for (const [px, pz] of [[-1.7, -0.8], [1.7, -0.8], [-1.7, 0.8], [1.7, 0.8]]) {
          const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 2.35, 6), metalMat);
          post.position.set(px, 1.25, pz);
          shed.add(post);
        }
        shed.add(base, roof, bench);
        this.root.add(shed);
      } else if (sp.kind === 'barangay_signboard' || sp.kind === 'road_sign') {
        const sg = new THREE.Group();
        sg.position.set(sp.x, gy, sp.z);
        sg.rotation.y = sp.rotY;
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 2.6, 6), metalMat);
        post.position.y = 1.3;
        const tex = makeSignTexture(
          sp.label || 'Brgy. 2 Daungan',
          sp.kind === 'barangay_signboard' ? '#1c4f3d' : '#1f4d78',
          '#ffffff',
        );
        this.textures.push(tex);
        const sMat = new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide });
        this.materials.push(sMat);
        const board = new THREE.Mesh(new THREE.BoxGeometry(sp.kind === 'barangay_signboard' ? 2.4 : 1.7, 0.56, 0.08), sMat);
        board.position.y = 2.48;
        sg.add(post, board);
        this.root.add(sg);
      } else if (sp.kind === 'tricycle') {
        const tri = buildStaticTricycle(motoRed, Math.random() > 0.5 ? trikeYellow : trikeBlue, tireMat, fenceMat);
        tri.position.set(sp.x, gy, sp.z);
        tri.rotation.y = sp.rotY;
        this.root.add(tri);
      } else if (sp.kind === 'motorcycle') {
        const m = buildStaticMotorcycle(motoRed, tireMat);
        m.position.set(sp.x, gy, sp.z);
        m.rotation.y = sp.rotY;
        this.root.add(m);
      } else if (sp.kind === 'potted_plants') {
        for (const ox of [-0.55, 0.55]) {
          const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.16, 0.42, 7), potMat);
          pot.position.set(sp.x + ox, gy + 0.21, sp.z);
          const bush = new THREE.Mesh(new THREE.IcosahedronGeometry(0.32, 0), leafMat);
          bush.position.set(sp.x + ox, gy + 0.58, sp.z);
          this.root.add(pot, bush);
        }
      } else if (sp.kind === 'outdoor_seating') {
        const seat = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.08, 0.45), woodMat);
        seat.position.set(sp.x, gy + 0.45, sp.z);
        seat.rotation.y = sp.rotY;
        this.root.add(seat);
      }
    }

    // 4. Local narrow concrete pedestrian access paths connecting interior clusters
    for (const seg of env.localPaths) {
      if (seg.length < 2) continue;
      const [[x1, z1], [x2, z2]] = seg;
      const len = Math.hypot(x2 - x1, z2 - z1);
      const midX = (x1 + x2) * 0.5, midZ = (z1 + z2) * 0.5;
      const pGeo = new THREE.BoxGeometry(1.6, 0.12, len);
      const pMesh = new THREE.Mesh(pGeo, pathMat);
      pMesh.position.set(midX, terrain.getSurfaceY(midX, midZ) + 0.04, midZ);
      pMesh.rotation.y = Math.atan2(x2 - x1, z2 - z1);
      pMesh.receiveShadow = true;
      pMesh.layers.enable(2);
      this.root.add(pMesh);
    }

    // 5. Coastal coconut palms & shade trees strictly avoiding roads/houses/rail
    for (const tr of env.trees) {
      const gy = terrain.getSurfaceY(tr.x, tr.z);
      const t = new THREE.Group();
      t.position.set(tr.x, gy, tr.z);
      t.scale.setScalar(tr.scale);
      t.rotation.y = tr.rotY;
      if (tr.kind === 'palm') {
        const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.25, 8.8, 6), barkMat);
        trunk.position.y = 4.4;
        trunk.castShadow = true;
        const crown = new THREE.Mesh(new THREE.DodecahedronGeometry(2.1, 0), leafMat);
        crown.position.y = 8.9;
        crown.scale.set(1.35, 0.42, 1.35);
        t.add(trunk, crown);
        treeColliders.push({ x: tr.x, z: tr.z, radius: 0.34 * tr.scale });
      } else {
        const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.32, 3.8, 6), barkMat);
        trunk.position.y = 1.9;
        trunk.castShadow = true;
        const canopy = new THREE.Mesh(new THREE.IcosahedronGeometry(2.3, 1), leafMat);
        canopy.position.y = 4.6;
        canopy.scale.set(1.2, 0.8, 1.2);
        canopy.castShadow = true;
        t.add(trunk, canopy);
        treeColliders.push({ x: tr.x, z: tr.z, radius: 0.38 * tr.scale });
      }
      this.root.add(t);
    }

    // Register permanent collision footprints so chunk streaming NEVER removes Daungan collisions
    if (bldgColliders.length > 0) {
      collision.addChunkBuildings('daungan_perm', bldgColliders, baseHeights);
    }
    if (treeColliders.length > 0) {
      collision.addChunkCircles('daungan_perm_veg', treeColliders);
    }
  }

  private toInspectBuildingRecord(b: DaunganBuildingRecord): BuildingRecord {
    return {
      id: b.id,
      osmId: 0,
      name: b.name,
      category: b.kind === 'barangay_hall' ? 'government' : b.kind === 'commercial' ? 'store' : 'residential',
      subcategory: b.variant,
      barangay: 'Barangay 2 Daungan (Pob.)',
      chunkKey: 'daungan_perm',
      wgs: [13.9675, 121.6891],
      centerXZ: b.centerXZ,
      areaM2: Math.round(b.widthM * b.depthM),
      heightM: b.heightM,
      heightSource: 'estimated',
      levels: b.levels,
      roofShape: 'hip',
      rotationRad: b.rotationRad,
      architecturalStyle: b.variant.replace(/_/g, ' '),
      historicalStatus: 'estimated_infill',
      modelType: 'detailed_building',
      customModelId: null,
      confidence: 'estimated',
      sourceUrls: ['https://pagbilao.gov.ph/'],
      osmTags: { note: b.sourceNote },
      lastVerified: null,
      footprintXZ: b.footprintXZ,
    };
  }

  public dispose(): void {
    this.textures.forEach((t) => t.dispose());
    this.materials.forEach((m) => m.dispose());
    this.root.traverse((o) => {
      if (o instanceof THREE.Mesh || o instanceof THREE.Line) {
        o.geometry.dispose();
      }
    });
  }
}
