import * as THREE from 'three';
import type { BuildingRecord, ParkRecord, RailwayRecord, RoadRecord, WoodPolygon } from '../../types/game';
import type { TerrainSystem } from '../TerrainSystem';
import type { CollisionSystem } from '../../game/CollisionSystem';

function seededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function pointInPoly(px: number, pz: number, poly: [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0], zi = poly[i][1];
    const xj = poly[j][0], zj = poly[j][1];
    if ((zi > pz) !== (zj > pz) && px < ((xj - xi) * (pz - zi)) / (zj - zi + 1e-12) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

function distPtToSegSq(px: number, pz: number, x1: number, z1: number, x2: number, z2: number): number {
  const dx = x2 - x1, dz = z2 - z1;
  const lenSq = dx * dx + dz * dz;
  if (lenSq < 1e-6) return (px - x1) ** 2 + (pz - z1) ** 2;
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (pz - z1) * dz) / lenSq));
  return (px - (x1 + t * dx)) ** 2 + (pz - (z1 + t * dz)) ** 2;
}

interface VegChunk {
  key: string;
  group: THREE.Group;
  treeCount: number;
}

/**
 * Geographically informed Tropical Vegetation & Forest System using InstancedMesh.
 * Generates multi-species Quezon flora (coconut palms, broadleaf shade/forest trees,
 * understory shrubs, and grass tufts) strictly OUTSIDE buildings, roads, railways,
 * park pathways, and waterways!
 */
export class VegetationSystem {
  public readonly root: THREE.Group;
  public totalTreesRendered = 0;

  private readonly terrain: TerrainSystem;
  private readonly collision: CollisionSystem;
  private readonly chunkSizeM: number;

  // Shared geometries & PBR materials (huge performance win!)
  private readonly palmTrunkGeo: THREE.BufferGeometry;
  private readonly palmCrownGeo: THREE.BufferGeometry;
  private readonly treeTrunkGeo: THREE.BufferGeometry;
  private readonly treeCanopyGeo: THREE.BufferGeometry;
  private readonly shrubGeo: THREE.BufferGeometry;
  private readonly grassGeo: THREE.BufferGeometry;

  private readonly palmBarkMat: THREE.MeshStandardMaterial;
  private readonly palmLeafMat: THREE.MeshStandardMaterial;
  private readonly treeBarkMat: THREE.MeshStandardMaterial;
  private readonly treeLeafMat: THREE.MeshStandardMaterial;
  private readonly shrubMat: THREE.MeshStandardMaterial;
  private readonly grassMat: THREE.MeshStandardMaterial;

  private readonly bldgGrid = new Map<string, Array<{ minX: number; maxX: number; minZ: number; maxZ: number }>>();
  private readonly roadGrid = new Map<string, Array<[number, number, number, number, number]>>();
  private readonly parkPolys: [number, number][][] = [];
  private readonly woodPolys: [number, number][][] = [];
  private readonly loaded = new Map<string, VegChunk>();

  private lastKey = '';
  private lastDraw = -1;
  private readonly GRID = 50;

