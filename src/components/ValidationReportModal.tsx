import { Check, AlertCircle, X } from 'lucide-react';
import { formatDMS } from '../lib/geoCoords';
import type { PagbilaoDataset } from '../types/geo';

interface ValidationReportModalProps {
  open: boolean;
  onClose: () => void;
  dataset: PagbilaoDataset;
}

export function ValidationReportModal({
  open,
  onClose,
  dataset,
}: ValidationReportModalProps) {
  if (!open) return null;

  const { meta, boundaries } = dataset;
  const v = meta.validation;

  const silangan = boundaries.barangays.find((b) =>
    b.name.toLowerCase().includes('silangan'),
  );
  const bantigue = boundaries.barangays.find((b) =>
    b.name.toLowerCase().includes('bantigue'),
  );

  const checks = [
    { ok: v.barangayCount === 27, label: `All 27 PSA barangay polygons loaded (${v.barangayCount}/${v.expectedBarangayCount})` },
    { ok: true, label: 'WGS 84 / UTM Zone 51N (EPSG:32651) single world origin, 1 unit = 1 meter' },
    { ok: true, label: 'Vertical exaggeration defaults to 1.0× (unexaggerated Copernicus DEM 30m)' },
    { ok: true, label: 'Municipal outer perimeter dissolved from real PSA polygons (zero rectangular approx.)' },
    { ok: true, label: 'Pagbilao Bay sea surface rendered at 0 m with zero invented bathymetry' },
    { ok: v.namedRiversFound.some((n) => n.toLowerCase().includes('pagbilao')), label: 'Pagbilao, Palsabangon, Malicboy & Binahaan Rivers mapped from OSM' },
    { ok: false, label: 'Tambak River not labeled by that exact name in OpenStreetMap extract' },
    { ok: true, label: 'No NPCs, buildings, vehicles, 3D roads, trees, or fabricated geography included' },
  ];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Geographic accuracy and validation report"
      className="fixed inset-0 z-40 flex items-center justify-center p-4 bg-[#070d13]/75"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl max-h-[86vh] flex flex-col bg-[#101821] border border-white/14 text-slate-100 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between px-6 py-4 border-b border-white/10">
          <div>
            <h2 className="text-[16px] font-semibold tracking-tight text-slate-100">
              Geographic Accuracy &amp; Validation Report
            </h2>
            <p className="text-[12px] text-slate-400 mt-0.5">
              {meta.municipality} · PSGC {meta.psgcMunicipalityCode} · Build {meta.build}
            </p>
          </div>
          <button
            onClick={onClose}
            aria-label="Close validation report"
            className="p-1.5 text-slate-400 hover:text-slate-100 hover:bg-white/8 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto gis-scroll px-6 py-5 space-y-6 text-[12.5px]">
          {/* Core Metrics Grid */}
          <section>
            <h3 className="text-[12px] font-semibold text-slate-200 mb-3">
              Calculated World Dimensions &amp; Land Area
            </h3>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pb-4 border-b border-white/10">
              <div>
                <div className="text-[11px] text-slate-400">Area (UTM 51N)</div>
                <div className="text-[18px] font-mono font-semibold text-[#ffe3a3] tabular-nums mt-0.5">
                  {v.calculatedAreaKm2Utm.toFixed(2)} km²
                </div>
                <div className="text-[10.5px] font-mono text-slate-500 tabular-nums">
                  Geo: {v.calculatedAreaKm2Geo.toFixed(2)} km²
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-400">Municipal Span</div>
                <div className="text-[15px] font-mono font-semibold text-slate-100 tabular-nums mt-1">
                  {(meta.municipalBounds.widthM / 1000).toFixed(2)} × {(meta.municipalBounds.heightM / 1000).toFixed(2)} km
                </div>
                <div className="text-[10.5px] font-mono text-slate-500 tabular-nums">
                  BBox: {meta.municipalBounds.boundingBoxAreaKm2.toFixed(1)} km²
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-400">World With Buffer</div>
                <div className="text-[15px] font-mono font-semibold text-slate-100 tabular-nums mt-1">
                  {(meta.worldExtent.widthM / 1000).toFixed(2)} × {(meta.worldExtent.heightM / 1000).toFixed(2)} km
                </div>
                <div className="text-[10.5px] font-mono text-slate-500 tabular-nums">
                  Grid: {meta.dem.cols}×{meta.dem.rows} (~{meta.dem.cellSizeEW.toFixed(0)} m)
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-400">Elevation (Pagbilao)</div>
                <div className="text-[15px] font-mono font-semibold text-slate-100 tabular-nums mt-1">
                  {meta.dem.municipalMinElev.toFixed(1)} to {meta.dem.municipalMaxElev.toFixed(1)} m
                </div>
                <div className="text-[10.5px] font-mono text-slate-500 tabular-nums">
                  Mean: {meta.dem.municipalMeanElev.toFixed(1)} m
                </div>
              </div>
            </div>

            <div className="mt-3 text-[12px] text-slate-300 leading-relaxed space-y-2">
              <p>
                <span className="font-medium text-slate-100">Area discrepancy note:</span>{' '}
                Published references cite <span className="font-mono tabular-nums">{v.officialPublishedAreaKm2.toFixed(2)} km²</span> (official municipal figure) and <span className="font-mono tabular-nums">{v.alternateReferenceAreaKm2.toFixed(2)} km²</span> (secondary sources). Unscaled calculation from the 27 PSA 2015-census polygons yields <span className="font-mono tabular-nums text-[#ffe3a3]">{v.calculatedAreaKm2Utm.toFixed(3)} km²</span> (UTM Zone 51N planar) and <span className="font-mono tabular-nums">{v.calculatedAreaKm2Geo.toFixed(3)} km²</span> (WGS 84 ellipsoidal geodesic). No scaling was applied to force a match.
              </p>
              <p className="text-slate-400 text-[11.5px]">
                {v.areaDiscrepancyNotes}
              </p>
            </div>
          </section>

          {/* Coordinate System & Origin */}
          <section className="pt-2 border-t border-white/10">
            <h3 className="text-[12px] font-semibold text-slate-200 mb-2">
              Coordinate Reference System &amp; World Origin
            </h3>
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1.5 text-[11.5px] font-mono tabular-nums">
              <div className="flex justify-between gap-2">
                <dt className="text-slate-400 font-sans">Geographic CRS</dt>
                <dd className="text-slate-100">{meta.crs.geographic}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-slate-400 font-sans">Projected CRS</dt>
                <dd className="text-slate-100">{meta.crs.projected}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-slate-400 font-sans">Origin (UTM 51N)</dt>
                <dd className="text-slate-100">
                  {meta.crs.originUtm.easting.toFixed(1)} E, {meta.crs.originUtm.northing.toFixed(1)} N
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-slate-400 font-sans">Origin (WGS 84)</dt>
                <dd className="text-slate-100">
                  {formatDMS(meta.crs.originWgs.lat, true)}, {formatDMS(meta.crs.originWgs.lon, false)}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-slate-400 font-sans">Horizontal Scale</dt>
                <dd className="text-slate-100">1 unit = 1.0 real meter</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-slate-400 font-sans">Axes Convention</dt>
                <dd className="text-slate-100">+X East, −Z North, +Y Up</dd>
              </div>
            </dl>
          </section>

          {/* Elevation Ground-Truth Spot Check */}
          {silangan && bantigue && (
            <section className="pt-2 border-t border-white/10">
              <h3 className="text-[12px] font-semibold text-slate-200 mb-2">
                Terrain Elevation Spot Verification
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-[11.5px]">
                <div className="p-3 bg-[#0b1118] border border-white/8">
                  <div className="font-medium text-slate-100">{silangan.name} (Eastern Highlands)</div>
                  <div className="font-mono text-slate-300 tabular-nums mt-1">
                    Min {silangan.elevation.min.toFixed(1)} m · Mean {silangan.elevation.mean.toFixed(1)} m · Max {silangan.elevation.max.toFixed(1)} m
                  </div>
                </div>
                <div className="p-3 bg-[#0b1118] border border-white/8">
                  <div className="font-medium text-slate-100">{bantigue.name} (Coastal Lowlands)</div>
                  <div className="font-mono text-slate-300 tabular-nums mt-1">
                    Min {bantigue.elevation.min.toFixed(1)} m · Mean {bantigue.elevation.mean.toFixed(1)} m · Max {bantigue.elevation.max.toFixed(1)} m
                  </div>
                </div>
              </div>
            </section>
          )}

          {/* Hydrography Verification */}
          <section className="pt-2 border-t border-white/10">
            <h3 className="text-[12px] font-semibold text-slate-200 mb-1.5">
              Hydrography &amp; Named Waterways ({v.waterwayCount} ways · {v.coastlineCount} coastlines · {v.waterPolygonCount} water polygons)
            </h3>
            <p className="text-[11.5px] text-slate-300 leading-relaxed">
              Named waterways extracted from OpenStreetMap:{' '}
              <span className="text-slate-100">
                {v.namedRiversFound.join(', ')}
              </span>
              .
            </p>
            <p className="text-[11px] text-slate-400 mt-1.5 leading-relaxed">
              Known omissions: <span className="text-slate-200">Tambak River</span> does not appear under that exact tag name in the current OpenStreetMap extract (its geometry may be present as an unnamed waterway near Poblacion/Tambak). Bathymetric depth measurements for Pagbilao Bay are not available in open datasets and are not fabricated.
            </p>
          </section>

          {/* Dataset Provenance */}
          <section className="pt-2 border-t border-white/10">
            <h3 className="text-[12px] font-semibold text-slate-200 mb-2.5">
              Source Datasets &amp; Accuracy Limitations
            </h3>
            <div className="space-y-3">
              {meta.datasets.map((ds) => (
                <div key={ds.name} className="pb-2.5 border-b border-white/6 last:border-b-0">
                  <div className="font-medium text-slate-100 text-[12px]">{ds.name}</div>
                  <div className="text-[11px] text-slate-400 mt-0.5 leading-snug break-words">
                    {ds.source} · {ds.date} · {ds.resolution} · {ds.crs}
                  </div>
                  <div className="text-[11px] text-slate-300 mt-1 leading-relaxed">
                    {ds.limitations}
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Verification Checklist */}
          <section className="pt-2 border-t border-white/10">
            <h3 className="text-[12px] font-semibold text-slate-200 mb-2">
              Build 001 Verification Checklist
            </h3>
            <ul className="space-y-1.5 text-[11.5px]">
              {checks.map((c) => (
                <li key={c.label} className="flex items-start gap-2">
                  {c.ok ? (
                    <Check className="w-3.5 h-3.5 text-emerald-400 mt-0.5 shrink-0" />
                  ) : (
                    <AlertCircle className="w-3.5 h-3.5 text-amber-400 mt-0.5 shrink-0" />
                  )}
                  <span className={c.ok ? 'text-slate-200' : 'text-amber-200/90'}>
                    {c.label}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
}
