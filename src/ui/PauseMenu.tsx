import { useState } from 'react';
import { X } from 'lucide-react';
import type { GraphicsSettings } from '../types/game';

interface PauseMenuProps {
  open: boolean;
  onResume: () => void;
  onOpenMap: () => void;
  onOpenValidation: () => void;
  onSwitchToExplore: () => void;
  graphics: GraphicsSettings;
  onChangeGraphics: (next: GraphicsSettings) => void;
}

export function PauseMenu({
  open,
  onResume,
  onOpenMap,
  onOpenValidation,
  onSwitchToExplore,
  graphics,
  onChangeGraphics,
}: PauseMenuProps) {
  const [section, setSection] = useState<'main' | 'controls' | 'graphics'>('main');

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Game paused"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#070d13]/78 p-4"
    >
      <div className="w-full max-w-md bg-[#101821] border border-white/14 text-slate-100 shadow-2xl">
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/10">
          <div>
            <h2 className="text-[15px] font-semibold tracking-tight">
              {section === 'main' ? 'Paused' : section === 'controls' ? 'Controls' : 'Graphics Settings'}
            </h2>
            <p className="text-[11px] text-slate-400">Pagbilao Open World · Phase 002</p>
          </div>
          <button
            onClick={onResume}
            aria-label="Resume"
            className="p-1.5 text-slate-400 hover:text-slate-100 hover:bg-white/8 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5">
          {section === 'main' && (
            <div className="flex flex-col gap-2">
              <button
                onClick={onResume}
                className="w-full py-2.5 px-4 text-[13px] font-medium bg-[#d99b43] text-[#0e151d] hover:bg-[#e6aa54] transition-colors cursor-pointer"
              >
                Resume Game
              </button>
              <button
                onClick={() => {
                  onResume();
                  onOpenMap();
                }}
                className="w-full py-2 px-4 text-[12.5px] font-medium bg-[#182330] text-slate-100 border border-white/10 hover:bg-[#202f40] transition-colors cursor-pointer"
              >
                Map &amp; Landmarks
              </button>
              <button
                onClick={() => setSection('controls')}
                className="w-full py-2 px-4 text-[12.5px] font-medium bg-[#182330] text-slate-100 border border-white/10 hover:bg-[#202f40] transition-colors cursor-pointer"
              >
                Controls
              </button>
              <button
                onClick={() => setSection('graphics')}
                className="w-full py-2 px-4 text-[12.5px] font-medium bg-[#182330] text-slate-100 border border-white/10 hover:bg-[#202f40] transition-colors cursor-pointer"
              >
                Graphics Settings
              </button>
              <button
                onClick={() => {
                  onResume();
                  onOpenValidation();
                }}
                className="w-full py-2 px-4 text-[12.5px] font-medium bg-[#182330] text-slate-100 border border-white/10 hover:bg-[#202f40] transition-colors cursor-pointer"
              >
                Geographic Data &amp; Validation
              </button>
              <button
                onClick={() => {
                  onResume();
                  onSwitchToExplore();
                }}
                className="w-full py-2 px-4 text-[12.5px] font-medium text-slate-300 border border-white/10 hover:bg-white/6 transition-colors cursor-pointer mt-1"
              >
                Return to Map Explorer
              </button>
            </div>
          )}

          {section === 'controls' && (
            <div className="space-y-4">
              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-[12px]">
                <dt className="font-mono text-[#ffe3a3]">W A S D</dt>
                <dd className="text-slate-300">Move relative to camera</dd>
                <dt className="font-mono text-[#ffe3a3]">Shift</dt>
                <dd className="text-slate-300">Sprint</dd>
                <dt className="font-mono text-[#ffe3a3]">Space</dt>
                <dd className="text-slate-300">Jump</dd>
                <dt className="font-mono text-[#ffe3a3]">Mouse / Drag</dt>
                <dd className="text-slate-300">Rotate third-person camera</dd>
                <dt className="font-mono text-[#ffe3a3]">Scroll</dt>
                <dd className="text-slate-300">Adjust camera distance</dd>
                <dt className="font-mono text-[#ffe3a3]">E</dt>
                <dd className="text-slate-300">Inspect nearby building or landmark</dd>
                <dt className="font-mono text-[#ffe3a3]">M</dt>
                <dd className="text-slate-300">Open Landmarks &amp; Barangay map</dd>
                <dt className="font-mono text-[#ffe3a3]">F3</dt>
                <dd className="text-slate-300">Toggle developer debug overlay</dd>
                <dt className="font-mono text-[#ffe3a3]">Esc</dt>
                <dd className="text-slate-300">Pause / Resume</dd>
              </dl>
              <button
                onClick={() => setSection('main')}
                className="w-full py-2 text-[12px] font-medium bg-[#182330] border border-white/10 hover:bg-[#202f40] cursor-pointer"
              >
                Back
              </button>
            </div>
          )}

          {section === 'graphics' && (
            <div className="space-y-4 text-[12px]">
              <label className="flex items-center justify-between cursor-pointer">
                <span>Sun shadows (hardware GPU)</span>
                <input
                  type="checkbox"
                  checked={graphics.shadows}
                  onChange={(e) => onChangeGraphics({ ...graphics, shadows: e.target.checked })}
                  className="accent-[#d99b43] w-4 h-4"
                />
              </label>

              <label className="flex items-center justify-between cursor-pointer">
                <span>Show 3D landmark beacons</span>
                <input
                  type="checkbox"
                  checked={graphics.showLandmarks}
                  onChange={(e) => onChangeGraphics({ ...graphics, showLandmarks: e.target.checked })}
                  className="accent-[#d99b43] w-4 h-4"
                />
              </label>

              <label className="flex items-center justify-between cursor-pointer">
                <span>Show barangay lines on minimap</span>
                <input
                  type="checkbox"
                  checked={graphics.showBarangayLinesOnMinimap}
                  onChange={(e) =>
                    onChangeGraphics({ ...graphics, showBarangayLinesOnMinimap: e.target.checked })
                  }
                  className="accent-[#d99b43] w-4 h-4"
                />
              </label>

              <div>
                <div className="flex justify-between mb-1">
                  <span className="text-slate-300">Chunk draw distance</span>
                  <span className="font-mono text-[#ffe3a3] tabular-nums">
                    {graphics.drawDistanceChunks} chunks ({(graphics.drawDistanceChunks * 0.5).toFixed(1)} km)
                  </span>
                </div>
                <input
                  type="range"
                  min={2}
                  max={5}
                  step={1}
                  value={graphics.drawDistanceChunks}
                  onChange={(e) =>
                    onChangeGraphics({ ...graphics, drawDistanceChunks: Number(e.target.value) })
                  }
                  className="w-full gis-range"
                />
              </div>

              <div>
                <div className="flex justify-between mb-1">
                  <span className="text-slate-300">Atmospheric fog</span>
                  <span className="font-mono text-[#ffe3a3] tabular-nums">
                    {(graphics.fogDensity * 10000).toFixed(1)}
                  </span>
                </div>
                <input
                  type="range"
                  min={0.0001}
                  max={0.0012}
                  step={0.0001}
                  value={graphics.fogDensity}
                  onChange={(e) =>
                    onChangeGraphics({ ...graphics, fogDensity: Number(e.target.value) })
                  }
                  className="w-full gis-range"
                />
              </div>

              <button
                onClick={() => setSection('main')}
                className="w-full py-2 text-[12px] font-medium bg-[#182330] border border-white/10 hover:bg-[#202f40] cursor-pointer"
              >
                Back
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
