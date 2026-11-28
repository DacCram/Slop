import { Check } from 'lucide-react';
import { contrastRatio, getSurfaceModeInfo, type ThemeMode } from '../lib/theme';
import { cx } from '../lib/util';
import { haptic } from '../lib/haptics';

interface SurfaceShadePaletteProps {
  mode: ThemeMode;
  shadeIndex: number;
  onSelectShade: (index: number) => void;
  compact?: boolean;
}

/**
 * Vertical stacked shade intensity selector inspired by layered colour cards.
 * Allows picking deep-to-light intensity stops within the active surface mode while preserving legible ink.
 */
export function SurfaceShadePalette({
  mode,
  shadeIndex,
  onSelectShade,
  compact = false,
}: SurfaceShadePaletteProps) {
  const info = getSurfaceModeInfo(mode);
  if (!info) return null;

  return (
    <div
      data-testid="surface-shade-palette"
      className="flex flex-col gap-1.5"
      role="radiogroup"
      aria-label={`${info.label} shade intensity`}
    >
      <div className="flex items-center justify-between gap-2 px-0.5">
        <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-secondary)]">
          Intensity Shade
        </span>
        <span className="text-[10px] font-mono text-[var(--text-tertiary)] truncate">
          {info.shades[shadeIndex]?.label ?? info.desc}
        </span>
      </div>

      <div className="flex flex-col items-stretch gap-1 rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-inset,var(--surface-subtle))] p-2">
        {info.shades.map((stop, idx) => {
          const isSelected = idx === shadeIndex;
          const isLightStop = contrastRatio('#ffffff', stop.hex) < contrastRatio('#080b0e', stop.hex);
          const inkColor = isLightStop ? '#080b0e' : '#ffffff';
          return (
            <button
              key={stop.hex}
              type="button"
              role="radio"
              aria-checked={isSelected}
              data-testid={`surface-shade-${idx}`}
              onClick={() => {
                haptic('selection');
                onSelectShade(idx);
              }}
              className={cx(
                'relative flex items-center justify-between rounded-full px-3 transition-all duration-150 cursor-pointer border',
                compact ? 'h-7' : 'h-8 sm:h-9',
                isSelected
                  ? isLightStop
                    ? 'z-20 scale-[1.015] ring-2 border-black/45 ring-black/25 shadow-md'
                    : 'z-20 scale-[1.015] ring-2 border-white/75 ring-white/30 shadow-md'
                  : isLightStop
                    ? 'z-10 hover:z-20 hover:scale-[1.01] border-black/20 opacity-95 hover:opacity-100'
                    : 'z-10 hover:z-20 hover:scale-[1.01] border-white/20 opacity-95 hover:opacity-100',
              )}
              style={{
                backgroundColor: stop.hex,
                color: inkColor,
              }}
              title={`${stop.label} (${stop.hex})`}
              aria-label={`${stop.label} (${stop.hex})`}
            >
              <span className="text-[10px] font-mono font-semibold uppercase tracking-wider truncate">
                {stop.hex}
              </span>
              <span className="flex items-center gap-1.5 text-[10px] font-semibold">
                <span className="hidden sm:inline">{stop.label}</span>
                {isSelected && <Check className="h-3.5 w-3.5 shrink-0" />}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
