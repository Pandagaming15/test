/**
 * Phase 002 — Real-World OpenStreetMap Buildings, Landmarks & Roads Pipeline
 * Project: Pagbilao Open-World Game
 *
 * Strictly uses the exact same WGS 84 / UTM Zone 51N (EPSG:32651) origin and
 * 27 PSA barangay polygons from Phase 001 (/public/data/meta.json & boundaries.json).
 * Zero fabricated buildings, names, or landmarks.
 */

import fs from 'fs';
import path from 'path';
import proj4 from 'proj4';

const DATA_DIR = path.resolve(process.cwd(), 'public', 'data');
const OUT_DIR = path.resolve(DATA_DIR, 'pagbilao');
fs.mkdirSync(OUT_DIR, { recursive: true });

const meta = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'meta.json'), 'utf8'));
const boundaries = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'boundaries.json'), 'utf8'));

const UTM51N = '+proj=utm +zone=51 +datum=WGS84 +units=m +no_defs +type=crs';
proj4.defs('EPSG:32651', UTM51N);
const toUtm = (lon, lat) => proj4('EPSG:4326', 'EPSG:32651', [lon, lat]);
const toLocal = (lon, lat) => {
  const [e, n] = toUtm(lon, lat);
  return [
    Math.round((e - meta.crs.originUtm.easting) * 100) / 100,
    Math.round(-(n - meta.crs.originUtm.northing) * 100) / 100,
  ];
};

// Geographic chunk size: 500m x 500m real-world chunks
const CHUNK_SIZE_M = 500;
const chunkKeyOf = (x, z) => `${Math.floor(x / CHUNK_SIZE_M)}_${Math.floor(z / CHUNK_SIZE_M)}`;

// Exact point-in-polygon against the 27 PSA barangays
function pointInRing(x, z, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0], zi = ring[i][1];
    const xj = ring[j][0], zj = ring[j][1];
    const intersect = zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function findBarangay(x, z) {
  for (const b of boundaries.barangays) {
    const bx = b.boundsXZ;
    if (x < bx.minX || x > bx.maxX || z < bx.minZ || z > bx.maxZ) continue;
    for (const poly of b.polygonsXZ) {
      if (!pointInRing(x, z, poly[0])) continue;
      let hole = false;
      for (let h = 1; h < poly.length; h++) {
        if (pointInRing(x, z, poly[h])) { hole = true; break; }
      }
      if (!hole) return b;
    }
  }
  return null;
}

function polygonAreaAndCentroid(pts) {
  let a = 0, cx = 0, cz = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const [x0, z0] = pts[i];
    const [x1, z1] = pts[i + 1];
    const f = x0 * z1 - x1 * z0;
    a += f;
    cx += (x0 + x1) * f;
    cz += (z0 + z1) * f;
  }
  a *= 0.5;
  if (Math.abs(a) < 0.1) {
    const sx = pts.reduce((s, p) => s + p[0], 0);
    const sz = pts.reduce((s, p) => s + p[1], 0);
    return { area: Math.abs(a), cx: sx / pts.length, cz: sz / pts.length };
  }
  return { area: Math.abs(a), cx: cx / (6 * a), cz: cz / (6 * a) };
}

function longestEdgeAngle(pts) {
  let bestLen = -1;
  let angle = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const dx = pts[i + 1][0] - pts[i][0];
    const dz = pts[i + 1][1] - pts[i][1];
    const l = dx * dx + dz * dz;
    if (l > bestLen) {
      bestLen = l;
      angle = Math.atan2(dz, dx);
    }
  }
  return Math.round(angle * 1000) / 1000;
}

