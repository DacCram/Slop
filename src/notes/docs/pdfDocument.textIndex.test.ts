// Find-in-document text index (getPageTextIndex) and the latest-wins renderPage token.
//
// The AC116 PDF ships in public-notes/samples. The letter5salp PDF is the user's own
// file and is NOT committed to this public repository; its tests are skipped when the
// file is absent.
import fs from 'node:fs';
import path from 'node:path';
import { PDFDocument, StandardFonts, degrees } from 'pdf-lib';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadPdfFromBuffer } from './pdfDocument';
import { findInPageIndex, findMatchesInPageIndex } from './textSearch';
import type { PageTextIndex, PrintoutDocument } from './types';

const SAMPLE_PDF = path.resolve(process.cwd(), 'public-notes/samples/ac116-seminar1.pdf');
const LETTER5 = 'C:/Users/pande/Downloads/letter5salp.pdf';
const hasLetter5 = fs.existsSync(LETTER5);

function expectSpansInsidePage(index: PageTextIndex) {
  for (const s of index.spans) {
    expect(s.start).toBeGreaterThanOrEqual(0);
    expect(s.end).toBeGreaterThan(s.start);
    expect(s.end).toBeLessThanOrEqual(index.text.length);
    expect(s.u).toBeGreaterThanOrEqual(0);
    expect(s.v).toBeGreaterThanOrEqual(0);
    expect(s.w).toBeGreaterThan(0);
    expect(s.h).toBeGreaterThan(0);
    expect(s.u + s.w).toBeLessThanOrEqual(1 + 1e-9);
    expect(s.v + s.h).toBeLessThanOrEqual(1 + 1e-9);
  }
}

const docs: PrintoutDocument[] = [];
async function load(bytes: Uint8Array, name: string, pageRange?: [number, number]) {
  const doc = await loadPdfFromBuffer(bytes.slice(), name, pageRange, { fast: true });
  docs.push(doc);
  return doc;
}

afterEach(() => {
  while (docs.length) docs.pop()?.dispose?.();
  vi.restoreAllMocks();
});

describe('getPageTextIndex on the AC116 sample', () => {
  it('gives page-normalised boxes for every item and caches per page', async () => {
    const doc = await load(new Uint8Array(fs.readFileSync(SAMPLE_PDF)), 'ac116.pdf');
    expect(doc.getPageTextIndex).toBeTypeOf('function');
    const first = doc.getPageTextIndex!(0);
    expect(doc.getPageTextIndex!(0)).toBe(first);
    const index = await first;
    expect(index).not.toBeNull();
    expect(index!.text).toContain('Seminar 1 (Chapters 1&2)');
    expectSpansInsidePage(index!);
    expect(await doc.getPageTextIndex!(0)).toBe(index);

    // The title is drawn at x=261.1pt, baseline 260.9pt from the bottom, 35pt Arial,
    // 372pt wide, on an 841.92 x 595.32pt landscape page.
    const [rects] = findInPageIndex(index!, 'seminar 1 (chapters 1&2)');
    expect(rects).toHaveLength(1);
    const r = rects[0];
    expect(r.u).toBeCloseTo(261.1 / 841.92, 2);
    expect(r.u + r.w).toBeCloseTo((261.1 + 372) / 841.92, 2);
    const baselineV = (595.32 - 260.9) / 595.32;
    expect(r.v).toBeLessThan(baselineV);
    expect(r.v + r.h).toBeGreaterThan(baselineV);
    expect(r.h * 595.32).toBeGreaterThan(30);
    expect(r.h * 595.32).toBeLessThan(50);

    // A partial match is cut by character offset inside the item.
    const [[word]] = findInPageIndex(index!, 'chapters');
    expect(word.u).toBeGreaterThan(r.u + 0.1 * r.w);
    expect(word.u + word.w).toBeLessThan(r.u + r.w);

    expect(await doc.getPageTextIndex!(-1)).toBeNull();
    expect(await doc.getPageTextIndex!(doc.pageCount)).toBeNull();
  }, 30000);

  it('indexes pages local to a page range, like the layout', async () => {
    const bytes = new Uint8Array(fs.readFileSync(SAMPLE_PDF));
    const whole = await load(bytes, 'ac116-whole.pdf');
    const slice = await load(bytes, 'ac116-slice.pdf', [2, 3]);
    expect(slice.pageCount).toBe(2);
    const a = await slice.getPageTextIndex!(0);
    const b = await whole.getPageTextIndex!(1);
    expect(a!.text).toBe(b!.text);
    expect(a!.text).toContain('Agenda');
  }, 30000);

  it('returns null after dispose', async () => {
    const doc = await load(new Uint8Array(fs.readFileSync(SAMPLE_PDF)), 'ac116-dispose.pdf');
    await doc.getPageTextIndex!(1);
    doc.dispose?.();
    expect(await doc.getPageTextIndex!(1)).toBeNull();
  }, 30000);
});

