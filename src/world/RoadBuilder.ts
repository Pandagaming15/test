import * as THREE from 'three';
import type { IntersectionNode, RoadRecord } from '../types/game';
import type { TerrainSystem } from '../world/TerrainSystem';

export type CanonicalRoadSurface = 'asphalt' | 'concrete' | 'unpaved' | 'footpath';

/**
 * Generates seamless high-resolution PBR road canvas textures.
 * Asphalt wide and narrow variants share the exact same base color, grain, roughness,
 * and bump texture so connected asphalt roads never look mismatched.
 */
function createSharedRoadTexture(
  variant: 'asphalt_wide' | 'asphalt_narrow' | 'concrete' | 'unpaved' | 'footpath',
): { map: THREE.CanvasTexture; bump: THREE.CanvasTexture } {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;

  const bc = document.createElement('canvas');
  bc.width = size;
  bc.height = size;
  const bctx = bc.getContext('2d')!;
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, size, size);

  const isAsphalt = variant === 'asphalt_wide' || variant === 'asphalt_narrow';
  const baseHex = isAsphalt
    ? '#3f4348'
    : variant === 'concrete'
    ? '#8f8f89'
    : variant === 'footpath'
    ? '#a6a298'
    : '#867056';

  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, size, size);

  // Subtle deterministic seeded grain (consistent across all roads sharing material)
  let seed = isAsphalt ? 101 : variant === 'concrete' ? 202 : variant === 'footpath' ? 303 : 404;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  const grainAlpha = variant === 'unpaved' ? 0.16 : isAsphalt ? 0.095 : 0.075;
  for (let i = 0; i < 4200; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const bright = rand() > 0.5;
    ctx.fillStyle = bright
      ? `rgba(255,255,255,${grainAlpha * 0.65})`
      : `rgba(0,0,0,${grainAlpha})`;
    ctx.fillRect(x, y, 2, 2);
    bctx.fillStyle = bright ? '#9f9f9f' : '#616161';
    bctx.fillRect(x, y, 2, 2);
  }

  // Subtle shoulder dust blend on vehicle roads
  if (isAsphalt || variant === 'concrete') {
    const gL = ctx.createLinearGradient(0, 0, 14, 0);
    gL.addColorStop(0, 'rgba(128, 120, 102, 0.28)');
    gL.addColorStop(1, 'rgba(128, 120, 102, 0)');
    ctx.fillStyle = gL;
    ctx.fillRect(0, 0, 14, size);

    const gR = ctx.createLinearGradient(size, 0, size - 14, 0);
    gR.addColorStop(0, 'rgba(128, 120, 102, 0.28)');
    gR.addColorStop(1, 'rgba(128, 120, 102, 0)');
    ctx.fillStyle = gR;
    ctx.fillRect(size - 14, 0, 14, size);
  }

  if (isAsphalt) {
    // Subtle dark tire wear paths
    ctx.fillStyle = 'rgba(10, 12, 14, 0.12)';
    ctx.fillRect(52, 0, 24, size);
    ctx.fillRect(180, 0, 24, size);
  } else if (variant === 'concrete') {
    // Clean Philippine DPWH concrete slab expansion joints
    ctx.fillStyle = 'rgba(42, 44, 42, 0.26)';
    bctx.fillStyle = '#3c3c3c';
    ctx.fillRect(127, 0, 2, size);
    bctx.fillRect(127, 0, 2, size);
    for (let jy = 0; jy < size; jy += 128) {
      ctx.fillRect(0, jy, size, 2);
      bctx.fillRect(0, jy, size, 2);
    }
  } else if (variant === 'footpath') {
    // Subtle scored concrete sidewalk pavers
    ctx.fillStyle = 'rgba(58, 56, 52, 0.22)';
    for (let jy = 0; jy < size; jy += 64) {
      ctx.fillRect(0, jy, size, 2);
      bctx.fillRect(0, jy, size, 2);
    }
  } else {
    // Rutted compacted soil / gravel wheel tracks
    ctx.fillStyle = 'rgba(84, 66, 44, 0.24)';
    ctx.fillRect(54, 0, 32, size);
    ctx.fillRect(170, 0, 32, size);
  }

  if (variant === 'asphalt_wide') {
    ctx.fillStyle = 'rgba(235, 232, 222, 0.48)';
    ctx.fillRect(9, 0, 4, size);
    ctx.fillRect(size - 13, 0, 4, size);
    ctx.fillStyle = 'rgba(232, 198, 92, 0.82)';
    ctx.fillRect(125, 16, 6, 92);
    ctx.fillRect(125, 144, 6, 92);
  }

  const map = new THREE.CanvasTexture(c);
  map.wrapS = THREE.ClampToEdgeWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;

  const bump = new THREE.CanvasTexture(bc);
  bump.wrapS = THREE.ClampToEdgeWrapping;
  bump.wrapT = THREE.RepeatWrapping;
  return { map, bump };
}

