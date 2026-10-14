import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';

describe('Design Tokens: Luminous Apple Liquid Glass Surface System', () => {
  const cssPath = path.resolve(__dirname, '../../src/index.css');
  const css = fs.readFileSync(cssPath, 'utf8');
  const tokensCssPath = path.resolve(__dirname, '../../docs/ux/tokens.css');
  const tokensCss = fs.readFileSync(tokensCssPath, 'utf8');

  it('defines midnight slate #11151e as the dark surface canvas', () => {
    expect(css).toContain('--surface-base: #11151e');
    expect(tokensCss).toContain('--surface-base: #11151e');
  });

  it('defines the 3-point ambient aurora blooms on body::before', () => {
    expect(css).toContain('rgba(99, 102, 241, 0.11)');
    expect(css).toContain('rgba(56, 189, 248, 0.09)');
    expect(css).toContain('rgba(16, 185, 129, 0.07)');
  });

  it('defines luminous Apple Liquid Glass refraction on panels with 24px blur and 160% saturation', () => {
    expect(css).toContain('linear-gradient(145deg, rgba(40, 48, 64, 0.62) 0%, rgba(24, 29, 40, 0.72) 100%)');
    expect(css).toContain('blur(24px) saturate(160%)');
    expect(css).toContain('border-top-color: rgba(255, 255, 255, 0.22)');
    expect(css).toContain('inset 0 1px 0 0 rgba(255, 255, 255, 0.20)');
    expect(css).toContain('0 10px 30px -6px rgba(0, 0, 0, 0.42)');
  });

  it('defines carved frosted glass inset well styling for sub-cards in dark mode', () => {
    expect(css).toContain('--surface-inset: rgba(14, 18, 26, 0.45)');
    expect(tokensCss).toContain('--surface-inset: rgba(14, 18, 26, 0.45)');
  });
});
