// @vitest-environment jsdom
import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';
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

  it('preserves soft-break continuation lines as separate bullet-aligned paragraphs', async () => {
    const zip = new JSZip();
    zip.file(
      'ppt/presentation.xml',
      '<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><p:sldIdLst><p:sldId id="256" r:id="rId1"/></p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/></p:presentation>',
    );
    zip.file(
      'ppt/_rels/presentation.xml.rels',
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide1.xml"/></Relationships>',
    );
    zip.file(
      'ppt/slides/slide1.xml',
      '<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:cSld><p:spTree><p:sp><p:nvSpPr><p:cNvPr id="2" name="Bullets"/><p:cNvSpPr/><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr><p:spPr><a:xfrm><a:off x="500000" y="500000"/><a:ext cx="5000000" cy="3000000"/></a:xfrm></p:spPr><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:pPr marL="342900" indent="-342900"><a:buChar char="•"/></a:pPr><a:r><a:rPr sz="1400"/><a:t>First bullet</a:t></a:r><a:br/><a:r><a:rPr sz="1400"/><a:t>Second bullet</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>',
    );
    const bytes = await zip.generateAsync({ type: 'arraybuffer' });
    const pkg = await parsePptxPackage(bytes);
    const shape = pkg.slides[0].elements.find((e) => e.kind === 'shape');
    expect(shape && shape.kind === 'shape').toBe(true);
    if (!shape || shape.kind !== 'shape') return;

    expect(shape.paragraphs).toHaveLength(2);
    expect(shape.paragraphs.map((p) => p.runs.map((r) => r.text).join(''))).toEqual([
      'First bullet',
      'Second bullet',
    ]);
    expect(shape.paragraphs[0].bullet).toBe(true);
    expect(shape.paragraphs[1].bullet).toBe(true);
    expect(shape.paragraphs[1].continuation).toBe(true);
    expect(shape.paragraphs[1].bulletPrefix).toBe(shape.paragraphs[0].bulletPrefix);
    expect(shape.paragraphs[1].marLPx).toBe(shape.paragraphs[0].marLPx);
    expect(shape.paragraphs[1].indentPx).toBe(shape.paragraphs[0].indentPx);
  });
});
