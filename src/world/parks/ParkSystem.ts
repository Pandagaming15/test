import * as THREE from 'three';
import type { ParkRecord } from '../../types/game';
import type { TerrainSystem } from '../TerrainSystem';

function makeParkGrassTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#4c7a38';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 4500; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    ctx.fillStyle = Math.random() > 0.48 ? 'rgba(130,178,76,0.22)' : 'rgba(32,62,24,0.24)';
    ctx.fillRect(x, y, 2, 4);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.repeat.set(0.18, 0.18);
  return t;
}

function makeStonePaverTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#a8a296';
  ctx.fillRect(0, 0, 128, 128);
  for (let y = 0; y < 128; y += 16) {
    for (let x = 0; x < 128; x += 32) {
      const off = (y / 16) % 2 === 0 ? 0 : 16;
      ctx.fillStyle = Math.random() > 0.5 ? '#bdb7aa' : '#9c968a';
      ctx.fillRect((x + off) % 128 + 1, y + 1, 30, 14);
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.repeat.set(0.28, 0.28);
  return t;
}

function addParkBench(parent: THREE.Group, x: number, y: number, z: number, rotY: number, woodMat: THREE.Material, ironMat: THREE.Material): void {
  const b = new THREE.Group();
  b.position.set(x, y, z);
  b.rotation.y = rotY;
  const seat = new THREE.Mesh(new THREE.BoxGeometry(1.85, 0.08, 0.5), woodMat);
  seat.position.y = 0.48;
  const back = new THREE.Mesh(new THREE.BoxGeometry(1.85, 0.45, 0.07), woodMat);
  back.position.set(0, 0.78, -0.22);
  back.rotation.x = -0.18;
  for (const lx of [-0.75, 0.75]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.48, 0.46), ironMat);
    leg.position.set(lx, 0.24, 0);
    b.add(leg);
  }
  seat.castShadow = true;
  b.add(seat, back);
  parent.add(b);
}

function addParkLamp(parent: THREE.Group, x: number, y: number, z: number, ironMat: THREE.Material, globeMat: THREE.Material): void {
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.09, 3.6, 8), ironMat);
  pole.position.set(x, y + 1.8, z);
  pole.castShadow = true;
  const globe = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 8), globeMat);
  globe.position.set(x, y + 3.72, z);
  parent.add(pole, globe);
}

function addParkShadeTree(parent: THREE.Group, x: number, y: number, z: number, scale: number, barkMat: THREE.Material, leafMat: THREE.Material): void {
  const t = new THREE.Group();
  t.position.set(x, y, z);
  t.scale.setScalar(scale);
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.28, 3.4, 7), barkMat);
  trunk.position.y = 1.7;
  trunk.castShadow = true;
  const c1 = new THREE.Mesh(new THREE.IcosahedronGeometry(2.1, 1), leafMat);
  c1.position.set(0, 4.4, 0);
  c1.scale.set(1.25, 0.85, 1.25);
  c1.castShadow = true;
  const c2 = new THREE.Mesh(new THREE.IcosahedronGeometry(1.5, 1), leafMat);
  c2.position.set(1.1, 4.0, 0.7);
  const c3 = new THREE.Mesh(new THREE.IcosahedronGeometry(1.4, 1), leafMat);
  c3.position.set(-1.0, 4.1, -0.6);
  t.add(trunk, c1, c2, c3);
  parent.add(t);
}

function makePhilippineFlagTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  // Royal blue top half, scarlet red bottom half
  ctx.fillStyle = '#0038a8';
  ctx.fillRect(0, 0, 256, 64);
  ctx.fillStyle = '#ce1126';
  ctx.fillRect(0, 64, 256, 64);
  // White hoist triangle
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(110, 64);
  ctx.lineTo(0, 128);
  ctx.closePath();
  ctx.fill();
  // Golden sun disc + 8 rays
  const sx = 34;
  const sy = 64;
  ctx.fillStyle = '#fcd116';
  ctx.strokeStyle = '#fcd116';
  ctx.lineWidth = 3.2;
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(sx + Math.cos(a) * 24, sy + Math.sin(a) * 24);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.arc(sx, sy, 11, 0, Math.PI * 2);
  ctx.fill();
  // Three golden corner stars
  for (const [tx, ty] of [[12, 16], [12, 112], [90, 64]]) {
    ctx.beginPath();
    ctx.arc(tx, ty, 5.2, 0, Math.PI * 2);
    ctx.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function addFiestaBanderitasLine(
  parent: THREE.Group,
  p0: THREE.Vector3,
  p1: THREE.Vector3,
  sagM: number,
  cordMat: THREE.LineBasicMaterial,
  pennantGeo: THREE.BufferGeometry,
  pennantMats: THREE.Material[],
): void {
  const segs = 12;
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const p = p0.clone().lerp(p1, t);
    p.y -= Math.sin(t * Math.PI) * sagM;
    pts.push(p);
  }
  const cordGeo = new THREE.BufferGeometry().setFromPoints(pts);
  parent.add(new THREE.Line(cordGeo, cordMat));

  const dir = p1.clone().sub(p0);
  const ry = Math.atan2(dir.x, dir.z);
  const count = Math.max(4, Math.floor(p0.distanceTo(p1) / 1.15));
  for (let i = 1; i < count; i++) {
    const t = i / count;
    const pos = p0.clone().lerp(p1, t);
    pos.y -= Math.sin(t * Math.PI) * sagM;
    const flag = new THREE.Mesh(pennantGeo, pennantMats[i % pennantMats.length]);
    flag.position.copy(pos);
    flag.rotation.y = ry + Math.PI / 2;
    parent.add(flag);
  }
}

function addBasketballHoop(
  parent: THREE.Group,
  x: number,
  y: number,
  z: number,
  rotY: number,
  steelMat: THREE.Material,
  boardMat: THREE.Material,
  rimMat: THREE.Material,
): void {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.rotation.y = rotY;
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 3.6, 8), steelMat);
  pole.position.set(0, 1.8, -0.8);
  const arm = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 1.05), steelMat);
  arm.position.set(0, 3.25, -0.28);
  const board = new THREE.Mesh(new THREE.BoxGeometry(1.8, 1.15, 0.08), boardMat);
  board.position.set(0, 3.35, 0.28);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.025, 6, 16), rimMat);
  rim.rotation.x = Math.PI / 2;
  rim.position.set(0, 3.05, 0.56);
  g.add(pole, arm, board, rim);
  parent.add(g);
}

/**
 * Restores Pagbilao's real parks & town plaza:
 *  - Pagbilao Municipal Park & Plaza with Dakilang Kawal Monument (between Municipal Hall & St. Catherine Church)
 *  - Peninsula Park (OSM way/675406660, Brgy. Bukal)
 *  - Alupaye Neighborhood Park (OSM way/252108309)
 *  - Verified barangay sports courts
 */
export class ParkSystem {
  public readonly root: THREE.Group;
  private readonly textures: THREE.Texture[] = [];

