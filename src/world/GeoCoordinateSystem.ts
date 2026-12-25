import * as THREE from 'three';
import type { GeoMeta, PagbilaoDataset } from '../types/geo';
import {
  formatDMS,
  latToMercatorY,
  lonToMercatorX,
  utmToWgs,
  utmToWorldXZ,
  wgsToUtm,
  wgsToWorldXZ,
  worldXZToUtm,
  worldXZToWgs,
} from '../lib/geoCoords';

/**
 * Reusable coordinate system module for Pagbilao Geographic World.
 * Standardizes all future systems (rendering, terrain collision, placement,
 * navigation, vehicles, multiplayer) on 1 Three.js world unit = 1 real-world meter
 * in WGS 84 / UTM Zone 51N (EPSG:32651).
 *
 * Axis convention (right-handed Y-up):
 *   +X = East  (meters from municipal UTM center)
 *   -Z = North (+Z = South, meters from municipal UTM center)
 *   +Y = Elevation above EGM2008 geoid / sea level (meters)
 */
export class GeoCoordinateSystem {
  public readonly meta: GeoMeta;
  public readonly worldWidthM: number;
  public readonly worldDepthM: number;
  public readonly boundsXZ: { minX: number; minZ: number; maxX: number; maxZ: number };

  constructor(dataset: PagbilaoDataset) {
    this.meta = dataset.meta;
    this.boundsXZ = { ...dataset.meta.worldExtent.localXZ };
    this.worldWidthM = this.boundsXZ.maxX - this.boundsXZ.minX;
    this.worldDepthM = this.boundsXZ.maxZ - this.boundsXZ.minZ;
  }

  public wgsToWorld(lon: number, lat: number, elevMeters = 0, out = new THREE.Vector3()): THREE.Vector3 {
    const [wx, wz] = wgsToWorldXZ(lon, lat, this.meta);
    return out.set(wx, elevMeters, wz);
  }

  public worldToWgs(worldX: number, worldZ: number): { lon: number; lat: number } {
    const [lon, lat] = worldXZToWgs(worldX, worldZ, this.meta);
    return { lon, lat };
  }

  public utmToWorld(easting: number, northing: number, elevMeters = 0, out = new THREE.Vector3()): THREE.Vector3 {
    const [wx, wz] = utmToWorldXZ(easting, northing, this.meta);
    return out.set(wx, elevMeters, wz);
  }

  public worldToUtm(worldX: number, worldZ: number): { easting: number; northing: number } {
    const [easting, northing] = worldXZToUtm(worldX, worldZ, this.meta);
    return { easting, northing };
  }

  public wgsToUtm(lon: number, lat: number): { easting: number; northing: number } {
    const [easting, northing] = wgsToUtm(lon, lat);
    return { easting, northing };
  }

  public utmToWgs(easting: number, northing: number): { lon: number; lat: number } {
    const [lon, lat] = utmToWgs(easting, northing);
    return { lon, lat };
  }

  public clampToWorldXZ(worldX: number, worldZ: number, marginM = 20): { x: number; z: number } {
    return {
      x: THREE.MathUtils.clamp(worldX, this.boundsXZ.minX + marginM, this.boundsXZ.maxX - marginM),
      z: THREE.MathUtils.clamp(worldZ, this.boundsXZ.minZ + marginM, this.boundsXZ.maxZ - marginM),
    };
  }

  public distanceMeters(x1: number, z1: number, x2: number, z2: number): number {
    return Math.hypot(x2 - x1, z2 - z1);
  }

  public static formatDMS(deg: number, isLat: boolean): string {
    return formatDMS(deg, isLat);
  }

  public static lonToMercatorX(lon: number, zoom: number): number {
    return lonToMercatorX(lon, zoom);
  }

  public static latToMercatorY(lat: number, zoom: number): number {
    return latToMercatorY(lat, zoom);
  }
}
