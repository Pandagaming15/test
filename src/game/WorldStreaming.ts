import * as THREE from 'three';
import { BuildingMaterialLibrary, buildBuildingChunkGroup } from '../world/BuildingBuilder';
import {
  RoadMaterialLibrary,
  buildConsistentSurfaceMap,
  buildRoadChunkGroup,
  type CanonicalRoadSurface,
} from '../world/RoadBuilder';
import { buildLandmarkMarker } from '../world/LandmarkBuilder';
import { buildStandaloneCustomLandmark } from '../world/landmarks/CustomLandmarks';
import type {
  BuildingRecord,
  IntersectionNode,
  LandmarkRecord,
  Phase2Dataset,
  QcLayerFlags,
  RoadRecord,
} from '../types/game';
import type { TerrainSystem } from '../world/TerrainSystem';
import type { CollisionSystem } from './CollisionSystem';

interface LoadedChunk {
  key: string;
  cx: number;
  cz: number;
  lod: 0 | 1 | 2;
  buildingGroup: THREE.Group;
  roadGroup: THREE.Group;
  centerlineGroup: THREE.Group;
  landmarkGroup: THREE.Group;
  customLandmarkGroup: THREE.Group;
  buildingCount: number;
  landmarkCount: number;
}

/**
 * Geographic Chunk Streaming & 3-Level LOD Manager (500 m × 500 m chunks in UTM 51N):
 *  - LOD 0 (<= 1 chunk): Custom architectural landmark models + detailed roofs + building collision
 *  - LOD 1 (2 chunks): Full footprints + safe pitched roof caps
 *  - LOD 2 (>= 3 chunks): Optimized flat-roof silhouettes preserving exact identity
 */
export class WorldStreaming {
  public readonly root: THREE.Group;
  public readonly chunkSizeM: number;

  private readonly terrain: TerrainSystem;
  private readonly collision: CollisionSystem;
  private readonly bldgMats: BuildingMaterialLibrary;
  private readonly roadMats: RoadMaterialLibrary;

  private readonly bldgsByChunk = new Map<string, BuildingRecord[]>();
  private readonly roadsByChunk = new Map<string, RoadRecord[]>();
  private readonly intersectionsByChunk = new Map<string, IntersectionNode[]>();
  private readonly landmarksByChunk = new Map<string, LandmarkRecord[]>();
  private readonly surfaceMap: Map<string, CanonicalRoadSurface>;
  private readonly junctionSurfaceMap = new Map<string, CanonicalRoadSurface>();
  private readonly loaded = new Map<string, LoadedChunk>();
  private readonly roadRaycaster = new THREE.Raycaster();
  private readonly _rayOrigin = new THREE.Vector3();
  private readonly _rayDown = new THREE.Vector3(0, -1, 0);

  private lastCenterKey = '';
  private lastDrawDist = -1;
  private lastHighlightUnknown = false;
  private qcFlags: QcLayerFlags = {
    showTerrain: true,
    showWater: true,
    showBuildings: true,
    showRoadSurfaces: true,
    showRoadCenterlines: false,
    showIntersectionsAndDangling: false,
    showBridgesAndRail: true,
    showLandmarks: true,
    showParks: true,
    showVegetation: true,
    showBarangays: true,
    showMissingDataHighlight: false,
    showCollisionDebug: false,
    showChunkBoundaries: false,
  };

  public loadedBuildingCount = 0;
  public loadedLandmarkCount = 0;
  public loadedChunkCount = 0;

