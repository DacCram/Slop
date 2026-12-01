// @vitest-environment jsdom
// Synthetic PDFs for the Contents detector (no real files). Each test names the root cause it
// guards: hidden hierarchy, substring/title-only matching, printed-page offsets, wrapped Roman
// Contents entries, bookmark cleanup and snapping, noisy discard of author bookmarks, and the
// font-statistics heading scan with its running-header and one-off-font filters.
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFNumber,
  PDFString,
  StandardFonts,
  type PDFFont,
  type PDFPage,
  type PDFRef,
} from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { cleanOutlineTitle, extractPdfOutline, getVisibleChaptersWithDebug } from './outline';

const W = 600;
const H = 800;

interface Fonts {
  regular: PDFFont;
  bold: PDFFont;
  times: PDFFont;
}

async function newDoc(): Promise<{ doc: PDFDocument; fonts: Fonts }> {
  const doc = await PDFDocument.create();
  const fonts = {
    regular: await doc.embedFont(StandardFonts.Helvetica),
    bold: await doc.embedFont(StandardFonts.HelveticaBold),
    times: await doc.embedFont(StandardFonts.TimesRomanBold),
  };
  return { doc, fonts };
}

/** `top` is measured from the top of the page (baseline), like the detector's coordinates. */
function text(page: PDFPage, s: string, x: number, top: number, size: number, font: PDFFont) {
  page.drawText(s, { x, y: H - top, size, font });
}

/** A few lines of 10pt body text so the document's body size is unambiguous. */
function body(page: PDFPage, fonts: Fonts, fromTop: number, lines = 6) {
  for (let i = 0; i < lines; i++) {
    text(page, 'Body text that explains the topic in ordinary sentences for the reader.', 50, fromTop + i * 14, 10, fonts.regular);
  }
}

/** Contents row: title on the left, page number right-aligned (a separate text run). */
function tocRow(page: PDFPage, fonts: Fonts, title: string, printed: number, top: number, x = 50, font?: PDFFont) {
  text(page, title, x, top, 11, font ?? fonts.bold);
  text(page, String(printed), 520, top, 11, font ?? fonts.bold);
}

