import * as THREE from 'three';
import { buildCustomBuildingLandmark } from './landmarks/CustomLandmarks';
import type { BuildingCategory, BuildingRecord } from '../types/game';
import type { TerrainSystem } from '../world/TerrainSystem';

function createFacadeTexture(
  baseHex: string,
  windowHex: string,
  accentHex: string,
  style: 'concrete' | 'wood' | 'storefront' = 'concrete',
): { map: THREE.CanvasTexture; bump: THREE.CanvasTexture } {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;

  const bc = document.createElement('canvas');
  bc.width = 256;
  bc.height = 256;
  const bctx = bc.getContext('2d')!;
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, 256, 256);

  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 256, 256);

  if (style === 'wood') {
    // Horizontal Philippine hardwood clapboard siding
    for (let y = 0; y < 256; y += 16) {
      ctx.fillStyle = 'rgba(0,0,0,0.12)';
      ctx.fillRect(0, y, 256, 2);
      ctx.fillStyle = 'rgba(255,255,255,0.05)';
      ctx.fillRect(0, y + 2, 256, 2);
      bctx.fillStyle = '#4f4f4f';
      bctx.fillRect(0, y, 256, 2);
    }
  } else {
    // Concrete/stucco aggregate mottling & subtle weathering
    for (let i = 0; i < 2000; i++) {
      const x = Math.random() * 256;
      const y = Math.random() * 256;
      const a = Math.random() * 0.05;
      ctx.fillStyle = Math.random() > 0.5 ? `rgba(255,255,255,${a})` : `rgba(0,0,0,${a})`;
      ctx.fillRect(x, y, 2, 2);
      bctx.fillStyle = Math.random() > 0.5 ? '#969696' : '#6c6c6c';
      bctx.fillRect(x, y, 2, 2);
    }
  }

  // Subtle floor slab band & base damp-course trim
  ctx.fillStyle = accentHex;
  ctx.globalAlpha = 0.32;
  ctx.fillRect(0, 122, 256, 10);
  ctx.fillRect(0, 240, 256, 16);
  ctx.globalAlpha = 1;

  // Windows aligned upright (+V upward in world space)
  for (let r = 0; r < 2; r++) {
    for (let col = 0; col < 4; col++) {
      const wx = col * 64 + 16;
      const wy = r * 128 + 38;
      // Ground bay gets storefront rolling shutter or wooden door
      if (r === 1 && col === 0) {
        if (style === 'storefront') {
          ctx.fillStyle = '#3c4952';
          ctx.fillRect(wx - 6, wy + 10, 44, 78);
          for (let sy = wy + 16; sy < wy + 86; sy += 8) {
            ctx.fillStyle = 'rgba(255,255,255,0.14)';
            ctx.fillRect(wx - 4, sy, 40, 2);
          }
        } else {
          ctx.fillStyle = '#473325';
          ctx.fillRect(wx - 2, wy + 14, 36, 74);
          ctx.fillStyle = '#6d503c';
          ctx.fillRect(wx + 1, wy + 18, 30, 66);
        }
        bctx.fillStyle = '#383838';
        bctx.fillRect(wx - 2, wy + 14, 36, 74);
        continue;
      }

      // Window frame + glazing + mullions
      ctx.fillStyle = '#2d353c';
      ctx.fillRect(wx - 3, wy - 3, 36, 44);
      ctx.fillStyle = windowHex;
      ctx.fillRect(wx, wy, 30, 38);
      // Soft sky glint
      ctx.fillStyle = 'rgba(210, 232, 248, 0.22)';
      ctx.fillRect(wx + 2, wy + 2, 12, 16);
      ctx.fillStyle = '#4c5761';
      ctx.fillRect(wx + 14, wy, 2, 38);
      ctx.fillRect(wx, wy + 18, 30, 2);
      // Concrete windowsill
      ctx.fillStyle = '#b9b7b0';
      ctx.fillRect(wx - 5, wy + 38, 40, 4);
      bctx.fillStyle = '#383838';
      bctx.fillRect(wx, wy, 30, 38);
      bctx.fillStyle = '#b8b8b8';
      bctx.fillRect(wx - 5, wy + 38, 40, 4);
    }
  }

  const map = new THREE.CanvasTexture(c);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.repeat.set(0.14, 0.16);

  const bump = new THREE.CanvasTexture(bc);
  bump.wrapS = THREE.RepeatWrapping;
  bump.wrapT = THREE.RepeatWrapping;
  bump.repeat.set(0.14, 0.16);

  return { map, bump };
}