/**
 * Classifies a single road strictly by ACTUAL surface type and genuine path distinction,
 * never forcing a different texture solely because a road is narrower or barangay-class.
 */
export function resolveRoadSurface(r: RoadRecord): CanonicalRoadSurface {
  const hw = (r.highway || '').toLowerCase();
  const surf = (r.surface || '').toLowerCase();

  // Genuine pedestrian pathways only
  if (
    r.roadClass === 'footpath' ||
    hw === 'footway' ||
    hw === 'path' ||
    hw === 'pedestrian' ||
    hw === 'steps'
  ) {
    return 'footpath';
  }

  // Genuine unpaved / dirt / gravel / ground trails only
  if (
    r.roadClass === 'unpaved' ||
    surf === 'unpaved' ||
    surf === 'gravel' ||
    surf === 'dirt' ||
    surf === 'ground' ||
    surf === 'earth' ||
    surf === 'sand' ||
    surf === 'mud' ||
    surf === 'compacted'
  ) {
    return 'unpaved';
  }

  // Explicit verified OSM surface takes full priority regardless of roadClass
  if (r.surfaceSource === 'osm_surface') {
    if (surf === 'asphalt' || surf === 'bitumen' || surf === 'tar') return 'asphalt';
    if (surf === 'concrete' || surf === 'concrete:plates' || surf === 'paving_stones' || surf === 'paved') {
      return 'concrete';
    }
  }

  // Default for paved vehicle roads whose surface tag is missing
  return surf === 'asphalt' ? 'asphalt' : 'concrete';
}

/**
 * Propagates verified OSM surface types across connected road nodes so
 * unlabeled secondary/barangay roads smoothly match the connected main road
 * when they share the same actual road network.
 */
export function buildConsistentSurfaceMap(allRoads: RoadRecord[]): Map<string, CanonicalRoadSurface> {
  const resolved = new Map<string, CanonicalRoadSurface>();
  const adj = new Map<string, RoadRecord[]>();

  for (const r of allRoads) {
    resolved.set(r.id, resolveRoadSurface(r));
    if (r.startNode) {
      let arr = adj.get(r.startNode);
      if (!arr) { arr = []; adj.set(r.startNode, arr); }
      arr.push(r);
    }
    if (r.endNode) {
      let arr = adj.get(r.endNode);
      if (!arr) { arr = []; adj.set(r.endNode, arr); }
      arr.push(r);
    }
  }

  // Only roads with missing/estimated paved surface inherit from directly connected OSM-tagged neighbors
  for (let pass = 0; pass < 3; pass++) {
    for (const r of allRoads) {
      if (r.surfaceSource === 'osm_surface') continue;
      const cur = resolved.get(r.id)!;
      if (cur === 'footpath' || cur === 'unpaved') continue;

      let aspScore = 0;
      let concScore = 0;
      for (const nId of [r.startNode, r.endNode]) {
        const nbrs = adj.get(nId);
        if (!nbrs) continue;
        for (const nb of nbrs) {
          if (nb.id === r.id) continue;
          const ns = resolved.get(nb.id);
          const weight = nb.surfaceSource === 'osm_surface' ? 2 : 1;
          if (ns === 'asphalt') aspScore += weight;
          else if (ns === 'concrete') concScore += weight;
        }
      }
      if (aspScore > concScore && aspScore >= 2) {
        resolved.set(r.id, 'asphalt');
      } else if (concScore > aspScore && concScore >= 2) {
        resolved.set(r.id, 'concrete');
      }
    }
  }

  return resolved;
}

