/**
 * Real-world GIS Data Acquisition & Processing Pipeline
 * Project: Pagbilao Geographic Explorer (Build 001 — Real-World Map Only)
 *
 * Fetches and transforms REAL official datasets:
 *  1. PSA Barangay Boundaries (Philippine Statistics Authority via GeoRiskPH ArcGIS REST)
 *  2. Copernicus DEM GLO-30 (30m Cloud-Optimized GeoTIFF via AWS Open Data S3)
 *  3. OpenStreetMap Waterways, Coastline, Bays & Major Road Overlays (Overpass API)
 *
 * Coordinate System: WGS 84 (EPSG:4326) -> WGS 84 / UTM Zone 51N (EPSG:32651)
 * Outputs stored in /public/data/ (served statically with zero runtime API failures).
 */

import fs from 'fs';
import path from 'path';
import proj4 from 'proj4';
import { fromUrl } from 'geotiff';

const OUT_DIR = path.resolve(process.cwd(), 'public', 'data');
fs.mkdirSync(OUT_DIR, { recursive: true });

// Coordinate Reference Systems
const WGS84 = 'EPSG:4326';
const UTM51N = '+proj=utm +zone=51 +datum=WGS84 +units=m +no_defs +type=crs';
proj4.defs('EPSG:32651', UTM51N);

const toUtm = (lon, lat) => proj4(WGS84, 'EPSG:32651', [lon, lat]);
const toWgs = (e, n) => proj4('EPSG:32651', WGS84, [e, n]);

// Expanded geographic extent around Pagbilao, Quezon (includes surrounding buffer & Pagbilao Bay)
const WORLD_WGS_BBOX = {
  west: 121.585,
  south: 13.835,
  east: 121.865,
  north: 14.100,
};

// Grid resolution for the terrain heightmap in UTM Zone 51N
// 513 x 513 covers ~30.2 km x ~29.3 km => ~59m spacing (from raw ~30m Copernicus DEM GLO-30)
const DEM_COLS = 513;
const DEM_ROWS = 513;

// Signed planar shoelace area in square meters (for UTM Zone 51N coordinates)
function ringAreaPlanar(ring) {
  let sum = 0;
  for (let i = 0, len = ring.length; i < len; i++) {
    const [x1, y1] = ring[i];
    const [x2, y2] = ring[(i + 1) % len];
    sum += x1 * y2 - x2 * y1;
  }
  return sum / 2;
}

function ringPerimeter(ring) {
  let p = 0;
  for (let i = 0, len = ring.length - 1; i < len; i++) {
    const dx = ring[i + 1][0] - ring[i][0];
    const dy = ring[i + 1][1] - ring[i][1];
    p += Math.hypot(dx, dy);
  }
  return p;
}

// WGS 84 ellipsoidal geodesic area (Chamberlain-Duquette / authalic sphere approximation with exact local radius)
const WGS84_A = 6378137.0;
const WGS84_E2 = 0.00669437999014;
function wgs84AuthalicRadius(latDeg) {
  const sinPhi = Math.sin((latDeg * Math.PI) / 180);
  const cosPhi = Math.cos((latDeg * Math.PI) / 180);
  const N = WGS84_A / Math.sqrt(1 - WGS84_E2 * sinPhi * sinPhi);
  const M = (WGS84_A * (1 - WGS84_E2)) / Math.pow(1 - WGS84_E2 * sinPhi * sinPhi, 1.5);
  return Math.sqrt(M * N);
}

function ringAreaGeodesic(wgsRing) {
  if (wgsRing.length < 3) return 0;
  const RAD = Math.PI / 180;
  let avgLat = 0;
  for (const pt of wgsRing) avgLat += pt[1];
  avgLat /= wgsRing.length;
  const R = wgs84AuthalicRadius(avgLat);
  let total = 0;
  const n = wgsRing.length;
  for (let i = 0; i < n; i++) {
    const p1 = wgsRing[i];
    const p2 = wgsRing[(i + 1) % n];
    total += (p2[0] - p1[0]) * RAD * (2 + Math.sin(p1[1] * RAD) + Math.sin(p2[1] * RAD));
  }
  return Math.abs((total * R * R) / 2);
}

// Compute centroid of a planar polygon ring
function ringCentroid(ring) {
  let cx = 0;
  let cy = 0;
  let a = 0;
  for (let i = 0, len = ring.length - 1; i < len; i++) {
    const x0 = ring[i][0];
    const y0 = ring[i][1];
    const x1 = ring[i + 1][0];
    const y1 = ring[i + 1][1];
    const f = x0 * y1 - x1 * y0;
    a += f;
    cx += (x0 + x1) * f;
    cy += (y0 + y1) * f;
  }
  a *= 0.5;
  if (Math.abs(a) < 1e-6) {
    let sx = 0;
    let sy = 0;
    for (const [x, y] of ring) {
      sx += x;
      sy += y;
    }
    return [sx / ring.length, sy / ring.length];
  }
  return [cx / (6 * a), cy / (6 * a)];
}

// Ray casting point-in-ring
function pointInRing(x, y, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0], yi = ring[i][1];
    const xj = ring[j][0], yj = ring[j][1];
    const intersect = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-18) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function pointInPolygonCoords(x, y, polyCoords) {
  if (!pointInRing(x, y, polyCoords[0])) return false;
  for (let h = 1; h < polyCoords.length; h++) {
    if (pointInRing(x, y, polyCoords[h])) return false;
  }
  return true;
}

function pointInMultiOrPoly(x, y, geometry) {
  if (geometry.type === 'Polygon') {
    return pointInPolygonCoords(x, y, geometry.coordinates);
  }
  if (geometry.type === 'MultiPolygon') {
    return geometry.coordinates.some((poly) => pointInPolygonCoords(x, y, poly));
  }
  return false;
}

