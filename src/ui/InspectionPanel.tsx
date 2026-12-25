import { X, Crosshair } from 'lucide-react';
import type { Phase2Dataset, QcLayerFlags } from '../types/game';

interface Props {
  open: boolean;
  onClose: () => void;
  phase2: Phase2Dataset;
  qcFlags: QcLayerFlags;
  onChangeQc: (next: QcLayerFlags) => void;
  pickMode: boolean;
  onTogglePickMode: () => void;
  onOpenReport: () => void;
}

export function InspectionPanel({
  open,
  onClose,
  phase2,
  qcFlags,
  onChangeQc,
  pickMode,
  onTogglePickMode,
  onOpenReport,
}: Props) {
  if (!open) return null;

  const v = phase2.validation;
  const toggle = (key: keyof QcLayerFlags) => {
    onChangeQc({ ...qcFlags, [key]: !qcFlags[key] });
  };

  return (
    <div className="fixed top-[68px] left-4 z-20 w-[272px] bg-[#0e161f]/95 border border-white/14 p-3.5 text-slate-100 shadow-2xl">
      <div className="flex items-center justify-between mb-2.5 pb-2 border-b border-white/10">
        <span className="text-[12px] font-semibold tracking-tight text-[#ffe3a3]">
          Inspection & Quality Control
        </span>
        <button
          onClick={onClose}
          aria-label="Close inspection panel"
          className="text-slate-400 hover:text-white cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <button
        onClick={onTogglePickMode}
        className={`w-full flex items-center justify-center gap-2 py-2 px-3 mb-3 text-[11.5px] font-medium border cursor-pointer transition-colors ${
          pickMode
            ? 'bg-[#d99b43] text-[#0e151d] border-[#d99b43]'
            : 'bg-[#172330] text-slate-200 border-white/12 hover:bg-[#1e2e3f]'
        }`}
      >
        <Crosshair className="w-3.5 h-3.5" />
        <span>{pickMode ? 'Click Any Feature in 3D (Active)' : 'Enable Click-to-Inspect Mode'}</span>
      </button>

      <div className="space-y-1.5 text-[11.5px] text-slate-300 mb-3 max-h-[270px] overflow-y-auto pr-1">
        {(
          [
            ['showTerrain', 'Terrain Surface'],
            ['showWater', 'Water & Bay Shader'],
            ['showBuildings', 'Building Models (3-LOD)'],
            ['showLandmarks', 'Landmark Beacons & Labels'],
            ['showParks', 'Parks, Plazas & Courts'],
            ['showVegetation', 'Tropical Trees & Flora'],
            ['showRoadSurfaces', 'Generated Road Surfaces'],
            ['showBridgesAndRail', 'Bridges & PNR Railway'],
            ['showBarangays', 'PSA Barangay Boundaries'],
            ['showRoadCenterlines', 'Source OSM Centerlines (Cyan)'],
            ['showIntersectionsAndDangling', 'Junctions & Dead-End Nodes'],
            ['showMissingDataHighlight', 'Highlight Unknown Buildings'],
            ['showCollisionDebug', 'Collision Visualization'],
            ['showChunkBoundaries', 'Chunk Boundaries (500 m)'],
          ] as Array<[keyof QcLayerFlags, string]>
        ).map(([key, label]) => (
          <label key={key} className="flex items-center justify-between gap-2 cursor-pointer hover:text-white">
            <span>{label}</span>
            <input
              type="checkbox"
              checked={qcFlags[key]}
              onChange={() => toggle(key)}
              className="accent-[#d99b43]"
            />
          </label>
        ))}
      </div>

      <div className="pt-2.5 border-t border-white/10 text-[10.5px] font-mono text-slate-400 space-y-1 tabular-nums">
        <div className="flex justify-between">
          <span>Buildings</span>
          <span className="text-slate-200">{v.buildings.totalModeled.toLocaleString()}</span>
        </div>
        <div className="flex justify-between">
          <span>Unknown type</span>
          <span className="text-amber-300">{v.buildings.unidentifiedUnknownCount.toLocaleString()}</span>
        </div>
        <div className="flex justify-between">
          <span>Custom landmarks</span>
          <span className="text-emerald-300">{v.landmarks.customModeled}</span>
        </div>
        <div className="flex justify-between">
          <span>Parks / Courts</span>
          <span className="text-emerald-300">{phase2.parks?.length ?? 0}</span>
        </div>
        <div className="flex justify-between">
          <span>Roads / Junctions</span>
          <span className="text-slate-200">
            {v.roads.totalGeneratedSegments} / {v.roads.intersectionNodes}
          </span>
        </div>
        <div className="flex justify-between">
          <span>Bridges / PNR Rail</span>
          <span className="text-slate-200">
            {v.bridges.total} / {v.railways.totalTrackSegments}
          </span>
        </div>
        <div className="flex justify-between">
          <span>Dead-end nodes</span>
          <span className="text-amber-300">{v.roads.unconnectedEndpoints}</span>
        </div>
      </div>

      <button
        onClick={onOpenReport}
        className="w-full mt-3 py-1.5 text-[11px] font-medium bg-[#182532] hover:bg-[#213344] border border-white/12 text-[#ffe3a3] cursor-pointer"
      >
        Open Full Quality Report
      </button>
    </div>
  );
}
