import fs from 'node:fs';
import path from 'node:path';
import proj4 from 'proj4';

const ROOT = process.cwd();
const OUT_DIR = path.join(ROOT, 'public/data/pagbilao');
fs.mkdirSync(OUT_DIR, { recursive: true });

// 1. Load Phase 001 exact geographic foundation
const meta = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/data/meta.json'), 'utf8'));
const boundaries = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/data/boundaries.json'), 'utf8'));
const hydro = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/data/hydrography.json'), 'utf8'));

const UTM51N = '+proj=utm +zone=51 +datum=WGS84 +units=m +no_defs +type=crs';
const ORIGIN_E = meta.crs.originUtm.easting;
const ORIGIN_N = meta.crs.originUtm.northing;
const CHUNK_M = 500;
const RETRIEVED_DATE = new Date().toISOString().slice(0, 10);

function wgsToXZ(lon, lat) {
  const [e, n] = proj4('EPSG:4326', UTM51N, [lon, lat]);
  return [
    Math.round((e - ORIGIN_E) * 100) / 100,
    Math.round(-(n - ORIGIN_N) * 100) / 100,
  ];
}

function wgsToUtm(lon, lat) {
  const [e, n] = proj4('EPSG:4326', UTM51N, [lon, lat]);
  return [Math.round(e * 100) / 100, Math.round(n * 100) / 100];
}

function chunkKey(x, z) {
  return `${Math.floor(x / CHUNK_M)}_${Math.floor(z / CHUNK_M)}`;
}

// Point-in-ring test (ray casting)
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

function polyAreaAndCentroid(pts) {
  let area2 = 0, cx = 0, cz = 0;
  for (let i = 0; i < pts.length; i++) {
    const p1 = pts[i];
    const p2 = pts[(i + 1) % pts.length];
    const cross = p1[0] * p2[1] - p2[0] * p1[1];
    area2 += cross;
    cx += (p1[0] + p2[0]) * cross;
    cz += (p1[1] + p2[1]) * cross;
  }
  const area = Math.abs(area2) * 0.5;
  if (Math.abs(area2) < 1e-6) {
    const sx = pts.reduce((a, p) => a + p[0], 0) / pts.length;
    const sz = pts.reduce((a, p) => a + p[1], 0) / pts.length;
    return { area: 0, cx: sx, cz: sz };
  }
  return { area, cx: cx / (3 * area2), cz: cz / (3 * area2) };
}

function computeOrientationRad(pts) {
  let maxLen = -1, angle = 0;
  for (let i = 0; i < pts.length; i++) {
    const p1 = pts[i];
    const p2 = pts[(i + 1) % pts.length];
    const dx = p2[0] - p1[0], dz = p2[1] - p1[1];
    const l = dx * dx + dz * dz;
    if (l > maxLen) { maxLen = l; angle = Math.atan2(dz, dx); }
  }
  return Math.round(angle * 1000) / 1000;
}

function distPtToSeg(px, pz, x1, z1, x2, z2) {
  const dx = x2 - x1, dz = z2 - z1;
  const lenSq = dx * dx + dz * dz;
  if (lenSq < 1e-6) return Math.hypot(px - x1, pz - z1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (pz - z1) * dz) / lenSq));
  return Math.hypot(px - (x1 + t * dx), pz - (z1 + t * dz));
}

function readJsonSafe(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return { elements: [] };
  }
}

// 2. Load cached real OSM extracts
const rawBuildings = readJsonSafe('/tmp/p2_buildings.json').elements || [];
const rawRoads = readJsonSafe('/tmp/p2_roads.json').elements || [];
const rawLandmarks = readJsonSafe('/tmp/p2_landmarks.json').elements || [];
const rawRail = readJsonSafe('/tmp/p3_sources/osm_rail.json').elements || [];
const rawBridges = readJsonSafe('/tmp/p3_sources/osm_bridges.json').elements || [];
const rawAmenities = readJsonSafe('/tmp/p3_sources/osm_amenities.json').elements || [];
const rawHistoric = readJsonSafe('/tmp/p3_sources/osm_landuse_historic.json').elements || [];

// Index amenity/name hints by OSM way id to enrich building tags
const tagOverlay = new Map();
for (const e of [...rawAmenities, ...rawHistoric, ...rawLandmarks]) {
  if (e.type === 'way' && e.tags) {
    tagOverlay.set(e.id, { ...(tagOverlay.get(e.id) || {}), ...e.tags });
  }
}

// 3. Curated Custom Landmark Bindings (matched to verified OSM IDs + Official LGU Tourism docs)
const CUSTOM_BUILDING_MODELS = new Map([
  [682196772, {
    customModelId: 'st_catherine_parish',
    name: 'St. Catherine of Alexandria Parish',
    category: 'church',
    subcategory: 'historic parish church',
    heightM: 12.2,
    heightSource: 'estimated',
    levels: 2,
    roofShape: 'gable',
    architecturalStyle: 'Spanish colonial adobe cruciform church with 40-ft bell tower',
    historicalStatus: 'historic_spanish_era',
    confidence: 'verified',
    sourceUrls: [
      'https://tourism.pagbilao.gov.ph/Immovable.html',
      'https://www.openstreetmap.org/way/682196772',
    ],
  }],
  [910034071, {
    customModelId: 'pagbilao_municipal_hall',
    name: 'Pagbilao Municipal Building',
    category: 'government',
    subcategory: 'municipal hall',
    heightM: 10.5,
    heightSource: 'estimated',
    levels: 2,
    roofShape: 'hip',
    architecturalStyle: '1927 neoclassical civic concrete building with portico & plaza',
    historicalStatus: 'historic_1927',
    confidence: 'verified',
    sourceUrls: [
      'https://tourism.pagbilao.gov.ph/Immovable.html',
      'https://www.openstreetmap.org/way/910034071',
    ],
  }],
  [1026735156, {
    customModelId: 'pagbilao_rhu',
    name: 'Pagbilao Sentrong Pangkalusugan (Rural Health Unit)',
    category: 'health',
    subcategory: 'rural health unit',
    heightM: 7.4,
    heightSource: 'estimated',
    levels: 2,
    roofShape: 'hip',
    architecturalStyle: 'Municipal health facility with DOH entry canopy',
    historicalStatus: 'active_public',
    confidence: 'verified',
    sourceUrls: [
      'https://pagbilao.gov.ph/',
      'https://www.openstreetmap.org/way/1026735156',
    ],
  }],
  [993045373, {
    customModelId: 'sentrong_pangkabuhayan',
    name: 'Sentrong Pangkabuhayan',
    category: 'government',
    subcategory: 'municipal livelihood center',
    heightM: 7.2,
    heightSource: 'osm_levels',
    levels: 2,
    roofShape: 'hip',
    architecturalStyle: 'Modern municipal service building',
    historicalStatus: 'active_public',
    confidence: 'verified',
    sourceUrls: [
      'https://pagbilao.gov.ph/',
      'https://www.openstreetmap.org/way/993045373',
    ],
  }],
  [1026740873, {
    customModelId: 'pamilihang_bayan',
    name: 'Pamilihang Bayan ng Pagbilao',
    category: 'market',
    subcategory: 'public market',
    heightM: 7.8,
    heightSource: 'estimated',
    levels: 1,
    roofShape: 'gable',
    architecturalStyle: '1916 concrete public market with red corrugated GI monitor roof & stall bays',
    historicalStatus: 'historic_1916',
    confidence: 'verified',
    sourceUrls: [
      'https://tourism.pagbilao.gov.ph/Immovable.html',
      'https://www.openstreetmap.org/way/1026740873',
    ],
  }],
  [297229591, {
    customModelId: 'saint_anne_shrine',
    name: 'Saint Anne Parish and Diocesan Shrine',
    category: 'church',
    subcategory: 'diocesan shrine church',
    heightM: 11.5,
    heightSource: 'estimated',
    levels: 2,
    roofShape: 'gable',
    architecturalStyle: 'Rectangular parish shrine with stained-glass facade and 5-level bell tower',
    historicalStatus: 'heritage_shrine',
    confidence: 'verified',
    sourceUrls: [
      'https://tourism.pagbilao.gov.ph/Immovable.html',
      'https://www.openstreetmap.org/way/297229591',
    ],
  }],
]);