// Gentle Douglas-Peucker simplification (tolerance in meters) ONLY for distant/huge neighbor lines
function simplifyLine(pts, tol) {
  if (pts.length <= 2) return pts;
  const sqTol = tol * tol;
  const keep = new Uint8Array(pts.length);
  keep[0] = 1;
  keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [first, last] = stack.pop();
    let maxDist = 0;
    let index = first;
    const x1 = pts[first][0], y1 = pts[first][1];
    const x2 = pts[last][0], y2 = pts[last][1];
    const dx = x2 - x1, dy = y2 - y1;
    const lenSq = dx * dx + dy * dy;
    for (let i = first + 1; i < last; i++) {
      let distSq;
      if (lenSq === 0) {
        distSq = (pts[i][0] - x1) ** 2 + (pts[i][1] - y1) ** 2;
      } else {
        const t = Math.max(0, Math.min(1, ((pts[i][0] - x1) * dx + (pts[i][1] - y1) * dy) / lenSq));
        distSq = (pts[i][0] - (x1 + t * dx)) ** 2 + (pts[i][1] - (y1 + t * dy)) ** 2;
      }
      if (distSq > maxDist) {
        maxDist = distSq;
        index = i;
      }
    }
    if (maxDist > sqTol && index !== first) {
      keep[index] = 1;
      stack.push([first, index], [index, last]);
    }
  }
  const out = [];
  for (let i = 0; i < pts.length; i++) if (keep[i]) out.push(pts[i]);
  return out;
}

// Compute outer boundary segments by canceling shared interior edges across the 27 barangays
function extractOuterMunicipalEdges(barangayUtmFeatures) {
  // Snap to 0.05m grid strictly for matching identical PSA shared boundary vertices
  const keyPt = (p) => `${Math.round(p[0] * 20)},${Math.round(p[1] * 20)}`;
  const edgeMap = new Map();

  const processRing = (ring) => {
    for (let i = 0; i < ring.length - 1; i++) {
      const a = ring[i];
      const b = ring[i + 1];
      const ka = keyPt(a);
      const kb = keyPt(b);
      if (ka === kb) continue;
      const forward = `${ka}|${kb}`;
      const reverse = `${kb}|${ka}`;
      if (edgeMap.has(reverse)) {
        edgeMap.delete(reverse);
      } else if (edgeMap.has(forward)) {
        edgeMap.delete(forward);
      } else {
        edgeMap.set(forward, [a, b]);
      }
    }
  };

  for (const feat of barangayUtmFeatures) {
    const g = feat.utmGeometry;
    if (g.type === 'Polygon') {
      g.coordinates.forEach(processRing);
    } else if (g.type === 'MultiPolygon') {
      g.coordinates.forEach((poly) => poly.forEach(processRing));
    }
  }

  // Chain segments into continuous polylines
  const adj = new Map();
  for (const [k, seg] of edgeMap) {
    const ka = keyPt(seg[0]);
    const kb = keyPt(seg[1]);
    if (!adj.has(ka)) adj.set(ka, []);
    if (!adj.has(kb)) adj.set(kb, []);
    adj.get(ka).push({ key: k, to: kb, pt: seg[1] });
    adj.get(kb).push({ key: k, to: ka, pt: seg[0] });
  }

  const used = new Set();
  const chains = [];
  for (const [k, seg] of edgeMap) {
    if (used.has(k)) continue;
    used.add(k);
    const chain = [seg[0], seg[1]];
    // Extend forward
    let currKey = keyPt(seg[1]);
    while (true) {
      const nexts = (adj.get(currKey) || []).filter((e) => !used.has(e.key));
      if (!nexts.length) break;
      const nxt = nexts[0];
      used.add(nxt.key);
      chain.push(nxt.pt);
      currKey = nxt.to;
    }
    // Extend backward
    currKey = keyPt(seg[0]);
    while (true) {
      const prevs = (adj.get(currKey) || []).filter((e) => !used.has(e.key));
      if (!prevs.length) break;
      const prv = prevs[0];
      used.add(prv.key);
      chain.unshift(prv.pt);
      currKey = prv.to;
    }
    chains.push(chain);
  }
  return chains;
}

