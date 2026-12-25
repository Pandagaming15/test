import * as THREE from 'three';
import type {
  BridgeRecord,
  BuildingRecord,
  DaunganEnvironment,
  LandmarkRecord,
  ParkRecord,
  RailwayRecord,
  RoadRecord,
} from '../types/game';
import type { TerrainSystem } from './TerrainSystem';
import type { CollisionSystem } from '../game/CollisionSystem';
import type { BarangaySystem } from './BarangaySystem';
import type { GeoCoordinateSystem } from './GeoCoordinateSystem';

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

function makeInfillFacadeTex(
  wallHex: string,
  kind: 'concrete' | 'wood' | 'sawali' | 'shop',
  shopVariant = 0,
): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = wallHex;
  ctx.fillRect(0, 0, 128, 128);

  if (kind === 'wood') {
    for (let y = 0; y < 128; y += 10) {
      ctx.fillStyle = 'rgba(0,0,0,0.13)';
      ctx.fillRect(0, y, 128, 1.5);
    }
  } else if (kind === 'sawali') {
    // Woven bamboo mat pattern (classic Bahay Kubo wall)
    for (let y = 0; y < 128; y += 8) {
      for (let x = 0; x < 128; x += 8) {
        const alt = ((x / 8) + (y / 8)) % 2 === 0;
        ctx.fillStyle = alt ? 'rgba(196,154,90,0.38)' : 'rgba(110,76,38,0.28)';
        ctx.fillRect(x, y, 8, 8);
      }
    }
  } else {
    for (let i = 0; i < 650; i++) {
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.04)';
      ctx.fillRect((i * 37) % 128, (i * 53) % 128, 2, 2);
    }
  }

  // Lower damp-course trim
  ctx.fillStyle = 'rgba(52,48,44,0.28)';
  ctx.fillRect(0, 118, 128, 10);

  if (kind === 'shop') {
    const signColors = ['#c62828', '#1565c0', '#ef6c00', '#2e7d32'];
    const signLabels = ['SARI-SARI', 'TINDAHAN', 'LOAD · ICE', 'MERIENDA'];
    const sCol = signColors[shopVariant % signColors.length];
    const sLbl = signLabels[shopVariant % signLabels.length];

    // Bright painted Filipino store fascia banner
    ctx.fillStyle = sCol;
    ctx.fillRect(6, 20, 116, 22);
    ctx.strokeStyle = '#ffd54f';
    ctx.lineWidth = 2;
    ctx.strokeRect(7, 21, 114, 20);
    ctx.fillStyle = '#fff8dc';
    ctx.font = 'bold 13px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(sLbl, 64, 31.5);

    // Storefront counter grille + colorful hanging snack/shampoo sachets
    ctx.fillStyle = '#2d3a44';
    ctx.fillRect(14, 52, 64, 54);
    ctx.fillStyle = 'rgba(255,236,195,0.2)';
    ctx.fillRect(18, 56, 56, 24);
    for (let x = 22; x < 74; x += 8) {
      ctx.fillStyle = '#73828c';
      ctx.fillRect(x, 56, 2, 48);
    }
    const sachetCols = ['#f44336', '#ffeb3b', '#2196f3', '#4caf50', '#ff9800', '#e91e63'];
    for (let s = 0; s < 5; s++) {
      for (let r = 0; r < 3; r++) {
        ctx.fillStyle = sachetCols[(s * 3 + r + shopVariant) % sachetCols.length];
        ctx.fillRect(19 + s * 11, 56 + r * 8, 6, 6);
      }
    }
    // Lower painted counter panel
    ctx.fillStyle = sCol;
    ctx.fillRect(14, 92, 64, 16);
    // Wooden doorway
    ctx.fillStyle = '#4e3727';
    ctx.fillRect(88, 50, 26, 68);
  } else if (kind === 'sawali') {
    // Classic bamboo-framed awning window & narrow door
    ctx.fillStyle = '#3b2b1e';
    ctx.fillRect(22, 34, 30, 26);
    ctx.fillRect(76, 34, 30, 26);
    ctx.fillStyle = '#6f4e32';
    ctx.fillRect(25, 37, 24, 20);
    ctx.fillRect(79, 37, 24, 20);
    ctx.fillStyle = '#4d321d';
    ctx.fillRect(52, 68, 24, 52);
  } else {
    // Residential upper/lower jalousie windows & doorway
    ctx.fillStyle = '#2d3b46';
    ctx.fillRect(18, 22, 28, 28);
    ctx.fillRect(82, 22, 28, 28);
    ctx.fillStyle = '#537385';
    ctx.fillRect(21, 25, 22, 22);
    ctx.fillRect(85, 25, 22, 22);
    // Horizontal jalousie louver lines
    ctx.fillStyle = 'rgba(255,255,255,0.25)';
    for (let ly = 29; ly < 46; ly += 4) {
      ctx.fillRect(21, ly, 22, 1);
      ctx.fillRect(85, ly, 22, 1);
    }
    ctx.fillStyle = '#4e3727';
    ctx.fillRect(50, 62, 28, 58);
    ctx.fillStyle = '#6f5039';
    ctx.fillRect(53, 66, 22, 54);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeInfillRoofTex(hex: string, isThatch = false): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = hex;
  ctx.fillRect(0, 0, 64, 64);
  if (isThatch) {
    for (let y = 0; y < 64; y += 4) {
      ctx.fillStyle = y % 8 === 0 ? 'rgba(0,0,0,0.16)' : 'rgba(255,228,160,0.12)';
      ctx.fillRect(0, y, 64, 2);
    }
    for (let i = 0; i < 160; i++) {
      ctx.fillStyle = i % 2 === 0 ? 'rgba(70,46,20,0.22)' : 'rgba(220,180,104,0.18)';
      ctx.fillRect((i * 19) % 64, (i * 29) % 64, 2, 5);
    }
  } else {
    for (let x = 0; x < 64; x += 5) {
      ctx.fillStyle = 'rgba(0,0,0,0.15)';
      ctx.fillRect(x, 0, 1.5, 64);
      ctx.fillStyle = 'rgba(255,255,255,0.08)';
      ctx.fillRect(x + 2, 0, 1, 64);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  return tex;
}

interface PopChunk {
  key: string;
  group: THREE.Group;
  buildingCount: number;
  poleCount: number;
  propCount: number;
}

interface Box2D {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

interface WaterPolyItem {
  box: Box2D;
  pts: [number, number][];
}

/**
 * Chunked Procedural World Population & Roadside Life System for Pagbilao, Quezon.
 *
 * Fills empty stretches across all 27 barangays (especially the 16 barangays with 0-25
 * mapped OSM footprints) with:
 *  - Strictly leveled Filipino residential houses, wood cottages, 2-storey homes & sari-sari stores
 *    (each anchored on a solid concrete retaining plinth spanning below minY - 1.5 m)
 *  - Concrete electrical utility poles, crossarms, streetlamps & sagging overhead wires along paved roads
 *  - Instanced CHB yard fences, parked tricycles, market umbrellas & benches
 *
 * Strictly avoids overlapping existing OSM buildings, landmarks, Daungan permanent zone,
 * parks, railways, bridges, water bodies, coastal flats (< 2.2 m), and steep cliffs (> 20 deg).
 */
export class WorldPopulateSystem {
  public readonly root: THREE.Group;
  public totalInfillBuildings = 0;
  public totalUtilityPoles = 0;
  public totalProps = 0;

  private readonly terrain: TerrainSystem;
  private readonly collision: CollisionSystem;
  private readonly boundaries: BarangaySystem;
  private readonly coords: GeoCoordinateSystem;
  private readonly chunkSizeM: number;
  private readonly daunganExclude: { x: number; z: number; rSq: number } | null;

  private readonly GRID = 40;
  private readonly bldgGrid = new Map<string, Box2D[]>();
  private readonly roadGrid = new Map<string, Array<[number, number, number, number, number]>>();
  private readonly roadsByChunk = new Map<string, RoadRecord[]>();
  private readonly waterGrid = new Map<string, WaterPolyItem[]>();
  private readonly parkPolys: Array<{ box: Box2D; pts: [number, number][] }> = [];
  private readonly loaded = new Map<string, PopChunk>();

  // Shared materials & textures (low VRAM & fast draw calls)
  private readonly textures: THREE.Texture[] = [];
  private readonly wallMats: THREE.MeshStandardMaterial[] = [];
  private readonly woodMat: THREE.MeshStandardMaterial;
  private readonly sawaliMat: THREE.MeshStandardMaterial;
  private readonly shopMats: THREE.MeshStandardMaterial[] = [];
  private readonly roofMats: THREE.MeshStandardMaterial[] = [];
  private readonly nipaRoofMat: THREE.MeshStandardMaterial;
  private readonly plinthMat: THREE.MeshStandardMaterial;
  private readonly fenceMat: THREE.MeshStandardMaterial;
  private readonly poleMat: THREE.MeshStandardMaterial;
  private readonly metalMat: THREE.MeshStandardMaterial;
  private readonly chromeMat: THREE.MeshStandardMaterial;
  private readonly lampMat: THREE.MeshStandardMaterial;
  private readonly wireMat: THREE.LineBasicMaterial;
  private readonly trikeBodyMat: THREE.MeshStandardMaterial;
  private readonly jeepBodyMat: THREE.MeshStandardMaterial;
  private readonly jeepRoofMat: THREE.MeshStandardMaterial;
  private readonly tireMat: THREE.MeshStandardMaterial;
  private readonly umbrellaMat: THREE.MeshStandardMaterial;
  private readonly benchMat: THREE.MeshStandardMaterial;
  private readonly pennantMat: THREE.MeshStandardMaterial;
  private readonly drumMat: THREE.MeshStandardMaterial;
  private readonly shedPaintMat: THREE.MeshStandardMaterial;

  // Shared geometries
  private readonly unitBoxGeo = new THREE.BoxGeometry(1, 1, 1);
  private readonly roofHipGeo: THREE.BufferGeometry;
  private readonly poleGeo = new THREE.CylinderGeometry(0.11, 0.17, 7.8, 6);
  private readonly crossarmGeo = new THREE.BoxGeometry(1.5, 0.12, 0.12);
  private readonly lampGeo = new THREE.BoxGeometry(0.28, 0.14, 0.55);
  private readonly postGeo = new THREE.CylinderGeometry(0.06, 0.06, 2.4, 5);
  private readonly trikeCabGeo = new THREE.BoxGeometry(1.32, 1.32, 1.65);
  private readonly trikeRoofGeo = new THREE.BoxGeometry(1.55, 0.12, 1.9);
  private readonly trikeWheelGeo = new THREE.CylinderGeometry(0.26, 0.26, 0.14, 8);
  private readonly jeepBodyGeo = new THREE.BoxGeometry(1.96, 1.55, 4.9);
  private readonly jeepRoofGeo = new THREE.BoxGeometry(2.04, 0.24, 3.8);
  private readonly jeepGrilleGeo = new THREE.BoxGeometry(1.92, 0.72, 0.18);
  private readonly jeepWheelGeo = new THREE.CylinderGeometry(0.36, 0.36, 0.22, 10);
  private readonly umbrellaTopGeo = new THREE.ConeGeometry(1.45, 0.52, 8);
  private readonly umbrellaPoleGeo = new THREE.CylinderGeometry(0.04, 0.04, 2.35, 6);
  private readonly benchGeo = new THREE.BoxGeometry(1.6, 0.45, 0.45);
  private readonly drumGeo = new THREE.CylinderGeometry(0.28, 0.28, 0.88, 10);
  private readonly pennantGeo: THREE.BufferGeometry;

  private lastKey = '';
  private lastDraw = -1;
  private showBuildings = true;

  constructor(
    buildings: BuildingRecord[],
    landmarks: LandmarkRecord[],
    roads: RoadRecord[],
    railways: RailwayRecord[],
    bridges: BridgeRecord[],
    parks: ParkRecord[],
    waterPolygons: Array<{ ptsXZ: [number, number][] }>,
    daunganEnv: DaunganEnvironment | null | undefined,
    terrain: TerrainSystem,
    collision: CollisionSystem,
    boundaries: BarangaySystem,
    coords: GeoCoordinateSystem,
    chunkSizeM: number,
  ) {
    this.root = new THREE.Group();
    this.root.name = 'pagbilao_world_populate';
    this.terrain = terrain;
    this.collision = collision;
    this.boundaries = boundaries;
    this.coords = coords;
    this.chunkSizeM = chunkSizeM;

    if (daunganEnv) {
      this.daunganExclude = {
        x: daunganEnv.centerXZ[0],
        z: daunganEnv.centerXZ[1],
        rSq: 185 * 185,
      };
    } else {
      this.daunganExclude = null;
    }

    // Prepare upright hip roof geometry (ConeGeometry 4-sided guaranteed upward normals)
    this.roofHipGeo = new THREE.ConeGeometry(1, 1, 4);
    this.roofHipGeo.rotateY(Math.PI / 4);
    this.roofHipGeo.scale(0.72, 1, 0.72);
    this.poleGeo.translate(0, 3.9, 0);
    this.postGeo.translate(0, 1.2, 0);
    this.trikeWheelGeo.rotateZ(Math.PI / 2);
    this.jeepWheelGeo.rotateZ(Math.PI / 2);
    this.umbrellaPoleGeo.translate(0, 1.17, 0);
    this.umbrellaTopGeo.translate(0, 2.45, 0);
    this.benchGeo.translate(0, 0.22, 0);
    this.drumGeo.translate(0, 0.44, 0);

    this.pennantGeo = new THREE.BufferGeometry();
    this.pennantGeo.setAttribute(
      'position',
      new THREE.Float32BufferAttribute([-0.24, 0, 0, 0.24, 0, 0, 0, -0.46, 0], 3),
    );
    this.pennantGeo.computeVertexNormals();

    // Build shared materials with warm Philippine pastel house & roof palettes
    const wallHexes = ['#ebe0c9', '#d2e2cf', '#f0d4b8', '#cbe0e8', '#dfd8c8', '#f2e4b8', '#e8ced0'];
    for (const h of wallHexes) {
      const t = makeInfillFacadeTex(h, 'concrete');
      this.textures.push(t);
      this.wallMats.push(new THREE.MeshStandardMaterial({ map: t, roughness: 0.86, metalness: 0.02 }));
    }
    const wt = makeInfillFacadeTex('#8f6e52', 'wood');
    this.textures.push(wt);
    this.woodMat = new THREE.MeshStandardMaterial({ map: wt, roughness: 0.9, metalness: 0.01 });

    const swt = makeInfillFacadeTex('#b8925a', 'sawali');
    this.textures.push(swt);
    this.sawaliMat = new THREE.MeshStandardMaterial({ map: swt, roughness: 0.94, metalness: 0.0 });

    const shopHexes = ['#f0dfc4', '#d7e6d6', '#e8e4da', '#f2dfc8'];
    shopHexes.forEach((h, idx) => {
      const st = makeInfillFacadeTex(h, 'shop', idx);
      this.textures.push(st);
      this.shopMats.push(new THREE.MeshStandardMaterial({ map: st, roughness: 0.82, metalness: 0.04 }));
    });

    for (const h of ['#9b3d33', '#b05635', '#346347', '#2f5378', '#5c6670', '#a64438']) {
      const rt = makeInfillRoofTex(h);
      this.textures.push(rt);
      this.roofMats.push(new THREE.MeshStandardMaterial({ map: rt, roughness: 0.54, metalness: 0.34 }));
    }
    const nt = makeInfillRoofTex('#8c6d42', true);
    this.textures.push(nt);
    this.nipaRoofMat = new THREE.MeshStandardMaterial({ map: nt, roughness: 0.96, metalness: 0.0 });

    this.plinthMat = new THREE.MeshStandardMaterial({ color: 0x76746c, roughness: 0.95, metalness: 0.02 });
    this.fenceMat = new THREE.MeshStandardMaterial({ color: 0xb8b2a5, roughness: 0.94, metalness: 0.02 });
    this.poleMat = new THREE.MeshStandardMaterial({ color: 0x8e8d87, roughness: 0.92, metalness: 0.03 });
    this.metalMat = new THREE.MeshStandardMaterial({ color: 0x3b4248, roughness: 0.55, metalness: 0.55 });
    this.chromeMat = new THREE.MeshStandardMaterial({ color: 0xd9e0e5, roughness: 0.25, metalness: 0.85 });
    this.lampMat = new THREE.MeshStandardMaterial({ color: 0xfff0c2, emissive: 0xffd175, emissiveIntensity: 0.72 });
    this.wireMat = new THREE.LineBasicMaterial({ color: 0x20252a, transparent: true, opacity: 0.72 });
    this.trikeBodyMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.48, metalness: 0.28 });
    this.jeepBodyMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.42, metalness: 0.32 });
    this.jeepRoofMat = new THREE.MeshStandardMaterial({ color: 0xf0ede6, roughness: 0.5, metalness: 0.2 });
    this.tireMat = new THREE.MeshStandardMaterial({ color: 0x222528, roughness: 0.9 });
    this.umbrellaMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.78 });
    this.benchMat = new THREE.MeshStandardMaterial({ color: 0x734e31, roughness: 0.88 });
    this.pennantMat = new THREE.MeshStandardMaterial({ color: 0xffffff, side: THREE.DoubleSide, roughness: 0.78 });
    this.drumMat = new THREE.MeshStandardMaterial({ color: 0x1e6ab0, roughness: 0.45, metalness: 0.1 });
    this.shedPaintMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.78, metalness: 0.05 });

    // Spatial exclusion masks
    const addBox = (minX: number, maxX: number, minZ: number, maxZ: number, pad: number) => {
      const box = { minX: minX - pad, maxX: maxX + pad, minZ: minZ - pad, maxZ: maxZ + pad };
      for (let gx = Math.floor(box.minX / this.GRID); gx <= Math.floor(box.maxX / this.GRID); gx++) {
        for (let gz = Math.floor(box.minZ / this.GRID); gz <= Math.floor(box.maxZ / this.GRID); gz++) {
          const k = `${gx}_${gz}`;
          let a = this.bldgGrid.get(k);
          if (!a) { a = []; this.bldgGrid.set(k, a); }
          a.push(box);
        }
      }
    };

    for (const b of buildings) {
      let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
      for (const [x, z] of b.footprintXZ) {
        if (x < minX) minX = x; if (x > maxX) maxX = x;
        if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
      }
      addBox(minX, maxX, minZ, maxZ, 9.5);
    }
    for (const lm of landmarks) {
      addBox(lm.worldXZ[0], lm.worldXZ[0], lm.worldXZ[1], lm.worldXZ[1], 13.0);
    }
    for (const br of bridges) {
      addBox(br.centerXZ[0], br.centerXZ[0], br.centerXZ[1], br.centerXZ[1], 16.0);
    }

    const addSegs = (pts: [number, number][], clearR: number) => {
      for (let i = 0; i < pts.length - 1; i++) {
        const [x1, z1] = pts[i], [x2, z2] = pts[i + 1];
        for (let gx = Math.floor((Math.min(x1, x2) - clearR) / this.GRID); gx <= Math.floor((Math.max(x1, x2) + clearR) / this.GRID); gx++) {
          for (let gz = Math.floor((Math.min(z1, z2) - clearR) / this.GRID); gz <= Math.floor((Math.max(z1, z2) + clearR) / this.GRID); gz++) {
            const k = `${gx}_${gz}`;
            let a = this.roadGrid.get(k);
            if (!a) { a = []; this.roadGrid.set(k, a); }
            a.push([x1, z1, x2, z2, clearR]);
          }
        }
      }
    };
    for (const r of roads) {
      addSegs(r.ptsXZ, r.widthM * 0.5 + 3.6);
      if (r.ptsXZ.length >= 2) {
        const mid = r.ptsXZ[Math.floor(r.ptsXZ.length / 2)];
        const ck = `${Math.floor(mid[0] / this.chunkSizeM)}_${Math.floor(mid[1] / this.chunkSizeM)}`;
        let arr = this.roadsByChunk.get(ck);
        if (!arr) { arr = []; this.roadsByChunk.set(ck, arr); }
        arr.push(r);
      }
    }
    for (const rl of railways) addSegs(rl.ptsXZ, 6.5);

    for (const p of parks) {
      let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
      for (const [x, z] of p.polygonXZ) {
        if (x < minX) minX = x; if (x > maxX) maxX = x;
        if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
      }
      this.parkPolys.push({ box: { minX, maxX, minZ, maxZ }, pts: p.polygonXZ });
    }

    for (const wp of waterPolygons) {
      if (!wp.ptsXZ || wp.ptsXZ.length < 3) continue;
      let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
      for (const [x, z] of wp.ptsXZ) {
        if (x < minX) minX = x; if (x > maxX) maxX = x;
        if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
      }
      const item: WaterPolyItem = { box: { minX, maxX, minZ, maxZ }, pts: wp.ptsXZ };
      for (let gx = Math.floor(minX / this.GRID); gx <= Math.floor(maxX / this.GRID); gx++) {
        for (let gz = Math.floor(minZ / this.GRID); gz <= Math.floor(maxZ / this.GRID); gz++) {
          const k = `${gx}_${gz}`;
          let a = this.waterGrid.get(k);
          if (!a) { a = []; this.waterGrid.set(k, a); }
          a.push(item);
        }
      }
    }
  }

  private isLotBlocked(x: number, z: number, halfSpan: number): boolean {
    if (this.daunganExclude) {
      const dx = x - this.daunganExclude.x;
      const dz = z - this.daunganExclude.z;
      if (dx * dx + dz * dz < this.daunganExclude.rSq) return true;
    }

    const elev = this.terrain.getElevationMeters(x, z);
    if (elev < 2.2) return true;
    if (this.terrain.getSlopeDeg(x, z) > 20) return true;

    const gx0 = Math.floor((x - halfSpan) / this.GRID);
    const gx1 = Math.floor((x + halfSpan) / this.GRID);
    const gz0 = Math.floor((z - halfSpan) / this.GRID);
    const gz1 = Math.floor((z + halfSpan) / this.GRID);

    for (let gx = gx0; gx <= gx1; gx++) {
      for (let gz = gz0; gz <= gz1; gz++) {
        const k = `${gx}_${gz}`;
        const bl = this.bldgGrid.get(k);
        if (bl) {
          for (const b of bl) {
            if (x + halfSpan >= b.minX && x - halfSpan <= b.maxX && z + halfSpan >= b.minZ && z - halfSpan <= b.maxZ) {
              return true;
            }
          }
        }
        const wl = this.waterGrid.get(k);
        if (wl) {
          for (const w of wl) {
            if (x >= w.box.minX - 2 && x <= w.box.maxX + 2 && z >= w.box.minZ - 2 && z <= w.box.maxZ + 2) {
              if (pointInPoly(x, z, w.pts)) return true;
            }
          }
        }
        const rl = this.roadGrid.get(k);
        if (rl) {
          for (const s of rl) {
            const minR = s[4] + halfSpan * 0.45;
            if (distPtToSegSq(x, z, s[0], s[1], s[2], s[3]) < minR * minR) return true;
          }
        }
      }
    }

    for (const p of this.parkPolys) {
      if (x >= p.box.minX - 3 && x <= p.box.maxX + 3 && z >= p.box.minZ - 3 && z <= p.box.maxZ + 3) {
        if (pointInPoly(x, z, p.pts)) return true;
      }
    }
    return false;
  }

  public setVisible(visible: boolean): void {
    this.showBuildings = visible;
    this.root.visible = visible;
  }

  public getPickableObjects(): THREE.Object3D[] {
    if (!this.showBuildings) return [];
    const out: THREE.Object3D[] = [];
    this.loaded.forEach((c) => out.push(c.group));
    return out;
  }

  public update(focusX: number, focusZ: number, drawDistChunks: number): void {
    const ccx = Math.floor(focusX / this.chunkSizeM);
    const ccz = Math.floor(focusZ / this.chunkSizeM);
    const key = `${ccx}_${ccz}`;
    const radius = Math.min(2, Math.max(1, drawDistChunks - 1));
    if (key === this.lastKey && radius === this.lastDraw) return;
    this.lastKey = key;
    this.lastDraw = radius;

    const needed = new Set<string>();
    for (let dz = -radius; dz <= radius; dz++) {
      for (let dx = -radius; dx <= radius; dx++) {
        const k = `${ccx + dx}_${ccz + dz}`;
        if (this.roadsByChunk.has(k)) needed.add(k);
      }
    }

    for (const [k, ch] of [...this.loaded.entries()]) {
      if (!needed.has(k)) {
        this.collision.removeChunk(`pop_${k}`);
        this.root.remove(ch.group);
        ch.group.traverse((o) => {
          if (o instanceof THREE.InstancedMesh) o.dispose();
          else if (o instanceof THREE.LineSegments) o.geometry.dispose();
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

    let b = 0, p = 0, pr = 0;
    this.loaded.forEach((c) => { b += c.buildingCount; p += c.poleCount; pr += c.propCount; });
    this.totalInfillBuildings = b;
    this.totalUtilityPoles = p;
    this.totalProps = pr;
  }

  private spawnChunk(key: string, cx: number, cz: number): void {
    const roads = this.roadsByChunk.get(key);
    if (!roads || roads.length === 0) return;

    const seed = Math.abs(((cx * 19349663) ^ (cz * 83492791)) + 424242);
    const rnd = seededRand(seed);
    const grp = new THREE.Group();
    grp.name = `world_populate_${key}`;

    const placedLots: Array<{ x: number; z: number; r: number }> = [];
    const wireCoords: number[] = [];
    const poles: Array<{ x: number; y: number; z: number; ry: number; hasLamp: boolean }> = [];
    const fences: Array<{ x: number; y: number; z: number; len: number; ry: number }> = [];
    const trikes: Array<{ x: number; y: number; z: number; ry: number; col: number }> = [];
    const jeepneys: Array<{ x: number; y: number; z: number; ry: number; col: number }> = [];
    const sheds: Array<{ x: number; y: number; z: number; ry: number; col: number }> = [];
    const drums: Array<{ x: number; y: number; z: number }> = [];
    const pennants: Array<{ x: number; y: number; z: number; ry: number; col: number }> = [];
    const umbrellas: Array<{ x: number; y: number; z: number; col: number }> = [];
    const benches: Array<{ x: number; y: number; z: number; ry: number }> = [];
    const bldgColliders: BuildingRecord[] = [];
    const baseHeights = new Map<string, number>();

    const trikePalette = [0xe0a224, 0x1d68a8, 0x2f8a4e, 0xc93b32, 0xe87b22];
    const jeepPalette = [0xc92c2c, 0x1b5eb0, 0xe09f1f, 0x24824f, 0xd96226];
    const umbPalette = [0xc94238, 0x2a6c9e, 0xd4962a, 0x3c8252];
    const fiestaPalette = [0xe03c31, 0xf2c94c, 0x1e60b8, 0x2eb872, 0xf8f8f5, 0xf0802e];
    const shedPalette = [0x1c68ab, 0xc89a2c, 0x2f7d4d];
    const maxHousesPerChunk = 34;
    let houseCount = 0;

    for (const r of roads) {
      if (r.roadClass === 'footpath' || r.isBridge || r.ptsXZ.length < 2) continue;
      const isMajor = r.roadClass === 'national' || r.roadClass === 'provincial' || r.roadClass === 'municipal';
      const isLocal = r.roadClass === 'residential' || r.roadClass === 'barangay';
      const halfW = r.widthM * 0.5;

      let prevPoleTop: THREE.Vector3 | null = null;
      let runSincePole = 20;
      let runSinceLot = 8;
      let lotIdx = 0;

      for (let i = 0; i < r.ptsXZ.length - 1; i++) {
        const [x0, z0] = r.ptsXZ[i];
        const [x1, z1] = r.ptsXZ[i + 1];
        const segLen = Math.hypot(x1 - x0, z1 - z0);
        if (segLen < 4) continue;
        const tx = (x1 - x0) / segLen;
        const tz = (z1 - z0) / segLen;
        const nx = -tz;
        const nz = tx;
        const roadRy = Math.atan2(tx, tz);

        // 1. Concrete utility poles + overhead power lines along paved streets
        const poleSpacing = isMajor ? 40 : 48;
        if (isMajor || isLocal || r.surface === 'concrete' || r.surface === 'asphalt') {
          let dist = poleSpacing - runSincePole;
          while (dist <= segLen) {
            const px = x0 + tx * dist + nx * (halfW + 1.25);
            const pz = z0 + tz * dist + nz * (halfW + 1.25);
            const elev = this.terrain.getElevationMeters(px, pz);
            if (elev >= 1.5 && poles.length < 52) {
              const py = this.terrain.getSurfaceY(px, pz);
              const top = new THREE.Vector3(px, py + 7.45, pz);
              poles.push({ x: px, y: py, z: pz, ry: roadRy, hasLamp: isMajor || lotIdx % 2 === 0 });
              if (prevPoleTop && prevPoleTop.distanceTo(top) < 62) {
                const mid = prevPoleTop.clone().lerp(top, 0.5);
                mid.y -= 0.72; // Realistic sagging overhead cable
                wireCoords.push(
                  prevPoleTop.x, prevPoleTop.y, prevPoleTop.z, mid.x, mid.y, mid.z,
                  mid.x, mid.y, mid.z, top.x, top.y, top.z,
                );
              }
              prevPoleTop = top;

              // Festive Filipino banderitas strung overhead across paved barangay & town streets!
              if (pennants.length < 220 && (isLocal || isMajor) && poles.length % 2 === 0) {
                const ox = px - nx * (halfW * 2 + 2.5);
                const oz = pz - nz * (halfW * 2 + 2.5);
                const oElev = this.terrain.getElevationMeters(ox, oz);
                if (oElev >= 1.5) {
                  const oy = this.terrain.getSurfaceY(ox, oz);
                  const a = new THREE.Vector3(px, py + 6.1, pz);
                  const b = new THREE.Vector3(ox, oy + 6.1, oz);
                  const segCount = 6;
                  const sag = 0.85;
                  for (let s = 0; s < segCount; s++) {
                    const t0 = s / segCount;
                    const t1 = (s + 1) / segCount;
                    const c0 = a.clone().lerp(b, t0);
                    const c1 = a.clone().lerp(b, t1);
                    c0.y -= Math.sin(t0 * Math.PI) * sag;
                    c1.y -= Math.sin(t1 * Math.PI) * sag;
                    wireCoords.push(c0.x, c0.y, c0.z, c1.x, c1.y, c1.z);
                  }
                  const spanLen = a.distanceTo(b);
                  const fCount = Math.min(14, Math.max(5, Math.floor(spanLen / 1.15)));
                  const spanRy = Math.atan2(b.x - a.x, b.z - a.z) + Math.PI / 2;
                  for (let f = 1; f < fCount; f++) {
                    const t = f / fCount;
                    const fp = a.clone().lerp(b, t);
                    fp.y -= Math.sin(t * Math.PI) * sag;
                    pennants.push({
                      x: fp.x,
                      y: fp.y,
                      z: fp.z,
                      ry: spanRy,
                      col: fiestaPalette[(f + poles.length) % fiestaPalette.length],
                    });
                  }
                }
              }
            }
            dist += poleSpacing;
          }
          runSincePole = (runSincePole + segLen) % poleSpacing;
        }

        // 2. Roadside leveled Filipino houses, sari-sari stores & street props
        const lotSpacing = isMajor ? 22 : 20;
        let lDist = lotSpacing - runSinceLot;
        while (lDist <= segLen && houseCount < maxHousesPerChunk) {
          lotIdx++;
          const sides: number[] = rnd() > 0.42 ? [1, -1] : [rnd() > 0.5 ? 1 : -1];
          for (const side of sides) {
            if (houseCount >= maxHousesPerChunk) break;
            const widthM = 6.2 + rnd() * 4.4;
            const depthM = 5.8 + rnd() * 3.8;
            const setback = halfW + 4.8 + depthM * 0.5 + rnd() * 3.0;
            const hx = x0 + tx * lDist + nx * side * setback;
            const hz = z0 + tz * lDist + nz * side * setback;
            const lotR = Math.max(widthM, depthM) * 0.65 + 2.4;

            if (placedLots.some((o) => Math.hypot(o.x - hx, o.z - hz) < o.r + lotR * 0.72)) continue;
            if (this.isLotBlocked(hx, hz, lotR * 0.7)) continue;

            // Face toward the road
            const faceX = -nx * side;
            const faceZ = -nz * side;
            const rotY = Math.atan2(faceX, faceZ);
            const cosR = Math.cos(rotY);
            const sinR = Math.sin(rotY);
            const hw = widthM * 0.5;
            const hd = depthM * 0.5;

            // Sample center + all 4 rotated corners for strict terrain leveling!
            let minY = this.terrain.getSurfaceY(hx, hz);
            let maxY = minY;
            const footprintXZ: [number, number][] = [];
            for (const [lx, lz] of [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]]) {
              const wx = hx + lx * cosR + lz * sinR;
              const wz = hz - lx * sinR + lz * cosR;
              footprintXZ.push([wx, wz]);
              const y = this.terrain.getSurfaceY(wx, wz);
              if (y < minY) minY = y;
              if (y > maxY) maxY = y;
            }
            if (maxY - minY > 4.2) continue; // Skip cliffs that would need absurd stilts

            const levelY = maxY + 0.06;
            const plinthH = Math.max(1.5, levelY - minY + 1.5);

            const isShop = isMajor && rnd() < 0.36;
            const isNipa = !isShop && !isMajor && rnd() < 0.24;
            const isWood = !isShop && !isNipa && rnd() < 0.22;
            const levels = !isWood && !isNipa && !isShop && rnd() < 0.32 ? 2 : 1;
            const heightM = isShop ? 3.55 : isNipa ? 2.9 : levels === 2 ? 6.1 : 3.25 + rnd() * 0.45;

            const hGrp = new THREE.Group();
            hGrp.position.set(hx, levelY, hz);
            hGrp.rotation.y = rotY;

            // Solid leveled concrete foundation plinth
            const plinth = new THREE.Mesh(this.unitBoxGeo, this.plinthMat);
            plinth.scale.set(widthM + 0.34, plinthH, depthM + 0.34);
            plinth.position.y = -plinthH * 0.5;
            plinth.receiveShadow = true;
            hGrp.add(plinth);

            // Dead-level superstructure
            const wMat = isShop
              ? this.shopMats[(rnd() * this.shopMats.length) | 0]
              : isNipa
              ? this.sawaliMat
              : isWood
              ? this.woodMat
              : this.wallMats[(rnd() * this.wallMats.length) | 0];
            const rMat = isNipa ? this.nipaRoofMat : this.roofMats[(rnd() * this.roofMats.length) | 0];

            const body = new THREE.Mesh(this.unitBoxGeo, wMat);
            body.scale.set(widthM, heightM, depthM);
            body.position.y = heightM * 0.5;
            body.castShadow = false;
            body.receiveShadow = true;
            hGrp.add(body);

            // Upright corrugated GI hip roof or steep nipa thatch roof (strictly +Y normals)
            const roofH = isShop ? 1.35 : isNipa ? 2.55 : levels === 2 ? 1.85 : 1.7;
            const roof = new THREE.Mesh(this.roofHipGeo, rMat);
            roof.scale.set(widthM + (isNipa ? 1.7 : 1.1), roofH, depthM + (isNipa ? 1.7 : 1.1));
            roof.position.y = heightM + roofH * 0.5 - 0.05;
            roof.receiveShadow = true;
            hGrp.add(roof);

            // Sari-sari store front awning + support posts
            if (isShop) {
              const awning = new THREE.Mesh(this.unitBoxGeo, rMat);
              awning.scale.set(widthM * 0.88, 0.12, 1.85);
              awning.position.set(0, 2.55, depthM * 0.5 + 0.9);
              awning.rotation.x = 0.16;
              hGrp.add(awning);
              for (const ax of [-widthM * 0.38, widthM * 0.38]) {
                const post = new THREE.Mesh(this.postGeo, this.metalMat);
                post.position.set(ax, 0, depthM * 0.5 + 1.68);
                hGrp.add(post);
              }
            }

            // Honest estimated infill inspection metadata
            const brgy = this.boundaries.findBarangayAt(hx, hz)?.name || 'Pagbilao';
            const gps = this.coords.worldToWgs(hx, hz);
            const recId = `infill_${key}_${houseCount}`;
            const rec: BuildingRecord = {
              id: recId,
              osmId: 9000000 + Math.abs(seed % 900000) + houseCount,
              name: isShop
                ? 'Roadside Sari-Sari Store (Estimated)'
                : isNipa
                ? 'Bahay Kubo / Nipa Hut (Estimated)'
                : `${isWood ? 'Barangay Cottage' : 'Residential House'} (Estimated)`,
              category: isShop ? 'store' : 'residential',
              subcategory: isShop ? 'sari_sari_infill' : isNipa ? 'bahay_kubo_infill' : 'estimated_infill',
              architecturalStyle: isNipa
                ? 'Traditional bamboo & nipa thatch bahay kubo'
                : isWood
                ? 'Traditional timber dwelling'
                : 'Concrete hollow-block residential house',
              historicalStatus: 'estimated_infill',
              barangay: brgy,
              chunkKey: key,
              wgs: [gps.lat, gps.lon],
              centerXZ: [hx, hz],
              footprintXZ,
              areaM2: widthM * depthM,
              heightM,
              heightSource: 'estimated',
              levels,
              roofShape: 'hip',
              rotationRad: rotY,
              modelType: 'detailed_building',
              customModelId: null,
              confidence: 'estimated',
              sourceUrls: [],
              osmTags: {},
              lastVerified: null,
            };
            hGrp.userData = { inspectKind: 'building', buildingId: recId, building: rec };
            grp.add(hGrp);

            bldgColliders.push(rec);
            baseHeights.set(recId, levelY);
            placedLots.push({ x: hx, z: hz, r: lotR });
            houseCount++;

            // Yard fence / wall in front of residential lots
            if (!isShop && rnd() < 0.62) {
              const fx = hx + faceX * (depthM * 0.5 + 1.15);
              const fz = hz + faceZ * (depthM * 0.5 + 1.15);
              fences.push({ x: fx, y: this.terrain.getSurfaceY(fx, fz), z: fz, len: widthM + 0.8, ry: rotY });
            }

            // Parked tricycle, classic Filipino jeepney, waiting shed & blue water drums
            if (isShop && rnd() < 0.72) {
              const ux = hx + faceX * (depthM * 0.5 + 2.55) + tx * (widthM * 0.32);
              const uz = hz + faceZ * (depthM * 0.5 + 2.55) + tz * (widthM * 0.32);
              umbrellas.push({ x: ux, y: this.terrain.getSurfaceY(ux, uz), z: uz, col: umbPalette[(rnd() * umbPalette.length) | 0] });
              const bx = hx + faceX * (depthM * 0.5 + 2.1) - tx * (widthM * 0.25);
              const bz = hz + faceZ * (depthM * 0.5 + 2.1) - tz * (widthM * 0.25);
              benches.push({ x: bx, y: this.terrain.getSurfaceY(bx, bz), z: bz, ry: rotY });
            }
            if (rnd() < 0.38) {
              const drx = hx + faceX * (depthM * 0.5 + 0.75) + tx * (widthM * 0.38);
              const drz = hz + faceZ * (depthM * 0.5 + 0.75) + tz * (widthM * 0.38);
              drums.push({ x: drx, y: this.terrain.getSurfaceY(drx, drz), z: drz });
            }
            if (isMajor && sheds.length < 3 && lotIdx % 4 === 1 && rnd() < 0.55) {
              const shx = x0 + tx * lDist + nx * side * (halfW + 3.15);
              const shz = z0 + tz * lDist + nz * side * (halfW + 3.15);
              if (this.terrain.getElevationMeters(shx, shz) >= 2.2) {
                sheds.push({
                  x: shx,
                  y: this.terrain.getSurfaceY(shx, shz),
                  z: shz,
                  ry: rotY,
                  col: shedPalette[(rnd() * shedPalette.length) | 0],
                });
              }
            }
            if (isMajor && jeepneys.length < 4 && rnd() < 0.24) {
              const jx = x0 + tx * lDist + nx * side * (halfW + 2.15);
              const jz = z0 + tz * lDist + nz * side * (halfW + 2.15);
              if (this.terrain.getElevationMeters(jx, jz) >= 2.0) {
                jeepneys.push({
                  x: jx,
                  y: this.terrain.getSurfaceY(jx, jz),
                  z: jz,
                  ry: roadRy + (side > 0 ? 0 : Math.PI),
                  col: jeepPalette[(rnd() * jeepPalette.length) | 0],
                });
              }
            } else if (rnd() < (isShop ? 0.45 : 0.20)) {
              const trx = x0 + tx * lDist + nx * side * (halfW + 1.9);
              const trz = z0 + tz * lDist + nz * side * (halfW + 1.9);
              if (this.terrain.getElevationMeters(trx, trz) >= 2.0) {
                trikes.push({
                  x: trx,
                  y: this.terrain.getSurfaceY(trx, trz),
                  z: trz,
                  ry: roadRy + (rnd() - 0.5) * 0.2,
                  col: trikePalette[(rnd() * trikePalette.length) | 0],
                });
              }
            }
          }
          lDist += lotSpacing + rnd() * 8;
        }
        runSinceLot = (runSinceLot + segLen) % lotSpacing;
      }
    }

    // Batch utility poles, crossarms & lamps via InstancedMesh
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();
    if (poles.length > 0) {
      const poleInst = new THREE.InstancedMesh(this.poleGeo, this.poleMat, poles.length);
      const armInst = new THREE.InstancedMesh(this.crossarmGeo, this.metalMat, poles.length);
      const lamps = poles.filter((p) => p.hasLamp);
      const lampInst = lamps.length > 0 ? new THREE.InstancedMesh(this.lampGeo, this.lampMat, lamps.length) : null;

      let li = 0;
      poles.forEach((p, i) => {
        dummy.position.set(p.x, p.y - 0.25, p.z);
        dummy.rotation.set(0, p.ry, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        poleInst.setMatrixAt(i, dummy.matrix);

        dummy.position.set(p.x, p.y + 7.2, p.z);
        dummy.updateMatrix();
        armInst.setMatrixAt(i, dummy.matrix);

        if (lampInst && p.hasLamp) {
          dummy.position.set(p.x, p.y + 6.4, p.z);
          dummy.updateMatrix();
          lampInst.setMatrixAt(li++, dummy.matrix);
        }
      });
      grp.add(poleInst, armInst);
      if (lampInst) grp.add(lampInst);
    }

    if (wireCoords.length > 0) {
      const wg = new THREE.BufferGeometry();
      wg.setAttribute('position', new THREE.Float32BufferAttribute(wireCoords, 3));
      grp.add(new THREE.LineSegments(wg, this.wireMat));
    }

    if (fences.length > 0) {
      const fInst = new THREE.InstancedMesh(this.unitBoxGeo, this.fenceMat, fences.length);
      fences.forEach((f, i) => {
        dummy.position.set(f.x, f.y + 0.52, f.z);
        dummy.rotation.set(0, f.ry, 0);
        dummy.scale.set(f.len, 1.15, 0.2);
        dummy.updateMatrix();
        fInst.setMatrixAt(i, dummy.matrix);
      });
      grp.add(fInst);
    }

    if (trikes.length > 0) {
      const cabInst = new THREE.InstancedMesh(this.trikeCabGeo, this.trikeBodyMat, trikes.length);
      const roofInst = new THREE.InstancedMesh(this.trikeRoofGeo, this.jeepRoofMat, trikes.length);
      const wInst = new THREE.InstancedMesh(this.trikeWheelGeo, this.tireMat, trikes.length * 2);
      trikes.forEach((t, i) => {
        dummy.position.set(t.x, t.y + 0.90, t.z);
        dummy.rotation.set(0, t.ry, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        cabInst.setMatrixAt(i, dummy.matrix);
        cabInst.setColorAt(i, color.setHex(t.col));

        dummy.position.set(t.x, t.y + 1.62, t.z);
        dummy.updateMatrix();
        roofInst.setMatrixAt(i, dummy.matrix);

        dummy.position.set(t.x - Math.cos(t.ry) * 0.56, t.y + 0.26, t.z + Math.sin(t.ry) * 0.56);
        dummy.updateMatrix();
        wInst.setMatrixAt(i * 2, dummy.matrix);
        dummy.position.set(t.x + Math.cos(t.ry) * 0.56, t.y + 0.26, t.z - Math.sin(t.ry) * 0.56);
        dummy.updateMatrix();
        wInst.setMatrixAt(i * 2 + 1, dummy.matrix);
      });
      if (cabInst.instanceColor) cabInst.instanceColor.needsUpdate = true;
      grp.add(cabInst, roofInst, wInst);
    }

    if (jeepneys.length > 0) {
      const bodyInst = new THREE.InstancedMesh(this.jeepBodyGeo, this.jeepBodyMat, jeepneys.length);
      const roofInst = new THREE.InstancedMesh(this.jeepRoofGeo, this.jeepRoofMat, jeepneys.length);
      const grilleInst = new THREE.InstancedMesh(this.jeepGrilleGeo, this.chromeMat, jeepneys.length);
      const wheelInst = new THREE.InstancedMesh(this.jeepWheelGeo, this.tireMat, jeepneys.length * 4);
      jeepneys.forEach((j, i) => {
        const cosR = Math.cos(j.ry);
        const sinR = Math.sin(j.ry);
        dummy.position.set(j.x, j.y + 1.12, j.z);
        dummy.rotation.set(0, j.ry, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        bodyInst.setMatrixAt(i, dummy.matrix);
        bodyInst.setColorAt(i, color.setHex(j.col));

        dummy.position.set(j.x - sinR * 0.42, j.y + 1.98, j.z - cosR * 0.42);
        dummy.updateMatrix();
        roofInst.setMatrixAt(i, dummy.matrix);

        dummy.position.set(j.x + sinR * 2.48, j.y + 0.85, j.z + cosR * 2.48);
        dummy.updateMatrix();
        grilleInst.setMatrixAt(i, dummy.matrix);

        const wOffsets = [[-0.95, 1.55], [0.95, 1.55], [-0.95, -1.45], [0.95, -1.45]];
        wOffsets.forEach(([ox, oz], wi) => {
          dummy.position.set(j.x + ox * cosR + oz * sinR, j.y + 0.36, j.z - ox * sinR + oz * cosR);
          dummy.updateMatrix();
          wheelInst.setMatrixAt(i * 4 + wi, dummy.matrix);
        });
      });
      if (bodyInst.instanceColor) bodyInst.instanceColor.needsUpdate = true;
      grp.add(bodyInst, roofInst, grilleInst, wheelInst);
    }

    if (sheds.length > 0) {
      for (const sh of sheds) {
        const sGrp = new THREE.Group();
        sGrp.position.set(sh.x, sh.y, sh.z);
        sGrp.rotation.y = sh.ry;
        const base = new THREE.Mesh(this.unitBoxGeo, this.plinthMat);
        base.scale.set(3.8, 0.3, 1.9);
        base.position.y = 0.05;
        const back = new THREE.Mesh(this.unitBoxGeo, this.shedPaintMat);
        back.scale.set(3.6, 2.35, 0.2);
        back.position.set(0, 1.25, -0.78);
        const seat = new THREE.Mesh(this.unitBoxGeo, this.plinthMat);
        seat.scale.set(3.3, 0.45, 0.48);
        seat.position.set(0, 0.42, -0.45);
        const roof = new THREE.Mesh(this.unitBoxGeo, this.jeepRoofMat);
        roof.scale.set(4.1, 0.16, 2.3);
        roof.position.set(0, 2.48, 0.1);
        roof.rotation.x = 0.08;
        const band = new THREE.Mesh(
          this.unitBoxGeo,
          this.roofMats[sh.col % this.roofMats.length],
        );
        band.scale.set(4.12, 0.28, 0.16);
        band.position.set(0, 2.42, 1.22);
        sGrp.add(base, back, seat, roof, band);
        grp.add(sGrp);
      }
    }

    if (pennants.length > 0) {
      const pInst = new THREE.InstancedMesh(this.pennantGeo, this.pennantMat, pennants.length);
      pennants.forEach((p, i) => {
        dummy.position.set(p.x, p.y, p.z);
        dummy.rotation.set(0, p.ry, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        pInst.setMatrixAt(i, dummy.matrix);
        pInst.setColorAt(i, color.setHex(p.col));
      });
      if (pInst.instanceColor) pInst.instanceColor.needsUpdate = true;
      grp.add(pInst);
    }

    if (drums.length > 0) {
      const dInst = new THREE.InstancedMesh(this.drumGeo, this.drumMat, drums.length);
      drums.forEach((d, i) => {
        dummy.position.set(d.x, d.y - 0.05, d.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        dInst.setMatrixAt(i, dummy.matrix);
      });
      grp.add(dInst);
    }

    if (umbrellas.length > 0) {
      const uTop = new THREE.InstancedMesh(this.umbrellaTopGeo, this.umbrellaMat, umbrellas.length);
      const uPole = new THREE.InstancedMesh(this.umbrellaPoleGeo, this.metalMat, umbrellas.length);
      umbrellas.forEach((u, i) => {
        dummy.position.set(u.x, u.y - 0.1, u.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        uTop.setMatrixAt(i, dummy.matrix);
        uTop.setColorAt(i, color.setHex(u.col));
        uPole.setMatrixAt(i, dummy.matrix);
      });
      if (uTop.instanceColor) uTop.instanceColor.needsUpdate = true;
      grp.add(uTop, uPole);
    }

    if (benches.length > 0) {
      const bInst = new THREE.InstancedMesh(this.benchGeo, this.benchMat, benches.length);
      benches.forEach((b, i) => {
        dummy.position.set(b.x, b.y, b.z);
        dummy.rotation.set(0, b.ry, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        bInst.setMatrixAt(i, dummy.matrix);
      });
      grp.add(bInst);
    }

    this.root.add(grp);
    if (bldgColliders.length > 0) {
      this.collision.addChunkBuildings(`pop_${key}`, bldgColliders, baseHeights);
    }

    this.loaded.set(key, {
      key,
      group: grp,
      buildingCount: houseCount,
      poleCount: poles.length,
      propCount:
        fences.length +
        trikes.length +
        jeepneys.length +
        sheds.length +
        drums.length +
        umbrellas.length +
        benches.length,
    });
  }

  public dispose(): void {
    this.loaded.forEach((c) => {
      this.collision.removeChunk(`pop_${c.key}`);
      c.group.traverse((o) => {
        if (o instanceof THREE.InstancedMesh) o.dispose();
        else if (o instanceof THREE.LineSegments) o.geometry.dispose();
      });
      this.root.remove(c.group);
    });
    this.loaded.clear();

    this.textures.forEach((t) => t.dispose());
    this.wallMats.forEach((m) => m.dispose());
    this.woodMat.dispose();
    this.sawaliMat.dispose();
    this.shopMats.forEach((m) => m.dispose());
    this.roofMats.forEach((m) => m.dispose());
    this.nipaRoofMat.dispose();
    this.plinthMat.dispose();
    this.fenceMat.dispose();
    this.poleMat.dispose();
    this.metalMat.dispose();
    this.chromeMat.dispose();
    this.lampMat.dispose();
    this.wireMat.dispose();
    this.trikeBodyMat.dispose();
    this.jeepBodyMat.dispose();
    this.jeepRoofMat.dispose();
    this.tireMat.dispose();
    this.umbrellaMat.dispose();
    this.benchMat.dispose();
    this.pennantMat.dispose();
    this.drumMat.dispose();
    this.shedPaintMat.dispose();

    this.unitBoxGeo.dispose();
    this.roofHipGeo.dispose();
    this.poleGeo.dispose();
    this.crossarmGeo.dispose();
    this.lampGeo.dispose();
    this.postGeo.dispose();
    this.trikeCabGeo.dispose();
    this.trikeRoofGeo.dispose();
    this.trikeWheelGeo.dispose();
    this.jeepBodyGeo.dispose();
    this.jeepRoofGeo.dispose();
    this.jeepGrilleGeo.dispose();
    this.jeepWheelGeo.dispose();
    this.umbrellaTopGeo.dispose();
    this.umbrellaPoleGeo.dispose();
    this.benchGeo.dispose();
    this.drumGeo.dispose();
    this.pennantGeo.dispose();
  }
}
