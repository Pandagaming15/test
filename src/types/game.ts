export type BuildingCategory =
  | 'residential'
  | 'apartment'
  | 'commercial'
  | 'store'
  | 'market'
  | 'public'
  | 'school'
  | 'church'
  | 'chapel'
  | 'government'
  | 'emergency'
  | 'health'
  | 'transportation'
  | 'industrial'
  | 'historical'
  | 'other'
  | 'unknown';

export type ConfidenceLevel = 'verified' | 'supported' | 'estimated' | 'unknown';

export interface BuildingRecord {
  id: string;
  osmId: number;
  name: string | null;
  category: BuildingCategory;
  subcategory: string;
  barangay: string;
  chunkKey: string;
  wgs: [number, number];
  centerXZ: [number, number];
  areaM2: number;
  heightM: number;
  heightSource: 'osm_height' | 'osm_levels' | 'estimated';
  levels: number;
  roofShape: 'gable' | 'hip' | 'flat' | 'shed';
  rotationRad: number;
  architecturalStyle: string;
  historicalStatus: string;
  modelType: 'custom_landmark' | 'detailed_building';
  customModelId: string | null;
  confidence: ConfidenceLevel;
  sourceUrls: string[];
  osmTags: Record<string, string>;
  lastVerified: string | null;
  footprintXZ: [number, number][];
}

export interface LandmarkRecord {
  id: string;
  name: string;
  category: string;
  barangay: string;
  description: string;
  wgs: [number, number];
  utm: [number, number];
  worldXZ: [number, number];
  chunkKey: string;
  footprintXZ: [number, number][] | null;
  osmSource: string;
  sourceUrls: string[];
  accuracyStatus: string;
  confidence: ConfidenceLevel;
  status: 'modeled_custom' | 'modeled_osm' | 'unverified_location';
  customModelId: string | null;
  linkedBuildingId: string | null;
  historicalStatus: string;
  enterable: boolean;
}

export type RoadClass =
  | 'national'
  | 'provincial'
  | 'municipal'
  | 'barangay'
  | 'residential'
  | 'unpaved'
  | 'footpath';

export interface RoadRecord {
  id: string;
  osmId: number;
  name: string | null;
  highway: string;
  roadClass: RoadClass;
  widthM: number;
  widthSource: 'osm_width' | 'osm_lanes' | 'estimated';
  surface: string;
  surfaceSource: 'osm_surface' | 'estimated';
  oneway: boolean;
  isBridge: boolean;
  bridgeName: string | null;
  startNode: string;
  endNode: string;
  ptsXZ: [number, number][];
  chunkKeys: string[];
}

export interface IntersectionNode {
  id: string;
  x: number;
  z: number;
  radiusM: number;
  degree: number;
  chunkKey: string;
  isBridgeApproach: boolean;
}

export interface BridgeRecord {
  id: string;
  osmId: number;
  name: string;
  kind: 'road_bridge' | 'rail_bridge' | 'historic_bridge';
  style: 'concrete_girder' | 'concrete_beam' | 'steel_truss' | 'stone_arch';
  barangay: string;
  widthM: number;
  lengthM: number;
  surface: string;
  centerXZ: [number, number];
  ptsXZ: [number, number][];
  chunkKey: string;
  waterwayName: string | null;
  waterwayDistM: number;
  historicalStatus: string;
  confidence: ConfidenceLevel;
  description: string;
  sourceUrls: string[];
}

export interface RailwayRecord {
  id: string;
  osmId: number;
  name: string;
  gaugeMm: number;
  operator: string;
  isBridge: boolean;
  bridgeStructure: string | null;
  ptsXZ: [number, number][];
  chunkKeys: string[];
}

export interface Phase3ValidationReport {
  generatedAt: string;
  buildings: {
    totalImportedFootprints: number;
    totalModeled: number;
    outsideMunicipalBoundary: number;
    invalidOrSkippedGeometry: number;
    byCategory: Record<string, number>;
    byConfidence: Record<ConfidenceLevel, number>;
    unidentifiedUnknownCount: number;
    customLandmarkBuildings: number;
    withOsmHeight: number;
    withOsmLevels: number;
    buildingRoadOverlapWarnings: number;
    overlapSamples: Array<{ buildingId: string; buildingName: string | null; roadOsmId: number; distM: number }>;
  };
  roads: {
    totalImportedWays: number;
    filteredProposedOrConstruction: number;
    outsideMunicipalBoundary: number;
    totalGeneratedSegments: number;
    withOsmWidth: number;
    duplicateGeometryWarnings: number;
    intersectionNodes: number;
    unconnectedEndpoints: number;
    byClass: Record<string, number>;
  };
  bridges: {
    total: number;
    roadBridges: number;
    railBridges: number;
    historicBridges: number;
    nearMappedWaterway: number;
  };
  railways: {
    totalTrackSegments: number;
    gaugeMm: number;
  };
  landmarks: {
    totalDiscovered: number;
    totalPlaced: number;
    customModeled: number;
    osmModeled: number;
    unverifiedLocationList: Array<{ name: string; status: string; note: string }>;
  };
  sourceHierarchy: string[];
}

export interface Phase2Manifest {
  phase: string;
  municipality: string;
  crs: string;
  scale: string;
  chunkSizeM: number;
  activeChunkCount: number;
  counts: {
    buildings: number;
    buildingsByCategory: Record<string, number>;
    buildingsWithOsmHeight: number;
    buildingsUnknown: number;
    landmarks: number;
    customLandmarks: number;
    roads: number;
    roadsWithOsmWidth: number;
    intersections: number;
    bridges: number;
    railways: number;
  };
  spawn: {
    worldXZ: [number, number];
    barangay: string;
    nearLandmark: string | null;
  };
  attribution: string;
  generatedAt: string;
}

