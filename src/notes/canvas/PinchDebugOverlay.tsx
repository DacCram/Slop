import React, { useState } from 'react';
import type { PinchDebugEntry, PinchEngineKind } from './pinchEngine';

interface PinchDebugOverlayProps {
  engine: PinchEngineKind;
  vvScale: number;
  pageZoom: number;
  activePointers: number;
  entries: PinchDebugEntry[];
  onClear: () => void;
}

export const PinchDebugOverlay: React.FC<PinchDebugOverlayProps> = ({
  engine,
  vvScale,
  pageZoom,
  activePointers,
  entries,
  onClear,
}) => {
  const [hidden, setHidden] = useState(false);
  const [copied, setCopied] = useState(false);

  const vvStable = Math.abs(vvScale - 1) < 0.002;

  const handleCopy = async () => {
    const nav = typeof navigator !== 'undefined' ? navigator : null;
    const standalone =
      typeof window !== 'undefined' &&
      (window.matchMedia?.('(display-mode: standalone)').matches ||
        Boolean((nav as (Navigator & { standalone?: boolean }) | null)?.standalone));
    const lines = [
      `engine=${engine} vvScale=${vvScale.toFixed(4)} pageZoom=${pageZoom.toFixed(3)} activePointers=${activePointers} standalone=${standalone}`,
      `ua=${nav?.userAgent ?? ''} platform=${nav?.platform ?? ''} maxTouchPoints=${nav?.maxTouchPoints ?? 0}`,
      'type | ptrs | ctrl/meta | gScale | deltaY | vvScale | pageZoom | prevented | appliedBy',
      ...entries.map(
        (e) =>
          `${e.type} | ${e.pointerCount} | ${e.ctrlKey ? 'C' : '-'}${e.metaKey ? 'M' : '-'} | ${
            e.gestureScale !== null ? e.gestureScale.toFixed(3) : '-'
          } | ${e.deltaY !== null ? e.deltaY.toFixed(1) : '-'} | ${e.vvScale.toFixed(3)} | ${e.pageZoom.toFixed(2)} | ${
            e.prevented ? 'Y' : 'N'
          } | ${e.appliedBy}`,
      ),
    ];
    try {
      await nav?.clipboard?.writeText(lines.join('\n'));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1400);
    } catch {
      /* clipboard may be blocked in non-HTTPS contexts */
    }
  };

  if (hidden) {
    return (
      <button
        type="button"
        data-testid="ipad-pinch-debug-overlay"
        data-pinch-debug-overlay="true"
        data-no-canvas-touch="true"
        data-popover-root="true"
        onClick={() => setHidden(false)}
        onPointerDown={(e) => e.stopPropagation()}
        onTouchStart={(e) => e.stopPropagation()}
        className="fixed left-3 top-[68px] z-[90] rounded-md border border-stone-700/90 bg-[#141413]/90 px-2 py-1 font-mono text-[10px] text-[#F5F3EE]"
      >
        Pinch Log ({engine} · vv {vvScale.toFixed(2)})
      </button>
    );
  }

  return (
    <div
      data-testid="ipad-pinch-debug-overlay"
      data-pinch-debug-overlay="true"
      data-no-canvas-touch="true"
      data-popover-root="true"
      onPointerDown={(e) => e.stopPropagation()}
      onTouchStart={(e) => e.stopPropagation()}
      className="fixed left-3 top-[68px] z-[90] w-[360px] max-w-[calc(100vw-24px)] rounded-md border border-stone-700/90 bg-[#141413]/92 p-2 font-mono text-[10.5px] leading-tight text-[#F5F3EE]"
      style={{ pointerEvents: 'auto' }}
    >
      <div className="mb-1.5 flex items-center justify-between gap-1.5 border-b border-stone-800 pb-1.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-stone-300">
            PINCH DEBUG
          </span>
          <span className="rounded bg-stone-800 px-1.5 py-0.5 text-[10px] text-stone-200">
            {engine}
          </span>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={handleCopy}
            className="rounded border border-stone-700 bg-stone-800/80 px-1.5 py-0.5 text-[10px] text-stone-200 hover:bg-stone-700"
          >
            {copied ? 'Copied' : 'Copy'}
          </button>
          <button
            type="button"
            onClick={onClear}
            className="rounded border border-stone-700 bg-stone-800/80 px-1.5 py-0.5 text-[10px] text-stone-200 hover:bg-stone-700"
          >
            Clear
          </button>
          <button
            type="button"
            onClick={() => setHidden(true)}
            className="rounded border border-stone-700 bg-stone-800/80 px-1.5 py-0.5 text-[10px] text-stone-200 hover:bg-stone-700"
          >
            Hide
          </button>
        </div>
      </div>

      <div className="mb-1.5 grid grid-cols-3 gap-1 rounded border border-stone-800 bg-stone-950/60 px-1.5 py-1 text-[10px]">
        <div>
          <span className="text-stone-400">vv </span>
          <span className={vvStable ? 'text-emerald-400' : 'font-semibold text-[#D97757]'}>
            {vvScale.toFixed(3)}
          </span>
        </div>
        <div>
          <span className="text-stone-400">zoom </span>
          <span className="text-stone-100">{pageZoom.toFixed(2)}x</span>
        </div>
        <div>
          <span className="text-stone-400">ptrs </span>
          <span className="text-stone-100">{activePointers}</span>
        </div>
      </div>

      <div className="max-h-[190px] overflow-y-auto">
        <table className="w-full border-collapse text-left text-[9.5px] tabular-nums">
          <thead>
            <tr className="border-b border-stone-800 text-stone-400">
              <th className="py-0.5 pr-1 font-normal">type</th>
              <th className="py-0.5 pr-1 font-normal">ptr</th>
              <th className="py-0.5 pr-1 font-normal">ctrl</th>
              <th className="py-0.5 pr-1 font-normal">gScale</th>
              <th className="py-0.5 pr-1 font-normal">dy</th>
              <th className="py-0.5 pr-1 font-normal">vv</th>
              <th className="py-0.5 font-normal">zoom</th>
            </tr>
          </thead>
          <tbody>
            {entries.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-2 text-center text-stone-500">
                  Pinch with trackpad or fingers to log events
                </td>
              </tr>
            ) : (
              entries.map((row) => (
                <tr key={row.id} className="border-b border-stone-800/60 last:border-b-0">
                  <td className="py-0.5 pr-1 text-stone-200">{row.type}</td>
                  <td className="py-0.5 pr-1 text-stone-300">{row.pointerCount}</td>
                  <td className="py-0.5 pr-1 text-stone-300">
                    {row.ctrlKey ? 'C' : '-'}
                    {row.metaKey ? 'M' : ''}
                  </td>
                  <td className="py-0.5 pr-1 text-stone-300">
                    {row.gestureScale !== null ? row.gestureScale.toFixed(2) : '-'}
                  </td>
                  <td className="py-0.5 pr-1 text-stone-300">
                    {row.deltaY !== null ? row.deltaY.toFixed(0) : '-'}
                  </td>
                  <td
                    className={`py-0.5 pr-1 ${
                      Math.abs(row.vvScale - 1) < 0.002 ? 'text-emerald-400' : 'text-[#D97757]'
                    }`}
                  >
                    {row.vvScale.toFixed(2)}
                  </td>
                  <td className="py-0.5 text-stone-100">{row.pageZoom.toFixed(2)}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
