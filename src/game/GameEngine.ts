import * as THREE from 'three';
import { PagbilaoWorld } from '../world/PagbilaoWorld';
import { BridgeAndRailSystem } from '../world/bridges/BridgeAndRailBuilder';
import { SkyAtmosphere } from '../world/SkyAtmosphere';
import { ParkSystem } from '../world/parks/ParkSystem';
import { VegetationSystem } from '../world/vegetation/VegetationSystem';
import { DaunganSystem } from '../world/barangays/DaunganSystem';
import { WorldPopulateSystem } from '../world/WorldPopulateSystem';
import { CollisionSystem } from './CollisionSystem';
import { WorldStreaming } from './WorldStreaming';
import { PlayerCharacter } from '../player/PlayerCharacter';
import { PlayerController } from '../player/PlayerController';
import { MotorcycleVehicle } from '../player/MotorcycleVehicle';
import type { PagbilaoDataset, CursorTelemetry, LayerVisibility, MapMode, CameraMode } from '../types/game_reexport';
import type {
  BridgeRecord,
  BuildingRecord,
  GameHudSnapshot,
  GraphicsSettings,
  InteractableTarget,
  LandmarkRecord,
  Phase2Dataset,
  QcLayerFlags,
  RoadRecord,
} from '../types/game';

const _proj = new THREE.Vector3();
const _ndc = new THREE.Vector2();

/**
 * Unified Phase 003 Pagbilao Digital Twin Game Engine.
 * Builds directly on the Phase 001 geographic foundation with:
 *  - 3-LOD real-footprint buildings & custom heritage landmarks
 *  - Dedicated road bridges, PNR steel truss bridges, historic adobe stone bridges & PNR track
 *  - Source-driven road network with shared intersection caps & QC debug overlays
 *  - Raycast building/road/bridge/landmark inspection + 3D footprint highlight
 */
export class GameEngine {
  public readonly world: PagbilaoWorld;
  public readonly phase2: Phase2Dataset;
  public readonly collision: CollisionSystem;
  public readonly streaming: WorldStreaming;
  public readonly bridgesAndRail: BridgeAndRailSystem;
  public readonly sky: SkyAtmosphere;
  public readonly parks: ParkSystem;
  public readonly vegetation: VegetationSystem;
  public readonly populate: WorldPopulateSystem;
  public readonly daungan: DaunganSystem | null;
  public readonly motorcycle: MotorcycleVehicle;
  public readonly player: PlayerCharacter;
  public readonly playerController: PlayerController;

  private readonly sunLight: THREE.DirectionalLight;
  private readonly qcNodesGroup: THREE.Group;
  private readonly chunkBoundsGroup: THREE.Group;
  private readonly collisionDebugGroup: THREE.Group;
  private readonly highlightGroup: THREE.Group;
  private readonly raycaster = new THREE.Raycaster();

  private appMode: 'play' | 'explore' = 'play';
  private paused = false;
  private graphics: GraphicsSettings;
  private fpsFrames = 0;
  private fpsClock = performance.now();
  private currentFps = 60;
  private elapsedSec = 0;
  private showChunkBounds = false;
  private showCollisionDebug = false;
  private lastDebugCenterKey = '';
  private lastCollisionUpdate = 0;

