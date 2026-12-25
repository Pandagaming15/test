import { useMemo, useState } from 'react';
import { Crosshair, Search, X } from 'lucide-react';
import { formatDMS } from '../lib/geoCoords';
import type { BarangayFeature } from '../types/geo';

interface BarangayDrawerProps {
  open: boolean;
  onClose: () => void;
  barangays: BarangayFeature[];
  selectedBarangay: BarangayFeature | null;
  onSelect: (brgy: BarangayFeature | null) => void;
  onZoomTo: (brgy: BarangayFeature) => void;
}

export function BarangayDrawer({
  open,
  onClose,
  barangays,
  selectedBarangay,
  onSelect,
  onZoomTo,
}: BarangayDrawerProps) {
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return barangays;
    return barangays.filter(
      (b) => b.name.toLowerCase().includes(q) || b.psgc10d.includes(q),
    );
  }, [barangays, query]);

  if (!open) return null;

  return (
    <aside
      aria-label="Barangay selector"
      className="fixed top-[68px] left-4 bottom-[86px] z-20 w-[300px] max-w-[calc(100vw-32px)] flex flex-col bg-[#101821]/95 border border-white/12 text-slate-100 shadow-2xl"
    >
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-white/10">
        <div>
          <h2 className="text-[13px] font-semibold tracking-tight text-slate-100">
            Barangays
          </h2>
          <p className="text-[11px] text-slate-400 tabular-nums">
            {barangays.length} PSA polygons · Pagbilao, Quezon
          </p>
        </div>
        <button
          onClick={onClose}
          aria-label="Close barangay list"
          className="p-1.5 text-slate-400 hover:text-slate-100 hover:bg-white/8 transition-colors cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Search */}
      <div className="px-3 py-2.5 border-b border-white/10">
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search name or PSGC code..."
            className="w-full pl-8 pr-7 py-1.5 text-[12px] bg-[#0b1118] border border-white/12 text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-[#d99b43]"
          />
          {query && (
            <button
              onClick={() => setQuery('')}
              aria-label="Clear search"
              className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-100 cursor-pointer"
            >
              <X className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>

      {/* Selected barangay inspector */}
      {selectedBarangay && (
        <div className="px-4 py-3 border-b border-white/12 bg-[#16212d]">
          <div className="flex items-start justify-between gap-2 mb-2">
            <div>
              <h3 className="text-[13px] font-semibold text-[#ffe3a3] leading-snug">
                {selectedBarangay.name}
              </h3>
              <p className="text-[10.5px] font-mono text-slate-400 tabular-nums mt-0.5">
                PSGC {selectedBarangay.psgc10d}
              </p>
            </div>
            <button
              onClick={() => onSelect(null)}
              aria-label="Clear selection"
              className="text-[11px] text-slate-400 hover:text-slate-200 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Clear
            </button>
          </div>

          <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-[11px] mb-2.5">
            <div>
              <dt className="text-slate-400">Area (UTM 51N)</dt>
              <dd className="font-mono text-slate-100 tabular-nums">
                {selectedBarangay.areaKm2Utm.toFixed(3)} km²
              </dd>
            </div>
            <div>
              <dt className="text-slate-400">Area (WGS 84)</dt>
              <dd className="font-mono text-slate-100 tabular-nums">
                {selectedBarangay.areaKm2Geo.toFixed(3)} km²
              </dd>
            </div>
            <div>
              <dt className="text-slate-400">Perimeter</dt>
              <dd className="font-mono text-slate-100 tabular-nums">
                {selectedBarangay.perimeterKm.toFixed(2)} km
              </dd>
            </div>
            <div>
              <dt className="text-slate-400">Elevation</dt>
              <dd className="font-mono text-slate-100 tabular-nums">
                {selectedBarangay.elevation.min.toFixed(0)}–{selectedBarangay.elevation.max.toFixed(0)} m
              </dd>
            </div>
          </dl>

          <div className="text-[10.5px] font-mono text-slate-400 tabular-nums space-y-0.5 mb-2.5 pt-2 border-t border-white/8">
            <div className="flex justify-between gap-2">
              <span className="text-slate-500">N</span>
              <span>{formatDMS(selectedBarangay.boundsWgs.north, true)}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-500">S</span>
              <span>{formatDMS(selectedBarangay.boundsWgs.south, true)}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-500">W</span>
              <span>{formatDMS(selectedBarangay.boundsWgs.west, false)}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-500">E</span>
              <span>{formatDMS(selectedBarangay.boundsWgs.east, false)}</span>
            </div>
            <div className="flex justify-between gap-2 pt-1 text-slate-400">
              <span className="text-slate-500">UTM</span>
              <span>
                {Math.round(selectedBarangay.boundsUtm.minE)}–{Math.round(selectedBarangay.boundsUtm.maxE)} E
              </span>
            </div>
          </div>

          <button
            onClick={() => onZoomTo(selectedBarangay)}
            className="w-full flex items-center justify-center gap-1.5 py-1.5 px-3 text-[12px] font-medium bg-[#d99b43] text-[#0e151d] hover:bg-[#e6aa54] transition-colors cursor-pointer"
          >
            <Crosshair className="w-3.5 h-3.5" />
            <span>Zoom to boundary</span>
          </button>

          {selectedBarangay.isProvisional && (
            <p className="text-[10px] text-slate-400 mt-2 leading-snug">
              Indicative PSA 2015 census boundary; not a legally surveyed cadastral parcel.
            </p>
          )}
        </div>
      )}

      {/* List of 27 barangays */}
      <div className="flex-1 overflow-y-auto gis-scroll divide-y divide-white/6">
        {filtered.length === 0 ? (
          <div className="px-4 py-8 text-center text-[12px] text-slate-400">
            No matching barangays found.
          </div>
        ) : (
          filtered.map((b) => {
            const isActive = selectedBarangay?.id === b.id;
            return (
              <button
                key={b.id}
                onClick={() => {
                  onSelect(b);
                  onZoomTo(b);
                }}
                className={`w-full text-left px-4 py-2.5 transition-colors cursor-pointer flex items-baseline justify-between gap-2 ${
                  isActive
                    ? 'bg-[#d99b43]/18 text-[#ffe3a3]'
                    : 'hover:bg-white/6 text-slate-200'
                }`}
              >
                <div className="min-w-0">
                  <div className="text-[12px] font-medium truncate">{b.name}</div>
                  <div className="text-[10px] font-mono text-slate-400 tabular-nums">
                    {b.psgc10d} · {b.elevation.mean.toFixed(0)} m avg
                  </div>
                </div>
                <span className="text-[11px] font-mono text-slate-400 tabular-nums shrink-0">
                  {b.areaKm2Utm.toFixed(2)} km²
                </span>
              </button>
            );
          })
        )}
      </div>
    </aside>
  );
}