/**
 * Centralized Road Material Library — reuses a tiny set of standard materials
 * across the entire municipality so connected roads stay visually consistent.
 */
export class RoadMaterialLibrary {
  public readonly asphaltWideMat: THREE.MeshStandardMaterial;
  public readonly asphaltNarrowMat: THREE.MeshStandardMaterial;
  public readonly concreteMat: THREE.MeshStandardMaterial;
  public readonly unpavedMat: THREE.MeshStandardMaterial;
  public readonly footpathMat: THREE.MeshStandardMaterial;
  public readonly skirtMat: THREE.MeshStandardMaterial;
  public readonly junctionAsphaltMat: THREE.MeshStandardMaterial;
  public readonly junctionConcreteMat: THREE.MeshStandardMaterial;
  public readonly junctionUnpavedMat: THREE.MeshStandardMaterial;
  public readonly centerlineMat: THREE.LineBasicMaterial;
  private readonly textures: THREE.Texture[] = [];

  constructor(maxAnisotropy: number) {
    const aspWide = createSharedRoadTexture('asphalt_wide');
    const aspNarrow = createSharedRoadTexture('asphalt_narrow');
    const conc = createSharedRoadTexture('concrete');
    const unpav = createSharedRoadTexture('unpaved');
    const foot = createSharedRoadTexture('footpath');

    [aspWide, aspNarrow, conc, unpav, foot].forEach(({ map, bump }) => {
      map.anisotropy = maxAnisotropy;
      bump.anisotropy = maxAnisotropy;
      this.textures.push(map, bump);
    });

    const mk = (
      tex: { map: THREE.CanvasTexture; bump: THREE.CanvasTexture },
      offset: number,
      rough: number,
      bumpScale: number,
    ) =>
      new THREE.MeshStandardMaterial({
        map: tex.map,
        bumpMap: tex.bump,
        bumpScale,
        roughness: rough,
        metalness: 0.02,
        polygonOffset: true,
        polygonOffsetFactor: -offset,
        polygonOffsetUnits: -offset,
        side: THREE.FrontSide,
      });

    this.asphaltWideMat = mk(aspWide, 8, 0.89, 0.035);
    this.asphaltNarrowMat = mk(aspNarrow, 8, 0.89, 0.035);
    this.concreteMat = mk(conc, 7, 0.91, 0.045);
    this.unpavedMat = mk(unpav, 6, 0.97, 0.075);
    this.footpathMat = mk(foot, 6, 0.93, 0.03);

    this.skirtMat = new THREE.MeshStandardMaterial({
      color: 0x6f6c64,
      roughness: 0.96,
      metalness: 0.0,
      side: THREE.DoubleSide,
    });

    this.junctionAsphaltMat = new THREE.MeshStandardMaterial({
      color: 0x41454a,
      bumpMap: aspNarrow.bump,
      bumpScale: 0.03,
      roughness: 0.89,
      metalness: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: -7,
      polygonOffsetUnits: -7,
    });

    this.junctionConcreteMat = new THREE.MeshStandardMaterial({
      color: 0x90908a,
      bumpMap: conc.bump,
      bumpScale: 0.035,
      roughness: 0.91,
      metalness: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: -7,
      polygonOffsetUnits: -7,
    });

    this.junctionUnpavedMat = new THREE.MeshStandardMaterial({
      color: 0x867056,
      bumpMap: unpav.bump,
      bumpScale: 0.05,
      roughness: 0.97,
      metalness: 0.0,
      polygonOffset: true,
      polygonOffsetFactor: -6,
      polygonOffsetUnits: -6,
    });

    this.centerlineMat = new THREE.LineBasicMaterial({ color: 0x5ce1e6 });
  }

