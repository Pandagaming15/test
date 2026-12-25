import fs from 'node:fs';
import path from 'node:path';
import proj4 from 'proj4';

const ROOT = process.cwd();
const OUT_DIR = path.join(ROOT, 'public/data/pagbilao');
const meta = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/data/meta.json'), 'utf8'));
const boundaries = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/data/boundaries.json'), 'utf8'));

const UTM51N = '+proj=utm +zone=51 +datum=WGS84 +units=m +no_defs +type=crs';
const ORIGIN_E = meta.crs.originUtm.easting;
const ORIGIN_N = meta.crs.originUtm.northing;
const CHUNK_M = 500;

function wgsToXZ(lon, lat) {
  const [e, n] = proj4('EPSG:4326', UTM51N, [lon, lat]);
  return [
    Math.round((e - ORIGIN_E) * 100) / 100,
    Math.round(-(n - ORIGIN_N) * 100) / 100,
  ];
}

function pointInRing(px, pz, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0], zi = ring[i][1];
    const xj = ring[j][0], zj = ring[j][1];
    const intersect = (zi > pz) !== (zj > pz) && px < ((xj - xi) * (pz - zi)) / (zj - zi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function findBarangayAt(x, z) {
  for (const b of boundaries.barangays) {
    const bx = b.boundsXZ;
    if (x < bx.minX || x > bx.maxX || z < bx.minZ || z > bx.maxZ) continue;
    for (const poly of b.polygonsXZ) {
      if (!poly || !poly.length) continue;
      if (pointInRing(x, z, poly[0])) {
        let inHole = false;
        for (let h = 1; h < poly.length; h++) {
          if (pointInRing(x, z, poly[h])) { inHole = true; break; }
        }
        if (!inHole) return b.name;
      }
    }
  }
  return null;
}

function readJsonSafe(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch { return { elements: [] }; }
}

const rawParks = readJsonSafe('/tmp/p4_parks.json').elements || [];
const rawWoods = readJsonSafe('/tmp/p4_woods.json').elements || [];
const rawHistoric = readJsonSafe('/tmp/p3_sources/osm_landuse_historic.json').elements || [];

const parks = [];
const seenIds = new Set();

// 1. Restore OFFICIAL Pagbilao Municipal Park / Plaza (Dakilang Kawal Monument)
// Located directly between Pagbilao Municipal Hall (13.97124, 121.68648) & St. Catherine of Alexandria Parish (13.97242, 121.68638)
// Missing previously because OSM mapped the civic block under landuse=commercial without a leisure=park polygon.
const plazaCenterXZ = wgsToXZ(121.68652, 13.97182);
const plazaW = 48; // meters E-W (between Bonifacio St / civic edge)
const plazaD = 42; // meters N-S (between Municipal Hall & St. Catherine Church)
parks.push({
  id: 'park_pagbilao_municipal_plaza',
  osmId: 0,
  name: 'Pagbilao Municipal Park & Plaza',
  kind: 'municipal_plaza',
  barangay: findBarangayAt(plazaCenterXZ[0], plazaCenterXZ[1]) || 'Barangay 5 Santa Catalina (Pob.)',
  centerXZ: plazaCenterXZ,
  wgs: [13.97182, 121.68652],
  chunkKey: `${Math.floor(plazaCenterXZ[0] / CHUNK_M)}_${Math.floor(plazaCenterXZ[1] / CHUNK_M)}`,
  hasMonument: true,
  monumentName: 'Dakilang Kawal Monument',
  confidence: 'supported',
  source: 'Official Pagbilao Tourism Portal (Immovable.html) + civic courtyard between OSM way/910034071 & way/682196772',
  notes: 'Restored central town park & plaza missing from OSM leisure=park tags; footprint estimated between Municipal Building and St. Catherine Parish.',
  polygonXZ: [
    [plazaCenterXZ[0] - plazaW * 0.5, plazaCenterXZ[1] - plazaD * 0.5],
    [plazaCenterXZ[0] + plazaW * 0.5, plazaCenterXZ[1] - plazaD * 0.5],
    [plazaCenterXZ[0] + plazaW * 0.5, plazaCenterXZ[1] + plazaD * 0.5],
    [plazaCenterXZ[0] - plazaW * 0.5, plazaCenterXZ[1] + plazaD * 0.5],
  ],
});

// 2. Import ALL real OSM parks, gardens, playgrounds, and community pitches strictly inside Pagbilao
for (const e of [...rawParks, ...rawHistoric]) {
  if (e.type !== 'way' || !e.geometry || e.geometry.length < 3) continue;
  if (seenIds.has(e.id)) continue;
  const t = e.tags || {};
  const leisure = t.leisure || '';
  if (!['park', 'garden', 'playground', 'pitch', 'recreation_ground'].includes(leisure)) continue;
  // Skip cockpit arena (it's a building, not a park)
  if ((t.name || '').toLowerCase().includes('cockpit')) continue;

  const pts = e.geometry.map((p) => wgsToXZ(p.lon, p.lat));
  if (pts.length >= 2 && Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]) < 0.05) {
    pts.pop();
  }
  if (pts.length < 3) continue;

  const cx = Math.round((pts.reduce((a, p) => a + p[0], 0) / pts.length) * 100) / 100;
  const cz = Math.round((pts.reduce((a, p) => a + p[1], 0) / pts.length) * 100) / 100;
  const brgy = findBarangayAt(cx, cz);
  if (!brgy) continue;
  seenIds.add(e.id);

  const avgLat = Math.round((e.geometry.reduce((a, p) => a + p.lat, 0) / e.geometry.length) * 1e6) / 1e6;
  const avgLon = Math.round((e.geometry.reduce((a, p) => a + p.lon, 0) / e.geometry.length) * 1e6) / 1e6;

  parks.push({
    id: `park_osm_${e.id}`,
    osmId: e.id,
    name: t.name || (leisure === 'pitch' ? 'Barangay Sports Court' : 'Neighborhood Park'),
    kind: leisure === 'pitch' ? 'sports_court' : 'park',
    barangay: brgy,
    centerXZ: [cx, cz],
    wgs: [avgLat, avgLon],
    chunkKey: `${Math.floor(cx / CHUNK_M)}_${Math.floor(cz / CHUNK_M)}`,
    hasMonument: false,
    monumentName: null,
    confidence: 'verified',
    source: `OpenStreetMap way/${e.id} (leisure=${leisure})`,
    notes: t.opening_hours ? `Opening hours: ${t.opening_hours}` : `Verified OSM ${leisure} area.`,
    polygonXZ: pts,
  });
}

// 3. Export OSM natural=wood polygons inside Pagbilao for dense forest seeding
const woods = [];
for (const e of rawWoods) {
  if (e.type !== 'way' || !e.geometry || e.geometry.length < 3) continue;
  const pts = e.geometry.map((p) => wgsToXZ(p.lon, p.lat));
  const cx = pts.reduce((a, p) => a + p[0], 0) / pts.length;
  const cz = pts.reduce((a, p) => a + p[1], 0) / pts.length;
  if (!findBarangayAt(cx, cz)) continue;
  woods.push({ id: `wood_${e.id}`, polygonXZ: pts });
}

fs.writeFileSync(path.join(OUT_DIR, 'parks.json'), JSON.stringify(parks, null, 2));
fs.writeFileSync(path.join(OUT_DIR, 'woods.json'), JSON.stringify(woods));
console.log('=== PHASE 004 PARKS & WOODS EXPORTED ===');
console.log('Parks inside Pagbilao:', parks.length);
for (const p of parks) console.log(' -', p.name, `(${p.kind})`, p.barangay, `[${p.confidence}]`);
console.log('OSM wood polygons inside Pagbilao:', woods.length);