export interface ParkRecord {
  id: string;
  osmId: number;
  name: string;
  kind: 'municipal_plaza' | 'park' | 'sports_court';
  barangay: string;
  centerXZ: [number, number];
  wgs: [number, number];
  chunkKey: string;
  hasMonument: boolean;
  monumentName: string | null;
  confidence: ConfidenceLevel;
  source: string;
  notes: string;
  polygonXZ: [number, number][];
}

export interface WoodPolygon {
  id: string;
  polygonXZ: [number, number][];
}

export interface DaunganBuildingRecord {
  id: string;
  name: string;
  kind: 'barangay_hall' | 'residential' | 'commercial';
  variant: string;
  centerXZ: [number, number];
  widthM: number;
  depthM: number;
  heightM: number;
  levels: number;
  rotationRad: number;
  footprintXZ: [number, number][];
  hasFence: boolean;
  hasPorch: boolean;
  roofColor: string;
  wallColor: string;
  confidence: ConfidenceLevel;
  sourceNote: string;
}

export interface DaunganEnvironment {
  barangay: string;
  psgc: string;
  areaKm2: number;
  centerXZ: [number, number];
  boundsXZ: { minX: number; maxX: number; minZ: number; maxZ: number };
  polygonXZ: [number, number][];
  residentialLandusePolys: Array<{ osmId: number; polygonXZ: [number, number][] }>;
  stats: {
    osmRoadSegments: number;
    osmBuildingFootprintsInside: number;
    osmLandmarksInside: number;
    osmWaterways: number;
    generatedEstimatedBuildings: number;
    electricalPoles: number;
    overheadWireSpans: number;
    streetProps: number;
    localPedestrianPaths: number;
    trees: number;
  };
  verifiedFeatures: string[];
  estimatedFeatures: string[];
  missingDataNotes: string[];
  buildings: DaunganBuildingRecord[];
  poles: Array<{ x: number; z: number; rotY: number; hasStreetlight: boolean }>;
  wires: Array<[number, number]>;
  streetProps: Array<{ kind: string; x: number; z: number; rotY: number; label?: string }>;
  localPaths: Array<[number, number][]>;
  trees: Array<{ kind: 'palm' | 'broadleaf'; x: number; z: number; scale: number; rotY: number }>;
}

export interface BarangayAuditRecord {
  name: string;
  psgc: string;
  areaKm2: number;
  centerXZ: [number, number];
  boundaryVerified: boolean;
  osmRoads: number;
  osmBuildings: number;
  estimatedInfillBuildings: number;
  landmarks: number;
  parksAndCourts: number;
  bridges: number;
  waterways: number;
  electricalDetail: string;
  vegetation: string;
  status: string;
  missingData: string[];
}

export interface Phase2Dataset {
  manifest: Phase2Manifest;
  buildings: BuildingRecord[];
  landmarks: LandmarkRecord[];
  roads: RoadRecord[];
  intersections: IntersectionNode[];
  bridges: BridgeRecord[];
  railways: RailwayRecord[];
  danglingEndpoints: [number, number][];
  validation: Phase3ValidationReport;
  parks: ParkRecord[];
  woods: WoodPolygon[];
  daunganEnv: DaunganEnvironment | null;
  barangayAudit: BarangayAuditRecord[];
}

export type PlayerAnimState = 'idle' | 'walk' | 'run' | 'sprint' | 'jump' | 'fall' | 'land';

export interface InteractableTarget {
  kind: 'landmark' | 'building' | 'bridge' | 'road';
  id: string;
  name: string;
  category: string;
  subcategory?: string;
  barangay: string;
  distanceM: number;
  worldXZ: [number, number];
  wgs?: [number, number];
  description: string;
  accuracyStatus: string;
  confidence?: ConfidenceLevel;
  osmSource: string;
  sourceUrls?: string[];
  heightInfo?: string;
  historicalStatus?: string;
  footprintXZ?: [number, number][];
  enterable?: boolean;
}

export interface QcLayerFlags {
  showTerrain: boolean;
  showWater: boolean;
  showBuildings: boolean;
  showRoadSurfaces: boolean;
  showRoadCenterlines: boolean;
  showIntersectionsAndDangling: boolean;
  showBridgesAndRail: boolean;
  showLandmarks: boolean;
  showParks: boolean;
  showVegetation: boolean;
  showBarangays: boolean;
  showMissingDataHighlight: boolean;
  showCollisionDebug: boolean;
  showChunkBoundaries: boolean;
}

export interface GraphicsSettings {
  shadows: boolean;
  drawDistanceChunks: number; // 2 (1 km) to 5 (2.5 km)
  fogDensity: number;
  showLandmarks: boolean;
  showBarangayLinesOnMinimap: boolean;
  minimapRotateWithPlayer: boolean;
}

export interface GameHudSnapshot {
  playerX: number;
  playerY: number;
  playerZ: number;
  playerLat: number;
  playerLon: number;
  playerUtmE: number;
  playerUtmN: number;
  playerHeadingDeg: number;
  playerSpeedMs: number;
  playerState: PlayerAnimState;
  grounded: boolean;
  collidingBuilding: boolean;
  currentBarangay: string;
  currentChunkKey: string;
  loadedChunkCount: number;
  loadedBuildingCount: number;
  loadedLandmarkCount: number;
  loadedTreeCount: number;
  loadedParkCount: number;
  ridingMotorcycle?: boolean;
  fps: number;
  nearbyInteractable: InteractableTarget | null;
  nearbyLandmarkLabels: Array<{
    id: string;
    name: string;
    category: string;
    x: number;
    y: number;
    distM: number;
  }>;
}