  constructor(parks: ParkRecord[], terrain: TerrainSystem, maxAnisotropy: number) {
    this.root = new THREE.Group();
    this.root.name = 'pagbilao_parks_and_plazas';

    const grassTex = makeParkGrassTexture();
    const paverTex = makeStonePaverTexture();
    grassTex.anisotropy = maxAnisotropy;
    paverTex.anisotropy = maxAnisotropy;
    this.textures.push(grassTex, paverTex);

    const grassMat = new THREE.MeshStandardMaterial({
      map: grassTex,
      roughness: 0.92,
      metalness: 0.01,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    });
    const paverMat = new THREE.MeshStandardMaterial({
      map: paverTex,
      roughness: 0.86,
      metalness: 0.03,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    });
    const courtMat = new THREE.MeshStandardMaterial({ color: 0x3b6e58, roughness: 0.85, metalness: 0.05 });
    const stoneMat = new THREE.MeshStandardMaterial({ color: 0xcfc9bc, roughness: 0.82 });
    const bronzeMat = new THREE.MeshStandardMaterial({ color: 0x6b522c, roughness: 0.38, metalness: 0.72 });
    const woodMat = new THREE.MeshStandardMaterial({ color: 0x6e472a, roughness: 0.84 });
    const ironMat = new THREE.MeshStandardMaterial({ color: 0x262b30, roughness: 0.55, metalness: 0.65 });
    const globeMat = new THREE.MeshStandardMaterial({ color: 0xfff3cc, emissive: 0xffd782, emissiveIntensity: 0.6, roughness: 0.25 });
    const barkMat = new THREE.MeshStandardMaterial({ color: 0x5c4634, roughness: 0.95 });
    const leafMat = new THREE.MeshStandardMaterial({ color: 0x3c6b2f, roughness: 0.88 });
    const shrubMat = new THREE.MeshStandardMaterial({ color: 0x4c8035, roughness: 0.90 });
    const bougPinkMat = new THREE.MeshStandardMaterial({ color: 0xc93b74, roughness: 0.82 });
    const bougCoralMat = new THREE.MeshStandardMaterial({ color: 0xdf5f58, roughness: 0.82 });
    const flagTex = makePhilippineFlagTexture();
    this.textures.push(flagTex);
    const flagMat = new THREE.MeshStandardMaterial({ map: flagTex, side: THREE.DoubleSide, roughness: 0.72 });
    const boardMat = new THREE.MeshStandardMaterial({ color: 0xf4f4f0, roughness: 0.55 });
    const rimMat = new THREE.MeshStandardMaterial({ color: 0xd94b26, roughness: 0.45, metalness: 0.4 });
    const lineMat = new THREE.MeshBasicMaterial({ color: 0xf4f1e6 });
    const cordMat = new THREE.LineBasicMaterial({ color: 0x22262b });
    const pennantGeo = new THREE.BufferGeometry();
    pennantGeo.setAttribute(
      'position',
      new THREE.Float32BufferAttribute([-0.22, 0, 0, 0.22, 0, 0, 0, -0.44, 0], 3),
    );
    pennantGeo.computeVertexNormals();
    const pennantMats = [0xe03c31, 0xf2c94c, 0x1e60b8, 0x2eb872, 0xf8f8f5, 0xf0802e].map(
      (hex) => new THREE.MeshStandardMaterial({ color: hex, side: THREE.DoubleSide, roughness: 0.78 }),
    );

    for (const p of parks) {
      if (p.polygonXZ.length < 3) continue;
      const [cx, cz] = p.centerXZ;
      const groundY = terrain.getSurfaceY(cx, cz);

      const grp = new THREE.Group();
      grp.name = `park_${p.id}`;
      grp.userData = {
        inspectKind: 'landmark',
        landmark: {
          id: p.id,
          name: p.name,
          category: p.kind === 'sports_court' ? 'Sports Court' : 'Park',
          barangay: p.barangay,
          description: p.notes,
          wgs: p.wgs,
          utm: [0, 0],
          worldXZ: p.centerXZ,
          chunkKey: p.chunkKey,
          footprintXZ: p.polygonXZ,
          osmSource: p.source,
          sourceUrls: p.osmId ? [`https://www.openstreetmap.org/way/${p.osmId}`] : ['https://tourism.pagbilao.gov.ph/Immovable.html'],
          accuracyStatus: `${p.confidence.toUpperCase()} — ${p.kind.replace('_', ' ')}`,
          confidence: p.confidence,
          status: 'modeled_custom',
          customModelId: p.id,
          linkedBuildingId: null,
          historicalStatus: p.hasMonument ? 'historic_civic_plaza' : 'active_public',
          enterable: true,
        },
      };

      // Polygon lawn / court base slab extruded gently down to eliminate terrain slope seams
      const shape = new THREE.Shape();
      shape.moveTo(p.polygonXZ[0][0] - cx, -(p.polygonXZ[0][1] - cz));
      for (let i = 1; i < p.polygonXZ.length; i++) {
        shape.lineTo(p.polygonXZ[i][0] - cx, -(p.polygonXZ[i][1] - cz));
      }
      shape.closePath();

      const slabGeo = new THREE.ExtrudeGeometry(shape, { depth: 1.6, bevelEnabled: false });
      slabGeo.rotateX(-Math.PI / 2);
      const slab = new THREE.Mesh(slabGeo, p.kind === 'sports_court' ? courtMat : grassMat);
      slab.position.set(cx, groundY - 1.38, cz);
      slab.receiveShadow = true;
      grp.add(slab);

      if (p.kind === 'municipal_plaza') {
        const yTop = groundY + 0.24;
        // Interlocking stone cross-walkways (clear unobstructed paths!)
        const pathNS = new THREE.Mesh(new THREE.BoxGeometry(5.2, 0.14, 41), paverMat);
        pathNS.position.set(cx, yTop, cz);
        pathNS.receiveShadow = true;
        const pathEW = new THREE.Mesh(new THREE.BoxGeometry(47, 0.14, 5.2), paverMat);
        pathEW.position.set(cx, yTop, cz);
        pathEW.receiveShadow = true;
        const centerDisc = new THREE.Mesh(new THREE.CylinderGeometry(8.5, 8.8, 0.18, 24), paverMat);
        centerDisc.position.set(cx, yTop + 0.02, cz);
        centerDisc.receiveShadow = true;
        grp.add(pathNS, pathEW, centerDisc);

        // Dakilang Kawal Monument at center of Pagbilao Municipal Park
        const step1 = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.45, 5.6), stoneMat);
        step1.position.set(cx, yTop + 0.3, cz);
        const step2 = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.55, 3.8), stoneMat);
        step2.position.set(cx, yTop + 0.78, cz);
        const ped = new THREE.Mesh(new THREE.BoxGeometry(2.1, 2.4, 2.1), stoneMat);
        ped.position.set(cx, yTop + 2.25, cz);
        ped.castShadow = true;
        const plaque = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.9, 2.18), bronzeMat);
        plaque.position.set(cx, yTop + 2.2, cz);
        const obelisk = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.72, 4.6, 4), stoneMat);
        obelisk.position.set(cx, yTop + 5.75, cz);
        obelisk.rotation.y = Math.PI / 4;
        obelisk.castShadow = true;
        const finial = new THREE.Mesh(new THREE.SphereGeometry(0.28, 10, 8), bronzeMat);
        finial.position.set(cx, yTop + 8.15, cz);
        grp.add(step1, step2, ped, plaque, obelisk, finial);

        // Wooden benches neatly aligned facing the monument & walkways
        addParkBench(grp, cx - 5.2, yTop + 0.08, cz - 5.2, Math.PI * 0.25, woodMat, ironMat);
        addParkBench(grp, cx + 5.2, yTop + 0.08, cz - 5.2, -Math.PI * 0.25, woodMat, ironMat);
        addParkBench(grp, cx - 5.2, yTop + 0.08, cz + 5.2, Math.PI * 0.75, woodMat, ironMat);
        addParkBench(grp, cx + 5.2, yTop + 0.08, cz + 5.2, -Math.PI * 0.75, woodMat, ironMat);

        // Warm cast-iron lampposts around the plaza
        for (const [lx, lz] of [
          [-18, -15], [18, -15], [-18, 15], [18, 15],
          [-6.5, -16], [6.5, -16], [-6.5, 16], [6.5, 16],
        ]) {
          addParkLamp(grp, cx + lx, yTop, cz + lz, ironMat, globeMat);
        }

        // Shade trees & shrubs placed strictly inside the 4 lawn quadrants (never blocking paths!)
        for (const [tx, tz, sc] of [
          [-14.5, -11.5, 1.05],
          [14.5, -11.5, 0.95],
          [-14.5, 11.5, 1.1],
          [14.5, 11.5, 1.0],
        ]) {
          addParkShadeTree(grp, cx + tx, yTop, cz + tz, sc, barkMat, leafMat);
        }
        for (const [sx, sz] of [
          [-10.5, -7.5], [-18.5, -7.5], [10.5, -7.5], [18.5, -7.5],
          [-10.5, 7.5], [-18.5, 7.5], [10.5, 7.5], [18.5, 7.5],
        ]) {
          const isBloom = Math.abs(sx) < 12;
          const sh = new THREE.Mesh(
            new THREE.IcosahedronGeometry(0.95, 1),
            isBloom ? (sx > 0 ? bougPinkMat : bougCoralMat) : shrubMat,
          );
          sh.position.set(cx + sx, yTop + 0.65, cz + sz);
          sh.scale.set(1.2, 0.72, 1.2);
          grp.add(sh);
        }

        // Philippine Flagpole standing proudly near the monument plaza
        const poleH = 11.2;
        const fPole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.11, poleH, 8), ironMat);
        fPole.position.set(cx + 9.2, yTop + poleH * 0.5, cz - 9.2);
        const fBase = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.7, 0.4, 8), stoneMat);
        fBase.position.set(cx + 9.2, yTop + 0.2, cz - 9.2);
        const flagMesh = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 1.6), flagMat);
        flagMesh.position.set(cx + 9.2 + 1.6, yTop + poleH - 1.0, cz - 9.2);
        flagMesh.rotation.y = 0.22;
        grp.add(fBase, fPole, flagMesh);

        // Festive Filipino town fiesta banderitas radiating from the obelisk to the plaza lamps
        const apex = new THREE.Vector3(cx, yTop + 6.9, cz);
        for (const [lx, lz] of [
          [-18, -15], [18, -15], [-18, 15], [18, 15],
          [-6.5, -16], [6.5, -16], [-6.5, 16], [6.5, 16],
        ]) {
          addFiestaBanderitasLine(
            grp,
            apex,
            new THREE.Vector3(cx + lx, yTop + 3.65, cz + lz),
            0.95,
            cordMat,
            pennantGeo,
            pennantMats,
          );
        }
      } else if (p.kind === 'sports_court') {
        const yTop = groundY + 0.26;
        // Classic Filipino barangay basketball court markings & dual hoops
        const midLine = new THREE.Mesh(new THREE.BoxGeometry(13.5, 0.03, 0.14), lineMat);
        midLine.position.set(cx, yTop, cz);
        const midCircle = new THREE.Mesh(new THREE.RingGeometry(1.7, 1.84, 24), lineMat);
        midCircle.rotation.x = -Math.PI / 2;
        midCircle.position.set(cx, yTop + 0.01, cz);
        grp.add(midLine, midCircle);
        addBasketballHoop(grp, cx, yTop, cz - 11.2, 0, ironMat, boardMat, rimMat);
        addBasketballHoop(grp, cx, yTop, cz + 11.2, Math.PI, ironMat, boardMat, rimMat);
      } else if (p.kind === 'park') {
        const yTop = groundY + 0.24;
        // Neighborhood park amenities: simple crossing footpath, benches, lamps, and perimeter shade trees
        const path = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.12, 18), paverMat);
        path.position.set(cx, yTop, cz);
        grp.add(path);
        addParkBench(grp, cx - 2.4, yTop + 0.06, cz, Math.PI * 0.5, woodMat, ironMat);
        addParkBench(grp, cx + 2.4, yTop + 0.06, cz, -Math.PI * 0.5, woodMat, ironMat);
        addParkLamp(grp, cx - 2.2, yTop, cz - 7, ironMat, globeMat);
        addParkLamp(grp, cx + 2.2, yTop, cz + 7, ironMat, globeMat);
        addFiestaBanderitasLine(
          grp,
          new THREE.Vector3(cx - 2.2, yTop + 3.55, cz - 7),
          new THREE.Vector3(cx + 2.2, yTop + 3.55, cz + 7),
          0.75,
          cordMat,
          pennantGeo,
          pennantMats,
        );
        for (const [tx, tz] of [[-7, -5], [7, -5], [-7, 6], [7, 6]]) {
          addParkShadeTree(grp, cx + tx, yTop, cz + tz, 0.88, barkMat, leafMat);
        }
      }

      this.root.add(grp);
    }
  }

  public dispose(): void {
    this.textures.forEach((t) => t.dispose());
    this.root.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.geometry.dispose();
        if (Array.isArray(o.material)) o.material.forEach((m) => m.dispose());
        else o.material.dispose();
      }
    });
  }
}