function createCorrugatedRoofTexture(baseHex: string): { map: THREE.CanvasTexture; bump: THREE.CanvasTexture } {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;

  const bc = document.createElement('canvas');
  bc.width = 128;
  bc.height = 128;
  const bctx = bc.getContext('2d')!;

  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 128, 128);
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, 128, 128);

  // Crisp corrugated GI rib seams
  for (let x = 0; x < 128; x += 6) {
    ctx.fillStyle = 'rgba(0,0,0,0.14)';
    ctx.fillRect(x, 0, 2, 128);
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.fillRect(x + 2, 0, 1, 128);
    bctx.fillStyle = '#404040';
    bctx.fillRect(x, 0, 2, 128);
    bctx.fillStyle = '#c4c4c4';
    bctx.fillRect(x + 2, 0, 2, 128);
  }
  // Subtle horizontal sheet overlap seam + weathering
  ctx.fillStyle = 'rgba(0,0,0,0.12)';
  ctx.fillRect(0, 63, 128, 2);
  for (let i = 0; i < 400; i++) {
    ctx.fillStyle = Math.random() > 0.5 ? 'rgba(85,55,40,0.06)' : 'rgba(255,255,255,0.03)';
    ctx.fillRect(Math.random() * 128, Math.random() * 128, 3, 6);
  }

  const map = new THREE.CanvasTexture(c);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.repeat.set(0.32, 0.32);

  const bump = new THREE.CanvasTexture(bc);
  bump.wrapS = THREE.RepeatWrapping;
  bump.wrapT = THREE.RepeatWrapping;
  bump.repeat.set(0.32, 0.32);

  return { map, bump };
}

export class BuildingMaterialLibrary {
  public readonly wallMaterials: Record<BuildingCategory, THREE.MeshStandardMaterial>;
  public readonly residentialVariants: THREE.MeshStandardMaterial[];
  public readonly unknownHighlightMat: THREE.MeshStandardMaterial;
  public readonly roofMaterials: Record<string, THREE.MeshStandardMaterial>;
  public readonly awningMat: THREE.MeshStandardMaterial;
  public readonly plinthMaterial: THREE.MeshStandardMaterial;
  public readonly utilityMat: THREE.MeshStandardMaterial;
  private readonly textures: THREE.Texture[] = [];