  constructor(
    container: HTMLElement,
    geoDataset: PagbilaoDataset,
    phase2Dataset: Phase2Dataset,
    initialGraphics: GraphicsSettings,
    initialMapMode: MapMode,
    initialLayers: LayerVisibility,
    onSatelliteStatus?: (status: CursorTelemetry['satelliteStatus']) => void,
  ) {
    this.phase2 = phase2Dataset;
    this.graphics = { ...initialGraphics };

    // 1. Mount Phase 001 geographic foundation
    this.world = new PagbilaoWorld(
      container,
      geoDataset,
      initialMapMode,
      initialLayers,
      onSatelliteStatus,
      undefined,
      {
        buildings: phase2Dataset.buildings || [],
        woods: phase2Dataset.woods || [],
        parks: phase2Dataset.parks || [],
        daunganCenterXZ: phase2Dataset.daunganEnv?.centerXZ ?? null,
      },
    );

    // 2. Dynamic sun shadows centered around player (disabled on software WebGL)
    this.world.renderer.shadowMap.enabled = !this.world.isSoftwareGl && initialGraphics.shadows;
    this.world.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.sunLight = new THREE.DirectionalLight(0xffe7b8, 1.25);
    this.sunLight.castShadow = !this.world.isSoftwareGl && initialGraphics.shadows;
    this.sunLight.shadow.mapSize.set(1024, 1024);
    this.sunLight.shadow.camera.near = 20;
    this.sunLight.shadow.camera.far = 420;
    const d = 120;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.04;
    this.world.scene.add(this.sunLight);
    this.world.scene.add(this.sunLight.target);

    this.world.scene.fog = new THREE.FogExp2(0xd8d7c8, initialGraphics.fogDensity);

    // 2.5 Tropical Sky Dome, Drifting Clouds & Atmosphere (replaces flat solid background)
    this.sky = new SkyAtmosphere();
    this.world.scene.add(this.sky.mesh);

    // 3. Dedicated Bridges & PNR South Main Line Track
    const maxAniso = this.world.renderer.capabilities.getMaxAnisotropy();
    this.bridgesAndRail = new BridgeAndRailSystem(
      phase2Dataset.bridges || [],
      phase2Dataset.railways || [],
      this.world.terrain,
      maxAniso,
    );
    this.world.scene.add(this.bridgesAndRail.root);

    // 3.5 Pagbilao Municipal Park & Plaza + Verified OSM Parks & Sports Courts
    this.parks = new ParkSystem(phase2Dataset.parks || [], this.world.terrain, maxAniso);
    this.world.scene.add(this.parks.root);

    // 4. QC Junction, Dangling Endpoints, Chunk Grid & Collision Debug Overlays (hidden by default)
    this.qcNodesGroup = this.buildQcNodesGroup(phase2Dataset);
    this.qcNodesGroup.visible = false;
    this.world.scene.add(this.qcNodesGroup);

    this.chunkBoundsGroup = new THREE.Group();
    this.chunkBoundsGroup.name = 'qc_chunk_boundaries';
    this.chunkBoundsGroup.visible = false;
    this.world.scene.add(this.chunkBoundsGroup);

    this.collisionDebugGroup = new THREE.Group();
    this.collisionDebugGroup.name = 'qc_collision_debug';
    this.collisionDebugGroup.visible = false;
    this.world.scene.add(this.collisionDebugGroup);

    // 5. 3D Footprint Selection Highlight Group
    this.highlightGroup = new THREE.Group();
    this.highlightGroup.name = 'inspect_footprint_highlight';
    this.world.scene.add(this.highlightGroup);

    // 6. Spatial-hashed building/tree collision & 500 m chunk streaming (3-level LOD)
    this.collision = new CollisionSystem();
    this.streaming = new WorldStreaming(phase2Dataset, this.world.terrain, this.collision, maxAniso);
    this.world.scene.add(this.streaming.root);

    // 6.5 Geographically informed instanced tropical vegetation & forests
    this.vegetation = new VegetationSystem(
      phase2Dataset.buildings || [],
      phase2Dataset.roads || [],
      phase2Dataset.railways || [],
      phase2Dataset.parks || [],
      phase2Dataset.woods || [],
      this.world.terrain,
      this.collision,
      phase2Dataset.manifest.chunkSizeM,
    );
    this.world.scene.add(this.vegetation.root);

    // 6.8 Permanent Barangay 2 Daungan (Pob.) reconstruction (never unloaded by chunk streaming!)
    this.daungan = phase2Dataset.daunganEnv
      ? new DaunganSystem(phase2Dataset.daunganEnv, this.world.terrain, this.collision)
      : null;
    if (this.daungan) {
      this.world.scene.add(this.daungan.root);
    }

    // 6.9 Chunked roadside world population (leveled infill houses, utility poles, wires, fences, tricycles & umbrellas)
    this.populate = new WorldPopulateSystem(
      phase2Dataset.buildings || [],
      phase2Dataset.landmarks || [],
      phase2Dataset.roads || [],
      phase2Dataset.railways || [],
      phase2Dataset.bridges || [],
      phase2Dataset.parks || [],
      geoDataset.hydrography.waterPolygons || [],
      phase2Dataset.daunganEnv,
      this.world.terrain,
      this.collision,
      this.world.boundaries,
      this.world.coords,
      phase2Dataset.manifest.chunkSizeM,
    );
    this.world.scene.add(this.populate.root);

    const [sx, sz] = phase2Dataset.manifest.spawn.worldXZ;
    this.streaming.update(sx, sz, initialGraphics.drawDistanceChunks, initialGraphics.showLandmarks, 0);
    this.vegetation.update(sx, sz, initialGraphics.drawDistanceChunks);
    this.populate.update(sx, sz, initialGraphics.drawDistanceChunks);
    this.sky.update(0, this.world.camera.position);

    // 7. Articulated 1.75 m humanoid player character, rideable motorcycle & controller
    this.player = new PlayerCharacter();
    this.world.scene.add(this.player.root);

    this.motorcycle = new MotorcycleVehicle();
    this.motorcycle.root.visible = false;
    this.world.scene.add(this.motorcycle.root);

    this.playerController = new PlayerController(
      this.player,
      this.world.camera,
      this.world.renderer.domElement,
      this.world.coords,
      this.world.terrain,
      this.collision,
      phase2Dataset.manifest.spawn.worldXZ,
      (x, z) => this.streaming.getStableGroundY(x, z),
    );

    this.setAppMode('play');
  }

