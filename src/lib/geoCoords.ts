import proj4 from 'proj4';
import type { BarangayFeature, GeoMeta, PagbilaoDataset } from '../types/geo';

// Define WGS 84 / UTM Zone 51N (EPSG:32651) once
const UTM51N_DEF = '+proj=utm +zone=51 +datum=WGS84 +units=m +no_defs +type=crs';
if (!proj4.defs('EPSG:32651')) {
  proj4.defs('EPSG:32651', UTM51N_DEF);
}

const wgsToUtmConverter = proj4('EPSG:4326', 'EPSG:32651');

export function wgsToUtm(lon: number, lat: number): [number, number] {
  const [e, n] = wgsToUtmConverter.forward([lon, lat]);
  return [e, n];
}

export function utmToWgs(easting: number, northing: number): [number, number] {
  const [lon, lat] = wgsToUtmConverter.inverse([easting, northing]);
  return [lon, lat];
}

export function worldXZToUtm(worldX: number, worldZ: number, meta: GeoMeta): [number, number] {
  return [meta.crs.originUtm.easting + worldX, meta.crs.originUtm.northing - worldZ];
}

export function utmToWorldXZ(easting: number, northing: number, meta: GeoMeta): [number, number] {
  return [easting - meta.crs.originUtm.easting, -(northing - meta.crs.originUtm.northing)];
}

export function worldXZToWgs(worldX: number, worldZ: number, meta: GeoMeta): [number, number] {
  const [e, n] = worldXZToUtm(worldX, worldZ, meta);
  return utmToWgs(e, n);
}

export function wgsToWorldXZ(lon: number, lat: number, meta: GeoMeta): [number, number] {
  const [e, n] = wgsToUtm(lon, lat);
  return utmToWorldXZ(e, n, meta);
}

export function formatDMS(deg: number, isLat: boolean): string {
  const abs = Math.abs(deg);
  const d = Math.floor(abs);
  const mFull = (abs - d) * 60;
  const m = Math.floor(mFull);
  const s = (mFull - m) * 60;
  const dir = isLat ? (deg >= 0 ? 'N' : 'S') : deg >= 0 ? 'E' : 'W';
  return `${d}°${String(m).padStart(2, '0')}′${s.toFixed(1).padStart(4, '0')}″${dir}`;
}

/**
 * Sample true Copernicus DEM elevation (in real meters above EGM2008 datum)
 * using bilinear interpolation directly on the UTM Zone 51N heightfield grid.
 */
export function sampleElevation(worldX: number, worldZ: number, dataset: PagbilaoDataset): number {
  const { meta, dem } = dataset;
  const { minX, minZ, maxX, maxZ } = meta.worldExtent.localXZ;
  const { cols, rows } = meta.dem;

  const u = (worldX - minX) / (maxX - minX);
  const v = (worldZ - minZ) / (maxZ - minZ); // 0 = north (row 0), 1 = south (row rows-1)

  const fc = Math.max(0, Math.min(cols - 1.0001, u * (cols - 1)));
  const fr = Math.max(0, Math.min(rows - 1.0001, v * (rows - 1)));

  const ic = Math.floor(fc);
  const ir = Math.floor(fr);
  const tc = fc - ic;
  const tr = fr - ir;

  const i00 = ir * cols + ic;
  const v00 = dem[i00];
  const v10 = dem[i00 + 1];
  const v01 = dem[i00 + cols];
  const v11 = dem[i00 + cols + 1];

  const top = v00 * (1 - tc) + v10 * tc;
  const bot = v01 * (1 - tc) + v11 * tc;
  return top * (1 - tr) + bot * tr;
}

/**
 * Compute terrain slope in degrees via central finite differences in real meters.
 */
export function sampleSlopeDeg(worldX: number, worldZ: number, dataset: PagbilaoDataset): number {
  const d = Math.max(dataset.meta.dem.cellSizeEW, dataset.meta.dem.cellSizeNS);
  const hx1 = sampleElevation(worldX + d, worldZ, dataset);
  const hx0 = sampleElevation(worldX - d, worldZ, dataset);
  const hz1 = sampleElevation(worldX, worldZ + d, dataset);
  const hz0 = sampleElevation(worldX, worldZ - d, dataset);
  const dzdx = (hx1 - hx0) / (2 * d);
  const dzdy = (hz1 - hz0) / (2 * d);
  const grad = Math.hypot(dzdx, dzdy);
  return (Math.atan(grad) * 180) / Math.PI;
}

/**
 * Point-in-ring test in world XZ plane.
 */
export function pointInRingXZ(x: number, z: number, ring: [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0];
    const zi = ring[i][1];
    const xj = ring[j][0];
    const zj = ring[j][1];
    const intersect = zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/**
 * Return the barangay whose actual PSA polygon contains (worldX, worldZ).
 */
export function findBarangayAtXZ(
  worldX: number,
  worldZ: number,
  barangays: BarangayFeature[],
): BarangayFeature | null {
  for (let i = 0; i < barangays.length; i++) {
    const b = barangays[i];
    const bx = b.boundsXZ;
    if (worldX < bx.minX || worldX > bx.maxX || worldZ < bx.minZ || worldZ > bx.maxZ) continue;
    for (let p = 0; p < b.polygonsXZ.length; p++) {
      const poly = b.polygonsXZ[p];
      if (!pointInRingXZ(worldX, worldZ, poly[0])) continue;
      let inHole = false;
      for (let h = 1; h < poly.length; h++) {
        if (pointInRingXZ(worldX, worldZ, poly[h])) {
          inHole = true;
          break;
        }
      }
      if (!inHole) return b;
    }
  }
  return null;
}

/**
 * Choose a clean cartographic scale bar distance (in real-world meters).
 */
export function pickScaleBarLength(metersPerPx: number, maxPx = 140): { meters: number; px: number; label: string } {
  const candidates = [25, 50, 100, 200, 250, 500, 1000, 2000, 2500, 5000, 10000, 20000];
  let chosen = candidates[candidates.length - 1];
  for (const m of candidates) {
    const px = m / Math.max(1e-6, metersPerPx);
    if (px >= 56 && px <= maxPx) {
      chosen = m;
      break;
    }
    if (px <= maxPx) {
      chosen = m;
    }
  }
  const px = Math.max(36, Math.min(maxPx, chosen / Math.max(1e-6, metersPerPx)));
  const label = chosen >= 1000 ? `${chosen / 1000} km` : `${chosen} m`;
  return { meters: chosen, px: Math.round(px), label };
}

/**
 * Exact Web Mercator (EPSG:3857) tile math for reprojecting real Esri World Imagery
 * onto our UTM Zone 51N terrain mesh UV grid.
 */
export function lonToMercatorX(lon: number, zoom: number): number {
  return ((lon + 180) / 360) * Math.pow(2, zoom);
}

export function latToMercatorY(lat: number, zoom: number): number {
  const rad = (lat * Math.PI) / 180;
  return ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * Math.pow(2, zoom);
}