  constructor(maxAnisotropy: number) {
    const mkWall = (wall: string, win: string, acc: string, rough = 0.85, style: 'concrete' | 'wood' | 'storefront' = 'concrete') => {
      const { map, bump } = createFacadeTexture(wall, win, acc, style);
      map.anisotropy = maxAnisotropy;
      bump.anisotropy = maxAnisotropy;
      this.textures.push(map, bump);
      return new THREE.MeshStandardMaterial({
        map,
        bumpMap: bump,
        bumpScale: 0.08,
        roughness: rough,
        metalness: 0.04,
        side: THREE.FrontSide,
      });
    };

    const mkRoof = (hex: string, rough = 0.56, metal = 0.34) => {
      const { map, bump } = createCorrugatedRoofTexture(hex);
      map.anisotropy = maxAnisotropy;
      bump.anisotropy = maxAnisotropy;
      this.textures.push(map, bump);
      return new THREE.MeshStandardMaterial({
        map,
        bumpMap: bump,
        bumpScale: 0.09,
        roughness: rough,
        metalness: metal,
        side: THREE.FrontSide,
      });
    };

    // Authentic Filipino residential architectural variants (concrete pastel, warm cream, wood, sage, terracotta)
    this.residentialVariants = [
      mkWall('#dfd8ca', '#445b69', '#9c8f7a', 0.86, 'concrete'),
      mkWall('#d4decb', '#3e5461', '#6e8468', 0.87, 'concrete'),
      mkWall('#e8d5c3', '#495c66', '#a87f5c', 0.86, 'concrete'),
      mkWall('#917258', '#3c4952', '#523c2a', 0.89, 'wood'),
      mkWall('#c9d5de', '#364d5e', '#6f8596', 0.85, 'concrete'),
      mkWall('#d6c6a8', '#46545e', '#8f7d5d', 0.88, 'wood'),
    ];

    this.wallMaterials = {
      residential: this.residentialVariants[0],
      apartment: mkWall('#cfd3d6', '#3d515e', '#849099', 0.82),
      commercial: mkWall('#dcd7ce', '#354f5e', '#75828c', 0.72, 'storefront'),
      store: mkWall('#d8ccb8', '#425966', '#9e6b4a', 0.80, 'storefront'),
      market: mkWall('#e2dfd7', '#405159', '#943f35', 0.84),
      public: mkWall('#d9dbda', '#405666', '#6e7e8a', 0.80),
      school: mkWall('#e2dbc3', '#4a606c', '#4f7d5b', 0.84),
      church: mkWall('#e3ddd0', '#5a5046', '#96846d', 0.86),
      chapel: mkWall('#e0d8c8', '#5c5248', '#8f7d65', 0.86),
      government: mkWall('#e4e6e8', '#3d5260', '#a8874e', 0.78),
      emergency: mkWall('#e5e3de', '#3b4a54', '#a82d28', 0.76),
      health: mkWall('#e3e8e6', '#395b66', '#1f7f76', 0.78),
      transportation: mkWall('#c5cbd0', '#3d4c56', '#707d85', 0.74),
      industrial: mkWall('#b8bec4', '#39464f', '#7a838a', 0.68),
      historical: mkWall('#8f6f55', '#4c3e32', '#5c4532', 0.88, 'wood'),
      other: mkWall('#cbc7be', '#495a63', '#8b877d', 0.86),
      unknown: this.residentialVariants[0],
    };

    this.unknownHighlightMat = new THREE.MeshStandardMaterial({
      color: 0xd98a3b,
      roughness: 0.7,
      metalness: 0.05,
    });

    this.roofMaterials = {
      red: mkRoof('#8f4238', 0.56, 0.30),
      terracotta: mkRoof('#9e533c', 0.62, 0.22),
      green: mkRoof('#3f614c', 0.56, 0.30),
      blue: mkRoof('#365470', 0.54, 0.34),
      slate: mkRoof('#59626b', 0.50, 0.42),
      concrete: new THREE.MeshStandardMaterial({ color: 0x9ea2a6, roughness: 0.92, metalness: 0.04 }),
    };

    this.awningMat = new THREE.MeshStandardMaterial({ color: 0x9e3b30, roughness: 0.62, metalness: 0.2 });
    this.plinthMaterial = new THREE.MeshStandardMaterial({ color: 0x76746c, roughness: 0.95, metalness: 0.02 });
    this.utilityMat = new THREE.MeshStandardMaterial({ color: 0xb0b5ba, roughness: 0.6, metalness: 0.3 });
  }

  public getWallMaterial(b: BuildingRecord, highlightUnknown: boolean): THREE.MeshStandardMaterial {
    if (highlightUnknown && b.category === 'unknown') return this.unknownHighlightMat;
    if (b.category === 'residential' || b.category === 'unknown') {
      return this.residentialVariants[Math.abs(b.osmId) % this.residentialVariants.length];
    }
    return this.wallMaterials[b.category] || this.wallMaterials.unknown;
  }

  public getRoofMaterial(b: BuildingRecord): THREE.MeshStandardMaterial {
    if (b.roofShape === 'flat') return this.roofMaterials.concrete;
    if (b.category === 'government') return this.roofMaterials.blue;
    if (b.category === 'school') return this.roofMaterials.green;
    if (b.category === 'church' || b.category === 'chapel' || b.category === 'market') return this.roofMaterials.red;
    if (b.category === 'industrial') return this.roofMaterials.slate;
    const keys = ['red', 'terracotta', 'green', 'blue', 'slate'];
    return this.roofMaterials[keys[Math.abs(b.osmId) % keys.length]];
  }

  public dispose(): void {
    this.textures.forEach((t) => t.dispose());
    this.residentialVariants.forEach((m) => m.dispose());
    Object.values(this.wallMaterials).forEach((m) => m.dispose());
    this.unknownHighlightMat.dispose();
    Object.values(this.roofMaterials).forEach((m) => m.dispose());
    this.awningMat.dispose();
    this.plinthMaterial.dispose();
    this.utilityMat.dispose();
  }
}

/**
 * Computes signed area in 2D shape space (CCW > 0) and reverses CW rings so ExtrudeGeometry
 * walls always wind strictly outward with correct normals.
 */