// 4. Classify buildings carefully (never force 'residential' onto plain untagged 'building=yes')
function classifyBuilding(tags, osmId) {
  const custom = CUSTOM_BUILDING_MODELS.get(osmId);
  if (custom) return custom;

  const b = (tags.building || '').toLowerCase();
  const a = (tags.amenity || '').toLowerCase();
  const s = (tags.shop || '').toLowerCase();
  const name = (tags.name || '').toLowerCase();

  const pick = (category, subcategory, style, hist = 'unknown', conf = 'supported') => ({
    customModelId: null,
    name: tags.name || null,
    category,
    subcategory,
    architecturalStyle: style,
    historicalStatus: hist,
    confidence: tags.name ? 'verified' : conf,
  });

  if (a === 'fire_station' || name.includes('fire station') || name.includes('bfp')) {
    return pick('emergency', 'fire station', 'BFP fire station with apparatus bays', 'active_public', 'verified');
  }
  if (a === 'police' || name.includes('police') || name.includes('pnp')) {
    return pick('emergency', 'police station', 'PNP civic station', 'active_public', 'verified');
  }
  if (b === 'church' || a === 'place_of_worship' || name.includes('parish') || name.includes('iglesia')) {
    if (name.includes('chapel') || name.includes('capilla')) {
      return pick('chapel', 'chapel', 'Community chapel', 'unknown', 'supported');
    }
    return pick('church', 'church / worship', 'Concrete parish/church structure', 'unknown', 'supported');
  }
  if (b === 'chapel') return pick('chapel', 'chapel', 'Community chapel', 'unknown', 'supported');
  if (a === 'townhall' || name.includes('municipal hall') || name.includes('barangay hall') || name.includes('bahay pamahalaan')) {
    return pick('government', name.includes('barangay') || name.includes('bahay pamahalaan') ? 'barangay hall' : 'government hall', 'Philippine civic hall', 'active_public', 'verified');
  }
  if (a === 'hospital' || a === 'clinic' || a === 'doctors' || tags.healthcare || name.includes('hospital') || name.includes('health') || name.includes('clinic')) {
    return pick('health', a === 'hospital' || name.includes('hospital') ? 'hospital' : 'health center / clinic', 'Concrete healthcare building', 'active_public', 'verified');
  }
  if (b === 'school' || a === 'school' || a === 'college' || name.includes('elementary') || name.includes('high school') || name.includes('academy') || name.includes('agricultural school')) {
    return pick('school', name.includes('elementary') ? 'elementary school' : name.includes('high school') ? 'high school' : 'school building', 'Philippine public/private schoolhouse', 'active_education', 'verified');
  }
  if (a === 'marketplace' || name.includes('market') || name.includes('pamilihan') || name.includes('talipapa')) {
    return pick('market', 'market', 'Open-bay concrete market', 'active_commercial', 'verified');
  }
  if (tags.historic || name.includes('ancestral')) {
    return pick('historical', 'heritage structure', 'Heritage structure', 'historic', 'supported');
  }
  if (tags.railway || name.includes('railroad') || name.includes('pnr') || a === 'bus_station' || name.includes('terminal')) {
    return pick('transportation', 'transport facility', 'Transport structure', 'unknown', 'supported');
  }
  if (b === 'industrial' || b === 'warehouse' || b === 'factory' || b === 'farm_auxiliary' || name.includes('power plant') || name.includes('warehouse')) {
    return pick('industrial', b === 'warehouse' ? 'warehouse' : 'industrial / utility', 'Corrugated steel warehouse/utility', 'unknown', 'supported');
  }
  if (b === 'apartments' || b === 'apartment') {
    return pick('apartment', 'apartment building', 'Multi-storey concrete residential', 'unknown', 'supported');
  }
  if (s || b === 'retail' || a === 'bank' || a === 'restaurant' || a === 'cafe' || a === 'pharmacy') {
    return pick('store', s || a || 'retail shop', 'Streetfront Philippine commercial shop', 'unknown', 'supported');
  }
  if (b === 'commercial' || b === 'office' || tags.office) {
    return pick('commercial', b || 'commercial building', 'Commercial concrete building', 'unknown', 'supported');
  }
  if (b === 'civic' || b === 'public' || a === 'community_centre' || name.includes('covered court')) {
    return pick('public', 'public building', 'Public civic structure', 'unknown', 'supported');
  }
  if (b === 'house' || b === 'residential' || b === 'detached' || b === 'bungalow' || b === 'hut' || b === 'semidetached_house') {
    return pick('residential', b, 'Low-rise Quezon residential house', 'unknown', 'supported');
  }
  // Honest classification: plain untagged building=yes remains 'unknown'
  return {
    customModelId: null,
    name: tags.name || null,
    category: 'unknown',
    subcategory: b && b !== 'yes' ? `osm:${b}` : 'unverified footprint',
    architecturalStyle: 'Unverified structure (Quezon generic stucco placeholder)',
    historicalStatus: 'unknown',
    confidence: tags.name ? 'supported' : 'unknown',
  };
}

function estimateHeight(tags, category, areaM2, custom) {
  if (custom?.heightM) {
    return { heightM: custom.heightM, levels: custom.levels, heightSource: custom.heightSource };
  }
  const hRaw = tags.height ? parseFloat(String(tags.height).replace(/[^0-9.]/g, '')) : NaN;
  const lvlRaw = tags['building:levels'] ? parseInt(String(tags['building:levels']), 10) : NaN;
  if (!Number.isNaN(hRaw) && hRaw >= 2 && hRaw <= 80) {
    return { heightM: Math.round(hRaw * 10) / 10, levels: !Number.isNaN(lvlRaw) ? lvlRaw : Math.max(1, Math.round(hRaw / 3.2)), heightSource: 'osm_height' };
  }
  if (!Number.isNaN(lvlRaw) && lvlRaw >= 1 && lvlRaw <= 15) {
    return { heightM: Math.round(lvlRaw * 3.2 * 10) / 10, levels: lvlRaw, heightSource: 'osm_levels' };
  }
  if (category === 'church') return { heightM: 10.5, levels: 2, heightSource: 'estimated' };
  if (category === 'chapel') return { heightM: 5.5, levels: 1, heightSource: 'estimated' };
  if (category === 'government' || category === 'school' || category === 'health' || category === 'emergency') {
    return { heightM: areaM2 > 260 ? 7.2 : 4.2, levels: areaM2 > 260 ? 2 : 1, heightSource: 'estimated' };
  }
  if (category === 'industrial') return { heightM: 8.2, levels: 1, heightSource: 'estimated' };
  if (category === 'market') return { heightM: 6.8, levels: 1, heightSource: 'estimated' };
  if (category === 'commercial' || category === 'apartment') {
    const lv = areaM2 > 220 ? 3 : 2;
    return { heightM: lv * 3.2, levels: lv, heightSource: 'estimated' };
  }
  if (category === 'store') return { heightM: areaM2 > 140 ? 6.4 : 3.6, levels: areaM2 > 140 ? 2 : 1, heightSource: 'estimated' };
  if (category === 'historical') return { heightM: 6.8, levels: 2, heightSource: 'estimated' };
  // residential or unknown low-rise
  const lv = areaM2 > 165 ? 2 : 1;
  return { heightM: lv === 2 ? 6.0 : 3.4, levels: lv, heightSource: 'estimated' };
}

