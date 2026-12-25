import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef } from 'react';
import type { PagbilaoDataset } from '../types/geo';
import type { Phase2Dataset } from '../types/game';

export interface MinimapHandle {
  /** Called synchronously from the main render loop for zero-lag 60fps rotation & pan. */
  renderPose: (playerX: number, playerZ: number, headingDeg: number) => void;
}

interface MinimapProps {
  geo: PagbilaoDataset;
  phase2: Phase2Dataset;
  showBarangayLines: boolean;
  rotateWithPlayer: boolean;
  onToggleRotate: () => void;
  onOpenMap: () => void;
}

const SIZE_PX = 136;
const HALF_PX = SIZE_PX / 2;
const RADIUS_M = 300; // 600 m diameter live view
const SCALE = HALF_PX / RADIUS_M;
const RECENTER_M = 80;
const CACHE_RADIUS_M = RADIUS_M + RECENTER_M + 24; // Guarantees circle never clips cache edges

interface CachedLandmark {
  x: number;
  z: number;
  color: string;
}

function polylineIntersectsBox(
  pts: Array<[number, number]>,
  minX: number,
  maxX: number,
  minZ: number,
  maxZ: number,
): boolean {
  let pMinX = Infinity;
  let pMaxX = -Infinity;
  let pMinZ = Infinity;
  let pMaxZ = -Infinity;
  for (let i = 0; i < pts.length; i++) {
    const [x, z] = pts[i];
    if (x < pMinX) pMinX = x;
    if (x > pMaxX) pMaxX = x;
    if (z < pMinZ) pMinZ = z;
    if (z > pMaxZ) pMaxZ = z;
  }
  return !(pMaxX < minX || pMinX > maxX || pMaxZ < minZ || pMinZ > maxZ);
}

/**
 * Zero-lag circular 2D radar minimap.
 * Heavy vector layers (OSM roads, buildings, hydrography, barangay boundaries) are
 * baked into an offscreen north-up buffer that only updates when moving > 80 m.
 * Every animation frame simply rotates & blits the cached buffer directly on canvas,
 * synchronized with the WebGL render loop via MinimapHandle.renderPose().
 */
