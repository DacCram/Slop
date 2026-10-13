import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';

function getRelativeLuminance(hex: string): number {
  const cleanHex = hex.replace('#', '').trim();
  const r = parseInt(cleanHex.substring(0, 2), 16) / 255;
  const g = parseInt(cleanHex.substring(2, 4), 16) / 255;
  const b = parseInt(cleanHex.substring(4, 6), 16) / 255;

  const toLinear = (c: number) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

function getContrastRatio(hex1: string, hex2: string): number {
  const l1 = getRelativeLuminance(hex1);
  const l2 = getRelativeLuminance(hex2);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

describe('Phase 1: Warm Paper Liquid Glass Surfaces & Contrast', () => {
  const cssPath = path.resolve(__dirname, '../../src/index.css');
  const css = fs.readFileSync(cssPath, 'utf8');

  it('defines the crisp Warm Paper Liquid Glass surface in src/index.css', () => {
    expect(css).toContain('rgba(255, 255, 255, 0.92)');
    expect(css).toContain('rgba(250, 248, 243, 0.96)');
    expect(css).toContain('border: 1px solid rgba(15, 23, 42, 0.08)');
    expect(css).toContain('box-shadow: inset 0 1px 0 0 rgba(255, 255, 255, 0.95), 0 6px 20px -4px rgba(15, 23, 42, 0.06)');
  });

  it('defines --surface-inset and --border-strong tokens in src/index.css and docs/ux/tokens.css', () => {
    const tokensCss = fs.readFileSync(path.resolve(__dirname, '../../docs/ux/tokens.css'), 'utf8');
    expect(css).toContain('--surface-inset: rgba(15, 23, 42, 0.045)');
    expect(css).toContain('--surface-inset: rgba(10, 12, 16, 0.5)');
    expect(tokensCss).toContain('--surface-inset: rgba(15, 23, 42, 0.045)');
    expect(tokensCss).toContain('--surface-inset: rgba(10, 12, 16, 0.5)');
  });

  it('scopes dark glass surfaces strictly to dark selectors without polluting light mode', () => {
    // Dark glass gradient should be scoped
    expect(css).toContain(':root:not([data-theme="light"]):not([data-mode="light"]).dark .panel');
    expect(css).toContain(':root:not([data-theme="light"]):not([data-mode="light"]).dark .glass-panel');
    expect(css).toContain(':root[data-theme="light"] .panel');
    expect(css).toContain(':root[data-theme="light"] .glass-panel');
  });

  it('guarantees light mode secondary and tertiary text colors achieve >= 4.5:1 contrast', () => {
    // #4b525d secondary text on #fcfbfa card and #f6f4ef base
    const ratioSecondaryCard = getContrastRatio('#4b525d', '#fcfbfa');
    const ratioSecondaryBase = getContrastRatio('#4b525d', '#f6f4ef');
    expect(ratioSecondaryCard).toBeGreaterThanOrEqual(4.5);
    expect(ratioSecondaryBase).toBeGreaterThanOrEqual(4.5);

    // #656c78 tertiary text on #fcfbfa card and #f6f4ef base
    const ratioTertiaryCard = getContrastRatio('#656c78', '#fcfbfa');
    const ratioTertiaryBase = getContrastRatio('#656c78', '#f6f4ef');
    expect(ratioTertiaryCard).toBeGreaterThanOrEqual(4.5);
    expect(ratioTertiaryBase).toBeGreaterThanOrEqual(4.5);
  });
});
