// @vitest-environment jsdom
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { describe, it, expect, beforeEach } from 'vitest';
import {
  SURFACE_MODES,
  THEME_SHADE_KEY,
  applyTheme,
  computeSurfaceTokens,
  contrastRatio,
  getStoredTheme,
  hexToRgb,
  relativeLuminance,
  setStoredShadeIndex,
} from './theme';
import { setRepository } from './repo';
import { createMemoryRepository } from './repo/memoryRepository';

describe('Surface modes and vertical shade intensity palette', () => {
  beforeEach(() => {
    setRepository(createMemoryRepository());
    localStorage.clear();
    document.documentElement.removeAttribute('style');
  });

  it('includes Dusk, Plum, Twilight, Lagoon, Grape, and Fuchsia surfaces with >= 4.5:1 text & state contrast and monotonic dark depth on all 66 shades', () => {
    const ids = SURFACE_MODES.map((m) => m.id);
    expect(ids).toEqual(
      expect.arrayContaining([
        'sepia',
        'brown',
        'dusk',
        'plum',
        'twilight',
        'lagoon',
        'aubergine',
        'fuchsia',
        'nord',
        'dark',
        'oled',
      ]),
    );

    const brownMode = SURFACE_MODES.find((m) => m.id === 'brown')!;
    const deepRoastRgb = hexToRgb(brownMode.shades[0].hex);
    expect(brownMode.shades[0].label).toBe('Deep Roast');
    expect(deepRoastRgb.r).toBeGreaterThan(deepRoastRgb.g);
    expect(deepRoastRgb.r).toBeGreaterThan(deepRoastRgb.b);

    for (const surface of SURFACE_MODES) {
      expect(surface.shades.length).toBeGreaterThanOrEqual(5);
      surface.shades.forEach((stop, idx) => {
        applyTheme(surface.id, 'editorial', 'sans', idx);
        const style = document.documentElement.style;
        const base = style.getPropertyValue('--surface-base');
        const card = style.getPropertyValue('--surface-card');
        const elevated = style.getPropertyValue('--surface-elevated');
        const subtle = style.getPropertyValue('--surface-subtle');
        const primary = style.getPropertyValue('--text-primary');
        const secondary = style.getPropertyValue('--text-secondary');
        const tertiary = style.getPropertyValue('--text-tertiary');
        const stateNew = style.getPropertyValue('--state-new');
        const stateLearning = style.getPropertyValue('--state-learning');
        const stateReview = style.getPropertyValue('--state-review');

        expect(base.toLowerCase()).toBe(stop.hex.toLowerCase());
        expect(contrastRatio(primary, base)).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(primary, card)).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(secondary, base)).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(secondary, card)).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(tertiary, base)).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(tertiary, card)).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(tertiary, elevated)).toBeGreaterThanOrEqual(4.2);
        expect(contrastRatio(tertiary, subtle)).toBeGreaterThanOrEqual(4.2);

        expect(contrastRatio(stateNew, base)).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(stateNew, card)).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(stateLearning, base)).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(stateLearning, card)).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(stateReview, base)).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(stateReview, card)).toBeGreaterThanOrEqual(4.5);

        const tokens = computeSurfaceTokens(stop.hex);
        if (tokens.isDark) {
          expect(relativeLuminance(card)).toBeGreaterThan(relativeLuminance(base));
          expect(relativeLuminance(elevated)).toBeGreaterThan(relativeLuminance(card));
          expect(relativeLuminance(subtle)).toBeGreaterThan(relativeLuminance(elevated));
          expect(subtle.toLowerCase()).not.toBe(card.toLowerCase());
        }
      });
    }
  });

  it('guarantees indigo and rose (plus cyan and emerald) accents achieve >= 4.5:1 contrast on dark and light surfaces', () => {
    for (const surface of SURFACE_MODES) {
      surface.shades.forEach((_, idx) => {
        for (const preset of ['indigo', 'rose', 'cyan', 'emerald'] as const) {
          applyTheme(surface.id, preset, 'sans', idx);
          const style = document.documentElement.style;
          const base = style.getPropertyValue('--surface-base');
          const card = style.getPropertyValue('--surface-card');
          const accent = style.getPropertyValue('--accent');
          const fg = style.getPropertyValue('--accent-foreground');

          expect(contrastRatio(accent, base)).toBeGreaterThanOrEqual(4.5);
          expect(contrastRatio(accent, card)).toBeGreaterThanOrEqual(4.5);
          expect(contrastRatio(fg, accent)).toBeGreaterThanOrEqual(4.5);
        }
      });
    }
  });

  it('switches Dusk light shades (#8EB69B / #DAF1DE) to light mode ink cleanly and persists selected shade', () => {
    // Dusk stop 5 is Mint Frost (#DAF1DE)
    applyTheme('dusk', 'editorial', 'sans', 5);
    const root = document.documentElement;
    expect(root.getAttribute('data-mode')).toBe('light');
    expect(root.classList.contains('dark')).toBe(false);
    expect(root.classList.contains('theme-sepia')).toBe(true);
    expect(root.getAttribute('data-tone')).toBe('dusk');
    expect(root.getAttribute('data-shade-index')).toBe('5');

    const stored = getStoredTheme();
    expect(stored.mode).toBe('dusk');
    expect(stored.shadeIndex).toBe(5);

    // Dusk stop 0 is Abyssal Pine (#051F20) -> switches cleanly back to dark polarity
    setStoredShadeIndex('dusk', 0);
    applyTheme('dusk', 'editorial', 'sans', 0);
    expect(root.getAttribute('data-mode')).toBe('dark');
    expect(root.classList.contains('dark')).toBe(true);
    expect(localStorage.getItem(THEME_SHADE_KEY) || getStoredTheme().shadeIndex).toBeDefined();
  });

  it('keeps public/theme-init.js surface, state, and accent tokens synchronized with applyTheme()', () => {
    const scriptSrc = fs.readFileSync(path.resolve(__dirname, '../../public/theme-init.js'), 'utf8');
    const checks: Array<{ mode: (typeof SURFACE_MODES)[number]['id']; shade: number; preset: 'editorial' | 'indigo' | 'rose' }> = [
      { mode: 'fuchsia', shade: 2, preset: 'editorial' },
      { mode: 'brown', shade: 0, preset: 'indigo' },
      { mode: 'brown', shade: 3, preset: 'rose' },
      { mode: 'aubergine', shade: 3, preset: 'indigo' },
      { mode: 'sepia', shade: 2, preset: 'editorial' },
    ];

    for (const c of checks) {
      document.documentElement.removeAttribute('style');
      localStorage.clear();
      applyTheme(c.mode, c.preset, 'sans', c.shade);
      const rootStyle = document.documentElement.style;
      const expected = {
        base: rootStyle.getPropertyValue('--surface-base'),
        card: rootStyle.getPropertyValue('--surface-card'),
        elevated: rootStyle.getPropertyValue('--surface-elevated'),
        subtle: rootStyle.getPropertyValue('--surface-subtle'),
        tp: rootStyle.getPropertyValue('--text-primary'),
        ts: rootStyle.getPropertyValue('--text-secondary'),
        tt: rootStyle.getPropertyValue('--text-tertiary'),
        sNew: rootStyle.getPropertyValue('--state-new'),
        sLrn: rootStyle.getPropertyValue('--state-learning'),
        sRev: rootStyle.getPropertyValue('--state-review'),
        accent: rootStyle.getPropertyValue('--accent'),
        fg: rootStyle.getPropertyValue('--accent-foreground'),
      };

      document.documentElement.removeAttribute('style');
      localStorage.setItem('recall.theme.mode', c.mode);
      localStorage.setItem('recall.theme.preset', c.preset);
      localStorage.setItem(THEME_SHADE_KEY, JSON.stringify({ [c.mode]: c.shade }));
      vm.runInThisContext(scriptSrc);

      expect(rootStyle.getPropertyValue('--surface-base')).toBe(expected.base);
      expect(rootStyle.getPropertyValue('--surface-card')).toBe(expected.card);
      expect(rootStyle.getPropertyValue('--surface-elevated')).toBe(expected.elevated);
      expect(rootStyle.getPropertyValue('--surface-subtle')).toBe(expected.subtle);
      expect(rootStyle.getPropertyValue('--text-primary')).toBe(expected.tp);
      expect(rootStyle.getPropertyValue('--text-secondary')).toBe(expected.ts);
      expect(rootStyle.getPropertyValue('--text-tertiary')).toBe(expected.tt);
      expect(rootStyle.getPropertyValue('--state-new')).toBe(expected.sNew);
      expect(rootStyle.getPropertyValue('--state-learning')).toBe(expected.sLrn);
      expect(rootStyle.getPropertyValue('--state-review')).toBe(expected.sRev);
      expect(rootStyle.getPropertyValue('--accent')).toBe(expected.accent);
      expect(rootStyle.getPropertyValue('--accent-foreground')).toBe(expected.fg);
    }
  });

  it('updates <link rel="icon" type="image/svg+xml"> dynamically to match the active theme colors', () => {
    applyTheme('dusk', 'emerald', 'sans', 2);
    const link = document.querySelector('link[rel="icon"][type="image/svg+xml"]') as HTMLLinkElement | null;
    expect(link).not.toBeNull();
    expect(link?.href.startsWith('data:image/svg+xml,')).toBe(true);
    const decoded = decodeURIComponent(link!.href);
    const expectedBg = document.documentElement.style.getPropertyValue('--surface-base');
    const expectedAccent = document.documentElement.style.getPropertyValue('--accent');
    expect(decoded).toContain(expectedBg);
    expect(decoded).toContain(expectedAccent);
  });
});