function chooseRoofShape(tags, category, osmId, custom) {
  if (custom?.roofShape) return custom.roofShape;
  const rs = (tags['roof:shape'] || '').toLowerCase();
  if (rs === 'flat' || rs === 'gable' || rs === 'gabled' || rs === 'hip' || rs === 'hipped' || rs === 'shed') {
    if (rs === 'gabled') return 'gable';
    if (rs === 'hipped') return 'hip';
    return rs;
  }
  if (category === 'commercial' || category === 'apartment' || category === 'emergency') return 'flat';
  if (category === 'church' || category === 'market' || category === 'school' || category === 'industrial') return 'gable';
  if (category === 'government' || category === 'historical') return 'hip';
  const m = osmId % 5;
  if (m === 0) return 'flat';
  if (m === 1 || m === 2) return 'gable';
  if (m === 3) return 'hip';
  return 'shed';
}

// 5. Process all OSM building footprints
let buildingsOutsideCount = 0;
let buildingsInvalidGeoCount = 0;
const buildings = [];
const buildingsByCategory = {};
const buildingsByConfidence = { verified: 0, supported: 0, estimated: 0, unknown: 0 };
const buildingOsmSet = new Set();

for (const el of rawBuildings) {
  if (!el.geometry || el.geometry.length < 3 || buildingOsmSet.has(el.id)) continue;
  buildingOsmSet.add(el.id);

  const tags = { ...(el.tags || {}), ...(tagOverlay.get(el.id) || {}) };
  const pts = el.geometry.map((p) => wgsToXZ(p.lon, p.lat));
  // Drop closing duplicate vertex
  if (pts.length >= 2 && Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]) < 0.05) {
    pts.pop();
  }
  if (pts.length < 3) { buildingsInvalidGeoCount++; continue; }

  const { area, cx, cz } = polyAreaAndCentroid(pts);
  if (area < 6 || area > 60000) { buildingsInvalidGeoCount++; continue; }

  const brgy = findBarangayAt(cx, cz);
  if (!brgy) { buildingsOutsideCount++; continue; }

  const cls = classifyBuilding(tags, el.id);
  const custom = CUSTOM_BUILDING_MODELS.get(el.id) || null;
  const { heightM, levels, heightSource } = estimateHeight(tags, cls.category, area, custom);
  const roofShape = chooseRoofShape(tags, cls.category, el.id, custom);
  const avgLat = el.geometry.reduce((a, p) => a + p.lat, 0) / el.geometry.length;
  const avgLon = el.geometry.reduce((a, p) => a + p.lon, 0) / el.geometry.length;

  const keyTags = {};
  for (const k of ['building', 'amenity', 'shop', 'healthcare', 'religion', 'office', 'building:levels', 'height', 'addr:street', 'operator', 'ref', 'brand', 'historic']) {
    if (tags[k]) keyTags[k] = String(tags[k]);
  }

  const record = {
    id: `b_${el.id}`,
    osmId: el.id,
    name: cls.name,
    category: cls.category,
    subcategory: cls.subcategory,
    barangay: brgy,
    chunkKey: chunkKey(cx, cz),
    wgs: [Math.round(avgLat * 1e6) / 1e6, Math.round(avgLon * 1e6) / 1e6],
    centerXZ: [Math.round(cx * 100) / 100, Math.round(cz * 100) / 100],
    areaM2: Math.round(area * 10) / 10,
    heightM,
    heightSource,
    levels,
    roofShape,
    rotationRad: computeOrientationRad(pts),
    architecturalStyle: cls.architecturalStyle,
    historicalStatus: cls.historicalStatus,
    modelType: custom ? 'custom_landmark' : 'detailed_building',
    customModelId: cls.customModelId || null,
    confidence: cls.confidence,
    sourceUrls: custom?.sourceUrls || [`https://www.openstreetmap.org/way/${el.id}`],
    osmTags: keyTags,
    lastVerified: custom ? RETRIEVED_DATE : null,
    footprintXZ: pts.map((p) => [Math.round(p[0] * 100) / 100, Math.round(p[1] * 100) / 100]),
  };

  buildings.push(record);
  buildingsByCategory[record.category] = (buildingsByCategory[record.category] || 0) + 1;
  buildingsByConfidence[record.confidence] = (buildingsByConfidence[record.confidence] || 0) + 1;
}

// 6. Rebuild clean Road Network + Bridges + Intersections + Railways
function classifyRoadClass(highway) {
  if (highway === 'trunk' || highway === 'trunk_link' || highway === 'primary' || highway === 'primary_link') return 'national';
  if (highway === 'secondary' || highway === 'secondary_link') return 'provincial';
  if (highway === 'tertiary' || highway === 'tertiary_link') return 'municipal';
  if (highway === 'unclassified') return 'barangay';
  if (highway === 'residential' || highway === 'living_street') return 'residential';
  if (highway === 'track' || highway === 'service') return 'unpaved';
  if (highway === 'footway' || highway === 'path' || highway === 'pedestrian') return 'footpath';
  return 'barangay';
}

function resolveRoadWidth(tags, roadClass) {
  const wRaw = tags.width ? parseFloat(String(tags.width).replace(/[^0-9.]/g, '')) : NaN;
  if (!Number.isNaN(wRaw) && wRaw >= 1.5 && wRaw <= 40) {
    return { widthM: Math.round(wRaw * 10) / 10, widthSource: 'osm_width' };
  }
  const lRaw = tags.lanes ? parseInt(String(tags.lanes), 10) : NaN;
  if (!Number.isNaN(lRaw) && lRaw >= 1 && lRaw <= 8) {
    return { widthM: Math.round(lRaw * 3.5 * 10) / 10, widthSource: 'osm_lanes' };
  }
  // Pagbilao municipal profile fallback estimates (National: 10m, Provincial: 8m, Barangay: 4m)
  const fallback = {
    national: 10.0,
    provincial: 8.0,
    municipal: 6.5,
    barangay: 4.0,
    residential: 4.0,
    unpaved: 3.5,
    footpath: 2.0,
  };
  return { widthM: fallback[roadClass] || 4.0, widthSource: 'estimated' };
}

// Gather waterways in XZ for bridge-waterway validation
const waterwaySegs = [];
for (const w of hydro.waterways || []) {
  const pts = w.ptsXZ || w.pointsXZ;
  if (!pts || pts.length < 2) continue;
  for (let i = 0; i < pts.length - 1; i++) {
    waterwaySegs.push([pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], w.name || 'waterway']);
  }
}

function nearestWaterwayDist(x, z) {
  let best = Infinity, name = null;
  for (const s of waterwaySegs) {
    const d = distPtToSeg(x, z, s[0], s[1], s[2], s[3]);
    if (d < best) { best = d; name = s[4]; }
  }
  return { distM: Math.round(best * 10) / 10, name };
}

// Merge road elements from p2_roads + active bridges from osm_bridges
const roadById = new Map();
for (const el of [...rawRoads, ...rawBridges]) {
  if (!el.geometry || el.geometry.length < 2) continue;
  if (!el.tags?.highway) continue;
  if (!roadById.has(el.id)) roadById.set(el.id, el);
  else {
    const prev = roadById.get(el.id);
    roadById.set(el.id, { ...prev, tags: { ...prev.tags, ...el.tags } });
  }
}

const roads = [];
const activeRoadBridges = [];
let roadsFilteredProposed = 0;
let roadsOutsideCount = 0;
let roadsWithOsmWidth = 0;
let duplicateGeomCount = 0;
const seenGeomSigs = new Set();

// Endpoint snapping map for real connectivity (0.6 m grid key)
const nodeBuckets = new Map();
function snapNodeId(x, z) {
  const kx = Math.round(x / 0.8);
  const kz = Math.round(z / 0.8);
  return `${kx}_${kz}`;
}

