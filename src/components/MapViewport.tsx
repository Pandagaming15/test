import { useEffect, useImperativeHandle, useRef, useState, forwardRef } from 'react';
import * as THREE from 'three';
import { pickScaleBarLength } from '../lib/geoCoords';
import { PagbilaoWorld } from '../world/PagbilaoWorld';
import type {
  BarangayFeature,
  CameraMode,
  CursorTelemetry,
  LayerVisibility,
  MapMode,
  PagbilaoDataset,
  ScreenLabel,
} from '../types/geo';

export interface MapViewportHandle {
  resetCamera: () => void;
  zoomToBarangay: (barangay: BarangayFeature) => void;
  resetNorth: () => void;
  zoomStep: (factor: number) => void;
  requestPointerLock: () => void;
}

interface MapViewportProps {
  dataset: PagbilaoDataset;
  mapMode: MapMode;
  cameraMode: CameraMode;
  layers: LayerVisibility;
  verticalExaggeration: number;
  selectedBarangayId: string | null;
  onSelectBarangay: (barangay: BarangayFeature | null) => void;
  onTelemetry: (telemetry: CursorTelemetry) => void;
  onSatelliteStatus: (status: CursorTelemetry['satelliteStatus']) => void;
  onPointerLockChange: (locked: boolean) => void;
}

const _ndc = new THREE.Vector2();
const _proj = new THREE.Vector3();
const _origin = new THREE.Vector3(0, 80, 0);