  constructor(
    dataset: Phase2Dataset,
    terrain: TerrainSystem,
    collision: CollisionSystem,
    maxAnisotropy: number,
  ) {
    this.chunkSizeM = dataset.manifest.chunkSizeM;
    this.terrain = terrain;
    this.collision = collision;
    this.root = new THREE.Group();
    this.root.name = 'pagbilao_streamed_chunks';

    this.bldgMats = new BuildingMaterialLibrary(maxAnisotropy);
    this.roadMats = new RoadMaterialLibrary(maxAnisotropy);
    this.roadRaycaster.layers.set(2);

    // Precompute unified surface map across ALL connected roads in Pagbilao
    this.surfaceMap = buildConsistentSurfaceMap(dataset.roads);
    const nodeVotes = new Map<string, { asphalt: number; concrete: number; unpaved: number }>();
    for (const r of dataset.roads) {
      const s = this.surfaceMap.get(r.id) ?? 'concrete';
      if (s === 'footpath') continue;
      for (const nId of [r.startNode, r.endNode]) {
        if (!nId) continue;
        let v = nodeVotes.get(nId);
        if (!v) { v = { asphalt: 0, concrete: 0, unpaved: 0 }; nodeVotes.set(nId, v); }
        v[s]++;
      }
    }
    for (const ix of dataset.intersections || []) {
      const v = nodeVotes.get(ix.id);
      if (!v) { this.junctionSurfaceMap.set(ix.id, 'concrete'); continue; }
      if (v.asphalt >= v.concrete && v.asphalt >= v.unpaved && v.asphalt > 0) {
        this.junctionSurfaceMap.set(ix.id, 'asphalt');
      } else if (v.unpaved > v.concrete && v.unpaved > v.asphalt) {
        this.junctionSurfaceMap.set(ix.id, 'unpaved');
      } else {
        this.junctionSurfaceMap.set(ix.id, 'concrete');
      }
    }

    for (const b of dataset.buildings) {
      let arr = this.bldgsByChunk.get(b.chunkKey);
      if (!arr) { arr = []; this.bldgsByChunk.set(b.chunkKey, arr); }
      arr.push(b);
    }

    // Assign each road to its primary chunk key using first point inside Pagbilao,
    // and keep road continuity clean across chunk boundaries (avoid duplicate overlapping meshes)
    const assignedRoads = new Set<string>();
    for (const r of dataset.roads) {
      if (assignedRoads.has(r.id) || r.ptsXZ.length < 2) continue;
      assignedRoads.add(r.id);
      const mid = r.ptsXZ[Math.floor(r.ptsXZ.length / 2)];
      const ck = `${Math.floor(mid[0] / this.chunkSizeM)}_${Math.floor(mid[1] / this.chunkSizeM)}`;
      let arr = this.roadsByChunk.get(ck);
      if (!arr) { arr = []; this.roadsByChunk.set(ck, arr); }
      arr.push(r);
    }

    for (const ix of dataset.intersections || []) {
      let arr = this.intersectionsByChunk.get(ix.chunkKey);
      if (!arr) { arr = []; this.intersectionsByChunk.set(ix.chunkKey, arr); }
      arr.push(ix);
    }

    for (const l of dataset.landmarks) {
      let arr = this.landmarksByChunk.get(l.chunkKey);
      if (!arr) { arr = []; this.landmarksByChunk.set(l.chunkKey, arr); }
      arr.push(l);
    }
  }

  /**
   * Returns deterministic, stable ground height accounting for tightly draped roads
   * and bridges — never snapping erratically between terrain LOD levels.
   */
  public getStableGroundY(worldX: number, worldZ: number): number {
    const baseY = Math.max(this.terrain.getMeshTriangleY(worldX, worldZ), this.terrain.getSurfaceY(worldX, worldZ));
    const roadGroups: THREE.Object3D[] = [];
    this.loaded.forEach((ch) => {
      if (ch.roadGroup.visible) roadGroups.push(ch.roadGroup);
    });
    if (roadGroups.length > 0) {
      this._rayOrigin.set(worldX, baseY + 2.0, worldZ);
      this.roadRaycaster.set(this._rayOrigin, this._rayDown);
      this.roadRaycaster.far = 3.2;
      const hits = this.roadRaycaster.intersectObjects(roadGroups, true);
      if (hits.length > 0) {
        const hy = hits[0].point.y;
        // Raised non-clipping roadbed sits +0.18..0.42 m above exact DEM triangle surface
        if (hy >= baseY - 0.12 && hy <= baseY + 0.85) {
          return hy;
        }
      }
    }
    return baseY;
  }