function ensureCCWShapePoints(ptsXZ: [number, number][], cx: number, cz: number): THREE.Vector2[] {
  const arr = ptsXZ.map(([x, z]) => new THREE.Vector2(x - cx, -(z - cz)));
  let area2 = 0;
  for (let i = 0; i < arr.length; i++) {
    const p1 = arr[i];
    const p2 = arr[(i + 1) % arr.length];
    area2 += p1.x * p2.y - p2.x * p1.y;
  }
  if (area2 < 0) arr.reverse();
  return arr;
}

/**
 * Guarantees a roof slope triangle faces strictly UPWARD (+Y > 0) in world space.
 * Permanently prevents upside-down or inverted roof winding!
 */
function pushUpwardTri(
  pos: number[],
  uvs: number[],
  a: [number, number, number],
  b: [number, number, number],
  c: [number, number, number],
): void {
  const ux = b[0] - a[0], uz = b[2] - a[2];
  const vx = c[0] - a[0], vz = c[2] - a[2];
  // cross(u, v).y = uz * vx - ux * vz
  const ny = uz * vx - ux * vz;
  const p = ny < 0 ? [a, c, b] : [a, b, c];
  for (const v of p) {
    pos.push(v[0], v[1], v[2]);
    uvs.push(v[0] * 0.25, v[2] * 0.25);
  }
}

/**
 * Guarantees a gable end or vertical cheek triangle faces OUTWARD away from (0,0,0).
 */
function pushOutwardTri(
  pos: number[],
  uvs: number[],
  a: [number, number, number],
  b: [number, number, number],
  c: [number, number, number],
  outX: number,
  outZ: number,
): void {
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
  const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
  const nx = uy * vz - uz * vy;
  const nz = ux * vy - uy * vx;
  const p = nx * outX + nz * outZ < 0 ? [a, c, b] : [a, b, c];
  for (const v of p) {
    pos.push(v[0], v[1], v[2]);
    uvs.push(v[0] * 0.2, v[1] * 0.2);
  }
}

/**
 * Mathematically guaranteed upright, outward-facing procedural roof builder.
 * Completely replaces the old negative-bevel ExtrudeGeometry that caused inverted/upside-down roofs!
 */
