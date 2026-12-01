// @vitest-environment jsdom
import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, PDFString, StandardFonts } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import {
  extractPdfOutline,
  extractPptxOutlineEntries,
  getVisibleChaptersWithDebug,
  isNoisyOutline,
  mergeOutlinePreservingManual,
  transferOutlineByLessonPageIndex,
} from './outline';
import { analyzeOneNotePdf } from '../import/onenoteImporter';
import { detectPdfPagePrintoutRects } from './pdfDocument';
import { extractPptxOutline } from './pptxDocument';

async function buildBookmarkedPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const p1 = doc.addPage([600, 800]);
  const p2 = doc.addPage([600, 800]);
  const p3 = doc.addPage([600, 800]);

  p1.drawText('Page 1 Body', { x: 40, y: 740, size: 12, font });
  p2.drawText('Page 2 Body', { x: 40, y: 740, size: 12, font });
  p3.drawText('Page 3 Body', { x: 40, y: 740, size: 12, font });

  const ctx = doc.context;
  const outlinesDict = ctx.obj({ Type: PDFName.of('Outlines'), Count: PDFNumber.of(3) });
  const outlinesRef = ctx.register(outlinesDict);

  const makeDest = (pageRef: typeof p1.ref, y: number) => {
    const arr = PDFArray.withContext(ctx);
    arr.push(pageRef);
    arr.push(PDFName.of('XYZ'));
    arr.push(PDFNumber.of(0));
    arr.push(PDFNumber.of(y));
    arr.push(PDFNumber.of(0));
    return arr;
  };

  const bm1 = ctx.obj({
    Title: PDFString.of('Chapter 1: Foundations'),
    Parent: outlinesRef,
    Dest: makeDest(p1.ref, 780),
  });
  const bm1Ref = ctx.register(bm1);

  const bm1Sub = ctx.obj({
    Title: PDFString.of('1.1 Core Concepts'),
    Parent: bm1Ref,
    Dest: makeDest(p2.ref, 600),
  });
  const bm1SubRef = ctx.register(bm1Sub);

  const bm2 = ctx.obj({
    Title: PDFString.of('Chapter 2: Financial Analysis'),
    Parent: outlinesRef,
    Dest: makeDest(p3.ref, 750),
  });
  const bm2Ref = ctx.register(bm2);

  (bm1 as PDFDict).set(PDFName.of('Next'), bm2Ref);
  (bm1 as PDFDict).set(PDFName.of('First'), bm1SubRef);
  (bm1 as PDFDict).set(PDFName.of('Last'), bm1SubRef);
  (bm1 as PDFDict).set(PDFName.of('Count'), PDFNumber.of(1));
  (bm2 as PDFDict).set(PDFName.of('Prev'), bm1Ref);

  (outlinesDict as PDFDict).set(PDFName.of('First'), bm1Ref);
  (outlinesDict as PDFDict).set(PDFName.of('Last'), bm2Ref);
  doc.catalog.set(PDFName.of('Outlines'), outlinesRef);

  return doc.save();
}

async function buildHeadingAndTocPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const fontBold = await doc.embedFont(StandardFonts.HelveticaBold);

  const p1 = doc.addPage([600, 800]);
  p1.drawText('Table of Contents', { x: 50, y: 740, size: 18, font: fontBold });
  p1.drawText('Chapter 1 Introduction .................. 2', { x: 50, y: 700, size: 12, font });
  p1.drawText('1.1 Ledger Basics ....................... 3', { x: 50, y: 680, size: 12, font });

  const p2 = doc.addPage([600, 800]);
  p2.drawText('Chapter 1 Introduction', { x: 50, y: 740, size: 20, font: fontBold });
  p2.drawText('Some regular body text here.', { x: 50, y: 700, size: 11, font });

  const p3 = doc.addPage([600, 800]);
  p3.drawText('1.1 Ledger Basics', { x: 50, y: 740, size: 15, font: fontBold });
  p3.drawText('Debits equal credits.', { x: 50, y: 700, size: 11, font });
  p3.drawText('2.1 Trial Balance', { x: 50, y: 650, size: 15, font: fontBold });

  return doc.save();
}

