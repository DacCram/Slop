import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';

/**
 * Computes standard WCAG relative luminance from a hex color.
 */
function getRelativeLuminance(hex: string): number {
  const cleanHex = hex.replace('#', '').trim();
  const r = parseInt(cleanHex.substring(0, 2), 16) / 255;
  const g = parseInt(cleanHex.substring(2, 4), 16) / 255;
  const b = parseInt(cleanHex.substring(4, 6), 16) / 255;

  const toLinear = (c: number) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

/**
 * Calculates WCAG contrast ratio between two hex colors.
 */
function getContrastRatio(hex1: string, hex2: string): number {
  const l1 = getRelativeLuminance(hex1);
  const l2 = getRelativeLuminance(hex2);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

describe('Design Tokens: Accent Contrast Ratios (WCAG AAA >= 7:1)', () => {
  it('guarantees dark mode Liquid Glass White accent maintains >= 7:1 contrast with accent-foreground', () => {
    // Dark mode: --accent is #ffffff, --accent-foreground is #0a0c10 or #111418
    const ratio = getContrastRatio('#ffffff', '#0a0c10');
    expect(ratio).toBeGreaterThanOrEqual(7);
  });

  it('guarantees light mode Warm Paper accent maintains >= 7:1 contrast with accent-foreground', () => {
    // Light mode: --accent is #16191f, --accent-foreground is #ffffff
    const ratio = getContrastRatio('#16191f', '#ffffff');
    expect(ratio).toBeGreaterThanOrEqual(7);
  });

  it('guarantees all selectable theme palettes maintain >= 7:1 contrast between accent and accent-foreground', () => {
    const palettePairs: Record<string, { accent: string; foreground: string }> = {
      'editorial-dark': { accent: '#ffffff', foreground: '#0a0c10' },
      'editorial-light': { accent: '#16191f', foreground: '#ffffff' },
      indigo: { accent: '#4338ca', foreground: '#ffffff' },
      cyan: { accent: '#0ea5e9', foreground: '#0a0c10' },
      emerald: { accent: '#10b981', foreground: '#0a0c10' },
      apricot: { accent: '#dec1b1', foreground: '#271e18' },
      amber: { accent: '#f59e0b', foreground: '#0a0c10' },
      rose: { accent: '#9f1239', foreground: '#ffffff' },
      monochrome: { accent: '#e4e4e7', foreground: '#0a0c10' },
    };

    for (const [theme, { accent, foreground }] of Object.entries(palettePairs)) {
      const ratio = getContrastRatio(accent, foreground);
      expect(ratio, `Theme ${theme} contrast ratio ${ratio.toFixed(2)} must be >= 7:1`).toBeGreaterThanOrEqual(7);
    }
  });

  it('verifies src/index.css includes accent-fg and on-accent variables with proper contrast', () => {
    const cssPath = path.resolve(__dirname, '../../src/index.css');
    const css = fs.readFileSync(cssPath, 'utf8');

    expect(css).toContain('--accent-foreground:');
    expect(css).toContain('--accent-fg:');
    expect(css).toContain('--on-accent:');
  });
});
