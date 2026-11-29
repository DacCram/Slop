// @vitest-environment jsdom
// Regression tests for the preview import blockers, run against the exact
// sample files used in the preview audit (not synthetic substitutes).
//
// The AC116 PDF and LW1LBS PPTX ship in public-notes/samples. The DOCX and
// XLSX samples are the user's own files and are NOT committed to this public
// repository; those tests are skipped (reported as skipped) when absent.
import fs from 'node:fs';
import path from 'node:path';
import { PDFDocument } from 'pdf-lib';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadDocxDocument } from './officeAndImageDocuments';
import {
  convertOfficeToCanonicalPdf,
  describeOfficeConversion,
  normalizePptxBulletGlyph,
} from './officeToPdf';
import { extractDocxOutlineEntries, extractPdfOutline, getVisibleChapters } from './outline';
import { detectPdfPagePrintoutRects, loadPdfFromBuffer } from './pdfDocument';
import { parsePptxPackage } from './pptxDocument';

const SAMPLE_PDF = path.resolve(process.cwd(), 'public-notes/samples/ac116-seminar1.pdf');
const SAMPLE_PPTX = path.resolve(process.cwd(), 'public-notes/samples/lw1lbs-week1.pptx');
const SAMPLE_DOCX = 'C:/Users/pande/Downloads/Seminar 5_ accounts prep with inventory.docx';
const SAMPLE_XLSX = 'C:/Users/pande/Downloads/Timesheet_Template_2026 (1).xlsx';
const hasDocx = fs.existsSync(SAMPLE_DOCX);
const hasXlsx = fs.existsSync(SAMPLE_XLSX);

function readArrayBuffer(file: string): ArrayBuffer {
  const buf = fs.readFileSync(file);
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer;
}

/** Extracted text exactly as the app stores it on a printout (lines grouped by baseline). */
async function appExtractedText(pdfBytes: Uint8Array): Promise<string> {
  const doc = await loadPdfFromBuffer(pdfBytes.slice(), 'sample.pdf', undefined, { fast: true });
  try {
    return (await doc.extractAllText?.()) ?? '';
  } finally {
    doc.dispose?.();
  }
}

interface PositionedText {
  str: string;
  x: number;
  top: number;
  right: number;
}

async function pageTextItems(pdfBytes: Uint8Array, pageNum: number): Promise<PositionedText[]> {
  const pdf = await pdfjsLib.getDocument({ data: pdfBytes.slice() }).promise;
  try {
    const page = await pdf.getPage(pageNum);
    const vp = page.getViewport({ scale: 1 });
    const tc = await page.getTextContent();
    return tc.items
      .filter((it): it is typeof it & { str: string; transform: number[]; width: number } =>
        'str' in it && it.str.trim().length > 0,
      )
      .map((it) => ({
        str: it.str,
        x: it.transform[4],
        top: vp.height - it.transform[5],
        right: it.transform[4] + it.width,
      }));
  } finally {
    await pdf.cleanup();
  }
}

describe('exact sample: AC116 seminar PDF printout fit', () => {
  it('keeps every page full-page so right-edge text and the small table are not cropped', async () => {
    const bytes = new Uint8Array(fs.readFileSync(SAMPLE_PDF));
    const transforms = await detectPdfPagePrintoutRects(bytes, { printoutId: 'ac116' });
    expect(transforms).toHaveLength(43);

    // Pages 16 and 33 place a photo beside slide text; they used to be cropped to the
    // photo, which squeezed the page into the photo's box and cut off the text.
    const cropped = transforms.filter((t) => t.detectionMethod !== 'full-page');
    expect(cropped.map((t) => t.sourcePdfPageNum)).toEqual([]);
    for (const t of transforms) {
      expect(t.rectPt).toEqual({
        x: 0,
        y: 0,
        width: t.originalPageSizePt.width,
        height: t.originalPageSizePt.height,
      });
    }

    // The text that sits outside the photos is inside the printout rect.
    const p33 = await pageTextItems(bytes, 33);
    const homework = p33.find((t) => t.str.includes('Homework'));
    expect(homework).toBeDefined();
    const rect33 = transforms[32].rectPt;
    expect(Math.max(...p33.map((t) => t.right))).toBeLessThanOrEqual(rect33.x + rect33.width);
    const p16 = await pageTextItems(bytes, 16);
    expect(p16.some((t) => t.str.includes('Assets = Capital + Liabilities'))).toBe(true);
    const rect16 = transforms[15].rectPt;
    expect(Math.min(...p16.map((t) => t.x))).toBeGreaterThanOrEqual(rect16.x);
  }, 60000);
});