// Compute outer boundary edges per neighboring municipality
function extractNeighborBoundaries(neighborFeatures, toLocal) {
  const byMuni = new Map();
  for (const f of neighborFeatures) {
    const name = f.properties.city_name;
    const prov = f.properties.prov_name;
    if (!name || name.toUpperCase() === 'PAGBILAO') continue;
    const key = `${name} (${prov})`;
    if (!byMuni.has(key)) byMuni.set(key, { name, prov, cityCode: f.properties.city_code, features: [] });
    byMuni.get(key).features.push(f);
  }

  const neighbors = [];
  for (const [, info] of byMuni) {
    const keyPt = (p) => `${Math.round(p[0] * 2)},${Math.round(p[1] * 2)}`; // 0.5m snap
    const edgeMap = new Map();
    const utmRingsForCentroid = [];
    for (const f of info.features) {
      const g = f.geometry;
      const polys = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
      for (const poly of polys) {
        for (const ring of poly) {
          const uRing = ring.map(([lon, lat]) => toUtm(lon, lat));
          utmRingsForCentroid.push(uRing);
          for (let i = 0; i < uRing.length - 1; i++) {
            const a = uRing[i], b = uRing[i + 1];
            const ka = keyPt(a), kb = keyPt(b);
            if (ka === kb) continue;
            const fwd = `${ka}|${kb}`, rev = `${kb}|${ka}`;
            if (edgeMap.has(rev)) edgeMap.delete(rev);
            else if (edgeMap.has(fwd)) edgeMap.delete(fwd);
            else edgeMap.set(fwd, [a, b]);
          }
        }
      }
    }
    // Keep only chains inside or near world extent
    const adj = new Map();
    for (const [k, seg] of edgeMap) {
      const ka = keyPt(seg[0]), kb = keyPt(seg[1]);
      if (!adj.has(ka)) adj.set(ka, []);
      if (!adj.has(kb)) adj.set(kb, []);
      adj.get(ka).push({ key: k, to: kb, pt: seg[1] });
      adj.get(kb).push({ key: k, to: ka, pt: seg[0] });
    }
    const used = new Set();
    const chains = [];
    for (const [k, seg] of edgeMap) {
      if (used.has(k)) continue;
      used.add(k);
      const chain = [seg[0], seg[1]];
      let c = keyPt(seg[1]);
      while (true) {
        const nexts = (adj.get(c) || []).filter((e) => !used.has(e.key));
        if (!nexts.length) break;
        used.add(nexts[0].key);
        chain.push(nexts[0].pt);
        c = nexts[0].to;
      }
      c = keyPt(seg[0]);
      while (true) {
        const prevs = (adj.get(c) || []).filter((e) => !used.has(e.key));
        if (!prevs.length) break;
        used.add(prevs[0].key);
        chain.unshift(prevs[0].pt);
        c = prevs[0].to;
      }
      const simplified = simplifyLine(chain, 25); // 25m tolerance for neighbor context lines
      const localChain = simplified.map(([e, n]) => {
        const [wx, wz] = toLocal(e, n);
        return [Math.round(wx * 10) / 10, Math.round(wz * 10) / 10];
      });
      if (localChain.length >= 2) chains.push(localChain);
    }

    // Approximate label point (clamped to world extent edge inside neighbor)
    let sx = 0, sy = 0, cnt = 0;
    for (const ring of utmRingsForCentroid) {
      for (const p of ring) {
        sx += p[0]; sy += p[1]; cnt++;
      }
    }
    const [wx, wz] = cnt > 0 ? toLocal(sx / cnt, sy / cnt) : [0, 0];
    neighbors.push({
      name: info.name,
      province: info.prov,
      cityCode: info.cityCode,
      labelXZ: [Math.round(wx), Math.round(wz)],
      lines: chains,
    });
  }
  return neighbors;
}

async function fetchJson(url, opts = {}) {
  const res = await fetch(url, opts);
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.json();
}

