import * as THREE from 'three';
import { sampleElevation, sampleSlopeDeg } from '../lib/geoCoords';
import type { PagbilaoDataset } from '../types/geo';

const CHUNKS_PER_SIDE = 4; // 4×4 = 16 spatial LOD terrain chunks with shared boundary vertices

// Reusable raycaster helper (zero per-frame allocations)
const _rayOrigin = new THREE.Vector3();
const _rayDown = new THREE.Vector3(0, -1, 0);

/**
 * Reusable 3D terrain system driven by real Copernicus DEM GLO-30 height data.
 * Exposes spatial query methods (`getHeightAt`, `getNormalAt`, `getSlopeAt`, `raycastGround`)
 * designed for future open-world systems (player physics, placement, roads, vehicles).
 */
export class TerrainSystem {
  public readonly group: THREE.Group;
  public readonly baseMaterial: THREE.MeshStandardMaterial;
  public readonly highlightMaterial: THREE.MeshBasicMaterial;
  public readonly dataset: PagbilaoDataset;

  private readonly chunkGeometries: THREE.BufferGeometry[] = [];
  private readonly chunkMeshes: THREE.Mesh[] = [];
  private readonly groundRaycaster = new THREE.Raycaster();
  private readonly maxAnisotropy: number;
  private readonly detailTex: THREE.CanvasTexture;
  private verticalExaggeration = 1.0;

  constructor(
    dataset: PagbilaoDataset,
    initialBaseTex: THREE.CanvasTexture,
    initialHighlightTex: THREE.CanvasTexture,
    maxAnisotropy: number,
  ) {
    this.dataset = dataset;
    this.maxAnisotropy = maxAnisotropy;
    this.group = new THREE.Group();
    this.group.name = 'pagbilao_terrain_system';

    initialBaseTex.anisotropy = maxAnisotropy;
    initialHighlightTex.anisotropy = maxAnisotropy;

    // High-frequency seamless world-space ground micro-detail (soil, gravel pebbles, sand & subtle dry fiber)
    const detailCanvas = document.createElement('canvas');
    detailCanvas.width = 256;
    detailCanvas.height = 256;
    const dctx = detailCanvas.getContext('2d')!;
    dctx.fillStyle = '#82807a';
    dctx.fillRect(0, 0, 256, 256);
    let dSeed = 7717;
    const dRand = () => {
      dSeed = (dSeed * 1664525 + 1013904223) >>> 0;
      return dSeed / 4294967296;
    };
    for (let i = 0; i < 8500; i++) {
      const x = dRand() * 256;
      const y = dRand() * 256;
      const pick = dRand();
      dctx.fillStyle =
        pick > 0.72
          ? 'rgba(202,192,168,0.22)' // pale sand / limestone pebble
          : pick > 0.42
          ? 'rgba(122,102,78,0.24)' // warm loamy soil grain
          : pick > 0.18
          ? 'rgba(66,60,52,0.22)' // dark earth / shadow speck
          : 'rgba(112,126,76,0.20)'; // sparse organic blade
      dctx.fillRect(x, y, pick > 0.85 ? 3 : 2, pick > 0.82 ? 3 : 2);
    }
    const detailTex = new THREE.CanvasTexture(detailCanvas);
    detailTex.wrapS = THREE.RepeatWrapping;
    detailTex.wrapT = THREE.RepeatWrapping;
    detailTex.anisotropy = maxAnisotropy;
    this.detailTex = detailTex;

    this.baseMaterial = new THREE.MeshStandardMaterial({
      map: initialBaseTex,
      roughness: 0.94,
      metalness: 0.01,
      side: THREE.FrontSide,
      polygonOffset: true,
      polygonOffsetFactor: 2,
      polygonOffsetUnits: 2,
    });

    this.baseMaterial.onBeforeCompile = (shader) => {
      shader.uniforms.uDetailTex = { value: detailTex };
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          '#include <common>\nvarying vec3 vWorldPosDetail;\nvarying vec3 vWorldNormDetail;',
        )
        .replace(
          '#include <worldpos_vertex>',
          '#include <worldpos_vertex>\nvWorldPosDetail = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvWorldNormDetail = normalize(mat3(modelMatrix) * objectNormal);',
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          '#include <common>\nuniform sampler2D uDetailTex;\nvarying vec3 vWorldPosDetail;\nvarying vec3 vWorldNormDetail;',
        )
        .replace(
          '#include <map_fragment>',
          `#include <map_fragment>
           float slopeAmt = 1.0 - clamp(vWorldNormDetail.y, 0.0, 1.0);
           vec3 detNear = texture2D(uDetailTex, vWorldPosDetail.xz * 0.14).rgb;
           vec3 detMid  = texture2D(uDetailTex, vWorldPosDetail.xz * 0.024).rgb;
           vec3 detMacro = texture2D(uDetailTex, vWorldPosDetail.xz * 0.0045).rgb;
           vec3 detailBlend = mix(mix(detMacro, detMid, 0.52), detNear, 0.46) * 1.96;
           // Natural neutral earth / warm sand / exposed rock modulation (no uniform green wash!)
           vec3 coastalTint = vec3(1.06, 1.00, 0.86);
           vec3 earthTint   = vec3(0.98, 0.96, 0.90);
           vec3 rockTint    = vec3(0.86, 0.83, 0.78);
           float isCoast = 1.0 - smoothstep(0.4, 3.8, vWorldPosDetail.y);
           float isRock  = smoothstep(0.14, 0.36, slopeAmt);
           vec3 bioTint = mix(earthTint, coastalTint, isCoast);
           bioTint = mix(bioTint, rockTint, isRock);
           diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * detailBlend * bioTint, vWorldPosDetail.y > 0.18 ? 0.54 : 0.10);
           // Blend subtle cool-gray rock scree on steep hillsides up close
           vec3 rockCol = vec3(0.46, 0.43, 0.39) * detailBlend;
           diffuseColor.rgb = mix(diffuseColor.rgb, rockCol, smoothstep(0.24, 0.46, slopeAmt) * 0.55);`,
        );
    };