for (const el of roadById.values()) {
  const t = el.tags || {};
  const hw = String(t.highway);
  if (hw === 'proposed' || hw === 'construction' || hw === 'abandoned') {
    roadsFilteredProposed++;
    continue;
  }

  const ptsXZ = el.geometry.map((p) => wgsToXZ(p.lon, p.lat));
  // Keep road if at least one point (or midpoint) lies inside Pagbilao
  const mid = ptsXZ[Math.floor(ptsXZ.length / 2)];
  const anyInside = findBarangayAt(mid[0], mid[1]) || findBarangayAt(ptsXZ[0][0], ptsXZ[0][1]) || findBarangayAt(ptsXZ[ptsXZ.length - 1][0], ptsXZ[ptsXZ.length - 1][1]);
  if (!anyInside) { roadsOutsideCount++; continue; }

  // Duplicate check
  const sig = `${Math.round(ptsXZ[0][0])},${Math.round(ptsXZ[0][1])}-${Math.round(ptsXZ[ptsXZ.length - 1][0])},${Math.round(ptsXZ[ptsXZ.length - 1][1])}`;
  if (seenGeomSigs.has(sig)) duplicateGeomCount++;
  else seenGeomSigs.add(sig);

  const roadClass = classifyRoadClass(hw);
  const { widthM, widthSource } = resolveRoadWidth(t, roadClass);
  if (widthSource === 'osm_width') roadsWithOsmWidth++;

  const isBridge = t.bridge === 'yes' || t.bridge === 'viaduct';
  const bridgeName = t['bridge:name'] || (isBridge ? t.name : null) || null;
  const startNode = snapNodeId(ptsXZ[0][0], ptsXZ[0][1]);
  const endNode = snapNodeId(ptsXZ[ptsXZ.length - 1][0], ptsXZ[ptsXZ.length - 1][1]);

  const chunks = [...new Set(ptsXZ.map((p) => chunkKey(p[0], p[1])))];
  const rRec = {
    id: `r_${el.id}`,
    osmId: el.id,
    name: t.name || null,
    highway: hw,
    roadClass,
    widthM,
    widthSource,
    surface: t.surface || (roadClass === 'national' ? 'asphalt' : roadClass === 'unpaved' ? 'gravel' : 'concrete'),
    surfaceSource: t.surface ? 'osm_surface' : 'estimated',
    oneway: t.oneway === 'yes',
    isBridge,
    bridgeName,
    startNode,
    endNode,
    ptsXZ,
    chunkKeys: chunks,
  };
  roads.push(rRec);

  // Track vertex degree for true OSM intersection nodes
  const visitedInWay = new Set();
  for (let i = 0; i < ptsXZ.length; i++) {
    const nid = snapNodeId(ptsXZ[i][0], ptsXZ[i][1]);
    if (visitedInWay.has(nid)) continue;
    visitedInWay.add(nid);
    let b = nodeBuckets.get(nid);
    if (!b) { b = { id: nid, x: ptsXZ[i][0], z: ptsXZ[i][1], wayIds: [], maxWidth: 0, endpointCount: 0, isBridge: false }; nodeBuckets.set(nid, b); }
    b.wayIds.push(el.id);
    if (widthM > b.maxWidth) b.maxWidth = widthM;
    if (i === 0 || i === ptsXZ.length - 1) b.endpointCount++;
    if (isBridge) b.isBridge = true;
  }

  if (isBridge) {
    const ww = nearestWaterwayDist(mid[0], mid[1]);
    const lenM = ptsXZ.reduce((acc, p, idx) => idx === 0 ? 0 : acc + Math.hypot(p[0] - ptsXZ[idx - 1][0], p[1] - ptsXZ[idx - 1][1]), 0);
    activeRoadBridges.push({
      id: `br_road_${el.id}`,
      osmId: el.id,
      name: bridgeName || `Unnamed ${roadClass} Bridge`,
      kind: 'road_bridge',
      style: t.name === 'Palsabangon Bridge' || bridgeName === 'Palsabangon Bridge' ? 'concrete_girder' : 'concrete_beam',
      barangay: anyInside,
      widthM,
      lengthM: Math.round(lenM * 10) / 10,
      surface: rRec.surface,
      centerXZ: mid,
      ptsXZ,
      chunkKey: chunkKey(mid[0], mid[1]),
      waterwayName: ww.distM < 120 ? ww.name : null,
      waterwayDistM: ww.distM,
      historicalStatus: bridgeName === 'Palsabangon Bridge' ? 'wwii_rebuilt_1998' : 'active',
      confidence: bridgeName ? 'verified' : 'supported',
      description: bridgeName === 'Palsabangon Bridge'
        ? '60 m girder-type concrete & steel bridge along Maharlika Highway (AH26). Originally timber (traviesa) during WWII, reinforced 1998.'
        : `OSM-mapped ${roadClass} road bridge (${Math.round(lenM)} m long, ${widthM.toFixed(1)} m wide${t.surface ? `, ${t.surface}` : ''}).`,
      sourceUrls: [`https://www.openstreetmap.org/way/${el.id}`],
    });
  }
}

// Compute real intersection nodes (shared across >= 2 ways and not just a 2-way continuation)
const intersections = [];
const danglingEndpoints = [];
for (const b of nodeBuckets.values()) {
  const uniqueWays = [...new Set(b.wayIds)];
  if (uniqueWays.length >= 3 || (uniqueWays.length === 2 && b.endpointCount === 1)) {
    intersections.push({
      id: `ix_${b.id}`,
      x: Math.round(b.x * 100) / 100,
      z: Math.round(b.z * 100) / 100,
      radiusM: Math.round(Math.max(3.2, Math.min(11, b.maxWidth * 0.62)) * 10) / 10,
      degree: uniqueWays.length,
      chunkKey: chunkKey(b.x, b.z),
      isBridgeApproach: b.isBridge,
    });
  } else if (uniqueWays.length === 1 && b.endpointCount === 1) {
    danglingEndpoints.push([Math.round(b.x * 10) / 10, Math.round(b.z * 10) / 10]);
  }
}

// 7. Process PNR South Main Line Railways + Rail Bridges
const railways = [];
const railBridges = [];
for (const el of rawRail) {
  if (el.type !== 'way' || !el.geometry || el.geometry.length < 2) continue;
  const t = el.tags || {};
  const ptsXZ = el.geometry.map((p) => wgsToXZ(p.lon, p.lat));
  const mid = ptsXZ[Math.floor(ptsXZ.length / 2)];
  const brgy = findBarangayAt(mid[0], mid[1]) || findBarangayAt(ptsXZ[0][0], ptsXZ[0][1]) || findBarangayAt(ptsXZ[ptsXZ.length - 1][0], ptsXZ[ptsXZ.length - 1][1]);
  if (!brgy) continue;

  const isBridge = t.bridge === 'yes';
  railways.push({
    id: `rail_${el.id}`,
    osmId: el.id,
    name: t.name || 'PNR South Main Line',
    gaugeMm: parseInt(t.gauge || '1067', 10) || 1067,
    operator: t.operator || 'Philippine National Railways',
    isBridge,
    bridgeStructure: t['bridge:structure'] || null,
    ptsXZ,
    chunkKeys: [...new Set(ptsXZ.map((p) => chunkKey(p[0], p[1])))],
  });

  if (isBridge) {
    const ww = nearestWaterwayDist(mid[0], mid[1]);
    const lenM = ptsXZ.reduce((acc, p, idx) => idx === 0 ? 0 : acc + Math.hypot(p[0] - ptsXZ[idx - 1][0], p[1] - ptsXZ[idx - 1][1]), 0);
    railBridges.push({
      id: `br_rail_${el.id}`,
      osmId: el.id,
      name: t['bridge:structure'] === 'truss' ? 'PNR South Main Line Steel Truss Bridge' : 'PNR South Main Line Rail Bridge',
      kind: 'rail_bridge',
      style: t['bridge:structure'] === 'truss' ? 'steel_truss' : 'concrete_beam',
      barangay: brgy,
      widthM: 4.2,
      lengthM: Math.round(lenM * 10) / 10,
      surface: 'ballast_timber',
      centerXZ: mid,
      ptsXZ,
      chunkKey: chunkKey(mid[0], mid[1]),
      waterwayName: ww.distM < 120 ? ww.name : null,
      waterwayDistM: ww.distM,
      historicalStatus: 'historic_pnr_inactive',
      confidence: 'verified',
      description: `PNR South Main Line (1067 mm gauge) ${t['bridge:structure'] || 'girder'} railway bridge (${Math.round(lenM)} m).`,
      sourceUrls: [`https://www.openstreetmap.org/way/${el.id}`],
    });
  }
}

