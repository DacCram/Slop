import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';

describe('Bug 1: App Icons Artwork & Cache Busting (?v=6)', () => {
  const publicDir = path.resolve(__dirname, '../../public');

  it('ensures public/icon.svg has full-bleed colour-neutral background without outer squircle rx', () => {
    const iconSvgPath = path.join(publicDir, 'icon.svg');
    const content = fs.readFileSync(iconSvgPath, 'utf8');

    // Full-bleed background rect without rx
    expect(content).toContain('<rect width="512" height="512" fill="url(#bg)" />');
    // Does not clip background with outer rx="112"
    expect(content).not.toContain('<rect width="512" height="512" rx="112"');
    // Contains tilted colour-neutral layered-cards artwork without legacy indigo or terracotta
    expect(content).toContain('transform="rotate(-9 208 272)"');
    expect(content).toContain('transform="rotate(7 304 240)"');
    expect(content).toContain('brand-specular');
    expect(content).toContain('#161617');
    expect(content).toContain('#F7F7F5');
    expect(content).not.toContain('#6366f1');
    expect(content).not.toContain('#D97757');
  });

  it('ensures all generated PNG icons exist and have valid file sizes', () => {
    const files = [
      'apple-touch-icon.png',
      'icon-192.png',
      'icon-512.png',
      'icon-512-maskable.png',
    ];

    for (const file of files) {
      const filePath = path.join(publicDir, file);
      expect(fs.existsSync(filePath), `${file} should exist`).toBe(true);
      const stat = fs.statSync(filePath);
      expect(stat.size, `${file} should be non-empty PNG`).toBeGreaterThan(1000);
    }
  });

  it('verifies index.html specifies ?v=6 query string for favicon and apple-touch-icon', () => {
    const htmlPath = path.resolve(__dirname, '../../index.html');
    const html = fs.readFileSync(htmlPath, 'utf8');

    expect(html).toContain('href="/favicon.svg?v=6"');
    expect(html).toContain('href="/apple-touch-icon.png?v=6"');
  });

  it('verifies vite.config.ts manifest icons specify ?v=6 query string', () => {
    const configPath = path.resolve(__dirname, '../../vite.config.ts');
    const config = fs.readFileSync(configPath, 'utf8');

    expect(config).toContain("src: '/apple-touch-icon.png?v=6'");
    expect(config).toContain("src: '/icon-192.png?v=6'");
    expect(config).toContain("src: '/icon-512.png?v=6'");
    expect(config).toContain("src: '/icon-512-maskable.png?v=6'");
    expect(config).toContain("src: '/icon.svg?v=6'");
  });

  it('verifies vite.config.ts configures Workbox with recall-shell-v6, skipWaiting and clientsClaim', () => {
    const configPath = path.resolve(__dirname, '../../vite.config.ts');
    const config = fs.readFileSync(configPath, 'utf8');

    expect(config).toContain("cacheId: 'recall-shell-v6'");
    expect(config).toContain('skipWaiting: true');
    expect(config).toContain('clientsClaim: true');
    expect(config).toContain("handler: 'NetworkFirst'");
  });
});
