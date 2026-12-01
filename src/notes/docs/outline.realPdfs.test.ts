// @vitest-environment jsdom
// Contents detection on the user's real PDFs. These files are private and must never be copied
// into the repo: the tests read them from their absolute paths and skip when they are absent.
// The committed public sample (AC116 seminar slides) always runs.
import fs from 'node:fs';
import path from 'node:path';
import { PDFDocument, PDFName } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import type { OutlineEntry } from '../data/types';
import { extractPdfOutline, getVisibleChaptersWithDebug } from './outline';

const AC113 = 'C:/Users/pande/Downloads/AC113 ARF Course notes to be used in class.pdf';
const LETTER5 = 'C:/Users/pande/Downloads/letter5salp.pdf';
const SEMINAR = path.resolve(process.cwd(), 'public-notes/samples/ac116-seminar1.pdf');

const hasAc113 = fs.existsSync(AC113);
const hasLetter = fs.existsSync(LETTER5);

function timed<T>(label: string, run: () => Promise<T>): Promise<T> {
  const t0 = performance.now();
  return run().then((v) => {
    console.log(`[outline timing] ${label}: ${Math.round(performance.now() - t0)} ms`);
    return v;
  });
}

const find = (entries: OutlineEntry[], title: string): OutlineEntry | undefined =>
  entries.find((e) => e.title === title);

const findAll = (entries: OutlineEntry[], title: string): OutlineEntry[] => entries.filter((e) => e.title === title);

describe('real AC113 course notes (printed Contents, no bookmarks)', () => {
  it.skipIf(!hasAc113)(
    'finds 16 chapters and their sections at the real heading positions',
    async () => {
      const entries = await timed('AC113', () => extractPdfOutline(fs.readFileSync(AC113), { printoutId: 'ac113' }));
      const { visibleChapters, chapterCount, sectionCount } = getVisibleChaptersWithDebug(entries);

      const chapters = entries.filter((e) => e.level === 1);
      expect(chapters.map((e) => e.pageNumber)).toEqual([
        6, 20, 27, 45, 53, 65, 73, 78, 82, 86, 92, 103, 106, 122, 128, 139,
      ]);
      expect(chapters[0].title).toBe('1: Concept of and need for assurance');
      expect(chapters[15].title).toBe('16: Confidentiality');
      expect(chapterCount).toBe(16);
      expect(sectionCount).toBeGreaterThanOrEqual(65);
      expect(sectionCount).toBeLessThanOrEqual(72);
      expect(visibleChapters).toHaveLength(entries.length);

      // Front matter before chapter 1 stays a section (not a chapter).
      const intro = find(entries, '1. Introduction');
      expect(intro).toMatchObject({ pageNumber: 5, level: 2 });
      expect(Math.abs((intro?.yRatio ?? 0) - 0.08)).toBeLessThan(0.03);
      expect(find(entries, '2. Accessing the First Intuition online content')).toMatchObject({ pageNumber: 6, yRatio: 0 });

      const assurance = find(entries, '1. What is assurance?');
      expect(assurance?.pageNumber).toBe(8);
      expect(assurance?.yRatio ?? 1).toBeLessThan(0.12);
      const statutory = find(entries, '2. The statutory audit');
      expect(statutory?.pageNumber).toBe(10);
      expect(Math.abs((statutory?.yRatio ?? 0) - 0.41)).toBeLessThan(0.05);
      expect(find(entries, '1. Obtaining an engagement')?.pageNumber).toBe(21);
      expect(find(entries, '2. Reporting')?.pageNumber).toBe(49);
      expect(find(entries, '2. Controls in a revenue system')?.pageNumber).toBe(67);
      expect(findAll(entries, '3. Deficiencies').map((e) => e.pageNumber)).toEqual([69, 76, 81]);
      expect(findAll(entries, '1. Evidence').map((e) => e.pageNumber)).toEqual([46, 93]);
      expect(find(entries, '1. Integrity, objectivity and independence')?.pageNumber).toBe(129);
      expect(find(entries, '4. Conflicts of interest')?.pageNumber).toBe(143);

      const mr = find(entries, '3. Materiality and risk');
      const m = find(entries, '4. Materiality');
      expect(mr?.pageNumber).toBe(37);
      expect(m?.pageNumber).toBe(37);
      expect(Math.abs((mr?.yRatio ?? 0) - 0.19)).toBeLessThan(0.04);
      expect(Math.abs((m?.yRatio ?? 0) - 0.39)).toBeLessThan(0.04);

      const pages = entries.map((e) => e.pageNumber);
      expect([...pages].sort((a, b) => a - b)).toEqual(pages);
      expect(entries.some((e) => /key term|^example|knowledge diagnostic/i.test(e.title))).toBe(false);
      expect(entries.every((e) => typeof e.yRatio === 'number')).toBe(true);
    },
    60000,
  );
});