describe('printed Contents parser and resolution', () => {
  it('parses wrapped Roman, Roman+letter, Appendix and lettered entries into two levels', async () => {
    const { doc, fonts } = await newDoc();
    const p1 = doc.addPage([W, H]);
    text(p1, 'Contents', 50, 60, 18, fonts.bold);
    tocRow(p1, fonts, 'I. Alpha', 2, 100);
    text(p1, 'Ia. Beta first line', 50, 120, 11, fonts.bold);
    tocRow(p1, fonts, 'continues here', 3, 133);
    tocRow(p1, fonts, 'Appendix', 4, 160);
    tocRow(p1, fonts, 'A. Gamma', 4, 180);

    const p2 = doc.addPage([W, H]);
    text(p2, 'I. Alpha', 50, 90, 20, fonts.bold);
    body(p2, fonts, 130);
    const p3 = doc.addPage([W, H]);
    text(p3, 'Ia. Beta first line continues here', 50, 90, 16, fonts.bold);
    body(p3, fonts, 130);
    const p4 = doc.addPage([W, H]);
    text(p4, 'Appendix', 50, 90, 20, fonts.bold);
    body(p4, fonts, 130, 8);
    text(p4, 'A. Gamma', 50, 400, 16, fonts.bold);
    body(p4, fonts, 430);

    const entries = await extractPdfOutline(await doc.save(), { printoutId: 'pr_roman' });
    expect(entries.map((e) => e.level)).toEqual([1, 2, 1, 2]);
    expect(entries.map((e) => e.source)).toEqual(['toc', 'toc', 'toc', 'toc']);
    expect(entries[1]).toMatchObject({ title: 'Ia. Beta first line continues here', pageNumber: 3 });
    expect(entries.map((e) => e.pageNumber)).toEqual([2, 3, 4, 4]);
    // 'A. Gamma' sits mid-page and keeps its real position.
    expect(entries[3].yRatio).toBeGreaterThan(0.4);
    expect(entries.every((e) => typeof e.yRatio === 'number')).toBe(true);
  });

  it('keeps repeated section names in different chapters on their own pages and positions', async () => {
    const { doc, fonts } = await newDoc();
    const p1 = doc.addPage([W, H]);
    text(p1, 'Contents', 50, 60, 18, fonts.bold);
    tocRow(p1, fonts, '1: Sales system', 2, 100);
    tocRow(p1, fonts, '1. Objectives', 2, 118, 64, fonts.regular);
    tocRow(p1, fonts, '2. Deficiencies', 3, 136, 64, fonts.regular);
    tocRow(p1, fonts, '2: Purchases system', 4, 160);
    tocRow(p1, fonts, '1. Objectives', 4, 178, 64, fonts.regular);
    tocRow(p1, fonts, '2. Deficiencies', 5, 196, 64, fonts.regular);

    for (const [chapter, title] of [
      ['1', 'Sales system'],
      ['2', 'Purchases system'],
    ] as const) {
      const a = doc.addPage([W, H]);
      text(a, `${chapter}: ${title}`, 50, 90, 20, fonts.bold);
      body(a, fonts, 120, 4);
      text(a, '1. Objectives', 50, 300, 16, fonts.bold);
      body(a, fonts, 330);
      const b = doc.addPage([W, H]);
      body(b, fonts, 80, 20);
      text(b, '2. Deficiencies', 50, 420, 16, fonts.bold);
      body(b, fonts, 450);
    }

    const entries = await extractPdfOutline(await doc.save(), { printoutId: 'pr_repeat' });
    const deficiencies = entries.filter((e) => e.title === '2. Deficiencies');
    expect(deficiencies.map((e) => e.pageNumber)).toEqual([3, 5]);
    for (const e of deficiencies) expect(e.yRatio ?? 0).toBeGreaterThan(0.3);
    const objectives = entries.filter((e) => e.title === '1. Objectives');
    expect(objectives.map((e) => e.pageNumber)).toEqual([2, 4]);
    expect(objectives.every((e) => (e.yRatio ?? 0) > 0.3)).toBe(true);
    // Entries are in reading order.
    const pages = entries.map((e) => e.pageNumber);
    expect([...pages].sort((a, b) => a - b)).toEqual(pages);
  });

  it('never snaps a section whose title contains the chapter title onto the chapter page (printed page offsets)', async () => {
    const { doc, fonts } = await newDoc();
    const p1 = doc.addPage([W, H]);
    text(p1, 'Contents', 50, 60, 18, fonts.bold);
    tocRow(p1, fonts, '6: Revenue system', 10, 100);
    tocRow(p1, fonts, '1. Control objectives', 11, 118, 64, fonts.regular);
    tocRow(p1, fonts, '2. Controls in a revenue system', 12, 136, 64, fonts.regular);

    const headings: Array<[string, number]> = [
      ['6: Revenue system', 20],
      ['1. Control objectives', 16],
      ['2. Controls in a revenue system', 16],
    ];
    headings.forEach(([title, size], i) => {
      const p = doc.addPage([W, H]);
      text(p, title, 50, 90, size, fonts.bold);
      body(p, fonts, 130);
      // Printed footer page numbers 10, 11, 12 on PDF pages 2, 3, 4.
      text(p, String(10 + i), 290, 775, 9, fonts.regular);
    });

    const entries = await extractPdfOutline(await doc.save(), { printoutId: 'pr_rev' });
    expect(entries.find((e) => e.title === '6: Revenue system')?.pageNumber).toBe(2);
    expect(entries.find((e) => e.title === '1. Control objectives')?.pageNumber).toBe(3);
    expect(entries.find((e) => e.title === '2. Controls in a revenue system')?.pageNumber).toBe(4);
  });
});

function addOutline(
  doc: PDFDocument,
  items: Array<{ title: string; page: PDFRef; top: number }>,
) {
  const ctx = doc.context;
  const outlines = ctx.obj({ Type: PDFName.of('Outlines'), Count: PDFNumber.of(items.length) });
  const outlinesRef = ctx.register(outlines);
  const refs: PDFRef[] = [];
  const dicts: PDFDict[] = [];
  for (const item of items) {
    const dest = PDFArray.withContext(ctx);
    dest.push(item.page);
    dest.push(PDFName.of('XYZ'));
    dest.push(PDFNumber.of(0));
    dest.push(PDFNumber.of(item.top));
    dest.push(PDFNumber.of(0));
    const dict = ctx.obj({ Title: PDFString.of(item.title), Parent: outlinesRef, Dest: dest }) as PDFDict;
    dicts.push(dict);
    refs.push(ctx.register(dict));
  }
  dicts.forEach((d, i) => {
    if (i > 0) d.set(PDFName.of('Prev'), refs[i - 1]);
    if (i < refs.length - 1) d.set(PDFName.of('Next'), refs[i + 1]);
  });
  outlines.set(PDFName.of('First'), refs[0]);
  outlines.set(PDFName.of('Last'), refs[refs.length - 1]);
  doc.catalog.set(PDFName.of('Outlines'), outlinesRef);
}