describe('exact sample: LW1LBS week 1 PPTX fallback bullets', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('parses slide 3 table cells as separate paragraphs with their bullets and merges', async () => {
    const pkg = await parsePptxPackage(new Uint8Array(fs.readFileSync(SAMPLE_PPTX)));
    const tables = pkg.slides[2].elements.filter((e) => e.kind === 'table');
    const cells = tables.flatMap((t) => (t.kind === 'table' ? t.rows.flat() : []));
    const details = cells.find((c) => c.text.startsWith('See your timetable'));
    expect(details?.paragraphs?.map((p) => [p.text, p.bullet])).toEqual([
      ['See your timetable for the following:', false],
      ['Date and time', true],
      ['Location', true],
      ['Seminar group', true],
      ['Module tutor', true],
    ]);
    expect(details?.rowSpan).toBe(5);
    expect(cells.filter((c) => c.merged)).toHaveLength(4);
    // Symbol-font bullet (U+F0B7) must still render as a bullet glyph.
    expect(normalizePptxBulletGlyph(details?.paragraphs?.[1].bulletPrefix)).toBe('\u2022');
  }, 60000);

  it('renders separate bullet items in the canonical fallback PDF and keeps tables inside their frame', async () => {
    const conversion = await convertOfficeToCanonicalPdf({
      name: 'lw1lbs-week1.pptx',
      bytes: readArrayBuffer(SAMPLE_PPTX),
    });
    expect(conversion?.mode).toBe('client-fallback');
    expect(conversion?.serverAttempted).toBe(false);
    const pdfBytes = conversion!.bytes;
    expect((await PDFDocument.load(pdfBytes)).getPageCount()).toBe(36);

    const text = await appExtractedText(pdfBytes);
    for (const flattened of [
      'timeLocation',
      'LocationSeminar',
      'moduleEnglish',
      'systemContract',
      'NegligenceEmployment',
      'formativeCriminal',
      'companyShares',
    ]) {
      expect(text).not.toContain(flattened);
    }
    for (const item of ['Date and time', 'Location', 'Seminar group', 'Module tutor']) {
      expect(text).toMatch(new RegExp(`(^|\\n)\\u2022 ${item}(\\n|$)`));
    }
    // Multi-paragraph cells keep each paragraph on its own line (a table row's cells
    // share a baseline, so the first paragraph may sit on the row's line).
    for (const [first, second] of [
      ['Introduction to the module', 'English legal system'],
      ['Negligence', 'Employment law'],
      ['Shares and shareholders', 'Company finance'],
    ]) {
      expect(text).not.toMatch(new RegExp(`${first} ?${second}`));
      expect(text).toMatch(new RegExp(`(^|\\n)${second}\\s*(\\n|$)`));
    }

    // Slide 3: both tables end above the bullet text placed beneath them.
    const slide3 = await pageTextItems(pdfBytes, 3);
    const below = slide3.filter((t) => /No need to prepare|Must prepare in advance/.test(t.str));
    expect(below).toHaveLength(2);
    const tableText = slide3.filter((t) =>
      /Revision|Insolvency and winding up|Dr Natalie Turney/.test(t.str),
    );
    const tableBottom = Math.max(...tableText.map((t) => t.top));
    expect(tableBottom).toBeLessThan(Math.min(...below.map((t) => t.top)) - 6);
  }, 90000);

  it('labels a signed-in fallback as a server failure and a signed-out fallback as needing sign-in', async () => {
    const bytes = readArrayBuffer(SAMPLE_PPTX);
    const signedOut = await convertOfficeToCanonicalPdf({ name: 'lw1lbs-week1.pptx', bytes });
    expect(describeOfficeConversion(signedOut)).toBe(
      ' — on-device fallback (sign in to try server conversion)',
    );

    // Worker with CONVERTER_URL unset answers 200 JSON { mode: 'client-fallback' }.
    const fetchMock = vi.fn(async () => ({
      ok: true,
      headers: { get: () => 'application/json' },
      arrayBuffer: async () => new TextEncoder().encode('{"mode":"client-fallback"}').buffer,
    }));
    vi.stubGlobal('fetch', fetchMock);
    const signedIn = await convertOfficeToCanonicalPdf(
      { name: 'lw1lbs-week1.pptx', bytes },
      { authToken: 'token' },
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(signedIn?.mode).toBe('client-fallback');
    expect(signedIn?.serverAttempted).toBe(true);
    expect(describeOfficeConversion(signedIn)).toBe(
      ' — on-device fallback (server converter unavailable)',
    );
    expect(describeOfficeConversion({ mode: 'server', serverAttempted: true })).toBe(
      ' — converted on server',
    );
  }, 90000);
});