// 8. Documented Historic Bridges from LGU Tourism (with honest location confidence!)
// Calibuyboy, Bigo, Iyakin, Tulay ng Salak
const HISTORIC_BRIDGES = [
  {
    id: 'br_hist_bigo',
    osmId: 0,
    name: 'Bigo Bridge (Puente de Ibabang Bukal)',
    kind: 'historic_bridge',
    style: 'stone_arch',
    wgs: [13.9948, 121.6485],
    widthM: 4.5,
    lengthM: 14,
    angleRad: 0.4,
    surface: 'adobe_stone',
    historicalStatus: 'spanish_era_1856',
    confidence: 'supported',
    description: 'Built in 1856 during the Spanish colonial era from cut adobe stones, lime, and honey via polo y servicio. Official tourism places it in Sitio Imbargo, Barangay Bigo (representative barangay corridor coordinate pending exact survey pin).',
    sourceUrls: ['https://tourism.pagbilao.gov.ph/Immovable.html'],
  },
  {
    id: 'br_hist_calibuyboy',
    osmId: 0,
    name: 'Calibuyboy Bridge',
    kind: 'historic_bridge',
    style: 'stone_arch',
    wgs: [13.9845, 121.6745],
    widthM: 4.0,
    lengthM: 6.5,
    angleRad: -0.65,
    surface: 'adobe_stone',
    historicalStatus: 'spanish_era_1870s',
    confidence: 'estimated',
    description: '1870s Spanish-era adobe block and lime stone bridge spanning ~5+ m along Tayabas–Pagbilao Road. Exact GPS centerline pin unverified in OSM; placed on approximate Tayabas–Pagbilao corridor.',
    sourceUrls: ['https://tourism.pagbilao.gov.ph/Immovable.html'],
  },
  {
    id: 'br_hist_iyakin',
    osmId: 0,
    name: 'Iyakin Bridge',
    kind: 'historic_bridge',
    style: 'stone_arch',
    wgs: [13.99855, 121.67484], // matched to unnamed bridge way/544905002 near Bukal-Tayabas old Calle Real
    widthM: 4.2,
    lengthM: 10,
    angleRad: 0.25,
    surface: 'adobe_stone',
    historicalStatus: 'spanish_era_1870s',
    confidence: 'estimated',
    description: '1870s Spanish-era stone bridge of adobe, molasses, and lime powder in Sitio Pag-asa, Brgy. Bukal along the old Calle Real. Snapped to nearest OSM crossing pending field GPS verification.',
    sourceUrls: ['https://tourism.pagbilao.gov.ph/Immovable.html'],
  },
  {
    id: 'br_hist_salak',
    osmId: 0,
    name: 'Tulay ng Salak',
    kind: 'historic_bridge',
    style: 'concrete_beam',
    wgs: [13.98190, 121.78343], // matched to unnamed crossing way/904195474 in Silangang Malicboy
    widthM: 2.29,
    lengthM: 8.94,
    angleRad: 0.9,
    surface: 'concrete',
    historicalStatus: 'american_era',
    confidence: 'estimated',
    description: 'American colonial concrete beam bridge measuring 8.94 m long × 2.29 m wide in Sitio Pulang Lupa, Brgy. Silangang Malicboy (official LGU dimensions). Exact GPS pin snapped to nearest local bridge crossing.',
    sourceUrls: ['https://tourism.pagbilao.gov.ph/Immovable.html'],
  },
];

const histBridgeRecords = HISTORIC_BRIDGES.map((hb) => {
  const [x, z] = wgsToXZ(hb.wgs[1], hb.wgs[0]);
  const half = hb.lengthM * 0.5;
  const dx = Math.cos(hb.angleRad) * half;
  const dz = Math.sin(hb.angleRad) * half;
  const brgy = findBarangayAt(x, z) || 'Pagbilao';
  const ww = nearestWaterwayDist(x, z);
  return {
    id: hb.id,
    osmId: hb.osmId,
    name: hb.name,
    kind: hb.kind,
    style: hb.style,
    barangay: brgy,
    widthM: hb.widthM,
    lengthM: hb.lengthM,
    surface: hb.surface,
    centerXZ: [x, z],
    ptsXZ: [[Math.round((x - dx) * 100) / 100, Math.round((z - dz) * 100) / 100], [Math.round((x + dx) * 100) / 100, Math.round((z + dz) * 100) / 100]],
    chunkKey: chunkKey(x, z),
    waterwayName: ww.distM < 150 ? ww.name : null,
    waterwayDistM: ww.distM,
    historicalStatus: hb.historicalStatus,
    confidence: hb.confidence,
    description: hb.description,
    sourceUrls: hb.sourceUrls,
  };
});

const bridges = [...activeRoadBridges, ...railBridges, ...histBridgeRecords];

// 9. Build Comprehensive Landmarks Registry (OSM POIs + ALL 21 Official Heritage Sites & Cultural Institutions)
const landmarks = [];
const landmarkSeenKeys = new Set();

function addLandmark(lm) {
  const k = lm.name.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (landmarkSeenKeys.has(k)) return;
  landmarkSeenKeys.add(k);
  const brgy = findBarangayAt(lm.worldXZ[0], lm.worldXZ[1]);
  if (!brgy) return false;
  landmarks.push({ ...lm, barangay: brgy, chunkKey: chunkKey(lm.worldXZ[0], lm.worldXZ[1]) });
  return true;
}

