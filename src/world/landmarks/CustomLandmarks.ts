import * as THREE from 'three';
import type { BuildingRecord, LandmarkRecord } from '../../types/game';
import type { TerrainSystem } from '../TerrainSystem';

function makeCanvasTex(w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function getStainedGlassTexture(): THREE.CanvasTexture {
  return makeCanvasTex(128, 256, (ctx) => {
    ctx.fillStyle = '#1d2735';
    ctx.fillRect(0, 0, 128, 256);
    const cols = ['#c9423d', '#e8aa38', '#2f6ea8', '#3c8c62', '#8c4fa0', '#f0cf65'];
    for (let y = 0; y < 256; y += 22) {
      for (let x = 0; x < 128; x += 18) {
        ctx.fillStyle = cols[((x / 18 + y / 22) | 0) % cols.length];
        ctx.fillRect(x + 2, y + 2, 14, 18);
      }
    }
    ctx.strokeStyle = '#1a1d21';
    ctx.lineWidth = 4;
    ctx.strokeRect(4, 4, 120, 248);
    // Cross lead motif
    ctx.beginPath();
    ctx.moveTo(64, 0);
    ctx.lineTo(64, 256);
    ctx.moveTo(0, 100);
    ctx.lineTo(128, 100);
    ctx.stroke();
  });
}

function getMarcosMuralTexture(): THREE.CanvasTexture {
  return makeCanvasTex(512, 128, (ctx) => {
    ctx.fillStyle = '#8ec5e8';
    ctx.fillRect(0, 0, 512, 68);
    ctx.fillStyle = '#c9d86c';
    ctx.fillRect(0, 68, 512, 60);
    // Subtle rolling Quezon hills mural
    ctx.fillStyle = '#4e8a4f';
    ctx.beginPath();
    ctx.moveTo(0, 128);
    ctx.quadraticCurveTo(90, 58, 190, 92);
    ctx.quadraticCurveTo(310, 42, 420, 88);
    ctx.quadraticCurveTo(475, 65, 512, 95);
    ctx.lineTo(512, 128);
    ctx.closePath();
    ctx.fill();
    // 5-classroom steel windows
    for (let i = 0; i < 5; i++) {
      const wx = 18 + i * 98;
      ctx.fillStyle = '#2d3b42';
      ctx.fillRect(wx, 28, 56, 36);
      ctx.fillStyle = '#557b8c';
      ctx.fillRect(wx + 3, 31, 50, 30);
      ctx.fillStyle = '#755033';
      ctx.fillRect(wx + 60, 44, 22, 80);
    }
  });
}

function getCapizWindowTexture(wallHex: string, woodHex: string): THREE.CanvasTexture {
  return makeCanvasTex(128, 128, (ctx) => {
    ctx.fillStyle = wallHex;
    ctx.fillRect(0, 0, 128, 128);
    ctx.fillStyle = woodHex;
    ctx.fillRect(18, 18, 92, 68);
    for (let x = 22; x < 106; x += 14) {
      for (let y = 22; y < 82; y += 14) {
        ctx.fillStyle = '#e8e2d0';
        ctx.fillRect(x, y, 12, 12);
      }
    }
    // Ventanilla slats below window
    ctx.fillStyle = woodHex;
    ctx.fillRect(18, 92, 92, 24);
    ctx.fillStyle = '#2e211a';
    for (let x = 24; x < 104; x += 10) {
      ctx.fillRect(x, 96, 4, 16);
    }
  });
}

function getPhilippineFlagTexture(): THREE.CanvasTexture {
  return makeCanvasTex(128, 64, (ctx) => {
    ctx.fillStyle = '#0038a8';
    ctx.fillRect(0, 0, 128, 32);
    ctx.fillStyle = '#ce1126';
    ctx.fillRect(0, 32, 128, 32);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(52, 32);
    ctx.lineTo(0, 64);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#fcd116';
    ctx.beginPath();
    ctx.arc(17, 32, 7, 0, Math.PI * 2);
    ctx.fill();
  });
}

function createPlinth(w: number, d: number, depthDown: number, mat: THREE.Material): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, depthDown, d), mat);
  m.position.y = -depthDown * 0.5;
  m.receiveShadow = true;
  return m;
}

function createCross(size: number, mat: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  const v = new THREE.Mesh(new THREE.BoxGeometry(size * 0.16, size, size * 0.16), mat);
  v.position.y = size * 0.5;
  const h = new THREE.Mesh(new THREE.BoxGeometry(size * 0.65, size * 0.16, size * 0.16), mat);
  h.position.y = size * 0.72;
  g.add(v, h);
  return g;
}

