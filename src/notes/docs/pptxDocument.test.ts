// @vitest-environment jsdom
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parsePptxPackage } from './pptxDocument';

describe('PPTX Printout Parser', () => {
  it('parses the real LW1LBS Week 1 PPTX into 36 16:9 slides with text, images, and tables', async () => {
    const pptxPath = path.resolve(process.cwd(), 'public-notes/samples/lw1lbs-week1.pptx');
    const buf = fs.readFileSync(pptxPath);
    const pkg = await parsePptxPackage(buf);

    expect(pkg.slides.length).toBe(36);
    expect(pkg.media.size).toBeGreaterThan(0);

    const slide1 = pkg.slides[0];
    expect(slide1.width).toBe(960);
    expect(slide1.height).toBe(540);
    const slide1Text = slide1.elements
      .filter((e) => e.kind === 'shape')
      .flatMap((e) => e.paragraphs.flatMap((p) => p.runs.map((r) => r.text)))
      .join(' ');
    expect(slide1Text).toContain('Module Introduction');
    expect(slide1.elements.some((e) => e.kind === 'image')).toBe(true);

    const hasTable = pkg.slides.some((s) => s.elements.some((e) => e.kind === 'table'));
    expect(hasTable).toBe(true);
  }, 15000);
});