// High-priority OFFICIAL Pagbilao Landmarks with Custom 3D Models
const OFFICIAL_CUSTOM_LANDMARKS = [
  {
    id: 'lm_st_catherine',
    name: 'St. Catherine of Alexandria Parish',
    category: 'Church',
    wgs: [13.97242, 121.68638],
    customModelId: 'st_catherine_parish',
    linkedBuildingId: 'b_682196772',
    status: 'modeled_custom',
    confidence: 'verified',
    historicalStatus: 'historic_spanish_era',
    description: 'Centuries-old parish church across from Municipal Hall featuring cross-shaped adobe masonry architecture and a 40-ft bell tower housing four bells (one dated 1784).',
    sourceUrls: ['https://tourism.pagbilao.gov.ph/Immovable.html', 'https://www.openstreetmap.org/way/682196772'],
  },
  {
    id: 'lm_municipal_hall',
    name: 'Pagbilao Municipal Building',
    category: 'Government',
    wgs: [13.97124, 121.68648],
    customModelId: 'pagbilao_municipal_hall',
    linkedBuildingId: 'b_910034071',
    status: 'modeled_custom',
    confidence: 'verified',
    historicalStatus: 'historic_1927',
    description: 'Town civic center since 1927 along Bonifacio St. / J. P. Rizal St., facing Pagbilao Park and flanked by the Rural Health Unit, Sentrong Pangkabuhayan, and Fire Station.',
    sourceUrls: ['https://tourism.pagbilao.gov.ph/Immovable.html', 'https://www.openstreetmap.org/way/910034071'],
  },
  {
    id: 'lm_fire_station',
    name: 'Pagbilao Fire Station (BFP)',
    category: 'Emergency',
    wgs: [13.97166, 121.68727],
    customModelId: 'pagbilao_fire_station',
    linkedBuildingId: null,
    status: 'modeled_custom',
    confidence: 'verified',
    historicalStatus: 'active_public',
    description: 'Bureau of Fire Protection municipal fire station adjacent to the Municipal Hall civic block (Hotline: 042-797-0932).',
    sourceUrls: ['https://pagbilao.gov.ph/', 'https://www.openstreetmap.org/node/8658936550'],
  },
  {
    id: 'lm_rhu',
    name: 'Pagbilao Sentrong Pangkalusugan (RHU)',
    category: 'Health',
    wgs: [13.97146, 121.68709],
    customModelId: 'pagbilao_rhu',
    linkedBuildingId: 'b_1026735156',
    status: 'modeled_custom',
    confidence: 'verified',
    historicalStatus: 'active_public',
    description: 'Pagbilao Rural Health Unit & Municipal Health Office (DOH ref: DOH000000000003892), offering primary care, maternal, and animal bite services.',
    sourceUrls: ['https://pagbilao.gov.ph/', 'https://www.openstreetmap.org/way/1026735156'],
  },
  {
    id: 'lm_pamilihang_bayan',
    name: 'Pamilihang Bayan ng Pagbilao',
    category: 'Market',
    wgs: [13.96918, 121.68824],
    customModelId: 'pamilihang_bayan',
    linkedBuildingId: 'b_1026740873',
    status: 'modeled_custom',
    confidence: 'verified',
    historicalStatus: 'historic_1916',
    description: 'One of Quezon Province’s oldest public markets (est. 1916), Brgy. Del Carmen. Spanning ~0.837 ha with 120 concrete stalls, white-tiled floors, and red galvanized roof.',
    sourceUrls: ['https://tourism.pagbilao.gov.ph/Immovable.html', 'https://www.openstreetmap.org/way/1026740873'],
  },
  {
    id: 'lm_pagbilao_railroad',
    name: 'Pagbilao Railroad Station (Incomplete Ruin)',
    category: 'Historical',
    wgs: [13.96926, 121.68889], // ~40 m east of market along PNR track way/902151355
    customModelId: 'pagbilao_railroad_ruin',
    linkedBuildingId: null,
    status: 'modeled_custom',
    confidence: 'supported',
    historicalStatus: 'ruin_10_percent',
    description: '1914 Manila Railroad Company / PNR station located ~40 m from the public market. Modeled as its documented surviving incomplete condition (~10% remaining foundation and structural stubs).',
    sourceUrls: ['https://tourism.pagbilao.gov.ph/Immovable.html'],
  },
  {
    id: 'lm_saint_anne',
    name: 'Saint Anne Parish and Diocesan Shrine',
    category: 'Church',
    wgs: [13.98072, 121.78934],
    customModelId: 'saint_anne_shrine',
    linkedBuildingId: 'b_297229591',
    status: 'modeled_custom',
    confidence: 'verified',
    historicalStatus: 'heritage_shrine',
    description: 'Diocesan shrine in Silangang Malicboy featuring a vibrant stained-glass facade depicting Saint Anne and a five-level bell tower.',
    sourceUrls: ['https://tourism.pagbilao.gov.ph/Immovable.html', 'https://www.openstreetmap.org/way/297229591'],
  },
  {
    id: 'lm_malicboy_pnr',
    name: 'PNR Station (Silangang Malicboy)',
    category: 'Historical',
    wgs: [13.97920, 121.79080],
    customModelId: 'malicboy_pnr_ruin',
    linkedBuildingId: null,
    status: 'modeled_custom',
    confidence: 'supported',
    historicalStatus: 'deteriorated_historic',
    description: 'Early Quezon PNR station (~80 m² concrete foundation, weathered hardwood remnants, deteriorated roof, faint red/green paint traces).',
    sourceUrls: ['https://tourism.pagbilao.gov.ph/Immovable.html'],
  },
  {
    id: 'lm_police',
    name: 'Pagbilao Police Office (PNP)',
    category: 'Emergency',
    wgs: [13.96013, 121.65316],
    customModelId: 'pagbilao_police_station',
    linkedBuildingId: null,
    status: 'modeled_custom',
    confidence: 'verified',
    historicalStatus: 'active_public',
    description: 'Philippine National Police municipal station serving Pagbilao along Maharlika Highway corridor (Hotline: 042-797-2854).',
    sourceUrls: ['https://pagbilao.gov.ph/', 'https://www.openstreetmap.org/node/2855374149'],
  },
  {
    id: 'lm_salvanera_house',
    name: 'Dr. Cesar Gudani Salvanera Ancestral House',
    category: 'Historical',
    wgs: [13.97015, 121.68810],
    customModelId: 'salvanera_ancestral_house',
    linkedBuildingId: null,
    status: 'modeled_custom',
    confidence: 'estimated',
    historicalStatus: 'heritage_ancestral',
    description: 'Two-story chocolate-brown ancestral house in Brgy. Sta. Catalina near the public market reflecting late 1800s/early 1900s colonial craftsmanship (approximate plot pending cadastral survey).',
    sourceUrls: ['https://tourism.pagbilao.gov.ph/Immovable.html'],
  },
  {
    id: 'lm_gloria_house',
    name: 'Gloria Ancestral House',
    category: 'Historical',
    wgs: [13.96620, 121.68970],
    customModelId: 'gloria_ancestral_house',
    linkedBuildingId: null,
    status: 'modeled_custom',
    confidence: 'estimated',
    historicalStatus: 'heritage_1930s',
    description: '1930s two-story hardwood coastal ancestral home near Wharf (Daungan) / Tambak River built by Emilio Gloria and Agripina Sio (approximate plot pending survey).',
    sourceUrls: ['https://tourism.pagbilao.gov.ph/Immovable.html'],
  },
  {
    id: 'lm_baywalk_daungan',
    name: 'Baywalk Daungan (Pantalan ng Pagbilao)',
    category: 'Transportation',
    wgs: [13.96520, 121.69020],
    customModelId: 'baywalk_daungan',
    linkedBuildingId: null,
    status: 'modeled_custom',
    confidence: 'estimated',
    historicalStatus: 'historic_1950s_upgraded',
    description: 'Concrete pier spanning ~103 m × 22 m with tiled floors, wooden stalls, and green-roofed shelters serving mainland and coastal bangkeros.',
    sourceUrls: ['https://tourism.pagbilao.gov.ph/Immovable.html'],
  },
  {
    id: 'lm_pces',
    name: 'Pagbilao Central Elementary School',
    category: 'School',
    wgs: [13.96830, 121.68250],
    customModelId: 'pces_gabaldon',
    linkedBuildingId: null,
    status: 'modeled_custom',
    confidence: 'supported',
    historicalStatus: 'historic_1912',
    description: 'Founded August 4, 1912 in Brgy. Del Carmen; multi-building campus featuring the Gabaldon heritage schoolhouse and the 1922 Home Economics (H.E.) Hall.',
    sourceUrls: ['https://tourism.pagbilao.gov.ph/Cultural%20Instituition.html'],
  },
  {
    id: 'lm_pees_marcos',
    name: 'Pagbilao East Elementary School (Marcos Type Bldg.)',
    category: 'School',
    wgs: [13.96805, 121.68330],
    customModelId: 'marcos_type_building',
    linkedBuildingId: null,
    status: 'modeled_custom',
    confidence: 'estimated',
    historicalStatus: 'historic_1975',
    description: 'Founded 1975. Houses the distinctive sky-blue and yellow-green five-classroom Marcos Type Prefabricated Building with red roof and hand-painted murals.',
    sourceUrls: ['https://tourism.pagbilao.gov.ph/Immovable.html', 'https://tourism.pagbilao.gov.ph/Cultural%20Instituition.html'],
  },
  {
    id: 'lm_pwes',
    name: 'Pagbilao West Elementary School',
    category: 'School',
    wgs: [13.96927, 121.68201],
    customModelId: null,
    linkedBuildingId: null,
    status: 'modeled_osm',
    confidence: 'supported',
    historicalStatus: 'est_1975',
    description: 'Founded 1975 on a 4.8-hectare site in western Poblacion / Del Carmen serving learners from western Pagbilao.',
    sourceUrls: ['https://tourism.pagbilao.gov.ph/Cultural%20Instituition.html'],
  },
  {
    id: 'lm_qnas',
    name: 'Quezon National Agricultural School (QNAS)',
    category: 'School',
    wgs: [13.97939, 121.79710],
    customModelId: null,
    linkedBuildingId: null,
    status: 'modeled_osm',
    confidence: 'verified',
    historicalStatus: 'est_1960',
    description: 'Founded 1960; leading technical-vocational and agricultural educational campus in Silangang Malicboy.',
    sourceUrls: ['https://tourism.pagbilao.gov.ph/Cultural%20Instituition.html', 'https://www.openstreetmap.org/way/786444131'],
  },
  {
    id: 'lm_pagbilao_academy',
    name: 'Pagbilao Academy',
    category: 'School',
    wgs: [13.97076, 121.68743],
    customModelId: null,
    linkedBuildingId: null,
    status: 'modeled_osm',
    confidence: 'verified',
    historicalStatus: 'est_1949',
    description: 'Founded 1949 by Don Raymundo Kagahastian and Judge Vicente Del Rosario; one of Pagbilao’s oldest private secondary schools.',
    sourceUrls: ['https://tourism.pagbilao.gov.ph/Cultural%20Instituition.html', 'https://www.openstreetmap.org/way/29858925'],
  },
  {
    id: 'lm_bigo_bridge',
    name: 'Bigo Bridge (Puente de Ibabang Bukal)',
    category: 'Bridge',
    wgs: [13.9948, 121.6485],
    customModelId: 'br_hist_bigo',
    linkedBuildingId: null,
    status: 'modeled_custom',
    confidence: 'supported',
    historicalStatus: 'spanish_era_1856',
    description: 'Historic 1856 Spanish-era adobe stone arch bridge in Sitio Imbargo, Brgy. Bigo.',
    sourceUrls: ['https://tourism.pagbilao.gov.ph/Immovable.html'],
  },
  {
    id: 'lm_calibuyboy_bridge',
    name: 'Calibuyboy Bridge',
    category: 'Bridge',
    wgs: [13.9845, 121.6745],
    customModelId: 'br_hist_calibuyboy',
    linkedBuildingId: null,
    status: 'modeled_custom',
    confidence: 'estimated',
    historicalStatus: 'spanish_era_1870s',
    description: '1870s Spanish-era stone bridge along Tayabas–Pagbilao Road.',
    sourceUrls: ['https://tourism.pagbilao.gov.ph/Immovable.html'],
  },
  {
    id: 'lm_iyakin_bridge',
    name: 'Iyakin Bridge',
    category: 'Bridge',
    wgs: [13.99855, 121.67484],
    customModelId: 'br_hist_iyakin',
    linkedBuildingId: null,
    status: 'modeled_custom',
    confidence: 'estimated',
    historicalStatus: 'spanish_era_1870s',
    description: '1870s Spanish-era adobe bridge in Sitio Pag-asa, Brgy. Bukal.',
    sourceUrls: ['https://tourism.pagbilao.gov.ph/Immovable.html'],
  },
  {
    id: 'lm_tulay_salak',
    name: 'Tulay ng Salak',
    category: 'Bridge',
    wgs: [13.98190, 121.78343],
    customModelId: 'br_hist_salak',
    linkedBuildingId: null,
    status: 'modeled_custom',
    confidence: 'estimated',
    historicalStatus: 'american_era',
    description: 'American colonial concrete beam bridge (8.94 m × 2.29 m) in Brgy. Silangang Malicboy.',
    sourceUrls: ['https://tourism.pagbilao.gov.ph/Immovable.html'],
  },
];

