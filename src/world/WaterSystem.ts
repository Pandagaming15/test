import * as THREE from 'three';
import { sampleElevation } from '../lib/geoCoords';
import type { PagbilaoDataset } from '../types/geo';

/**
 * Shared utility for draping real geographic polylines smoothly across DEM elevation.
 */
export function buildDrapedLineSegments(
  chains: [number, number][][],
  dataset: PagbilaoDataset,
  material: THREE.LineBasicMaterial,
  yLift: number,
  maxSegLen = 80,
): THREE.LineSegments {
  const coords: number[] = [];

  for (const chain of chains) {
    if (chain.length < 2) continue;
    for (let i = 0; i < chain.length - 1; i++) {
      const [x0, z0] = chain[i];
      const [x1, z1] = chain[i + 1];
      const dist = Math.hypot(x1 - x0, z1 - z0);
      const steps = Math.max(1, Math.ceil(dist / maxSegLen));
      for (let s = 0; s < steps; s++) {
        const t0 = s / steps;
        const t1 = (s + 1) / steps;
        const ax = x0 + (x1 - x0) * t0;
        const az = z0 + (z1 - z0) * t0;
        const bx = x0 + (x1 - x0) * t1;
        const bz = z0 + (z1 - z0) * t1;
        const ay = Math.max(0, sampleElevation(ax, az, dataset)) + yLift;
        const by = Math.max(0, sampleElevation(bx, bz, dataset)) + yLift;
        coords.push(ax, ay, az, bx, by, bz);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(coords, 3));
  geo.computeBoundingSphere();
  const lines = new THREE.LineSegments(geo, material);
  const rawY = new Float32Array(coords.length / 3);
  for (let i = 0; i < rawY.length; i++) {
    rawY[i] = coords[i * 3 + 1] - yLift;
  }
  lines.userData = { rawY, yLift };
  return lines;
}

export function scaleDrapedLines(group: THREE.Object3D, exag: number): void {
  group.traverse((obj) => {
    if (obj instanceof THREE.LineSegments) {
      const rawY = obj.userData.rawY as Float32Array | undefined;
      const yLift = (obj.userData.yLift as number) ?? 0;
      if (!rawY) return;
      const pos = obj.geometry.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < rawY.length; i++) {
        pos.setY(i, rawY[i] * exag + yLift);
      }
      pos.needsUpdate = true;
      obj.geometry.computeBoundingSphere();
    }
  });
}

function buildWaterTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(256, 256);
  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      const w1 = Math.sin((x / 256) * Math.PI * 10 + Math.cos((y / 256) * Math.PI * 6) * 0.8);
      const w2 = Math.cos((y / 256) * Math.PI * 14 - Math.sin((x / 256) * Math.PI * 8) * 0.6);
      const w3 = Math.sin(((x + y) / 256) * Math.PI * 8);
      const v = 128 + (w1 + w2 + w3 * 0.5) * 20;
      const i = (y * 256 + x) * 4;
      img.data[i] = Math.min(255, Math.max(0, v * 0.45));
      img.data[i + 1] = Math.min(255, Math.max(0, v * 0.85));
      img.data[i + 2] = Math.min(255, Math.max(0, v * 1.15));
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeAnimatedWaterShader(
  waterTex: THREE.CanvasTexture,
  deepHex: number,
  shallowHex: number,
  opacity: number,
  flowSpeed = 0.015,
  uvScale = 0.0085,
  isFlowingRibbon = false,
  offsetFactor = 0,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: opacity < 0.99,
    depthWrite: true,
    side: THREE.DoubleSide,
    polygonOffset: offsetFactor !== 0,
    polygonOffsetFactor: offsetFactor,
    polygonOffsetUnits: offsetFactor,
    uniforms: {
      uTime: { value: 0 },
      uWaterTex: { value: waterTex },
      uDeepColor: { value: new THREE.Color(deepHex) },
      uShallowColor: { value: new THREE.Color(shallowHex) },
      uSkyReflect: { value: new THREE.Color(0xcce7f7) },
      uSunDir: { value: new THREE.Vector3(-0.52, 0.64, -0.56).normalize() },
      uFlowSpeed: { value: flowSpeed },
      uUvScale: { value: uvScale },
      uOpacity: { value: opacity },
      uUseUvFlow: { value: isFlowingRibbon ? 1.0 : 0.0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldPos;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform sampler2D uWaterTex;
      uniform vec3 uDeepColor;
      uniform vec3 uShallowColor;
      uniform vec3 uSkyReflect;
      uniform vec3 uSunDir;
      uniform float uFlowSpeed;
      uniform float uUvScale;
      uniform float uOpacity;
      uniform float uUseUvFlow;
      varying vec3 vWorldPos;
      varying vec2 vUv;

      void main() {
        vec2 baseCoord = uUseUvFlow > 0.5 ? vUv : vWorldPos.xz * uUvScale;
        vec2 uv1 = baseCoord + vec2(0.0, -uTime * uFlowSpeed);
        vec2 uv2 = baseCoord * 1.85 + vec2(uTime * uFlowSpeed * 0.6, -uTime * uFlowSpeed * 1.35);
        float w1 = texture2D(uWaterTex, uv1).g;
        float w2 = texture2D(uWaterTex, uv2).b;
        float wave = (w1 + w2) * 0.5;

        // Edge bank highlight / gentle foam line on river ribbons
        float bankFoam = 0.0;
        if (uUseUvFlow > 0.5) {
          float edgeDist = min(vUv.x, 1.0 - vUv.x);
          bankFoam = (1.0 - smoothstep(0.0, 0.14, edgeDist)) * (0.45 + 0.35 * sin(vUv.y * 10.0 - uTime * 2.2));
        }

        vec3 waterCol = mix(uDeepColor, uShallowColor, smoothstep(0.22, 0.78, wave));
        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        vec3 normal = normalize(vec3((w1 - 0.5) * 0.32, 1.0, (w2 - 0.5) * 0.32));
        float fresnel = pow(1.0 - max(dot(viewDir, normal), 0.0), 2.8);
        vec3 col = mix(waterCol, uSkyReflect, fresnel * 0.52);

        // Crisp tropical sun glint
        vec3 halfV = normalize(uSunDir + viewDir);
        float spec = pow(max(dot(normal, halfV), 0.0), 72.0);
        col += vec3(1.0, 0.97, 0.88) * spec * 0.92;
        col = mix(col, vec3(0.88, 0.95, 0.98), clamp(bankFoam * 0.58, 0.0, 0.58));

        gl_FragColor = vec4(col, uOpacity);
      }
    `,
  });
}

/**
 * Full 3D Water & Hydrography System for Pagbilao, Quezon:
 *  - Animated tropical Pagbilao Bay sea surface (mean sea level + gentle shoreline lift)
 *  - Real 3D flowing river & stream ribbon meshes (Pagbilao, Palsabangon, Malicboy, Binahaan, creeks)
 *  - Real 3D water polygon meshes (all 562 OSM ponds, fishponds, lagoons, estuaries)
 *  - Crisp coastline & hydrology line overlays
 */
export class WaterSystem {
  public readonly group: THREE.Group;
  public readonly seaMesh: THREE.Mesh;
  public readonly riverMeshGroup: THREE.Group;
  public readonly waterPolyMeshGroup: THREE.Group;
  public readonly waterwaysGroup: THREE.Group;
  public readonly waterPolygonsGroup: THREE.Group;
  public readonly coastlineGroup: THREE.Group;
  public readonly roadOverlayGroup: THREE.Group;
  public readonly utmGridGroup: THREE.Group;
  public readonly riverLabels: Array<{ name: string; xz: [number, number] }>;

  private readonly materials: THREE.Material[] = [];
  private readonly textures: THREE.Texture[] = [];
  private readonly animatedMats: THREE.ShaderMaterial[] = [];

  constructor(dataset: PagbilaoDataset, maxAnisotropy: number) {
    this.group = new THREE.Group();
    this.group.name = 'pagbilao_water_system';

    const waterTex = buildWaterTexture();
    waterTex.anisotropy = maxAnisotropy;
    this.textures.push(waterTex);

    // 1. Pagbilao Bay Sea Surface (animated tropical ocean extending to horizon)
    const seaGeo = new THREE.PlaneGeometry(140000, 140000, 1, 1);
    seaGeo.rotateX(-Math.PI / 2);
    const seaMat = makeAnimatedWaterShader(waterTex, 0x0d5a82, 0x2295b8, 0.94, 0.018, 0.0045, false, 0);
    this.animatedMats.push(seaMat);
    this.materials.push(seaMat);

    this.seaMesh = new THREE.Mesh(seaGeo, seaMat);
    this.seaMesh.position.set(0, 0.02, 0); // Real mean sea level — never floods low coastal roads or terrain
    this.seaMesh.renderOrder = 0;
    this.seaMesh.name = 'pagbilao_bay_sea_surface';
    this.group.add(this.seaMesh);

    const { hydrography, meta } = dataset;

    // 2. Real 3D Flowing River & Stream Ribbon Meshes (all 422 OSM waterways!)
    this.riverMeshGroup = new THREE.Group();
    this.riverMeshGroup.name = 'osm_3d_rivers_and_streams';
    const riverSurfaceMat = makeAnimatedWaterShader(waterTex, 0x116d96, 0x2fa8c9, 0.94, 0.14, 1.0, true, -1);
    this.animatedMats.push(riverSurfaceMat);
    this.materials.push(riverSurfaceMat);
    this.buildRiverMeshes(hydrography.waterways, dataset, riverSurfaceMat);
    this.group.add(this.riverMeshGroup);

    // 3. Real 3D Water Polygon Meshes (all 562 OSM ponds, fishponds, estuaries, river pools!)
    this.waterPolyMeshGroup = new THREE.Group();
    this.waterPolyMeshGroup.name = 'osm_3d_water_polygons';
    const pondMat = makeAnimatedWaterShader(waterTex, 0x13687c, 0x2f99ad, 0.92, 0.012, 0.028, false, -1);
    this.animatedMats.push(pondMat);
    this.materials.push(pondMat);
    this.buildWaterPolygonMeshes(hydrography.waterPolygons, dataset, pondMat);
    this.group.add(this.waterPolyMeshGroup);

    // 4. Crisp reference vector outlines (subtle accents over 3D water surfaces)
    this.waterwaysGroup = new THREE.Group();
    this.waterwaysGroup.name = 'osm_waterways_lines';
    const riverMat = new THREE.LineBasicMaterial({ color: 0x67d8ff, transparent: true, opacity: 0.45 });
    const streamMat = new THREE.LineBasicMaterial({ color: 0x4fc3f7, transparent: true, opacity: 0.35 });
    this.materials.push(riverMat, streamMat);
    this.waterwaysGroup.add(
      buildDrapedLineSegments(hydrography.waterways.filter((w) => w.kind === 'river').map((w) => w.ptsXZ), dataset, riverMat, 0.55, 70),
      buildDrapedLineSegments(hydrography.waterways.filter((w) => w.kind !== 'river').map((w) => w.ptsXZ), dataset, streamMat, 0.48, 90),
    );
    this.group.add(this.waterwaysGroup);

    this.waterPolygonsGroup = new THREE.Group();
    this.waterPolygonsGroup.name = 'osm_water_polygon_outlines';
    const wpMat = new THREE.LineBasicMaterial({ color: 0x52ccf0, transparent: true, opacity: 0.35 });
    this.materials.push(wpMat);
    this.waterPolygonsGroup.add(
      buildDrapedLineSegments(hydrography.waterPolygons.map((w) => w.ptsXZ), dataset, wpMat, 0.48, 90),
    );
    this.group.add(this.waterPolygonsGroup);

    // Coastline highlight (subtle turquoise foam line along real shoreline)
    this.coastlineGroup = new THREE.Group();
    this.coastlineGroup.name = 'osm_coastline';
    const coastMat = new THREE.LineBasicMaterial({ color: 0x9be7f2, transparent: true, opacity: 0.72 });
    this.materials.push(coastMat);
    this.coastlineGroup.add(
      buildDrapedLineSegments(hydrography.coastlines.map((c) => c.ptsXZ), dataset, coastMat, 0.65, 70),
    );
    this.group.add(this.coastlineGroup);

    // Optional flat reference road overlay (off by default)
    this.roadOverlayGroup = new THREE.Group();
    this.roadOverlayGroup.name = 'osm_road_overlay_flat';
    const trunkMat = new THREE.LineBasicMaterial({ color: 0xe69f58, transparent: true, opacity: 0.72 });
    const secMat = new THREE.LineBasicMaterial({ color: 0xd9c2a3, transparent: true, opacity: 0.48 });
    this.materials.push(trunkMat, secMat);
    this.roadOverlayGroup.add(
      buildDrapedLineSegments(hydrography.roads.filter((r) => r.kind === 'trunk' || r.kind === 'primary').map((r) => r.ptsXZ), dataset, trunkMat, 6.2, 85),
      buildDrapedLineSegments(hydrography.roads.filter((r) => r.kind === 'secondary').map((r) => r.ptsXZ), dataset, secMat, 5.8, 100),
    );
    this.roadOverlayGroup.visible = false;
    this.group.add(this.roadOverlayGroup);

    // UTM Zone 51N 5 km reference grid
    this.utmGridGroup = new THREE.Group();
    this.utmGridGroup.name = 'utm51n_reference_grid';
    const gridChains: [number, number][][] = [];
    const { minE, maxE, minN, maxN } = meta.worldExtent.utm;
    const oE = meta.crs.originUtm.easting;
    const oN = meta.crs.originUtm.northing;
    const stepG = 5000;
    for (let e = Math.ceil(minE / stepG) * stepG; e <= maxE; e += stepG) {
      gridChains.push([[e - oE, meta.worldExtent.localXZ.minZ], [e - oE, meta.worldExtent.localXZ.maxZ]]);
    }
    for (let n = Math.ceil(minN / stepG) * stepG; n <= maxN; n += stepG) {
      const wz = -(n - oN);
      gridChains.push([[meta.worldExtent.localXZ.minX, wz], [meta.worldExtent.localXZ.maxX, wz]]);
    }
    const gridMat = new THREE.LineBasicMaterial({ color: 0xcbd5e1, transparent: true, opacity: 0.24 });
    this.materials.push(gridMat);
    this.utmGridGroup.add(buildDrapedLineSegments(gridChains, dataset, gridMat, 14, 250));
    this.utmGridGroup.visible = false;
    this.group.add(this.utmGridGroup);

    // Anchor points for verified named rivers
    const targets = ['Pagbilao River', 'Palsabangon River', 'Malicboy River', 'Binahaan River'];
    this.riverLabels = [];
    for (const t of targets) {
      const segs = hydrography.waterways.filter(
        (w) => w.name.toLowerCase() === t.toLowerCase() && w.ptsXZ.length >= 2,
      );
      if (!segs.length) continue;
      let best = segs[0];
      for (const s of segs) if (s.ptsXZ.length > best.ptsXZ.length) best = s;
      this.riverLabels.push({ name: t, xz: best.ptsXZ[Math.floor(best.ptsXZ.length / 2)] });
    }
  }

  private buildRiverMeshes(
    waterways: PagbilaoDataset['hydrography']['waterways'],
    dataset: PagbilaoDataset,
    mat: THREE.ShaderMaterial,
  ): void {
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    let vOffset = 0;

    for (const w of waterways) {
      if (w.ptsXZ.length < 2) continue;
      const isMajor = /pagbilao|palsabangon|malicboy|binahaan|dumacaa|iyam/i.test(w.name || '');
      const halfW = w.kind === 'river' ? (isMajor ? 9.5 : 5.5) : 2.1;

      const sampled: [number, number][] = [];
      for (let i = 0; i < w.ptsXZ.length - 1; i++) {
        const [x0, z0] = w.ptsXZ[i];
        const [x1, z1] = w.ptsXZ[i + 1];
        const dist = Math.hypot(x1 - x0, z1 - z0);
        const steps = Math.max(1, Math.ceil(dist / 16));
        for (let s = 0; s < steps; s++) {
          const t = s / steps;
          sampled.push([x0 + (x1 - x0) * t, z0 + (z1 - z0) * t]);
        }
      }
      sampled.push(w.ptsXZ[w.ptsXZ.length - 1]);

      let runDist = 0;
      for (let i = 0; i < sampled.length; i++) {
        const [x, z] = sampled[i];
        if (i > 0) runDist += Math.hypot(x - sampled[i - 1][0], z - sampled[i - 1][1]);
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
        // Sit just above DEM floor while remaining strictly underneath bridges & road decks
        const cy = Math.max(0.08, sampleElevation(x, z, dataset) + 0.12);

        positions.push(lx, cy, lz, rx, cy, rz);
        uvs.push(0, runDist / 22, 1, runDist / 22);

        if (i < sampled.length - 1) {
          const b = vOffset + i * 2;
          indices.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
        }
      }
      vOffset += sampled.length * 2;
    }

    if (indices.length === 0) return;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    geo.computeBoundingSphere();

    const mesh = new THREE.Mesh(geo, mat);
    mesh.renderOrder = 1;
    mesh.name = 'pagbilao_all_rivers_mesh';
    this.riverMeshGroup.add(mesh);
  }

  private buildWaterPolygonMeshes(
    waterPolygons: PagbilaoDataset['hydrography']['waterPolygons'],
    dataset: PagbilaoDataset,
    mat: THREE.ShaderMaterial,
  ): void {
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    let vOffset = 0;

    for (const wp of waterPolygons) {
      const pts = wp.ptsXZ;
      if (!pts || pts.length < 3) continue;
      let cx = 0, cz = 0;
      for (const [x, z] of pts) { cx += x; cz += z; }
      cx /= pts.length; cz /= pts.length;
      const waterY = Math.max(0.06, sampleElevation(cx, cz, dataset) + 0.08);

      const contour = pts.map(([x, z]) => new THREE.Vector2(x, z));
      const tris = THREE.ShapeUtils.triangulateShape(contour, []);
      if (!tris.length) continue;

      for (const [x, z] of pts) {
        positions.push(x, waterY, z);
        uvs.push(x * 0.02, z * 0.02);
      }
      for (const [a, b, c] of tris) {
        indices.push(vOffset + a, vOffset + c, vOffset + b);
      }
      vOffset += pts.length;
    }

    if (indices.length === 0) return;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    geo.computeBoundingSphere();

    const mesh = new THREE.Mesh(geo, mat);
    mesh.renderOrder = 1;
    mesh.name = 'pagbilao_all_water_polygons_mesh';
    this.waterPolyMeshGroup.add(mesh);
  }

  public update(elapsedSec: number): void {
    for (const m of this.animatedMats) {
      m.uniforms.uTime.value = elapsedSec;
    }
  }

  public setVerticalExaggeration(exag: number): void {
    scaleDrapedLines(this.waterwaysGroup, exag);
    scaleDrapedLines(this.waterPolygonsGroup, exag);
    scaleDrapedLines(this.coastlineGroup, exag);
    scaleDrapedLines(this.roadOverlayGroup, exag);
    scaleDrapedLines(this.utmGridGroup, exag);
  }

  public dispose(): void {
    this.seaMesh.geometry.dispose();
    this.textures.forEach((t) => t.dispose());
    this.materials.forEach((m) => m.dispose());
    this.group.traverse((o) => {
      if (o instanceof THREE.LineSegments || o instanceof THREE.Mesh) {
        o.geometry.dispose();
      }
    });
  }
}