  private buildQcNodesGroup(ds: Phase2Dataset): THREE.Group {
    const g = new THREE.Group();
    g.name = 'qc_road_nodes';
    const ixGeo = new THREE.SphereGeometry(1.1, 6, 6);
    const ixMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
    const dgGeo = new THREE.ConeGeometry(1.2, 3.2, 5);
    const dgMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b });

    const ixList = ds.intersections || [];
    if (ixList.length > 0) {
      const ixInst = new THREE.InstancedMesh(ixGeo, ixMat, ixList.length);
      const dummy = new THREE.Object3D();
      ixList.forEach((ix, i) => {
        dummy.position.set(ix.x, this.world.terrain.getSurfaceY(ix.x, ix.z) + 1.2, ix.z);
        dummy.updateMatrix();
        ixInst.setMatrixAt(i, dummy.matrix);
      });
      g.add(ixInst);
    }

    const dgList = ds.danglingEndpoints || [];
    if (dgList.length > 0) {
      const dgInst = new THREE.InstancedMesh(dgGeo, dgMat, dgList.length);
      const dummy = new THREE.Object3D();
      dgList.forEach(([x, z], i) => {
        dummy.position.set(x, this.world.terrain.getSurfaceY(x, z) + 2.0, z);
        dummy.updateMatrix();
        dgInst.setMatrixAt(i, dummy.matrix);
      });
      g.add(dgInst);
    }
    return g;
  }

  private clearDisposableGroup(grp: THREE.Group): void {
    while (grp.children.length > 0) {
      const c = grp.children.pop()!;
      if (c instanceof THREE.Line || c instanceof THREE.LineSegments || c instanceof THREE.Mesh) {
        c.geometry.dispose();
        if (Array.isArray(c.material)) c.material.forEach((m) => m.dispose());
        else c.material.dispose();
      }
    }
  }

  private rebuildChunkBoundaries(focusX: number, focusZ: number): void {
    this.clearDisposableGroup(this.chunkBoundsGroup);
    const size = this.phase2.manifest.chunkSizeM;
    const ccx = Math.floor(focusX / size);
    const ccz = Math.floor(focusZ / size);
    const r = Math.min(3, Math.max(2, this.graphics.drawDistanceChunks));
    const coords: number[] = [];
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        const x0 = (ccx + dx) * size;
        const z0 = (ccz + dz) * size;
        const x1 = x0 + size;
        const z1 = z0 + size;
        const y00 = this.world.terrain.getSurfaceY(x0, z0) + 1.5;
        const y10 = this.world.terrain.getSurfaceY(x1, z0) + 1.5;
        const y11 = this.world.terrain.getSurfaceY(x1, z1) + 1.5;
        const y01 = this.world.terrain.getSurfaceY(x0, z1) + 1.5;
        coords.push(
          x0, y00, z0, x1, y10, z0,
          x1, y10, z0, x1, y11, z1,
          x1, y11, z1, x0, y01, z1,
          x0, y01, z1, x0, y00, z0,
        );
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(coords, 3));
    const mat = new THREE.LineBasicMaterial({ color: 0xf43f5e, transparent: true, opacity: 0.72 });
    this.chunkBoundsGroup.add(new THREE.LineSegments(geo, mat));
  }

  private rebuildCollisionDebug(focusX: number, focusZ: number): void {
    this.clearDisposableGroup(this.collisionDebugGroup);
    const { buildings, circles } = this.collision.getDebugCollidersNear(focusX, focusZ, 95);
    const bCoords: number[] = [];
    for (const b of buildings) {
      const poly = b.polygon;
      if (poly.length < 3) continue;
      for (let i = 0; i < poly.length; i++) {
        const [ax, az] = poly[i];
        const [bx, bz] = poly[(i + 1) % poly.length];
        const ay = this.world.terrain.getSurfaceY(ax, az) + 1.1;
        const by = this.world.terrain.getSurfaceY(bx, bz) + 1.1;
        bCoords.push(ax, ay, az, bx, by, bz);
      }
    }
    if (bCoords.length > 0) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(bCoords, 3));
      this.collisionDebugGroup.add(
        new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: 0xf97316 })),
      );
    }

    const cCoords: number[] = [];
    const segs = 10;
    for (const c of circles) {
      const y = this.world.terrain.getSurfaceY(c.x, c.z) + 1.05;
      for (let i = 0; i < segs; i++) {
        const a0 = (i / segs) * Math.PI * 2;
        const a1 = ((i + 1) / segs) * Math.PI * 2;
        cCoords.push(
          c.x + Math.cos(a0) * c.radius, y, c.z + Math.sin(a0) * c.radius,
          c.x + Math.cos(a1) * c.radius, y, c.z + Math.sin(a1) * c.radius,
        );
      }
    }
    if (cCoords.length > 0) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(cCoords, 3));
      this.collisionDebugGroup.add(
        new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: 0x22c55e })),
      );
    }
  }

  public setQcFlags(flags: QcLayerFlags): void {
    this.streaming.setQcFlags(flags);
    this.world.terrain.group.visible = flags.showTerrain;
    this.world.water.group.visible = flags.showWater;
    this.bridgesAndRail.root.visible = flags.showBridgesAndRail;
    this.parks.root.visible = flags.showParks;
    this.vegetation.root.visible = flags.showVegetation;
    this.populate.setVisible(flags.showBuildings);
    this.qcNodesGroup.visible = flags.showIntersectionsAndDangling;
    this.showChunkBounds = flags.showChunkBoundaries;
    this.showCollisionDebug = flags.showCollisionDebug;
    this.chunkBoundsGroup.visible = flags.showChunkBoundaries;
    this.collisionDebugGroup.visible = flags.showCollisionDebug;
    if (flags.showChunkBoundaries) {
      this.lastDebugCenterKey = '';
      this.rebuildChunkBoundaries(this.playerController.position.x, this.playerController.position.z);
    }
    if (flags.showCollisionDebug) {
      this.lastCollisionUpdate = 0;
      this.rebuildCollisionDebug(this.playerController.position.x, this.playerController.position.z);
    }
  }

  public highlightFootprint(footprintXZ?: [number, number][]): void {
    while (this.highlightGroup.children.length > 0) {
      const c = this.highlightGroup.children.pop()!;
      if (c instanceof THREE.Line || c instanceof THREE.Mesh) {
        c.geometry.dispose();
        if (Array.isArray(c.material)) c.material.forEach((m) => m.dispose());
        else c.material.dispose();
      }
    }
    if (!footprintXZ || footprintXZ.length < 3) return;
    const pts = footprintXZ.map(([x, z]) => new THREE.Vector3(x, this.world.terrain.getSurfaceY(x, z) + 0.9, z));
    pts.push(pts[0].clone());
    const geo = new THREE.BufferGeometry().setFromPoints(pts);
    const mat = new THREE.LineBasicMaterial({ color: 0xffd166 });
    this.highlightGroup.add(new THREE.Line(geo, mat));
  }

  public pickAtClientPos(clientX: number, clientY: number): InteractableTarget | null {
    const rect = this.world.renderer.domElement.getBoundingClientRect();
    _ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    _ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(_ndc, this.world.camera);

    const targets = [
      ...this.streaming.getPickableObjects(),
      ...this.populate.getPickableObjects(),
      this.bridgesAndRail.root,
      ...(this.parks.root.visible ? [this.parks.root] : []),
      ...(this.daungan && this.daungan.root.visible ? [this.daungan.root] : []),
    ];
    const hits = this.raycaster.intersectObjects(targets, true);
    if (!hits.length) return null;

    for (const hit of hits) {
      let cur: THREE.Object3D | null = hit.object;
      while (cur) {
        const ud = cur.userData;
        if (ud?.inspectKind === 'building' && ud.building) {
          const b = ud.building as BuildingRecord;
          const distM = Math.hypot(b.centerXZ[0] - this.playerController.position.x, b.centerXZ[1] - this.playerController.position.z);
          return {
            kind: 'building',
            id: b.id,
            name: b.name || `${b.category === 'unknown' ? 'Unidentified' : b.category.charAt(0).toUpperCase() + b.category.slice(1)} Building`,
            category: b.category,
            subcategory: b.subcategory,
            barangay: b.barangay,
            distanceM: distM,
            worldXZ: b.centerXZ,
            wgs: b.wgs,
            description: `${b.architecturalStyle}. Footprint ${b.areaM2.toFixed(0)} m² · ${b.levels} level${b.levels > 1 ? 's' : ''} · ${b.roofShape} roof.`,
            accuracyStatus: `${b.confidence.toUpperCase()} — ${b.heightSource === 'estimated' ? 'estimated height' : b.heightSource}`,
            confidence: b.confidence,
            osmSource: `OpenStreetMap way/${b.osmId}`,
            sourceUrls: b.sourceUrls,
            heightInfo: `${b.heightM.toFixed(1)} m (${b.heightSource})`,
            historicalStatus: b.historicalStatus,
            footprintXZ: b.footprintXZ,
          };
        }
        if (ud?.inspectKind === 'landmark' && ud.landmark) {
          const lm = ud.landmark as LandmarkRecord;
          const distM = Math.hypot(lm.worldXZ[0] - this.playerController.position.x, lm.worldXZ[1] - this.playerController.position.z);
          return {
            kind: 'landmark',
            id: lm.id,
            name: lm.name,
            category: lm.category,
            barangay: lm.barangay,
            distanceM: distM,
            worldXZ: lm.worldXZ,
            wgs: lm.wgs,
            description: lm.description,
            accuracyStatus: lm.accuracyStatus,
            confidence: lm.confidence,
            osmSource: lm.osmSource,
            sourceUrls: lm.sourceUrls,
            historicalStatus: lm.historicalStatus,
            enterable: lm.enterable,
          };
        }
        if (ud?.inspectKind === 'bridge' && ud.bridge) {
          const br = ud.bridge as BridgeRecord;
          const distM = Math.hypot(br.centerXZ[0] - this.playerController.position.x, br.centerXZ[1] - this.playerController.position.z);
          return {
            kind: 'bridge',
            id: br.id,
            name: br.name,
            category: br.kind.replace('_', ' '),
            subcategory: br.style.replace('_', ' '),
            barangay: br.barangay,
            distanceM: distM,
            worldXZ: br.centerXZ,
            description: `${br.description}${br.waterwayName ? ` Crosses near ${br.waterwayName} (${br.waterwayDistM} m).` : ''}`,
            accuracyStatus: `${br.confidence.toUpperCase()} — ${br.surface}`,
            confidence: br.confidence,
            osmSource: br.osmId ? `OpenStreetMap way/${br.osmId}` : 'LGU Pagbilao Tourism',
            sourceUrls: br.sourceUrls,
            historicalStatus: br.historicalStatus,
          };
        }
        if (ud?.inspectKind === 'road' && ud.road) {
          const r = ud.road as RoadRecord;
          const mid = r.ptsXZ[Math.floor(r.ptsXZ.length / 2)];
          return {
            kind: 'road',
            id: r.id,
            name: r.name || `Unnamed ${r.roadClass} road`,
            category: r.roadClass,
            subcategory: `highway=${r.highway}`,
            barangay: this.world.boundaries.findBarangayAt(mid[0], mid[1])?.name || 'Pagbilao',
            distanceM: Math.hypot(mid[0] - this.playerController.position.x, mid[1] - this.playerController.position.z),
            worldXZ: mid,
            description: `Width: ${r.widthM.toFixed(1)} m (${r.widthSource}) · Surface: ${r.surface} (${r.surfaceSource})${r.oneway ? ' · One-way' : ''}`,
            accuracyStatus: r.widthSource === 'osm_width' ? 'VERIFIED OSM width' : `ESTIMATED (${r.widthSource})`,
            confidence: r.widthSource === 'osm_width' ? 'verified' : 'supported',
            osmSource: `OpenStreetMap way/${r.osmId}`,
            sourceUrls: [`https://www.openstreetmap.org/way/${r.osmId}`],
          };
        }
        cur = cur.parent;
      }
    }
    return null;
  }

  public setAppMode(mode: 'play' | 'explore'): void {
    this.appMode = mode;
    if (mode === 'play') {
      this.world.controller.orbit.enabled = false;
      this.player.root.visible = true;
      this.playerController.setActive(!this.paused);
      this.playerController.snapCamera();
      this.world.scene.fog = new THREE.FogExp2(0xb8cede, this.graphics.fogDensity);
    } else {
      this.playerController.setActive(false);
      this.world.controller.setMode('orbit');
      this.world.controller.resetCamera();
      this.world.scene.fog = new THREE.FogExp2(0xb8cede, 0.0000145);
    }
  }

  public getAppMode(): 'play' | 'explore' {
    return this.appMode;
  }

  public setPaused(paused: boolean): void {
    this.paused = paused;
    this.playerController.setActive(this.appMode === 'play' && !paused);
  }

  public setExploreCameraMode(mode: CameraMode): void {
    if (this.appMode === 'explore') {
      this.world.controller.setMode(mode);
    }
  }

  public setGraphics(next: GraphicsSettings): void {
    this.graphics = { ...next };
    const allowShadow = !this.world.isSoftwareGl && next.shadows;
    this.world.renderer.shadowMap.enabled = allowShadow;
    this.sunLight.castShadow = allowShadow;
    this.streaming.setShadowsEnabled(allowShadow);
    if (this.appMode === 'play') {
      this.world.scene.fog = new THREE.FogExp2(0xb8cede, next.fogDensity);
    }
  }

  public toggleMotorcycle(forceState?: boolean): boolean {
    const riding = this.playerController.toggleMotorcycle(forceState);
    this.motorcycle.root.visible = riding;
    if (riding) {
      this.motorcycle.position.copy(this.playerController.position);
      this.motorcycle.yaw = this.playerController.yaw;
    }
    return riding;
  }

  public teleportPlayerTo(worldX: number, worldZ: number): void {
    this.streaming.update(
      worldX,
      worldZ,
      this.graphics.drawDistanceChunks,
      this.graphics.showLandmarks,
      this.elapsedSec,
    );
    this.playerController.teleportTo(worldX, worldZ);
    if (this.playerController.ridingMotorcycle) {
      this.motorcycle.position.copy(this.playerController.position);
    }
    if (this.appMode !== 'play') {
      this.setAppMode('play');
    }
  }

  public step(dt: number): void {
    this.elapsedSec += dt;

    this.fpsFrames++;
    const now = performance.now();
    if (now - this.fpsClock >= 500) {
      this.currentFps = Math.round((this.fpsFrames * 1000) / (now - this.fpsClock));
      this.fpsFrames = 0;
      this.fpsClock = now;
    }

    let focusX = this.playerController.position.x;
    let focusZ = this.playerController.position.z;

    if (this.appMode === 'play') {
      if (!this.paused) {
        this.playerController.update(dt);
      }
      const p = this.playerController.position;
      focusX = p.x;
      focusZ = p.z;
      this.streaming.update(
        p.x,
        p.z,
        this.graphics.drawDistanceChunks,
        this.graphics.showLandmarks,
        this.elapsedSec,
      );
      this.vegetation.update(p.x, p.z, this.graphics.drawDistanceChunks);
      this.populate.update(p.x, p.z, this.graphics.drawDistanceChunks);

      // Update rideable motorcycle visual sync & terrain pitch alignment
      if (this.playerController.ridingMotorcycle) {
        this.motorcycle.root.visible = true;
        this.motorcycle.position.copy(p);
        this.motorcycle.yaw = this.playerController.yaw;
        const speedMs = Math.hypot(this.playerController.velocity.x, this.playerController.velocity.z);
        const fx = p.x - Math.sin(this.playerController.yaw) * 1.1;
        const fz = p.z - Math.cos(this.playerController.yaw) * 1.1;
        const bx = p.x + Math.sin(this.playerController.yaw) * 1.1;
        const bz = p.z + Math.cos(this.playerController.yaw) * 1.1;
        const pitch = Math.atan2(
          this.streaming.getStableGroundY(fx, fz) - this.streaming.getStableGroundY(bx, bz),
          2.2,
        );
        this.motorcycle.updateVisual(dt, speedMs, this.playerController.currentSteer, pitch);
      }

      this.sunLight.position.set(p.x - 95, p.y + 130, p.z - 85);
      this.sunLight.target.position.set(p.x, p.y, p.z);
    } else {
      this.world.controller.update(dt);
      const t = this.world.controller.orbit.target;
      focusX = t.x;
      focusZ = t.z;
      this.streaming.update(
        t.x,
        t.z,
        Math.min(4, this.graphics.drawDistanceChunks),
        this.graphics.showLandmarks,
        this.elapsedSec,
      );
      this.vegetation.update(t.x, t.z, Math.min(3, this.graphics.drawDistanceChunks));
      this.populate.update(t.x, t.z, Math.min(3, this.graphics.drawDistanceChunks));
    }

    // Animate sky dome clouds & Pagbilao Bay water shader ripples
    this.sky.update(this.elapsedSec, this.world.camera.position);
    this.world.water.update(this.elapsedSec);

    if (this.showChunkBounds) {
      const ck = this.streaming.getChunkCoords(focusX, focusZ).key;
      if (ck !== this.lastDebugCenterKey) {
        this.lastDebugCenterKey = ck;
        this.rebuildChunkBoundaries(focusX, focusZ);
      }
    }
    if (this.showCollisionDebug && this.elapsedSec - this.lastCollisionUpdate > 0.35) {
      this.lastCollisionUpdate = this.elapsedSec;
      this.rebuildCollisionDebug(focusX, focusZ);
    }

    this.world.render();
  }

  public getHudSnapshot(): GameHudSnapshot {
    const p = this.playerController.position;
    const wgs = this.world.coords.worldToWgs(p.x, p.z);
    const utm = this.world.coords.worldToUtm(p.x, p.z);
    const brgy = this.world.boundaries.findBarangayAt(p.x, p.z);
    const chunk = this.streaming.getChunkCoords(p.x, p.z);
    const speedMs = Math.hypot(this.playerController.velocity.x, this.playerController.velocity.z);

    let nearest: InteractableTarget | null = null;
    let bestDist = Infinity;

    for (const lm of this.phase2.landmarks) {
      const d = Math.hypot(lm.worldXZ[0] - p.x, lm.worldXZ[1] - p.z);
      if (d < 30 && d < bestDist) {
        bestDist = d;
        nearest = {
          kind: 'landmark',
          id: lm.id,
          name: lm.name,
          category: lm.category,
          barangay: lm.barangay,
          distanceM: d,
          worldXZ: lm.worldXZ,
          wgs: lm.wgs,
          description: lm.description,
          accuracyStatus: lm.accuracyStatus,
          confidence: lm.confidence,
          osmSource: lm.osmSource,
          sourceUrls: lm.sourceUrls,
          historicalStatus: lm.historicalStatus,
          enterable: lm.enterable,
        };
      }
    }

    if (!nearest) {
      for (const b of this.phase2.buildings) {
        const d = Math.hypot(b.centerXZ[0] - p.x, b.centerXZ[1] - p.z);
        if (d < 18 && d < bestDist) {
          bestDist = d;
          nearest = {
            kind: 'building',
            id: b.id,
            name: b.name || `${b.category === 'unknown' ? 'Unidentified' : b.category.charAt(0).toUpperCase() + b.category.slice(1)} Building`,
            category: b.category,
            subcategory: b.subcategory,
            barangay: b.barangay,
            distanceM: d,
            worldXZ: b.centerXZ,
            wgs: b.wgs,
            description: `${b.architecturalStyle}. Footprint ${b.areaM2.toFixed(0)} m² · ${b.levels} level${b.levels > 1 ? 's' : ''} · ${b.roofShape} roof.`,
            accuracyStatus: `${b.confidence.toUpperCase()} — ${b.heightSource === 'estimated' ? 'estimated height' : b.heightSource}`,
            confidence: b.confidence,
            osmSource: `OpenStreetMap way/${b.osmId}`,
            sourceUrls: b.sourceUrls,
            heightInfo: `${b.heightM.toFixed(1)} m (${b.heightSource})`,
            historicalStatus: b.historicalStatus,
            footprintXZ: b.footprintXZ,
          };
        }
      }
    }

    const w = this.world.renderer.domElement.clientWidth;
    const h = this.world.renderer.domElement.clientHeight;
    const nearbyLandmarkLabels: GameHudSnapshot['nearbyLandmarkLabels'] = [];

    if (this.graphics.showLandmarks && this.appMode === 'play') {
      for (const lm of this.phase2.landmarks) {
        const d = Math.hypot(lm.worldXZ[0] - p.x, lm.worldXZ[1] - p.z);
        if (d > 380) continue;
        const gy = this.world.terrain.getSurfaceY(lm.worldXZ[0], lm.worldXZ[1]) + 22;
        _proj.set(lm.worldXZ[0], gy, lm.worldXZ[1]).project(this.world.camera);
        if (_proj.z >= -1 && _proj.z <= 1 && Math.abs(_proj.x) <= 0.96 && Math.abs(_proj.y) <= 0.92) {
          nearbyLandmarkLabels.push({
            id: lm.id,
            name: lm.name,
            category: lm.category,
            x: ((_proj.x + 1) / 2) * w,
            y: ((-_proj.y + 1) / 2) * h,
            distM: Math.round(d),
          });
        }
      }
    }

    return {
      playerX: p.x,
      playerY: p.y,
      playerZ: p.z,
      playerLat: wgs.lat,
      playerLon: wgs.lon,
      playerUtmE: utm.easting,
      playerUtmN: utm.northing,
      playerHeadingDeg:
        this.appMode === 'play'
          ? this.playerController.getHeadingDeg()
          : this.world.controller.getHeadingDeg(),
      playerSpeedMs: speedMs,
      playerState: this.playerController.animState,
      grounded: this.playerController.grounded,
      collidingBuilding: this.playerController.collidingBuilding,
      currentBarangay: brgy ? brgy.name : 'Outside Pagbilao boundary',
      currentChunkKey: chunk.key,
      loadedChunkCount: this.streaming.loadedChunkCount,
      loadedBuildingCount: this.streaming.loadedBuildingCount + this.populate.totalInfillBuildings,
      loadedLandmarkCount: this.streaming.loadedLandmarkCount,
      loadedTreeCount: this.vegetation.totalTreesRendered,
      loadedParkCount: this.phase2.parks?.length ?? 0,
      ridingMotorcycle: this.playerController.ridingMotorcycle,
      fps: this.currentFps,
      nearbyInteractable: nearest,
      nearbyLandmarkLabels,
    };
  }

  public dispose(): void {
    this.highlightFootprint(undefined);
    this.clearDisposableGroup(this.chunkBoundsGroup);
    this.clearDisposableGroup(this.collisionDebugGroup);
    this.playerController.dispose();
    this.motorcycle.dispose();
    this.player.dispose();
    this.populate.dispose();
    this.daungan?.dispose();
    this.vegetation.dispose();
    this.parks.dispose();
    this.streaming.dispose();
    this.bridgesAndRail.dispose();
    this.sky.dispose();
    this.world.dispose();
  }
}
