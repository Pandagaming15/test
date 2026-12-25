import type { BuildingRecord } from '../types/game';

export interface BuildingCollider {
  id: string;
  chunkKey: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  maxY: number;
  polygon: [number, number][];
}

export interface CircleCollider {
  id: string;
  chunkKey: string;
  x: number;
  z: number;
  radius: number;
}

const CELL_SIZE = 40; // Fast spatial hash grid cells in meters

/**
 * Spatial-hashed collision system for solid OSM buildings and tree trunks.
 * Resolves smooth sliding horizontal push-out for the player cylinder
 * and supports ray/segment checks for third-person camera anti-clipping.
 */
export class CollisionSystem {
  private readonly cells = new Map<string, BuildingCollider[]>();
  private readonly byChunk = new Map<string, BuildingCollider[]>();
  private readonly circleCells = new Map<string, CircleCollider[]>();
  private readonly circlesByChunk = new Map<string, CircleCollider[]>();

  private cellKey(gx: number, gz: number): string {
    return `${gx},${gz}`;
  }

  public addChunkBuildings(chunkKey: string, buildings: BuildingRecord[], baseHeights: Map<string, number>): void {
    if (this.byChunk.has(chunkKey)) return;
    const added: BuildingCollider[] = [];

    for (const b of buildings) {
      let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
      for (const [x, z] of b.footprintXZ) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (z < minZ) minZ = z;
        if (z > maxZ) maxZ = z;
      }
      const baseY = baseHeights.get(b.id) ?? 0;
      const col: BuildingCollider = {
        id: b.id,
        chunkKey,
        minX,
        maxX,
        minZ,
        maxZ,
        maxY: baseY + b.heightM,
        polygon: b.footprintXZ,
      };
      added.push(col);

      const gx0 = Math.floor(minX / CELL_SIZE);
      const gx1 = Math.floor(maxX / CELL_SIZE);
      const gz0 = Math.floor(minZ / CELL_SIZE);
      const gz1 = Math.floor(maxZ / CELL_SIZE);
      for (let gx = gx0; gx <= gx1; gx++) {
        for (let gz = gz0; gz <= gz1; gz++) {
          const k = this.cellKey(gx, gz);
          let arr = this.cells.get(k);
          if (!arr) {
            arr = [];
            this.cells.set(k, arr);
          }
          arr.push(col);
        }
      }
    }
    this.byChunk.set(chunkKey, added);
  }

  public addChunkCircles(chunkKey: string, circles: Array<{ x: number; z: number; radius: number }>): void {
    if (this.circlesByChunk.has(chunkKey)) return;
    const added: CircleCollider[] = [];
    for (let i = 0; i < circles.length; i++) {
      const c = circles[i];
      const col: CircleCollider = {
        id: `${chunkKey}_c${i}`,
        chunkKey,
        x: c.x,
        z: c.z,
        radius: c.radius,
      };
      added.push(col);
      const gx0 = Math.floor((c.x - c.radius) / CELL_SIZE);
      const gx1 = Math.floor((c.x + c.radius) / CELL_SIZE);
      const gz0 = Math.floor((c.z - c.radius) / CELL_SIZE);
      const gz1 = Math.floor((c.z + c.radius) / CELL_SIZE);
      for (let gx = gx0; gx <= gx1; gx++) {
        for (let gz = gz0; gz <= gz1; gz++) {
          const k = this.cellKey(gx, gz);
          let arr = this.circleCells.get(k);
          if (!arr) {
            arr = [];
            this.circleCells.set(k, arr);
          }
          arr.push(col);
        }
      }
    }
    this.circlesByChunk.set(chunkKey, added);
  }

  public removeChunk(chunkKey: string): void {
    const added = this.byChunk.get(chunkKey);
    if (added) {
      for (const col of added) {
        const gx0 = Math.floor(col.minX / CELL_SIZE);
        const gx1 = Math.floor(col.maxX / CELL_SIZE);
        const gz0 = Math.floor(col.minZ / CELL_SIZE);
        const gz1 = Math.floor(col.maxZ / CELL_SIZE);
        for (let gx = gx0; gx <= gx1; gx++) {
          for (let gz = gz0; gz <= gz1; gz++) {
            const k = this.cellKey(gx, gz);
            const arr = this.cells.get(k);
            if (!arr) continue;
            const idx = arr.indexOf(col);
            if (idx >= 0) arr.splice(idx, 1);
            if (arr.length === 0) this.cells.delete(k);
          }
        }
      }
      this.byChunk.delete(chunkKey);
    }

    const addedCircles = this.circlesByChunk.get(chunkKey);
    if (addedCircles) {
      for (const col of addedCircles) {
        const gx0 = Math.floor((col.x - col.radius) / CELL_SIZE);
        const gx1 = Math.floor((col.x + col.radius) / CELL_SIZE);
        const gz0 = Math.floor((col.z - col.radius) / CELL_SIZE);
        const gz1 = Math.floor((col.z + col.radius) / CELL_SIZE);
        for (let gx = gx0; gx <= gx1; gx++) {
          for (let gz = gz0; gz <= gz1; gz++) {
            const k = this.cellKey(gx, gz);
            const arr = this.circleCells.get(k);
            if (!arr) continue;
            const idx = arr.indexOf(col);
            if (idx >= 0) arr.splice(idx, 1);
            if (arr.length === 0) this.circleCells.delete(k);
          }
        }
      }
      this.circlesByChunk.delete(chunkKey);
    }
  }

  /**
   * Resolve horizontal circle-vs-building-footprint and circle-vs-tree-trunk collisions
   * so the player slides cleanly along walls and trunks without clipping.
   */
  public resolveCircle(
    x: number,
    z: number,
    playerFeetY: number,
    radius: number,
  ): { x: number; z: number; collided: boolean } {
    let px = x;
    let pz = z;
    let collided = false;

    const gx0 = Math.floor((px - radius) / CELL_SIZE);
    const gx1 = Math.floor((px + radius) / CELL_SIZE);
    const gz0 = Math.floor((pz - radius) / CELL_SIZE);
    const gz1 = Math.floor((pz + radius) / CELL_SIZE);
    const checked = new Set<string>();

    for (let gx = gx0; gx <= gx1; gx++) {
      for (let gz = gz0; gz <= gz1; gz++) {
        const arr = this.cells.get(this.cellKey(gx, gz));
        if (arr) {
          for (const col of arr) {
            if (checked.has(col.id)) continue;
            checked.add(col.id);

            // Skip if player is standing above roof
            if (playerFeetY > col.maxY - 0.35) continue;

            // Broadphase AABB check
            if (
              px + radius < col.minX ||
              px - radius > col.maxX ||
              pz + radius < col.minZ ||
              pz - radius > col.maxZ
            ) {
              continue;
            }

            // Exact edge closest-point push-out against the real OSM polygon footprint
            const res = pushCircleOutOfPolygon(px, pz, radius, col.polygon);
            if (res.hit) {
              px = res.x;
              pz = res.z;
              collided = true;
            }
          }
        }

        const cArr = this.circleCells.get(this.cellKey(gx, gz));
        if (cArr) {
          for (const col of cArr) {
            if (checked.has(col.id)) continue;
            checked.add(col.id);
            const dx = px - col.x;
            const dz = pz - col.z;
            const minDist = radius + col.radius;
            const distSq = dx * dx + dz * dz;
            if (distSq < minDist * minDist) {
              const dist = Math.sqrt(distSq);
              if (dist > 1e-5) {
                const push = minDist - dist + 0.005;
                px += (dx / dist) * push;
                pz += (dz / dist) * push;
              } else {
                px += minDist;
              }
              collided = true;
            }
          }
        }
      }
    }

    return { x: px, z: pz, collided };
  }

  public getDebugCollidersNear(
    x: number,
    z: number,
    rangeM: number,
  ): { buildings: BuildingCollider[]; circles: CircleCollider[] } {
    const gx0 = Math.floor((x - rangeM) / CELL_SIZE);
    const gx1 = Math.floor((x + rangeM) / CELL_SIZE);
    const gz0 = Math.floor((z - rangeM) / CELL_SIZE);
    const gz1 = Math.floor((z + rangeM) / CELL_SIZE);
    const seenB = new Set<string>();
    const seenC = new Set<string>();
    const buildings: BuildingCollider[] = [];
    const circles: CircleCollider[] = [];
    const rSq = rangeM * rangeM;

    for (let gx = gx0; gx <= gx1; gx++) {
      for (let gz = gz0; gz <= gz1; gz++) {
        const k = this.cellKey(gx, gz);
        const bArr = this.cells.get(k);
        if (bArr) {
          for (const b of bArr) {
            if (seenB.has(b.id)) continue;
            seenB.add(b.id);
            const cx = (b.minX + b.maxX) * 0.5;
            const cz = (b.minZ + b.maxZ) * 0.5;
            if ((cx - x) ** 2 + (cz - z) ** 2 <= rSq * 1.4) buildings.push(b);
          }
        }
        const cArr = this.circleCells.get(k);
        if (cArr) {
          for (const c of cArr) {
            if (seenC.has(c.id)) continue;
            seenC.add(c.id);
            if ((c.x - x) ** 2 + (c.z - z) ** 2 <= rSq) circles.push(c);
          }
        }
      }
    }
    return { buildings, circles };
  }

  /**
   * Checks if a 3D camera segment from player pivot (ax, ay, az) to target (bx, by, bz)
   * intersects any solid building box, returning safe fraction t in [0.18, 1.0].
   */
  public clampCameraRay(
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
  ): number {
    let bestT = 1.0;
    const minX = Math.min(ax, bx) - 0.5;
    const maxX = Math.max(ax, bx) + 0.5;
    const minZ = Math.min(az, bz) - 0.5;
    const maxZ = Math.max(az, bz) + 0.5;

    const gx0 = Math.floor(minX / CELL_SIZE);
    const gx1 = Math.floor(maxX / CELL_SIZE);
    const gz0 = Math.floor(minZ / CELL_SIZE);
    const gz1 = Math.floor(maxZ / CELL_SIZE);
    const dx = bx - ax;
    const dz = bz - az;
    const dy = by - ay;
    const checked = new Set<string>();

    for (let gx = gx0; gx <= gx1; gx++) {
      for (let gz = gz0; gz <= gz1; gz++) {
        const arr = this.cells.get(this.cellKey(gx, gz));
        if (!arr) continue;
        for (const col of arr) {
          if (checked.has(col.id)) continue;
          checked.add(col.id);
          if (Math.min(ay, by) > col.maxY) continue;

          // Slab intersection test against building AABB (fast & reliable anti-clipping)
          let tmin = 0;
          let tmax = bestT;

          if (Math.abs(dx) > 1e-6) {
            const tx1 = (col.minX - ax) / dx;
            const tx2 = (col.maxX - ax) / dx;
            tmin = Math.max(tmin, Math.min(tx1, tx2));
            tmax = Math.min(tmax, Math.max(tx1, tx2));
          } else if (ax < col.minX || ax > col.maxX) continue;

          if (Math.abs(dz) > 1e-6) {
            const tz1 = (col.minZ - az) / dz;
            const tz2 = (col.maxZ - az) / dz;
            tmin = Math.max(tmin, Math.min(tz1, tz2));
            tmax = Math.min(tmax, Math.max(tz1, tz2));
          } else if (az < col.minZ || az > col.maxZ) continue;

          if (tmin <= tmax && tmin > 0.05 && tmin < bestT) {
            const hitY = ay + dy * tmin;
            if (hitY <= col.maxY + 0.3) {
              bestT = Math.max(0.18, tmin - 0.05);
            }
          }
        }
      }
    }

    return bestT;
  }

  public clear(): void {
    this.cells.clear();
    this.byChunk.clear();
    this.circleCells.clear();
    this.circlesByChunk.clear();
  }
}

