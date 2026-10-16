import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';

describe('Phase 2: Brand Identity, Studio Header & Sidebar Polish', () => {
  it('creates BrandLogo component with two overlapping glass cards and intersection spark', () => {
    const brandLogoPath = path.resolve(__dirname, '../../src/components/BrandLogo.tsx');
    expect(fs.existsSync(brandLogoPath)).toBe(true);
    const code = fs.readFileSync(brandLogoPath, 'utf8');
    expect(code).toContain('rx="5"');
    expect(code).toContain('BrandLogo');
    expect(code).toContain('svg');
  });

  it('provides public/favicon.svg matching the brand mark', () => {
    const faviconPath = path.resolve(__dirname, '../../public/favicon.svg');
    expect(fs.existsSync(faviconPath)).toBe(true);
    const svg = fs.readFileSync(faviconPath, 'utf8');
    expect(svg).toContain('<svg');
    expect(svg).toContain('rx="5"');
  });

  it('updates index.html with favicon.svg link and razor-sharp Slopcards title', () => {
    const htmlPath = path.resolve(__dirname, '../../index.html');
    const html = fs.readFileSync(htmlPath, 'utf8');
    expect(html).toContain('href="/favicon.svg"');
    expect(html).toContain('<title>Slopcards</title>');
    expect(html).not.toContain('Recall · Flashcards & Spaced Repetition');
  });

  it('eliminates the vibecoded SRS & Spaced Repetition subtitle from Sidebar.tsx', () => {
    const sidebarPath = path.resolve(__dirname, '../../src/components/Sidebar.tsx');
    const code = fs.readFileSync(sidebarPath, 'utf8');
    expect(code).not.toContain('SRS & Spaced Repetition');
    expect(code).toContain('BrandLogo');
    expect(code).toContain('text-[15px] font-semibold tracking-[-0.02em]');
  });

  it('uses Review Queue with whitespace-nowrap in Sidebar navigation', () => {
    const sidebarPath = path.resolve(__dirname, '../../src/components/Sidebar.tsx');
    const code = fs.readFileSync(sidebarPath, 'utf8');
    expect(code).toContain('Review Queue');
    expect(code).toContain('whitespace-nowrap');
    expect(code).not.toContain('Study / SRS Review');
  });
});
