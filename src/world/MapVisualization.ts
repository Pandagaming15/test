import { latToMercatorY, lonToMercatorX, worldXZToWgs } from '../lib/geoCoords';
import type { BarangayFeature, MapMode, PagbilaoDataset } from '../types/geo';

const TEX_SIZE = 1536;

// Muted cartographic color ramp for 27 barangays
const BRGY_PALETTE = [
  '#8fa998', '#9eb0a8', '#b0a695', '#8fa3b0', '#a99fa8', '#b3ae94',
  '#8c9ea3', '#a6b097', '#ad9c8f', '#92a8a5', '#a3a6b0', '#969e8e',
  '#b5a89c', '#88a1a8', '#a1a892', '#a89ba0', '#95a7b0', '#aeb09d',
  '#9c98a3', '#8ca89a', '#b0a18f', '#93a2ad', '#a8ad96', '#9ea69c',
  '#b0a4a1', '#8e9e96', '#a4a192',
];

function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function interpolateStops(
  elev: number,
  stops: Array<[number, [number, number, number]]>,
): [number, number, number] {
  for (let i = 0; i < stops.length - 1; i++) {
    const [e0, c0] = stops[i];
    const [e1, c1] = stops[i + 1];
    if (elev <= e1) {
      const t = Math.max(0, Math.min(1, (elev - e0) / (e1 - e0)));
      return [
        c0[0] + (c1[0] - c0[0]) * t,
        c0[1] + (c1[1] - c0[1]) * t,
        c0[2] + (c1[2] - c0[2]) * t,
      ];
    }
  }
  return stops[stops.length - 1][1];
}

export interface TerrainLandCoverInput {
  buildings: Array<{ centerXZ: [number, number]; areaM2: number }>;
  woods?: Array<{ polygonXZ: [number, number][] }>;
  parks?: Array<{ polygonXZ: [number, number][] }>;
  daunganCenterXZ?: [number, number] | null;
}