function buildUprightRoofGeometry(
  b: BuildingRecord,
  cx: number,
  cz: number,
  detail: 0 | 1 | 2,
): THREE.BufferGeometry | null {
  if (b.roofShape === 'flat') return null;

  const angle = b.rotationRad;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);

  // Project true footprint into building's oriented local frame
  let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
  for (const [px, pz] of b.footprintXZ) {
    const dx = px - cx, dz = pz - cz;
    const u = dx * cos + dz * sin;
    const v = -dx * sin + dz * cos;
    if (u < minU) minU = u;
    if (u > maxU) maxU = u;
    if (v < minV) minV = v;
    if (v > maxV) maxV = v;
  }

  const lenU = maxU - minU;
  const lenV = maxV - minV;
  const halfU = lenU * 0.5;
  const halfV = lenV * 0.5;
  const centerU = (minU + maxU) * 0.5;
  const centerV = (minV + maxV) * 0.5;
  if (lenU < 2.2 || lenV < 2.2) return null;

  const overhang = detail === 0 ? 0.38 : 0.2;
  const spanMinor = Math.min(lenU, lenV);
  const roofH = Math.min(3.1, Math.max(0.85, spanMinor * (b.roofShape === 'shed' ? 0.14 : 0.26)));

  const positions: number[] = [];
  const uvs: number[] = [];

  // Complex polygon (> 6 vertices): clean centroid-fan pyramid hip roof over exact CCW footprint
  if (b.footprintXZ.length > 6) {
    const ring = b.footprintXZ.map(([x, z]): [number, number] => [x - cx, z - cz]);
    for (let i = 0; i < ring.length; i++) {
      const p0 = ring[i];
      const p1 = ring[(i + 1) % ring.length];
      pushUpwardTri(positions, uvs, [p0[0], 0.02, p0[1]], [p1[0], 0.02, p1[1]], [0, roofH, 0]);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.computeVertexNormals();
    return geo;
  }

  // Oriented bounding box roof (aligns ridge neatly along building's longest wall!)
  const toLocal = (u: number, y: number, v: number): [number, number, number] => [
    u * cos - v * sin,
    y,
    u * sin + v * cos,
  ];

  const u0 = centerU - (halfU + overhang);
  const u1 = centerU + (halfU + overhang);
  const v0 = centerV - (halfV + overhang);
  const v1 = centerV + (halfV + overhang);
  const midU = centerU;
  const midV = centerV;

  if (b.roofShape === 'shed') {
    // True lean-to single slope (high side along v0, low eave along v1)
    const bl = toLocal(u0, 0, v1);
    const br = toLocal(u1, 0, v1);
    const tl = toLocal(u0, roofH, v0);
    const tr = toLocal(u1, roofH, v0);
    pushUpwardTri(positions, uvs, bl, br, tr);
    pushUpwardTri(positions, uvs, bl, tr, tl);
    // Solid triangular cheeks + back strip
    const btl = toLocal(u0, 0, v0);
    const btr = toLocal(u1, 0, v0);
    pushOutwardTri(positions, uvs, btl, tl, btr, sin, -cos);
    pushOutwardTri(positions, uvs, btr, tl, tr, sin, -cos);
    pushOutwardTri(positions, uvs, btl, bl, tl, -cos, -sin);
    pushOutwardTri(positions, uvs, btr, tr, br, cos, sin);
  } else if (b.roofShape === 'hip' && lenU > 4 && lenV > 4) {
    // True 4-slope hipped roof with centered ridge running along longest axis
    const uMajor = lenU >= lenV;
    const e00 = toLocal(u0, 0, v0);
    const e10 = toLocal(u1, 0, v0);
    const e11 = toLocal(u1, 0, v1);
    const e01 = toLocal(u0, 0, v1);

    if (uMajor) {
      const inset = Math.min(halfU * 0.65, halfV);
      const rA = toLocal(centerU - Math.max(0.15, halfU - inset), roofH, midV);
      const rB = toLocal(centerU + Math.max(0.15, halfU - inset), roofH, midV);
      pushUpwardTri(positions, uvs, e00, e10, rB);
      pushUpwardTri(positions, uvs, e00, rB, rA);
      pushUpwardTri(positions, uvs, e11, e01, rA);
      pushUpwardTri(positions, uvs, e11, rA, rB);
      pushUpwardTri(positions, uvs, e01, e00, rA);
      pushUpwardTri(positions, uvs, e10, e11, rB);
    } else {
      const inset = Math.min(halfV * 0.65, halfU);
      const rA = toLocal(midU, roofH, centerV - Math.max(0.15, halfV - inset));
      const rB = toLocal(midU, roofH, centerV + Math.max(0.15, halfV - inset));
      pushUpwardTri(positions, uvs, e01, e00, rA);
      pushUpwardTri(positions, uvs, e01, rA, rB);
      pushUpwardTri(positions, uvs, e10, e11, rB);
      pushUpwardTri(positions, uvs, e10, rB, rA);
      pushUpwardTri(positions, uvs, e00, e10, rA);
      pushUpwardTri(positions, uvs, e11, e01, rB);
    }
  } else {
    // True pitched Gable roof with overhanging eaves + solid vertical gable end walls
    const e00 = toLocal(u0, 0, v0);
    const e10 = toLocal(u1, 0, v0);
    const e11 = toLocal(u1, 0, v1);
    const e01 = toLocal(u0, 0, v1);
    const r0 = toLocal(u0, roofH, midV);
    const r1 = toLocal(u1, roofH, midV);

    // Slope 1 & Slope 2 (strictly facing +Y upward)
    pushUpwardTri(positions, uvs, e00, e10, r1);
    pushUpwardTri(positions, uvs, e00, r1, r0);
    pushUpwardTri(positions, uvs, e11, e01, r0);
    pushUpwardTri(positions, uvs, e11, r0, r1);

    // Gable end triangles (strictly facing outward)
    pushOutwardTri(positions, uvs, e00, e01, r0, -cos, -sin);
    pushOutwardTri(positions, uvs, e10, e11, r1, cos, sin);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Generates real-footprint 3D building meshes across 3 consistent LOD levels with
 * mathematically guaranteed upright roofs, outward CCW wall winding, and authentic Filipino variations.
 */
export function buildBuildingChunkGroup(
  buildings: BuildingRecord[],
  terrain: TerrainSystem,
  matLib: BuildingMaterialLibrary,
  lod: 0 | 1 | 2,
  highlightUnknown = false,
): { group: THREE.Group; baseHeights: Map<string, number> } {
  const group = new THREE.Group();
  const baseHeights = new Map<string, number>();

  for (const b of buildings) {
    const [cx, cz] = b.centerXZ;
    let minY = terrain.getSurfaceY(cx, cz);
    let maxY = minY;
    for (const [px, pz] of b.footprintXZ) {
      const y = terrain.getSurfaceY(px, pz);
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    const levelY = maxY + 0.06;
    const foundationDepth = Math.max(1.2, levelY - minY + 1.45);
    baseHeights.set(b.id, levelY);

    // LOD 0: Handcrafted custom architectural models for verified Pagbilao heritage/civic landmarks
    if (lod === 0 && b.modelType === 'custom_landmark' && b.customModelId) {
      const custom = buildCustomBuildingLandmark(b, terrain);
      group.add(custom);
      continue;
    }

    // Normalize polygon ring strictly CCW so ExtrudeGeometry walls face outward
    const ccw2D = ensureCCWShapePoints(b.footprintXZ, cx, cz);
    const shape = new THREE.Shape(ccw2D);

    // 1. Solid concrete leveled foundation plinth extending deep below lowest terrain corner
    const plinthGeo = new THREE.ExtrudeGeometry(shape, {
      depth: foundationDepth + 0.06,
      bevelEnabled: true,
      bevelThickness: 0.04,
      bevelSize: 0.14,
      bevelSegments: 1,
      curveSegments: 1,
    });
    plinthGeo.rotateX(-Math.PI / 2);
    const plinthMesh = new THREE.Mesh(plinthGeo, matLib.plinthMaterial);
    plinthMesh.position.set(cx, levelY - foundationDepth - 0.06, cz);
    plinthMesh.receiveShadow = true;
    plinthMesh.userData = { inspectKind: 'building', buildingId: b.id, building: b };
    group.add(plinthMesh);

    // 2. Dead-level building superstructure starting strictly at levelY (zero buried windows or doors!)
    const bodyGeo = new THREE.ExtrudeGeometry(shape, {
      depth: b.heightM,
      bevelEnabled: false,
      curveSegments: 1,
    });
    bodyGeo.rotateX(-Math.PI / 2);

    const wallMat = matLib.getWallMaterial(b, highlightUnknown);
    const roofMat = matLib.getRoofMaterial(b);

    const mesh = new THREE.Mesh(bodyGeo, [roofMat, wallMat]);
    mesh.position.set(cx, levelY, cz);
    mesh.castShadow = lod === 0;
    mesh.receiveShadow = true;
    mesh.userData = { inspectKind: 'building', buildingId: b.id, building: b };
    group.add(mesh);

    // LOD 0 & LOD 1: Guaranteed upright procedural roof (NEVER upside down!)
    if (lod <= 1 && b.roofShape !== 'flat' && b.areaM2 >= 18 && b.areaM2 <= 2200) {
      const roofGeo = buildUprightRoofGeometry(b, cx, cz, lod);
      if (roofGeo) {
        const roofMesh = new THREE.Mesh(roofGeo, roofMat);
        roofMesh.position.set(cx, levelY + b.heightM - 0.04, cz);
        roofMesh.castShadow = lod === 0;
        roofMesh.receiveShadow = true;
        roofMesh.userData = { inspectKind: 'building', buildingId: b.id, building: b };
        group.add(roofMesh);
      }
    }

    // LOD 0 subtle rooftop utility tank/unit on flat multi-storey buildings
    if (lod === 0 && b.roofShape === 'flat' && b.levels >= 2 && b.areaM2 >= 75) {
      const unit = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.85, 1.0), matLib.utilityMat);
      unit.position.set(cx, levelY + b.heightM + 0.42, cz);
      group.add(unit);
    }

    // Neighborhood church/chapel modest upright steeple cross
    if (lod <= 1 && (b.category === 'church' || b.category === 'chapel') && b.modelType !== 'custom_landmark') {
      const spire = new THREE.Mesh(new THREE.ConeGeometry(0.85, 3.2, 4), roofMat);
      spire.position.set(cx, levelY + b.heightM + 2.4, cz);
      spire.rotation.y = Math.PI / 4;
      group.add(spire);
    }
  }

  return { group, baseHeights };
}