  public getMaterial(r: RoadRecord, surfaceOverride?: CanonicalRoadSurface): THREE.MeshStandardMaterial {
    const s = surfaceOverride ?? resolveRoadSurface(r);
    if (s === 'unpaved') return this.unpavedMat;
    if (s === 'footpath') return this.footpathMat;
    if (s === 'asphalt') {
      // Wide main roads show dashed center markings; narrow connected asphalt streets share exact same base asphalt texture
      return r.widthM >= 6.0 ? this.asphaltWideMat : this.asphaltNarrowMat;
    }
    return this.concreteMat;
  }

  public getJunctionMaterial(surface: CanonicalRoadSurface): THREE.MeshStandardMaterial {
    if (surface === 'asphalt') return this.junctionAsphaltMat;
    if (surface === 'unpaved') return this.junctionUnpavedMat;
    return this.junctionConcreteMat;
  }

  public dispose(): void {
    this.textures.forEach((t) => t.dispose());
    this.asphaltWideMat.dispose();
    this.asphaltNarrowMat.dispose();
    this.concreteMat.dispose();
    this.unpavedMat.dispose();
    this.footpathMat.dispose();
    this.skirtMat.dispose();
    this.junctionAsphaltMat.dispose();
    this.junctionConcreteMat.dispose();
    this.junctionUnpavedMat.dispose();
    this.centerlineMat.dispose();
  }
}

/**
 * Generates tightly draped, non-floating 3D road ribbons (sampled every 6 m with
 * subtle edge skirts tucked into terrain) + surface-matched intersection caps.
 * Roads sit flush at +0.06 m above terrain with polygonOffset so player/motorcycle
 * wheels stay planted smoothly with zero floating or jitter.
 */