function classifyBuilding(tags) {
  const b = (tags.building || '').toLowerCase();
  const a = (tags.amenity || '').toLowerCase();
  const s = (tags.shop || '').toLowerCase();
  const name = (tags.name || '').toLowerCase();

  if (a === 'townhall' || b === 'government' || b === 'civic' || a === 'police' || a === 'fire_station' || name.includes('municipal hall') || name.includes('barangay hall')) return 'government';
  if (a === 'place_of_worship' || b === 'church' || b === 'chapel' || b === 'cathedral' || b === 'mosque' || tags.religion) return 'church';
  if (a === 'school' || a === 'college' || a === 'university' || a === 'kindergarten' || b === 'school' || b === 'university' || name.includes('elementary school') || name.includes('high school')) return 'school';
  if (a === 'hospital' || a === 'clinic' || a === 'library' || a === 'community_centre' || a === 'marketplace' || a === 'bus_station' || b === 'public' || b === 'hospital') return 'public';
  if (b === 'industrial' || b === 'warehouse' || b === 'hangar' || b === 'factory' || tags.man_made === 'works' || tags.power === 'plant' || name.includes('power plant') || name.includes('warehouse')) return 'industrial';
  if (b === 'apartments' || b === 'dormitory') return 'apartment';
  if (s || b === 'retail' || b === 'kiosk' || name.includes('store') || name.includes('mart') || name.includes('bakery') || name.includes('pharmacy')) return 'store';
  if (b === 'commercial' || b === 'office' || b === 'hotel' || a === 'bank' || a === 'restaurant' || a === 'cafe' || a === 'fuel') return 'commercial';
  if (b === 'house' || b === 'residential' || b === 'detached' || b === 'bungalow' || b === 'terrace' || b === 'hut' || b === 'yes') return 'residential';
  return 'other';
}

function estimateHeight(tags, category, areaM2) {
  if (tags.height) {
    const parsed = parseFloat(String(tags.height).replace(/[^0-9.]/g, ''));
    if (Number.isFinite(parsed) && parsed >= 2 && parsed <= 120) {
      return { heightM: Math.round(parsed * 10) / 10, source: 'osm_height', levels: Math.max(1, Math.round(parsed / 3.2)) };
    }
  }
  if (tags['building:levels']) {
    const lv = parseFloat(String(tags['building:levels']).replace(/[^0-9.]/g, ''));
    if (Number.isFinite(lv) && lv >= 1 && lv <= 30) {
      return { heightM: Math.round(lv * 3.2 * 10) / 10, source: 'osm_levels', levels: Math.round(lv) };
    }
  }
  // Plausible Philippine municipal height estimates based on category & footprint area
  let base = 4.2;
  let levels = 1;
  switch (category) {
    case 'church': base = 11.5; levels = 2; break;
    case 'government': base = 8.4; levels = 2; break;
    case 'school': base = 7.2; levels = 2; break;
    case 'public': base = 7.4; levels = 2; break;
    case 'industrial': base = areaM2 > 600 ? 11.0 : 7.8; levels = 1; break;
    case 'apartment': base = 9.8; levels = 3; break;
    case 'commercial': base = areaM2 > 220 ? 7.6 : 5.8; levels = areaM2 > 220 ? 2 : 1; break;
    case 'store': base = 4.0; levels = 1; break;
    case 'residential':
      base = areaM2 > 140 ? 6.4 : areaM2 > 65 ? 4.4 : 3.6;
      levels = areaM2 > 140 ? 2 : 1;
      break;
    default: base = 4.5; levels = 1;
  }
  return { heightM: base, source: 'estimated', levels };
}

function chooseRoofShape(tags, category, areaM2, seed) {
  const rs = (tags['roof:shape'] || '').toLowerCase();
  if (rs === 'flat' || rs === 'gabled' || rs === 'hipped' || rs === 'skillion') {
    return rs === 'gabled' ? 'gable' : rs === 'hipped' ? 'hip' : rs === 'skillion' ? 'shed' : 'flat';
  }
  if (category === 'industrial' || category === 'commercial') return seed % 3 === 0 ? 'gable' : 'flat';
  if (category === 'apartment' || category === 'government') return seed % 2 === 0 ? 'flat' : 'hip';
  if (category === 'church') return 'gable';
  if (category === 'school') return 'gable';
  if (category === 'store') return 'shed';
  if (areaM2 > 120) return seed % 2 === 0 ? 'hip' : 'gable';
  return seed % 3 === 0 ? 'hip' : 'gable';
}