export const Minimap = forwardRef<MinimapHandle, MinimapProps>(function Minimap(
  { geo, phase2, showBarangayLines, rotateWithPlayer, onToggleRotate, onOpenMap },
  ref,
) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const cacheCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const cacheStateRef = useRef<{
    valid: boolean;
    centerX: number;
    centerZ: number;
    dpr: number;
    landmarks: CachedLandmark[];
  }>({
    valid: false,
    centerX: 0,
    centerZ: 0,
    dpr: 1,
    landmarks: [],
  });
  const lastPoseRef = useRef<{ x: number; z: number; h: number }>({
    x: Number.NaN,
    z: Number.NaN,
    h: Number.NaN,
  });
  const rotateRef = useRef(rotateWithPlayer);
  rotateRef.current = rotateWithPlayer;

  const bakeCache = useCallback(
    (cx: number, cz: number, dpr: number) => {
      let cache = cacheCanvasRef.current;
      if (!cache) {
        cache = document.createElement('canvas');
        cacheCanvasRef.current = cache;
      }

      const cssSize = CACHE_RADIUS_M * 2 * SCALE;
      const pxSize = Math.ceil(cssSize * dpr);
      if (cache.width !== pxSize || cache.height !== pxSize) {
        cache.width = pxSize;
        cache.height = pxSize;
      }

      const ctx = cache.getContext('2d');
      if (!ctx) return;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = '#09111a';
      ctx.fillRect(0, 0, cssSize, cssSize);

      const halfCss = cssSize / 2;
      const toLocal = (wx: number, wz: number): [number, number] => [
        halfCss + (wx - cx) * SCALE,
        halfCss + (wz - cz) * SCALE,
      ];

      const minX = cx - CACHE_RADIUS_M - 30;
      const maxX = cx + CACHE_RADIUS_M + 30;
      const minZ = cz - CACHE_RADIUS_M - 30;
      const maxZ = cz + CACHE_RADIUS_M + 30;

      // Water polygons (bay inlets, ponds, estuaries)
      ctx.fillStyle = 'rgba(34, 138, 192, 0.46)';
      for (const wp of geo.hydrography.waterPolygons) {
        if (wp.ptsXZ.length < 3) continue;
        if (!polylineIntersectsBox(wp.ptsXZ, minX, maxX, minZ, maxZ)) continue;
        ctx.beginPath();
        for (let i = 0; i < wp.ptsXZ.length; i++) {
          const [lx, ly] = toLocal(wp.ptsXZ[i][0], wp.ptsXZ[i][1]);
          if (i === 0) ctx.moveTo(lx, ly);
          else ctx.lineTo(lx, ly);
        }
        ctx.closePath();
        ctx.fill();
      }

      // Barangay boundaries
      if (showBarangayLines) {
        ctx.strokeStyle = 'rgba(229, 168, 73, 0.34)';
        ctx.lineWidth = 0.85;
        for (const b of geo.boundaries.barangays) {
          if (
            b.boundsXZ.maxX < minX ||
            b.boundsXZ.minX > maxX ||
            b.boundsXZ.maxZ < minZ ||
            b.boundsXZ.minZ > maxZ
          ) {
            continue;
          }
          for (const poly of b.polygonsXZ) {
            for (const ring of poly) {
              ctx.beginPath();
              for (let i = 0; i < ring.length; i++) {
                const [lx, ly] = toLocal(ring[i][0], ring[i][1]);
                if (i === 0) ctx.moveTo(lx, ly);
                else ctx.lineTo(lx, ly);
              }
              ctx.stroke();
            }
          }
        }
      }

      // Waterways (rivers, creeks)
      ctx.strokeStyle = 'rgba(79, 195, 247, 0.68)';
      ctx.lineWidth = 1.45;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (const w of geo.hydrography.waterways) {
        if (w.ptsXZ.length < 2) continue;
        if (!polylineIntersectsBox(w.ptsXZ, minX, maxX, minZ, maxZ)) continue;
        ctx.beginPath();
        for (let i = 0; i < w.ptsXZ.length; i++) {
          const [lx, ly] = toLocal(w.ptsXZ[i][0], w.ptsXZ[i][1]);
          if (i === 0) ctx.moveTo(lx, ly);
          else ctx.lineTo(lx, ly);
        }
        ctx.stroke();
      }

      // Secondary / local roads first
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.52)';
      ctx.lineWidth = 1.15;
      ctx.beginPath();
      for (const r of phase2.roads) {
        if (r.highway === 'trunk' || r.highway === 'primary') continue;
        if (r.ptsXZ.length < 2) continue;
        if (!polylineIntersectsBox(r.ptsXZ, minX, maxX, minZ, maxZ)) continue;
        for (let i = 0; i < r.ptsXZ.length; i++) {
          const [lx, ly] = toLocal(r.ptsXZ[i][0], r.ptsXZ[i][1]);
          if (i === 0) ctx.moveTo(lx, ly);
          else ctx.lineTo(lx, ly);
        }
      }
      ctx.stroke();

      // Primary / trunk highways on top for crisp visual hierarchy
      ctx.strokeStyle = 'rgba(241, 245, 249, 0.9)';
      ctx.lineWidth = 2.25;
      ctx.beginPath();
      for (const r of phase2.roads) {
        if (r.highway !== 'trunk' && r.highway !== 'primary') continue;
        if (r.ptsXZ.length < 2) continue;
        if (!polylineIntersectsBox(r.ptsXZ, minX, maxX, minZ, maxZ)) continue;
        for (let i = 0; i < r.ptsXZ.length; i++) {
          const [lx, ly] = toLocal(r.ptsXZ[i][0], r.ptsXZ[i][1]);
          if (i === 0) ctx.moveTo(lx, ly);
          else ctx.lineTo(lx, ly);
        }
      }
      ctx.stroke();

      // Buildings (batched single path fill for fast baking)
      ctx.fillStyle = 'rgba(203, 213, 225, 0.44)';
      ctx.beginPath();
      for (const b of phase2.buildings) {
        const bx = b.centerXZ[0];
        const bz = b.centerXZ[1];
        if (bx < minX || bx > maxX || bz < minZ || bz > maxZ) continue;
        const fp = b.footprintXZ;
        if (fp.length < 3) continue;
        for (let i = 0; i < fp.length; i++) {
          const [lx, ly] = toLocal(fp[i][0], fp[i][1]);
          if (i === 0) ctx.moveTo(lx, ly);
          else ctx.lineTo(lx, ly);
        }
        ctx.closePath();
      }
      ctx.fill();

      // Cache nearby landmarks so they render as razor-sharp circles every frame
      const nearbyLandmarks: CachedLandmark[] = [];
      for (const lm of phase2.landmarks) {
        const lx = lm.worldXZ[0];
        const lz = lm.worldXZ[1];
        if (lx < minX || lx > maxX || lz < minZ || lz > maxZ) continue;
        nearbyLandmarks.push({
          x: lx,
          z: lz,
          color:
            lm.category === 'government'
              ? '#e5a849'
              : lm.category === 'church'
              ? '#e07a66'
              : '#5ac08a',
        });
      }

      cacheStateRef.current = {
        valid: true,
        centerX: cx,
        centerZ: cz,
        dpr,
        landmarks: nearbyLandmarks,
      };
    },
    [geo, phase2, showBarangayLines],
  );

  const drawFrame = useCallback(
    (px: number, pz: number, headingDeg: number, force = false) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);

      const prev = lastPoseRef.current;
      if (
        !force &&
        cacheStateRef.current.valid &&
        Math.abs(px - prev.x) < 0.05 &&
        Math.abs(pz - prev.z) < 0.05 &&
        Math.abs(headingDeg - prev.h) < 0.04
      ) {
        return;
      }
      lastPoseRef.current = { x: px, z: pz, h: headingDeg };

      const targetW = Math.round(SIZE_PX * dpr);
      if (canvas.width !== targetW || canvas.height !== targetW) {
        canvas.width = targetW;
        canvas.height = targetW;
      }

      const cs = cacheStateRef.current;
      if (
        !cs.valid ||
        cs.dpr !== dpr ||
        Math.hypot(px - cs.centerX, pz - cs.centerZ) > RECENTER_M
      ) {
        bakeCache(px, pz, dpr);
      }

      const cache = cacheCanvasRef.current;
      const ctx = canvas.getContext('2d');
      if (!ctx || !cache) return;

      const rotPlayer = rotateRef.current;
      const headingRad = (headingDeg * Math.PI) / 180;
      const rotAngle = rotPlayer ? -headingRad : 0;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, SIZE_PX, SIZE_PX);

      // Clip strictly to circular radar face
      ctx.save();
      ctx.beginPath();
      ctx.arc(HALF_PX, HALF_PX, HALF_PX - 0.5, 0, Math.PI * 2);
      ctx.clip();

      ctx.fillStyle = '#09111a';
      ctx.fillRect(0, 0, SIZE_PX, SIZE_PX);

      // Ultra-fast rotated blit of pre-baked map layer
      const activeCache = cacheStateRef.current;
      const cssCacheSize = CACHE_RADIUS_M * 2 * SCALE;
      const dx = (px - activeCache.centerX) * SCALE;
      const dy = (pz - activeCache.centerZ) * SCALE;

      ctx.save();
      ctx.translate(HALF_PX, HALF_PX);
      if (rotPlayer) ctx.rotate(rotAngle);
      ctx.drawImage(
        cache,
        -CACHE_RADIUS_M * SCALE - dx,
        -CACHE_RADIUS_M * SCALE - dy,
        cssCacheSize,
        cssCacheSize,
      );
      ctx.restore();

      // Subtle concentric radar distance rings
      ctx.strokeStyle = 'rgba(255,255,255,0.075)';
      ctx.lineWidth = 0.85;
      for (const f of [0.38, 0.72]) {
        ctx.beginPath();
        ctx.arc(HALF_PX, HALF_PX, HALF_PX * f, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Crisp forward sight cone
      ctx.save();
      ctx.translate(HALF_PX, HALF_PX);
      if (!rotPlayer) ctx.rotate(headingRad);
      const coneGrad = ctx.createRadialGradient(0, 0, 2, 0, 0, 38);
      coneGrad.addColorStop(0, 'rgba(245, 198, 108, 0.28)');
      coneGrad.addColorStop(1, 'rgba(245, 198, 108, 0)');
      ctx.fillStyle = coneGrad;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, 38, -Math.PI / 2 - 0.48, -Math.PI / 2 + 0.48);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      // Crisp landmark dots transformed into radar space
      const cosR = Math.cos(rotAngle);
      const sinR = Math.sin(rotAngle);
      const maxLmDist = HALF_PX - 12;
      for (let i = 0; i < activeCache.landmarks.length; i++) {
        const lm = activeCache.landmarks[i];
        const rx = (lm.x - px) * SCALE;
        const ry = (lm.z - pz) * SCALE;
        const sx = rotPlayer ? rx * cosR - ry * sinR : rx;
        const sy = rotPlayer ? rx * sinR + ry * cosR : ry;
        if (sx * sx + sy * sy > maxLmDist * maxLmDist) continue;
        ctx.fillStyle = lm.color;
        ctx.strokeStyle = 'rgba(9, 17, 26, 0.9)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(HALF_PX + sx, HALF_PX + sy, 2.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }

      // Soft dark rim vignette so cardinals always stay legible
      const rimGrad = ctx.createRadialGradient(HALF_PX, HALF_PX, HALF_PX - 17, HALF_PX, HALF_PX, HALF_PX);
      rimGrad.addColorStop(0, 'rgba(9, 17, 26, 0)');
      rimGrad.addColorStop(1, 'rgba(5, 10, 16, 0.78)');
      ctx.fillStyle = rimGrad;
      ctx.fillRect(0, 0, SIZE_PX, SIZE_PX);

      // Rotating N/E/S/W compass rim labels
      const cardinals: Array<{ lbl: string; deg: number; col: string }> = [
        { lbl: 'N', deg: 0, col: '#f2b857' },
        { lbl: 'E', deg: 90, col: 'rgba(226, 232, 240, 0.6)' },
        { lbl: 'S', deg: 180, col: 'rgba(226, 232, 240, 0.6)' },
        { lbl: 'W', deg: 270, col: 'rgba(226, 232, 240, 0.6)' },
      ];
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (const c of cardinals) {
        const ang = ((rotPlayer ? c.deg - headingDeg : c.deg) - 90) * (Math.PI / 180);
        const rx = HALF_PX + Math.cos(ang) * (HALF_PX - 9.5);
        const ry = HALF_PX + Math.sin(ang) * (HALF_PX - 9.5);
        ctx.fillStyle = c.col;
        ctx.font =
          c.lbl === 'N'
            ? 'bold 9.5px "IBM Plex Mono", monospace'
            : '600 7.5px "IBM Plex Mono", monospace';
        ctx.fillText(c.lbl, rx, ry);
      }

      // Fixed top tick on bezel interior in Heading-up mode
      if (rotPlayer) {
        ctx.fillStyle = '#e5a849';
        ctx.beginPath();
        ctx.moveTo(HALF_PX, 1.5);
        ctx.lineTo(HALF_PX - 2.5, 4.5);
        ctx.lineTo(HALF_PX + 2.5, 4.5);
        ctx.closePath();
        ctx.fill();
      }

      // Center player heading chevron
      ctx.save();
      ctx.translate(HALF_PX, HALF_PX);
      if (!rotPlayer) ctx.rotate(headingRad);
      ctx.fillStyle = '#ffe6aa';
      ctx.strokeStyle = '#09111a';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(0, -6);
      ctx.lineTo(4.2, 4.8);
      ctx.lineTo(0, 2.3);
      ctx.lineTo(-4.2, 4.8);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      ctx.restore(); // end circular clip
    },
    [bakeCache],
  );

  // Invalidate cache when layers or datasets change, and immediately repaint last pose
  useEffect(() => {
    cacheStateRef.current.valid = false;
    const prev = lastPoseRef.current;
    if (Number.isFinite(prev.x) && Number.isFinite(prev.z) && Number.isFinite(prev.h)) {
      drawFrame(prev.x, prev.z, prev.h, true);
    }
  }, [geo, phase2, showBarangayLines, rotateWithPlayer, drawFrame]);

  useImperativeHandle(
    ref,
    () => ({
      renderPose: (x: number, z: number, headingDeg: number) => {
        drawFrame(x, z, headingDeg, false);
      },
    }),
    [drawFrame],
  );

  return (
    <div className="fixed bottom-4 left-4 z-20 flex flex-col items-center gap-1.5">
      <div className="p-1 rounded-full bg-[#0a131d]/76 backdrop-blur-md border border-white/14 shadow-[0_12px_32px_rgba(0,0,0,0.48)]">
        <button
          onClick={onOpenMap}
          title="Open full landmark & barangay map (M)"
          className="relative block rounded-full border border-white/15 bg-[#09111a] overflow-hidden cursor-pointer hover:border-[#e5a849]/75 transition-colors"
        >
          <canvas
            ref={canvasRef}
            width={SIZE_PX}
            height={SIZE_PX}
            className="block w-[136px] h-[136px] rounded-full"
          />
        </button>
      </div>
      <div className="flex items-center gap-2 px-2.5 py-0.5 rounded-full bg-[#0a131d]/70 backdrop-blur-md border border-white/10 text-[9.5px] font-mono text-slate-300 shadow-lg">
        <button
          onClick={onToggleRotate}
          className="hover:text-[#ffe3a3] transition-colors cursor-pointer"
        >
          {rotateWithPlayer ? 'Heading-up' : 'North-up'}
        </button>
        <span className="text-white/25">·</span>
        <button
          onClick={onOpenMap}
          className="hover:text-[#ffe3a3] transition-colors cursor-pointer"
        >
          Map
        </button>
      </div>
    </div>
  );
});