async function main() {
  console.log('1. Fetching official PSA Barangay boundaries for Pagbilao, Quezon...');
  const psaUrl =
    "https://portal.georisk.gov.ph/arcgis/rest/services/PSA/Barangay/MapServer/4/query?" +
    "where=UPPER(city_name)%3D'PAGBILAO'%20AND%20UPPER(prov_name)%3D'QUEZON'" +
    "&outFields=reg_name,prov_name,city_name,brgy_name,reg_code,prov_code,city_code,brgy_code,psgc_10d" +
    "&outSR=4326&returnGeometry=true&f=geojson";
  const psaGeo = await fetchJson(psaUrl);
  if (!psaGeo.features || psaGeo.features.length !== 27) {
    throw new Error(`Expected 27 PSA barangays, got ${psaGeo.features?.length}`);
  }
  console.log(`   ✓ Loaded exactly ${psaGeo.features.length} PSA barangay polygons.`);

  // Compute Pagbilao municipal bounding box in WGS84 and UTM Zone 51N
  let munMinLon = Infinity, munMaxLon = -Infinity, munMinLat = Infinity, munMaxLat = -Infinity;
  let munMinE = Infinity, munMaxE = -Infinity, munMinN = Infinity, munMaxN = -Infinity;

  const transformGeometry = (geom) => {
    const mapRing = (ring) =>
      ring.map(([lon, lat]) => {
        if (lon < munMinLon) munMinLon = lon;
        if (lon > munMaxLon) munMaxLon = lon;
        if (lat < munMinLat) munMinLat = lat;
        if (lat > munMaxLat) munMaxLat = lat;
        const [e, n] = toUtm(lon, lat);
        if (e < munMinE) munMinE = e;
        if (e > munMaxE) munMaxE = e;
        if (n < munMinN) munMinN = n;
        if (n > munMaxN) munMaxN = n;
        return [e, n];
      });
    if (geom.type === 'Polygon') {
      return { type: 'Polygon', coordinates: geom.coordinates.map(mapRing) };
    }
    return { type: 'MultiPolygon', coordinates: geom.coordinates.map((p) => p.map(mapRing)) };
  };

  const rawBrgys = psaGeo.features.map((f) => ({
    properties: f.properties,
    wgsGeometry: f.geometry,
    utmGeometry: transformGeometry(f.geometry),
  }));

  // Single consistent world origin: center of Pagbilao municipal UTM Zone 51N bbox
  const originE = (munMinE + munMaxE) / 2;
  const originN = (munMinN + munMaxN) / 2;
  // Right-handed Three.js Y-up: +X = East, -Z = North (+Z = South), +Y = Elevation (meters above sea level)
  const toLocal = (e, n) => [e - originE, -(n - originN)];

  // World extent in UTM Zone 51N enclosing WORLD_WGS_BBOX
  const corners = [
    toUtm(WORLD_WGS_BBOX.west, WORLD_WGS_BBOX.south),
    toUtm(WORLD_WGS_BBOX.east, WORLD_WGS_BBOX.south),
    toUtm(WORLD_WGS_BBOX.east, WORLD_WGS_BBOX.north),
    toUtm(WORLD_WGS_BBOX.west, WORLD_WGS_BBOX.north),
  ];
  const worldMinE = Math.min(...corners.map((c) => c[0]));
  const worldMaxE = Math.max(...corners.map((c) => c[0]));
  const worldMinN = Math.min(...corners.map((c) => c[1]));
  const worldMaxN = Math.max(...corners.map((c) => c[1]));

  const worldWidthM = worldMaxE - worldMinE;
  const worldHeightM = worldMaxN - worldMinN;
  const munWidthM = munMaxE - munMinE;
  const munHeightM = munMaxN - munMinN;

  console.log(`   Municipal UTM 51N bbox: ${munWidthM.toFixed(1)} m (E-W) x ${munHeightM.toFixed(1)} m (N-S)`);
  console.log(`   World extent (with buffer): ${worldWidthM.toFixed(1)} m x ${worldHeightM.toFixed(1)} m`);
  console.log(`   Origin (UTM 51N): E=${originE.toFixed(2)} m, N=${originN.toFixed(2)} m`);

  // 2. Fetch real Copernicus DEM GLO-30 Cloud-Optimized GeoTIFFs
  console.log('2. Reading real Copernicus DEM GLO-30 (30m) elevation rasters...');
  const urlN13 = 'https://copernicus-dem-30m.s3.amazonaws.com/Copernicus_DSM_COG_10_N13_00_E121_00_DEM/Copernicus_DSM_COG_10_N13_00_E121_00_DEM.tif';
  const urlN14 = 'https://copernicus-dem-30m.s3.amazonaws.com/Copernicus_DSM_COG_10_N14_00_E121_00_DEM/Copernicus_DSM_COG_10_N14_00_E121_00_DEM.tif';

  const readDemWindow = async (url, latMin, latMax, lonMin, lonMax) => {
    const tiff = await fromUrl(url);
    const image = await tiff.getImage();
    const [ox, oy] = image.getOrigin();
    const [rx, ry] = image.getResolution(); // ry is negative
    const w = image.getWidth();
    const h = image.getHeight();
    // Add 3-pixel safety padding for bilinear interpolation
    const x0 = Math.max(0, Math.floor((lonMin - ox) / rx) - 3);
    const x1 = Math.min(w, Math.ceil((lonMax - ox) / rx) + 3);
    const y0 = Math.max(0, Math.floor((latMax - oy) / ry) - 3);
    const y1 = Math.min(h, Math.ceil((latMin - oy) / ry) + 3);
    console.log(`   Reading ${path.basename(url)} window [${x0}:${x1}, ${y0}:${y1}] (${x1 - x0}x${y1 - y0} px)`);
    const rasters = await image.readRasters({ window: [x0, y0, x1, y1] });
    return {
      data: rasters[0],
      width: x1 - x0,
      height: y1 - y0,
      lon0: ox + x0 * rx,
      lat0: oy + y0 * ry,
      dx: rx,
      dy: ry, // negative
    };
  };

  const [demS, demN] = await Promise.all([
    readDemWindow(urlN13, WORLD_WGS_BBOX.south - 0.01, 14.0001, WORLD_WGS_BBOX.west - 0.01, WORLD_WGS_BBOX.east + 0.01),
    readDemWindow(urlN14, 13.9999, WORLD_WGS_BBOX.north + 0.01, WORLD_WGS_BBOX.west - 0.01, WORLD_WGS_BBOX.east + 0.01),
  ]);

  const sampleTile = (tile, lon, lat) => {
    const fx = (lon - tile.lon0) / tile.dx;
    const fy = (lat - tile.lat0) / tile.dy;
    const ix = Math.floor(fx);
    const iy = Math.floor(fy);
    if (ix < 0 || iy < 0 || ix >= tile.width - 1 || iy >= tile.height - 1) return null;
    const tx = fx - ix;
    const ty = fy - iy;
    const v00 = tile.data[iy * tile.width + ix];
    const v10 = tile.data[iy * tile.width + ix + 1];
    const v01 = tile.data[(iy + 1) * tile.width + ix];
    const v11 = tile.data[(iy + 1) * tile.width + ix + 1];
    const v0 = v00 * (1 - tx) + v10 * tx;
    const v1 = v01 * (1 - tx) + v11 * tx;
    return v0 * (1 - ty) + v1 * ty;
  };

  const sampleCopernicus = (lon, lat) => {
    // Seam blend right around 14.00°N if both tiles cover it
    if (lat >= 13.9995 && lat <= 14.0005) {
      const a = sampleTile(demS, lon, lat);
      const b = sampleTile(demN, lon, lat);
      if (a !== null && b !== null) {
        const t = (lat - 13.9995) / 0.001;
        return a * (1 - t) + b * t;
      }
      return a ?? b ?? 0;
    }
    if (lat < 14.0) {
      return sampleTile(demS, lon, lat) ?? sampleTile(demN, lon, lat) ?? 0;
    }
    return sampleTile(demN, lon, lat) ?? sampleTile(demS, lon, lat) ?? 0;
  };

  // Generate UTM Zone 51N regular heightmap (rows go from North/worldMaxN down to South/worldMinN)
  const demInt16 = new Int16Array(DEM_COLS * DEM_ROWS);
  let worldMinElev = Infinity, worldMaxElev = -Infinity;
  let munMinElev = Infinity, munMaxElev = -Infinity, munElevSum = 0, munElevCount = 0;

  // Store Float32 elevations for accurate barangay stats
  const demFloat = new Float32Array(DEM_COLS * DEM_ROWS);
  const stepE = (worldMaxE - worldMinE) / (DEM_COLS - 1);
  const stepN = (worldMaxN - worldMinN) / (DEM_ROWS - 1);

  for (let r = 0; r < DEM_ROWS; r++) {
    const north = worldMaxN - r * stepN; // row 0 = north edge (-Z)
    for (let c = 0; c < DEM_COLS; c++) {
      const east = worldMinE + c * stepE;
      const [lon, lat] = toWgs(east, north);
      const elev = sampleCopernicus(lon, lat);
      const cleanElev = Number.isFinite(elev) ? elev : 0;
      const idx = r * DEM_COLS + c;
      demFloat[idx] = cleanElev;
      // Store as decimeters (0.1m resolution) in Int16 (-3276.7m to +3276.7m)
      demInt16[idx] = Math.max(-32760, Math.min(32760, Math.round(cleanElev * 10)));
      if (cleanElev < worldMinElev) worldMinElev = cleanElev;
      if (cleanElev > worldMaxElev) worldMaxElev = cleanElev;
    }
  }

  fs.writeFileSync(path.join(OUT_DIR, 'dem_utm51n.bin'), Buffer.from(demInt16.buffer));
  console.log(`   ✓ Wrote dem_utm51n.bin (${DEM_COLS}x${DEM_ROWS}, ${(demInt16.byteLength / 1024).toFixed(1)} KB, cell=${stepE.toFixed(1)}m x ${stepN.toFixed(1)}m)`);
  console.log(`   World elevation range: ${worldMinElev.toFixed(1)} m to ${worldMaxElev.toFixed(1)} m`);

  // Sample exact elevation statistics inside every barangay polygon
  const getDemElevAtUtm = (e, n) => {
    const fc = (e - worldMinE) / stepE;
    const fr = (worldMaxN - n) / stepN;
    const ic = Math.max(0, Math.min(DEM_COLS - 2, Math.floor(fc)));
    const ir = Math.max(0, Math.min(DEM_ROWS - 2, Math.floor(fr)));
    const tc = Math.max(0, Math.min(1, fc - ic));
    const tr = Math.max(0, Math.min(1, fr - ir));
    const v00 = demFloat[ir * DEM_COLS + ic];
    const v10 = demFloat[ir * DEM_COLS + ic + 1];
    const v01 = demFloat[(ir + 1) * DEM_COLS + ic];
    const v11 = demFloat[(ir + 1) * DEM_COLS + ic + 1];
    return (v00 * (1 - tc) + v10 * tc) * (1 - tr) + (v01 * (1 - tc) + v11 * tc) * tr;
  };

  // Build barangay feature array with exact metrics
  console.log('3. Computing exact UTM Zone 51N & WGS 84 areas, bounds, and elevation stats for all 27 barangays...');
  let totalAreaPlanarM2 = 0;
  let totalAreaGeoM2 = 0;
  const barangays = [];

  for (const brgy of rawBrgys) {
    const p = brgy.properties;
    const ug = brgy.utmGeometry;
    const wg = brgy.wgsGeometry;

    let areaPlanar = 0;
    let areaGeo = 0;
    let perim = 0;
    let bMinE = Infinity, bMaxE = -Infinity, bMinN = Infinity, bMaxN = -Infinity;
    let bMinLon = Infinity, bMaxLon = -Infinity, bMinLat = Infinity, bMaxLat = -Infinity;
    let largestOuter = null;
    let largestOuterArea = -1;

    const uPolys = ug.type === 'Polygon' ? [ug.coordinates] : ug.coordinates;
    const wPolys = wg.type === 'Polygon' ? [wg.coordinates] : wg.coordinates;

    for (let pi = 0; pi < uPolys.length; pi++) {
      const uPoly = uPolys[pi];
      const wPoly = wPolys[pi];
      const outerA = Math.abs(ringAreaPlanar(uPoly[0]));
      areaPlanar += outerA;
      areaGeo += ringAreaGeodesic(wPoly[0]);
      perim += ringPerimeter(uPoly[0]);
      if (outerA > largestOuterArea) {
        largestOuterArea = outerA;
        largestOuter = uPoly[0];
      }
      for (let h = 1; h < uPoly.length; h++) {
        areaPlanar -= Math.abs(ringAreaPlanar(uPoly[h]));
        areaGeo -= ringAreaGeodesic(wPoly[h]);
        perim += ringPerimeter(uPoly[h]);
      }
      for (const ring of uPoly) {
        for (const [e, n] of ring) {
          if (e < bMinE) bMinE = e;
          if (e > bMaxE) bMaxE = e;
          if (n < bMinN) bMinN = n;
          if (n > bMaxN) bMaxN = n;
        }
      }
      for (const ring of wPoly) {
        for (const [lon, lat] of ring) {
          if (lon < bMinLon) bMinLon = lon;
          if (lon > bMaxLon) bMaxLon = lon;
          if (lat < bMinLat) bMinLat = lat;
          if (lat > bMaxLat) bMaxLat = lat;
        }
      }
    }

    totalAreaPlanarM2 += areaPlanar;
    totalAreaGeoM2 += areaGeo;

    // Sample DEM elevation inside polygon bbox
    let eMin = Infinity, eMax = -Infinity, eSum = 0, eCnt = 0;
    const c0 = Math.max(0, Math.floor((bMinE - worldMinE) / stepE));
    const c1 = Math.min(DEM_COLS - 1, Math.ceil((bMaxE - worldMinE) / stepE));
    const r0 = Math.max(0, Math.floor((worldMaxN - bMaxN) / stepN));
    const r1 = Math.min(DEM_ROWS - 1, Math.ceil((worldMaxN - bMinN) / stepN));
    for (let r = r0; r <= r1; r++) {
      const north = worldMaxN - r * stepN;
      for (let c = c0; c <= c1; c++) {
        const east = worldMinE + c * stepE;
        if (pointInMultiOrPoly(east, north, ug)) {
          const elev = demFloat[r * DEM_COLS + c];
          if (elev < eMin) eMin = elev;
          if (elev > eMax) eMax = elev;
          eSum += elev;
          eCnt++;
          if (elev < munMinElev) munMinElev = elev;
          if (elev > munMaxElev) munMaxElev = elev;
          munElevSum += elev;
          munElevCount++;
        }
      }
    }
    // Fallback for tiny Poblacion barangays smaller than 1 grid cell
    const [centE, centN] = ringCentroid(largestOuter);
    if (eCnt === 0) {
      const ce = getDemElevAtUtm(centE, centN);
      eMin = eMax = ce;
      eSum = ce;
      eCnt = 1;
    }

    const [centLon, centLat] = toWgs(centE, centN);
    const [centWX, centWZ] = toLocal(centE, centN);

    // Convert polygon rings to local world coordinates (rounded to 0.1m precision — exact cartographic fidelity!)
    const localPolys = uPolys.map((poly) =>
      poly.map((ring) =>
        ring.map(([e, n]) => {
          const [wx, wz] = toLocal(e, n);
          return [Math.round(wx * 10) / 10, Math.round(wz * 10) / 10];
        }),
      ),
    );

    const [lMinX, lMinZ] = toLocal(bMinE, bMaxN);
    const [lMaxX, lMaxZ] = toLocal(bMaxE, bMinN);

    barangays.push({
      id: p.psgc_10d,
      psgc10d: p.psgc_10d,
      brgyCode: p.brgy_code,
      name: p.brgy_name,
      areaKm2Utm: Number((areaPlanar / 1e6).toFixed(4)),
      areaKm2Geo: Number((areaGeo / 1e6).toFixed(4)),
      perimeterKm: Number((perim / 1000).toFixed(3)),
      centroidWgs: [Number(centLon.toFixed(6)), Number(centLat.toFixed(6))],
      centroidUtm: [Number(centE.toFixed(1)), Number(centN.toFixed(1))],
      centroidXZ: [Number(centWX.toFixed(1)), Number(centWZ.toFixed(1))],
      boundsWgs: {
        west: Number(bMinLon.toFixed(6)),
        south: Number(bMinLat.toFixed(6)),
        east: Number(bMaxLon.toFixed(6)),
        north: Number(bMaxLat.toFixed(6)),
      },
      boundsUtm: {
        minE: Number(bMinE.toFixed(1)),
        minN: Number(bMinN.toFixed(1)),
        maxE: Number(bMaxE.toFixed(1)),
        maxN: Number(bMaxN.toFixed(1)),
      },
      boundsXZ: {
        minX: Number(lMinX.toFixed(1)),
        minZ: Number(lMinZ.toFixed(1)),
        maxX: Number(lMaxX.toFixed(1)),
        maxZ: Number(lMaxZ.toFixed(1)),
      },
      elevation: {
        min: Number(eMin.toFixed(1)),
        max: Number(eMax.toFixed(1)),
        mean: Number((eSum / eCnt).toFixed(1)),
        sampleCount: eCnt,
      },
      polygonsXZ: localPolys,
      isProvisional: true, // PSA notes these are indicative 2015 census boundaries
    });
  }

  barangays.sort((a, b) => a.name.localeCompare(b.name));

  // Extract outer municipal boundary by canceling shared interior edges
  const outerChains = extractOuterMunicipalEdges(rawBrgys).map((chain) =>
    chain.map(([e, n]) => {
      const [wx, wz] = toLocal(e, n);
      return [Math.round(wx * 10) / 10, Math.round(wz * 10) / 10];
    }),
  );

  console.log(`   ✓ Total calculated area (UTM 51N planar): ${(totalAreaPlanarM2 / 1e6).toFixed(3)} km²`);
  console.log(`   ✓ Total calculated area (WGS 84 geodesic): ${(totalAreaGeoM2 / 1e6).toFixed(3)} km²`);
  console.log(`   ✓ Pagbilao elevation: min=${munMinElev.toFixed(1)} m, max=${munMaxElev.toFixed(1)} m, mean=${(munElevSum / munElevCount).toFixed(1)} m`);
  console.log(`   ✓ Municipal outer boundary chains: ${outerChains.length}`);

  // Verify Silangang Malicboy vs Bantigue ground-truth elevation
  const silangan = barangays.find((b) => b.name.toLowerCase().includes('silangan'));
  const bantigue = barangays.find((b) => b.name.toLowerCase().includes('bantigue'));
  console.log(`   Check — Silangan Malicboy: min=${silangan?.elevation.min}m, max=${silangan?.elevation.max}m, mean=${silangan?.elevation.mean}m`);
  console.log(`   Check — Bantigue: min=${bantigue?.elevation.min}m, max=${bantigue?.elevation.max}m, mean=${bantigue?.elevation.mean}m`);

  // 4. Fetch neighboring municipalities from PSA for surrounding boundary context
  console.log('4. Fetching neighboring municipality outlines from PSA...');
  const neighUrl =
    "https://portal.georisk.gov.ph/arcgis/rest/services/PSA/Barangay/MapServer/4/query?" +
    "where=UPPER(city_name)%3C%3E'PAGBILAO'" +
    `&geometry=${WORLD_WGS_BBOX.west},${WORLD_WGS_BBOX.south},${WORLD_WGS_BBOX.east},${WORLD_WGS_BBOX.north}` +
    "&geometryType=esriGeometryEnvelope&inSR=4326&spatialRel=esriSpatialRelIntersects" +
    "&outFields=city_name,prov_name,city_code&outSR=4326&returnGeometry=true&f=geojson";
  let neighbors = [];
  try {
    const neighGeo = await fetchJson(neighUrl);
    neighbors = extractNeighborBoundaries(neighGeo.features || [], toLocal);
    console.log(`   ✓ Built ${neighbors.length} neighboring municipality outlines: ${neighbors.map((n) => n.name).join(', ')}`);
  } catch (err) {
    console.warn('   ! Neighboring municipalities fetch warning:', err.message);
  }

  // 5. Fetch real OpenStreetMap waterways, coastlines, bays, islands & major roads
  console.log('5. Fetching real OpenStreetMap waterways, coastline, bays & reference roads...');
  const overpassBbox = `${WORLD_WGS_BBOX.south},${WORLD_WGS_BBOX.west},${WORLD_WGS_BBOX.north},${WORLD_WGS_BBOX.east}`;
  const overpassQuery = `[out:json][timeout:60];
(
  way["waterway"~"river|stream|canal|drain|tidal_channel"](${overpassBbox});
  way["natural"="coastline"](${overpassBbox});
  way["natural"="water"](${overpassBbox});
  node["natural"="bay"](${overpassBbox});
  node["place"~"island|islet"](${overpassBbox});
  way["place"~"island|islet"](${overpassBbox});
  way["highway"~"trunk|primary|secondary"](${overpassBbox});
);
out geom;`;

  let waterways = [];
  let coastlines = [];
  let waterPolygons = [];
  let roads = [];
  let geoLabels = [];

  try {
    const osmRes = await fetch('https://overpass-api.de/api/interpreter', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'User-Agent': 'PagbilaoGeoExplorer/1.0',
      },
      body: `data=${encodeURIComponent(overpassQuery)}`,
    });
    if (!osmRes.ok) throw new Error(`Overpass HTTP ${osmRes.status}`);
    const osmData = await osmRes.json();
    console.log(`   ✓ Received ${osmData.elements?.length || 0} OSM elements.`);

    const namedWaterwaySet = new Set();
    for (const el of osmData.elements || []) {
      const tags = el.tags || {};
      if (el.type === 'way' && el.geometry && el.geometry.length >= 2) {
        const ptsXZ = el.geometry.map((pt) => {
          const [e, n] = toUtm(pt.lon, pt.lat);
          const [wx, wz] = toLocal(e, n);
          return [Math.round(wx * 10) / 10, Math.round(wz * 10) / 10];
        });

        if (tags.waterway) {
          waterways.push({
            id: el.id,
            name: tags.name || '',
            kind: tags.waterway,
            ptsXZ,
          });
          if (tags.name) namedWaterwaySet.add(tags.name);
        } else if (tags.natural === 'coastline') {
          coastlines.push({
            id: el.id,
            ptsXZ,
          });
        } else if (tags.natural === 'water') {
          const first = ptsXZ[0], last = ptsXZ[ptsXZ.length - 1];
          const isClosed = Math.hypot(first[0] - last[0], first[1] - last[1]) < 5;
          if (isClosed && ptsXZ.length >= 4) {
            waterPolygons.push({
              id: el.id,
              name: tags.name || '',
              kind: tags.water || 'water',
              ptsXZ,
            });
          }
        } else if (tags.highway) {
          roads.push({
            id: el.id,
            name: tags.name || tags.ref || '',
            kind: tags.highway,
            ptsXZ,
          });
        } else if (tags.place === 'island' || tags.place === 'islet') {
          if (tags.name) {
            let sx = 0, sz = 0;
            for (const [wx, wz] of ptsXZ) { sx += wx; sz += wz; }
            geoLabels.push({
              name: tags.name,
              kind: tags.place,
              xz: [Math.round(sx / ptsXZ.length), Math.round(sz / ptsXZ.length)],
            });
          }
        }
      } else if (el.type === 'node' && el.tags?.name) {
        const [e, n] = toUtm(el.lon, el.lat);
        const [wx, wz] = toLocal(e, n);
        geoLabels.push({
          name: el.tags.name,
          kind: el.tags.natural === 'bay' ? 'bay' : el.tags.place || 'feature',
          xz: [Math.round(wx), Math.round(wz)],
        });
      }
    }

    console.log(`   ✓ Waterways: ${waterways.length} (${[...namedWaterwaySet].slice(0, 15).join(', ')})`);
    console.log(`   ✓ Coastline ways: ${coastlines.length}, Water polygons: ${waterPolygons.length}, Road overlay ways: ${roads.length}`);
    console.log(`   ✓ Geographic labels (bays/islands): ${geoLabels.map((l) => `${l.name} (${l.kind})`).join(', ')}`);
  } catch (err) {
    console.warn('   ! Overpass fetch error:', err.message);
  }

  // Write final structured data bundles into /public/data/
  const [worldMinWX, worldMinWZ] = toLocal(worldMinE, worldMaxN);
  const [worldMaxWX, worldMaxWZ] = toLocal(worldMaxE, worldMinN);
  const [munMinWX, munMinWZ] = toLocal(munMinE, munMaxN);
  const [munMaxWX, munMaxWZ] = toLocal(munMaxE, munMinN);

  const meta = {
    project: 'Pagbilao Geographic Explorer',
    build: '001 — Real-World Map Only',
    municipality: 'Pagbilao, Quezon, Philippines',
    psgcMunicipalityCode: '0405630000',
    referenceCenterWgs: [121.7271, 13.97],
    crs: {
      geographic: 'WGS 84 (EPSG:4326)',
      projected: 'WGS 84 / UTM Zone 51N (EPSG:32651)',
      horizontalUnits: 'meters (1 world unit = 1 real-world meter)',
      verticalUnits: 'meters above EGM2008 geoid / sea level',
      verticalExaggerationDefault: 1.0,
      originUtm: { easting: Number(originE.toFixed(2)), northing: Number(originN.toFixed(2)) },
      originWgs: (() => {
        const [lon, lat] = toWgs(originE, originN);
        return { lon: Number(lon.toFixed(6)), lat: Number(lat.toFixed(6)) };
      })(),
      axisConvention: '+X = East, -Z = North (+Z = South), +Y = Elevation (meters)',
    },
    worldExtent: {
      wgs: WORLD_WGS_BBOX,
      utm: { minE: worldMinE, minN: worldMinN, maxE: worldMaxE, maxN: worldMaxN },
      localXZ: { minX: worldMinWX, minZ: worldMinWZ, maxX: worldMaxWX, maxZ: worldMaxWZ },
      widthM: Number(worldWidthM.toFixed(1)),
      heightM: Number(worldHeightM.toFixed(1)),
    },
    municipalBounds: {
      wgs: { west: munMinLon, south: munMinLat, east: munMaxLon, north: munMaxLat },
      utm: { minE: munMinE, minN: munMinN, maxE: munMaxE, maxN: munMaxN },
      localXZ: { minX: munMinWX, minZ: munMinWZ, maxX: munMaxWX, maxZ: munMaxWZ },
      widthM: Number(munWidthM.toFixed(1)),
      heightM: Number(munHeightM.toFixed(1)),
      boundingBoxAreaKm2: Number(((munWidthM * munHeightM) / 1e6).toFixed(2)),
    },
    dem: {
      file: '/data/dem_utm51n.bin',
      encoding: 'Int16 little-endian, decimeters (value / 10 = meters)',
      cols: DEM_COLS,
      rows: DEM_ROWS,
      cellSizeEW: Number(stepE.toFixed(2)),
      cellSizeNS: Number(stepN.toFixed(2)),
      worldMinElev: Number(worldMinElev.toFixed(1)),
      worldMaxElev: Number(worldMaxElev.toFixed(1)),
      municipalMinElev: Number(munMinElev.toFixed(1)),
      municipalMaxElev: Number(munMaxElev.toFixed(1)),
      municipalMeanElev: Number((munElevSum / munElevCount).toFixed(1)),
    },
    validation: {
      barangayCount: barangays.length,
      expectedBarangayCount: 27,
      calculatedAreaKm2Utm: Number((totalAreaPlanarM2 / 1e6).toFixed(3)),
      calculatedAreaKm2Geo: Number((totalAreaGeoM2 / 1e6).toFixed(3)),
      officialPublishedAreaKm2: 177.6,
      alternateReferenceAreaKm2: 170.96,
      areaDiscrepancyNotes:
        'Calculated directly from the 27 PSA 2015-census barangay polygons without scaling. Differences versus 177.60 km² (official municipal figure) and 170.96 km² (secondary references) stem from indicative barangay boundary precision, treatment of mangrove/fishpond/tidal flats and Pagbilao Grande Island coastal extents, and minor cadastral boundary disputes with adjacent municipalities.',
      waterwayCount: waterways.length,
      coastlineCount: coastlines.length,
      waterPolygonCount: waterPolygons.length,
      roadOverlayCount: roads.length,
      namedRiversFound: [...new Set(waterways.map((w) => w.name).filter(Boolean))].sort(),
      generatedAt: new Date().toISOString(),
    },
    datasets: [
      {
        name: 'PSA Barangay Boundaries (via GeoRiskPH)',
        source: 'Philippine Statistics Authority (PSA) / portal.georisk.gov.ph/arcgis/rest/services/PSA/Barangay/MapServer/4',
        date: 'June 2016 (2015 Census PSGC)',
        resolution: 'Indicative vector polygon boundaries',
        crs: 'WGS 84 (EPSG:4326) -> EPSG:32651',
        limitations: 'Indicative census boundaries, not legally surveyed cadastral boundaries; coastal shorelines and barangay dividers may differ slightly from LGU/NAMRIA cadastral maps.',
      },
      {
        name: 'Copernicus DEM GLO-30 (DGED)',
        source: 'European Space Agency / AWS Open Data (copernicus-dem-30m.s3.amazonaws.com: N13_00_E121_00, N14_00_E121_00)',
        date: '2021 Release (TanDEM-X 2011–2015 acquisitions)',
        resolution: '1 arc-second (~30 m native), resampled onto 513×513 UTM 51N grid (~59 m spacing)',
        crs: 'WGS 84 / EGM2008 vertical datum',
        limitations: 'Digital Surface Model (DSM), so dense forest canopy and coastal structures add small positive height offsets relative to bare earth. Bathymetry over Pagbilao Bay is unmeasured (flat sea surface ≈ 0 m).',
      },
      {
        name: 'OpenStreetMap Waterways, Coastline & Road Overlays',
        source: 'OpenStreetMap contributors via Overpass API (ODbL)',
        date: 'Live extract at build time',
        resolution: 'Crowd-mapped vector geometry',
        crs: 'WGS 84 (EPSG:4326) -> EPSG:32651',
        limitations: 'Some minor creeks/tributaries and formal river names may be incomplete or missing local aliases; no river depth or bathymetry is included.',
      },
      {
        name: 'Esri World Imagery (Satellite Reference Layer)',
        source: 'Esri, Maxar, Earthstar Geographics, and the GIS User Community (server.arcgisonline.com)',
        date: 'Rolling composite imagery',
        resolution: 'Sub-meter to 1 m zoom tiles (composited dynamically in viewer)',
        crs: 'Web Mercator (EPSG:3857) reprojected to UTM 51N mesh UVs',
        limitations: 'Requires network access to stream tiles; slight cloud cover or acquisition date variation may occur across Quezon province.',
      },
    ],
  };

  fs.writeFileSync(path.join(OUT_DIR, 'meta.json'), JSON.stringify(meta));
  fs.writeFileSync(
    path.join(OUT_DIR, 'boundaries.json'),
    JSON.stringify({
      municipalOuterChainsXZ: outerChains,
      barangays,
      neighbors,
    }),
  );
  fs.writeFileSync(
    path.join(OUT_DIR, 'hydrography.json'),
    JSON.stringify({
      waterways,
      coastlines,
      waterPolygons,
      roads,
      geoLabels,
    }),
  );

  const sizes = ['meta.json', 'boundaries.json', 'hydrography.json', 'dem_utm51n.bin'].map((f) => {
    const st = fs.statSync(path.join(OUT_DIR, f));
    return `${f}: ${(st.size / 1024).toFixed(1)} KB`;
  });
  console.log('\n✅ Real-world Pagbilao GIS data package written:');
  for (const s of sizes) console.log('   ' + s);
}

main().catch((err) => {
  console.error('❌ Pipeline failed:', err);
  process.exit(1);
});
