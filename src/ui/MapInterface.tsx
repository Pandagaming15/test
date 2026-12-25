import { useMemo, useState } from 'react';
import { MapPin, Search, X } from 'lucide-react';
import { formatDMS } from '../lib/geoCoords';
import type { BarangayFeature, PagbilaoDataset } from '../types/geo';
import type { LandmarkRecord, Phase2Dataset } from '../types/game';

interface MapInterfaceProps {
  open: boolean;
  onClose: () => void;
  geo: PagbilaoDataset;
  phase2: Phase2Dataset;
  onTeleportXZ: (worldX: number, worldZ: number, label: string) => void;
}

/**
 * Searchable Landmark & Barangay directory for inspecting and navigating
 * to verified Pagbilao locations in real-world coordinates.
 */
export function MapInterface({
  open,
  onClose,
  geo,
  phase2,
  onTeleportXZ,
}: MapInterfaceProps) {
  const [tab, setTab] = useState<'landmarks' | 'barangays'>('landmarks');
  const [query, setQuery] = useState('');
  const [catFilter, setCatFilter] = useState<string>('all');

  const categories = useMemo(() => {
    const s = new Set<string>();
    phase2.landmarks.forEach((l) => s.add(l.category));
    return ['all', ...Array.from(s).sort()];
  }, [phase2.landmarks]);

  const filteredLandmarks = useMemo(() => {
    const q = query.trim().toLowerCase();
    return phase2.landmarks.filter((l) => {
      if (catFilter !== 'all' && l.category !== catFilter) return false;
      if (!q) return true;
      return (
        l.name.toLowerCase().includes(q) ||
        l.barangay.toLowerCase().includes(q) ||
        l.category.toLowerCase().includes(q)
      );
    });
  }, [phase2.landmarks, query, catFilter]);

  const filteredBarangays = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return geo.boundaries.barangays;
    return geo.boundaries.barangays.filter(
      (b) => b.name.toLowerCase().includes(q) || b.psgc10d.includes(q),
    );
  }, [geo.boundaries.barangays, query]);

  if (!open) return null;

  const visitLandmark = (lm: LandmarkRecord) => {
    onTeleportXZ(lm.worldXZ[0] + 14, lm.worldXZ[1] + 14, lm.name);
    onClose();
  };

  const visitBarangay = (b: BarangayFeature) => {
    onTeleportXZ(b.centroidXZ[0], b.centroidXZ[1], b.name);
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Pagbilao landmarks and barangays map directory"
      className="fixed inset-0 z-40 flex items-center justify-center p-4 bg-[#070d13]/75"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[84vh] flex flex-col bg-[#101821] border border-white/14 text-slate-100 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-white/10">
          <div>
            <h2 className="text-[15px] font-semibold tracking-tight text-slate-100">
              Pagbilao Directory &amp; Fast Travel
            </h2>
            <p className="text-[11px] text-slate-400 mt-0.5 tabular-nums">
              {phase2.landmarks.length} verified OSM landmarks · {geo.boundaries.barangays.length} PSA barangays · {phase2.buildings.length.toLocaleString()} buildings
            </p>
          </div>
          <button
            onClick={onClose}
            aria-label="Close directory"
            className="p-1.5 text-slate-400 hover:text-slate-100 hover:bg-white/8 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tabs & Search */}
        <div className="px-5 py-3 border-b border-white/10 space-y-2.5">
          <div className="flex flex-wrap items-center gap-2 justify-between">
            <div className="flex items-center gap-0.5 bg-[#0b1118] p-0.5 border border-white/8">
              <button
                onClick={() => setTab('landmarks')}
                className={`px-3 py-1 text-[11.5px] font-medium transition-colors cursor-pointer ${
                  tab === 'landmarks' ? 'bg-[#d99b43] text-[#0e151d]' : 'text-slate-300 hover:text-white'
                }`}
              >
                Landmarks ({phase2.landmarks.length})
              </button>
              <button
                onClick={() => setTab('barangays')}
                className={`px-3 py-1 text-[11.5px] font-medium transition-colors cursor-pointer ${
                  tab === 'barangays' ? 'bg-[#d99b43] text-[#0e151d]' : 'text-slate-300 hover:text-white'
                }`}
              >
                Barangays ({geo.boundaries.barangays.length})
              </button>
            </div>

            <div className="relative flex-1 min-w-[200px] max-w-[280px]">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={`Search ${tab}...`}
                className="w-full pl-8 pr-3 py-1 text-[12px] bg-[#0b1118] border border-white/12 text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-[#d99b43]"
              />
            </div>
          </div>

          {tab === 'landmarks' && (
            <div className="flex flex-wrap gap-1">
              {categories.map((cat) => (
                <button
                  key={cat}
                  onClick={() => setCatFilter(cat)}
                  className={`px-2 py-0.5 text-[10.5px] capitalize border transition-colors cursor-pointer ${
                    catFilter === cat
                      ? 'border-[#d99b43] text-[#ffe3a3] bg-[#d99b43]/15'
                      : 'border-white/10 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Results */}
        <div className="flex-1 overflow-y-auto gis-scroll divide-y divide-white/6">
          {tab === 'landmarks' ? (
            filteredLandmarks.length === 0 ? (
              <div className="px-5 py-10 text-center text-[12px] text-slate-400">
                No matching landmarks found.
              </div>
            ) : (
              filteredLandmarks.map((lm) => (
                <button
                  key={lm.id}
                  onClick={() => visitLandmark(lm)}
                  className="w-full text-left px-5 py-2.5 hover:bg-white/6 transition-colors flex items-center justify-between gap-3 cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="text-[12.5px] font-medium text-slate-100 truncate">
                      {lm.name}
                    </div>
                    <div className="text-[10.5px] text-slate-400 mt-0.5 truncate">
                      <span className="capitalize">{lm.category}</span>
                      {' · '}
                      {lm.barangay}
                      {' · '}
                      <span className="font-mono tabular-nums">
                        {formatDMS(lm.wgs[1], true)}, {formatDMS(lm.wgs[0], false)}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 text-[11px] text-[#d99b43] shrink-0">
                    <MapPin className="w-3.5 h-3.5" />
                    <span>Visit</span>
                  </div>
                </button>
              ))
            )
          ) : (
            filteredBarangays.map((b) => (
              <button
                key={b.id}
                onClick={() => visitBarangay(b)}
                className="w-full text-left px-5 py-2.5 hover:bg-white/6 transition-colors flex items-center justify-between gap-3 cursor-pointer"
              >
                <div className="min-w-0">
                  <div className="text-[12.5px] font-medium text-slate-100 truncate">{b.name}</div>
                  <div className="text-[10.5px] font-mono text-slate-400 tabular-nums mt-0.5">
                    PSGC {b.psgc10d} · {b.areaKm2Utm.toFixed(2)} km² · {b.elevation.min.toFixed(0)}–{b.elevation.max.toFixed(0)} m
                  </div>
                </div>
                <span className="text-[11px] text-[#d99b43] shrink-0">Visit</span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