export const MapViewport = forwardRef<MapViewportHandle, MapViewportProps>(function MapViewport(
  {
    dataset,
    mapMode,
    cameraMode,
    layers,
    verticalExaggeration,
    selectedBarangayId,
    onSelectBarangay,
    onTelemetry,
    onSatelliteStatus,
    onPointerLockChange,
  },
  ref,
) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const worldRef = useRef<PagbilaoWorld | null>(null);
  const [contextLost, setContextLost] = useState(false);
  const [labels, setLabels] = useState<ScreenLabel[]>([]);

  const propsRef = useRef({
    mapMode,
    cameraMode,
    layers,
    verticalExaggeration,
    selectedBarangayId,
    onSelectBarangay,
    onTelemetry,
    onSatelliteStatus,
    onPointerLockChange,
  });
  propsRef.current = {
    mapMode,
    cameraMode,
    layers,
    verticalExaggeration,
    selectedBarangayId,
    onSelectBarangay,
    onTelemetry,
    onSatelliteStatus,
    onPointerLockChange,
  };

  useImperativeHandle(ref, () => ({
    resetCamera: () => worldRef.current?.controller.resetCamera(),
    zoomToBarangay: (brgy: BarangayFeature) => worldRef.current?.controller.zoomToBarangay(brgy),
    resetNorth: () => worldRef.current?.controller.resetNorth(),
    zoomStep: (factor: number) => worldRef.current?.controller.zoomStep(factor),
    requestPointerLock: () => worldRef.current?.controller.requestPointerLock(),
  }));

  // Mount reusable PagbilaoWorld once per dataset
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const world = new PagbilaoWorld(
      container,
      dataset,
      propsRef.current.mapMode,
      propsRef.current.layers,
      (status) => propsRef.current.onSatelliteStatus(status),
      (locked) => propsRef.current.onPointerLockChange(locked),
    );
    worldRef.current = world;
    const canvas = world.renderer.domElement;

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setContextLost(true);
    };
    const onContextRestored = () => setContextLost(false);
    canvas.addEventListener('webglcontextlost', onContextLost);
    canvas.addEventListener('webglcontextrestored', onContextRestored);

    // Raycaster for terrain picking & barangay hover/click selection
    const raycaster = new THREE.Raycaster();
    raycaster.layers.set(1);

    let pointerDownPos = { x: 0, y: 0 };
    let lastHoverMs = 0;
    let cursorInfo = {
      hasTarget: false,
      worldX: 0,
      worldZ: 0,
      elev: 0,
      slope: 0,
      barangayName: null as string | null,
    };

    const raycastAt = (clientX: number, clientY: number) => {
      const rect = canvas.getBoundingClientRect();
      _ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      _ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(_ndc, world.camera);
      const hits = raycaster.intersectObjects(world.terrain.group.children, true);
      if (hits.length > 0) {
        const pt = hits[0].point;
        const brgy = world.boundaries.findBarangayAt(pt.x, pt.z);
        cursorInfo = {
          hasTarget: true,
          worldX: pt.x,
          worldZ: pt.z,
          elev: world.terrain.getElevationMeters(pt.x, pt.z),
          slope: world.terrain.getSlopeDeg(pt.x, pt.z),
          barangayName: brgy ? brgy.name : null,
        };
        world.setHoveredBarangay(brgy ? brgy.id : null);
        if (propsRef.current.cameraMode === 'orbit') {
          canvas.style.cursor = brgy ? 'pointer' : 'grab';
        }
      } else {
        cursorInfo.hasTarget = false;
        world.setHoveredBarangay(null);
      }
    };

    const onPointerDown = (e: PointerEvent) => {
      pointerDownPos = { x: e.clientX, y: e.clientY };
    };
    const onPointerMove = (e: PointerEvent) => {
      if (world.controller.isPointerLocked()) return;
      const now = performance.now();
      if (now - lastHoverMs > 60) {
        lastHoverMs = now;
        raycastAt(e.clientX, e.clientY);
      }
    };
    const onPointerUp = (e: PointerEvent) => {
      if (world.controller.isPointerLocked()) return;
      const moved = Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y);
      if (moved < 5 && e.button === 0) {
        raycastAt(e.clientX, e.clientY);
        if (cursorInfo.hasTarget) {
          const brgy = world.boundaries.findBarangayAt(cursorInfo.worldX, cursorInfo.worldZ);
          propsRef.current.onSelectBarangay(brgy);
        }
      }
    };

    const onResize = () => {
      world.resize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);
    };

    canvas.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('resize', onResize);

    // Frame loop with software WebGL pacing & throttled telemetry/label sync
    let frameId = 0;
    let lastTime = performance.now();
    let lastUiSync = 0;
    let disposed = false;

    const afterDraw = (cb: () => void) => {
      const gl = world.renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) frameId = window.setTimeout(poll, 5);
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
      const dt = Math.min(0.1, (now - lastTime) / 1000);
      lastTime = now;

      world.controller.update(dt);
      world.render();

      if (now - lastUiSync > 90) {
        lastUiSync = now;
        const w = canvas.clientWidth;
        const h = canvas.clientHeight;
        const exag = propsRef.current.verticalExaggeration;
        const cMode = world.controller.getMode();

        const camX = world.camera.position.x;
        const camZ = world.camera.position.z;
        const camWgs = world.coords.worldToWgs(camX, camZ);
        const camGround = world.terrain.getSurfaceY(camX, camZ);
        const camAgl = Math.max(0, world.camera.position.y - camGround) / exag;
        const camElev = world.camera.position.y / exag;

        const refDist =
          cMode === 'orbit'
            ? world.camera.position.distanceTo(world.controller.orbit.target)
            : Math.max(50, camAgl * 1.4);
        const visibleHeightM = 2 * refDist * Math.tan(THREE.MathUtils.degToRad(world.camera.fov / 2));
        const sc = pickScaleBarLength(visibleHeightM / Math.max(1, h), 136);

        const probeX = cursorInfo.hasTarget
          ? cursorInfo.worldX
          : cMode === 'orbit'
          ? world.controller.orbit.target.x
          : camX;
        const probeZ = cursorInfo.hasTarget
          ? cursorInfo.worldZ
          : cMode === 'orbit'
          ? world.controller.orbit.target.z
          : camZ;
        const probeWgs = world.coords.worldToWgs(probeX, probeZ);
        const probeUtm = world.coords.worldToUtm(probeX, probeZ);

        propsRef.current.onTelemetry({
          hasTarget: cursorInfo.hasTarget,
          lat: probeWgs.lat,
          lon: probeWgs.lon,
          easting: probeUtm.easting,
          northing: probeUtm.northing,
          worldX: probeX,
          worldZ: probeZ,
          elevation: cursorInfo.hasTarget ? cursorInfo.elev : world.terrain.getElevationMeters(probeX, probeZ),
          slopeDeg: cursorInfo.hasTarget ? cursorInfo.slope : world.terrain.getSlopeDeg(probeX, probeZ),
          barangayName: cursorInfo.barangayName,
          cameraLat: camWgs.lat,
          cameraLon: camWgs.lon,
          cameraElev: camElev,
          cameraAgl: camAgl,
          pointerLocked: world.controller.isPointerLocked(),
          headingDeg: world.controller.getHeadingDeg(),
          scaleMeters: sc.meters,
          scalePx: sc.px,
          satelliteStatus: world.getSatelliteStatus(),
        });

        // Project clean DOM labels when Labels layer is active
        if (propsRef.current.layers.labels) {
          const nextLabels: ScreenLabel[] = [];
          const camDist = world.camera.position.distanceTo(_origin);
          const showPob = camDist < 16500;

          const project = (wx: number, wy: number, wz: number) => {
            _proj.set(wx, wy, wz);
            const dist = world.camera.position.distanceTo(_proj);
            _proj.project(world.camera);
            const ok =
              _proj.z >= -1 &&
              _proj.z <= 1 &&
              _proj.x >= -0.95 &&
              _proj.x <= 0.95 &&
              _proj.y >= -0.92 &&
              _proj.y <= 0.92;
            return { x: ((_proj.x + 1) / 2) * w, y: ((-_proj.y + 1) / 2) * h, ok, dist };
          };

          for (const b of world.boundaries.barangays) {
            const isSel = b.id === propsRef.current.selectedBarangayId;
            const isPob = b.name.includes('(Pob.)');
            if (isPob && !showPob && !isSel) continue;
            const [wx, wz] = b.centroidXZ;
            const p = project(wx, Math.max(2, b.elevation.mean) * exag + 60, wz);
            if (!p.ok || p.dist > 48000) continue;
            const shortName =
              isPob && !isSel
                ? b.name.replace('Barangay ', 'Brgy. ').replace(' (Pob.)', '')
                : b.name.replace(' (Pob.)', '');
            nextLabels.push({
              id: `b-${b.id}`,
              text: shortName,
              kind: 'barangay',
              x: p.x,
              y: p.y,
              visible: true,
              selected: isSel,
              opacity: isSel ? 1 : THREE.MathUtils.clamp(1.25 - p.dist / 48000, 0.45, 0.92),
            });
          }

          for (const gl of dataset.hydrography.geoLabels) {
            if (gl.kind === 'bay' || gl.kind === 'island') {
              const p = project(gl.xz[0], 40, gl.xz[1]);
              if (p.ok) {
                nextLabels.push({
                  id: `geo-${gl.name}`,
                  text: gl.name,
                  kind: 'bay',
                  x: p.x,
                  y: p.y,
                  visible: true,
                  opacity: 0.92,
                });
              }
            }
          }

          if (propsRef.current.layers.waterways && camDist < 24000) {
            for (const rv of world.water.riverLabels) {
              const elev = world.terrain.getSurfaceY(rv.xz[0], rv.xz[1]) + 35;
              const p = project(rv.xz[0], elev, rv.xz[1]);
              if (p.ok && p.dist < 22000) {
                nextLabels.push({
                  id: `rv-${rv.name}`,
                  text: rv.name,
                  kind: 'river',
                  x: p.x,
                  y: p.y,
                  visible: true,
                  opacity: THREE.MathUtils.clamp(1.1 - p.dist / 22000, 0.4, 0.88),
                });
              }
            }
          }

          if (propsRef.current.layers.neighborBoundaries) {
            const { minX, maxX, minZ, maxZ } = world.coords.boundsXZ;
            for (const nb of dataset.boundaries.neighbors) {
              const lx = THREE.MathUtils.clamp(nb.labelXZ[0], minX + 1800, maxX - 1800);
              const lz = THREE.MathUtils.clamp(nb.labelXZ[1], minZ + 1800, maxZ - 1800);
              if (Math.hypot(lx, lz) < 9000) continue;
              const p = project(lx, Math.max(20, world.terrain.getSurfaceY(lx, lz)) + 140, lz);
              if (p.ok && p.dist < 56000) {
                nextLabels.push({
                  id: `nb-${nb.name}`,
                  text: nb.name,
                  kind: 'neighbor',
                  x: p.x,
                  y: p.y,
                  visible: true,
                  opacity: 0.65,
                });
              }
            }
          }

          setLabels(nextLabels);
        } else {
          setLabels((prev) => (prev.length ? [] : prev));
        }
      }

      if (world.isSoftwareGl) afterDraw(tick);
      else frameId = requestAnimationFrame(tick);
    };

    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      canvas.removeEventListener('webglcontextrestored', onContextRestored);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('resize', onResize);
      world.dispose();
      worldRef.current = null;
    };
  }, [dataset]);

  useEffect(() => {
    worldRef.current?.setMapMode(mapMode, layers.waterPolygons);
  }, [mapMode, layers.waterPolygons]);

  useEffect(() => {
    worldRef.current?.applyLayers(layers);
  }, [layers]);

  useEffect(() => {
    worldRef.current?.setVerticalExaggeration(verticalExaggeration);
  }, [verticalExaggeration]);

  useEffect(() => {
    worldRef.current?.setSelectedBarangay(selectedBarangayId);
  }, [selectedBarangayId]);

  useEffect(() => {
    worldRef.current?.setCameraMode(cameraMode);
  }, [cameraMode]);

  return (
    <div className="relative w-full h-full overflow-hidden select-none bg-[#0e1720]">
      <div ref={mountRef} className="absolute inset-0 w-full h-full" />

      {layers.labels && (
        <div className="pointer-events-none absolute inset-0 overflow-hidden z-[5]">
          {labels.map((lbl) => (
            <div
              key={lbl.id}
              style={{
                transform: `translate3d(${Math.round(lbl.x)}px, ${Math.round(lbl.y)}px, 0) translate(-50%, -50%)`,
                opacity: lbl.opacity,
              }}
              className="absolute top-0 left-0 whitespace-nowrap"
            >
              {lbl.kind === 'bay' && (
                <span className="text-[13px] font-medium italic tracking-[0.14em] text-[#d5f1fb] [text-shadow:0_1px_4px_rgba(6,22,34,0.92)]">
                  {lbl.text}
                </span>
              )}
              {lbl.kind === 'river' && (
                <span className="text-[10px] font-medium italic tracking-wide text-[#9eddf7] [text-shadow:0_1px_3px_rgba(6,18,28,0.95)]">
                  {lbl.text}
                </span>
              )}
              {lbl.kind === 'neighbor' && (
                <span className="text-[11px] font-medium tracking-[0.06em] text-[#cbd5e1]/80 [text-shadow:0_1px_4px_rgba(8,12,18,0.95)]">
                  {lbl.text}
                </span>
              )}
              {lbl.kind === 'barangay' && (
                <span
                  className={`font-sans tracking-[0.01em] [text-shadow:0_1px_3px_rgba(5,10,16,0.96),0_0_6px_rgba(5,10,16,0.75)] ${
                    lbl.selected
                      ? 'text-[12px] font-semibold text-[#ffe3a3]'
                      : 'text-[10.5px] font-medium text-[#f1f5f9]'
                  }`}
                >
                  {lbl.text}
                </span>
              )}
            </div>
          ))}
        </div>
      )}

      {contextLost && (
        <div className="absolute inset-0 z-50 flex items-center justify-center bg-[#0e1720]/95 text-slate-100">
          <div className="max-w-sm text-center px-6 py-5 border border-white/15 bg-[#16202a]">
            <h2 className="text-base font-semibold mb-1.5">WebGL Context Interrupted</h2>
            <p className="text-xs text-slate-300 leading-relaxed">
              The graphics context was temporarily paused by the browser. Waiting for automatic restoration.
            </p>
          </div>
        </div>
      )}
    </div>
  );
});