/**
 * Shared footprint-aligned foundation sampling so custom landmark models never float on slopes.
 */
function sampleFootprintGround(cx: number, cz: number, radiusM: number, terrain: TerrainSystem): { groundY: number; depthDown: number } {
  let minY = terrain.getSurfaceY(cx, cz);
  let maxY = minY;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const y = terrain.getSurfaceY(cx + Math.cos(a) * radiusM, cz + Math.sin(a) * radiusM);
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  return { groundY: maxY, depthDown: Math.max(1.8, maxY - minY + 1.5) };
}

/**
 * Build a dedicated custom 3D model for a verified Pagbilao building footprint (OSM-matched).
 */
export function buildCustomBuildingLandmark(
  b: BuildingRecord,
  terrain: TerrainSystem,
): THREE.Group {
  const grp = new THREE.Group();
  grp.name = `custom_${b.customModelId}`;
  const [cx, cz] = b.centerXZ;
  const { groundY, depthDown } = sampleFootprintGround(cx, cz, Math.min(28, Math.sqrt(b.areaM2) * 0.55), terrain);
  grp.position.set(cx, groundY, cz);
  grp.rotation.y = -b.rotationRad;
  grp.userData = { inspectKind: 'building', buildingId: b.id, building: b };

  // Compute oriented local footprint extents
  const cos = Math.cos(b.rotationRad);
  const sin = Math.sin(b.rotationRad);
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const [px, pz] of b.footprintXZ) {
    const dx = px - cx, dz = pz - cz;
    const lx = dx * cos + dz * sin;
    const lz = -dx * sin + dz * cos;
    if (lx < minX) minX = lx;
    if (lx > maxX) maxX = lx;
    if (lz < minZ) minZ = lz;
    if (lz > maxZ) maxZ = lz;
  }
  const L = Math.max(8, maxX - minX);
  const W = Math.max(6, maxZ - minZ);

  const stoneMat = new THREE.MeshStandardMaterial({ color: 0xc8bba4, roughness: 0.92, metalness: 0.04 });
  const whiteMat = new THREE.MeshStandardMaterial({ color: 0xeae7df, roughness: 0.78, metalness: 0.05 });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0x9f927a, roughness: 0.88, metalness: 0.04 });
  const roofRed = new THREE.MeshStandardMaterial({ color: 0x913b31, roughness: 0.52, metalness: 0.34 });
  const roofBlue = new THREE.MeshStandardMaterial({ color: 0x2f5378, roughness: 0.5, metalness: 0.35 });
  const dohTeal = new THREE.MeshStandardMaterial({ color: 0x1e837a, roughness: 0.65, metalness: 0.1 });
  const bronzeMat = new THREE.MeshStandardMaterial({ color: 0x7b5e2e, roughness: 0.42, metalness: 0.72 });
  const plinthMat = new THREE.MeshStandardMaterial({ color: 0x7a7973, roughness: 0.95 });

  grp.add(createPlinth(L + 1.2, W + 1.2, depthDown, plinthMat));

  if (b.customModelId === 'st_catherine_parish') {
    // Cruciform adobe Spanish colonial church with 40-ft (12.2m) bell tower + bells
    const naveH = 8.4;
    const nave = new THREE.Mesh(new THREE.BoxGeometry(L * 0.92, naveH, W * 0.52), stoneMat);
    nave.position.y = naveH * 0.5;
    nave.castShadow = true;
    nave.receiveShadow = true;
    grp.add(nave);

    // Transept cross arm
    const transept = new THREE.Mesh(new THREE.BoxGeometry(L * 0.28, naveH - 0.3, W * 0.92), stoneMat);
    transept.position.set(L * 0.14, (naveH - 0.3) * 0.5, 0);
    transept.castShadow = true;
    grp.add(transept);

    // Gable pitched roof over nave
    const roofShape = new THREE.Shape();
    roofShape.moveTo(-W * 0.29, 0);
    roofShape.lineTo(0, 3.2);
    roofShape.lineTo(W * 0.29, 0);
    roofShape.closePath();
    const rGeo = new THREE.ExtrudeGeometry(roofShape, { depth: L * 0.96, bevelEnabled: false });
    rGeo.rotateY(Math.PI / 2);
    const naveRoof = new THREE.Mesh(rGeo, roofRed);
    naveRoof.position.set(-L * 0.48, naveH, 0);
    naveRoof.castShadow = true;
    grp.add(naveRoof);

    // Transept roof
    const trShape = new THREE.Shape();
    trShape.moveTo(-L * 0.16, 0);
    trShape.lineTo(0, 2.7);
    trShape.lineTo(L * 0.16, 0);
    trShape.closePath();
    const trGeo = new THREE.ExtrudeGeometry(trShape, { depth: W * 0.96, bevelEnabled: false });
    const trRoof = new THREE.Mesh(trGeo, roofRed);
    trRoof.position.set(L * 0.14, naveH - 0.3, -W * 0.48);
    trRoof.castShadow = true;
    grp.add(trRoof);

    // Colonial pediment facade + pilasters + arched portal + rose window
    const facX = -L * 0.47;
    const pedShape = new THREE.Shape();
    pedShape.moveTo(-W * 0.27, 0);
    pedShape.lineTo(-W * 0.12, 3.4);
    pedShape.lineTo(0, 4.4);
    pedShape.lineTo(W * 0.12, 3.4);
    pedShape.lineTo(W * 0.27, 0);
    pedShape.closePath();
    const pedGeo = new THREE.ExtrudeGeometry(pedShape, { depth: 0.9, bevelEnabled: false });
    pedGeo.rotateY(Math.PI / 2);
    const ped = new THREE.Mesh(pedGeo, stoneMat);
    ped.position.set(facX - 0.4, naveH - 0.4, 0);
    grp.add(ped);

    for (const pz of [-W * 0.22, -W * 0.09, W * 0.09, W * 0.22]) {
      const pil = new THREE.Mesh(new THREE.BoxGeometry(0.65, naveH + 0.6, 0.8), trimMat);
      pil.position.set(facX - 0.35, (naveH + 0.6) * 0.5, pz);
      grp.add(pil);
    }
    const door = new THREE.Mesh(
      new THREE.BoxGeometry(0.35, 3.8, 2.8),
      new THREE.MeshStandardMaterial({ color: 0x452d1e, roughness: 0.85 }),
    );
    door.position.set(facX - 0.48, 1.9, 0);
    grp.add(door);
    const rose = new THREE.Mesh(
      new THREE.CylinderGeometry(1.15, 1.15, 0.3, 16),
      new THREE.MeshStandardMaterial({ color: 0x3b4d63, roughness: 0.4, metalness: 0.3 }),
    );
    rose.rotation.z = Math.PI / 2;
    rose.position.set(facX - 0.48, 6.2, 0);
    grp.add(rose);

    // 40-ft (12.2 m) tiered adobe bell tower with belfry + bronze bell
    const tx = facX + 2.4;
    const tz = W * 0.34;
    const baseT = new THREE.Mesh(new THREE.BoxGeometry(4.4, 7.6, 4.4), stoneMat);
    baseT.position.set(tx, 3.8, tz);
    baseT.castShadow = true;
    const midT = new THREE.Mesh(new THREE.BoxGeometry(3.8, 3.4, 3.8), stoneMat);
    midT.position.set(tx, 9.3, tz);
    midT.castShadow = true;
    const belfryBase = new THREE.Mesh(new THREE.BoxGeometry(3.3, 0.5, 3.3), trimMat);
    belfryBase.position.set(tx, 11.1, tz);
    // 4 corner piers for open belfry
    for (const dx of [-1.25, 1.25]) {
      for (const dz of [-1.25, 1.25]) {
        const p = new THREE.Mesh(new THREE.BoxGeometry(0.55, 2.6, 0.55), stoneMat);
        p.position.set(tx + dx, 12.6, tz + dz);
        grp.add(p);
      }
    }
    const bell = new THREE.Mesh(new THREE.ConeGeometry(0.52, 0.85, 10), bronzeMat);
    bell.position.set(tx, 12.3, tz);
    const dome = new THREE.Mesh(new THREE.ConeGeometry(2.6, 2.4, 4), roofRed);
    dome.position.set(tx, 15.1, tz);
    dome.rotation.y = Math.PI / 4;
    dome.castShadow = true;
    const cross = createCross(1.8, bronzeMat);
    cross.position.set(tx, 16.2, tz);
    grp.add(baseT, midT, belfryBase, bell, dome, cross);

    const fCross = createCross(1.6, bronzeMat);
    fCross.position.set(facX, naveH + 4.0, 0);
    grp.add(fCross);
  } else if (b.customModelId === 'pagbilao_municipal_hall') {
    // 1927 historic neoclassical municipal building with colonnade, portico & Philippine flag
    const h = 8.2;
    const body = new THREE.Mesh(new THREE.BoxGeometry(L * 0.96, h, W * 0.86), whiteMat);
    body.position.y = h * 0.5;
    body.castShadow = true;
    body.receiveShadow = true;
    grp.add(body);

    const cornice = new THREE.Mesh(new THREE.BoxGeometry(L * 1.0, 0.55, W * 0.9), trimMat);
    cornice.position.y = h + 0.1;
    grp.add(cornice);

    // Classic hipped blue roof
    const hipGeo = new THREE.ConeGeometry(Math.max(L, W) * 0.62, 3.2, 4);
    hipGeo.rotateY(Math.PI / 4);
    hipGeo.scale(L / Math.max(L, W), 1, W / Math.max(L, W));
    const roof = new THREE.Mesh(hipGeo, roofBlue);
    roof.position.y = h + 1.85;
    roof.castShadow = true;
    grp.add(roof);

    // Front portico colonnade
    const frontZ = -W * 0.43 - 1.6;
    const porticoDeck = new THREE.Mesh(new THREE.BoxGeometry(10.5, 0.6, 3.4), plinthMat);
    porticoDeck.position.set(0, 0.3, frontZ);
    const porticoTop = new THREE.Mesh(new THREE.BoxGeometry(11.0, 0.8, 3.8), whiteMat);
    porticoTop.position.set(0, 4.4, frontZ);
    for (const cx2 of [-4.2, -1.4, 1.4, 4.2]) {
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.36, 4.1, 10), whiteMat);
      col.position.set(cx2, 2.35, frontZ - 1.1);
      col.castShadow = true;
      grp.add(col);
    }
    const pediment = new THREE.Mesh(new THREE.ConeGeometry(5.8, 1.8, 3), whiteMat);
    pediment.scale.set(1.15, 1, 0.25);
    pediment.position.set(0, 5.65, frontZ - 1.2);
    grp.add(porticoDeck, porticoTop, pediment);

    // Row of classic recessed civic windows
    const winMat = new THREE.MeshStandardMaterial({ color: 0x354d5f, roughness: 0.35, metalness: 0.35 });
    for (let i = -3; i <= 3; i++) {
      for (const fy of [2.1, 5.6]) {
        const w1 = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.9, 0.2), winMat);
        w1.position.set(i * (L * 0.12), fy, -W * 0.435);
        const w2 = w1.clone();
        w2.position.z = W * 0.435;
        grp.add(w1, w2);
      }
    }

    // Front flagpole with Philippine flag
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.09, 10.5, 8), new THREE.MeshStandardMaterial({ color: 0xd0d4d8, metalness: 0.6, roughness: 0.3 }));
    pole.position.set(0, 5.25, frontZ - 5.5);
    const flag = new THREE.Mesh(
      new THREE.PlaneGeometry(2.4, 1.2),
      new THREE.MeshStandardMaterial({ map: getPhilippineFlagTexture(), side: THREE.DoubleSide }),
    );
    flag.position.set(1.2, 9.7, frontZ - 5.5);
    grp.add(pole, flag);
  } else if (b.customModelId === 'pagbilao_rhu') {
    const h = 6.2;
    const body = new THREE.Mesh(new THREE.BoxGeometry(L * 0.94, h, W * 0.9), whiteMat);
    body.position.y = h * 0.5;
    body.castShadow = true;
    const fascia = new THREE.Mesh(new THREE.BoxGeometry(L * 0.98, 0.75, W * 0.94), dohTeal);
    fascia.position.y = h - 0.1;
    const roof = new THREE.Mesh(new THREE.BoxGeometry(L * 1.0, 0.45, W * 0.98), new THREE.MeshStandardMaterial({ color: 0x6f7b82, roughness: 0.6 }));
    roof.position.y = h + 0.4;
    const canopy = new THREE.Mesh(new THREE.BoxGeometry(6.2, 0.4, 3.4), dohTeal);
    canopy.position.set(0, 3.4, -W * 0.45 - 1.5);
    const crossV = new THREE.Mesh(new THREE.BoxGeometry(0.45, 1.5, 0.2), new THREE.MeshStandardMaterial({ color: 0xd63939 }));
    crossV.position.set(0, h + 1.0, -W * 0.45);
    const crossH = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.45, 0.2), new THREE.MeshStandardMaterial({ color: 0xd63939 }));
    crossH.position.set(0, h + 1.0, -W * 0.45);
    grp.add(body, fascia, roof, canopy, crossV, crossH);
  } else if (b.customModelId === 'sentrong_pangkabuhayan') {
    const h = 6.8;
    const body = new THREE.Mesh(new THREE.BoxGeometry(L * 0.94, h, W * 0.88), whiteMat);
    body.position.y = h * 0.5;
    body.castShadow = true;
    const band = new THREE.Mesh(new THREE.BoxGeometry(L * 0.96, 0.6, W * 0.9), new THREE.MeshStandardMaterial({ color: 0xd99b43, roughness: 0.55 }));
    band.position.y = 3.5;
    const roof = new THREE.Mesh(new THREE.BoxGeometry(L * 1.0, 0.5, W * 0.96), roofBlue);
    roof.position.y = h + 0.25;
    grp.add(body, band, roof);
  } else if (b.customModelId === 'pamilihang_bayan') {
    // 1916 Pamilihang Bayan ng Pagbilao: expansive open concrete stalls + red corrugated GI monitor roof
    const wallLow = new THREE.Mesh(new THREE.BoxGeometry(L * 0.98, 1.2, W * 0.96), new THREE.MeshStandardMaterial({ color: 0xe8e8e2, roughness: 0.6 }));
    wallLow.position.y = 0.6;
    grp.add(wallLow);

    // Concrete market columns around perimeter & center aisle
    const colsX = Math.max(3, Math.floor(L / 6));
    const colsZ = Math.max(2, Math.floor(W / 6));
    for (let ix = 0; ix <= colsX; ix++) {
      for (let iz = 0; iz <= colsZ; iz++) {
        if (ix > 0 && ix < colsX && iz > 0 && iz < colsZ && iz !== Math.floor(colsZ / 2)) continue;
        const px = -L * 0.46 + (ix / colsX) * L * 0.92;
        const pz = -W * 0.45 + (iz / colsZ) * W * 0.9;
        const col = new THREE.Mesh(new THREE.BoxGeometry(0.45, 4.8, 0.45), whiteMat);
        col.position.set(px, 2.4, pz);
        col.castShadow = true;
        grp.add(col);
      }
    }

    // Main red GI pitched roof
    const mShape = new THREE.Shape();
    mShape.moveTo(-W * 0.52, 0);
    mShape.lineTo(0, 2.9);
    mShape.lineTo(W * 0.52, 0);
    mShape.closePath();
    const mGeo = new THREE.ExtrudeGeometry(mShape, { depth: L * 1.02, bevelEnabled: false });
    mGeo.rotateY(Math.PI / 2);
    const mRoof = new THREE.Mesh(mGeo, roofRed);
    mRoof.position.set(-L * 0.51, 4.6, 0);
    mRoof.castShadow = true;
    grp.add(mRoof);

    // Raised ventilation monitor ridge
    const mon = new THREE.Mesh(new THREE.BoxGeometry(L * 0.88, 1.1, W * 0.22), roofRed);
    mon.position.set(0, 7.6, 0);
    grp.add(mon);

    // Internal concrete market stall benches
    const stallMat = new THREE.MeshStandardMaterial({ color: 0xf0efeb, roughness: 0.45 });
    for (let r = -1; r <= 1; r++) {
      const bench = new THREE.Mesh(new THREE.BoxGeometry(L * 0.78, 0.9, 1.6), stallMat);
      bench.position.set(0, 0.45, r * (W * 0.24));
      grp.add(bench);
    }
  } else if (b.customModelId === 'saint_anne_shrine') {
    // Rectangular church with vibrant stained-glass facade and 5-level bell tower
    const h = 8.8;
    const nave = new THREE.Mesh(new THREE.BoxGeometry(L * 0.92, h, W * 0.86), whiteMat);
    nave.position.y = h * 0.5;
    nave.castShadow = true;
    grp.add(nave);

    const glass = new THREE.Mesh(
      new THREE.PlaneGeometry(W * 0.52, h * 0.72),
      new THREE.MeshStandardMaterial({ map: getStainedGlassTexture(), roughness: 0.2, metalness: 0.25 }),
    );
    glass.rotation.y = -Math.PI / 2;
    glass.position.set(-L * 0.465, h * 0.5, 0);
    grp.add(glass);

    const rShape = new THREE.Shape();
    rShape.moveTo(-W * 0.46, 0);
    rShape.lineTo(0, 3.0);
    rShape.lineTo(W * 0.46, 0);
    rShape.closePath();
    const rGeo = new THREE.ExtrudeGeometry(rShape, { depth: L * 0.96, bevelEnabled: false });
    rGeo.rotateY(Math.PI / 2);
    const roof = new THREE.Mesh(rGeo, roofRed);
    roof.position.set(-L * 0.48, h, 0);
    roof.castShadow = true;
    grp.add(roof);

    // 5-level tiered bell tower
    const tx = -L * 0.42;
    const tz = -W * 0.48;
    let curY = 0;
    for (let lv = 0; lv < 5; lv++) {
      const sz = 4.2 - lv * 0.48;
      const th = 2.8 - lv * 0.16;
      const tier = new THREE.Mesh(new THREE.BoxGeometry(sz, th, sz), lv % 2 === 0 ? whiteMat : trimMat);
      tier.position.set(tx, curY + th * 0.5, tz);
      tier.castShadow = true;
      grp.add(tier);
      curY += th;
    }
    const spire = new THREE.Mesh(new THREE.ConeGeometry(1.5, 2.2, 4), roofRed);
    spire.position.set(tx, curY + 1.1, tz);
    spire.rotation.y = Math.PI / 4;
    const cross = createCross(1.6, bronzeMat);
    cross.position.set(tx, curY + 2.1, tz);
    grp.add(spire, cross);
  }

  return grp;
}