describe('real letter5salp (embedded bookmarks; Tufte layout with margin notes)', () => {
  it.skipIf(!hasLetter)(
    'keeps the whole 7/14/32 bookmark tree with cleaned titles and snapped positions',
    async () => {
      const entries = await timed('letter bookmarks', () =>
        extractPdfOutline(fs.readFileSync(LETTER5), { printoutId: 'letter' }),
      );
      expect(entries).toHaveLength(53);
      expect([1, 2, 3].map((l) => entries.filter((e) => e.level === l).length)).toEqual([7, 14, 32]);
      expect(entries.every((e) => e.source === 'bookmark')).toBe(true);
      expect(entries.some((e) => e.title.includes('``') || e.title.includes("''"))).toBe(false);

      expect(find(entries, 'Ib. The year ahead: from the \u201cvirtual intern\u201d to \u201cvirtual department\u201d')?.pageNumber).toBe(32);
      expect(find(entries, 'Math \u2192 code \u2192 broader knowledge work')?.pageNumber).toBe(36);
      const rsi = find(entries, 'Physical RSI');
      expect(rsi?.pageNumber).toBe(30);
      expect(Math.abs((rsi?.yRatio ?? 0) - 0.5)).toBeLessThan(0.05);
      expect(find(entries, 'Part I: The Gap: the Markets vs. the Labs')?.pageNumber).toBe(9);
      expect(find(entries, 'Ia. The foothills of RSI')?.pageNumber).toBe(10);
      expect(find(entries, 'IMPORTANT DISCLOSURES')?.pageNumber).toBe(165);

      const { visibleChapters, chapterCount, sectionCount } = getVisibleChaptersWithDebug(entries);
      expect(visibleChapters).toHaveLength(53);
      expect(visibleChapters.filter((e) => e.level === 2)).toHaveLength(14);
      expect(chapterCount).toBe(7);
      expect(sectionCount).toBe(46);
    },
    60000,
  );

  it.skipIf(!hasLetter)(
    'falls back to the printed Contents (Roman, lettered, wrapped entries) when /Outlines is stripped',
    async () => {
      const doc = await PDFDocument.load(new Uint8Array(fs.readFileSync(LETTER5)), { updateMetadata: false });
      doc.catalog.delete(PDFName.of('Outlines'));
      const stripped = await doc.save({ useObjectStreams: false });
      const entries = await timed('letter contents', () => extractPdfOutline(stripped, { printoutId: 'letter_toc' }));

      expect(entries.every((e) => e.source === 'toc')).toBe(true);
      expect(entries.map((e) => [e.level, e.pageNumber, e.title.split(' ')[0]])).toEqual([
        [1, 9, 'I.'],
        [2, 10, 'Ia.'],
        [2, 32, 'Ib.'],
        [2, 40, 'Ic.'],
        [2, 54, 'Id.'],
        [2, 63, 'Ie.'],
        [1, 69, 'II.'],
        [2, 71, 'IIa.'],
        [2, 86, 'IIb.'],
        [2, 98, 'IIc.'],
        [2, 106, 'IId.'],
        [2, 110, 'IIe.'],
        [1, 122, 'III.'],
        [2, 123, 'IIIa.'],
        [2, 130, 'IIIb.'],
        [1, 147, 'IV.'],
        [1, 149, 'Appendix'],
        [2, 149, 'A.'],
        [2, 157, 'B.'],
        [1, 165, 'Important'],
      ]);
      expect(find(entries, 'I. The Gap: the Markets vs. the Labs')).toBeDefined();
      expect(find(entries, 'A. Other investment case studies')).toBeDefined();
      expect(find(entries, 'Ib. The year ahead: from the \u201cvirtual intern\u201d to \u201cvirtual departments\u201d')).toBeDefined();
      // Headings are found on the page, not just the page top.
      expect(entries.filter((e) => (e.yRatio ?? 0) > 0.1).length).toBeGreaterThanOrEqual(18);
    },
    90000,
  );

  it.skipIf(!hasLetter)(
    'builds the tree from heading styles alone and ignores one-off chart titles',
    async () => {
      const entries = await timed('letter heading scan', () =>
        extractPdfOutline(fs.readFileSync(LETTER5), { printoutId: 'letter_hdg', skipBookmarks: true, skipContents: true }),
      );
      expect(entries.every((e) => e.source === 'heading')).toBe(true);
      expect(entries.length).toBeGreaterThanOrEqual(45);
      expect(entries.length).toBeLessThanOrEqual(56);
      expect(entries.filter((e) => e.level === 1).map((e) => e.pageNumber)).toEqual([9, 69, 122, 147, 149, 165]);
      expect(entries.filter((e) => e.level === 2)).toHaveLength(14);
      expect(entries.some((e) => /Three Scenarios/i.test(e.title))).toBe(false);
      expect(find(entries, 'Physical RSI')?.pageNumber).toBe(30);
    },
    60000,
  );
});

describe('committed AC116 seminar slides (slide-deck PDF)', () => {
  it('keeps the chapter title slide visible and stores other slide titles as hidden slide entries', async () => {
    const entries = await timed('AC116 seminar', () => extractPdfOutline(fs.readFileSync(SEMINAR), { printoutId: 'seminar' }));
    const { visibleChapters } = getVisibleChaptersWithDebug(entries);
    expect(visibleChapters.map((e) => [e.title, e.pageNumber])).toEqual([['Chapter 2: The Accounting Equation', 16]]);
    const slides = entries.filter((e) => e.source === 'slide');
    expect(slides.length).toBeGreaterThanOrEqual(8);
    expect(slides.every((e) => e.level === 2)).toBe(true);
    expect(slides.some((e) => /continued/i.test(e.title))).toBe(false);
  }, 60000);
});