  public getChunkCoords(x: number, z: number): { cx: number; cz: number; key: string } {
    const cx = Math.floor(x / this.chunkSizeM);
    const cz = Math.floor(z / this.chunkSizeM);
    return { cx, cz, key: `${cx}_${cz}` };
  }

  public setQcFlags(flags: QcLayerFlags): void {
    this.qcFlags = { ...flags };
    this.loaded.forEach((ch) => {
      ch.buildingGroup.visible = flags.showBuildings;
      ch.customLandmarkGroup.visible = flags.showBuildings;
      ch.roadGroup.visible = flags.showRoadSurfaces;
      ch.centerlineGroup.visible = flags.showRoadCenterlines;
      ch.landmarkGroup.visible = flags.showLandmarks;
    });
  }

  public update(focusX: number, focusZ: number, drawDistChunks: number, showLandmarks: boolean, elapsedSec: number): void {
    const { cx: ccx, cz: ccz, key } = this.getChunkCoords(focusX, focusZ);
    const effectiveShowLm = showLandmarks && this.qcFlags.showLandmarks;

    this.loaded.forEach((ch) => {
      ch.landmarkGroup.visible = effectiveShowLm;
      if (effectiveShowLm) {
        ch.landmarkGroup.children.forEach((lmG) => {
          const gem = lmG.getObjectByName('beacon_gem');
          if (gem) gem.rotation.y = elapsedSec * 1.1;
        });
      }
    });

    if (
      key === this.lastCenterKey &&
      drawDistChunks === this.lastDrawDist &&
      this.qcFlags.showMissingDataHighlight === this.lastHighlightUnknown
    ) {
      return;
    }
    this.lastCenterKey = key;
    this.lastDrawDist = drawDistChunks;
    this.lastHighlightUnknown = this.qcFlags.showMissingDataHighlight;

    const needed = new Map<string, 0 | 1 | 2>();
    for (let dz = -drawDistChunks; dz <= drawDistChunks; dz++) {
      for (let dx = -drawDistChunks; dx <= drawDistChunks; dx++) {
        const distCheb = Math.max(Math.abs(dx), Math.abs(dz));
        if (distCheb > drawDistChunks) continue;
        const k = `${ccx + dx}_${ccz + dz}`;
        if (
          !this.bldgsByChunk.has(k) &&
          !this.roadsByChunk.has(k) &&
          !this.landmarksByChunk.has(k) &&
          !this.intersectionsByChunk.has(k)
        ) {
          continue;
        }
        const lod: 0 | 1 | 2 = distCheb <= 1 ? 0 : distCheb === 2 ? 1 : 2;
        needed.set(k, lod);
      }
    }

    for (const [k, ch] of [...this.loaded.entries()]) {
      const targetLod = needed.get(k);
      if (targetLod === undefined || targetLod !== ch.lod) {
        this.unloadChunk(k);
      }
    }

    for (const [k, lod] of needed) {
      if (!this.loaded.has(k)) {
        const [sx, sz] = k.split('_').map(Number);
        this.loadChunk(k, sx, sz, lod, effectiveShowLm);
      }
    }

    this.recomputeCounts();
  }

  public setShadowsEnabled(enabled: boolean): void {
    this.loaded.forEach((ch) => {
      if (ch.lod !== 0) return;
      ch.buildingGroup.traverse((o) => {
        if (o instanceof THREE.Mesh) o.castShadow = enabled;
      });
    });
  }

