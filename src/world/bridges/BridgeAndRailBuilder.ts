import * as THREE from 'three';
import type { BridgeRecord, RailwayRecord } from '../../types/game';
import type { TerrainSystem } from '../TerrainSystem';

function createBallastTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#5e5850';
  ctx.fillRect(0, 0, 128, 128);
  // Crushed gravel noise
  for (let i = 0; i < 650; i++) {
    ctx.fillStyle = Math.random() > 0.5 ? 'rgba(220,210,195,0.16)' : 'rgba(20,18,16,0.22)';
    ctx.fillRect(Math.random() * 128, Math.random() * 128, 3, 2);
  }
  // Wooden railway cross-ties
  ctx.fillStyle = '#3f2e21';
  for (let y = 6; y < 128; y += 16) {
    ctx.fillRect(18, y, 92, 6);
  }
  // Twin 1067 mm narrow-gauge steel rails
  ctx.fillStyle = '#7b7f84';
  ctx.fillRect(36, 0, 5, 128);
  ctx.fillRect(87, 0, 5, 128);
  ctx.fillStyle = '#bfc4c9';
  ctx.fillRect(37, 0, 2, 128);
  ctx.fillRect(88, 0, 2, 128);

  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.ClampToEdgeWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class BridgeAndRailSystem {
  public readonly root: THREE.Group;
  private readonly ballastTex: THREE.CanvasTexture;

  constructor(
    bridges: BridgeRecord[],
    railways: RailwayRecord[],
    terrain: TerrainSystem,
    maxAnisotropy: number,
  ) {
    this.root = new THREE.Group();
    this.root.name = 'pagbilao_bridges_and_railways';

    this.ballastTex = createBallastTexture();
    this.ballastTex.anisotropy = maxAnisotropy;

    const railMat = new THREE.MeshStandardMaterial({
      map: this.ballastTex,
      roughness: 0.9,
      metalness: 0.15,
      polygonOffset: true,
      polygonOffsetFactor: -5,
      polygonOffsetUnits: -5,
      side: THREE.DoubleSide,
    });
    const concreteMat = new THREE.MeshStandardMaterial({ color: 0xa6a49d, roughness: 0.88, metalness: 0.05 });
    const deckMat = new THREE.MeshStandardMaterial({ color: 0x45494d, roughness: 0.92, metalness: 0.04 });
    const stoneMat = new THREE.MeshStandardMaterial({ color: 0x8d826e, roughness: 0.95, metalness: 0.02 });
    const mossStoneMat = new THREE.MeshStandardMaterial({ color: 0x676b56, roughness: 0.96, metalness: 0.02 });
    const steelMat = new THREE.MeshStandardMaterial({ color: 0x3b4248, roughness: 0.55, metalness: 0.65 });

    // 1. PNR South Main Line Track Centerlines
    for (const r of railways) {
      if (r.ptsXZ.length < 2) continue;
      const sampled: [number, number][] = [];
      for (let i = 0; i < r.ptsXZ.length - 1; i++) {
        const [x0, z0] = r.ptsXZ[i], [x1, z1] = r.ptsXZ[i + 1];
        const steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 22));
        for (let s = 0; s < steps; s++) {
          const t = s / steps;
          sampled.push([x0 + (x1 - x0) * t, z0 + (z1 - z0) * t]);
        }
      }
      sampled.push(r.ptsXZ[r.ptsXZ.length - 1]);

      const halfW = 1.9;
      const lift = r.isBridge ? 1.8 : 0.34;
      const positions: number[] = [];
      const uvs: number[] = [];
      const indices: number[] = [];
      let dist = 0;
      for (let i = 0; i < sampled.length; i++) {
        const [x, z] = sampled[i];
        if (i > 0) dist += Math.hypot(x - sampled[i - 1][0], z - sampled[i - 1][1]);
        const prev = sampled[Math.max(0, i - 1)];
        const next = sampled[Math.min(sampled.length - 1, i + 1)];
        let tx = next[0] - prev[0], tz = next[1] - prev[1];
        const tl = Math.hypot(tx, tz) || 1;
        tx /= tl; tz /= tl;
        const nx = -tz, nz = tx;
        const ly = terrain.getSurfaceY(x + nx * halfW, z + nz * halfW) + lift;
        const ry = terrain.getSurfaceY(x - nx * halfW, z - nz * halfW) + lift;
        positions.push(x + nx * halfW, ly, z + nz * halfW, x - nx * halfW, ry, z - nz * halfW);
        uvs.push(0, dist / 6, 1, dist / 6);
        if (i < sampled.length - 1) {
          const b = i * 2;
          indices.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
        }
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      geo.setIndex(indices);
      geo.computeVertexNormals();
      const mesh = new THREE.Mesh(geo, railMat);
      mesh.receiveShadow = true;
      mesh.renderOrder = 4;
      mesh.userData = { inspectKind: 'railway', railway: r };
      this.root.add(mesh);
    }

    // 2. Individual Bridge Structures (Road, PNR Steel Truss, Historic Adobe Stone Arch)
    for (const br of bridges) {
      if (br.ptsXZ.length < 2) continue;
      const p0 = br.ptsXZ[0];
      const p1 = br.ptsXZ[br.ptsXZ.length - 1];
      const mx = (p0[0] + p1[0]) * 0.5;
      const mz = (p0[1] + p1[1]) * 0.5;
      const dx = p1[0] - p0[0], dz = p1[1] - p0[1];
      const len = Math.max(4.5, Math.hypot(dx, dz));
      const angle = Math.atan2(dz, dx);

      const y0 = terrain.getSurfaceY(p0[0], p0[1]);
      const y1 = terrain.getSurfaceY(p1[0], p1[1]);
      const ym = terrain.getSurfaceY(mx, mz);
      const deckY = Math.max(y0, y1, ym + 0.8) + (br.kind === 'rail_bridge' ? 1.85 : 1.05);
      const pierDepth = Math.max(3.5, deckY - Math.min(y0, y1, ym) + 2.5);

      const g = new THREE.Group();
      g.name = `bridge_${br.id}`;
      g.position.set(mx, deckY, mz);
      g.rotation.y = -angle;
      g.userData = { inspectKind: 'bridge', bridge: br };

      if (br.style === 'stone_arch') {
        // Historic Spanish-era adobe stone arch bridge (Bigo, Calibuyboy, Iyakin)
        const w = br.widthM;
        const body = new THREE.Mesh(new THREE.BoxGeometry(len, 2.2, w + 0.8), stoneMat);
        body.position.y = -1.1;
        body.castShadow = true;
        body.receiveShadow = true;
        // Parapet masonry walls
        for (const sz of [-(w * 0.5 + 0.25), w * 0.5 + 0.25]) {
          const par = new THREE.Mesh(new THREE.BoxGeometry(len, 0.95, 0.45), mossStoneMat);
          par.position.set(0, 0.48, sz);
          par.castShadow = true;
          g.add(par);
        }
        // Subtle arch recess barrel simulation
        const archDark = new THREE.Mesh(
          new THREE.CylinderGeometry(Math.min(len * 0.28, 3.0), Math.min(len * 0.28, 3.0), w + 1.0, 12, 1, false, 0, Math.PI),
          new THREE.MeshStandardMaterial({ color: 0x2a2824, roughness: 1 }),
        );
        archDark.rotation.x = Math.PI / 2;
        archDark.position.y = -2.2;
        g.add(body, archDark);
      } else if (br.style === 'steel_truss') {
        // PNR South Main Line Steel Truss Bridge
        const w = br.widthM + 0.8;
        const trussH = 4.6;
        const deck = new THREE.Mesh(new THREE.BoxGeometry(len + 1.0, 0.65, w), steelMat);
        deck.position.y = -0.32;
        deck.castShadow = true;
        g.add(deck);

        const segs = Math.max(2, Math.round(len / 5.5));
        for (const sz of [-w * 0.5, w * 0.5]) {
          const topChord = new THREE.Mesh(new THREE.BoxGeometry(len, 0.34, 0.32), steelMat);
          topChord.position.set(0, trussH, sz);
          const botChord = new THREE.Mesh(new THREE.BoxGeometry(len, 0.38, 0.36), steelMat);
          botChord.position.set(0, 0.1, sz);
          g.add(topChord, botChord);

          for (let i = 0; i <= segs; i++) {
            const x = -len * 0.5 + (i / segs) * len;
            const post = new THREE.Mesh(new THREE.BoxGeometry(0.28, trussH, 0.28), steelMat);
            post.position.set(x, trussH * 0.5, sz);
            g.add(post);
            if (i < segs) {
              const diagLen = Math.hypot(len / segs, trussH);
              const diag = new THREE.Mesh(new THREE.BoxGeometry(diagLen, 0.22, 0.22), steelMat);
              diag.position.set(x + (len / segs) * 0.5, trussH * 0.5, sz);
              diag.rotation.z = Math.atan2(trussH, len / segs) * (i % 2 === 0 ? 1 : -1);
              g.add(diag);
            }
          }
        }
        // Overhead cross bracing
        for (let i = 1; i < segs; i++) {
          const x = -len * 0.5 + (i / segs) * len;
          const beam = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.24, w), steelMat);
          beam.position.set(x, trussH, 0);
          g.add(beam);
        }
        // Concrete abutments
        for (const ax of [-len * 0.5, len * 0.5]) {
          const ab = new THREE.Mesh(new THREE.BoxGeometry(2.4, pierDepth, w + 1.4), concreteMat);
          ab.position.set(ax, -pierDepth * 0.5, 0);
          g.add(ab);
        }
      } else {
        // Road concrete girder / beam bridge (Tambak, Palsabangon, Malicboy, Tulay ng Salak, etc.)
        const w = br.widthM;
        const deck = new THREE.Mesh(new THREE.BoxGeometry(len + 0.8, 0.75, w), deckMat);
        deck.position.y = -0.37;
        deck.castShadow = true;
        deck.receiveShadow = true;
        g.add(deck);

        // Side concrete parapets / railings
        for (const sz of [-(w * 0.5 + 0.22), w * 0.5 + 0.22]) {
          const rail = new THREE.Mesh(new THREE.BoxGeometry(len + 0.8, 1.05, 0.4), concreteMat);
          rail.position.set(0, 0.35, sz);
          rail.castShadow = true;
          g.add(rail);
        }

        // Abutments & center pier for long girder bridges
        for (const ax of [-len * 0.46, len * 0.46]) {
          const ab = new THREE.Mesh(new THREE.BoxGeometry(2.0, pierDepth, w + 0.8), concreteMat);
          ab.position.set(ax, -pierDepth * 0.5 - 0.3, 0);
          g.add(ab);
        }
        if (len >= 24) {
          const pier = new THREE.Mesh(new THREE.BoxGeometry(1.5, pierDepth, w * 0.85), concreteMat);
          pier.position.set(0, -pierDepth * 0.5 - 0.3, 0);
          g.add(pier);
        }
      }

      this.root.add(g);
    }
  }

  public dispose(): void {
    this.root.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.geometry.dispose();
        if (Array.isArray(o.material)) o.material.forEach((m) => m.dispose());
        else o.material.dispose();
      }
    });
    this.ballastTex.dispose();
  }
}