function estimateRoadWidth(tags, highway) {
  if (tags.width) {
    const w = parseFloat(String(tags.width).replace(/[^0-9.]/g, ''));
    if (Number.isFinite(w) && w >= 2 && w <= 40) return { widthM: Math.round(w * 10) / 10, source: 'osm_width' };
  }
  if (tags.lanes) {
    const l = parseFloat(String(tags.lanes));
    if (Number.isFinite(l) && l >= 1 && l <= 8) return { widthM: Math.round(l * 3.35 * 10) / 10, source: 'osm_lanes' };
  }
  // Standard Philippine municipal/national road width estimates
  const map = {
    trunk: 12.0,
    primary: 10.5,
    secondary: 8.5,
    tertiary: 7.2,
    unclassified: 6.0,
    residential: 5.5,
    living_street: 4.5,
    service: 3.8,
  };
  return { widthM: map[highway] || 5.0, source: 'estimated' };
}

async function overpassPost(query, retries = 2) {
  const endpoints = [
    'https://overpass-api.de/api/interpreter',
    'https://overpass.kumi.systems/api/interpreter',
  ];
  for (let attempt = 0; attempt <= retries; attempt++) {
    const url = endpoints[attempt % endpoints.length];
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'User-Agent': 'PagbilaoOpenWorld/0.2',
        },
        body: `data=${encodeURIComponent(query)}`,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (err) {
      if (attempt === retries) throw err;
      console.warn(`   Retry ${attempt + 1} (${url}): ${err.message}`);
      await new Promise((r) => setTimeout(r, 1500));
    }
  }
}