// Fast deterministic 2D value noise for organic natural terrain variation (no uniform green felt!)
function hash2D(ix: number, iy: number): number {
  let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263);
  n = (n ^ (n >>> 13)) | 0;
  n = Math.imul(n, 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function smoothNoise(x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2D(ix, iy);
  const b = hash2D(ix + 1, iy);
  const c = hash2D(ix, iy + 1);
  const d = hash2D(ix + 1, iy + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

function fbm2D(x: number, y: number): number {
  return (
    smoothNoise(x, y) * 0.55 +
    smoothNoise(x * 2.13 + 17.3, y * 2.13 + 9.1) * 0.30 +
    smoothNoise(x * 4.47 + 31.7, y * 4.47 + 41.2) * 0.15
  );
}

function mixRgb(
  a: [number, number, number],
  b: [number, number, number],
  t: number,
): [number, number, number] {
  const k = Math.max(0, Math.min(1, t));
  return [
    a[0] + (b[0] - a[0]) * k,
    a[1] + (b[1] - a[1]) * k,
    a[2] + (b[2] - a[2]) * k,
  ];
}

// Realistic multi-biome terrain shading (beach sand, muddy marsh, loamy farmland, pasture, forest floor & exposed cliff rock)
function naturalTerrainColor(
  elev: number,
  slope: number,
  u: number,
  v: number,
): [number, number, number] {
  if (elev <= 0.02) return [24, 72, 98];

  const macro = fbm2D(u * 26, v * 26); // large field / grove patches
  const micro = fbm2D(u * 92 + 5.2, v * 92 + 8.7); // soil & brush variation
  const dryPatch = fbm2D(u * 14 + 31.4, v * 14 + 12.8);

  // Elevation baseline: coastal sand -> warm lowland soil/pasture -> foothills -> forest ridge -> peak stone
  let col = interpolateStops(elev, [
    [0.02, [196, 178, 138]], // golden coastal sand & shell grit
    [2.6, [168, 152, 118]], // dry sandy loam / back-beach
    [6.5, [132, 128, 92]], // lowland earth / warm olive plain
    [24, [112, 122, 78]], // agricultural fields & mixed pasture
    [80, [88, 106, 66]], // rolling tropical hills
    [190, [74, 92, 58]], // deep forest humus & canopy floor
    [320, [98, 102, 76]], // highland mossy scrub
    [430, [132, 124, 106]], // exposed ridge rock/scree
    [550, [162, 154, 138]], // limestone peaks
  ]);

  // Lowland agricultural patchwork (mix golden rice straw, plowed brown loam, and dry olive pasture)
  if (elev > 2.2 && elev < 68) {
    const lowlandW = 1 - Math.max(0, Math.min(1, (elev - 28) / 40));
    const soilCol: [number, number, number] = [138, 114, 86]; // tilled brown Quezon soil
    const strawCol: [number, number, number] = [158, 148, 102]; // harvested field / dry grass
    const groveCol: [number, number, number] = [84, 108, 64]; // shaded coconut grove earth

    if (macro > 0.62) {
      col = mixRgb(col, strawCol, lowlandW * 0.62 * ((macro - 0.62) / 0.38));
    } else if (macro < 0.38) {
      col = mixRgb(col, soilCol, lowlandW * 0.58 * ((0.38 - macro) / 0.38));
    } else if (dryPatch > 0.56) {
      col = mixRgb(col, groveCol, lowlandW * 0.42);
    }
  }

  // Coastal damp earth / sand variation near shorelines & low flats
  if (elev < 4.5) {
    const sandMix = 1 - elev / 4.5;
    const dampSand: [number, number, number] = [156, 136, 104];
    col = mixRgb(col, dampSand, sandMix * (0.28 + micro * 0.3));
  }

  // Subtle organic earth-grain modulation across all land
  const grain = 0.86 + micro * 0.28;
  col = [col[0] * grain, col[1] * grain, col[2] * grain];

  // Realistic exposed clay, brown earth, and gray-taupe rock strata on steeper slopes!
  if (slope > 0.14) {
    const clayT = Math.min(1, (slope - 0.14) / 0.24);
    col = mixRgb(col, [128, 104, 82], clayT * 0.65);
  }
  if (slope > 0.28) {
    const rockT = Math.min(1, (slope - 0.28) / 0.28);
    const rockTone = 112 + micro * 38;
    col = mixRgb(col, [rockTone * 1.02, rockTone * 0.99, rockTone * 0.93], rockT * 0.82);
  }

  return col;
}

// High-contrast scientific hypsometric ramp for Elevation Visualization mode (0 m -> 550 m)
function elevationRampColor(elev: number): [number, number, number] {
  if (elev <= 0.15) return [28, 66, 98];
  return interpolateStops(elev, [
    [0.15, [76, 142, 138]], // sea level -> 10m teal
    [15, [114, 174, 124]], // lowland green
    [55, [178, 198, 122]], // gentle yellow-green
    [120, [218, 196, 114]], // foothills ochre
    [210, [214, 146, 86]], // mid-highland amber
    [310, [186, 98, 74]], // steep slopes terracotta
    [420, [142, 76, 74]], // upper mountain umber
    [550, [224, 214, 206]], // summit pale stone
  ]);
}

// Muted base color for Water & Coastline visualization mode
function waterFocusLandColor(elev: number): [number, number, number] {
  if (elev <= 0.15) return [20, 74, 118];
  return interpolateStops(elev, [
    [0.15, [210, 202, 176]],
    [4, [168, 174, 166]],
    [80, [150, 158, 152]],
    [250, [126, 134, 130]],
    [550, [106, 112, 110]],
  ]);
}

function makeXZToPx(dataset: PagbilaoDataset, size: number) {
  const { minX, minZ, maxX, maxZ } = dataset.meta.worldExtent.localXZ;
  const invW = size / (maxX - minX);
  const invH = size / (maxZ - minZ);
  return {
    toX: (wx: number) => (wx - minX) * invW,
    toY: (wz: number) => (wz - minZ) * invH,
  };
}

function sampleDemAtUV(u: number, v: number, dataset: PagbilaoDataset): number {
  const { cols, rows } = dataset.meta.dem;
  const fc = Math.max(0, Math.min(cols - 1.0001, u * (cols - 1)));
  const fr = Math.max(0, Math.min(rows - 1.0001, v * (rows - 1)));
  const ic = Math.floor(fc);
  const ir = Math.floor(fr);
  const tc = fc - ic;
  const tr = fr - ir;
  const d = dataset.dem;
  const i00 = ir * cols + ic;
  return (
    (d[i00] * (1 - tc) + d[i00 + 1] * tc) * (1 - tr) +
    (d[i00 + cols] * (1 - tc) + d[i00 + cols + 1] * tc) * tr
  );
}

function tracePolygons(
  ctx: CanvasRenderingContext2D,
  polys: [number, number][][][],
  toX: (x: number) => number,
  toY: (z: number) => number,
) {
  ctx.beginPath();
  for (const poly of polys) {
    for (const ring of poly) {
      if (ring.length < 3) continue;
      ctx.moveTo(toX(ring[0][0]), toY(ring[0][1]));
      for (let i = 1; i < ring.length; i++) {
        ctx.lineTo(toX(ring[i][0]), toY(ring[i][1]));
      }
      ctx.closePath();
    }
  }
}

/**
 * Generates a high-resolution cartographic CanvasTexture aligned exactly
 * to our UTM Zone 51N terrain mesh UV grid for all 6 visualization modes:
 *   1. satellite — real Esri World Imagery reprojected to UTM 51N
 *   2. terrain   — natural terrain color + hillshade
 *   3. elevation — hypsometric elevation ramp + 25m / 100m contours
 *   4. barangay  — neutral topographic base + distinct 27 barangay fills
 *   5. water     — muted land + high-contrast Pagbilao Bay, rivers & coastline
 *   6. combined  — balanced satellite + relief + boundaries + hydrography
 */
export function buildBaseMapCanvas(
  dataset: PagbilaoDataset,
  mode: MapMode,
  satelliteCanvas: HTMLCanvasElement | null,
  showWaterPolygonsOnBase: boolean,
  landCover?: TerrainLandCoverInput | null,
): HTMLCanvasElement {
  const size = TEX_SIZE;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const { meta, boundaries, hydrography } = dataset;
  const { toX, toY } = makeXZToPx(dataset, size);

  const cellEW = meta.worldExtent.widthM / (size - 1);
  const cellNS = meta.worldExtent.heightM / (size - 1);

  const lx = -0.52;
  const ly = 0.67;
  const lz = -0.52;

  const img = ctx.createImageData(size, size);
  const pixels = img.data;
  const du = 1 / (size - 1);
  const dv = 1 / (size - 1);

  for (let py = 0; py < size; py++) {
    const v = py * dv;
    const vUp = Math.max(0, v - dv);
    const vDn = Math.min(1, v + dv);
    for (let px = 0; px < size; px++) {
      const u = px * du;
      const elev = sampleDemAtUV(u, v, dataset);

      const uL = Math.max(0, u - du);
      const uR = Math.min(1, u + du);
      const hL = sampleDemAtUV(uL, v, dataset);
      const hR = sampleDemAtUV(uR, v, dataset);
      const hU = sampleDemAtUV(u, vUp, dataset);
      const hD = sampleDemAtUV(u, vDn, dataset);

      const dzdx = (hR - hL) / (2 * cellEW);
      const dzdz = (hD - hU) / (2 * cellNS);
      const slope = Math.hypot(dzdx, dzdz);
      const invLen = 1 / Math.sqrt(dzdx * dzdx + 1 + dzdz * dzdz);
      const dot = Math.max(0, (-dzdx * lx + ly - dzdz * lz) * invLen);
      const shade = 0.56 + 0.54 * dot;

      let r = 200;
      let g = 200;
      let b = 200;

      if (mode === 'barangay') {
        if (elev <= 0.15) {
          r = 148;
          g = 182;
          b = 202;
        } else {
          const s = 0.80 + 0.25 * dot;
          r = Math.min(255, 224 * s);
          g = Math.min(255, 222 * s);
          b = Math.min(255, 214 * s);
        }
      } else if (mode === 'elevation') {
        const [cr, cg, cb] = elevationRampColor(elev);
        r = cr * shade;
        g = cg * shade;
        b = cb * shade;
      } else if (mode === 'water') {
        const [cr, cg, cb] = waterFocusLandColor(elev);
        r = cr * shade;
        g = cg * shade;
        b = cb * shade;
      } else {
        // realistic multi-biome terrain, satellite fallback, and combined under-layer
        const [cr, cg, cb] = naturalTerrainColor(elev, slope, u, v);
        r = cr * shade;
        g = cg * shade;
        b = cb * shade;
      }

      // Contour lines for Elevation (prominent) and Combined (subtle)
      if (elev > 1.0 && (mode === 'elevation' || mode === 'combined')) {
        const slopeMag = Math.hypot(hR - hL, hD - hU);
        if (slopeMag > 0.05) {
          const minorDist = Math.abs(((elev + 12.5) % 25) - 12.5);
          const majorDist = Math.abs(((elev + 50) % 100) - 50);
          const minorTol = Math.max(0.35, slopeMag * 0.26);
          const majorTol = Math.max(0.65, slopeMag * 0.42);
          if (majorDist < majorTol) {
            const mix = mode === 'elevation' ? 0.48 : 0.20;
            r = r * (1 - mix) + 34 * mix;
            g = g * (1 - mix) + 28 * mix;
            b = b * (1 - mix) + 22 * mix;
          } else if (minorDist < minorTol) {
            const mix = mode === 'elevation' ? 0.22 : 0.08;
            r = r * (1 - mix) + 46 * mix;
            g = g * (1 - mix) + 40 * mix;
            b = b * (1 - mix) + 32 * mix;
          }
        }
      }

      const idx = (py * size + px) * 4;
      pixels[idx] = Math.max(0, Math.min(255, r));
      pixels[idx + 1] = Math.max(0, Math.min(255, g));
      pixels[idx + 2] = Math.max(0, Math.min(255, b));
      pixels[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  // Real Esri World Imagery composite for Satellite & Combined modes
  if (satelliteCanvas && (mode === 'satellite' || mode === 'combined')) {
    ctx.save();
    ctx.globalAlpha = mode === 'satellite' ? 0.98 : 0.56;
    ctx.drawImage(satelliteCanvas, 0, 0, size, size);
    ctx.restore();
  }

  // Realistic non-overlapping land-cover synthesis in clean Terrain mode
  // (forest floors, damp muddy river/pond banks, soft road earth verges, and concrete/gravel town yards)
  if (mode === 'terrain') {
    const pxPerM = size / meta.worldExtent.widthM;

    // 1. Deeper mossy leaf-litter forest floors inside verified OSM woods polygons
    if (landCover?.woods && landCover.woods.length > 0) {
      ctx.save();
      ctx.fillStyle = 'rgba(54, 72, 42, 0.36)';
      for (const w of landCover.woods) {
        if (!w.polygonXZ || w.polygonXZ.length < 3) continue;
        ctx.beginPath();
        ctx.moveTo(toX(w.polygonXZ[0][0]), toY(w.polygonXZ[0][1]));
        for (let i = 1; i < w.polygonXZ.length; i++) {
          ctx.lineTo(toX(w.polygonXZ[i][0]), toY(w.polygonXZ[i][1]));
        }
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }

    // 2. Damp muddy earth banks & fishpond embankment dikes around real water bodies
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(116, 102, 78, 0.52)';
    ctx.lineWidth = Math.max(1.8, 12 * pxPerM);
    for (const wp of hydrography.waterPolygons) {
      if (wp.ptsXZ.length < 3) continue;
      ctx.beginPath();
      ctx.moveTo(toX(wp.ptsXZ[0][0]), toY(wp.ptsXZ[0][1]));
      for (let i = 1; i < wp.ptsXZ.length; i++) ctx.lineTo(toX(wp.ptsXZ[i][0]), toY(wp.ptsXZ[i][1]));
      ctx.closePath();
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(112, 98, 72, 0.44)';
    ctx.lineWidth = Math.max(1.6, 16 * pxPerM);
    for (const w of hydrography.waterways) {
      if (w.ptsXZ.length < 2) continue;
      ctx.beginPath();
      ctx.moveTo(toX(w.ptsXZ[0][0]), toY(w.ptsXZ[0][1]));
      for (let i = 1; i < w.ptsXZ.length; i++) ctx.lineTo(toX(w.ptsXZ[i][0]), toY(w.ptsXZ[i][1]));
      ctx.stroke();
    }
    ctx.restore();

    // 3. Soft sandy-gravel earth verges along real OSM road corridors (blends 3D roads naturally!)
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const rd of hydrography.roads) {
      if (rd.ptsXZ.length < 2) continue;
      const isMain = rd.kind === 'trunk' || rd.kind === 'primary' || rd.kind === 'secondary';
      ctx.strokeStyle = isMain ? 'rgba(154, 140, 116, 0.46)' : 'rgba(146, 134, 112, 0.34)';
      ctx.lineWidth = Math.max(2.0, (isMain ? 28 : 18) * pxPerM);
      ctx.beginPath();
      ctx.moveTo(toX(rd.ptsXZ[0][0]), toY(rd.ptsXZ[0][1]));
      for (let i = 1; i < rd.ptsXZ.length; i++) ctx.lineTo(toX(rd.ptsXZ[i][0]), toY(rd.ptsXZ[i][1]));
      ctx.stroke();
    }
    ctx.restore();

    // 4. Warm concrete, packed soil & gravel lot pads under real settlement clusters (Poblacion, Daungan, barangays!)
    if (landCover?.buildings && landCover.buildings.length > 0) {
      ctx.save();
      for (const b of landCover.buildings) {
        const bx = toX(b.centerXZ[0]);
        const by = toY(b.centerXZ[1]);
        const rad = Math.max(2.8, Math.min(9.5, Math.sqrt(Math.max(25, b.areaM2)) * 1.45 * pxPerM));
        const g = ctx.createRadialGradient(bx, by, rad * 0.15, bx, by, rad);
        g.addColorStop(0, 'rgba(158, 148, 132, 0.56)');
        g.addColorStop(0.55, 'rgba(146, 136, 118, 0.28)');
        g.addColorStop(1, 'rgba(146, 136, 118, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(bx, by, rad, 0, Math.PI * 2);
        ctx.fill();
      }
      if (landCover.daunganCenterXZ) {
        const dx = toX(landCover.daunganCenterXZ[0]);
        const dy = toY(landCover.daunganCenterXZ[1]);
        const dr = Math.max(10, 155 * pxPerM);
        const dg = ctx.createRadialGradient(dx, dy, dr * 0.2, dx, dy, dr);
        dg.addColorStop(0, 'rgba(162, 152, 136, 0.68)');
        dg.addColorStop(0.6, 'rgba(146, 136, 120, 0.36)');
        dg.addColorStop(1, 'rgba(146, 136, 120, 0)');
        ctx.fillStyle = dg;
        ctx.beginPath();
        ctx.arc(dx, dy, dr, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // 5. Keep verified town parks softly lawn-tinted so plazas pop cleanly against concrete town blocks
    if (landCover?.parks && landCover.parks.length > 0) {
      ctx.save();
      ctx.fillStyle = 'rgba(104, 142, 82, 0.42)';
      for (const p of landCover.parks) {
        if (!p.polygonXZ || p.polygonXZ.length < 3) continue;
        ctx.beginPath();
        ctx.moveTo(toX(p.polygonXZ[0][0]), toY(p.polygonXZ[0][1]));
        for (let i = 1; i < p.polygonXZ.length; i++) ctx.lineTo(toX(p.polygonXZ[i][0]), toY(p.polygonXZ[i][1]));
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }
  }

  // Subtle exterior dim mask outside Pagbilao border in Barangay & Combined modes
  if (mode === 'barangay' || mode === 'combined') {
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, size, size);
    for (const brgy of boundaries.barangays) {
      for (const poly of brgy.polygonsXZ) {
        for (const ring of poly) {
          if (ring.length < 3) continue;
          ctx.moveTo(toX(ring[0][0]), toY(ring[0][1]));
          for (let i = 1; i < ring.length; i++) {
            ctx.lineTo(toX(ring[i][0]), toY(ring[i][1]));
          }
          ctx.closePath();
        }
      }
    }
    ctx.fillStyle = mode === 'barangay' ? 'rgba(19, 28, 36, 0.25)' : 'rgba(11, 18, 26, 0.28)';
    ctx.fill('evenodd');
    ctx.restore();
  }

  // Individual muted barangay polygon fills
  if (mode === 'barangay' || mode === 'combined') {
    boundaries.barangays.forEach((b, idx) => {
      const [cr, cg, cb] = hexToRgb(BRGY_PALETTE[idx % BRGY_PALETTE.length]);
      ctx.save();
      tracePolygons(ctx, b.polygonsXZ, toX, toY);
      ctx.fillStyle =
        mode === 'barangay'
          ? `rgba(${cr}, ${cg}, ${cb}, 0.56)`
          : `rgba(${cr}, ${cg}, ${cb}, 0.13)`;
      ctx.fill('evenodd');
      ctx.restore();
    });
  }

  // Water polygons (rivers, estuaries, fishponds) painted into base canvas
  if (showWaterPolygonsOnBase && mode !== 'satellite') {
    ctx.save();
    ctx.fillStyle = mode === 'water' ? 'rgba(22, 114, 178, 0.92)' : 'rgba(42, 116, 158, 0.58)';
    for (const wp of hydrography.waterPolygons) {
      if (wp.ptsXZ.length < 3) continue;
      ctx.beginPath();
      ctx.moveTo(toX(wp.ptsXZ[0][0]), toY(wp.ptsXZ[0][1]));
      for (let i = 1; i < wp.ptsXZ.length; i++) {
        ctx.lineTo(toX(wp.ptsXZ[i][0]), toY(wp.ptsXZ[i][1]));
      }
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  // High-contrast OSM waterways & coastline emphasis in Water mode
  if (mode === 'water') {
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const w of hydrography.waterways) {
      if (w.ptsXZ.length < 2) continue;
      ctx.strokeStyle = w.kind === 'river' ? 'rgba(44, 168, 232, 0.96)' : 'rgba(66, 172, 224, 0.72)';
      ctx.lineWidth = w.kind === 'river' ? 2.8 : 1.25;
      ctx.beginPath();
      ctx.moveTo(toX(w.ptsXZ[0][0]), toY(w.ptsXZ[0][1]));
      for (let i = 1; i < w.ptsXZ.length; i++) {
        ctx.lineTo(toX(w.ptsXZ[i][0]), toY(w.ptsXZ[i][1]));
      }
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(130, 224, 248, 0.95)';
    ctx.lineWidth = 1.6;
    for (const c of hydrography.coastlines) {
      if (c.ptsXZ.length < 2) continue;
      ctx.beginPath();
      ctx.moveTo(toX(c.ptsXZ[0][0]), toY(c.ptsXZ[0][1]));
      for (let i = 1; i < c.ptsXZ.length; i++) {
        ctx.lineTo(toX(c.ptsXZ[i][0]), toY(c.ptsXZ[i][1]));
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  return canvas;
}

export function buildHighlightOverlayCanvas(
  dataset: PagbilaoDataset,
  selected: BarangayFeature | null,
  hovered: BarangayFeature | null,
): HTMLCanvasElement {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);
  const { toX, toY } = makeXZToPx(dataset, size);

  if (hovered && hovered.id !== selected?.id) {
    ctx.save();
    tracePolygons(ctx, hovered.polygonsXZ, toX, toY);
    ctx.fillStyle = 'rgba(245, 210, 140, 0.16)';
    ctx.fill('evenodd');
    ctx.strokeStyle = 'rgba(245, 210, 140, 0.72)';
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.restore();
  }

  if (selected) {
    ctx.save();
    tracePolygons(ctx, selected.polygonsXZ, toX, toY);
    ctx.fillStyle = 'rgba(217, 155, 67, 0.28)';
    ctx.fill('evenodd');
    ctx.strokeStyle = 'rgba(255, 214, 130, 0.98)';
    ctx.lineWidth = 2.6;
    ctx.stroke();
    ctx.restore();
  }

  return canvas;
}

/**
 * Fetches real Esri World Imagery tiles (CORS enabled) and reprojects Web Mercator (EPSG:3857)
 * onto the exact UTM Zone 51N mesh UV canvas.
 */
export async function fetchSatelliteMosaic(
  dataset: PagbilaoDataset,
  zoom: number,
  signal?: AbortSignal,
): Promise<HTMLCanvasElement> {
  const { wgs, localXZ } = dataset.meta.worldExtent;
  const txMin = Math.floor(lonToMercatorX(wgs.west - 0.005, zoom));
  const txMax = Math.floor(lonToMercatorX(wgs.east + 0.005, zoom));
  const tyMin = Math.floor(latToMercatorY(wgs.north + 0.005, zoom));
  const tyMax = Math.floor(latToMercatorY(wgs.south - 0.005, zoom));

  const atlas = document.createElement('canvas');
  atlas.width = (txMax - txMin + 1) * 256;
  atlas.height = (tyMax - tyMin + 1) * 256;
  const actx = atlas.getContext('2d')!;

  const loads: Promise<void>[] = [];
  let loadedCount = 0;

  for (let ty = tyMin; ty <= tyMax; ty++) {
    for (let tx = txMin; tx <= txMax; tx++) {
      const url = `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${zoom}/${ty}/${tx}`;
      loads.push(
        new Promise<void>((resolve) => {
          if (signal?.aborted) return resolve();
          const img = new Image();
          img.crossOrigin = 'anonymous';
          img.referrerPolicy = 'no-referrer';
          img.onload = () => {
            if (!signal?.aborted) {
              actx.drawImage(img, (tx - txMin) * 256, (ty - tyMin) * 256, 256, 256);
              loadedCount++;
            }
            resolve();
          };
          img.onerror = () => resolve();
          img.src = url;
        }),
      );
    }
  }

  await Promise.all(loads);
  if (signal?.aborted) throw new Error('Aborted');
  if (loadedCount === 0) throw new Error('Satellite tiles unavailable');

  const outSize = zoom >= 13 ? 1536 : 1024;
  const out = document.createElement('canvas');
  out.width = outSize;
  out.height = outSize;
  const octx = out.getContext('2d')!;

  const steps = 40;
  const dxW = (localXZ.maxX - localXZ.minX) / steps;
  const dzW = (localXZ.maxZ - localXZ.minZ) / steps;
  const cellOut = outSize / steps;

  for (let r = 0; r < steps; r++) {
    const z0 = localXZ.minZ + r * dzW;
    const z1 = z0 + dzW;
    const dy0 = r * cellOut;
    for (let c = 0; c < steps; c++) {
      const x0 = localXZ.minX + c * dxW;
      const x1 = x0 + dxW;
      const dx0 = c * cellOut;
      const [lon0, lat0] = worldXZToWgs(x0, z0, dataset.meta);
      const [lon1, lat1] = worldXZToWgs(x1, z1, dataset.meta);
      const sx0 = (lonToMercatorX(lon0, zoom) - txMin) * 256;
      const sy0 = (latToMercatorY(lat0, zoom) - tyMin) * 256;
      const sx1 = (lonToMercatorX(lon1, zoom) - txMin) * 256;
      const sy1 = (latToMercatorY(lat1, zoom) - tyMin) * 256;
      octx.drawImage(
        atlas,
        sx0,
        sy0,
        Math.max(1, sx1 - sx0),
        Math.max(1, sy1 - sy0),
        dx0,
        dy0,
        cellOut + 0.6,
        cellOut + 0.6,
      );
    }
  }

  return out;
}
