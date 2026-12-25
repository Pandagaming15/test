import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Anchor,
  Bike,
  Bug,
  Compass,
  Crosshair,
  FileCheck2,
  Map as MapIcon,
  Pause,
  RotateCcw,
  X,
} from 'lucide-react';
import { GameEngine } from './game/GameEngine';
import { loadPagbilaoDataset } from './lib/dataLoader';
import { loadPhase2Dataset } from './lib/gameDataLoader';
import { formatDMS } from './lib/geoCoords';
import { Minimap, type MinimapHandle } from './ui/Minimap';
import { MapInterface } from './ui/MapInterface';
import { PauseMenu } from './ui/PauseMenu';
import { InspectionPanel } from './ui/InspectionPanel';
import { QualityReportModal } from './ui/QualityReportModal';
import type { CameraMode, LayerVisibility, MapMode, PagbilaoDataset } from './types/geo';
import type {
  GameHudSnapshot,
  GraphicsSettings,
  InteractableTarget,
  Phase2Dataset,
  QcLayerFlags,
} from './types/game';

const DEFAULT_LAYERS: LayerVisibility = {
  municipalBoundary: false,
  barangayBoundaries: false,
  neighborBoundaries: false,
  waterways: false,
  waterPolygons: false,
  coastline: false,
  roadOverlay: false,
  labels: false,
  utmGrid: false,
  seaSurface: true,
};

const DEFAULT_GRAPHICS: GraphicsSettings = {
  shadows: true,
  drawDistanceChunks: 3,
  fogDensity: 0.00045,
  showLandmarks: true,
  showBarangayLinesOnMinimap: true,
  minimapRotateWithPlayer: true,
};