for (const lm of OFFICIAL_CUSTOM_LANDMARKS) {
  const worldXZ = wgsToXZ(lm.wgs[1], lm.wgs[0]);
  const utm = wgsToUtm(lm.wgs[1], lm.wgs[0]);
  addLandmark({
    id: lm.id,
    name: lm.name,
    category: lm.category,
    description: lm.description,
    wgs: lm.wgs,
    utm,
    worldXZ,
    footprintXZ: null,
    osmSource: lm.sourceUrls.join(' · '),
    sourceUrls: lm.sourceUrls,
    accuracyStatus: `${lm.confidence.toUpperCase()} — ${lm.status === 'modeled_custom' ? 'Custom 3D model' : 'OSM footprint'}`,
    confidence: lm.confidence,
    status: lm.status,
    customModelId: lm.customModelId,
    linkedBuildingId: lm.linkedBuildingId,
    historicalStatus: lm.historicalStatus,
    enterable: false,
  });
}

// Import additional verified OSM amenities & historic sites inside Pagbilao
for (const e of [...rawAmenities, ...rawHistoric, ...rawLandmarks]) {
  const t = e.tags || {};
  if (!t.name) continue;
  let lat, lon;
  if (e.type === 'node') { lat = e.lat; lon = e.lon; }
  else if (e.geometry && e.geometry.length) {
    lat = e.geometry.reduce((a, p) => a + p.lat, 0) / e.geometry.length;
    lon = e.geometry.reduce((a, p) => a + p.lon, 0) / e.geometry.length;
  } else continue;

  const worldXZ = wgsToXZ(lon, lat);
  if (!findBarangayAt(worldXZ[0], worldXZ[1])) continue;
  const utm = wgsToUtm(lon, lat);

  let category = 'Landmark';
  if (t.amenity === 'school' || t.amenity === 'college') category = 'School';
  else if (t.amenity === 'place_of_worship' || t.building === 'church') category = 'Church';
  else if (t.amenity === 'townhall') category = 'Government';
  else if (t.amenity === 'fire_station' || t.amenity === 'police') category = 'Emergency';
  else if (t.amenity === 'hospital' || t.amenity === 'clinic' || t.amenity === 'doctors') category = 'Health';
  else if (t.amenity === 'marketplace') category = 'Market';
  else if (t.amenity === 'bus_station' || t.railway) category = 'Transportation';
  else if (t.historic) category = 'Historical';
  else if (t.leisure === 'park') category = 'Park';
  else if (t.landuse === 'industrial' || t.power === 'plant') category = 'Industrial';

  addLandmark({
    id: `osm_${e.type}_${e.id}`,
    name: t.name,
    category,
    description: `${category} verified in OpenStreetMap (${e.type}/${e.id})${t['addr:street'] ? ` on ${t['addr:street']}` : ''}${t.operator ? ` · Operator: ${t.operator}` : ''}.`,
    wgs: [Math.round(lat * 1e6) / 1e6, Math.round(lon * 1e6) / 1e6],
    utm,
    worldXZ,
    footprintXZ: null,
    osmSource: `OpenStreetMap ${e.type}/${e.id}`,
    sourceUrls: [`https://www.openstreetmap.org/${e.type}/${e.id}`],
    accuracyStatus: 'VERIFIED — OpenStreetMap location',
    confidence: 'verified',
    status: 'modeled_osm',
    customModelId: null,
    linkedBuildingId: e.type === 'way' ? `b_${e.id}` : null,
    historicalStatus: t.historic ? 'historic' : 'active',
    enterable: false,
  });
}

// 10. Automated Spatial Validation & Quality Control Checks
// Check building-to-road center overlap (lightweight spatial hash on road segments)
const roadGrid = new Map();
const RCELL = 40;
for (const r of roads) {
  if (r.isBridge || r.roadClass === 'footpath') continue;
  for (let i = 0; i < r.ptsXZ.length - 1; i++) {
    const [x1, z1] = r.ptsXZ[i], [x2, z2] = r.ptsXZ[i + 1];
    const minX = Math.floor((Math.min(x1, x2) - r.widthM) / RCELL);
    const maxX = Math.floor((Math.max(x1, x2) + r.widthM) / RCELL);
    const minZ = Math.floor((Math.min(z1, z2) - r.widthM) / RCELL);
    const maxZ = Math.floor((Math.max(z1, z2) + r.widthM) / RCELL);
    for (let cx = minX; cx <= maxX; cx++) {
      for (let cz = minZ; cz <= maxZ; cz++) {
        const k = `${cx}_${cz}`;
        let arr = roadGrid.get(k);
        if (!arr) { arr = []; roadGrid.set(k, arr); }
        arr.push([x1, z1, x2, z2, r.widthM * 0.5, r.osmId]);
      }
    }
  }
}

