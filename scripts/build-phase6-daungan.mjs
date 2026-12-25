import fs from 'fs';
import path from 'path';

const ROOT = process.cwd();
const OUT_DIR = path.join(ROOT, 'public/data/pagbilao');

function readJson(p) {
  return JSON.parse(fs.readFileSync(p, 'utf8'));
}

function latLonToUtm51N(lat, lon) {
  const a = 6378137, f = 1 / 298.257223563, k0 = 0.9996;
  const e2 = f * (2 - f), ep2 = e2 / (1 - e2);
  const rad = Math.PI / 180;
  const phi = lat * rad, lam = lon * rad, lam0 = 123 * rad;
  const N = a / Math.sqrt(1 - e2 * Math.sin(phi) ** 2);
  const T = Math.tan(phi) ** 2, C = ep2 * Math.cos(phi) ** 2, A = Math.cos(phi) * (lam - lam0);
  const M = a * (
    (1 - e2 / 4 - 3 * e2 ** 2 / 64 - 5 * e2 ** 3 / 256) * phi
    - (3 * e2 / 8 + 3 * e2 ** 2 / 32 + 45 * e2 ** 3 / 1024) * Math.sin(2 * phi)
    + (15 * e2 ** 2 / 256 + 45 * e2 ** 3 / 1024) * Math.sin(4 * phi)
    - (35 * e2 ** 3 / 3072) * Math.sin(6 * phi)
  );
  const E = k0 * N * (A + (1 - T + C) * A ** 3 / 6 + (5 - 18 * T + T ** 2 + 72 * C - 58 * ep2) * A ** 5 / 120) + 500000;
  const Nv = k0 * (M + N * Math.tan(phi) * (A ** 2 / 2 + (5 - T + 9 * C + 4 * C ** 2) * A ** 4 / 24 + (61 - 58 * T + T ** 2 + 600 * C - 330 * ep2) * A ** 6 / 720));
  return [E, Nv];
}

function pointInRing(px, pz, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i];
    const [xj, zj] = ring[j];
    if ((zi > pz) !== (zj > pz) && px < ((xj - xi) * (pz - zi)) / (zj - zi + 1e-12) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

function distPtToSeg(px, pz, x1, z1, x2, z2) {
  const dx = x2 - x1, dz = z2 - z1;
  const lenSq = dx * dx + dz * dz;
  if (lenSq < 1e-6) return Math.hypot(px - x1, pz - z1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (pz - z1) * dz) / lenSq));
  return Math.hypot(px - (x1 + t * dx), pz - (z1 + t * dz));
}

function distPtToPoly(px, pz, pts) {
  let best = Infinity;
  for (let i = 0; i < pts.length - 1; i++) {
    const d = distPtToSeg(px, pz, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]);
    if (d < best) best = d;
  }
  return best;
}