  constructor(
    buildings: BuildingRecord[],
    roads: RoadRecord[],
    railways: RailwayRecord[],
    parks: ParkRecord[],
    woods: WoodPolygon[],
    terrain: TerrainSystem,
    collision: CollisionSystem,
    chunkSizeM: number,
  ) {
    this.root = new THREE.Group();
    this.root.name = 'pagbilao_tropical_vegetation';
    this.terrain = terrain;
    this.collision = collision;
    this.chunkSizeM = chunkSizeM;

    // 1. Build fast spatial exclusion masks (buildings, roads, PNR rail, parks)
    for (const b of buildings) {
      let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
      for (const [x, z] of b.footprintXZ) {
        if (x < minX) minX = x; if (x > maxX) maxX = x;
        if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
      }
      const pad = 4.2;
      const box = { minX: minX - pad, maxX: maxX + pad, minZ: minZ - pad, maxZ: maxZ + pad };
      for (let gx = Math.floor(box.minX / this.GRID); gx <= Math.floor(box.maxX / this.GRID); gx++) {
        for (let gz = Math.floor(box.minZ / this.GRID); gz <= Math.floor(box.maxZ / this.GRID); gz++) {
          const k = `${gx}_${gz}`;
          let a = this.bldgGrid.get(k); if (!a) { a = []; this.bldgGrid.set(k, a); }
          a.push(box);
        }
      }
    }

    const addSegs = (pts: [number, number][], clearR: number) => {
      for (let i = 0; i < pts.length - 1; i++) {
        const [x1, z1] = pts[i], [x2, z2] = pts[i + 1];
        for (let gx = Math.floor((Math.min(x1, x2) - clearR) / this.GRID); gx <= Math.floor((Math.max(x1, x2) + clearR) / this.GRID); gx++) {
          for (let gz = Math.floor((Math.min(z1, z2) - clearR) / this.GRID); gz <= Math.floor((Math.max(z1, z2) + clearR) / this.GRID); gz++) {
            const k = `${gx}_${gz}`;
            let a = this.roadGrid.get(k); if (!a) { a = []; this.roadGrid.set(k, a); }
            a.push([x1, z1, x2, z2, clearR]);
          }
        }
      }
    };
    for (const r of roads) addSegs(r.ptsXZ, r.widthM * 0.5 + 2.4);
    for (const rl of railways) addSegs(rl.ptsXZ, 4.5);
    for (const p of parks) this.parkPolys.push(p.polygonXZ);
    for (const w of woods) this.woodPolys.push(w.polygonXZ);

    // 2. Shared organic multi-part procedural geometries (zero ugly single-cone repeats!)
    // Curved tapered coconut palm trunk
    this.palmTrunkGeo = new THREE.CylinderGeometry(0.14, 0.28, 10.2, 6, 4);
    const pPos = this.palmTrunkGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pPos.count; i++) {
      const y = pPos.getY(i) + 5.1;
      const t = y / 10.2;
      pPos.setY(i, y);
      pPos.setX(i, pPos.getX(i) + t * t * 1.15);
    }
    this.palmTrunkGeo.computeVertexNormals();

    // Radiating drooping palm frond crown
    this.palmCrownGeo = this.buildPalmCrownGeo();

    // Broadleaf tropical tree trunk & layered organic canopy cluster
    this.treeTrunkGeo = new THREE.CylinderGeometry(0.24, 0.42, 4.6, 6);
    this.treeTrunkGeo.translate(0, 2.3, 0);