function pointInPoly(x: number, z: number, poly: [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0], zi = poly[i][1];
    const xj = poly[j][0], zj = poly[j][1];
    const intersect = zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function pushCircleOutOfPolygon(
  cx: number,
  cz: number,
  radius: number,
  poly: [number, number][],
): { x: number; z: number; hit: boolean } {
  const n = poly.length;
  if (n < 3) return { x: cx, z: cz, hit: false };

  let minDistSq = Infinity;
  let closestX = cx;
  let closestZ = cz;

  for (let i = 0; i < n; i++) {
    const [ax, az] = poly[i];
    const [bx, bz] = poly[(i + 1) % n];
    const abx = bx - ax;
    const abz = bz - az;
    const lenSq = abx * abx + abz * abz;
    const t = lenSq > 1e-6 ? Math.max(0, Math.min(1, ((cx - ax) * abx + (cz - az) * abz) / lenSq)) : 0;
    const qx = ax + abx * t;
    const qz = az + abz * t;
    const dSq = (cx - qx) ** 2 + (cz - qz) ** 2;
    if (dSq < minDistSq) {
      minDistSq = dSq;
      closestX = qx;
      closestZ = qz;
    }
  }

  const inside = pointInPoly(cx, cz, poly);
  const dist = Math.sqrt(minDistSq);

  if (!inside && dist >= radius) {
    return { x: cx, z: cz, hit: false };
  }

  let nx = cx - closestX;
  let nz = cz - closestZ;
  const len = Math.hypot(nx, nz);
  if (len < 1e-6) {
    nx = 1;
    nz = 0;
  } else {
    nx /= len;
    nz /= len;
  }

  if (inside) {
    // Push directly outside past the nearest edge
    return { x: closestX - nx * (radius + 0.04), z: closestZ - nz * (radius + 0.04), hit: true };
  }
  const push = radius - dist + 0.01;
  return { x: cx + nx * push, z: cz + nz * push, hit: true };
}
