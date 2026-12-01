import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { Check, Palette, Sun, Type } from 'lucide-react';
import {
  NOTES_SURFACE_MODES,
  NOTES_THEME_PRESETS,
  canonicalizeNotesSurfaceMode,
  contrastRatio,
  getNotesSurfaceModeInfo,
  relativeLuminance,
  type NotesFontMode,
  type NotesSurfaceMode,
} from '../hooks/notesTheme';
import { useNotesAppearance } from '../hooks/useNotesAppearance';

export function NotesThemePanel({ compact = false }: { compact?: boolean }) {
  const {
    mode,
    preset,
    fontMode,
    shadeIndex,
    setMode,
    setPreset,
    setFontMode,
    setShadeIndex,
  } = useNotesAppearance();

  const canonicalMode = canonicalizeNotesSurfaceMode(mode);
  const modeInfo = getNotesSurfaceModeInfo(canonicalMode);
  const modeLabel = modeInfo ? modeInfo.shades[shadeIndex]?.label ?? modeInfo.desc : 'Auto OS';

  return (
    <div className="space-y-3.5 select-none text-left">
      {/* 1. Surface Mode */}
      <div className="space-y-2.5 border-b border-[var(--sn-glass-border)] pb-3.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Palette className="h-3.5 w-3.5 shrink-0 text-[var(--sn-accent)]" />
            <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--sn-ink)]">
              Surface Mode
            </span>
          </div>
          <span className="max-w-[160px] truncate font-mono text-[10px] text-[var(--sn-subtle)]">
            {modeLabel}
          </span>
        </div>

        <div className="grid grid-cols-3 gap-1.5 rounded-[22px] border border-[var(--sn-glass-border)] bg-[var(--sn-surface-soft)] p-1.5 sm:grid-cols-4">
          <button
            type="button"
            data-testid="notes-theme-mode-system"
            onClick={() => setMode('system')}
            title="Follow OS preference"
            className={`flex min-h-[42px] flex-col items-center justify-center gap-1 rounded-2xl px-1 py-1.5 text-[10px] font-semibold transition sm:min-h-0 ${
              canonicalMode === 'system'
                ? 'bg-[var(--sn-glass-strong)] text-[var(--sn-ink)] shadow-sm ring-1 ring-[var(--sn-accent)]'
                : 'text-[var(--sn-muted)] hover:text-[var(--sn-ink)]'
            }`}
          >
            <Sun className="h-3.5 w-3.5 shrink-0" />
            <span className="max-w-full truncate">Auto</span>
          </button>

          {NOTES_SURFACE_MODES.map((opt) => {
            const active = canonicalMode === opt.id;
            const midHex = opt.shades[opt.defaultShadeIndex]?.hex ?? opt.shades[1].hex;
            const hiHex =
              opt.shades[Math.min(opt.shades.length - 1, opt.defaultShadeIndex + 1)]?.hex ?? midHex;
            const loHex = opt.shades[Math.max(0, opt.defaultShadeIndex - 1)]?.hex ?? midHex;
            const swatchBg = `conic-gradient(${loHex} 0deg 120deg, ${midHex} 120deg 240deg, ${hiHex} 240deg 360deg)`;
            const dotBorder =
              relativeLuminance(midHex) > 0.45 ? 'border-black/25' : 'border-white/35';
            return (
              <button
                key={opt.id}
                type="button"
                data-testid={`notes-theme-mode-${opt.id}`}
                onClick={() => setMode(opt.id as NotesSurfaceMode)}
                title={`${opt.label} · ${opt.desc}`}
                className={`flex min-h-[42px] flex-col items-center justify-center gap-1 rounded-2xl px-1 py-1.5 text-[10px] font-semibold transition sm:min-h-0 ${
                  active
                    ? 'bg-[var(--sn-glass-strong)] text-[var(--sn-ink)] shadow-sm ring-1 ring-[var(--sn-accent)]'
                    : 'text-[var(--sn-muted)] hover:text-[var(--sn-ink)]'
                }`}
              >
                <span
                  className={`h-3.5 w-3.5 shrink-0 rounded-full border shadow-2xs ${dotBorder}`}
                  style={{ background: swatchBg }}
                />
                <span className="max-w-full truncate">{opt.label}</span>
              </button>
            );
          })}
        </div>

        {/* 2. Intensity Shade Capsule Stack */}
        {canonicalMode !== 'system' && modeInfo && (
          <div
            data-testid="notes-surface-shade-palette"
            className="flex flex-col gap-1.5 pt-0.5"
            role="radiogroup"
            aria-label={`${modeInfo.label} shade intensity`}
          >
            <div className="flex items-center justify-between gap-2 px-0.5">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--sn-muted)]">
                Intensity Shade
              </span>
              <span className="truncate font-mono text-[10px] text-[var(--sn-subtle)]">
                {modeInfo.shades[shadeIndex]?.label ?? modeInfo.desc}
              </span>
            </div>

            <div className="flex flex-col items-stretch gap-1 rounded-[22px] border border-[var(--sn-glass-border)] bg-[var(--sn-surface-soft)] p-2">
              {modeInfo.shades.map((stop, idx) => {
                const isSelected = idx === shadeIndex;
                const isLightStop =
                  contrastRatio('#ffffff', stop.hex) < contrastRatio('#080b0e', stop.hex);
                const inkColor = isLightStop ? '#080b0e' : '#ffffff';
                return (
                  <button
                    key={stop.hex}
                    type="button"
                    role="radio"
                    aria-checked={isSelected}
                    data-testid={`notes-surface-shade-${idx}`}
                    onClick={() => setShadeIndex(idx)}
                    className={`relative flex items-center justify-between rounded-full border px-3 transition-all duration-150 ${
                      compact ? 'h-7' : 'h-8 sm:h-9'
                    } ${
                      isSelected
                        ? isLightStop
                          ? 'z-20 scale-[1.015] border-black/45 shadow-md ring-2 ring-black/25'
                          : 'z-20 scale-[1.015] border-white/75 shadow-md ring-2 ring-white/30'
                        : isLightStop
                          ? 'z-10 border-black/20 opacity-95 hover:z-20 hover:scale-[1.01] hover:opacity-100'
                          : 'z-10 border-white/20 opacity-95 hover:z-20 hover:scale-[1.01] hover:opacity-100'
                    }`}
                    style={{
                      backgroundColor: stop.hex,
                      color: inkColor,
                    }}
                    title={`${stop.label} (${stop.hex})`}
                  >
                    <span className="truncate font-mono text-[10px] font-semibold uppercase tracking-wider">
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
        )}
      </div>

      {/* 3. Theme Colour / Accent Swatches */}
      <div className="space-y-2 border-b border-[var(--sn-glass-border)] pb-3.5">
        <span className="block px-0.5 text-[10px] font-bold uppercase tracking-wider text-[var(--sn-muted)]">
          Theme Colour
        </span>
        <div className="grid grid-cols-3 gap-1.5">
          {NOTES_THEME_PRESETS.map((p) => {
            const isSelected = preset === p.id;
            return (
              <button
                key={p.id}
                type="button"
                data-testid={`notes-theme-preset-${p.id}`}
                onClick={() => setPreset(p.id)}
                title={`${p.name} · ${p.tagline}`}
                className={`flex min-h-[38px] min-w-0 items-center gap-1.5 rounded-full border px-2.5 py-1.5 text-left transition sm:min-h-0 ${
                  isSelected
                    ? 'border-[var(--sn-accent)] bg-[var(--sn-accent-soft)] font-bold text-[var(--sn-ink)]'
                    : 'border-[var(--sn-glass-border)] bg-[var(--sn-surface-soft)] text-[var(--sn-muted)] hover:text-[var(--sn-ink)]'
                }`}
              >
                <span
                  className="h-3 w-3 shrink-0 rounded-full border border-black/20 shadow-2xs dark:border-white/30"
                  style={{ backgroundColor: p.accentColor }}
                />
                <span className="truncate text-[10px]">{p.name}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 4. Typography */}
      <div className="space-y-2">
        <span className="flex items-center gap-1.5 px-0.5 text-[10px] font-bold uppercase tracking-wider text-[var(--sn-muted)]">
          <Type className="h-3 w-3 text-[var(--sn-accent)]" />
          <span>Typography</span>
        </span>
        <div className="grid grid-cols-2 gap-1.5">
          {(
            [
              { id: 'default', label: 'Newsreader', sub: 'Editorial Serif', family: 'var(--font-serif)' },
              { id: 'sans', label: 'Plus Jakarta', sub: 'Clean Sans', family: 'var(--font-sans)' },
              { id: 'mono', label: 'JetBrains', sub: 'Tabular Mono', family: 'var(--font-mono)' },
              {
                id: 'brutalist-mono',
                label: 'Space Mono',
                sub: 'Brutalist Tech',
                family: 'var(--font-brutalist-mono)',
              },
            ] as Array<{ id: NotesFontMode; label: string; sub: string; family: string }>
          ).map((font) => {
            const active = fontMode === font.id;
            return (
              <button
                key={font.id}
                type="button"
                data-testid={`notes-font-mode-${font.id}`}
                onClick={() => setFontMode(font.id)}
                className={`flex min-h-[42px] items-center justify-between rounded-full border px-3 py-1.5 text-left text-xs transition sm:min-h-0 ${
                  active
                    ? 'border-[var(--sn-accent)] bg-[var(--sn-accent-soft)] font-bold text-[var(--sn-ink)]'
                    : 'border-[var(--sn-glass-border)] bg-[var(--sn-surface-soft)] text-[var(--sn-muted)] hover:text-[var(--sn-ink)]'
                }`}
              >
                <div className="min-w-0">
                  <span className="block truncate text-[11px]" style={{ fontFamily: font.family }}>
                    {font.label}
                  </span>
                  <span className="block truncate text-[9px] font-normal text-[var(--sn-subtle)]">
                    {font.sub}
                  </span>
                </div>
                {active && <Check className="ml-1 h-3.5 w-3.5 shrink-0 text-[var(--sn-accent)]" />}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export function NotesThemePicker({
  buttonClassName = 'lg-orb h-9 w-9 sm:h-10 sm:w-10',
  testId = 'btn-toggle-appearance',
}: {
  buttonClassName?: string;
  testId?: string;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const asSheet = useMatchMedia(PHONE_SHEET_QUERY);

  useEffect(() => {
    if (!isOpen) return;
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (sheetRef.current?.contains(target)) return;
      if (containerRef.current && !containerRef.current.contains(target)) {
        setIsOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleKey);
    };
  }, [isOpen]);

  return (
    <div
      ref={containerRef}
      data-popover-root="true"
      data-no-canvas-touch="true"
      onPointerDown={(e) => e.stopPropagation()}
      onTouchStart={(e) => e.stopPropagation()}
      className="relative"
    >
      <button
        type="button"
        data-testid={testId}
        onClick={() => setIsOpen((prev) => !prev)}
        title="Theme modes, shades & colours"
        aria-label="Theme & colour settings"
        aria-expanded={isOpen}
        className={`${buttonClassName} ${
          isOpen ? 'lg-orb-active' : 'text-[var(--sn-muted)] hover:text-[var(--sn-ink)]'
        }`}
      >
        <Palette className="h-4 w-4 text-[var(--sn-accent)]" />
      </button>

      {isOpen &&
        asSheet &&
        typeof document !== 'undefined' &&
        createPortal(
          // Phones: a bottom sheet in a portal. Inside the header's glass pill a `fixed` panel
          // would be positioned (and clipped) by the pill, because backdrop-filter makes it
          // the containing block. Without the sheet CSS it still sits below the status bar.
          <div
            ref={sheetRef}
            data-testid="notes-theme-picker-sheet"
            data-modal-backdrop="true"
            data-no-canvas-touch="true"
            onClick={() => setIsOpen(false)}
            className="sn-sheet-host fixed inset-0 z-[60] flex items-start justify-end bg-[var(--sn-backdrop)] px-3 pt-[calc(env(safe-area-inset-top,0px)+4.5rem)] backdrop-blur-sm"
          >
            <div
              data-testid="notes-theme-picker-popover"
              role="dialog"
              aria-modal="true"
              aria-label="Theme & appearance menu"
              onClick={(e) => e.stopPropagation()}
              className="sn-sheet lg-surface-strong sn-scrollbar-thin max-h-[82dvh] w-[min(24rem,calc(100vw-1.5rem))] overflow-y-auto rounded-[28px] p-4 pt-5 shadow-2xl"
            >
              <NotesThemePanel compact />
            </div>
          </div>,
          document.body,
        )}

      {isOpen && !asSheet && (
        <div
          data-testid="notes-theme-picker-popover"
          role="dialog"
          aria-label="Theme & appearance menu"
          className="lg-surface-strong sn-scrollbar-thin absolute right-0 top-12 z-50 mt-1 max-h-[82dvh] w-[min(24rem,calc(100vw-1.5rem))] overflow-y-auto rounded-[28px] p-4 shadow-2xl"
        >
          <NotesThemePanel compact />
        </div>
      )}
    </div>
  );
}

/** Widths at which the theme menu is a bottom sheet (matches the .sn-sheet CSS breakpoint). */
const PHONE_SHEET_QUERY = '(max-width: 640px)';

function useMatchMedia(query: string): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
        return () => {};
      }
      const mql = window.matchMedia(query);
      mql.addEventListener?.('change', onChange);
      return () => mql.removeEventListener?.('change', onChange);
    },
    [query],
  );
  const getSnapshot = useCallback(
    () =>
      typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia(query).matches
        : false,
    [query],
  );
  return useSyncExternalStore(subscribe, getSnapshot, () => false);
}