const MAP_MODES: Array<{ id: MapMode; label: string }> = [
  { id: 'terrain', label: 'Terrain' },
  { id: 'combined', label: 'Combined' },
  { id: 'satellite', label: 'Satellite' },
  { id: 'elevation', label: 'Elevation' },
  { id: 'barangay', label: 'Barangays' },
  { id: 'water', label: 'Water' },
];

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<GameEngine | null>(null);
  const minimapRef = useRef<MinimapHandle | null>(null);
  const compassRef = useRef<SVGSVGElement | null>(null);
  const appModeRef = useRef<'play' | 'explore'>('play');

  const [geo, setGeo] = useState<PagbilaoDataset | null>(null);
  const [phase2, setPhase2] = useState<Phase2Dataset | null>(null);
  const [loadProgress, setLoadProgress] = useState({ label: 'Initializing Pagbilao world…', fraction: 0.05 });
  const [loadError, setLoadError] = useState<string | null>(null);

  const [appMode, setAppMode] = useState<'play' | 'explore'>('play');
  const [exploreCamMode, setExploreCamMode] = useState<CameraMode>('orbit');
  const [mapMode, setMapMode] = useState<MapMode>('terrain');
  const [layers, setLayers] = useState<LayerVisibility>(DEFAULT_LAYERS);
  const [graphics, setGraphics] = useState<GraphicsSettings>(DEFAULT_GRAPHICS);

  const [paused, setPaused] = useState(false);
  const [mapOpen, setMapOpen] = useState(false);
  const [validationOpen, setValidationOpen] = useState(false);
  const [debugOpen, setDebugOpen] = useState(false);
  const [inspectOpen, setInspectOpen] = useState(false);
  const [pickMode, setPickMode] = useState(false);
  const [qcFlags, setQcFlags] = useState<QcLayerFlags>({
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
    showBarangays: false,
    showMissingDataHighlight: false,
    showCollisionDebug: false,
    showChunkBoundaries: false,
  });
  const [inspectedTarget, setInspectedTarget] = useState<InteractableTarget | null>(null);

  const [hud, setHud] = useState<GameHudSnapshot>({
    playerX: 0,
    playerY: 0,
    playerZ: 0,
    playerLat: 13.97,
    playerLon: 121.69,
    playerUtmE: 358000,
    playerUtmN: 1544900,
    playerHeadingDeg: 0,
    playerSpeedMs: 0,
    playerState: 'idle',
    grounded: true,
    collidingBuilding: false,
    currentBarangay: 'Barangay 5 Santa Catalina (Pob.)',
    currentChunkKey: '-9_-1',
    loadedChunkCount: 0,
    loadedBuildingCount: 0,
    loadedLandmarkCount: 0,
    loadedTreeCount: 0,
    loadedParkCount: 0,
    fps: 60,
    nearbyInteractable: null,
    nearbyLandmarkLabels: [],
  });

  const hudRef = useRef(hud);
  hudRef.current = hud;

  // Load both Phase 001 real geographic datasets & Phase 002 real OSM buildings/landmarks/roads
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const g = await loadPagbilaoDataset((label, fraction) => {
          if (active) setLoadProgress({ label, fraction });
        });
        const p2 = await loadPhase2Dataset((label, fraction) => {
          if (active) setLoadProgress({ label, fraction });
        });
        if (!active) return;
        setGeo(g);
        setPhase2(p2);
      } catch (err) {
        if (active) {
          setLoadError(err instanceof Error ? err.message : 'Unable to load world data.');
        }
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  // Mount GameEngine once datasets are loaded
  useEffect(() => {
    if (!geo || !phase2 || !mountRef.current) return;
    const container = mountRef.current;

    const engine = new GameEngine(
      container,
      geo,
      phase2,
      DEFAULT_GRAPHICS,
      'terrain',
      DEFAULT_LAYERS,
    );
    engineRef.current = engine;

    const onResize = () => {
      engine.world.resize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);
    };
    window.addEventListener('resize', onResize);

    let frameId = 0;
    let lastTime = performance.now();
    let lastHudSync = 0;
    let disposed = false;

    const afterDraw = (cb: () => void) => {
      const gl = engine.world.renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const st = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (st === gl.UNSIGNALED) frameId = window.setTimeout(poll, 5);
        else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    };

    const tick = () => {
      if (disposed) return;
      const now = performance.now();
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      engine.step(dt);

      // Update radar minimap & compass needle synchronously every frame (zero lag)
      const isPlay = appModeRef.current === 'play';
      const liveHeading = isPlay
        ? engine.playerController.getHeadingDeg()
        : engine.world.controller.getHeadingDeg();
      if (isPlay && minimapRef.current) {
        const p = engine.playerController.position;
        minimapRef.current.renderPose(p.x, p.z, liveHeading);
      }
      if (compassRef.current) {
        compassRef.current.style.transform = `rotate(${-liveHeading}deg)`;
      }

      if (now - lastHudSync > 85) {
        lastHudSync = now;
        setHud(engine.getHudSnapshot());
      }

      if (engine.world.isSoftwareGl) afterDraw(tick);
      else frameId = requestAnimationFrame(tick);
    };

    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      window.removeEventListener('resize', onResize);
      engine.dispose();
      engineRef.current = null;
    };
  }, [geo, phase2]);

  // Global gameplay shortcuts: Esc (Pause), E (Interact), M (Map), F3 (Debug)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;

      if (e.code === 'Escape') {
        if (inspectedTarget) {
          setInspectedTarget(null);
        } else if (mapOpen) {
          setMapOpen(false);
        } else if (validationOpen) {
          setValidationOpen(false);
        } else {
          setPaused((prev) => !prev);
        }
      } else if (e.code === 'KeyE' && appMode === 'play' && !paused && !mapOpen) {
        const near = hudRef.current.nearbyInteractable;
        if (near) setInspectedTarget(near);
      } else if (e.code === 'KeyF' && appMode === 'play' && !paused && !mapOpen) {
        engineRef.current?.toggleMotorcycle();
      } else if (e.code === 'KeyM') {
        setMapOpen((prev) => !prev);
      } else if (e.code === 'KeyI') {
        setInspectOpen((prev) => !prev);
      } else if (e.code === 'F3') {
        e.preventDefault();
        setDebugOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [appMode, paused, mapOpen, validationOpen, inspectedTarget]);

  // Sync mode, pause, graphics & map layer state to engine
  useEffect(() => {
    engineRef.current?.setPaused(paused || mapOpen || validationOpen);
  }, [paused, mapOpen, validationOpen]);

  useEffect(() => {
    appModeRef.current = appMode;
    engineRef.current?.setAppMode(appMode);
  }, [appMode]);

  useEffect(() => {
    engineRef.current?.setExploreCameraMode(exploreCamMode);
  }, [exploreCamMode]);

  useEffect(() => {
    engineRef.current?.world.setMapMode(mapMode, layers.waterPolygons);
  }, [mapMode, layers.waterPolygons]);

  useEffect(() => {
    engineRef.current?.world.applyLayers(layers);
  }, [layers]);

  useEffect(() => {
    engineRef.current?.setGraphics(graphics);
  }, [graphics]);

  useEffect(() => {
    engineRef.current?.setQcFlags(qcFlags);
    engineRef.current?.world.applyLayers({ ...layers, barangayBoundaries: qcFlags.showBarangays });
  }, [qcFlags, layers]);

  useEffect(() => {
    engineRef.current?.highlightFootprint(inspectedTarget?.footprintXZ);
  }, [inspectedTarget]);

  const handleCanvasClick = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (!engineRef.current) return;
      if (pickMode) {
        const picked = engineRef.current.pickAtClientPos(e.clientX, e.clientY);
        if (picked) {
          setInspectedTarget(picked);
        }
        return;
      }
      if (appMode === 'play' && !paused && !mapOpen && !validationOpen && !inspectedTarget) {
        engineRef.current.playerController.requestPointerLock();
      }
    },
    [pickMode, appMode, paused, mapOpen, validationOpen, inspectedTarget],
  );

  const handleTeleport = useCallback((wx: number, wz: number) => {
    engineRef.current?.teleportPlayerTo(wx, wz);
    setAppMode('play');
    setPaused(false);
    setInspectedTarget(null);
  }, []);

  const handleRespawn = useCallback(() => {
    if (!phase2) return;
    const [sx, sz] = phase2.manifest.spawn.worldXZ;
    handleTeleport(sx, sz);
  }, [phase2, handleTeleport]);

  if (loadError) {
    return (
      <div className="w-full h-full flex items-center justify-center bg-[#0e1720] text-slate-100 p-6">
        <div className="max-w-md w-full border border-white/15 bg-[#141f2a] p-6">
          <h1 className="text-base font-semibold mb-2">World Failed to Load</h1>
          <p className="text-xs text-slate-300 mb-4">{loadError}</p>
          <button
            onClick={() => window.location.reload()}
            className="px-4 py-2 text-xs font-medium bg-[#d99b43] text-[#0e151d] cursor-pointer"
          >
            Reload
          </button>
        </div>
      </div>
    );
  }

  if (!geo || !phase2) {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center bg-[#09111a] text-slate-100 p-6 relative overflow-hidden">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_42%,rgba(229,168,73,0.12),transparent_58%)]" />
        <div className="relative w-full max-w-sm rounded-2xl bg-[#0e1925]/80 backdrop-blur-md border border-white/10 p-6 shadow-[0_24px_60px_rgba(0,0,0,0.5)]">
          <div className="flex items-center gap-2 mb-2">
            <span className="inline-block w-2 h-2 rounded-full bg-[#e5a849]" />
            <span className="text-[10.5px] font-mono uppercase tracking-[0.16em] text-[#e5a849]/90">
              Quezon · 1:1 Scale
            </span>
          </div>
          <h1 className="text-[20px] font-semibold tracking-tight text-slate-50 mb-1">
            Pagbilao Open World
          </h1>
          <p className="text-[12px] text-slate-400 mb-5">
            Real-scale 3D municipality · UTM Zone 51N
          </p>
          <div className="h-[4px] w-full rounded-full bg-white/10 overflow-hidden mb-2.5">
            <div
              className="h-full rounded-full bg-gradient-to-r from-[#d99b43] to-[#f4ca76] transition-all duration-300"
              style={{ width: `${Math.round(loadProgress.fraction * 100)}%` }}
            />
          </div>
          <div className="flex items-center justify-between text-[10.5px] font-mono text-slate-400 tabular-nums">
            <span className="truncate pr-3">{loadProgress.label}</span>
            <span className="text-slate-200">{Math.round(loadProgress.fraction * 100)}%</span>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="relative w-full h-full overflow-hidden bg-[#0e1720] text-slate-100 select-none">
      {/* Full-viewport 3D WebGL canvas */}
      <div
        ref={mountRef}
        onClick={handleCanvasClick}
        className={`absolute inset-0 w-full h-full ${pickMode ? 'cursor-crosshair' : ''}`}
      />

      {/* Subtle nearby 3D landmark floating labels (Play mode) */}
      {appMode === 'play' && graphics.showLandmarks && (
        <div className="pointer-events-none absolute inset-0 overflow-hidden z-[5]">
          {hud.nearbyLandmarkLabels.map((lbl) => (
            <div
              key={lbl.id}
              style={{
                transform: `translate3d(${Math.round(lbl.x)}px, ${Math.round(lbl.y)}px, 0) translate(-50%, -100%)`,
              }}
              className="absolute top-0 left-0 whitespace-nowrap"
            >
              <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#0a131d]/76 backdrop-blur-md border border-white/12 text-[10.5px] font-medium text-[#ffe6aa] shadow-lg">
                <span className="w-1.5 h-1.5 rounded-full bg-[#e5a849]" />
                <span>{lbl.name}</span>
                <span className="font-mono text-[9.5px] text-slate-300/80 tabular-nums">{lbl.distM} m</span>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Top-Left Minimal Location & Coordinates Header */}
      <header className="fixed top-4 left-4 z-20 flex flex-wrap items-center gap-2 max-w-[calc(100vw-220px)]">
        <div className="px-3.5 py-2 rounded-xl bg-[#0a131d]/76 backdrop-blur-md border border-white/12 shadow-[0_10px_28px_rgba(0,0,0,0.4)]">
          <div className="flex items-center gap-2">
            <span className="w-1.5 h-1.5 rounded-full bg-[#e5a849] shrink-0" />
            <div className="text-[12.5px] font-semibold tracking-tight text-slate-50 whitespace-nowrap leading-tight">
              {hud.currentBarangay}
            </div>
          </div>
          <div className="text-[9.5px] font-mono text-slate-300/75 tabular-nums whitespace-nowrap mt-0.5 pl-3.5">
            {formatDMS(hud.playerLat, true)}, {formatDMS(hud.playerLon, false)} · {hud.playerY.toFixed(1)} m
          </div>
        </div>

        <nav className="flex items-center gap-0.5 p-1 rounded-xl bg-[#0a131d]/72 backdrop-blur-md border border-white/12 shadow-[0_10px_28px_rgba(0,0,0,0.38)]">
          <button
            onClick={() => setMapOpen(true)}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11.5px] font-medium text-slate-100 hover:bg-white/10 transition-colors cursor-pointer"
          >
            <MapIcon className="w-3.5 h-3.5 text-slate-300" />
            <span className="hidden sm:inline">Map</span>
          </button>

          <button
            onClick={() => setInspectOpen((o) => !o)}
            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11.5px] font-medium transition-colors cursor-pointer ${
              inspectOpen
                ? 'bg-[#e5a849] text-[#09111a] shadow-sm'
                : 'text-slate-100 hover:bg-white/10'
            }`}
          >
            <Crosshair className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Inspect</span>
          </button>

          <div className="h-4 w-px bg-white/10 mx-0.5" />

          <button
            onClick={() => setAppMode((m) => (m === 'play' ? 'explore' : 'play'))}
            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11.5px] font-medium transition-colors cursor-pointer ${
              appMode === 'explore'
                ? 'bg-[#e5a849] text-[#09111a] shadow-sm'
                : 'text-slate-100 hover:bg-white/10'
            }`}
          >
            <span>{appMode === 'play' ? 'Explorer' : 'Play'}</span>
          </button>

          {appMode === 'play' && (
            <button
              onClick={() => engineRef.current?.toggleMotorcycle()}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11.5px] font-medium transition-colors cursor-pointer ${
                hud.ridingMotorcycle
                  ? 'bg-[#e5a849] text-[#09111a] shadow-sm'
                  : 'text-slate-100 hover:bg-white/10'
              }`}
            >
              <Bike className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">
                {hud.ridingMotorcycle ? 'Dismount' : 'Moto'}
              </span>
              <span
                className={`text-[9px] font-mono px-1 py-px rounded ${
                  hud.ridingMotorcycle
                    ? 'bg-[#09111a]/20 text-[#09111a]'
                    : 'bg-white/10 text-slate-300'
                }`}
              >
                F
              </span>
            </button>
          )}

          {phase2.daunganEnv && (
            <button
              onClick={() => handleTeleport(phase2.daunganEnv!.centerXZ[0], phase2.daunganEnv!.centerXZ[1])}
              className="hidden md:flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11.5px] font-medium text-[#ffe3a3] hover:bg-white/10 transition-colors cursor-pointer"
            >
              <Anchor className="w-3.5 h-3.5" />
              <span>Daungan</span>
            </button>
          )}
        </nav>
      </header>

      {/* Top-Right Compact Controls & Live Compass */}
      <div className="fixed top-4 right-4 z-20 flex items-center gap-2">
        <div className="flex items-center gap-0.5 p-1 rounded-xl bg-[#0a131d]/72 backdrop-blur-md border border-white/12 shadow-[0_10px_28px_rgba(0,0,0,0.38)]">
          <button
            onClick={() => setDebugOpen((d) => !d)}
            title="Toggle debug info (F3)"
            aria-label="Toggle debug info"
            className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
              debugOpen
                ? 'bg-[#e5a849] text-[#09111a]'
                : 'text-slate-200 hover:bg-white/10'
            }`}
          >
            <Bug className="w-4 h-4" />
          </button>
          <button
            onClick={handleRespawn}
            title="Return to Pagbilao Municipal Hall"
            aria-label="Return to Pagbilao Municipal Hall"
            className="p-1.5 rounded-lg text-slate-200 hover:bg-white/10 transition-colors cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
          </button>
          <button
            onClick={() => setValidationOpen(true)}
            title="Data sources and validation report"
            aria-label="Data sources and validation report"
            className="p-1.5 rounded-lg text-slate-200 hover:bg-white/10 transition-colors cursor-pointer"
          >
            <FileCheck2 className="w-4 h-4" />
          </button>
          <button
            onClick={() => setPaused(true)}
            title="Pause (Esc)"
            aria-label="Pause"
            className="p-1.5 rounded-lg text-slate-200 hover:bg-white/10 transition-colors cursor-pointer"
          >
            <Pause className="w-4 h-4" />
          </button>
        </div>

        <div className="relative w-10 h-10 rounded-full flex items-center justify-center bg-[#0a131d]/76 backdrop-blur-md border border-white/14 shadow-[0_10px_28px_rgba(0,0,0,0.4)]">
          <span className="absolute -top-px w-1 h-1.5 rounded-b bg-[#e5a849]" />
          <Compass
            ref={compassRef}
            className="w-4 h-4 text-[#e5a849] will-change-transform"
          />
          <span className="sr-only">North indicator</span>
        </div>
      </div>

      {/* Live Developer Debug Overlay (F3) */}
      {debugOpen && (
        <div className="fixed top-[68px] right-4 z-20 w-[256px] rounded-xl px-3.5 py-3 bg-[#0a131d]/84 backdrop-blur-md border border-white/12 shadow-2xl text-[10.5px] font-mono text-slate-200 tabular-nums space-y-1.5">
          <div className="flex items-center justify-between pb-1.5 border-b border-white/10">
            <span className="text-[#ffe3a3] font-semibold">Telemetry</span>
            <span className="text-[9.5px] text-slate-400">F3</span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-400">FPS</span>
            <span className="text-emerald-300">{hud.fps}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-400">World X/Z</span>
            <span>
              {hud.playerX.toFixed(1)}, {hud.playerZ.toFixed(1)} m
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-400">Elevation</span>
            <span>{hud.playerY.toFixed(2)} m ASL</span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-400">UTM 51N</span>
            <span>
              {Math.round(hud.playerUtmE)} E, {Math.round(hud.playerUtmN)} N
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-400">Chunk</span>
            <span>
              {hud.currentChunkKey} ({hud.loadedChunkCount})
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-400">Buildings</span>
            <span>
              {hud.loadedBuildingCount} / {phase2.manifest.counts.buildings}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-400">Landmarks</span>
            <span>
              {hud.loadedLandmarkCount} / {phase2.manifest.counts.landmarks}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-400">Trees / Parks</span>
            <span>
              {hud.loadedTreeCount.toLocaleString()} / {hud.loadedParkCount}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-400">State</span>
            <span>
              {hud.playerState} · {hud.playerSpeedMs.toFixed(1)} m/s
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-400">Collision</span>
            <span>
              {hud.grounded ? 'Ground' : 'Air'} · {hud.collidingBuilding ? 'Wall hit' : 'Clear'}
            </span>
          </div>
        </div>
      )}

      {/* Zero-Lag Circular Rotating Radar Minimap (Play mode) */}
      {appMode === 'play' && (
        <Minimap
          ref={minimapRef}
          geo={geo}
          phase2={phase2}
          showBarangayLines={graphics.showBarangayLinesOnMinimap}
          rotateWithPlayer={graphics.minimapRotateWithPlayer}
          onToggleRotate={() =>
            setGraphics((g) => ({ ...g, minimapRotateWithPlayer: !g.minimapRotateWithPlayer }))
          }
          onOpenMap={() => setMapOpen(true)}
        />
      )}

      {/* Sleek Speedometer & Keycap Hints (Play mode, bottom-right) */}
      {appMode === 'play' && (
        <div className="fixed bottom-4 right-4 z-20 flex flex-col items-end gap-2 pointer-events-none">
          <div className="flex items-baseline gap-3 px-3.5 py-2 rounded-xl bg-[#0a131d]/76 backdrop-blur-md border border-white/12 shadow-[0_10px_28px_rgba(0,0,0,0.42)]">
            <div className="flex items-center gap-1.5 self-center pr-2.5 border-r border-white/10">
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  hud.ridingMotorcycle ? 'bg-[#e5a849]' : 'bg-emerald-400/80'
                }`}
              />
              <span className="text-[10.5px] font-medium uppercase tracking-[0.1em] text-slate-300">
                {hud.ridingMotorcycle ? 'Moto' : hud.playerState}
              </span>
            </div>
            <div className="flex items-baseline gap-1 font-mono tabular-nums">
              <span className="text-[22px] font-semibold leading-none tracking-tight text-slate-50">
                {hud.ridingMotorcycle
                  ? Math.round(hud.playerSpeedMs * 3.6)
                  : hud.playerSpeedMs.toFixed(1)}
              </span>
              <span className="text-[10px] text-[#e5a849]/90 uppercase">
                {hud.ridingMotorcycle ? 'km/h' : 'm/s'}
              </span>
            </div>
          </div>

          <div className="hidden sm:flex items-center gap-2 text-[9.5px] text-slate-200/85 [text-shadow:0_1px_3px_rgba(0,0,0,0.9)]">
            <span className="flex items-center gap-1">
              <kbd className="px-1.5 py-0.5 rounded bg-[#0a131d]/72 border border-white/15 font-mono text-[9px] text-slate-100">WASD</kbd>
              Move
            </span>
            <span className="flex items-center gap-1">
              <kbd className="px-1.5 py-0.5 rounded bg-[#0a131d]/72 border border-white/15 font-mono text-[9px] text-slate-100">Shift</kbd>
              {hud.ridingMotorcycle ? 'Boost' : 'Sprint'}
            </span>
            <span className="flex items-center gap-1">
              <kbd className="px-1.5 py-0.5 rounded bg-[#0a131d]/72 border border-white/15 font-mono text-[9px] text-slate-100">F</kbd>
              Moto
            </span>
            <span className="flex items-center gap-1">
              <kbd className="px-1.5 py-0.5 rounded bg-[#0a131d]/72 border border-white/15 font-mono text-[9px] text-slate-100">Space</kbd>
              Jump
            </span>
            <span className="flex items-center gap-1">
              <kbd className="px-1.5 py-0.5 rounded bg-[#0a131d]/72 border border-white/15 font-mono text-[9px] text-slate-100">E</kbd>
              Inspect
            </span>
          </div>
        </div>
      )}

      {/* Map Explorer Floating Dock (only shown when switched to Map Explorer mode) */}
      {appMode === 'explore' && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-20 flex flex-wrap items-center gap-2 px-2.5 py-2 rounded-2xl bg-[#0a131d]/82 backdrop-blur-md border border-white/12 shadow-[0_14px_40px_rgba(0,0,0,0.5)]">
          <div className="flex items-center gap-0.5 bg-white/[0.04] p-0.5 rounded-xl border border-white/8">
            {MAP_MODES.map((m) => (
              <button
                key={m.id}
                onClick={() => setMapMode(m.id)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors cursor-pointer ${
                  mapMode === m.id ? 'bg-[#e5a849] text-[#09111a]' : 'text-slate-300 hover:text-white hover:bg-white/5'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
          <div className="h-5 w-px bg-white/12" />
          <div className="flex items-center gap-0.5 bg-white/[0.04] p-0.5 rounded-xl border border-white/8">
            {(['orbit', 'freefly', 'firstperson'] as CameraMode[]).map((c) => (
              <button
                key={c}
                onClick={() => setExploreCamMode(c)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors cursor-pointer capitalize ${
                  exploreCamMode === c ? 'bg-slate-100 text-[#09111a]' : 'text-slate-300 hover:text-white hover:bg-white/5'
                }`}
              >
                {c === 'firstperson' ? 'First-Person' : c === 'freefly' ? 'Free-Fly' : 'Orbit'}
              </button>
            ))}
          </div>
          <label className="flex items-center gap-1.5 text-[11px] text-slate-300 cursor-pointer pl-1 pr-1.5">
            <input
              type="checkbox"
              checked={qcFlags.showBarangays}
              onChange={() => {
                const next = !qcFlags.showBarangays;
                setQcFlags((q) => ({ ...q, showBarangays: next }));
                setLayers((l) => ({
                  ...l,
                  barangayBoundaries: next,
                  municipalBoundary: next,
                  neighborBoundaries: next,
                }));
              }}
              className="accent-[#e5a849]"
            />
            <span>Barangays</span>
          </label>
        </div>
      )}

      {/* Nearby Interaction Prompt ([E]) */}
      {appMode === 'play' && hud.nearbyInteractable && !inspectedTarget && !paused && !mapOpen && (
        <div className="fixed bottom-[90px] left-1/2 -translate-x-1/2 z-20 pointer-events-auto">
          <button
            onClick={() => setInspectedTarget(hud.nearbyInteractable)}
            className="flex items-center gap-2.5 px-3.5 py-2 rounded-xl bg-[#0a131d]/82 backdrop-blur-md border border-[#e5a849]/55 text-slate-100 shadow-[0_12px_32px_rgba(0,0,0,0.48)] hover:bg-[#122030]/90 hover:border-[#e5a849]/85 transition-colors cursor-pointer"
          >
            <span className="px-1.5 py-0.5 rounded-md bg-[#e5a849] text-[#09111a] font-mono font-bold text-[11px] leading-none">
              E
            </span>
            <div className="text-left">
              <div className="text-[12px] font-medium leading-tight text-slate-50">
                {hud.nearbyInteractable.name}
              </div>
              <div className="text-[9.5px] font-mono text-slate-400 capitalize mt-0.5 tabular-nums">
                {hud.nearbyInteractable.category} · {Math.round(hud.nearbyInteractable.distanceM)} m
              </div>
            </div>
          </button>
        </div>
      )}

      {/* Inspected Building / Landmark / Bridge / Road Card */}
      {inspectedTarget && (
        <div className="fixed bottom-20 left-1/2 -translate-x-1/2 z-30 w-[378px] max-w-[92vw] rounded-2xl bg-[#0a131d]/88 backdrop-blur-md border border-white/14 p-4 shadow-[0_20px_50px_rgba(0,0,0,0.58)]">
          <div className="flex items-start justify-between gap-2 mb-2.5">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-[14.5px] font-semibold tracking-tight text-[#ffe6aa]">
                  {inspectedTarget.name}
                </h3>
                {inspectedTarget.confidence && (
                  <span
                    className={`px-1.5 py-0.5 rounded-md text-[9px] font-mono uppercase tracking-wider border ${
                      inspectedTarget.confidence === 'verified'
                        ? 'text-emerald-300 border-emerald-400/35 bg-emerald-950/45'
                        : inspectedTarget.confidence === 'supported'
                        ? 'text-sky-300 border-sky-400/35 bg-sky-950/45'
                        : inspectedTarget.confidence === 'estimated'
                        ? 'text-amber-300 border-amber-400/35 bg-amber-950/45'
                        : 'text-slate-300 border-slate-500/35 bg-slate-900/45'
                    }`}
                  >
                    {inspectedTarget.confidence}
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-400 capitalize mt-0.5">
                {inspectedTarget.kind} · {inspectedTarget.category}
                {inspectedTarget.subcategory ? ` (${inspectedTarget.subcategory})` : ''} · {inspectedTarget.barangay}
              </p>
            </div>
            <button
              onClick={() => setInspectedTarget(null)}
              aria-label="Close info card"
              className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <p className="text-[12px] text-slate-200 leading-relaxed mb-3">
            {inspectedTarget.description}
          </p>
          <div className="text-[10.5px] font-mono text-slate-400 space-y-1 pt-2.5 border-t border-white/10 tabular-nums">
            {inspectedTarget.wgs && (
              <div>Coords: {inspectedTarget.wgs[0].toFixed(5)}°N, {inspectedTarget.wgs[1].toFixed(5)}°E</div>
            )}
            <div>Source: {inspectedTarget.osmSource}</div>
            <div>Accuracy: {inspectedTarget.accuracyStatus}</div>
            {inspectedTarget.heightInfo && <div>Height: {inspectedTarget.heightInfo}</div>}
            {inspectedTarget.historicalStatus && inspectedTarget.historicalStatus !== 'unknown' && (
              <div>Status: {inspectedTarget.historicalStatus.replace(/_/g, ' ')}</div>
            )}
            {inspectedTarget.sourceUrls && inspectedTarget.sourceUrls.length > 0 && (
              <div className="pt-1 flex flex-wrap gap-2">
                {inspectedTarget.sourceUrls.slice(0, 2).map((url) => (
                  <a
                    key={url}
                    href={url}
                    target="_blank"
                    rel="noreferrer"
                    className="text-sky-300 underline underline-offset-2 hover:text-sky-200"
                  >
                    {url.includes('openstreetmap') ? 'OSM Record' : 'Official Source'}
                  </a>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Phase 003 Inspection & QC Layer Panel (I) */}
      <InspectionPanel
        open={inspectOpen}
        onClose={() => { setInspectOpen(false); setPickMode(false); }}
        phase2={phase2}
        qcFlags={qcFlags}
        onChangeQc={setQcFlags}
        pickMode={pickMode}
        onTogglePickMode={() => setPickMode((p) => !p)}
        onOpenReport={() => setValidationOpen(true)}
      />

      {/* Landmarks & Barangays Directory Modal */}
      <MapInterface
        open={mapOpen}
        onClose={() => setMapOpen(false)}
        geo={geo}
        phase2={phase2}
        onTeleportXZ={handleTeleport}
      />

      {/* Pause Menu */}
      <PauseMenu
        open={paused}
        onResume={() => setPaused(false)}
        onOpenMap={() => setMapOpen(true)}
        onOpenValidation={() => setValidationOpen(true)}
        onSwitchToExplore={() => setAppMode('explore')}
        graphics={graphics}
        onChangeGraphics={setGraphics}
      />

      {/* Phase 003 Data Quality & Completion Report */}
      <QualityReportModal
        open={validationOpen}
        onClose={() => setValidationOpen(false)}
        geo={geo}
        phase2={phase2}
        onTeleportXZ={handleTeleport}
      />
    </div>
  );
}