async function buildPptxWithSections(): Promise<Uint8Array> {
  const zip = new JSZip();
  zip.file(
    'ppt/presentation.xml',
    `<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p14="http://schemas.microsoft.com/office/powerpoint/2010/main">
      <p:sldIdLst>
        <p:sldId id="256" r:id="rId1"/>
        <p:sldId id="257" r:id="rId2"/>
        <p:sldId id="258" r:id="rId3"/>
      </p:sldIdLst>
      <p:sldSz cx="12192000" cy="6858000"/>
      <p:extLst>
        <p:ext uri="{521415D9-36F7-43E2-AB2F-B90AF26B5E84}">
          <p14:sectionLst>
            <p14:section name="Part I: Law" id="{111}">
              <p14:sldIdLst><p14:sldId id="256"/><p14:sldId id="257"/></p14:sldIdLst>
            </p14:section>
            <p14:section name="Part II: Cases" id="{222}">
              <p14:sldIdLst><p14:sldId id="258"/></p14:sldIdLst>
            </p14:section>
          </p14:sectionLst>
        </p:ext>
      </p:extLst>
    </p:presentation>`,
  );
  zip.file(
    'ppt/_rels/presentation.xml.rels',
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
      <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide1.xml"/>
      <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide2.xml"/>
      <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide3.xml"/>
    </Relationships>`,
  );

  const makeSlide = (title: string, body: string) =>
    `<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
      <p:cSld><p:spTree>
        <p:sp><p:nvSpPr><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:p><a:r><a:t>${title}</a:t></a:r></a:p></p:txBody></p:sp>
        <p:sp><p:nvSpPr><p:nvPr><p:ph type="body"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:p><a:r><a:t>${body}</a:t></a:r></a:p></p:txBody></p:sp>
      </p:spTree></p:cSld>
    </p:sld>`;

  zip.file('ppt/slides/slide1.xml', makeSlide('Module Overview', 'Welcome'));
  zip.file('ppt/slides/slide2.xml', makeSlide('Statutes &amp; Precedent', 'Details'));
  zip.file('ppt/slides/slide3.xml', makeSlide('Key Case Law', 'Summary'));
  return zip.generateAsync({ type: 'uint8array' });
}

describe('PDF & PPTX Outline Extraction', () => {
  it('extracts embedded PDF bookmarks with nested levels, page numbers, and Y offsets', async () => {
    const bytes = await buildBookmarkedPdf();
    const entries = await extractPdfOutline(bytes, {
      printoutId: 'pr_bm',
      pageOffsets: [100, 1100, 2100],
    });

    expect(entries.length).toBe(3);
    expect(entries[0]).toMatchObject({
      title: 'Chapter 1: Foundations',
      level: 1,
      pageNumber: 1,
      printoutId: 'pr_bm',
      source: 'bookmark',
    });
    expect(entries[1]).toMatchObject({
      title: '1.1 Core Concepts',
      level: 2,
      pageNumber: 2,
      source: 'bookmark',
    });
    expect(entries[1].yOffset).toBeGreaterThan(1100);
    expect(entries[2]).toMatchObject({
      title: 'Chapter 2: Financial Analysis',
      level: 1,
      pageNumber: 3,
      source: 'bookmark',
    });
  });

  it('extracts TOC and chapter/numbered headings when PDF has no embedded bookmarks', async () => {
    const bytes = await buildHeadingAndTocPdf();
    const entries = await extractPdfOutline(bytes, { printoutId: 'pr_toc' });

    expect(entries.length).toBeGreaterThanOrEqual(2);
    expect(entries.some((e) => e.source === 'toc' && e.title.includes('Chapter 1 Introduction') && e.pageNumber === 2)).toBe(true);
    expect(entries.some((e) => e.title.includes('1.1 Ledger Basics') && e.pageNumber === 3)).toBe(true);
    expect(entries.some((e) => e.source === 'heading' && e.title.includes('2.1 Trial Balance') && e.pageNumber === 3)).toBe(true);
  });

  it('returns empty outline (no generic Page N entries) when PDF has zero text and no bookmarks', async () => {
    const doc = await PDFDocument.create();
    doc.addPage([600, 800]);
    doc.addPage([600, 800]);
    const bytes = await doc.save();

    const entries = await extractPdfOutline(bytes, {
      printoutId: 'pr_blank',
      pageOffsets: [50, 1050],
    });
    expect(entries).toHaveLength(0);
  });

  it('rejects generic Page N / Lesson Page N / consecutive-page outlines as noisy', () => {
    expect(
      isNoisyOutline([
        { id: '1', title: 'Lesson Page 1', level: 1, pageNumber: 1, yOffset: 0, source: 'ocr' },
      ]),
    ).toBe(true);
    expect(
      isNoisyOutline([
        { id: '1', title: 'p. 12', level: 1, pageNumber: 12, yOffset: 0, source: 'heading' },
      ]),
    ).toBe(true);
    expect(
      isNoisyOutline([
        { id: '1', title: '1: A', level: 1, pageNumber: 1, yOffset: 0, source: 'heading' },
        { id: '2', title: '2: B', level: 1, pageNumber: 2, yOffset: 100, source: 'heading' },
        { id: '3', title: '3: C', level: 1, pageNumber: 3, yOffset: 200, source: 'heading' },
        { id: '4', title: '4: D', level: 1, pageNumber: 4, yOffset: 300, source: 'heading' },
      ]),
    ).toBe(true);
  });

  it('extracts PPTX section lists (p14:sectionLst) and slide titles', async () => {
    const buf = await buildPptxWithSections();
    const rawOutline = await extractPptxOutline(buf);
    expect(rawOutline.map((i) => ({ title: i.title, level: i.level, slideNumber: i.slideNumber }))).toEqual([
      { title: 'Part I: Law', level: 1, slideNumber: 1 },
      { title: 'Module Overview', level: 2, slideNumber: 1 },
      { title: 'Statutes & Precedent', level: 2, slideNumber: 2 },
      { title: 'Part II: Cases', level: 1, slideNumber: 3 },
      { title: 'Key Case Law', level: 2, slideNumber: 3 },
    ]);

    const entries = await extractPptxOutlineEntries(buf, 'pr_pptx', [40, 620, 1200]);
    expect(entries).toHaveLength(5);
    expect(entries[0]).toMatchObject({ title: 'Part I: Law', level: 1, pageNumber: 1, yOffset: 40, source: 'pptx-section' });
    expect(entries[3]).toMatchObject({ title: 'Part II: Cases', level: 1, pageNumber: 3, yOffset: 1200, source: 'pptx-section' });
  });

  it('extracts slide titles from real LW1LBS Week 1 PPTX sample', async () => {
    const pptxPath = path.resolve(process.cwd(), 'public-notes/samples/lw1lbs-week1.pptx');
    const buf = fs.readFileSync(pptxPath);
    const outline = await extractPptxOutline(buf);
    expect(outline.length).toBe(36);
    expect(outline[0].title).toContain('Module Introduction');
  }, 60000);

  it('separates contents parsing from title-page & printed-footer jump-target detection and ignores running headers', async () => {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const fontBold = await doc.embedFont(StandardFonts.HelveticaBold);

    // Page 1: Cover
    const p1 = doc.addPage([600, 800]);
    p1.drawText('Course Notes', { x: 50, y: 740, size: 20, font: fontBold });

    // Page 2: Contents page (printed page numbers 1 and 13 do NOT equal PDF pages 1 and 13)
    const p2 = doc.addPage([600, 800]);
    p2.drawText('Contents', { x: 50, y: 740, size: 18, font: fontBold });
    p2.drawText('1: Introduction to accounting   1', { x: 50, y: 700, size: 11, font: fontBold });
    p2.drawText('1. The purpose of financial statements   2', { x: 60, y: 680, size: 10, font });
    p2.drawText('2: The accounting equation   13', { x: 50, y: 650, size: 11, font: fontBold });

    // Pages 3-6: Content with running header "Course Notes"
    const p3 = doc.addPage([600, 800]);
    p3.drawText('Course Notes', { x: 50, y: 775, size: 10, font });
    p3.drawText('Preface body text', { x: 50, y: 650, size: 11, font });

    // Page 4: Chapter 1 Title Page (standalone "1" + title + Learning Outcomes)
    const p4 = doc.addPage([600, 800]);
    p4.drawText('Course Notes', { x: 50, y: 775, size: 10, font });
    p4.drawText('1', { x: 50, y: 720, size: 28, font: fontBold });
    p4.drawText('Introduction to accounting', { x: 50, y: 690, size: 18, font: fontBold });
    p4.drawText('Learning Outcomes', { x: 50, y: 620, size: 12, font: fontBold });
    p4.drawText('1', { x: 300, y: 30, size: 10, font });

    // Page 5: Body page
    const p5 = doc.addPage([600, 800]);
    p5.drawText('Course Notes', { x: 50, y: 775, size: 10, font });
    p5.drawText('The purpose of financial statements', { x: 50, y: 650, size: 11, font });
    p5.drawText('2', { x: 300, y: 30, size: 10, font });

    // Page 6: Chapter 2 mapped via printed footer "13"
    const p6 = doc.addPage([600, 800]);
    p6.drawText('Course Notes', { x: 50, y: 775, size: 10, font });
    p6.drawText('Syllabus reference: B1', { x: 50, y: 640, size: 11, font });
    p6.drawText('13', { x: 300, y: 30, size: 10, font });

    const bytes = await doc.save();
    const entries = await extractPdfOutline(bytes, { printoutId: 'pr_sep' });

    const ch1 = entries.find((e) => e.level === 1 && e.title.includes('Introduction to accounting'));
    const ch2 = entries.find((e) => e.level === 1 && e.title.includes('The accounting equation'));
    expect(ch1?.pageNumber).toBe(4);
    expect(ch2?.pageNumber).toBe(6);
    // Contents page itself (p.2) must never appear as a chapter jump target
    expect(entries.some((e) => e.pageNumber === 2)).toBe(false);
    // Running header "Course Notes" must be ignored
    expect(entries.some((e) => e.title === 'Course Notes' && e.pageNumber >= 3)).toBe(false);
  });

  it('restricts outline extraction to cropRectsPt and ignores OneNote side notes', async () => {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.HelveticaBold);
    const p1 = doc.addPage([800, 800]);
    // Inside printout rect (x: 40..440, yFromTop: 40..740 -> pdf y: 60..760)
    p1.drawText('Chapter 1: Inside Printout', { x: 80, y: 700, size: 18, font });
    // Side note outside rect (x: 560)
    p1.drawText('Chapter 9: Side Note Outside Rect', { x: 560, y: 700, size: 20, font });

    const bytes = await doc.save();
    const entries = await extractPdfOutline(bytes, {
      printoutId: 'pr_crop',
      cropRectsPt: [{ x: 40, y: 40, width: 400, height: 700 }],
    });

    expect(entries.some((e) => e.title.includes('Inside Printout'))).toBe(true);
    expect(entries.some((e) => e.title.includes('Side Note Outside Rect'))).toBe(false);
  });

  it('transfers original PDF outline by Lesson Page index, validates noisy outlines, and preserves manual bookmarks', () => {
    const orig = [
      { id: '1', title: '1: Ch 1', level: 1, pageNumber: 5, yOffset: 0, source: 'toc' as const },
      { id: '2', title: '2: Ch 2', level: 1, pageNumber: 12, yOffset: 0, source: 'toc' as const },
    ];
    const transforms = [
      {
        pageId: 'pg1',
        section: 'Lesson',
        pageOrder: 1,
        sourcePdfPageNum: 1,
        originalPdfPageNum: 5,
        rectPt: { x: 0, y: 0, width: 600, height: 800 },
        sourcePageSizePt: { width: 600, height: 800 },
        originalPageSizePt: { width: 600, height: 800 },
        detectionMethod: 'image-placement' as const,
        transformVersion: 1,
      },
      {
        pageId: 'pg1',
        section: 'Lesson',
        pageOrder: 2,
        sourcePdfPageNum: 2,
        originalPdfPageNum: 12,
        rectPt: { x: 0, y: 0, width: 600, height: 800 },
        sourcePageSizePt: { width: 600, height: 800 },
        originalPageSizePt: { width: 600, height: 800 },
        detectionMethod: 'image-placement' as const,
        transformVersion: 1,
      },
    ];

    const transferred = transferOutlineByLessonPageIndex(orig, transforms, [100, 1100], 'pr_1');
    expect(transferred).toHaveLength(2);
    expect(transferred[0]).toMatchObject({ title: '1: Ch 1', pageNumber: 1, yOffset: 100 });
    expect(transferred[1]).toMatchObject({ title: '2: Ch 2', pageNumber: 2, yOffset: 1100 });

    const noisy = Array.from({ length: 6 }, (_, i) => ({
      id: `n${i}`,
      title: `Line ${i}`,
      level: 1,
      pageNumber: 3,
      yOffset: i * 10,
      source: 'heading' as const,
    }));
    expect(isNoisyOutline(noisy)).toBe(true);

    const existingWithManual = [
      ...noisy,
      { id: 'm1', title: 'My Bookmark', level: 1, pageNumber: 2, yOffset: 500, source: 'manual' as const },
    ];
    const merged = mergeOutlinePreservingManual(existingWithManual, transferred);
    expect(merged.some((e) => e.id === 'm1' && e.source === 'manual')).toBe(true);
  });

  const AC113_ORIG = 'C:/Users/pande/Downloads/AC113 ARF Course notes to be used in class.pdf';
  const AC116_ORIG = 'C:/Users/pande/Downloads/For printing_AC116 Course Notes 25-26.pdf';
  const AC113_ONENOTE = 'C:/Users/pande/Documents/AC113.pdf';

  it.skipIf(!fs.existsSync(AC113_ORIG) || !fs.existsSync(AC113_ONENOTE))('extracts real AC113 original (16 chapters; ch2->p20, ch3->p27, ch6->p65) and transfers to OneNote AC113 by Lesson Page index', async () => {
    const origBytes = fs.readFileSync(AC113_ORIG);
    const rawEntries = await extractPdfOutline(origBytes, { printoutId: 'ac113_orig' });
    const { visibleChapters, rejections, chapterCount } = getVisibleChaptersWithDebug(rawEntries);

    console.log('[AC113 Original Debug]', {
      rawCount: rawEntries.length,
      visibleCount: visibleChapters.length,
      visibleChapters: visibleChapters.map((c) => `${c.title} -> p.${c.pageNumber} (${c.source})`),
      rejectionSample: rejections.slice(0, 10).map((r) => `${r.entry.title} [p.${r.entry.pageNumber}]: ${r.reason}`),
    });

    // Sections are visible too now; the chapter count covers level 1 only.
    expect(visibleChapters.filter((c) => c.level === 1)).toHaveLength(16);
    expect(chapterCount).toBe(16);
    expect(visibleChapters.find((c) => c.title.startsWith('2:'))?.pageNumber).toBe(20);
    expect(visibleChapters.find((c) => c.title.startsWith('3:'))?.pageNumber).toBe(27);
    expect(visibleChapters.find((c) => c.title.startsWith('6:'))?.pageNumber).toBe(65);
    expect(visibleChapters.some((c) => /^(?:lesson\s+)?page\s*\d+$/i.test(c.title))).toBe(false);

    // Transfer to OneNote AC113 Lesson section by Lesson Page index
    const onBytes = fs.readFileSync(AC113_ONENOTE);
    const parsed = await analyzeOneNotePdf(
      onBytes.buffer.slice(onBytes.byteOffset, onBytes.byteOffset + onBytes.byteLength),
      'AC113.pdf',
    );
    const lessonSec = parsed.sections.find((s) => s.name.toLowerCase() === 'lesson');
    expect(lessonSec).toBeDefined();
    const transforms = await detectPdfPagePrintoutRects(onBytes, {
      printoutId: 'ac113_on',
      sectionName: 'Lesson',
      isOneNoteHint: true,
    });
    const lessonTransforms = transforms
      .filter((t) => t.section.toLowerCase() === 'lesson')
      .map((t, idx) => ({ ...t, originalPdfPageNum: idx + 1 }));

    const transferredRaw = transferOutlineByLessonPageIndex(
      rawEntries,
      lessonTransforms,
      lessonTransforms.map((_, i) => i * 1000),
      'ac113_on',
    );
    const { visibleChapters: transferredVisible } = getVisibleChaptersWithDebug(transferredRaw);
    expect(transferredVisible.filter((c) => c.level === 1)).toHaveLength(16);
    expect(transferredVisible.find((c) => c.title.startsWith('2:'))?.pageNumber).toBe(20);
    expect(transferredVisible.find((c) => c.title.startsWith('3:'))?.pageNumber).toBe(27);
    expect(transferredVisible.find((c) => c.title.startsWith('6:'))?.pageNumber).toBe(65);
    expect(transferredVisible.some((c) => /^(?:lesson\s+)?page\s*\d+$/i.test(c.title))).toBe(false);
  }, 30000);

  it.skipIf(!fs.existsSync(AC116_ORIG))('extracts real AC116 original chapters in visibleChapters (non-empty, zero Page N entries)', async () => {
    const origBytes = fs.readFileSync(AC116_ORIG);
    const rawEntries = await extractPdfOutline(origBytes, { printoutId: 'ac116_orig' });
    const { visibleChapters, rejections } = getVisibleChaptersWithDebug(rawEntries);

    console.log('[AC116 Original Debug]', {
      rawCount: rawEntries.length,
      visibleCount: visibleChapters.length,
      visibleChapters: visibleChapters.map((c) => `${c.title} -> p.${c.pageNumber} (${c.source})`),
      rejectionSample: rejections.slice(0, 10).map((r) => `${r.entry.title} [p.${r.entry.pageNumber}]: ${r.reason}`),
    });

    expect(visibleChapters.length).toBeGreaterThanOrEqual(8);
    expect(visibleChapters.find((c) => c.title.startsWith('1:'))?.pageNumber).toBe(7);
    expect(visibleChapters.find((c) => c.title.startsWith('2:'))?.pageNumber).toBe(19);
    expect(visibleChapters.some((c) => /^(?:lesson\s+)?page\s*\d+$/i.test(c.title))).toBe(false);
  }, 30000);

  it('keeps explicitly visible DOCX subheadings in the same source used by the Contents header', () => {
    const rawEntries = [
      {
        id: 'docx-0',
        title: 'Chapter 1 – introduction to accounting',
        level: 1,
        pageNumber: 1,
        yOffset: 100,
        source: 'heading' as const,
      },
      {
        id: 'docx-1',
        title: 'A short list',
        level: 2,
        pageNumber: 1,
        yOffset: 180,
        source: 'heading' as const,
        visibleSubheading: true,
      },
    ];
    const { visibleChapters, rejections, chapterCount, sectionCount } = getVisibleChaptersWithDebug(rawEntries);
    // One chapter plus its explicitly visible subheading.
    expect(visibleChapters.filter((entry) => entry.level === 1)).toHaveLength(1);
    expect(chapterCount).toBe(1);
    expect(sectionCount).toBe(1);
    expect(visibleChapters.map((entry) => entry.title)).toEqual([
      'Chapter 1 – introduction to accounting',
      'A short list',
    ]);
    expect(rejections.some((r) => r.entry.title === 'A short list')).toBe(false);
  });
});