    this.treeCanopyGeo = new THREE.DodecahedronGeometry(3.2, 1);
    const cPos = this.treeCanopyGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < cPos.count; i++) {
      const vx = cPos.getX(i), vy = cPos.getY(i), vz = cPos.getZ(i);
      const lump = 0.88 + Math.sin(vx * 1.3 + vz * 1.1) * 0.14 + Math.cos(vy * 1.5) * 0.08;
      cPos.setXYZ(i, vx * lump * 1.15, vy * lump * 0.78 + 5.8, vz * lump * 1.15);
    }
    this.treeCanopyGeo.computeVertexNormals();

    this.shrubGeo = new THREE.IcosahedronGeometry(1.1, 1);
    this.shrubGeo.scale(1.25, 0.72, 1.25);
    this.shrubGeo.translate(0, 0.52, 0);

    this.grassGeo = this.buildGrassTuftGeo();

    // Natural tropical PBR materials
    this.palmBarkMat = new THREE.MeshStandardMaterial({ color: 0x7b6a55, roughness: 0.94, metalness: 0.02 });
    this.palmLeafMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.78, metalness: 0.02, side: THREE.DoubleSide });
    this.treeBarkMat = new THREE.MeshStandardMaterial({ color: 0x564130, roughness: 0.96, metalness: 0.01 });
    this.treeLeafMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.86, metalness: 0.01 });
    this.shrubMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, metalness: 0.01 });
    this.grassMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92, side: THREE.DoubleSide });
  }

  private buildPalmCrownGeo(): THREE.BufferGeometry {
    const pos: number[] = [];
    const fronds = 8;
    for (let f = 0; f < fronds; f++) {
      const a = (f / fronds) * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      const px = -sa * 0.36, pz = ca * 0.36;
      const bx = 1.15, by = 10.1, bz = 0;
      const mLen = 2.0, tipLen = 3.8;
      const mx = bx + ca * mLen, mz = bz + sa * mLen, my = by + 0.65;
      const tx = bx + ca * tipLen, tz = bz + sa * tipLen, ty = by - 0.85;
      // Two arched frond segments (double-sided foliage)
      pos.push(bx - px * 0.5, by, bz - pz * 0.5, bx + px * 0.5, by, bz + pz * 0.5, mx + px, my, mz + pz);
      pos.push(bx - px * 0.5, by, bz - pz * 0.5, mx + px, my, mz + pz, mx - px, my, mz - pz);
      pos.push(mx - px, my, mz - pz, mx + px, my, mz + pz, tx, ty, tz);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    return g;
  }

  private buildGrassTuftGeo(): THREE.BufferGeometry {
    const pos: number[] = [];
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * Math.PI;
      const c = Math.cos(a) * 0.42, s = Math.sin(a) * 0.42;
      pos.push(-c, 0, -s, c, 0, s, 0, 0.55, 0);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    return g;
  }

  private isExcluded(x: number, z: number): boolean {
    // Reject water / coastal mudflats below 2.0 m
    const elev = this.terrain.getElevationMeters(x, z);
    if (elev < 2.0) return true;

    const gk = `${Math.floor(x / this.GRID)}_${Math.floor(z / this.GRID)}`;
    const bList = this.bldgGrid.get(gk);
    if (bList) {
      for (const b of bList) {
        if (x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ) return true;
      }
    }
    const rList = this.roadGrid.get(gk);
    if (rList) {
      for (const s of rList) {
        if (distPtToSegSq(x, z, s[0], s[1], s[2], s[3]) < s[4] * s[4]) return true;
      }
    }
    for (const p of this.parkPolys) {
      if (pointInPoly(x, z, p)) return true;
    }
    return false;
  }

  private inWoodPoly(x: number, z: number): boolean {
    for (const wp of this.woodPolys) {
      if (pointInPoly(x, z, wp)) return true;
    }
    return false;
  }

  public update(focusX: number, focusZ: number, drawDistChunks: number): void {
    const ccx = Math.floor(focusX / this.chunkSizeM);
    const ccz = Math.floor(focusZ / this.chunkSizeM);
    const key = `${ccx}_${ccz}`;
    const vegRadius = Math.min(3, Math.max(2, drawDistChunks));
    if (key === this.lastKey && vegRadius === this.lastDraw) return;
    this.lastKey = key;
    this.lastDraw = vegRadius;

    const needed = new Set<string>();
    for (let dz = -vegRadius; dz <= vegRadius; dz++) {
      for (let dx = -vegRadius; dx <= vegRadius; dx++) {
        needed.add(`${ccx + dx}_${ccz + dz}`);
      }
    }

    for (const [k, ch] of [...this.loaded.entries()]) {
      if (!needed.has(k)) {
        this.collision.removeChunk(`veg_${k}`);
        this.root.remove(ch.group);
        ch.group.traverse((o) => {
          if (o instanceof THREE.InstancedMesh) o.dispose();
        });
        this.loaded.delete(k);
      }
    }

    for (const k of needed) {
      if (!this.loaded.has(k)) {
        const [cx, cz] = k.split('_').map(Number);
        this.spawnChunk(k, cx, cz);
      }
    }

    let total = 0;
    this.loaded.forEach((c) => { total += c.treeCount; });
    this.totalTreesRendered = total;
  }

  private spawnChunk(key: string, cx: number, cz: number): void {
    const seed = Math.abs(((cx * 73856093) ^ (cz * 19349663)) + 98765);
    const rnd = seededRand(seed);
    const x0 = cx * this.chunkSizeM;
    const z0 = cz * this.chunkSizeM;

    // Sample chunk elevation to adapt natural Philippine ecosystem density
    const centerElev = this.terrain.getElevationMeters(x0 + this.chunkSizeM * 0.5, z0 + this.chunkSizeM * 0.5);
    const isUpland = centerElev > 30;
    const isNearBuildings = this.bldgGrid.has(`${Math.floor((x0 + 250) / this.GRID)}_${Math.floor((z0 + 250) / this.GRID)}`);

    const attempts = isUpland ? 340 : isNearBuildings ? 140 : 220;
    const palms: Array<{ x: number; y: number; z: number; s: number; ry: number; col: number }> = [];
    const trees: Array<{ x: number; y: number; z: number; s: number; ry: number; col: number }> = [];
    const shrubs: Array<{ x: number; y: number; z: number; s: number; ry: number; col: number }> = [];
    const grasses: Array<{ x: number; y: number; z: number; s: number; ry: number; col: number }> = [];
    const colliders: Array<{ x: number; z: number; radius: number }> = [];

    const treePalette = [0x2e5e26, 0x3b702e, 0x487d33, 0x265222, 0x568a38];
    const palmPalette = [0x4c7c32, 0x588a38, 0x3f6e2a];
    const shrubPalette = [0x3d702a, 0x4e8234, 0x5d8d3b];
    const bloomPalette = [0xc83e74, 0xd95965, 0xe08d38, 0xd94b91];
    const grassPalette = [0x598c36, 0x6b9a3d, 0x4a782d];

    for (let i = 0; i < attempts; i++) {
      const wx = x0 + rnd() * this.chunkSizeM;
      const wz = z0 + rnd() * this.chunkSizeM;
      if (this.isExcluded(wx, wz)) continue;

      const elev = this.terrain.getElevationMeters(wx, wz);
      const wy = this.terrain.getSurfaceY(wx, wz);
      const inWood = this.inWoodPoly(wx, wz);
      const r = rnd();

      const coastalPalmChance = elev < 22 ? 0.56 : elev < 65 ? 0.28 : 0.08;
      if (r < coastalPalmChance && !inWood) {
        const sc = 0.78 + rnd() * 0.52;
        palms.push({ x: wx, y: wy - 0.15, z: wz, s: sc, ry: rnd() * Math.PI * 2, col: palmPalette[(rnd() * palmPalette.length) | 0] });
        colliders.push({ x: wx, z: wz, radius: 0.35 * sc });
      } else if (r < 0.72 || inWood) {
        const sc = 0.75 + rnd() * 0.85;
        trees.push({ x: wx, y: wy - 0.2, z: wz, s: sc, ry: rnd() * Math.PI * 2, col: treePalette[(rnd() * treePalette.length) | 0] });
        colliders.push({ x: wx, z: wz, radius: 0.42 * sc });
      } else if (r < 0.90) {
        const useBloom = isNearBuildings && !inWood && rnd() < 0.28;
        const pal = useBloom ? bloomPalette : shrubPalette;
        shrubs.push({ x: wx, y: wy - 0.05, z: wz, s: 0.7 + rnd() * 0.9, ry: rnd() * Math.PI * 2, col: pal[(rnd() * pal.length) | 0] });
      } else {
        grasses.push({ x: wx, y: wy, z: wz, s: 0.8 + rnd() * 0.8, ry: rnd() * Math.PI * 2, col: grassPalette[(rnd() * grassPalette.length) | 0] });
      }
    }

    // Add lush natural grass & tropical fern tufts across open ground around chunk
    for (let g = 0; g < 300; g++) {
      const wx = x0 + rnd() * this.chunkSizeM;
      const wz = z0 + rnd() * this.chunkSizeM;
      if (this.isExcluded(wx, wz)) continue;
      grasses.push({ x: wx, y: this.terrain.getSurfaceY(wx, wz), z: wz, s: 0.8 + rnd() * 0.9, ry: rnd() * Math.PI * 2, col: grassPalette[(rnd() * grassPalette.length) | 0] });
    }

    const grp = new THREE.Group();
    const dummy = new THREE.Object3D();
    const col = new THREE.Color();

    if (palms.length > 0) {
      const trunkInst = new THREE.InstancedMesh(this.palmTrunkGeo, this.palmBarkMat, palms.length);
      const crownInst = new THREE.InstancedMesh(this.palmCrownGeo, this.palmLeafMat, palms.length);
      trunkInst.castShadow = true;
      crownInst.castShadow = true;
      palms.forEach((p, i) => {
        dummy.position.set(p.x, p.y, p.z);
        dummy.rotation.set(0, p.ry, 0);
        dummy.scale.setScalar(p.s);
        dummy.updateMatrix();
        trunkInst.setMatrixAt(i, dummy.matrix);
        crownInst.setMatrixAt(i, dummy.matrix);
        crownInst.setColorAt(i, col.setHex(p.col));
      });
      if (crownInst.instanceColor) crownInst.instanceColor.needsUpdate = true;
      grp.add(trunkInst, crownInst);
    }

    if (trees.length > 0) {
      const trunkInst = new THREE.InstancedMesh(this.treeTrunkGeo, this.treeBarkMat, trees.length);
      const leafInst = new THREE.InstancedMesh(this.treeCanopyGeo, this.treeLeafMat, trees.length);
      trunkInst.castShadow = true;
      leafInst.castShadow = true;
      trees.forEach((t, i) => {
        dummy.position.set(t.x, t.y, t.z);
        dummy.rotation.set(0, t.ry, 0);
        dummy.scale.setScalar(t.s);
        dummy.updateMatrix();
        trunkInst.setMatrixAt(i, dummy.matrix);
        leafInst.setMatrixAt(i, dummy.matrix);
        leafInst.setColorAt(i, col.setHex(t.col));
      });
      if (leafInst.instanceColor) leafInst.instanceColor.needsUpdate = true;
      grp.add(trunkInst, leafInst);
    }

    if (shrubs.length > 0) {
      const shInst = new THREE.InstancedMesh(this.shrubGeo, this.shrubMat, shrubs.length);
      shrubs.forEach((s, i) => {
        dummy.position.set(s.x, s.y, s.z);
        dummy.rotation.set(0, s.ry, 0);
        dummy.scale.setScalar(s.s);
        dummy.updateMatrix();
        shInst.setMatrixAt(i, dummy.matrix);
        shInst.setColorAt(i, col.setHex(s.col));
      });
      if (shInst.instanceColor) shInst.instanceColor.needsUpdate = true;
      grp.add(shInst);
    }

    if (grasses.length > 0) {
      const grInst = new THREE.InstancedMesh(this.grassGeo, this.grassMat, grasses.length);
      grasses.forEach((gr, i) => {
        dummy.position.set(gr.x, gr.y, gr.z);
        dummy.rotation.set(0, gr.ry, 0);
        dummy.scale.setScalar(gr.s);
        dummy.updateMatrix();
        grInst.setMatrixAt(i, dummy.matrix);
        grInst.setColorAt(i, col.setHex(gr.col));
      });
      if (grInst.instanceColor) grInst.instanceColor.needsUpdate = true;
      grp.add(grInst);
    }

    this.root.add(grp);
    if (colliders.length > 0) {
      this.collision.addChunkCircles(`veg_${key}`, colliders);
    }
    this.loaded.set(key, { key, group: grp, treeCount: palms.length + trees.length });
  }

  public dispose(): void {
    this.loaded.forEach((c) => {
      this.collision.removeChunk(`veg_${c.key}`);
      c.group.traverse((o) => {
        if (o instanceof THREE.InstancedMesh) o.dispose();
      });
      this.root.remove(c.group);
    });
    this.loaded.clear();
    this.palmTrunkGeo.dispose();
    this.palmCrownGeo.dispose();
    this.treeTrunkGeo.dispose();
    this.treeCanopyGeo.dispose();
    this.shrubGeo.dispose();
    this.grassGeo.dispose();
    this.palmBarkMat.dispose();
    this.palmLeafMat.dispose();
    this.treeBarkMat.dispose();
    this.treeLeafMat.dispose();
    this.shrubMat.dispose();
    this.grassMat.dispose();
  }
}
