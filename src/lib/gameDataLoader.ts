import type {
  BridgeRecord,
  BuildingRecord,
  IntersectionNode,
  LandmarkRecord,
  ParkRecord,
  Phase2Dataset,
  Phase2Manifest,
  Phase3ValidationReport,
  RailwayRecord,
  RoadRecord,
  WoodPolygon,
} from '../types/game';

let cachedPromise: Promise<Phase2Dataset> | null = null;

export function loadPhase2Dataset(
  onProgress?: (label: string, fraction: number) => void,
): Promise<Phase2Dataset> {
  if (cachedPromise) return cachedPromise;

  cachedPromise = (async () => {
    onProgress?.('Loading Pagbilao manifest…', 0.52);
    const manifest = (await fetch('/data/pagbilao/manifest.json').then((r) => {
      if (!r.ok) throw new Error('Failed to load Pagbilao manifest');
      return r.json();
    })) as Phase2Manifest;

    onProgress?.(`Loading ${manifest.counts.buildings.toLocaleString()} building footprints…`, 0.64);
    const buildings = (await fetch('/data/pagbilao/buildings.json').then((r) => {
      if (!r.ok) throw new Error('Failed to load Pagbilao buildings');
      return r.json();
    })) as BuildingRecord[];

    onProgress?.('Loading parks, Daungan environment, roads & bridges…', 0.80);
    const [
      landmarks,
      roads,
      intersections,
      bridges,
      railways,
      danglingEndpoints,
      validation,
      parks,
      woods,
      daunganEnv,
      barangayAudit,
    ] = await Promise.all([
      fetch('/data/pagbilao/landmarks.json').then((r) => r.json()) as Promise<LandmarkRecord[]>,
      fetch('/data/pagbilao/roads.json').then((r) => r.json()) as Promise<RoadRecord[]>,
      fetch('/data/pagbilao/intersections.json').then((r) => r.json()) as Promise<IntersectionNode[]>,
      fetch('/data/pagbilao/bridges.json').then((r) => r.json()) as Promise<BridgeRecord[]>,
      fetch('/data/pagbilao/railways.json').then((r) => r.json()) as Promise<RailwayRecord[]>,
      fetch('/data/pagbilao/dangling_endpoints.json').then((r) => r.json()) as Promise<[number, number][]>,
      fetch('/data/pagbilao/validation.json').then((r) => r.json()) as Promise<Phase3ValidationReport>,
      fetch('/data/pagbilao/parks.json').then((r) => (r.ok ? r.json() : [])) as Promise<ParkRecord[]>,
      fetch('/data/pagbilao/woods.json').then((r) => (r.ok ? r.json() : [])) as Promise<WoodPolygon[]>,
      fetch('/data/pagbilao/daungan_env.json').then((r) => (r.ok ? r.json() : null)),
      fetch('/data/pagbilao/barangay_audit.json').then((r) => (r.ok ? r.json() : [])),
    ]);

    onProgress?.('Pagbilao 3D world ready', 1.0);
    return {
      manifest,
      buildings,
      landmarks,
      roads,
      intersections,
      bridges,
      railways,
      danglingEndpoints,
      validation,
      parks,
      woods,
      daunganEnv,
      barangayAudit,
    };
  })();

  return cachedPromise;
}