describe('getPageTextIndex geometry', () => {
  async function probe(
    build: (pdf: PDFDocument, font: Awaited<ReturnType<PDFDocument['embedFont']>>) => void,
  ): Promise<{ bytes: Uint8Array; vp: { convert(x: number, y: number): number[]; width: number; height: number } }> {
    const pdf = await PDFDocument.create();
    const font = await pdf.embedFont(StandardFonts.Helvetica);
    build(pdf, font);
    const bytes = await pdf.save();
    const task = pdfjsLib.getDocument({ data: bytes.slice() });
    const js = await task.promise;
    const page = await js.getPage(1);
    const viewport = page.getViewport({ scale: 1 });
    const vp = {
      width: viewport.width,
      height: viewport.height,
      convert: (x: number, y: number) => viewport.convertToViewportPoint(x, y) as number[],
    };
    await task.destroy();
    return { bytes, vp };
  }

  it('handles a /Rotate 90 page (text runs down the viewport)', async () => {
    const text = 'Rotated phrase here';
    const size = 20;
    let phraseStartPt = 0;
    let phraseEndPt = 0;
    const { bytes, vp } = await probe((pdf, font) => {
      const page = pdf.addPage([600, 800]);
      page.drawText(text, { x: 100, y: 700, size, font });
      page.setRotation(degrees(90));
      phraseStartPt = 100 + font.widthOfTextAtSize('Rotated ', size);
      phraseEndPt = phraseStartPt + font.widthOfTextAtSize('phrase', size);
    });
    expect(vp.width).toBeCloseTo(800, 3);
    const doc = await load(bytes, 'rotated.pdf');
    const index = (await doc.getPageTextIndex!(0))!;
    expectSpansInsidePage(index);
    expect(index.spans[0].dir === 'ttb' || index.spans[0].dir === 'btt').toBe(true);

    const [[r]] = findInPageIndex(index, 'phrase');
    const [ax, ay] = vp.convert(phraseStartPt, 700);
    const [bx, by] = vp.convert(phraseEndPt, 700);
    // The run is vertical: the box spans the phrase along v and the glyph height along u.
    const tol = 2 / vp.height;
    expect(r.v).toBeCloseTo(Math.min(ay, by) / vp.height, 2);
    expect(r.v + r.h).toBeCloseTo(Math.max(ay, by) / vp.height, 2);
    expect(r.v - tol).toBeLessThanOrEqual(Math.min(ay, by) / vp.height);
    const baselineU = ax / vp.width;
    expect(bx / vp.width).toBeCloseTo(baselineU, 6);
    expect(r.u).toBeLessThan(baselineU);
    expect(r.u + r.w).toBeGreaterThan(baselineU);
    expect(r.w * vp.width).toBeGreaterThan(size * 0.8);
    expect(r.w * vp.width).toBeLessThan(size * 1.4);
  }, 30000);

  it('measures boxes against the crop box, which is what renderPage draws', async () => {
    const size = 18;
    let startPt = 0;
    let endPt = 0;
    const { bytes, vp } = await probe((pdf, font) => {
      const page = pdf.addPage([600, 800]);
      page.drawText('Outside the crop', { x: 10, y: 30, size, font });
      page.drawText('Cropped text sample', { x: 120, y: 500, size, font });
      page.setCropBox(50, 100, 400, 600);
      startPt = 120;
      endPt = startPt + font.widthOfTextAtSize('Cropped text sample', size);
    });
    expect(vp.width).toBeCloseTo(400, 3);
    expect(vp.height).toBeCloseTo(600, 3);
    const doc = await load(bytes, 'cropped.pdf');
    const index = (await doc.getPageTextIndex!(0))!;
    expectSpansInsidePage(index);
    // pdf.js leaves out text outside the crop box, so nothing invisible can match.
    expect(index.text).not.toContain('Outside');
    const [[r]] = findInPageIndex(index, 'cropped text sample');
    const [ax, ay] = vp.convert(startPt, 500);
    const [bx] = vp.convert(endPt, 500);
    // (120, 500) in user space is (70, 200) inside the 400 x 600 crop box.
    expect(ax).toBeCloseTo(70, 3);
    expect(r.u).toBeCloseTo(ax / vp.width, 3);
    expect(r.u + r.w).toBeCloseTo(bx / vp.width, 2);
    expect(r.v).toBeLessThan(ay / vp.height);
    expect(r.v + r.h).toBeGreaterThan(ay / vp.height);
    // A word inside the item is cut by character offset: close to, not exactly, its glyphs.
    const [[word]] = findInPageIndex(index, 'text');
    expect(word.u).toBeGreaterThan(r.u + 0.3 * r.w);
    expect(word.u + word.w).toBeLessThan(r.u + 0.75 * r.w);
  }, 30000);

  it('rejoins a phrase split into separate items with no space characters', async () => {
    const size = 14;
    const { bytes } = await probe((pdf, font) => {
      const page = pdf.addPage([600, 800]);
      const gap = font.widthOfTextAtSize(' ', size);
      let x = 72;
      for (const word of ['the', 'most', 'important', 'thing']) {
        page.drawText(word, { x, y: 600, size, font });
        x += font.widthOfTextAtSize(word, size) + gap;
      }
      page.drawText('next line', { x: 72, y: 580, size, font });
    });
    const doc = await load(bytes, 'words.pdf');
    const index = (await doc.getPageTextIndex!(0))!;
    const hits = findMatchesInPageIndex(index, 'the most important thing');
    expect(hits).toHaveLength(1);
    // Four items on one line merge into one highlight box.
    expect(hits[0].rects).toHaveLength(1);
    expect(findInPageIndex(index, 'thing next')).toHaveLength(1);
  }, 30000);
});

