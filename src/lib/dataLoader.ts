import type { BoundariesData, GeoMeta, HydrographyData, PagbilaoDataset } from '../types/geo';

let cachedDataset: PagbilaoDataset | null = null;

export async function loadPagbilaoDataset(
  onProgress?: (label: string, fraction: number) => void,
): Promise<PagbilaoDataset> {
  if (cachedDataset) return cachedDataset;

  onProgress?.('Loading geographic metadata and projection definitions…', 0.1);
  const metaRes = await fetch('/data/meta.json');
  if (!metaRes.ok) throw new Error(`Failed to load meta.json (HTTP ${metaRes.status})`);
  const meta: GeoMeta = await metaRes.json();

  onProgress?.('Loading 27 PSA barangay boundaries and municipal limits…', 0.32);
  const [boundRes, hydroRes, demRes] = await Promise.all([
    fetch('/data/boundaries.json'),
    fetch('/data/hydrography.json'),
    fetch(meta.dem.file),
  ]);

  if (!boundRes.ok) throw new Error(`Failed to load boundaries.json (HTTP ${boundRes.status})`);
  if (!hydroRes.ok) throw new Error(`Failed to load hydrography.json (HTTP ${hydroRes.status})`);
  if (!demRes.ok) throw new Error(`Failed to load ${meta.dem.file} (HTTP ${demRes.status})`);

  onProgress?.('Parsing vector boundaries, waterways, and Copernicus DEM 30m…', 0.72);
  const [boundaries, hydrography, demBuffer] = await Promise.all([
    boundRes.json() as Promise<BoundariesData>,
    hydroRes.json() as Promise<HydrographyData>,
    demRes.arrayBuffer(),
  ]);

  // Decode Int16 decimeters into Float32 real meters above sea level
  const rawInt16 = new Int16Array(demBuffer);
  const expectedLen = meta.dem.cols * meta.dem.rows;
  if (rawInt16.length !== expectedLen) {
    throw new Error(`DEM grid size mismatch: expected ${expectedLen}, got ${rawInt16.length}`);
  }
  const dem = new Float32Array(expectedLen);
  for (let i = 0; i < expectedLen; i++) {
    dem[i] = rawInt16[i] / 10;
  }

  onProgress?.('Ready', 1);
  cachedDataset = { meta, boundaries, hydrography, dem };
  return cachedDataset;
}