export function buildRoadChunkGroup(
  roads: RoadRecord[],
  intersections: IntersectionNode[],
  terrain: TerrainSystem,
  matLib: RoadMaterialLibrary,
  surfaceMap: Map<string, CanonicalRoadSurface>,
  junctionSurfaceMap: Map<string, CanonicalRoadSurface>,
): { surfaceGroup: THREE.Group; centerlineGroup: THREE.Group } {
  const surfaceGroup = new THREE.Group();
  const centerlineGroup = new THREE.Group();

  for (const r of roads) {
    if (r.ptsXZ.length < 2) continue;

    // Source centerline debug spline
    const rawPts = r.ptsXZ.map(([x, z]) => new THREE.Vector3(x, terrain.getSurfaceY(x, z) + 0.45, z));
    const lineGeo = new THREE.BufferGeometry().setFromPoints(rawPts);
    centerlineGroup.add(new THREE.Line(lineGeo, matLib.centerlineMat));

    // Densify tightly along terrain every <= 4.5 m so ribbons hug every DEM triangle ridge & valley
    const sampled: [number, number][] = [];
    for (let i = 0; i < r.ptsXZ.length - 1; i++) {
      const [x0, z0] = r.ptsXZ[i];
      const [x1, z1] = r.ptsXZ[i + 1];
      const dist = Math.hypot(x1 - x0, z1 - z0);
      const steps = Math.max(1, Math.ceil(dist / 4.5));
      for (let s = 0; s < steps; s++) {
        const t = s / steps;
        sampled.push([x0 + (x1 - x0) * t, z0 + (z1 - z0) * t]);
      }
    }
    sampled.push(r.ptsXZ[r.ptsXZ.length - 1]);

    const halfW = r.widthM * 0.5;
    const effSurf = surfaceMap.get(r.id) ?? resolveRoadSurface(r);
    const sampleGround = (px: number, pz: number) =>
      Math.max(terrain.getMeshTriangleY(px, pz), terrain.getSurfaceY(px, pz));

    // Clean raised roadbed clearance eliminates terrain triangle poke-through completely
    const liftY = r.isBridge ? 0.38 : effSurf === 'asphalt' ? 0.24 : effSurf === 'concrete' ? 0.22 : 0.18;

    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    const skirtPos: number[] = [];
    const skirtIdx: number[] = [];
    let runningDist = 0;

    for (let i = 0; i < sampled.length; i++) {
      const [x, z] = sampled[i];
      if (i > 0) {
        runningDist += Math.hypot(x - sampled[i - 1][0], z - sampled[i - 1][1]);
      }

      const prev = sampled[Math.max(0, i - 1)];
      const next = sampled[Math.min(sampled.length - 1, i + 1)];
      let tx = next[0] - prev[0];
      let tz = next[1] - prev[1];
      const tl = Math.hypot(tx, tz) || 1;
      tx /= tl;
      tz /= tl;
      const nx = -tz;
      const nz = tx;

      const lx = x + nx * halfW;
      const lz = z + nz * halfW;
      const rx = x - nx * halfW;
      const rz = z - nz * halfW;

      const cG = sampleGround(x, z);
      const lG = sampleGround(lx, lz);
      const rG = sampleGround(rx, rz);
      const cy = Math.max(cG, (lG + rG) * 0.5) + liftY;
      // Keep shoulders firmly at or above underlying DEM triangles across tilted cross-slopes
      const ly = Math.max(cy - 0.04, lG + liftY);
      const ry = Math.max(cy - 0.04, rG + liftY);

      // 3-vertex cross-section (Left, Center, Right) with slight crown
      positions.push(lx, ly, lz, x, cy + 0.025, z, rx, ry, rz);
      const vCoord = runningDist / 10.0;
      uvs.push(0, vCoord, 0.5, vCoord, 1, vCoord);

      if (i < sampled.length - 1) {
        const b = i * 3;
        // FrontSide facing strictly UP (+Y)
        indices.push(b, b + 3, b + 1, b + 1, b + 3, b + 4);
        indices.push(b + 1, b + 4, b + 2, b + 2, b + 4, b + 5);
      }

      // Grounded shoulder skirts tuck 0.85 m deep into soil so roadbeds never float on steep banks
      if (effSurf !== 'footpath') {
        skirtPos.push(lx, ly, lz, lx, ly - 0.85, lz, rx, ry, rz, rx, ry - 0.85, rz);
        if (i < sampled.length - 1) {
          const sb = i * 4;
          skirtIdx.push(sb, sb + 1, sb + 4, sb + 1, sb + 5, sb + 4);
          skirtIdx.push(sb + 2, sb + 6, sb + 3, sb + 3, sb + 6, sb + 7);
        }
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    geo.computeBoundingSphere();

    const mesh = new THREE.Mesh(geo, matLib.getMaterial(r, effSurf));
    mesh.receiveShadow = true;
    mesh.renderOrder = 5;
    mesh.layers.enable(2); // Road deck collision/height layer
    mesh.userData = { inspectKind: 'road', road: r, effectiveSurface: effSurf };
    surfaceGroup.add(mesh);

    if (skirtPos.length > 0 && skirtIdx.length > 0) {
      const sGeo = new THREE.BufferGeometry();
      sGeo.setAttribute('position', new THREE.Float32BufferAttribute(skirtPos, 3));
      sGeo.setIndex(skirtIdx);
      sGeo.computeVertexNormals();
      const sMesh = new THREE.Mesh(sGeo, matLib.skirtMat);
      sMesh.receiveShadow = true;
      sMesh.renderOrder = 3;
      surfaceGroup.add(sMesh);
    }
  }

  // Surface-matched junction aprons at real OSM intersection nodes
  for (const ix of intersections) {
    if (ix.isBridgeApproach) continue;
    const jSurf = junctionSurfaceMap.get(ix.id) ?? 'concrete';
    const capGeo = new THREE.CircleGeometry(ix.radiusM * 1.08, 16);
    capGeo.rotateX(-Math.PI / 2);
    const cap = new THREE.Mesh(capGeo, matLib.getJunctionMaterial(jSurf));
    const jBase = Math.max(terrain.getMeshTriangleY(ix.x, ix.z), terrain.getSurfaceY(ix.x, ix.z));
    cap.position.set(ix.x, jBase + (jSurf === 'asphalt' ? 0.23 : 0.21), ix.z);
    cap.receiveShadow = true;
    cap.renderOrder = 4;
    cap.layers.enable(2);
    surfaceGroup.add(cap);
  }

  return { surfaceGroup, centerlineGroup };
}
