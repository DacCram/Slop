import { useState, useRef, useEffect } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, ChevronDown, Laptop, Moon, Palette, Sun, Type } from 'lucide-react';
import { THEME_PRESETS, type FontMode, type ThemeMode, type ThemePreset } from '../lib/theme';
import { cx } from '../lib/util';

interface ThemePickerProps {
  mode: ThemeMode;
  preset: ThemePreset;
  fontMode?: FontMode;
  onSelectMode: (mode: ThemeMode) => void;
  onSelectPreset: (preset: ThemePreset) => void;
  onSelectFontMode?: (fontMode: FontMode) => void;
}

export function ThemePicker({
  mode,
  preset,
  fontMode = 'default',
  onSelectMode,
  onSelectPreset,
  onSelectFontMode,
}: ThemePickerProps) {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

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

  const activePreset = THEME_PRESETS.find((p) => p.id === preset) || THEME_PRESETS[0];

  return (
    <div ref={containerRef} className="relative">
      {/* Header Trigger Button: Clear Palette dropdown */}
      <button
        onClick={() => setIsOpen((prev) => !prev)}
        className={cx(
          'group relative flex min-h-[44px] items-center gap-2 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-all duration-150 active:scale-95 focus-visible:ring-2 focus-visible:ring-[var(--accent)]',
          isOpen
            ? 'border-[var(--accent)] bg-[var(--accent-subtle)] text-[var(--text-primary)] shadow-xs'
            : 'border-[var(--border-subtle)] bg-[var(--surface-card)] text-[var(--text-secondary)] hover:border-[var(--border-subtle)] hover:bg-[var(--surface-elevated)] hover:text-[var(--text-primary)]',
        )}
        title="Change theme, appearance & typography"
        aria-label="Theme & palette settings"
        aria-expanded={isOpen}
      >
        <Palette className="h-3.5 w-3.5 text-[var(--accent)] shrink-0" />
        <span className="hidden sm:inline font-sans font-medium text-[var(--text-primary)]">
          {activePreset.name}
        </span>
        <ChevronDown className={cx('h-3 w-3 text-[var(--text-secondary)] transition-transform duration-150', isOpen && 'rotate-180')} />
      </button>

      {/* Popover Menu */}
      <AnimatePresence>
        {isOpen && (
          <motion.div
            initial={{ opacity: 0, y: -6, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, scale: 0.96 }}
            transition={{ duration: 0.14, ease: 'easeOut' }}
            className="absolute right-0 mt-2 w-84 rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-4 shadow-xl backdrop-blur-2xl z-50 select-none text-left"
            style={{
              boxShadow: 'var(--shadow-elevated)',
            }}
          >
            {/* Header: Title + 3-way System/Light/Dark Mode Switcher */}
            <div className="flex items-center justify-between pb-3 border-b border-[var(--border-subtle)] gap-2">
              <div className="flex items-center gap-2">
                <Palette className="h-4 w-4 text-[var(--accent)]" />
                <span className="text-xs font-bold uppercase tracking-wider text-[var(--text-primary)]">
                  Appearance
                </span>
              </div>

              {/* 3-Way Mode Switcher: System / Dark / Light */}
              <div className="flex items-center rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-subtle)] p-0.5">
                <button
                  type="button"
                  onClick={() => onSelectMode('system')}
                  title="Follow system preference"
                  className={cx(
                    'flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-bold transition-all',
                    mode === 'system'
                      ? 'bg-[var(--surface-card)] text-[var(--text-primary)] shadow-xs'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                  )}
                >
                  <Laptop className="h-3 w-3" />
                  <span>Auto</span>
                </button>
                <button
                  type="button"
                  onClick={() => onSelectMode('dark')}
                  className={cx(
                    'flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-bold transition-all',
                    mode === 'dark'
                      ? 'bg-[var(--surface-card)] text-[var(--text-primary)] shadow-xs'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                  )}
                >
                  <Moon className="h-3 w-3" />
                  <span>Dark</span>
                </button>
                <button
                  type="button"
                  onClick={() => onSelectMode('light')}
                  className={cx(
                    'flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-bold transition-all',
                    mode === 'light'
                      ? 'bg-[var(--surface-card)] text-[var(--text-primary)] shadow-xs'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                  )}
                >
                  <Sun className="h-3 w-3" />
                  <span>Light</span>
                </button>
              </div>
            </div>

            {/* Typography selection */}
            {onSelectFontMode && (
              <div className="mt-3 pb-3 border-b border-[var(--border-subtle)]">
                <div className="flex items-center justify-between mb-2">
                  <span className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[var(--text-secondary)]">
                    <Type className="h-3.5 w-3.5 text-[var(--accent)]" />
                    <span>Card Typography</span>
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => onSelectFontMode('default')}
                    className={cx(
                      'flex items-center justify-between rounded-xl border p-2 text-left transition-all text-xs',
                      fontMode === 'default'
                        ? 'border-[var(--accent)] bg-[var(--accent-subtle)] text-[var(--text-primary)] font-bold'
                        : 'border-[var(--border-subtle)] bg-[var(--surface-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                    )}
                  >
                    <span className="font-serif">Newsreader (Serif)</span>
                    {fontMode === 'default' && <Check className="h-3.5 w-3.5 text-[var(--accent)]" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => onSelectFontMode('brutalist-mono')}
                    className={cx(
                      'flex items-center justify-between rounded-xl border p-2 text-left transition-all text-xs',
                      fontMode === 'brutalist-mono'
                        ? 'border-[var(--accent)] bg-[var(--accent-subtle)] text-[var(--text-primary)] font-bold'
                        : 'border-[var(--border-subtle)] bg-[var(--surface-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                    )}
                  >
                    <span className="font-mono">Brutalist Mono</span>
                    {fontMode === 'brutalist-mono' && <Check className="h-3.5 w-3.5 text-[var(--accent)]" />}
                  </button>
                </div>
              </div>
            )}

            {/* Presets List */}
            <div className="mt-3">
              <p className="px-1 text-[11px] font-bold uppercase tracking-wider text-[var(--text-secondary)] mb-2">
                Color Palette Presets
              </p>

              <div className="grid grid-cols-2 gap-2 max-h-56 overflow-y-auto pr-1">
                {THEME_PRESETS.map((p) => {
                  const isSelected = p.id === preset;
                  const canvasBg = mode === 'light' ? p.swatchBgLight : p.swatchBgDark;

                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => onSelectPreset(p.id)}
                      className={cx(
                        'group relative flex flex-col rounded-xl border p-2.5 text-left transition-all duration-150',
                        isSelected
                          ? 'border-[var(--accent)] bg-[var(--accent-subtle)] shadow-xs ring-1 ring-[var(--accent)]'
                          : 'border-[var(--border-subtle)] bg-[var(--surface-subtle)] hover:border-[var(--border-subtle)] hover:bg-[var(--surface-elevated)]',
                      )}
                    >
                      {/* Mini Swatch Preview Bar */}
                      <div
                        className="mb-2 flex h-5 w-full items-center justify-between rounded-md px-1.5 border border-black/10 dark:border-white/10"
                        style={{ backgroundColor: canvasBg }}
                      >
                        <span
                          className="h-2.5 w-2.5 rounded-full shadow-xs"
                          style={{ backgroundColor: p.accentColor }}
                        />
                        {isSelected && (
                          <Check className="h-3 w-3 text-[var(--accent)] shrink-0" />
                        )}
                      </div>

                      <div className="min-w-0">
                        <p className="text-xs font-bold text-[var(--text-primary)] truncate">
                          {p.name}
                        </p>
                        <p className="text-[10px] text-[var(--text-secondary)] truncate">
                          {p.tagline}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* High-Contrast Token Readout Footer */}
            <div className="mt-3 pt-2.5 border-t border-[var(--border-subtle)] flex items-center justify-between text-[11px] text-[var(--text-secondary)] font-mono">
              <span className="truncate">Active: {activePreset.name}</span>
              <span
                className="font-bold px-1.5 py-0.5 rounded border border-[var(--border-subtle)]"
                style={{ color: activePreset.accentColor }}
              >
                {activePreset.accentColor}
              </span>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