  public getPickableObjects(): THREE.Object3D[] {
    const out: THREE.Object3D[] = [];
    this.loaded.forEach((ch) => {
      if (ch.buildingGroup.visible) out.push(ch.buildingGroup);
      if (ch.customLandmarkGroup.visible) out.push(ch.customLandmarkGroup);
      if (ch.roadGroup.visible) out.push(ch.roadGroup);
    });
    return out;
  }

  private loadChunk(key: string, cx: number, cz: number, lod: 0 | 1 | 2, showLandmarks: boolean): void {
    const bldgs = this.bldgsByChunk.get(key) || [];
    const roads = this.roadsByChunk.get(key) || [];
    const ixs = this.intersectionsByChunk.get(key) || [];
    const lms = this.landmarksByChunk.get(key) || [];

    const { group: buildingGroup, baseHeights } = buildBuildingChunkGroup(
      bldgs,
      this.terrain,
      this.bldgMats,
      lod,
      this.qcFlags.showMissingDataHighlight,
    );
    buildingGroup.visible = this.qcFlags.showBuildings;

    const { surfaceGroup: roadGroup, centerlineGroup } = buildRoadChunkGroup(
      roads,
      ixs,
      this.terrain,
      this.roadMats,
      this.surfaceMap,
      this.junctionSurfaceMap,
    );
    roadGroup.visible = this.qcFlags.showRoadSurfaces;
    centerlineGroup.visible = this.qcFlags.showRoadCenterlines;

    const landmarkGroup = new THREE.Group();
    landmarkGroup.visible = showLandmarks;
    const customLandmarkGroup = new THREE.Group();
    customLandmarkGroup.visible = this.qcFlags.showBuildings;

    for (const lm of lms) {
      landmarkGroup.add(buildLandmarkMarker(lm, this.terrain));
      if (lod <= 1 && lm.customModelId && !lm.linkedBuildingId) {
        const cm = buildStandaloneCustomLandmark(lm, this.terrain);
        if (cm) customLandmarkGroup.add(cm);
      }
    }

    this.root.add(buildingGroup, customLandmarkGroup, roadGroup, centerlineGroup, landmarkGroup);
    if (bldgs.length > 0) {
      this.collision.addChunkBuildings(key, bldgs, baseHeights);
    }

    this.loaded.set(key, {
      key,
      cx,
      cz,
      lod,
      buildingGroup,
      roadGroup,
      centerlineGroup,
      landmarkGroup,
      customLandmarkGroup,
      buildingCount: bldgs.length,
      landmarkCount: lms.length,
    });
  }

  private unloadChunk(key: string): void {
    const ch = this.loaded.get(key);
    if (!ch) return;
    this.collision.removeChunk(key);

    const disposeGroup = (grp: THREE.Group, disposeMats: boolean) => {
      grp.traverse((o) => {
        if (o instanceof THREE.Mesh || o instanceof THREE.Line) {
          o.geometry.dispose();
          if (disposeMats) {
            if (Array.isArray(o.material)) o.material.forEach((m) => m.dispose());
            else if (o.material !== this.roadMats.centerlineMat) o.material.dispose();
          }
        }
      });
      this.root.remove(grp);
    };

    disposeGroup(ch.buildingGroup, false);
    disposeGroup(ch.customLandmarkGroup, true);
    disposeGroup(ch.roadGroup, false);
    disposeGroup(ch.centerlineGroup, false);
    disposeGroup(ch.landmarkGroup, true);
    this.loaded.delete(key);
  }

  private recomputeCounts(): void {
    let b = 0, l = 0;
    this.loaded.forEach((ch) => {
      b += ch.buildingCount;
      l += ch.landmarkCount;
    });
    this.loadedBuildingCount = b;
    this.loadedLandmarkCount = l;
    this.loadedChunkCount = this.loaded.size;
  }

  public dispose(): void {
    for (const k of [...this.loaded.keys()]) {
      this.unloadChunk(k);
    }
    this.bldgMats.dispose();
    this.roadMats.dispose();
  }
}
