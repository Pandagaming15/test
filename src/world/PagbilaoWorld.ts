import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { GeoCoordinateSystem } from './GeoCoordinateSystem';
import { TerrainSystem } from './TerrainSystem';
import { WaterSystem } from './WaterSystem';
import { BarangaySystem } from './BarangaySystem';
import { ExplorationController } from './ExplorationController';
import {
  buildBaseMapCanvas,
  buildHighlightOverlayCanvas,
  fetchSatelliteMosaic,
  type TerrainLandCoverInput,
} from './MapVisualization';
import type {
  BarangayFeature,
  CameraMode,
  CursorTelemetry,
  LayerVisibility,
  MapMode,
  PagbilaoDataset,
} from '../types/geo';

const SKY_COLOR = 0xb8cede;

/**
 * Reusable, framework-agnostic Three.js Geographic World for Pagbilao, Quezon.
 *
 * Cleanly separates data, coordinate projection, terrain, water, boundaries,
 * visualization textures, rendering, and camera/exploration controllers so future
 * open-world systems (player physics, placement, roads, NPC nav, vehicles, multiplayer)
 * can attach directly without rewriting the map foundation.
 */
export class PagbilaoWorld {
  public readonly dataset: PagbilaoDataset;
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;
  public readonly renderer: THREE.WebGLRenderer;
  public readonly coords: GeoCoordinateSystem;
  public readonly terrain: TerrainSystem;
  public readonly water: WaterSystem;
  public readonly boundaries: BarangaySystem;
  public readonly controller: ExplorationController;
  public readonly isSoftwareGl: boolean;

  private readonly envTex: THREE.Texture;
  private readonly abortCtrl = new AbortController();
  private satCanvas: HTMLCanvasElement | null = null;
  private satStatus: CursorTelemetry['satelliteStatus'] = 'idle';
  private activeMapMode: MapMode = 'combined';
  private activeWaterPolysOnBase = true;
  private landCover: TerrainLandCoverInput | null = null;
  private selectedBarangayId: string | null = null;
  private hoveredBarangayId: string | null = null;

  constructor(
    container: HTMLElement,
    dataset: PagbilaoDataset,
    initialMapMode: MapMode,
    initialLayers: LayerVisibility,
    onSatelliteStatus?: (status: CursorTelemetry['satelliteStatus']) => void,
    onPointerLockChange?: (locked: boolean) => void,
    initialLandCover?: TerrainLandCoverInput | null,
  ) {
    this.dataset = dataset;
    this.activeMapMode = initialMapMode;
    this.activeWaterPolysOnBase = initialLayers.waterPolygons;
    this.landCover = initialLandCover ?? null;

    // Detect software WebGL strictly for rendering cost pacing
    this.isSoftwareGl = (() => {
      try {
        const probe = document.createElement('canvas').getContext('webgl2');
        if (!probe) return true;
        const ext = probe.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : probe.RENDERER;
        const gpu = String(probe.getParameter(param));
        probe.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return false;
      }
    })();

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;

    // Scene, Atmosphere & Camera
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(SKY_COLOR);
    this.scene.fog = new THREE.FogExp2(SKY_COLOR, 0.0000145);

    this.camera = new THREE.PerspectiveCamera(48, width / height, 2, 160000);

    // WebGLRenderer
    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.setSize(width, height);
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    container.appendChild(this.renderer.domElement);

    // Environment reflection for water surface
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environment = this.envTex;
    pmrem.dispose();

    // Balanced daylight lighting rig (NW key matches DEM hillshade)
    this.scene.add(new THREE.HemisphereLight(0xdcebf7, 0x6b705e, 1.05));
    const sun = new THREE.DirectionalLight(0xfff1dc, 1.35);
    sun.position.set(-18000, 22000, -14000);
    this.scene.add(sun);
    const rim = new THREE.DirectionalLight(0xbfd8ee, 0.42);
    rim.position.set(20000, 9000, 16000);
    this.scene.add(rim);

    // Core Geographic Subsystems
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.coords = new GeoCoordinateSystem(dataset);

    const initBaseTex = new THREE.CanvasTexture(
      buildBaseMapCanvas(
        dataset,
        initialMapMode,
        null,
        initialLayers.waterPolygons,
        this.landCover,
      ),
    );
    initBaseTex.colorSpace = THREE.SRGBColorSpace;
    initBaseTex.generateMipmaps = true;
    initBaseTex.minFilter = THREE.LinearMipmapLinearFilter;

    const initHlTex = new THREE.CanvasTexture(buildHighlightOverlayCanvas(dataset, null, null));
    initHlTex.colorSpace = THREE.SRGBColorSpace;

    this.terrain = new TerrainSystem(dataset, initBaseTex, initHlTex, maxAniso);
    this.water = new WaterSystem(dataset, maxAniso);
    this.boundaries = new BarangaySystem(dataset);

    this.scene.add(this.terrain.group);
    this.scene.add(this.water.group);
    this.scene.add(this.boundaries.group);

    this.applyLayers(initialLayers);

    // Camera & Exploration Controller
    this.controller = new ExplorationController(
      this.camera,
      this.renderer.domElement,
      this.coords,
      this.terrain,
      this.isSoftwareGl,
      onPointerLockChange,
    );

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    // Load real Esri World Imagery asynchronously (zoom 12 fast -> zoom 13 sharp upgrade)
    this.satStatus = 'loading';
    onSatelliteStatus?.('loading');
    fetchSatelliteMosaic(dataset, 12, this.abortCtrl.signal)
      .then((c12) => {
        if (this.abortCtrl.signal.aborted) return;
        this.satCanvas = c12;
        this.satStatus = 'loaded';
        onSatelliteStatus?.('loaded');
        if (this.activeMapMode === 'satellite' || this.activeMapMode === 'combined') {
          this.rebuildBaseTexture();
        }
        return fetchSatelliteMosaic(dataset, 13, this.abortCtrl.signal).then((c13) => {
          if (this.abortCtrl.signal.aborted) return;
          this.satCanvas = c13;
          this.satStatus = 'zoom13';
          onSatelliteStatus?.('zoom13');
          if (this.activeMapMode === 'satellite' || this.activeMapMode === 'combined') {
            this.rebuildBaseTexture();
          }
        });
      })
      .catch(() => {
        if (!this.abortCtrl.signal.aborted) {
          this.satStatus = 'error';
          onSatelliteStatus?.('error');
        }
      });
  }

