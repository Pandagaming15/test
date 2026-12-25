import { useState } from 'react';
import { X } from 'lucide-react';
import type { PagbilaoDataset } from '../types/geo';
import type { Phase2Dataset } from '../types/game';

interface Props {
  open: boolean;
  onClose: () => void;
  geo: PagbilaoDataset;
  phase2: Phase2Dataset;
  onTeleportXZ?: (x: number, z: number) => void;
}

type Tab = 'overview' | 'daungan' | 'audit' | 'landmarks' | 'bridges' | 'roads' | 'sources';

export function QualityReportModal({ open, onClose, geo, phase2, onTeleportXZ }: Props) {
  const [tab, setTab] = useState<Tab>('overview');
  if (!open) return null;

  const v = phase2.validation;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
      <div className="w-full max-w-3xl max-h-[85vh] flex flex-col bg-[#0f1720] border border-white/15 text-slate-100 shadow-2xl">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-white/10">
          <div>
            <h2 className="text-[15px] font-semibold tracking-tight text-[#ffe3a3]">
              Pagbilao Digital Twin — Phase 006 Quality & Barangay Audit
            </h2>
            <p className="text-[11px] text-slate-400">
              {phase2.manifest.crs} · {phase2.manifest.scale} · Generated {v.generatedAt.slice(0, 10)}
            </p>
          </div>
          <button
            onClick={onClose}
            aria-label="Close report"
            className="p-1.5 text-slate-400 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex flex-wrap gap-1 px-5 pt-2.5 border-b border-white/10 text-[12px]">
          {(
            [
              ['overview', 'Overview'],
              ['daungan', 'Daungan Report'],
              ['audit', '27 Barangays'],
              ['landmarks', `Landmarks (${v.landmarks.totalPlaced})`],
              ['bridges', `Bridges (${v.bridges.total})`],
              ['roads', 'Road QC'],
              ['sources', 'Sources'],
            ] as Array<[Tab, string]>
          ).map(([id, label]) => (
            <button
              key={id}
              onClick={() => setTab(id)}
              className={`px-3 py-2 font-medium border-b-2 transition-colors cursor-pointer ${
                tab === id
                  ? 'border-[#d99b43] text-[#ffe3a3]'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto gis-scroll p-5 text-[12px] space-y-4">
          {tab === 'overview' && (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 font-mono">
                <div className="p-3 bg-[#16212d] border border-white/10">
                  <div className="text-[10px] text-slate-400">Modeled Buildings</div>
                  <div className="text-[18px] text-slate-100 mt-0.5">
                    {v.buildings.totalModeled.toLocaleString()}
                  </div>
                  <div className="text-[10px] text-slate-500">
                    {v.buildings.outsideMunicipalBoundary} outside filtered
                  </div>
                </div>
                <div className="p-3 bg-[#16212d] border border-white/10">
                  <div className="text-[10px] text-slate-400">Custom Landmarks</div>
                  <div className="text-[18px] text-emerald-300 mt-0.5">
                    {v.landmarks.customModeled}
                  </div>
                  <div className="text-[10px] text-slate-500">
                    {v.landmarks.osmModeled} OSM-modeled
                  </div>
                </div>
                <div className="p-3 bg-[#16212d] border border-white/10">
                  <div className="text-[10px] text-slate-400">Road Segments</div>
                  <div className="text-[18px] text-slate-100 mt-0.5">
                    {v.roads.totalGeneratedSegments}
                  </div>
                  <div className="text-[10px] text-slate-500">
                    {v.roads.filteredProposedOrConstruction} proposed excluded
                  </div>
                </div>
                <div className="p-3 bg-[#16212d] border border-white/10">
                  <div className="text-[10px] text-slate-400">Bridges & Rail</div>
                  <div className="text-[18px] text-slate-100 mt-0.5">
                    {v.bridges.total} / {v.railways.totalTrackSegments}
                  </div>
                  <div className="text-[10px] text-slate-500">
                    PNR 1067 mm gauge
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="p-3.5 bg-[#141e29] border border-white/10">
                  <h3 className="text-[12px] font-semibold text-slate-200 mb-2">
                    Building Confidence Breakdown
                  </h3>
                  <div className="space-y-1 font-mono text-[11px]">
                    <div className="flex justify-between">
                      <span className="text-emerald-300">VERIFIED</span>
                      <span>{v.buildings.byConfidence.verified.toLocaleString()}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-sky-300">SUPPORTED</span>
                      <span>{v.buildings.byConfidence.supported.toLocaleString()}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-amber-300">ESTIMATED</span>
                      <span>{v.buildings.byConfidence.estimated.toLocaleString()}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">UNKNOWN (untagged OSM)</span>
                      <span>{v.buildings.byConfidence.unknown.toLocaleString()}</span>
                    </div>
                  </div>
                  <p className="text-[10.5px] text-slate-400 mt-2.5 leading-relaxed">
                    Plain untagged <code>building=yes</code> polygons are honestly classified as <strong>unknown</strong> instead of guessing residential or commercial types.
                  </p>
                </div>

                <div className="p-3.5 bg-[#141e29] border border-white/10">
                  <h3 className="text-[12px] font-semibold text-slate-200 mb-2">
                    Building Categories
                  </h3>
                  <div className="grid grid-cols-2 gap-x-4 gap-y-1 font-mono text-[11px]">
                    {Object.entries(v.buildings.byCategory)
                      .sort((a, b) => b[1] - a[1])
                      .map(([k, cnt]) => (
                        <div key={k} className="flex justify-between">
                          <span className="capitalize text-slate-300">{k}</span>
                          <span>{cnt}</span>
                        </div>
                      ))}
                  </div>
                </div>
              </div>

              <div className="p-3.5 bg-[#141e29] border border-white/10 text-[11px] text-slate-300 space-y-1">
                <div>
                  <strong>Municipal Area (PSA 27 Barangays):</strong>{' '}
                  {geo.meta.validation.calculatedAreaKm2Utm.toFixed(2)} km² (UTM 51N) vs 177.60 km² official published
                </div>
                <div>
                  <strong>Spatial Quality Checks:</strong> {v.buildings.buildingRoadOverlapWarnings} building–road overlap warning(s) · {v.buildings.invalidOrSkippedGeometry} invalid/oversized footprints skipped · {v.roads.duplicateGeometryWarnings} duplicate road segment check hits
                </div>
              </div>
            </>
          )}

          {tab === 'daungan' && phase2.daunganEnv && (
            <div className="space-y-4">
              <div className="flex items-start justify-between gap-3 p-3.5 bg-[#16212d] border border-white/10">
                <div>
                  <h3 className="text-[13px] font-semibold text-[#ffe3a3]">
                    {phase2.daunganEnv.barangay} — Completion & Transparency Report
                  </h3>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    PSGC {phase2.daunganEnv.psgc} · {phase2.daunganEnv.areaKm2.toFixed(4)} km² · Permanently mounted (chunk-unload safe)
                  </p>
                </div>
                {onTeleportXZ && (
                  <button
                    onClick={() => {
                      onTeleportXZ(phase2.daunganEnv!.centerXZ[0], phase2.daunganEnv!.centerXZ[1]);
                      onClose();
                    }}
                    className="px-3 py-1.5 text-[11px] font-medium bg-[#d99b43] text-[#0e151d] cursor-pointer"
                  >
                    Visit Daungan
                  </button>
                )}
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 font-mono text-[11px]">
                <div className="p-2.5 bg-[#141e29] border border-white/10">
                  <div className="text-[10px] text-slate-400">OSM Roads</div>
                  <div className="text-[16px] text-slate-100">{phase2.daunganEnv.stats.osmRoadSegments}</div>
                </div>
                <div className="p-2.5 bg-[#141e29] border border-white/10">
                  <div className="text-[10px] text-slate-400">Infill Buildings</div>
                  <div className="text-[16px] text-amber-300">{phase2.daunganEnv.stats.generatedEstimatedBuildings}</div>
                </div>
                <div className="p-2.5 bg-[#141e29] border border-white/10">
                  <div className="text-[10px] text-slate-400">Poles / Wires</div>
                  <div className="text-[16px] text-emerald-300">
                    {phase2.daunganEnv.stats.electricalPoles} / {phase2.daunganEnv.stats.overheadWireSpans}
                  </div>
                </div>
                <div className="p-2.5 bg-[#141e29] border border-white/10">
                  <div className="text-[10px] text-slate-400">Props / Trees</div>
                  <div className="text-[16px] text-slate-100">
                    {phase2.daunganEnv.stats.streetProps} / {phase2.daunganEnv.stats.trees}
                  </div>
                </div>
              </div>

              <div className="p-3 bg-[#141e29] border border-emerald-500/25">
                <div className="font-semibold text-emerald-300 mb-1.5">Verified Real Features</div>
                <ul className="list-disc pl-4 space-y-1 text-[11px] text-slate-200">
                  {phase2.daunganEnv.verifiedFeatures.map((f) => <li key={f}>{f}</li>)}
                </ul>
              </div>

              <div className="p-3 bg-[#141e29] border border-amber-500/25">
                <div className="font-semibold text-amber-300 mb-1.5">Generated Estimated Details</div>
                <ul className="list-disc pl-4 space-y-1 text-[11px] text-slate-200">
                  {phase2.daunganEnv.estimatedFeatures.map((f) => <li key={f}>{f}</li>)}
                </ul>
              </div>

              <div className="p-3 bg-[#1a1614] border border-rose-500/25">
                <div className="font-semibold text-rose-300 mb-1.5">Remaining Missing Source Data</div>
                <ul className="list-disc pl-4 space-y-1 text-[11px] text-slate-300">
                  {phase2.daunganEnv.missingDataNotes.map((f) => <li key={f}>{f}</li>)}
                </ul>
              </div>
            </div>
          )}

          {tab === 'audit' && (
            <div className="space-y-2">
              <p className="text-[11px] text-slate-400 mb-2">
                Geographic completeness checklist across all {phase2.barangayAudit?.length ?? 27} PSA barangays in Pagbilao.
              </p>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-[10.5px] font-mono">
                  <thead>
                    <tr className="border-b border-white/15 text-slate-400">
                      <th className="py-1.5 pr-2">Barangay</th>
                      <th className="py-1.5 px-1.5">Roads</th>
                      <th className="py-1.5 px-1.5">OSM Bldgs</th>
                      <th className="py-1.5 px-1.5">Infill</th>
                      <th className="py-1.5 px-1.5">LMs</th>
                      <th className="py-1.5 px-1.5">Status</th>
                      <th className="py-1.5 pl-2"></th>
                    </tr>
                  </thead>
                  <tbody>
                    {(phase2.barangayAudit || []).map((b) => (
                      <tr key={b.psgc} className="border-b border-white/5 hover:bg-white/5">
                        <td className="py-1.5 pr-2 text-slate-100 font-sans">{b.name}</td>
                        <td className="py-1.5 px-1.5">{b.osmRoads}</td>
                        <td className="py-1.5 px-1.5">{b.osmBuildings}</td>
                        <td className="py-1.5 px-1.5 text-amber-300">{b.estimatedInfillBuildings || '—'}</td>
                        <td className="py-1.5 px-1.5">{b.landmarks}</td>
                        <td className="py-1.5 px-1.5 font-sans">
                          <span className={
                            b.status.includes('High') ? 'text-emerald-300' :
                            b.status.includes('Reconstructed') ? 'text-sky-300' :
                            b.status.includes('Partial') ? 'text-amber-300' : 'text-rose-300'
                          }>
                            {b.status}
                          </span>
                        </td>
                        <td className="py-1.5 pl-2 text-right">
                          {onTeleportXZ && (
                            <button
                              onClick={() => {
                                onTeleportXZ(b.centerXZ[0], b.centerXZ[1]);
                                onClose();
                              }}
                              className="px-2 py-0.5 bg-[#1e2e3f] hover:bg-[#d99b43] hover:text-[#0e151d] border border-white/10 font-sans cursor-pointer"
                            >
                              Go
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {tab === 'landmarks' && (
            <div className="space-y-4">
              <div>
                <h3 className="text-[12px] font-semibold text-[#ffe3a3] mb-2">
                  Custom 3D Heritage & Civic Models ({v.landmarks.customModeled})
                </h3>
                <div className="space-y-2">
                  {phase2.landmarks
                    .filter((l) => l.status === 'modeled_custom')
                    .map((lm) => (
                      <div
                        key={lm.id}
                        className="p-3 bg-[#141e29] border border-white/10 flex items-start justify-between gap-3"
                      >
                        <div>
                          <div className="font-medium text-slate-100">
                            {lm.name}{' '}
                            <span className="ml-1.5 text-[10px] font-mono text-emerald-300 uppercase">
                              [{lm.confidence}]
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-400 mt-0.5">{lm.description}</div>
                          <div className="text-[10px] font-mono text-slate-500 mt-1">
                            {lm.barangay} · {lm.wgs[0].toFixed(5)}, {lm.wgs[1].toFixed(5)}
                          </div>
                        </div>
                        {onTeleportXZ && (
                          <button
                            onClick={() => {
                              onTeleportXZ(lm.worldXZ[0], lm.worldXZ[1]);
                              onClose();
                            }}
                            className="shrink-0 px-2.5 py-1 text-[11px] bg-[#d99b43] text-[#0e151d] font-medium cursor-pointer"
                          >
                            Visit
                          </button>
                        )}
                      </div>
                    ))}
                </div>
              </div>

              <div>
                <h3 className="text-[12px] font-semibold text-amber-300 mb-2">
                  Discovered Official Sites Pending Exact GPS Pin ({v.landmarks.unverifiedLocationList.length})
                </h3>
                <div className="space-y-1.5">
                  {v.landmarks.unverifiedLocationList.map((u) => (
                    <div key={u.name} className="p-2.5 bg-[#1a1a14] border border-amber-500/25 text-[11px]">
                      <div className="font-medium text-amber-200">{u.name}</div>
                      <div className="text-slate-400">{u.note}</div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {tab === 'bridges' && (
            <div className="space-y-2">
              <div className="text-[11px] text-slate-400 mb-2">
                {v.bridges.roadBridges} road bridges · {v.bridges.railBridges} PNR rail bridges (incl. steel truss) · {v.bridges.historicBridges} documented historic stone/concrete bridges · {v.bridges.nearMappedWaterway} validated near mapped waterways.
              </div>
              {phase2.bridges.map((br) => (
                <div key={br.id} className="p-2.5 bg-[#141e29] border border-white/10 flex items-center justify-between gap-2">
                  <div>
                    <div className="font-medium text-slate-100">
                      {br.name}{' '}
                      <span className="text-[10px] font-mono text-sky-300 uppercase ml-1">
                        {br.style.replace('_', ' ')}
                      </span>
                    </div>
                    <div className="text-[10.5px] text-slate-400">
                      {br.barangay} · {br.lengthM} m × {br.widthM} m · {br.confidence.toUpperCase()}
                      {br.waterwayName ? ` · Near ${br.waterwayName}` : ''}
                    </div>
                  </div>
                  {onTeleportXZ && (
                    <button
                      onClick={() => {
                        onTeleportXZ(br.centerXZ[0], br.centerXZ[1]);
                        onClose();
                      }}
                      className="px-2.5 py-1 text-[11px] bg-[#1e2e3f] hover:bg-[#d99b43] hover:text-[#0e151d] border border-white/12 cursor-pointer"
                    >
                      Visit
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}

          {tab === 'roads' && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 font-mono text-[11px]">
                {Object.entries(v.roads.byClass).map(([cls, cnt]) => (
                  <div key={cls} className="p-2.5 bg-[#141e29] border border-white/10 flex justify-between">
                    <span className="capitalize text-slate-300">{cls}</span>
                    <span>{cnt}</span>
                  </div>
                ))}
              </div>
              <div className="p-3.5 bg-[#141e29] border border-white/10 text-[11px] space-y-1 text-slate-300">
                <div><strong>Real OSM widths preserved:</strong> {v.roads.withOsmWidth} / {v.roads.totalGeneratedSegments}</div>
                <div><strong>Fallback municipal widths when untagged:</strong> National 10 m · Provincial 8 m · Barangay/Residential 4 m</div>
                <div><strong>Shared junction nodes (degree ≥ 3):</strong> {v.roads.intersectionNodes}</div>
                <div><strong>Unconnected dead-end endpoints:</strong> {v.roads.unconnectedEndpoints} (toggle in QC panel to inspect in 3D)</div>
                <div><strong>Filtered unbuilt proposed roads:</strong> {v.roads.filteredProposedOrConstruction} (e.g., proposed SLEX/QuBEx corridors excluded from active town roads)</div>
              </div>
            </div>
          )}

          {tab === 'sources' && (
            <div className="space-y-2.5">
              <h3 className="text-[12px] font-semibold text-[#ffe3a3]">Source Hierarchy</h3>
              {v.sourceHierarchy.map((s) => (
                <div key={s} className="p-2.5 bg-[#141e29] border border-white/10 text-[11.5px] text-slate-200">
                  {s}
                </div>
              ))}
              <p className="text-[11px] text-slate-400 pt-2">
                Attribution: {phase2.manifest.attribution}
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