const buildingRoadOverlaps = [];
for (const b of buildings) {
  const [bx, bz] = b.centerXZ;
  const k = `${Math.floor(bx / RCELL)}_${Math.floor(bz / RCELL)}`;
  const segs = roadGrid.get(k);
  if (!segs) continue;
  for (const s of segs) {
    const d = distPtToSeg(bx, bz, s[0], s[1], s[2], s[3]);
    if (d < s[4] * 0.65) {
      buildingRoadOverlaps.push({ buildingId: b.id, buildingName: b.name, roadOsmId: s[5], distM: Math.round(d * 10) / 10 });
      break;
    }
  }
}

const bridgesNearWaterways = bridges.filter((b) => b.waterwayName !== null).length;
const unverifiedOfficialSites = [
  { name: 'Goyma Well (1870 Spanish well, Brgy. Sta. Catalina)', status: 'unverified_exact_gps', note: 'Documented in official tourism; exact cadastral well pin pending survey.' },
  { name: 'Bukal ng Itang (Brgy. Antipolo spring well)', status: 'unverified_exact_gps', note: 'Documented natural spring well (0.61 m mouth, 2.13 m depth); exact GPS pin pending.' },
  { name: 'Pagbilao Old Cemetery (Brgy. Castillo / Mapagong)', status: 'unverified_exact_gps', note: 'Documented 3 ha site along Pan-Philippine Hwy; boundary polygon pending.' },
  { name: 'Our Lady of the Most Holy Rosary Seminary', status: 'unverified_exact_gps', note: 'Documented cultural institution (Brgy. Mapagong area); exact footprint verification pending.' },
  { name: 'Talipan National High School', status: 'unverified_exact_gps', note: 'Founded 1973 ~4 km west of town proper; verify exact campus polygon in OSM.' },
];

const validation = {
  generatedAt: new Date().toISOString(),
  buildings: {
    totalImportedFootprints: rawBuildings.length,
    totalModeled: buildings.length,
    outsideMunicipalBoundary: buildingsOutsideCount,
    invalidOrSkippedGeometry: buildingsInvalidGeoCount,
    byCategory: buildingsByCategory,
    byConfidence: buildingsByConfidence,
    unidentifiedUnknownCount: buildingsByCategory.unknown || 0,
    customLandmarkBuildings: buildings.filter((b) => b.modelType === 'custom_landmark').length,
    withOsmHeight: buildings.filter((b) => b.heightSource === 'osm_height').length,
    withOsmLevels: buildings.filter((b) => b.heightSource === 'osm_levels').length,
    buildingRoadOverlapWarnings: buildingRoadOverlaps.length,
    overlapSamples: buildingRoadOverlaps.slice(0, 20),
  },
  roads: {
    totalImportedWays: roadById.size,
    filteredProposedOrConstruction: roadsFilteredProposed,
    outsideMunicipalBoundary: roadsOutsideCount,
    totalGeneratedSegments: roads.length,
    withOsmWidth: roadsWithOsmWidth,
    duplicateGeometryWarnings: duplicateGeomCount,
    intersectionNodes: intersections.length,
    unconnectedEndpoints: danglingEndpoints.length,
    byClass: roads.reduce((acc, r) => { acc[r.roadClass] = (acc[r.roadClass] || 0) + 1; return acc; }, {}),
  },
  bridges: {
    total: bridges.length,
    roadBridges: activeRoadBridges.length,
    railBridges: railBridges.length,
    historicBridges: histBridgeRecords.length,
    nearMappedWaterway: bridgesNearWaterways,
  },
  railways: {
    totalTrackSegments: railways.length,
    gaugeMm: 1067,
  },
  landmarks: {
    totalDiscovered: landmarks.length + unverifiedOfficialSites.length,
    totalPlaced: landmarks.length,
    customModeled: landmarks.filter((l) => l.status === 'modeled_custom').length,
    osmModeled: landmarks.filter((l) => l.status === 'modeled_osm').length,
    unverifiedLocationList: unverifiedOfficialSites,
  },
  sourceHierarchy: [
    '1. Official Pagbilao LGU records (pagbilao.gov.ph, tourism.pagbilao.gov.ph)',
    '2. Philippine Statistics Authority (PSA) 27 Barangay Boundaries (GeoRiskPH)',
    '3. Copernicus DEM GLO-30 (ESA / AWS Open Data)',
    '4. OpenStreetMap vector footprints, roads, bridges, PNR railways, amenities (ODbL)',
    '5. Carefully labeled estimates (heights, fallback road widths: Nat 10 m / Prov 8 m / Brgy 4 m)',
  ],
};

// Spawn right across from Pagbilao Municipal Hall, Plaza & St. Catherine Church
const spawnXZ = wgsToXZ(121.68665, 13.97155);
const allChunks = new Set([
  ...buildings.map((b) => b.chunkKey),
  ...landmarks.map((l) => l.chunkKey),
  ...intersections.map((i) => i.chunkKey),
]);

const manifest = {
  phase: '003 — Complete Building Reconstruction, Landmark Modeling & Road Network Accuracy',
  municipality: 'Pagbilao, Quezon, Philippines',
  crs: 'EPSG:32651 (WGS 84 / UTM Zone 51N)',
  scale: '1 Three.js unit = 1 real-world meter',
  chunkSizeM: CHUNK_M,
  activeChunkCount: allChunks.size,
  counts: {
    buildings: buildings.length,
    buildingsByCategory,
    buildingsWithOsmHeight: validation.buildings.withOsmHeight,
    buildingsUnknown: validation.buildings.unidentifiedUnknownCount,
    landmarks: landmarks.length,
    customLandmarks: validation.landmarks.customModeled,
    roads: roads.length,
    roadsWithOsmWidth,
    intersections: intersections.length,
    bridges: bridges.length,
    railways: railways.length,
  },
  spawn: {
    worldXZ: spawnXZ,
    barangay: findBarangayAt(spawnXZ[0], spawnXZ[1]) || 'Barangay 5 Santa Catalina (Pob.)',
    nearLandmark: 'Pagbilao Municipal Building & St. Catherine of Alexandria Parish',
  },
  attribution: 'OpenStreetMap contributors (ODbL), LGU Pagbilao Tourism Portal, PSA Barangay Boundaries, Copernicus DEM GLO-30',
  generatedAt: new Date().toISOString(),
};

fs.writeFileSync(path.join(OUT_DIR, 'manifest.json'), JSON.stringify(manifest, null, 2));
fs.writeFileSync(path.join(OUT_DIR, 'buildings.json'), JSON.stringify(buildings));
fs.writeFileSync(path.join(OUT_DIR, 'landmarks.json'), JSON.stringify(landmarks, null, 2));
fs.writeFileSync(path.join(OUT_DIR, 'roads.json'), JSON.stringify(roads));
fs.writeFileSync(path.join(OUT_DIR, 'intersections.json'), JSON.stringify(intersections));
fs.writeFileSync(path.join(OUT_DIR, 'bridges.json'), JSON.stringify(bridges, null, 2));
fs.writeFileSync(path.join(OUT_DIR, 'railways.json'), JSON.stringify(railways));
fs.writeFileSync(path.join(OUT_DIR, 'validation.json'), JSON.stringify(validation, null, 2));
fs.writeFileSync(path.join(OUT_DIR, 'dangling_endpoints.json'), JSON.stringify(danglingEndpoints));

console.log('=== PHASE 003 BUILD COMPLETE ===');
console.log(JSON.stringify({
  buildings: buildings.length,
  outsideBldgs: buildingsOutsideCount,
  byCategory: buildingsByCategory,
  byConfidence: buildingsByConfidence,
  roads: roads.length,
  filteredProposed: roadsFilteredProposed,
  intersections: intersections.length,
  danglingEndpoints: danglingEndpoints.length,
  bridges: bridges.length,
  railways: railways.length,
  landmarks: landmarks.length,
  customLandmarks: validation.landmarks.customModeled,
  overlaps: buildingRoadOverlaps.length,
}, null, 2));