async function main() {
  // 1. Read real OSM Landmarks & Notable Named Places across ALL of Pagbilao
  console.log('1. Processing real OSM landmarks & POIs across Pagbilao...');
  const lmData = JSON.parse(fs.readFileSync('/tmp/p2_landmarks.json', 'utf8'));
  const landmarks = [];
  const seenLmNames = new Set();

  for (const el of lmData.elements || []) {
    const tags = el.tags || {};
    const name = tags.name || tags['name:en'] || '';
    let lon, lat, footprintXZ = null;

    if (el.type === 'node') {
      lon = el.lon;
      lat = el.lat;
    } else if (el.type === 'way' && el.geometry && el.geometry.length >= 2) {
      const pts = el.geometry.map((g) => [g.lon, g.lat]);
      lon = pts.reduce((s, p) => s + p[0], 0) / pts.length;
      lat = pts.reduce((s, p) => s + p[1], 0) / pts.length;
      const first = pts[0], last = pts[pts.length - 1];
      if (Math.hypot(first[0] - last[0], first[1] - last[1]) < 0.0001 && pts.length >= 4) {
        footprintXZ = pts.map(([lo, la]) => toLocal(lo, la));
      }
    } else if (el.center) {
      lon = el.center.lon;
      lat = el.center.lat;
    } else continue;

    const [wx, wz] = toLocal(lon, lat);
    const brgy = findBarangay(wx, wz);
    if (!brgy) continue; // Strictly inside Pagbilao's 27 PSA barangays!

    // Skip duplicate unnamed generic POIs
    let category = 'other';
    if (tags.amenity === 'townhall' || tags.amenity === 'police' || tags.amenity === 'fire_station') category = 'government';
    else if (tags.amenity === 'place_of_worship') category = 'church';
    else if (['school', 'college', 'university'].includes(tags.amenity)) category = 'school';
    else if (['hospital', 'clinic'].includes(tags.amenity)) category = 'health';
    else if (tags.amenity === 'marketplace') category = 'market';
    else if (tags.amenity === 'bus_station') category = 'transit';
    else if (tags.leisure === 'park' || tags.leisure === 'square') category = 'plaza';
    else if (tags.bridge === 'yes') category = 'bridge';
    else if (tags.man_made === 'pier') category = 'coastal';
    else if (tags.tourism) category = 'tourism';
    else if (tags.amenity === 'community_centre' || tags.amenity === 'library') category = 'public';

    const displayName = name || (category === 'church' ? `Chapel / Place of Worship (${brgy.name})` : null);
    if (!displayName) continue;

    const dedupeKey = `${displayName.toLowerCase()}|${Math.round(wx / 50)}_${Math.round(wz / 50)}`;
    if (seenLmNames.has(dedupeKey)) continue;
    seenLmNames.add(dedupeKey);

    const [utmE, utmN] = toUtm(lon, lat);
    const descParts = [];
    if (tags.religion) descParts.push(`Religion: ${tags.religion}${tags.denomination ? ` (${tags.denomination})` : ''}`);
    if (tags['addr:street']) descParts.push(`Street: ${tags['addr:street']}`);
    if (tags.operator) descParts.push(`Operator: ${tags.operator}`);
    descParts.push(`Barangay: ${brgy.name}`);
    const description = descParts.join(' · ');

    landmarks.push({
      id: `lm-${el.type}-${el.id}`,
      name: displayName,
      category,
      barangay: brgy.name,
      description,
      wgs: [Math.round(lon * 1e6) / 1e6, Math.round(lat * 1e6) / 1e6],
      utm: [Math.round(utmE * 10) / 10, Math.round(utmN * 10) / 10],
      worldXZ: [wx, wz],
      chunkKey: chunkKeyOf(wx, wz),
      footprintXZ,
      osmSource: `OpenStreetMap ${el.type}/${el.id}`,
      accuracyStatus: footprintXZ ? 'Verified OSM footprint' : 'Verified OSM point',
      enterable: category === 'government' || category === 'plaza' || category === 'church' || category === 'market',
    });
  }
  landmarks.sort((a, b) => a.name.localeCompare(b.name));
  console.log(`   ✓ Filtered ${landmarks.length} verified Pagbilao landmarks inside PSA boundary.`);
  console.log('   Sample:', landmarks.slice(0, 12).map((l) => `${l.name} (${l.category}, ${l.barangay})`).join(' | '));

  // 2. Process real OSM building footprints (Poblacion + main highway corridor + named buildings)
  console.log('2. Processing real OSM building footprints in Pagbilao...');
  const bldgData = JSON.parse(fs.readFileSync('/tmp/p2_buildings.json', 'utf8'));
  const buildings = [];
  const seenWays = new Set();

  for (const el of bldgData.elements || []) {
    if (el.type !== 'way' || !el.geometry || el.geometry.length < 4) continue;
    if (seenWays.has(el.id)) continue;
    seenWays.add(el.id);

    const tags = el.tags || {};
    const pts = el.geometry.map((g) => toLocal(g.lon, g.lat));
    const first = pts[0], last = pts[pts.length - 1];
    if (Math.hypot(first[0] - last[0], first[1] - last[1]) > 4) continue; // not closed

    const { area, cx, cz } = polygonAreaAndCentroid(pts);
    if (area < 8 || area > 25000) continue; // drop tiny artifacts

    const brgy = findBarangay(cx, cz);
    if (!brgy) continue; // Strictly inside Pagbilao's 27 PSA barangays!

    // Trim duplicate closing point
    const ring = pts.slice(0, -1);
    const category = classifyBuilding(tags);
    const { heightM, source: heightSource, levels } = estimateHeight(tags, category, area);
    const roofShape = chooseRoofShape(tags, category, area, el.id);
    const rotationRad = longestEdgeAngle(pts);

    buildings.push({
      id: `b-${el.id}`,
      osmId: el.id,
      name: tags.name || null,
      category,
      barangay: brgy.name,
      chunkKey: chunkKeyOf(cx, cz),
      centerXZ: [Math.round(cx * 10) / 10, Math.round(cz * 10) / 10],
      areaM2: Math.round(area * 10) / 10,
      heightM,
      heightSource,
      levels,
      roofShape,
      rotationRad,
      footprintXZ: ring,
    });
  }
  console.log(`   ✓ Filtered ${buildings.length} real OSM building footprints strictly inside Pagbilao.`);

  const catCounts = {};
  for (const b of buildings) catCounts[b.category] = (catCounts[b.category] || 0) + 1;
  console.log('   Categories:', JSON.stringify(catCounts));

  // 3. Process real OSM road network across Pagbilao
  console.log('3. Processing real OSM road network across Pagbilao...');
  const roadData = JSON.parse(fs.readFileSync('/tmp/p2_roads.json', 'utf8'));
  const roads = [];
  for (const el of roadData.elements || []) {
    if (el.type !== 'way' || !el.geometry || el.geometry.length < 2) continue;
    const tags = el.tags || {};
    const highway = tags.highway;
    // Skip very minor private parking/driveway service segments
    if (highway === 'service' && (tags.service === 'parking_aisle' || tags.service === 'driveway')) continue;

    const pts = el.geometry.map((g) => toLocal(g.lon, g.lat));
    // Keep only roads touching Pagbilao
    const mid = pts[Math.floor(pts.length / 2)];
    const startB = findBarangay(pts[0][0], pts[0][1]);
    const midB = findBarangay(mid[0], mid[1]);
    const endB = findBarangay(pts[pts.length - 1][0], pts[pts.length - 1][1]);
    if (!startB && !midB && !endB) continue;

    const { widthM, source: widthSource } = estimateRoadWidth(tags, highway);
    const ckSet = new Set();
    for (const [px, pz] of pts) ckSet.add(chunkKeyOf(px, pz));

    roads.push({
      id: `r-${el.id}`,
      osmId: el.id,
      name: tags.name || tags.ref || null,
      highway,
      widthM,
      widthSource,
      surface: tags.surface || null,
      ptsXZ: pts,
      chunkKeys: [...ckSet],
    });
  }
  console.log(`   ✓ Filtered ${roads.length} real OSM road segments inside Pagbilao.`);

  // Pick a great verified starting spawn point: near Pagbilao Municipal Hall / Poblacion Plaza (Brgy 1-6)
  const pobLandmark =
    landmarks.find((l) => l.name.toLowerCase().includes('municipal hall')) ||
    landmarks.find((l) => l.name.toLowerCase().includes('plaza') || l.name.toLowerCase().includes('parish')) ||
    landmarks.find((l) => l.barangay.includes('(Pob.)')) ||
    landmarks[0];

  const brgyPob = boundaries.barangays.find((b) => b.name.includes('Barangay 1')) || boundaries.barangays[0];
  const spawnXZ = pobLandmark
    ? [pobLandmark.worldXZ[0] + 18, pobLandmark.worldXZ[1] + 22]
    : brgyPob.centroidXZ;
  const spawnBrgy = findBarangay(spawnXZ[0], spawnXZ[1])?.name || 'Barangay 1 Castillo (Pob.)';

  const chunkSet = new Set();
  for (const b of buildings) chunkSet.add(b.chunkKey);
  for (const l of landmarks) chunkSet.add(l.chunkKey);

  const manifest = {
    phase: '002 — Real-World Buildings, Landmarks, Player Character & Game Scale',
    municipality: 'Pagbilao, Quezon, Philippines',
    crs: 'EPSG:32651 (WGS 84 / UTM Zone 51N)',
    scale: '1 Three.js unit = 1 real-world meter',
    chunkSizeM: CHUNK_SIZE_M,
    activeChunkCount: chunkSet.size,
    counts: {
      buildings: buildings.length,
      buildingsByCategory: catCounts,
      buildingsWithOsmHeight: buildings.filter((b) => b.heightSource !== 'estimated').length,
      landmarks: landmarks.length,
      roads: roads.length,
      roadsWithOsmWidth: roads.filter((r) => r.widthSource !== 'estimated').length,
    },
    spawn: {
      worldXZ: [Math.round(spawnXZ[0] * 10) / 10, Math.round(spawnXZ[1] * 10) / 10],
      barangay: spawnBrgy,
      nearLandmark: pobLandmark?.name || null,
    },
    attribution: 'OpenStreetMap contributors (ODbL), PSA Barangay Boundaries, Copernicus DEM GLO-30',
    generatedAt: new Date().toISOString(),
  };

  fs.writeFileSync(path.join(OUT_DIR, 'buildings.json'), JSON.stringify(buildings));
  fs.writeFileSync(path.join(OUT_DIR, 'landmarks.json'), JSON.stringify(landmarks));
  fs.writeFileSync(path.join(OUT_DIR, 'roads.json'), JSON.stringify(roads));
  fs.writeFileSync(path.join(OUT_DIR, 'manifest.json'), JSON.stringify(manifest, null, 2));

  console.log('\n✅ Phase 002 real-world OSM data written to /public/data/pagbilao/:');
  for (const f of ['buildings.json', 'landmarks.json', 'roads.json', 'manifest.json']) {
    const st = fs.statSync(path.join(OUT_DIR, f));
    console.log(`   ${f}: ${(st.size / 1024).toFixed(1)} KB`);
  }
  console.log('   Spawn point:', JSON.stringify(manifest.spawn));
}

main().catch((err) => {
  console.error('❌ Phase 002 pipeline failed:', err);
  process.exit(1);
});