describe('embedded bookmarks', () => {
  it('cleans TeX quotes, restores lost glyphs from the page text and snaps an out-of-range top to the heading', async () => {
    const { doc, fonts } = await newDoc();
    const p1 = doc.addPage([W, H]);
    body(p1, fonts, 80);
    const p2 = doc.addPage([W, H]);
    body(p2, fonts, 80, 18);
    // Heading baseline 400pt from the top; the en dashes are lost in the bookmark title.
    text(p2, '“Virtual intern” – code – work', 50, 400, 18, fonts.bold);
    body(p2, fonts, 430);
    addOutline(doc, [
      { title: 'Opening', page: p1.ref, top: 780 },
      { title: "``Virtual intern''  code  work", page: p2.ref, top: 1000 },
    ]);

    const entries = await extractPdfOutline(await doc.save(), { printoutId: 'pr_tex' });
    expect(entries).toHaveLength(2);
    const e = entries[1];
    expect(e.source).toBe('bookmark');
    expect(e.title).toBe('“Virtual intern” – code – work');
    expect(entries.some((x) => x.title.includes('``') || x.title.includes("''"))).toBe(false);
    expect(e.pageNumber).toBe(2);
    // Heading top = (400 - 18) / 800.
    expect(Math.abs((e.yRatio ?? 0) - 382 / 800)).toBeLessThan(0.05);
  });

  it('keeps 40 author bookmarks on 40 consecutive pages visible (no noisy discard)', async () => {
    const { doc, fonts } = await newDoc();
    const items: Array<{ title: string; page: PDFRef; top: number }> = [];
    for (let i = 1; i <= 40; i++) {
      const p = doc.addPage([W, H]);
      text(p, `Lesson ${i}: Ledger topic ${i}`, 50, 90, 18, fonts.bold);
      body(p, fonts, 120, 3);
      items.push({ title: `Lesson ${i}: Ledger topic ${i}`, page: p.ref, top: 780 });
    }
    addOutline(doc, items);

    const entries = await extractPdfOutline(await doc.save(), { printoutId: 'pr_many' });
    expect(entries).toHaveLength(40);
    const { visibleChapters, chapterCount, rejections } = getVisibleChaptersWithDebug(entries);
    expect(visibleChapters).toHaveLength(40);
    expect(chapterCount).toBe(40);
    expect(rejections).toHaveLength(0);
  }, 30000);

  it('cleanOutlineTitle turns TeX quote pairs into curly quotes and collapses whitespace', () => {
    expect(cleanOutlineTitle("  from the ``virtual intern''\tto\u0007 the  lab ")).toBe(
      'from the “virtual intern” to the lab',
    );
  });
});

/**
 * Seven pages, no bookmarks and no Contents: 20pt section headings in Helvetica Bold on pages
 * 1, 3 and 5, a one-off 16pt Times chart title on page 4, and a letter-spaced 14pt running
 * header with the page number on every page.
 */
async function buildHeadingScanPdf(): Promise<Uint8Array> {
  const { doc, fonts } = await newDoc();
  const sections: Record<number, string> = { 1: 'Alpha section overview', 3: 'Beta section details', 5: 'Gamma section review' };
  for (let n = 1; n <= 7; n++) {
    const p = doc.addPage([W, H]);
    text(p, `I C A E W   A R F  ${n}`, 50, 30, 14, fonts.bold);
    if (sections[n]) {
      text(p, sections[n], 50, 110, 20, fonts.bold);
      body(p, fonts, 150, 20);
    } else {
      body(p, fonts, 90, 24);
    }
    if (n === 4) text(p, 'Revenue by quarter 2027', 120, 500, 16, fonts.times);
  }
  return doc.save();
}

describe('font-statistics heading scan', () => {
  it('finds same-style section headings and drops one-off chart titles', async () => {
    const entries = await extractPdfOutline(await buildHeadingScanPdf(), { printoutId: 'pr_scan' });
    expect(entries.map((e) => [e.title, e.pageNumber, e.source])).toEqual([
      ['Alpha section overview', 1, 'heading'],
      ['Beta section details', 3, 'heading'],
      ['Gamma section review', 5, 'heading'],
    ]);
    for (const e of entries) expect(e.yRatio ?? 0).toBeGreaterThan(0.08);
  });

  it('never emits a letter-spaced running header as an entry', async () => {
    const entries = await extractPdfOutline(await buildHeadingScanPdf(), { printoutId: 'pr_hdr' });
    expect(entries.some((e) => /I C A E W|ICAEW/i.test(e.title))).toBe(false);
  });
});
