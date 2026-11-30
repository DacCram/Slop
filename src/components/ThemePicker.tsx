import { useState, useRef, useEffect } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, Palette, Sun, Type } from 'lucide-react';
import {
  SURFACE_MODES,
  THEME_PRESETS,
  applyTheme,
  canonicalizeThemeMode,
  getStoredShadeIndex,
  getSurfaceModeInfo,
  relativeLuminance,
  type FontMode,
  type ThemeMode,
  type ThemePreset,
} from '../lib/theme';
import { haptic } from '../lib/haptics';
import { cx } from '../lib/util';
import { AnimatedMenuIcon } from './AnimatedMenuIcon';
import { SurfaceShadePalette } from './SurfaceShadePalette';

interface ThemePickerProps {
  mode: ThemeMode;
  preset?: ThemePreset;
  fontMode?: FontMode;
  onSelectMode: (mode: ThemeMode) => void;
  onSelectPreset?: (preset: ThemePreset) => void;
  onSelectFontMode?: (fontMode: FontMode) => void;
}

export function ThemePicker({
  mode,
  preset = 'editorial',
  fontMode = 'sans',
  onSelectMode,
  onSelectPreset,
  onSelectFontMode,
}: ThemePickerProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [shadeIndex, setShadeIndex] = useState<number>(() => getStoredShadeIndex(mode));
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setShadeIndex(getStoredShadeIndex(mode));
  }, [mode]);

  useEffect(() => {
    const syncShade = () => setShadeIndex(getStoredShadeIndex(mode));
    window.addEventListener('recall:theme-change', syncShade);
    return () => window.removeEventListener('recall:theme-change', syncShade);
  }, [mode]);

  // Close on outside click
  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  // Close on Escape key
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) {
        setIsOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen]);

  const canonicalMode = canonicalizeThemeMode(mode);
  const modeInfo = getSurfaceModeInfo(canonicalMode);
  const modeLabel = modeInfo ? modeInfo.shades[shadeIndex]?.label ?? modeInfo.desc : 'Auto OS';

  return (
    <div ref={containerRef} className="relative">
      {/* Header Trigger Button: Clear Palette dropdown (Mobile & Desktop) */}
      <button
        type="button"
        onClick={() => {
          haptic('selection');
          setIsOpen((prev) => !prev);
        }}
        className={cx(
          'menu-item-interactive h-11 w-11 sm:h-9 sm:w-9 flex items-center justify-center rounded-xl border transition-all duration-150 active:scale-95 focus-visible:ring-2 focus-visible:ring-[var(--accent)] cursor-pointer shrink-0 apple-press',
          isOpen
            ? 'border-[var(--accent)] bg-[var(--accent-subtle)] text-[var(--text-primary)] shadow-xs'
            : 'border-[var(--border-subtle)] bg-[var(--surface-card)] text-[var(--text-secondary)] hover:border-[var(--border-subtle)] hover:bg-[var(--surface-elevated)] hover:text-[var(--text-primary)]',
        )}
        title="Appearance, theme modes & typography"
        aria-label="Theme & palette settings"
        aria-expanded={isOpen}
      >
        <AnimatedMenuIcon icon={Palette} type="palette" className="h-4 w-4 text-[var(--accent)] shrink-0" />
      </button>

      {/* Popover Menu */}
      <AnimatePresence>
        {isOpen && (
          <>
            <div
              className="fixed inset-0 z-40 sm:hidden"
              onClick={() => setIsOpen(false)}
            />
            <motion.div
              data-testid="theme-picker-popover"
              role="dialog"
              aria-modal="false"
              aria-label="Appearance menu"
              initial={{ opacity: 0, y: -6, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -6, scale: 0.96 }}
              transition={{ duration: 0.14, ease: 'easeOut' }}
              className="fixed right-2.5 top-[calc(var(--safe-top,0px)+3.75rem)] sm:absolute sm:right-0 sm:top-auto sm:mt-2 w-[min(24.5rem,calc(100vw-1.25rem))] rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-3.5 sm:p-4 shadow-2xl backdrop-blur-2xl z-50 select-none text-left max-h-[calc(100dvh-var(--safe-top,0px)-7.5rem)] sm:max-h-[84dvh] overflow-y-auto scrollbar-thin"
              style={{
                boxShadow: 'var(--shadow-elevated)',
              }}
            >
              {/* 1. Surface Mode Switcher + Vertical Shade Intensity Strip */}
              <div className="space-y-2.5 pb-3 border-b border-[var(--border-subtle)]">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <AnimatedMenuIcon icon={Palette} type="palette" className="h-3.5 w-3.5 text-[var(--accent)] shrink-0" />
                    <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-primary)]">
                      Surface Mode
                    </span>
                  </div>
                  <span className="text-[10px] font-mono text-[var(--text-tertiary)] truncate max-w-[150px]">
                    {modeLabel}
                  </span>
                </div>

                <div className="grid grid-cols-4 sm:grid-cols-6 gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-subtle)] p-1">
                  <button
                    type="button"
                    onClick={() => {
                      haptic('selection');
                      applyTheme('system', preset, fontMode);
                      onSelectMode('system');
                    }}
                    title="Follow OS preference"
                    className={cx(
                      'menu-item-interactive flex flex-col items-center justify-center gap-1 min-h-[42px] sm:min-h-0 rounded-lg py-1.5 px-1 text-[10px] font-bold transition-all cursor-pointer apple-press',
                      canonicalMode === 'system'
                        ? 'bg-[var(--surface-card)] text-[var(--text-primary)] shadow-xs ring-1 ring-[var(--accent)]'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                    )}
                  >
                    <Sun className="h-3 w-3 shrink-0" />
                    <span className="truncate max-w-full">Auto</span>
                  </button>

                  {SURFACE_MODES.map((opt) => {
                    const active = canonicalMode === opt.id;
                    const midHex = opt.shades[opt.defaultShadeIndex]?.hex ?? opt.shades[1].hex;
                    const hiHex = opt.shades[Math.min(opt.shades.length - 1, opt.defaultShadeIndex + 1)]?.hex ?? midHex;
                    const loHex = opt.shades[Math.max(0, opt.defaultShadeIndex - 1)]?.hex ?? midHex;
                    const swatchBg = `conic-gradient(${loHex} 0deg 120deg, ${midHex} 120deg 240deg, ${hiHex} 240deg 360deg)`;
                    const dotBorder = relativeLuminance(midHex) > 0.45 ? 'border-black/25' : 'border-white/30';
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        data-testid={`theme-popover-mode-${opt.id}`}
                        onClick={() => {
                          haptic('selection');
                          const nextShade = getStoredShadeIndex(opt.id);
                          setShadeIndex(nextShade);
                          applyTheme(opt.id, preset, fontMode, nextShade);
                          onSelectMode(opt.id);
                        }}
                        title={`${opt.label} · ${opt.desc}`}
                        className={cx(
                          'menu-item-interactive flex flex-col items-center justify-center gap-1 min-h-[42px] sm:min-h-0 rounded-lg py-1.5 px-1 text-[10px] font-bold transition-all cursor-pointer apple-press',
                          active
                            ? 'bg-[var(--surface-card)] text-[var(--text-primary)] shadow-xs ring-1 ring-[var(--accent)]'
                            : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                        )}
                      >
                        <span
                          className={cx('h-3.5 w-3.5 rounded-full shrink-0 border shadow-2xs', dotBorder)}
                          style={{ background: swatchBg }}
                        />
                        <span className="truncate max-w-full">{opt.label}</span>
                      </button>
                    );
                  })}
                </div>

                {canonicalMode !== 'system' && (
                  <SurfaceShadePalette
                    mode={canonicalMode}
                    shadeIndex={shadeIndex}
                    compact
                    onSelectShade={(idx) => {
                      setShadeIndex(idx);
                      applyTheme(canonicalMode, preset, fontMode, idx);
                    }}
                  />
                )}
              </div>

              {/* 2. Typography selection (4 options) */}
              {onSelectFontMode && (
                <div className="mt-3 pb-3 border-b border-[var(--border-subtle)]">
                  <div className="flex items-center justify-between mb-2">
                    <span className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[var(--text-secondary)]">
                      <Type className="h-3.5 w-3.5 text-[var(--accent)]" />
                      <span>Typography</span>
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {[
                      { id: 'default' as const, label: 'Newsreader', sub: 'Editorial Serif', family: 'var(--font-serif)' },
                      { id: 'sans' as const, label: 'Plus Jakarta', sub: 'Clean Sans', family: 'var(--font-sans)' },
                      { id: 'mono' as const, label: 'JetBrains', sub: 'Tabular Mono', family: 'var(--font-mono)' },
                      { id: 'brutalist-mono' as const, label: 'Space Mono', sub: 'Brutalist Tech', family: 'var(--font-brutalist-mono)' },
                      { id: 'apple' as const, label: 'SF Pro', sub: 'Apple System', family: 'var(--font-apple)' },
                      { id: 'garamond' as const, label: 'EB Garamond', sub: 'Book Serif', family: 'var(--font-garamond)' },
                    ].map((font) => {
                      const active = fontMode === font.id;
                      return (
                        <button
                          key={font.id}
                          type="button"
                          onClick={() => {
                            haptic('selection');
                            onSelectFontMode(font.id);
                          }}
                          className={cx(
                            'menu-item-interactive flex items-center justify-between min-h-[44px] sm:min-h-0 rounded-xl border px-2.5 py-2 text-left transition-all text-xs cursor-pointer apple-press',
                            active
                              ? 'border-[var(--accent)] bg-[var(--accent-subtle)] text-[var(--text-primary)] font-bold'
                              : 'border-[var(--border-subtle)] bg-[var(--surface-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                          )}
                        >
                          <div className="min-w-0">
                            <span className="block truncate text-xs" style={{ fontFamily: font.family }}>
                              {font.label}
                            </span>
                            <span className="block text-[11px] sm:text-[10px] text-[var(--text-tertiary)] font-normal truncate">
                              {font.sub}
                            </span>
                          </div>
                          {active && <Check className="h-3.5 w-3.5 text-[var(--accent)] shrink-0 ml-1" />}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* 3. Accent & Atmosphere Swatches */}
              <div className="mt-3">
                <p className="px-0.5 text-[11px] font-bold uppercase tracking-wider text-[var(--text-secondary)] mb-2">
                  Accent Palette
                </p>

                <div className="grid grid-cols-3 gap-1.5">
                  {THEME_PRESETS.slice(0, 6).map((p) => {
                    const isSelected = preset === p.id;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => {
                          haptic('selection');
                          onSelectPreset?.(p.id);
                        }}
                        className={cx(
                          'menu-item-interactive flex items-center gap-2 min-h-[44px] sm:min-h-0 rounded-xl border px-2.5 py-2 text-left transition-all cursor-pointer apple-press min-w-0',
                          isSelected
                            ? 'border-[var(--accent)] bg-[var(--accent-subtle)] text-[var(--text-primary)] font-bold'
                            : 'border-[var(--border-subtle)] bg-[var(--surface-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                        )}
                      >
                        <span
                          className="h-3.5 w-3.5 rounded-full border border-white/25 shrink-0 shadow-2xs"
                          style={{ backgroundColor: p.accentColor }}
                        />
                        <span className="text-[11px] truncate">{p.name.split(' ')[0]}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </div>
  );
}