describe('exact sample: Seminar 5 DOCX expenses rows and Contents', () => {
  it.skipIf(!hasDocx)(
    'keeps both Other expenses rows (trial balance and profit or loss) with their amounts',
    async () => {
      const docxBytes = readArrayBuffer(SAMPLE_DOCX);
      const conversion = await convertOfficeToCanonicalPdf({
        name: 'Seminar 5_ accounts prep with inventory.docx',
        bytes: docxBytes,
      });
      expect(conversion?.mode).toBe('client-fallback');
      const text = await appExtractedText(conversion!.bytes);
      const expected = [
        'Other expenses 1,200',
        'Wages and salaries 15,000',
        'Utilities and fuel 3,570',
        'Bank loan interest 350',
        'Wages and salaries expense (15,000)',
        'Rent expense (6,000 – 500) (5,500)',
        'Utilities and fuel expenses (3,570 + 500) (4,070)',
        'Other expenses (1,200)',
        'Interest expense (350)',
        'Estimated selling price £15 £16 £14',
        'Total capital and liabilities',
      ];
      for (const row of expected) expect(text).toContain(row);
      expect(text.match(/^Other expenses /gm)).toHaveLength(2);

      // The raw-DOCX renderer (used by the phone reader) keeps the same rows.
      const raw = await loadDocxDocument(docxBytes, 'seminar5.docx');
      const rawText = (await raw.extractAllText?.()) ?? '';
      expect(rawText.match(/^Other expenses$/gm)).toHaveLength(2);
      expect(rawText).toContain('(1,200)');
    },
    60000,
  );

  it.skipIf(!hasDocx)('reports zero Contents entries consistently for a DOCX without headings', async () => {
    const docxBytes = readArrayBuffer(SAMPLE_DOCX);
    const conversion = await convertOfficeToCanonicalPdf({ name: 'seminar5.docx', bytes: docxBytes });
    const bookmarks = await extractPdfOutline(conversion!.bytes.slice(), {
      printoutId: 'pr_docx',
      bookmarksOnly: true,
    });
    const headings = await extractDocxOutlineEntries(docxBytes, conversion!.bytes, {
      printoutId: 'pr_docx',
    });
    expect(bookmarks).toHaveLength(0);
    expect(headings).toHaveLength(0);
    expect(getVisibleChapters([...bookmarks, ...headings])).toHaveLength(0);
  }, 60000);
});

describe('exact sample: Timesheet XLSX stays correct', () => {
  it.skipIf(!hasXlsx)('keeps full labels and values in the fallback PDF', async () => {
    const conversion = await convertOfficeToCanonicalPdf({
      name: 'Timesheet_Template_2026 (1).xlsx',
      bytes: readArrayBuffer(SAMPLE_XLSX),
    });
    expect(conversion?.mode).toBe('client-fallback');
    const text = (await appExtractedText(conversion!.bytes)).replace(/\s+/g, ' ');
    for (const label of ['Time Sheet', 'Net Price', 'TanSarK LTD', '137 Old Woosehill Lane', 'CN<L><FL><MMYYYY><TIMESHEETNO>']) {
      expect(text).toContain(label);
    }
    expect(text).not.toContain('...');
  }, 60000);
});