describe('renderPage keeps only the latest call per canvas', () => {
  function fakeCanvas() {
    const ctx = {
      fillStyle: '',
      save() {},
      restore() {},
      setTransform() {},
      fillRect() {},
      clearRect() {},
      drawImage() {},
    };
    return { width: 0, height: 0, getContext: () => ctx } as unknown as HTMLCanvasElement;
  }

  async function spyOnRender() {
    const task = pdfjsLib.getDocument({ data: new Uint8Array(fs.readFileSync(SAMPLE_PDF)) });
    const js = await task.promise;
    const proto = Object.getPrototypeOf(await js.getPage(1)) as { render: (...args: unknown[]) => unknown };
    await task.destroy();
    return vi.spyOn(proto, 'render').mockImplementation(
      () => ({ promise: Promise.resolve(), cancel: vi.fn() }) as unknown as ReturnType<typeof proto.render>,
    );
  }

  it('an older call that resumes after a newer one starts neither renders nor cancels it', async () => {
    const render = await spyOnRender();
    const doc = await load(new Uint8Array(fs.readFileSync(SAMPLE_PDF)), 'ac116-race.pdf');

    const reference = fakeCanvas();
    await doc.renderPage(3, reference, 5);
    expect(render).toHaveBeenCalledTimes(1);
    render.mockClear();

    const canvas = fakeCanvas();
    // A zoom fires a second render (higher backing scale) before the first got its page.
    const older = doc.renderPage(4, canvas, 2);
    const newer = doc.renderPage(4, canvas, 5);
    await Promise.all([older, newer]);
    expect(render).toHaveBeenCalledTimes(1);
    const sameSize = fakeCanvas();
    await doc.renderPage(4, sameSize, 5);
    expect(canvas.width).toBe(sameSize.width);
    expect(canvas.height).toBe(sameSize.height);

    // Calls that do not overlap both render.
    render.mockClear();
    const other = fakeCanvas();
    await doc.renderPage(5, other, 2);
    const lowWidth = other.width;
    await doc.renderPage(5, other, 5);
    expect(render).toHaveBeenCalledTimes(2);
    expect(other.width).toBeGreaterThan(lowWidth);
  }, 30000);
});

describe.skipIf(!hasLetter5)("exact file: letter5salp.pdf (user's own, not in the repo)", () => {
  it('finds "the most important thing" twice and "most important" eight times', async () => {
    const doc = await load(new Uint8Array(fs.readFileSync(LETTER5)), 'letter5salp.pdf');
    expect(doc.pageCount).toBe(167);
    const count = { phrase: 0, short: 0 };
    const phrasePages: number[] = [];
    const shortPages: number[] = [];
    for (let i = 0; i < doc.pageCount; i++) {
      const index = await doc.getPageTextIndex!(i);
      if (!index) continue;
      const phrase = findInPageIndex(index, 'The most important thing');
      const short = findInPageIndex(index, 'most important');
      for (const rects of [...phrase, ...short]) {
        expect(rects.length).toBeGreaterThan(0);
        for (const r of rects) {
          expect(r.u).toBeGreaterThanOrEqual(0);
          expect(r.v).toBeGreaterThanOrEqual(0);
          expect(r.u + r.w).toBeLessThanOrEqual(1 + 1e-9);
          expect(r.v + r.h).toBeLessThanOrEqual(1 + 1e-9);
          expect(r.w).toBeGreaterThan(0.01);
        }
      }
      count.phrase += phrase.length;
      count.short += short.length;
      if (phrase.length) phrasePages.push(i + 1);
      for (let k = 0; k < short.length; k++) shortPages.push(i + 1);
    }
    expect(count.phrase).toBe(2);
    expect(count.short).toBe(8);
    expect(phrasePages).toEqual([10, 98]);
    expect(shortPages).toEqual([10, 28, 72, 75, 92, 98, 98, 140]);
  }, 120000);
});
