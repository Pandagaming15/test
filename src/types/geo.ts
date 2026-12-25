export type MapMode = 'combined' | 'satellite' | 'terrain' | 'elevation' | 'barangay' | 'water';

export type CameraMode = 'orbit' | 'freefly' | 'firstperson';

export interface LayerVisibility {
  municipalBoundary: boolean;
  barangayBoundaries: boolean;
  neighborBoundaries: boolean;
  waterways: boolean;
  waterPolygons: boolean;
  coastline: boolean;
  roadOverlay: boolean;
  labels: boolean;
  utmGrid: boolean;
  seaSurface: boolean;
}

export interface DatasetSourceInfo {
  name: string;
  source: string;
  date: string;
  resolution: string;
  crs: string;
  limitations: string;
}

export interface GeoMeta {
  project: string;
  build: string;
  municipality: string;
  psgcMunicipalityCode: string;
  referenceCenterWgs: [number, number];
  crs: {
    geographic: string;
    projected: string;
    horizontalUnits: string;
    verticalUnits: string;
    verticalExaggerationDefault: number;
    originUtm: { easting: number; northing: number };
    originWgs: { lon: number; lat: number };
    axisConvention: string;
  };
  worldExtent: {
    wgs: { west: number; south: number; east: number; north: number };
    utm: { minE: number; minN: number; maxE: number; maxN: number };
    localXZ: { minX: number; minZ: number; maxX: number; maxZ: number };
    widthM: number;
    heightM: number;
  };
  municipalBounds: {
    wgs: { west: number; south: number; east: number; north: number };
    utm: { minE: number; minN: number; maxE: number; maxN: number };
    localXZ: { minX: number; minZ: number; maxX: number; maxZ: number };
    widthM: number;
    heightM: number;
    boundingBoxAreaKm2: number;
  };
  dem: {
    file: string;
    encoding: string;
    cols: number;
    rows: number;
    cellSizeEW: number;
    cellSizeNS: number;
    worldMinElev: number;
    worldMaxElev: number;
    municipalMinElev: number;
    municipalMaxElev: number;
    municipalMeanElev: number;
  };
  validation: {
    barangayCount: number;
    expectedBarangayCount: number;
    calculatedAreaKm2Utm: number;
    calculatedAreaKm2Geo: number;
    officialPublishedAreaKm2: number;
    alternateReferenceAreaKm2: number;
    areaDiscrepancyNotes: string;
    waterwayCount: number;
    coastlineCount: number;
    waterPolygonCount: number;
    roadOverlayCount: number;
    namedRiversFound: string[];
    generatedAt: string;
  };
  datasets: DatasetSourceInfo[];
}

export interface BarangayFeature {
  id: string;
  psgc10d: string;
  brgyCode: string;
  name: string;
  areaKm2Utm: number;
  areaKm2Geo: number;
  perimeterKm: number;
  centroidWgs: [number, number];
  centroidUtm: [number, number];
  centroidXZ: [number, number];
  boundsWgs: { west: number; south: number; east: number; north: number };
  boundsUtm: { minE: number; minN: number; maxE: number; maxN: number };
  boundsXZ: { minX: number; minZ: number; maxX: number; maxZ: number };
  elevation: { min: number; max: number; mean: number; sampleCount: number };
  polygonsXZ: [number, number][][][];
  isProvisional: boolean;
}

export interface NeighborMunicipality {
  name: string;
  province: string;
  cityCode: string;
  labelXZ: [number, number];
  lines: [number, number][][];
}

export interface BoundariesData {
  municipalOuterChainsXZ: [number, number][][];
  barangays: BarangayFeature[];
  neighbors: NeighborMunicipality[];
}

export interface WaterwayFeature {
  id: number;
  name: string;
  kind: string;
  ptsXZ: [number, number][];
}

export interface CoastlineFeature {
  id: number;
  ptsXZ: [number, number][];
}

export interface WaterPolygonFeature {
  id: number;
  name: string;
  kind: string;
  ptsXZ: [number, number][];
}

export interface RoadOverlayFeature {
  id: number;
  name: string;
  kind: string;
  ptsXZ: [number, number][];
}

export interface GeoLabelPoint {
  name: string;
  kind: string;
  xz: [number, number];
}

export interface HydrographyData {
  waterways: WaterwayFeature[];
  coastlines: CoastlineFeature[];
  waterPolygons: WaterPolygonFeature[];
  roads: RoadOverlayFeature[];
  geoLabels: GeoLabelPoint[];
}

export interface PagbilaoDataset {
  meta: GeoMeta;
  boundaries: BoundariesData;
  hydrography: HydrographyData;
  dem: Float32Array;
}

export interface CursorTelemetry {
  hasTarget: boolean;
  lat: number;
  lon: number;
  easting: number;
  northing: number;
  worldX: number;
  worldZ: number;
  elevation: number;
  slopeDeg: number;
  barangayName: string | null;
  cameraLat: number;
  cameraLon: number;
  cameraElev: number;
  cameraAgl: number;
  pointerLocked: boolean;
  headingDeg: number;
  scaleMeters: number;
  scalePx: number;
  satelliteStatus: 'idle' | 'loading' | 'loaded' | 'zoom13' | 'error';
}

export interface ScreenLabel {
  id: string;
  text: string;
  kind: 'barangay' | 'bay' | 'neighbor' | 'river';
  x: number;
  y: number;
  visible: boolean;
  selected?: boolean;
  opacity: number;
}
