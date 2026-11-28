// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import {
  NOTES_SURFACE_MODES,
  NOTES_THEME_PRESETS,
  applyNotesTheme,
  computeNotesSurfaceTokens,
  contrastRatio,
  getStoredNotesTheme,
  resolveEffectiveDark,
  type NotesFontMode,
} from './notesTheme';

describe('SlopNotes Theme System (SlopCards parity)', () => {
  beforeEach(() => {
    window.localStorage.clear();
    document.documentElement.removeAttribute('style');
  });

  it('exposes all 11 surface modes with 6 shades each and 8 theme colour presets', () => {
    expect(NOTES_SURFACE_MODES).toHaveLength(11);
    for (const mode of NOTES_SURFACE_MODES) {
      expect(mode.shades).toHaveLength(6);
      for (const stop of mode.shades) {
        const tokens = computeNotesSurfaceTokens(stop.hex);
        expect(contrastRatio(tokens.textPrimary, tokens.baseHex)).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(tokens.textPrimary, tokens.cardHex)).toBeGreaterThanOrEqual(4.5);
      }
    }
    expect(NOTES_THEME_PRESETS).toHaveLength(8);
  });

  it('applies surface mode, intensity shade, theme colour, and font mode to documentElement and persists', () => {
    applyNotesTheme('fuchsia', 'emerald', 'brutalist-mono', 0);

    const root = document.documentElement;
    expect(root.getAttribute('data-surface-mode')).toBe('fuchsia');
    expect(root.getAttribute('data-theme')).toBe('emerald');
    expect(root.getAttribute('data-shade-index')).toBe('0');
    expect(root.getAttribute('data-font-mode')).toBe('brutalist-mono');
    expect(root.getAttribute('data-appearance')).toBe('dark');
    expect(root.style.getPropertyValue('--sn-bg')).toBe('#1B0A18');
    expect(root.style.getPropertyValue('--font-ui')).toBe('var(--font-brutalist-mono)');

    const stored = getStoredNotesTheme();
    expect(stored.mode).toBe('fuchsia');
    expect(stored.preset).toBe('emerald');
    expect(stored.fontMode).toBe('brutalist-mono');
    expect(stored.shadeIndex).toBe(0);
  });

  it('resolves light vs dark automatically based on shade luminance', () => {
    expect(resolveEffectiveDark('fuchsia', 0)).toBe(true); // #1B0A18 Velvet Obsidian
    expect(resolveEffectiveDark('fuchsia', 5)).toBe(false); // #FDF2FA Petal Rose
    expect(resolveEffectiveDark('sepia', 0)).toBe(true); // #2B1810 Roasted Umber
    expect(resolveEffectiveDark('sepia', 4)).toBe(false); // #EFE8D8 Classic Parchment
  });

  it('supports all font modes without throwing', () => {
    const fonts: NotesFontMode[] = ['default', 'sans', 'mono', 'brutalist-mono'];
    for (const f of fonts) {
      applyNotesTheme('nord', 'indigo', f, 1);
      expect(document.documentElement.getAttribute('data-font-mode')).toBe(f);
    }
  });
});