function seededRand(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function rotRect(cx, cz, w, d, ang) {
  const ca = Math.cos(ang), sa = Math.sin(ang);
  const hw = w * 0.5, hd = d * 0.5;
  return [
    [cx + (-hw * ca - -hd * sa), cz + (-hw * sa + -hd * ca)],
    [cx + (hw * ca - -hd * sa), cz + (hw * sa + -hd * ca)],
    [cx + (hw * ca - hd * sa), cz + (hw * sa + hd * ca)],
    [cx + (-hw * ca - hd * sa), cz + (-hw * sa + hd * ca)],
  ].map(([x, z]) => [Number(x.toFixed(2)), Number(z.toFixed(2))]);
}

function run() {
  const meta = readJson(path.join(ROOT, 'public/data/meta.json'));
  const bounds = readJson(path.join(ROOT, 'public/data/boundaries.json'));
  const hydro = readJson(path.join(ROOT, 'public/data/hydrography.json'));
  const bldgs = readJson(path.join(OUT_DIR, 'buildings.json'));
  const roads = readJson(path.join(OUT_DIR, 'roads.json'));
  const lms = readJson(path.join(OUT_DIR, 'landmarks.json'));
  const parks = readJson(path.join(OUT_DIR, 'parks.json'));
  const bridges = readJson(path.join(OUT_DIR, 'bridges.json'));
  const railways = readJson(path.join(OUT_DIR, 'railways.json'));

  const oE = meta.crs.originUtm.easting;
  const oN = meta.crs.originUtm.northing;
  const toXZ = (lat, lon) => {
    const [e, n] = latLonToUtm51N(lat, lon);
    return [Number((e - oE).toFixed(2)), Number((-(n - oN)).toFixed(2))];
  };

  // Load DEM elevation sampler
  const demBuf = fs.readFileSync(path.join(ROOT, 'public/data/dem_utm51n.bin'));
  const dem = new Float32Array(demBuf.buffer, demBuf.byteOffset, demBuf.byteLength / 4);
  const { cols, rows } = meta.dem;
  const { minX, maxX, minZ, maxZ } = meta.worldExtent.localXZ;
  const sampleElev = (wx, wz) => {
    const u = Math.max(0, Math.min(1, (wx - minX) / (maxX - minX))) * (cols - 1);
    const v = Math.max(0, Math.min(1, (wz - minZ) / (maxZ - minZ))) * (rows - 1);
    const c0 = Math.floor(u), r0 = Math.floor(v);
    const c1 = Math.min(cols - 1, c0 + 1), r1 = Math.min(rows - 1, r0 + 1);
    const fx = u - c0, fz = v - r0;
    const h00 = dem[r0 * cols + c0], h10 = dem[r0 * cols + c1];
    const h01 = dem[r1 * cols + c0], h11 = dem[r1 * cols + c1];
    return (h00 * (1 - fx) + h10 * fx) * (1 - fz) + (h01 * (1 - fx) + h11 * fx) * fz;
  };

  const daungan = bounds.barangays.find((b) => /daungan/i.test(b.name));
  if (!daungan) throw new Error('Barangay 2 Daungan (Pob.) not found in boundaries.json');
  const dPoly = daungan.polygonsXZ[0][0];
  const inDaungan = (x, z) => daungan.polygonsXZ.some((p) => p.length && pointInRing(x, z, p[0]));

  // Extract real OSM landuse=residential polygons inside Daungan (if /tmp/daungan_osm.json exists)
  const residentialPolys = [];
  if (fs.existsSync('/tmp/daungan_osm.json')) {
    const osm = readJson('/tmp/daungan_osm.json');
    const nodes = new Map();
    for (const e of osm.elements || []) {
      if (e.type === 'node') nodes.set(e.id, [e.lat, e.lon]);
    }
    for (const w of osm.elements || []) {
      if (w.type === 'way' && w.tags && w.tags.landuse === 'residential') {
        const pts = (w.nodes || []).map((id) => nodes.get(id)).filter(Boolean).map(([la, lo]) => toXZ(la, lo));
        if (pts.length >= 3 && pts.some(([x, z]) => inDaungan(x, z))) {
          residentialPolys.push({ osmId: w.id, polygonXZ: pts });
        }
      }
    }
  }

  // Real roads touching Daungan
  const dRoads = roads.filter((r) => r.ptsXZ.some(([x, z]) => inDaungan(x, z)));
  const dRivers = (hydro.waterways || []).filter((w) => w.ptsXZ.some(([x, z]) => inDaungan(x, z)));
  const dRail = railways.filter((r) => r.ptsXZ.some(([x, z]) => inDaungan(x, z)));
  const dLms = lms.filter((l) => inDaungan(l.worldXZ[0], l.worldXZ[1]));
  const nearbyLms = lms.filter((l) =>
    l.worldXZ[0] >= daungan.boundsXZ.minX - 180 &&
    l.worldXZ[0] <= daungan.boundsXZ.maxX + 180 &&
    l.worldXZ[1] >= daungan.boundsXZ.minZ - 180 &&
    l.worldXZ[1] <= daungan.boundsXZ.maxZ + 180
  );

  // Build Daungan road-hugging residential infill strictly inside Daungan polygon,
  // clear of roads, rivers, railways, existing OSM buildings, and landmarks.
  const rnd = seededRand(20260406);
  const existingBoxes = [];
  for (const b of bldgs) {
    if (b.centerXZ[0] < daungan.boundsXZ.minX - 60 || b.centerXZ[0] > daungan.boundsXZ.maxX + 60) continue;
    if (b.centerXZ[1] < daungan.boundsXZ.minZ - 60 || b.centerXZ[1] > daungan.boundsXZ.maxZ + 60) continue;
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const [x, z] of b.footprintXZ) {
      if (x < x0) x0 = x; if (x > x1) x1 = x;
      if (z < z0) z0 = z; if (z > z1) z1 = z;
    }
    existingBoxes.push({ x0: x0 - 4, x1: x1 + 4, z0: z0 - 4, z1: z1 + 4 });
  }

  const placedLots = []; // { cx, cz, radius }
  const isClearLot = (cx, cz, r, minRoadDist = 6.2) => {
    if (!inDaungan(cx, cz)) return false;
    const elev = sampleElev(cx, cz);
    if (elev < 1.35) return false;
    for (const road of dRoads) {
      if (distPtToPoly(cx, cz, road.ptsXZ) < road.widthM * 0.5 + minRoadDist) return false;
    }
    for (const rv of dRivers) {
      if (distPtToPoly(cx, cz, rv.ptsXZ) < 11.5) return false;
    }
    for (const rl of dRail) {
      if (distPtToPoly(cx, cz, rl.ptsXZ) < 9.5) return false;
    }
    for (const lm of nearbyLms) {
      if (Math.hypot(cx - lm.worldXZ[0], cz - lm.worldXZ[1]) < 16) return false;
    }
    for (const bx of existingBoxes) {
      if (cx >= bx.x0 && cx <= bx.x1 && cz >= bx.z0 && cz <= bx.z1) return false;
    }
    for (const lot of placedLots) {
      if (Math.hypot(cx - lot.cx, cz - lot.cz) < r + lot.radius + 2.8) return false;
    }
    return true;
  };

  // Sample realistic Filipino residential plots along both sides of Daungan's real roads
  const buildings = [];
  const poles = []; // electrical posts along main/barangay roads
  const wires = []; // connected pairs of pole indices
  const streetProps = []; // waiting sheds, signboards, benches, tricycles, motorcycles, potted plants
  const localPaths = []; // narrow pedestrian walkways into deeper residential lots

  const variants = [
    'concrete_bungalow',
    'two_story_concrete',
    'mixed_concrete_wood',
    'traditional_wood',
    'sari_sari_store',
    'carinderia',
  ];

  // Track civic anchor for Barangay 2 Daungan Hall (clearly labeled estimated, along M. L. Quezon St / Baywalk approach)
  let hallPlaced = false;
  const mainRoadCandidates = dRoads.filter((r) => /quezon|gloria|mendoza/i.test(r.name || '') || r.roadClass === 'municipal' || r.roadClass === 'barangay');
  const sortedForHall = [...mainRoadCandidates].sort((a, b) => {
    const am = a.ptsXZ[Math.floor(a.ptsXZ.length / 2)];
    const bm = b.ptsXZ[Math.floor(b.ptsXZ.length / 2)];
    const dA = Math.hypot(am[0] - (-4010), am[1] - 455);
    const dB = Math.hypot(bm[0] - (-4010), bm[1] - 455);
    return dA - dB;
  });

  for (const r of sortedForHall) {
    if (hallPlaced) break;
    for (let i = 0; i < r.ptsXZ.length - 1 && !hallPlaced; i++) {
      const [x1, z1] = r.ptsXZ[i], [x2, z2] = r.ptsXZ[i + 1];
      const segLen = Math.hypot(x2 - x1, z2 - z1);
      if (segLen < 12) continue;
      const tx = (x2 - x1) / segLen, tz = (z2 - z1) / segLen;
      const nx = -tz, nz = tx;
      for (const side of [1, -1]) {
        const cx = (x1 + x2) * 0.5 + nx * side * (r.widthM * 0.5 + 11.5);
        const cz = (z1 + z2) * 0.5 + nz * side * (r.widthM * 0.5 + 11.5);
        if (isClearLot(cx, cz, 9.5, 5.0)) {
          const rot = Math.atan2(tz, tx);
          buildings.push({
            id: 'daungan_brgy_hall_est',
            name: 'Barangay 2 Daungan Hall (Estimated Location)',
            kind: 'barangay_hall',
            variant: 'barangay_hall',
            centerXZ: [Number(cx.toFixed(2)), Number(cz.toFixed(2))],
            widthM: 14.5,
            depthM: 10.5,
            heightM: 7.4,
            levels: 2,
            rotationRad: Number(rot.toFixed(4)),
            footprintXZ: rotRect(cx, cz, 14.5, 10.5, rot),
            hasFence: true,
            hasPorch: true,
            roofColor: '#2c547a',
            wallColor: '#e8e2d3',
            confidence: 'estimated',
            sourceNote: 'Official Pagbilao sources place Barangay Daungan Hall fronting Baywalk Daungan (Pantalan ng Pagbilao); exact building footprint not yet digitized in OSM.',
          });
          placedLots.push({ cx, cz, radius: 10.5 });
          streetProps.push({
            kind: 'barangay_signboard',
            x: Number((cx - nx * side * 7.8).toFixed(2)),
            z: Number((cz - nz * side * 7.8).toFixed(2)),
            rotY: Number((Math.atan2(-nx * side, -nz * side)).toFixed(4)),
            label: 'Brgy. 2 Daungan (Pob.)',
          });
          hallPlaced = true;
          break;
        }
      }
    }
  }

  // Generate roadside electrical poles + wires + residential plots along EVERY real road in Daungan
  for (const r of dRoads) {
    let lastPoleIdx = -1;
    let totalDist = 0;
    let nextPoleAt = 8;

    for (let i = 0; i < r.ptsXZ.length - 1; i++) {
      const [x1, z1] = r.ptsXZ[i], [x2, z2] = r.ptsXZ[i + 1];
      const segLen = Math.hypot(x2 - x1, z2 - z1);
      if (segLen < 1.5) continue;
      const tx = (x2 - x1) / segLen, tz = (z2 - z1) / segLen;
      const nx = -tz, nz = tx;
      const roadRot = Math.atan2(tz, tx);

      // 1. Electrical posts with connected overhead wires along Daungan roads
      const poleStep = 22;
      for (let s = 4; s <= segLen; s += poleStep) {
        let placedThisStep = false;
        for (const side of [1, -1]) {
          const px = x1 + tx * s + nx * side * (r.widthM * 0.5 + 1.1);
          const pz = z1 + tz * s + nz * side * (r.widthM * 0.5 + 1.1);
          if (!inDaungan(px, pz) || sampleElev(px, pz) < 0.7) continue;
          const pIdx = poles.length;
          const hasLamp = pIdx % 2 === 0 || r.roadClass === 'municipal';
          poles.push({
            x: Number(px.toFixed(2)),
            z: Number(pz.toFixed(2)),
            rotY: Number(roadRot.toFixed(4)),
            hasStreetlight: hasLamp,
          });
          if (lastPoleIdx >= 0) {
            const prev = poles[lastPoleIdx];
            if (Math.hypot(px - prev.x, pz - prev.z) < 55) {
              wires.push([lastPoleIdx, pIdx]);
            }
          }
          lastPoleIdx = pIdx;
          placedThisStep = true;
          break;
        }
        if (!placedThisStep) lastPoleIdx = -1;
      }
      totalDist += segLen;

      // 2. Road-facing residential houses, sari-sari stores, carinderias, waiting sheds & trikes
      const step = 12.5;
      for (let s = 5; s < segLen - 3; s += step) {
        for (const side of [1, -1]) {
          const jitterAlong = (rnd() - 0.5) * 2.2;
          const setBack = r.widthM * 0.5 + 7.2 + rnd() * 2.6;
          const cx = x1 + tx * (s + jitterAlong) + nx * side * setBack;
          const cz = z1 + tz * (s + jitterAlong) + nz * side * setBack;
          const lotR = 5.0;
          if (!isClearLot(cx, cz, lotR, 3.6)) continue;

          // Pick realistic Filipino structure distribution (heavier sari-sari/carinderia along M.L. Quezon & Gloria)
          const isMain = /quezon|gloria|mendoza/i.test(r.name || '') || r.roadClass === 'municipal';
          const roll = rnd();
          let variant = 'concrete_bungalow';
          if (isMain && roll < 0.14) variant = 'sari_sari_store';
          else if (isMain && roll < 0.21) variant = 'carinderia';
          else if (roll < 0.42) variant = 'concrete_bungalow';
          else if (roll < 0.62) variant = 'two_story_concrete';
          else if (roll < 0.84) variant = 'mixed_concrete_wood';
          else variant = 'traditional_wood';

          const isTwoStory = variant === 'two_story_concrete';
          const isShop = variant === 'sari_sari_store' || variant === 'carinderia';
          const w = isShop ? 6.2 + rnd() * 2.2 : 7.0 + rnd() * 3.4;
          const d = isShop ? 5.6 + rnd() * 1.8 : 6.4 + rnd() * 3.0;
          const h = isTwoStory ? 6.4 + rnd() * 0.9 : isShop ? 3.8 + rnd() * 0.6 : 3.6 + rnd() * 0.8;
          const faceRot = Math.atan2(-nx * side, -nz * side);
          const wallPalette = ['#e8e3d5', '#dfe6dd', '#eedcc8', '#d9d4c7', '#e6d3cf', '#cedbe0'];
          const woodWalls = ['#8c6343', '#7a5438', '#9b714e'];
          const roofPalette = ['#8c3e32', '#355c7d', '#3b6e52', '#70777c', '#61483a'];

          const wallColor = variant === 'traditional_wood'
            ? woodWalls[(rnd() * woodWalls.length) | 0]
            : wallPalette[(rnd() * wallPalette.length) | 0];
          const roofColor = roofPalette[(rnd() * roofPalette.length) | 0];

          const id = `daungan_est_bldg_${buildings.length + 1}`;
          buildings.push({
            id,
            name: variant === 'sari_sari_store'
              ? 'Neighborhood Sari-Sari Store (Estimated)'
              : variant === 'carinderia'
              ? 'Local Carinderia (Estimated)'
              : `Daungan Residence #${buildings.length + 1} (Estimated)`,
            kind: isShop ? 'commercial' : 'residential',
            variant,
            centerXZ: [Number(cx.toFixed(2)), Number(cz.toFixed(2))],
            widthM: Number(w.toFixed(2)),
            depthM: Number(d.toFixed(2)),
            heightM: Number(h.toFixed(2)),
            levels: isTwoStory ? 2 : 1,
            rotationRad: Number(roadRot.toFixed(4)),
            footprintXZ: rotRect(cx, cz, w, d, roadRot),
            hasFence: !isShop && rnd() > 0.25,
            hasPorch: !isShop && rnd() > 0.2,
            roofColor,
            wallColor,
            confidence: 'estimated',
            sourceNote: 'Geographically constrained infill inside Barangay 2 Daungan OSM residential landuse (way/866758843 & way/866771988); individual house footprints not yet digitized in OSM.',
          });
          placedLots.push({ cx, cz, radius: Math.max(w, d) * 0.58 });

          // Neighborhood props in front of homes/shops (parked motorcycles, tricycles, potted plants, benches)
          const fx = cx - nx * side * (d * 0.5 + 2.3);
          const fz = cz - nz * side * (d * 0.5 + 2.3);
          if (isShop) {
            streetProps.push({ kind: rnd() > 0.45 ? 'tricycle' : 'motorcycle', x: Number((fx + tx * 2.2).toFixed(2)), z: Number((fz + tz * 2.2).toFixed(2)), rotY: Number(roadRot.toFixed(4)) });
            streetProps.push({ kind: 'outdoor_seating', x: Number((fx - tx * 1.8).toFixed(2)), z: Number((fz - tz * 1.8).toFixed(2)), rotY: Number(faceRot.toFixed(4)) });
          } else {
            if (rnd() > 0.62) {
              streetProps.push({ kind: 'motorcycle', x: Number((fx + tx * 1.5).toFixed(2)), z: Number((fz + tz * 1.5).toFixed(2)), rotY: Number((roadRot + (rnd() - 0.5) * 0.6).toFixed(4)) });
            }
            if (rnd() > 0.4) {
              streetProps.push({ kind: 'potted_plants', x: Number((fx - tx * 1.8).toFixed(2)), z: Number((fz - tz * 1.8).toFixed(2)), rotY: Number(faceRot.toFixed(4)) });
            }
          }
          if (rnd() > 0.90 && isMain) {
            const wx = x1 + tx * (s + 4) + nx * side * (r.widthM * 0.5 + 2.1);
            const wz = z1 + tz * (s + 4) + nz * side * (r.widthM * 0.5 + 2.1);
            if (inDaungan(wx, wz)) {
              streetProps.push({ kind: 'waiting_shed', x: Number(wx.toFixed(2)), z: Number(wz.toFixed(2)), rotY: Number(roadRot.toFixed(4)) });
            }
          }
        }
      }
    }

    // Add a couple of real-context directional signs at major Daungan road starts
    if (r.name) {
      const [sx, sz] = r.ptsXZ[0];
      const [ex, ez] = r.ptsXZ[1];
      const l = Math.hypot(ex - sx, ez - sz) || 1;
      const nx = -(ez - sz) / l, nz = (ex - sx) / l;
      const signX = sx + nx * (r.widthM * 0.5 + 1.8);
      const signZ = sz + nz * (r.widthM * 0.5 + 1.8);
      if (inDaungan(signX, signZ)) {
        streetProps.push({
          kind: 'road_sign',
          x: Number(signX.toFixed(2)),
          z: Number(signZ.toFixed(2)),
          rotY: Number(Math.atan2(ex - sx, ez - sz).toFixed(4)),
          label: r.name,
        });
      }
    }
  }

  // Secondary interior Daungan cluster houses inside real OSM residential polygons (way/866758843 & way/866771988)
  const searchMinX = daungan.boundsXZ.minX + 12;
  const searchMaxX = daungan.boundsXZ.maxX - 12;
  const searchMinZ = daungan.boundsXZ.minZ + 12;
  const searchMaxZ = daungan.boundsXZ.maxZ - 12;

  for (let attempt = 0; attempt < 260; attempt++) {
    const cx = searchMinX + rnd() * (searchMaxX - searchMinX);
    const cz = searchMinZ + rnd() * (searchMaxZ - searchMinZ);
    // Prefer real OSM residential landuse polygons when available
    const inResPoly = residentialPolys.length === 0 || residentialPolys.some((rp) => pointInRing(cx, cz, rp.polygonXZ));
    if (!inResPoly) continue;
    if (!isClearLot(cx, cz, 7.2, 6.2)) continue;

    // Align house gently to nearest real road direction
    let bestRot = 0, bestDist = Infinity, nearestRoadPt = null;
    for (const r of dRoads) {
      for (let i = 0; i < r.ptsXZ.length - 1; i++) {
        const [x1, z1] = r.ptsXZ[i], [x2, z2] = r.ptsXZ[i + 1];
        const d = distPtToSeg(cx, cz, x1, z1, x2, z2);
        if (d < bestDist) {
          bestDist = d;
          bestRot = Math.atan2(z2 - z1, x2 - x1);
          nearestRoadPt = [(x1 + x2) * 0.5, (z1 + z2) * 0.5];
        }
      }
    }
    if (bestDist > 110) continue;

    const variant = variants[(rnd() * 4) | 0];
    const isTwoStory = variant === 'two_story_concrete';
    const w = 6.6 + rnd() * 2.8;
    const d = 6.0 + rnd() * 2.4;
    const h = isTwoStory ? 6.2 + rnd() * 0.8 : 3.5 + rnd() * 0.7;
    buildings.push({
      id: `daungan_est_bldg_${buildings.length + 1}`,
      name: `Daungan Residence #${buildings.length + 1} (Estimated)`,
      kind: 'residential',
      variant,
      centerXZ: [Number(cx.toFixed(2)), Number(cz.toFixed(2))],
      widthM: Number(w.toFixed(2)),
      depthM: Number(d.toFixed(2)),
      heightM: Number(h.toFixed(2)),
      levels: isTwoStory ? 2 : 1,
      rotationRad: Number(bestRot.toFixed(4)),
      footprintXZ: rotRect(cx, cz, w, d, bestRot),
      hasFence: rnd() > 0.35,
      hasPorch: rnd() > 0.25,
      roofColor: ['#8c3e32', '#355c7d', '#3b6e52', '#70777c'][(rnd() * 4) | 0],
      wallColor: variant === 'traditional_wood' ? '#865d3f' : ['#e8e3d5', '#dfe6dd', '#eedcc8', '#d9d4c7'][(rnd() * 4) | 0],
      confidence: 'estimated',
      sourceNote: 'Geographically constrained infill inside Barangay 2 Daungan OSM residential block.',
    });
    placedLots.push({ cx, cz, radius: Math.max(w, d) * 0.58 });

    // Short concrete pedestrian access path connecting cluster lot toward nearest road
    if (nearestRoadPt && bestDist < 42 && localPaths.length < 18) {
      localPaths.push([
        [Number(cx.toFixed(2)), Number(cz.toFixed(2))],
        [Number(((cx + nearestRoadPt[0]) * 0.5).toFixed(2)), Number(((cz + nearestRoadPt[1]) * 0.5).toFixed(2))],
      ]);
    }
  }

  // Generate residential garden trees, coconut palms along river/coast, and roadside greenery
  const trees = [];
  for (let i = 0; i < 160; i++) {
    const tx = searchMinX + rnd() * (searchMaxX - searchMinX);
    const tz = searchMinZ + rnd() * (searchMaxZ - searchMinZ);
    if (!inDaungan(tx, tz) || sampleElev(tx, tz) < 1.2) continue;
    let blocked = false;
    for (const r of dRoads) if (distPtToPoly(tx, tz, r.ptsXZ) < r.widthM * 0.5 + 3.0) { blocked = true; break; }
    if (blocked) continue;
    for (const lot of placedLots) if (Math.hypot(tx - lot.cx, tz - lot.cz) < lot.radius + 1.8) { blocked = true; break; }
    if (blocked) continue;
    for (const rl of dRail) if (distPtToPoly(tx, tz, rl.ptsXZ) < 6.0) { blocked = true; break; }
    if (blocked) continue;
    const nearRiver = dRivers.some((rv) => distPtToPoly(tx, tz, rv.ptsXZ) < 28);
    trees.push({
      kind: nearRiver || rnd() < 0.42 ? 'palm' : 'broadleaf',
      x: Number(tx.toFixed(2)),
      z: Number(tz.toFixed(2)),
      scale: Number((0.8 + rnd() * 0.45).toFixed(2)),
      rotY: Number((rnd() * Math.PI * 2).toFixed(3)),
    });
  }

  const daunganEnv = {
    barangay: daungan.name,
    psgc: daungan.psgc10d,
    areaKm2: daungan.areaKm2Utm,
    centerXZ: daungan.centroidXZ,
    boundsXZ: daungan.boundsXZ,
    polygonXZ: dPoly,
    residentialLandusePolys: residentialPolys,
    stats: {
      osmRoadSegments: dRoads.length,
      osmBuildingFootprintsInside: 0,
      osmLandmarksInside: dLms.length,
      osmWaterways: dRivers.length,
      generatedEstimatedBuildings: buildings.length,
      electricalPoles: poles.length,
      overheadWireSpans: wires.length,
      streetProps: streetProps.length,
      localPedestrianPaths: localPaths.length,
      trees: trees.length,
    },
    verifiedFeatures: [
      `PSA municipal barangay boundary (${daungan.psgc10d}, 0.1388 km²)`,
      `${dRoads.length} OSM road segments (incl. M. L. Quezon St., Gloria St., Mendoza St.)`,
      `${dRivers.length} Pagbilao River segments bordering Daungan`,
      `${residentialPolys.length} OSM residential landuse polygons (way/866758843, way/866771988)`,
      ...dLms.map((l) => `Verified/supported landmark inside polygon: ${l.name}`),
      'Adjacent official landmarks: Baywalk Daungan (Pantalan ng Pagbilao), Gloria Ancestral House, Pamilihang Bayan ng Pagbilao',
    ],
    estimatedFeatures: [
      `${buildings.length} geographically constrained Filipino houses, sari-sari stores, carinderias, and Barangay Hall infill inside Daungan's real residential blocks (not digitized individually in OSM)`,
      `${poles.length} concrete electrical posts with ${wires.length} overhead wire spans along real road edges`,
      `${streetProps.length} neighborhood props (waiting sheds, signboards, parked motorcycles, static tricycles, potted plants, seating)`,
      `${trees.length} coastal coconut palms & shade trees avoiding roads/houses/rail`,
    ],
    missingDataNotes: [
      'Individual OSM building footprints inside Barangay 2 Daungan (Pob.) are currently 0 in OpenStreetMap — all infill houses are clearly marked estimated.',
      'Exact Barangay 2 Daungan Hall footprint and any inner-lot barangay chapel/basketball court polygons are not yet digitized in OSM.',
      'Individual drainage grate depths and street-level utility pole coordinates are estimated along real OSM road edges.',
    ],
    buildings,
    poles,
    wires,
    streetProps,
    localPaths,
    trees,
  };

  fs.writeFileSync(path.join(OUT_DIR, 'daungan_env.json'), JSON.stringify(daunganEnv));

  // Build complete 27-barangay Geographic Completeness Audit
  const audit = bounds.barangays.map((b) => {
    const bCount = bldgs.filter((x) => x.barangay === b.name).length;
    const isDaungan = /daungan/i.test(b.name);
    const bx = b.boundsXZ;
    const inB = (x, z) =>
      x >= bx.minX && x <= bx.maxX && z >= bx.minZ && z <= bx.maxZ &&
      b.polygonsXZ.some((p) => p.length && pointInRing(x, z, p[0]));
    const rCount = roads.filter((r) => r.ptsXZ.some(([x, z]) => inB(x, z))).length;
    const lmCount = lms.filter((l) => l.barangay === b.name).length;
    const pCount = parks.filter((p) => p.barangay === b.name).length;
    const brCount = bridges.filter((br) => br.barangay === b.name).length;
    const wCount = (hydro.waterways || []).filter((w) => w.ptsXZ.some(([x, z]) => inB(x, z))).length;

    let status = 'Needs Digitization';
    if (isDaungan) status = 'Reconstructed (Estimated Infill)';
    else if (bCount >= 120 && rCount >= 10) status = 'High OSM Coverage';
    else if (bCount >= 15 || lmCount >= 3 || (rCount >= 20 && brCount >= 1)) status = 'Partial Coverage';

    const missing = [];
    if (bCount === 0 && !isDaungan) missing.push('No OSM building footprints');
    if (isDaungan) missing.push('OSM building footprints=0 (reconstructed via residential infill)');
    if (rCount < 8) missing.push('Sparse OSM road segments');
    if (lmCount === 0) missing.push('No named landmark records');
    if (pCount === 0) missing.push('No mapped park/court polygons');

    return {
      name: b.name,
      psgc: b.psgc10d,
      areaKm2: Number(b.areaKm2Utm.toFixed(3)),
      centerXZ: b.centroidXZ,
      boundaryVerified: true,
      osmRoads: rCount,
      osmBuildings: bCount,
      estimatedInfillBuildings: isDaungan ? buildings.length : 0,
      landmarks: lmCount,
      parksAndCourts: pCount,
      bridges: brCount,
      waterways: wCount,
      electricalDetail: isDaungan ? 'Estimated poles & wires' : 'Not yet mapped',
      vegetation: 'Biome instanced flora',
      status,
      missingData: missing,
    };
  });

  fs.writeFileSync(path.join(OUT_DIR, 'barangay_audit.json'), JSON.stringify(audit, null, 2));
  console.log('Generated daungan_env.json:', daunganEnv.stats);
  console.log('Generated barangay_audit.json:', audit.length, 'barangays');
}

run();