    this.highlightMaterial = new THREE.MeshBasicMaterial({
      map: initialHighlightTex,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });

    this.groundRaycaster.layers.set(1);

    const globalNormals = this.computeGlobalNormals(1.0);

    for (let cz = 0; cz < CHUNKS_PER_SIDE; cz++) {
      for (let cx = 0; cx < CHUNKS_PER_SIDE; cx++) {
        const lod = new THREE.LOD();
        const hiGeo = this.buildChunkGeometry(cx, cz, 1, globalNormals);
        const medGeo = this.buildChunkGeometry(cx, cz, 2, globalNormals);
        const lowGeo = this.buildChunkGeometry(cx, cz, 4, globalNormals);
        this.chunkGeometries.push(hiGeo, medGeo, lowGeo);

        const hiMesh = new THREE.Mesh(hiGeo, this.baseMaterial);
        hiMesh.receiveShadow = true;
        hiMesh.layers.enable(1);
        hiMesh.name = `terrain_chunk_${cx}_${cz}_lod0`;

        const medMesh = new THREE.Mesh(medGeo, this.baseMaterial);
        medMesh.receiveShadow = true;
        medMesh.layers.enable(1);
        medMesh.name = `terrain_chunk_${cx}_${cz}_lod1`;

        const lowMesh = new THREE.Mesh(lowGeo, this.baseMaterial);
        lowMesh.receiveShadow = true;
        lowMesh.layers.enable(1);
        lowMesh.name = `terrain_chunk_${cx}_${cz}_lod2`;

        this.chunkMeshes.push(hiMesh, medMesh, lowMesh);

        // Draped highlight overlay piggybacks identically on terrain vertices (zero Z-fighting)
        const hiOverlay = new THREE.Mesh(hiGeo, this.highlightMaterial);
        hiOverlay.renderOrder = 2;
        const hiWrapper = new THREE.Group();
        hiWrapper.add(hiMesh, hiOverlay);

        const medOverlay = new THREE.Mesh(medGeo, this.highlightMaterial);
        medOverlay.renderOrder = 2;
        const medWrapper = new THREE.Group();
        medWrapper.add(medMesh, medOverlay);

        lod.addLevel(hiWrapper, 0);
        lod.addLevel(medWrapper, 16000);
        lod.addLevel(lowMesh, 29000);
        this.group.add(lod);
      }
    }
  }

  /**
   * True geographic elevation in real-world meters above sea level (unexaggerated).
   */
  public getElevationMeters(worldX: number, worldZ: number): number {
    return sampleElevation(worldX, worldZ, this.dataset);
  }

  /**
   * Rendered terrain surface Y coordinate (includes active vertical exaggeration).
   */
  public getSurfaceY(worldX: number, worldZ: number): number {
    return Math.max(0, sampleElevation(worldX, worldZ, this.dataset)) * this.verticalExaggeration;
  }

  /**
   * Exact height on the rendered DEM mesh triangle matching buildChunkGeometry's
   * anti-diagonal split (a-c-b for tc+tr<=1, b-c-d for tc+tr>1). Prevents roads
   * from dipping under terrain triangle ridges.
   */
  public getMeshTriangleY(worldX: number, worldZ: number): number {
    const { meta, dem } = this.dataset;
    const { cols, rows } = meta.dem;
    const { minX, minZ, maxX, maxZ } = meta.worldExtent.localXZ;
    const u = (worldX - minX) / (maxX - minX);
    const v = (worldZ - minZ) / (maxZ - minZ);
    const fc = Math.max(0, Math.min(cols - 1.0001, u * (cols - 1)));
    const fr = Math.max(0, Math.min(rows - 1.0001, v * (rows - 1)));
    const ic = Math.floor(fc);
    const ir = Math.floor(fr);
    const tc = fc - ic;
    const tr = fr - ir;
    const i00 = ir * cols + ic;
    const h00 = dem[i00];
    const h10 = dem[i00 + 1];
    const h01 = dem[i00 + cols];
    const h11 = dem[i00 + cols + 1];
    const raw =
      tc + tr <= 1
        ? h00 + (h10 - h00) * tc + (h01 - h00) * tr
        : h11 + (h01 - h11) * (1 - tc) + (h10 - h11) * (1 - tr);
    return Math.max(0, raw) * this.verticalExaggeration;
  }

  /**
   * Deterministic continuous ground height query matching the exact DEM surface.
   * Avoids multi-LOD Three.js Raycaster snapping/jitter between lod0/lod1/lod2 meshes.
   */
  public raycastGroundY(worldX: number, worldZ: number): number {
    return this.getSurfaceY(worldX, worldZ);
  }

  /**
   * Real terrain slope in degrees (always computed from true 1.0x unexaggerated DEM).
   */
  public getSlopeDeg(worldX: number, worldZ: number): number {
    return sampleSlopeDeg(worldX, worldZ, this.dataset);
  }

  /**
   * Unit surface normal vector in world space.
   */
  public getNormalAt(worldX: number, worldZ: number, out = new THREE.Vector3()): THREE.Vector3 {
    const d = Math.max(this.dataset.meta.dem.cellSizeEW, this.dataset.meta.dem.cellSizeNS);
    const hL = sampleElevation(worldX - d, worldZ, this.dataset) * this.verticalExaggeration;
    const hR = sampleElevation(worldX + d, worldZ, this.dataset) * this.verticalExaggeration;
    const hU = sampleElevation(worldX, worldZ - d, this.dataset) * this.verticalExaggeration;
    const hD = sampleElevation(worldX, worldZ + d, this.dataset) * this.verticalExaggeration;
    return out.set(-(hR - hL) / (2 * d), 1, -(hD - hU) / (2 * d)).normalize();
  }

  public getVerticalExaggeration(): number {
    return this.verticalExaggeration;
  }

  public setVerticalExaggeration(exag: number): void {
    this.verticalExaggeration = exag;
    const newNormals = this.computeGlobalNormals(exag);
    const { cols } = this.dataset.meta.dem;
    const cellsPerChunk = (cols - 1) / CHUNKS_PER_SIDE;

    let gIdx = 0;
    for (let cz = 0; cz < CHUNKS_PER_SIDE; cz++) {
      for (let cx = 0; cx < CHUNKS_PER_SIDE; cx++) {
        const rStart = cz * cellsPerChunk;
        const cStart = cx * cellsPerChunk;
        for (const stride of [1, 2, 4]) {
          const geo = this.chunkGeometries[gIdx++];
          const segs = cellsPerChunk / stride;
          const pos = geo.attributes.position as THREE.BufferAttribute;
          const nrm = geo.attributes.normal as THREE.BufferAttribute;
          let vi = 0;
          for (let lr = 0; lr <= segs; lr++) {
            const gr = rStart + lr * stride;
            for (let lc = 0; lc <= segs; lc++) {
              const gc = cStart + lc * stride;
              const idx = gr * cols + gc;
              pos.setY(vi, this.dataset.dem[idx] * exag);
              nrm.setXYZ(vi, newNormals[idx * 3], newNormals[idx * 3 + 1], newNormals[idx * 3 + 2]);
              vi++;
            }
          }
          pos.needsUpdate = true;
          nrm.needsUpdate = true;
          geo.computeBoundingBox();
          geo.computeBoundingSphere();
        }
      }
    }
  }

  public setBaseTexture(tex: THREE.CanvasTexture): void {
    tex.anisotropy = this.maxAnisotropy;
    const old = this.baseMaterial.map;
    this.baseMaterial.map = tex;
    this.baseMaterial.needsUpdate = true;
    if (old && old !== tex) old.dispose();
  }

  public setHighlightTexture(tex: THREE.CanvasTexture): void {
    tex.anisotropy = this.maxAnisotropy;
    const old = this.highlightMaterial.map;
    this.highlightMaterial.map = tex;
    this.highlightMaterial.needsUpdate = true;
    if (old && old !== tex) old.dispose();
  }

  public dispose(): void {
    this.chunkGeometries.forEach((g) => g.dispose());
    this.detailTex.dispose();
    this.baseMaterial.map?.dispose();
    this.baseMaterial.dispose();
    this.highlightMaterial.map?.dispose();
    this.highlightMaterial.dispose();
  }

  private computeGlobalNormals(exag: number): Float32Array {
    const { cols, rows, cellSizeEW, cellSizeNS } = this.dataset.meta.dem;
    const d = this.dataset.dem;
    const normals = new Float32Array(cols * rows * 3);
    for (let r = 0; r < rows; r++) {
      const rU = Math.max(0, r - 1);
      const rD = Math.min(rows - 1, r + 1);
      const dySpan = (rD - rU) * cellSizeNS;
      for (let c = 0; c < cols; c++) {
        const cL = Math.max(0, c - 1);
        const cR = Math.min(cols - 1, c + 1);
        const dxSpan = (cR - cL) * cellSizeEW;
        const hL = d[r * cols + cL] * exag;
        const hR = d[r * cols + cR] * exag;
        const hU = d[rU * cols + c] * exag;
        const hD = d[rD * cols + c] * exag;
        const nx = -(hR - hL) / dxSpan;
        const ny = 1;
        const nz = -(hD - hU) / dySpan;
        const inv = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz);
        const idx = (r * cols + c) * 3;
        normals[idx] = nx * inv;
        normals[idx + 1] = ny * inv;
        normals[idx + 2] = nz * inv;
      }
    }
    return normals;
  }

  private buildChunkGeometry(
    cx: number,
    cz: number,
    stride: number,
    globalNormals: Float32Array,
  ): THREE.BufferGeometry {
    const { meta, dem } = this.dataset;
    const { cols, rows } = meta.dem;
    const { minX, minZ, maxX, maxZ } = meta.worldExtent.localXZ;
    const worldW = maxX - minX;
    const worldH = maxZ - minZ;

    const cellsPerChunk = (cols - 1) / CHUNKS_PER_SIDE;
    const rStart = cz * cellsPerChunk;
    const cStart = cx * cellsPerChunk;
    const segs = cellsPerChunk / stride;
    const vCount = (segs + 1) * (segs + 1);

    const positions = new Float32Array(vCount * 3);
    const normals = new Float32Array(vCount * 3);
    const uvs = new Float32Array(vCount * 2);

    let vi = 0;
    for (let lr = 0; lr <= segs; lr++) {
      const gr = rStart + lr * stride;
      const vNorm = gr / (rows - 1);
      const wz = minZ + vNorm * worldH;
      for (let lc = 0; lc <= segs; lc++) {
        const gc = cStart + lc * stride;
        const uNorm = gc / (cols - 1);
        const wx = minX + uNorm * worldW;
        const gIdx = gr * cols + gc;

        positions[vi * 3] = wx;
        positions[vi * 3 + 1] = dem[gIdx];
        positions[vi * 3 + 2] = wz;

        normals[vi * 3] = globalNormals[gIdx * 3];
        normals[vi * 3 + 1] = globalNormals[gIdx * 3 + 1];
        normals[vi * 3 + 2] = globalNormals[gIdx * 3 + 2];

        uvs[vi * 2] = uNorm;
        uvs[vi * 2 + 1] = 1 - vNorm;
        vi++;
      }
    }

    const indices = new Uint32Array(segs * segs * 6);
    let ii = 0;
    for (let lr = 0; lr < segs; lr++) {
      for (let lc = 0; lc < segs; lc++) {
        const a = lr * (segs + 1) + lc;
        const b = a + 1;
        const c = a + (segs + 1);
        const d = c + 1;
        indices[ii++] = a;
        indices[ii++] = c;
        indices[ii++] = b;
        indices[ii++] = b;
        indices[ii++] = c;
        indices[ii++] = d;
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.setIndex(new THREE.BufferAttribute(indices, 1));
    geo.computeBoundingBox();
    geo.computeBoundingSphere();
    return geo;
  }
}