  public getSatelliteStatus(): CursorTelemetry['satelliteStatus'] {
    return this.satStatus;
  }

  public setLandCover(lc: TerrainLandCoverInput): void {
    this.landCover = lc;
    if (this.activeMapMode === 'terrain') {
      this.rebuildBaseTexture();
    }
  }

  public setMapMode(mode: MapMode, showWaterPolysOnBase: boolean): void {
    this.activeMapMode = mode;
    this.activeWaterPolysOnBase = showWaterPolysOnBase;
    this.rebuildBaseTexture();
  }

  public applyLayers(lv: LayerVisibility): void {
    this.boundaries.municipalBoundaryGroup.visible = lv.municipalBoundary;
    this.boundaries.barangayBoundariesGroup.visible = lv.barangayBoundaries;
    this.boundaries.neighborBoundariesGroup.visible = lv.neighborBoundaries;
    this.water.waterwaysGroup.visible = lv.waterways;
    this.water.waterPolygonsGroup.visible = lv.waterPolygons;
    this.water.coastlineGroup.visible = lv.coastline;
    this.water.roadOverlayGroup.visible = lv.roadOverlay;
    this.water.utmGridGroup.visible = lv.utmGrid;
    this.water.seaMesh.visible = lv.seaSurface;
  }

  public setVerticalExaggeration(exag: number): void {
    this.terrain.setVerticalExaggeration(exag);
    this.water.setVerticalExaggeration(exag);
    this.boundaries.setVerticalExaggeration(exag);
  }

  public setSelectedBarangay(id: string | null): void {
    this.selectedBarangayId = id;
    this.boundaries.setSelectedBorder(id, this.terrain.getVerticalExaggeration());
    this.rebuildHighlightTexture();
  }

  public setHoveredBarangay(id: string | null): void {
    if (this.hoveredBarangayId === id) return;
    this.hoveredBarangayId = id;
    this.rebuildHighlightTexture();
  }

  public getSelectedBarangay(): BarangayFeature | null {
    return this.boundaries.getBarangayById(this.selectedBarangayId);
  }

  public setCameraMode(mode: CameraMode): void {
    this.controller.setMode(mode);
  }

  public resize(width: number, height: number): void {
    this.camera.aspect = width / Math.max(1, height);
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
  }

  public render(): void {
    this.renderer.render(this.scene, this.camera);
  }

  private rebuildBaseTexture(): void {
    const c = buildBaseMapCanvas(
      this.dataset,
      this.activeMapMode,
      this.satCanvas,
      this.activeWaterPolysOnBase || this.activeMapMode === 'water',
      this.landCover,
    );
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.generateMipmaps = true;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    this.terrain.setBaseTexture(t);
  }

  private rebuildHighlightTexture(): void {
    const sel = this.boundaries.getBarangayById(this.selectedBarangayId);
    const hov = this.boundaries.getBarangayById(this.hoveredBarangayId);
    const c = buildHighlightOverlayCanvas(this.dataset, sel, hov);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    this.terrain.setHighlightTexture(t);
  }

  public dispose(): void {
    this.abortCtrl.abort();
    this.controller.dispose();
    this.terrain.dispose();
    this.water.dispose();
    this.boundaries.dispose();
    this.envTex.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode) {
      this.renderer.domElement.parentNode.removeChild(this.renderer.domElement);
    }
  }
}