/**
 * Build standalone custom 3D heritage/civic landmarks positioned at verified point coordinates
 * (e.g. Pagbilao Fire Station, PNP Police, Incomplete PNR Station Ruins, Ancestral Houses, Baywalk, School heritage buildings).
 */
export function buildStandaloneCustomLandmark(
  lm: LandmarkRecord,
  terrain: TerrainSystem,
): THREE.Group | null {
  const id = lm.customModelId;
  if (!id || id.startsWith('br_hist_')) return null;
  // Skip models already rendered as footprint-aligned custom buildings
  if (lm.linkedBuildingId) return null;

  const [cx, cz] = lm.worldXZ;
  const { groundY, depthDown } = sampleFootprintGround(cx, cz, 10, terrain);
  const grp = new THREE.Group();
  grp.name = `standalone_${id}`;
  grp.position.set(cx, groundY, cz);
  grp.userData = { inspectKind: 'landmark', landmark: lm };

  const concrete = new THREE.MeshStandardMaterial({ color: 0xbcbab2, roughness: 0.92 });
  const weathered = new THREE.MeshStandardMaterial({ color: 0x7c7469, roughness: 0.96 });
  const wood = new THREE.MeshStandardMaterial({ color: 0x5c3c27, roughness: 0.88 });
  const chocolate = new THREE.MeshStandardMaterial({ color: 0x4b3123, roughness: 0.84 });
  const rust = new THREE.MeshStandardMaterial({ color: 0x6e3a28, roughness: 0.78, metalness: 0.45 });
  const bfpRed = new THREE.MeshStandardMaterial({ color: 0xab2a25, roughness: 0.52, metalness: 0.2 });
  const pnpBlue = new THREE.MeshStandardMaterial({ color: 0x1c3d72, roughness: 0.52, metalness: 0.2 });
  const whiteMat = new THREE.MeshStandardMaterial({ color: 0xeae7df, roughness: 0.75 });
  const roofGreen = new THREE.MeshStandardMaterial({ color: 0x2f6845, roughness: 0.56, metalness: 0.28 });
  const roofRed = new THREE.MeshStandardMaterial({ color: 0x8d3a30, roughness: 0.56, metalness: 0.3 });

  if (id === 'pagbilao_fire_station') {
    grp.add(createPlinth(14, 12, depthDown, weathered));
    const hall = new THREE.Mesh(new THREE.BoxGeometry(13, 6.2, 10.5), whiteMat);
    hall.position.y = 3.1;
    hall.castShadow = true;
    const redBand = new THREE.Mesh(new THREE.BoxGeometry(13.3, 1.3, 10.8), bfpRed);
    redBand.position.y = 5.4;
    const baseBand = new THREE.Mesh(new THREE.BoxGeometry(13.2, 1.1, 10.7), bfpRed);
    baseBand.position.y = 0.55;
    // Twin apparatus bay doors
    for (const bx of [-3.1, 2.2]) {
      const door = new THREE.Mesh(new THREE.BoxGeometry(3.8, 3.8, 0.25), new THREE.MeshStandardMaterial({ color: 0x3b3d42, roughness: 0.4, metalness: 0.6 }));
      door.position.set(bx, 1.9, 5.26);
      grp.add(door);
    }
    // Hose / watch tower
    const tower = new THREE.Mesh(new THREE.BoxGeometry(3.2, 10.4, 3.2), bfpRed);
    tower.position.set(5.2, 5.2, -3.4);
    tower.castShadow = true;
    grp.add(hall, redBand, baseBand, tower);
  } else if (id === 'pagbilao_police_station') {
    grp.add(createPlinth(13, 10, depthDown, weathered));
    const body = new THREE.Mesh(new THREE.BoxGeometry(12.2, 6.0, 9.2), whiteMat);
    body.position.y = 3.0;
    body.castShadow = true;
    const blueFascia = new THREE.Mesh(new THREE.BoxGeometry(12.6, 1.2, 9.6), pnpBlue);
    blueFascia.position.y = 5.5;
    const portico = new THREE.Mesh(new THREE.BoxGeometry(5.5, 0.5, 3.0), pnpBlue);
    portico.position.set(0, 3.4, 5.5);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.08, 8.5, 8), whiteMat);
    pole.position.set(-4.8, 4.25, 6.4);
    grp.add(body, blueFascia, portico, pole);
  } else if (id === 'pagbilao_railroad_ruin') {
    // Faithfully reflects official tourism report: ~10% surviving structure (foundation + remnant stubs)
    grp.add(createPlinth(14, 7.5, depthDown, weathered));
    const slab = new THREE.Mesh(new THREE.BoxGeometry(13.5, 0.45, 7.0), weathered);
    slab.position.y = 0.22;
    slab.receiveShadow = true;
    grp.add(slab);
    // Partial surviving masonry wall corner (~10% footprint)
    const wallA = new THREE.Mesh(new THREE.BoxGeometry(3.4, 2.3, 0.35), concrete);
    wallA.position.set(-4.8, 1.35, -3.1);
    wallA.castShadow = true;
    const wallB = new THREE.Mesh(new THREE.BoxGeometry(0.35, 1.7, 2.4), concrete);
    wallB.position.set(-6.4, 1.05, -2.0);
    // Surviving narra timber & rusted steel bracket stubs
    for (const [px, pz, h] of [[-1.5, -2.8, 2.6], [2.4, -2.8, 1.9], [5.4, 2.6, 0.8], [-5.2, 2.5, 1.4]]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.28, h, 0.28), wood);
      post.position.set(px, h * 0.5 + 0.4, pz);
      grp.add(post);
    }
    const bracket = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.14, 0.22), rust);
    bracket.position.set(-4.2, 2.55, -2.9);
    bracket.rotation.z = -0.18;
    grp.add(wallA, wallB, bracket);
  } else if (id === 'malicboy_pnr_ruin') {
    // ~80 m² concrete foundation with faint red/green paint traces & deteriorated roof remnant
    grp.add(createPlinth(10.5, 8.2, depthDown, weathered));
    const slab = new THREE.Mesh(new THREE.BoxGeometry(10, 0.4, 8), concrete);
    slab.position.y = 0.2;
    const wall = new THREE.Mesh(new THREE.BoxGeometry(9.2, 2.8, 0.3), new THREE.MeshStandardMaterial({ color: 0x8f6b64, roughness: 0.9 }));
    wall.position.set(0, 1.6, -3.6);
    const side = new THREE.Mesh(new THREE.BoxGeometry(0.3, 2.4, 6.2), new THREE.MeshStandardMaterial({ color: 0x5c7560, roughness: 0.92 }));
    side.position.set(-4.5, 1.4, -0.5);
    const partialRoof = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.14, 4.4), rust);
    partialRoof.position.set(-1.6, 3.05, -1.6);
    partialRoof.rotation.set(0.18, 0, -0.06);
    grp.add(slab, wall, side, partialRoof);
  } else if (id === 'salvanera_ancestral_house') {
    // Chocolate-brown 2-story heritage ancestral house with capiz windows
    grp.add(createPlinth(13, 10, depthDown, weathered));
    const capizMat = new THREE.MeshStandardMaterial({ map: getCapizWindowTexture('#4b3123', '#301d14'), roughness: 0.78 });
    const gFloor = new THREE.Mesh(new THREE.BoxGeometry(11.6, 3.2, 8.8), concrete);
    gFloor.position.y = 1.6;
    gFloor.castShadow = true;
    const uFloor = new THREE.Mesh(new THREE.BoxGeometry(12.4, 3.5, 9.6), capizMat);
    uFloor.position.y = 4.95;
    uFloor.castShadow = true;
    const eaves = new THREE.Mesh(new THREE.ConeGeometry(8.9, 2.8, 4), chocolate);
    eaves.position.y = 8.1;
    eaves.rotation.y = Math.PI / 4;
    eaves.scale.set(1.05, 1, 0.84);
    eaves.castShadow = true;
    grp.add(gFloor, uFloor, eaves);
  } else if (id === 'gloria_ancestral_house') {
    // 1930s breezy coastal hardwood house with wrap-around veranda
    grp.add(createPlinth(12, 10, depthDown, weathered));
    const capizMat = new THREE.MeshStandardMaterial({ map: getCapizWindowTexture('#7c5a3e', '#4d3522'), roughness: 0.8 });
    const base = new THREE.Mesh(new THREE.BoxGeometry(10.5, 2.6, 8.2), concrete);
    base.position.y = 1.3;
    const upper = new THREE.Mesh(new THREE.BoxGeometry(9.6, 3.2, 7.6), capizMat);
    upper.position.y = 4.2;
    upper.castShadow = true;
    const veranda = new THREE.Mesh(new THREE.BoxGeometry(12.4, 0.28, 10.2), wood);
    veranda.position.y = 2.65;
    const roof = new THREE.Mesh(new THREE.ConeGeometry(9.2, 2.6, 4), roofGreen);
    roof.position.y = 7.1;
    roof.rotation.y = Math.PI / 4;
    roof.scale.set(1.05, 1, 0.85);
    grp.add(base, upper, veranda, roof);
  } else if (id === 'baywalk_daungan') {
    // 103 m × 22 m Pantalan concrete pier with green-roofed shelters
    grp.rotation.y = -0.35;
    const deck = new THREE.Mesh(new THREE.BoxGeometry(103, 2.2 + depthDown, 22), concrete);
    deck.position.y = 1.1 - depthDown * 0.5;
    deck.receiveShadow = true;
    grp.add(deck);
    for (const sx of [-32, 0, 32]) {
      const shelter = new THREE.Mesh(new THREE.ConeGeometry(7.2, 2.4, 4), roofGreen);
      shelter.position.set(sx, 5.4, 0);
      shelter.rotation.y = Math.PI / 4;
      shelter.scale.set(1.3, 1, 0.85);
      shelter.castShadow = true;
      grp.add(shelter);
      for (const px of [-4.5, 4.5]) {
        for (const pz of [-3.2, 3.2]) {
          const p = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 3.2, 6), whiteMat);
          p.position.set(sx + px, 3.2, pz);
          grp.add(p);
        }
      }
    }
  } else if (id === 'pces_gabaldon') {
    // Gabaldon heritage schoolhouse with elevated concrete plinth & capiz veranda
    grp.add(createPlinth(26, 9, depthDown, weathered));
    const capiz = new THREE.MeshStandardMaterial({ map: getCapizWindowTexture('#e5dfc9', '#5a4636'), roughness: 0.8 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(24, 4.4, 7.6), capiz);
    body.position.y = 2.8;
    body.castShadow = true;
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(25.5, 0.9, 9.2), concrete);
    plinth.position.y = 0.45;
    const roof = new THREE.Mesh(new THREE.ConeGeometry(16, 2.8, 4), roofGreen);
    roof.position.y = 6.4;
    roof.rotation.y = Math.PI / 4;
    roof.scale.set(1.22, 1, 0.45);
    roof.castShadow = true;
    grp.add(plinth, body, roof);
  } else if (id === 'marcos_type_building') {
    // Iconic sky-blue & yellow-green 5-classroom prefabricated building with red roof
    grp.add(createPlinth(32, 8.5, depthDown, weathered));
    const muralMat = new THREE.MeshStandardMaterial({ map: getMarcosMuralTexture(), roughness: 0.78 });
    const sideMat = new THREE.MeshStandardMaterial({ color: 0x8ec5e8, roughness: 0.82 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(31, 3.6, 7.8), [sideMat, sideMat, sideMat, sideMat, muralMat, muralMat]);
    body.position.y = 1.8;
    body.castShadow = true;
    const roofShape = new THREE.Shape();
    roofShape.moveTo(-4.4, 0);
    roofShape.lineTo(0, 1.8);
    roofShape.lineTo(4.4, 0);
    roofShape.closePath();
    const rGeo = new THREE.ExtrudeGeometry(roofShape, { depth: 32, bevelEnabled: false });
    rGeo.rotateY(Math.PI / 2);
    const roof = new THREE.Mesh(rGeo, roofRed);
    roof.position.set(-16, 3.6, 0);
    roof.castShadow = true;
    grp.add(body, roof);
  } else {
    return null;
  }

  return grp;
}
