import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';

describe('Design Tokens: Apple Liquid Glass Surfaces & Specular Edges', () => {
  const cssPath = path.resolve(__dirname, '../../src/index.css');
  const css = fs.readFileSync(cssPath, 'utf8');

  it('defines the layered translucent dark glass background in src/index.css', () => {
    expect(css).toContain('rgba(30, 34, 43, 0.72)');
    expect(css).toContain('rgba(19, 22, 28, 0.82)');
  });

  it('defines the 16px blur with 140% saturation backdrop filter', () => {
    expect(css).toContain('blur(16px) saturate(140%)');
  });

  it('defines the 1px specular edge highlight and deep glass drop shadow on dark cards', () => {
    expect(css).toContain('rgba(255, 255, 255, 0.08)');
    expect(css).toContain('inset 0 1px 0 0 rgba(255, 255, 255, 0.14)');
    expect(css).toContain('0 8px 24px -4px rgba(0, 0, 0, 0.35)');
  });

  it('defines interactive card hover with subtle top-edge specular brightening', () => {
    expect(css).toContain('rgba(255, 255, 255, 0.16)');
    expect(css).toContain('inset 0 1px 0 0 rgba(255, 255, 255, 0.22)');
    expect(css).toContain('0 12px 32px -6px rgba(0, 0, 0, 0.45)');
  });
});
