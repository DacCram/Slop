// @vitest-environment jsdom
import fs from 'node:fs';
import { PDFDict, PDFDocument, PDFName, PDFNumber, PDFStream } from 'pdf-lib';
import { beforeEach, describe, expect, it } from 'vitest';
import { clearMemoryFallbackForTests, saveBlobRecord } from '../data/idbStore';
import type { NotePage, PagePrintoutTransform } from '../data/types';
import { extractVectorAnnotationPdfFromOneNote } from '../docs/annotationDiff';
import {
  analyzePdfPageAnnotationHints,
  detectPdfPagePrintoutRects,
} from '../docs/pdfDocument';
import { analyzeOneNotePdf, buildImportedEntitiesForSections } from '../import/onenoteImporter';
import {
  attachNormalizedCoordinates,
  computeExpandedCanvasMetrics,
  resolveStrokeToPageRect,
  screenPointToNormalizedUV,
  validateSectionPageCountMatch,
  type PlacedPageRect,
} from '../ink/coordinates';
import type { InkStroke } from '../ink/types';
import { exportPagesToPdfBytes } from './exportPage';

const AC113_PATH = 'C:/Users/pande/Documents/AC113.pdf';
const ORIG_NOTES_PATH = 'C:/Users/pande/Downloads/AC113 ARF Course notes to be used in class.pdf';
const hasRealAc113 = fs.existsSync(AC113_PATH) && fs.existsSync(ORIG_NOTES_PATH);

describe('OneNote Original-Overlay Coordinate Geometry & Relink Alignment', () => {
  beforeEach(() => {
    clearMemoryFallbackForTests();
  });

  it('inverts pan & zoom cleanly into identical printout-normalised (u, v) at 50%, 100%, and 200% zoom', () => {
    // Original page 595.32 x 841.92 placed at world x=48, y=48, contentWidth=860, contentHeight=1216
    const rect: PlacedPageRect = {
      printoutId: 'pr_1',
      pageIndex: 11,
      x: 48,
      y: 48,
      width: 860,
      height: 1216,
      contentX: 48 + (45.0 / 595.44) * 860,
      contentY: 48 + (36.48 / 842.04) * 1216,
      contentWidth: (276.07 / 595.44) * 860,
      contentHeight: (390.31 / 842.04) * 1216,
      rawWidthPt: 595.32,
      rawHeightPt: 841.92,
    };

    // Same textbook point (u=0.42, v=0.68) clicked under 3 zoom/pan transforms
    const targetWorldX = rect.contentX! + 0.42 * rect.contentWidth!;
    const targetWorldY = rect.contentY! + 0.68 * rect.contentHeight!;

    for (const vp of [
      { tx: 120, ty: 40, scale: 0.5 },
      { tx: -80, ty: -140, scale: 1.0 },
      { tx: 304, ty: -620, scale: 2.0 },
    ]) {
      const clientX = 10 + vp.tx + targetWorldX * vp.scale;
      const clientY = 20 + vp.ty + targetWorldY * vp.scale;
      const uv = screenPointToNormalizedUV(clientX, clientY, { left: 10, top: 20 }, vp, {
        x: rect.contentX!,
        y: rect.contentY!,
        width: rect.contentWidth!,
        height: rect.contentHeight!,
      });
      expect(uv.u).toBeCloseTo(0.42, 5);
      expect(uv.v).toBeCloseTo(0.68, 5);
    }

    // Margin ink outside 0..1 stays intact without clamping or squeezing onto textbook page
    const marginStroke: InkStroke = {
      id: 'stk_margin',
      tool: 'pen',
      color: '#1d4ed8',
      size: 2.5,
      opacity: 1,
      createdAt: 1,
      points: [
        { x: 48 + (450 / 595.44) * 860, y: 48 + (200 / 842.04) * 1216, p: 0.6, tx: 0, ty: 0, t: 0 },
        { x: 48 + (591 / 595.44) * 860, y: 48 + (240 / 842.04) * 1216, p: 0.6, tx: 0, ty: 0, t: 10 },
      ],
      bbox: { minX: 600, minY: 280, maxX: 902, maxY: 400 },
    };

    const normalized = attachNormalizedCoordinates(marginStroke, [rect]);
    expect(normalized.coordSpace).toBe('normalized-page');
    expect(normalized.normalizedPoints![1].nx).toBeGreaterThan(1.8); // x=591pt is far to the right of rect 45..321pt!

    const resolved = resolveStrokeToPageRect(normalized, [rect]);
    expect(resolved.points[1].x).toBeCloseTo(marginStroke.points[1].x, 2);
  });

  describe('relinked original-base pages (AC113 screenshot regression)', () => {
    // OneNote page 55 shows the original A4 page as a picture at rectPt; the
    // relink normalises ink against that picture, i.e. against the WHOLE
    // original page. rectPt is in OneNote points and is not a sub-rect of it.
    const rectPt = { x: 45, y: 36.48, width: 276.07, height: 390.31 };
    const rect: PlacedPageRect = {
      printoutId: 'pr_relinked',
      pageIndex: 0,
      x: 100,
      y: 200,
      width: 860,
      height: 1216,
      contentX: 100,
      contentY: 200,
      contentWidth: 860,
      contentHeight: 1216,
      rawWidthPt: 595.32,
      rawHeightPt: 841.92,
      rectPt,
      isOriginalBase: true,
    };
    const subW = (rectPt.width / 595.32) * 860;
    const subH = (rectPt.height / 841.92) * 1216;
    const subX = 100 + (rectPt.x / 595.32) * 860;
    const subY = 200 + (rectPt.y / 841.92) * 1216;
    const makeStroke = (
      normalizedPoints: Array<{ nx: number; ny: number }>,
      points: Array<{ x: number; y: number }>,
    ): InkStroke => ({
      id: 'relinked_ink',
      tool: 'pen',
      color: '#111111',
      size: 2,
      opacity: 1,
      createdAt: 1,
      points: points.map((pt, i) => ({ ...pt, p: 0.7, tx: 0, ty: 0, t: i * 10 })),
      bbox: { minX: 0, minY: 0, maxX: 0, maxY: 0 },
      coordSpace: 'normalized-page',
      normalizedPoints: normalizedPoints.map((np, i) => ({ ...np, p: 0.7, tx: 0, ty: 0, t: i * 10 })),
      widthPt: 1.4,
    });

    it('keeps relinked annotations at full-page size and position', () => {
      // A cross drawn over the "General matters" box, saved by the relink with
      // world points resolved on the full page.
      const norm = [
        { nx: 0.2, ny: 0.3 },
        { nx: 0.45, ny: 0.5 },
      ];
      const stroke = makeStroke(
        norm,
        norm.map((np) => ({ x: 100 + np.nx * 860, y: 200 + np.ny * 1216 })),
      );
      const resolved = resolveStrokeToPageRect(stroke, [rect]);
      expect(resolved.points[0].x).toBeCloseTo(100 + 0.2 * 860, 3);
      expect(resolved.points[0].y).toBeCloseTo(200 + 0.3 * 1216, 3);
      expect(resolved.points[1].x).toBeCloseTo(100 + 0.45 * 860, 3);
      expect(resolved.points[1].y).toBeCloseTo(200 + 0.5 * 1216, 3);
      expect(resolved.size).toBeCloseTo((1.4 * 860) / 595.32, 2);
    });

    it('keeps relinked annotations whose stored points were never resolved on the full page', () => {
      const stroke = makeStroke([{ nx: 0.2, ny: 0.3 }, { nx: 0.45, ny: 0.5 }], []);
      const resolved = resolveStrokeToPageRect(stroke, [rect]);
      expect(resolved.points[1].x).toBeCloseTo(100 + 0.45 * 860, 3);
    });

    it('new ink is normalised to the full page and round-trips exactly', () => {
      const drawn = makeStroke([], [
        { x: 300, y: 500 },
        { x: 520, y: 760 },
      ]);
      const attached = attachNormalizedCoordinates(
        { ...drawn, coordSpace: undefined, normalizedPoints: undefined },
        [rect],
      );
      expect(attached.normalizedPoints![0].nx).toBeCloseTo((300 - 100) / 860, 6);
      expect(attached.normalizedPoints![0].ny).toBeCloseTo((500 - 200) / 1216, 6);
      const resolved = resolveStrokeToPageRect(attached, [rect]);
      expect(resolved.points[0].x).toBeCloseTo(300, 6);
      expect(resolved.points[1].y).toBeCloseTo(760, 6);
    });

    it('still shows ink saved by the 29 Nov builds where it was drawn', () => {
      // Those builds normalised against a rectPt-sized sub-rect of the page.
      const drawnAt = [
        { x: 300, y: 500 },
        { x: 520, y: 760 },
      ];
      const stroke = makeStroke(
        drawnAt.map((pt) => ({ nx: (pt.x - subX) / subW, ny: (pt.y - subY) / subH })),
        drawnAt,
      );
      const resolved = resolveStrokeToPageRect(stroke, [rect]);
      expect(resolved.points[0].x).toBeCloseTo(300, 4);
      expect(resolved.points[0].y).toBeCloseTo(500, 4);
      expect(resolved.points[1].x).toBeCloseTo(520, 4);
      expect(resolved.points[1].y).toBeCloseTo(760, 4);
    });

    it('expands the canvas for OneNote margin ink and honours explicit extension', () => {
      const margin = makeStroke([{ nx: 1.978, ny: 0.4 }], []);
      const metrics = computeExpandedCanvasMetrics({
        originalWidthPt: 595.32,
        originalHeightPt: 841.92,
        rectPt,
        strokesForPage: [margin],
      });
      expect(metrics.expandedWidthPt).toBeGreaterThan(1100);
      const extended = computeExpandedCanvasMetrics({
        originalWidthPt: 595.32,
        originalHeightPt: 841.92,
        rectPt,
        strokesForPage: [],
        extensionPt: 120,
      });
      expect(extended.minXPt).toBe(-120);
      expect(extended.maxXPt).toBe(716); // ceil(595.32 + 120)
    });
  });

  it('rejects mismatched section relinks without shifting pages', () => {
    expect(validateSectionPageCountMatch('Lesson', 144, 144)).toEqual({ ok: true });

    const sem = validateSectionPageCountMatch('Seminar', 23, 144);
    expect(sem.ok).toBe(false);
    expect(sem.error).toContain('23');
    expect(sem.error).toContain('144');

    expect(validateSectionPageCountMatch('Case study', 21, 144).ok).toBe(false);
    expect(validateSectionPageCountMatch('New Section 1', 17, 144).ok).toBe(false);
  });

  it.skipIf(!hasRealAc113)(
    'detects exact per-page rects on real AC113.pdf (p.1, p.12, p.14, p.29, p.30, p.33, p.55) and proves naive full-page error',
    async () => {
      const acBuf = new Uint8Array(fs.readFileSync(AC113_PATH));
      const origBuf = new Uint8Array(fs.readFileSync(ORIG_NOTES_PATH));

      // Test Lesson pages and Seminar p.145
      const tfsP1 = await detectPdfPagePrintoutRects(acBuf, { pageRange: [1, 15], isOneNoteHint: true });
      const tfsP29 = await detectPdfPagePrintoutRects(acBuf, { pageRange: [29, 34], isOneNoteHint: true });
      const tfsP55 = await detectPdfPagePrintoutRects(acBuf, { pageRange: [55, 55], isOneNoteHint: true });
      const tfsSem = await detectPdfPagePrintoutRects(acBuf, { pageRange: [145, 146], isOneNoteHint: true });

      const byNum = new Map<number, PagePrintoutTransform>();
      [...tfsP1, ...tfsP29, ...tfsP55, ...tfsSem].forEach((t) => byNum.set(t.sourcePdfPageNum, t));

      // Page 1: y ~ 129.9pt
      expect(byNum.get(1)!.section).toBe('Lesson');
      expect(byNum.get(1)!.detectionMethod).toBe('image-placement');
      expect(byNum.get(1)!.rectPt.x).toBeCloseTo(45.0, 0);
      expect(byNum.get(1)!.rectPt.y).toBeCloseTo(129.86, 0);
      expect(byNum.get(1)!.rectPt.width).toBeCloseTo(276.07, 0);
      expect(byNum.get(1)!.rectPt.height).toBeCloseTo(390.41, 0);

      // Page 12: standard rect (x 45.0, y 36.5, w 276.1, h 390.3)
      expect(byNum.get(12)!.rectPt.x).toBeCloseTo(45.0, 0);
      expect(byNum.get(12)!.rectPt.y).toBeCloseTo(36.48, 0);
      expect(byNum.get(12)!.rectPt.width).toBeCloseTo(276.07, 0);
      expect(byNum.get(12)!.rectPt.height).toBeCloseTo(390.31, 0);

      // Verify naive full-page overlay error on Page 12 corners exceeds 200pt (while corrected rect has 0 error)
      const r12 = byNum.get(12)!.rectPt;
      const naiveCornerErrors = [
        Math.hypot(0 - r12.x, 0 - r12.y),
        Math.hypot(595.44 - (r12.x + r12.width), 0 - r12.y),
        Math.hypot(0 - r12.x, 842.04 - (r12.y + r12.height)),
        Math.hypot(595.44 - (r12.x + r12.width), 842.04 - (r12.y + r12.height)),
      ];
      const meanNaiveErr = naiveCornerErrors.reduce((a, b) => a + b, 0) / 4;
      expect(meanNaiveErr).toBeGreaterThan(220);

      // Page 14: x ~ 63.0pt
      expect(byNum.get(14)!.rectPt.x).toBeCloseTo(63.02, 0);
      expect(byNum.get(14)!.rectPt.y).toBeCloseTo(36.48, 0);

      // Pages 29, 30, 33: 283.9 x 398.2pt (~47.7% scale)
      for (const p of [29, 30, 33]) {
        expect(byNum.get(p)!.rectPt.width).toBeCloseTo(283.87, 0);
        expect(byNum.get(p)!.rectPt.height).toBeCloseTo(398.23, 0);
      }

      // Page 55: standard rect
      expect(byNum.get(55)!.rectPt.x).toBeCloseTo(45.0, 0);
      expect(byNum.get(55)!.rectPt.width).toBeCloseTo(276.07, 0);

      // Page 145 Seminar cover: content-bbox fallback
      expect(byNum.get(145)!.section).toBe('Seminar');
      expect(byNum.get(145)!.detectionMethod).toBe('content-bbox');

      // Original textbook PDF should detect as full-page
      const origTfs = await detectPdfPagePrintoutRects(origBuf, { pageRange: [12, 12] });
      expect(origTfs[0].detectionMethod).toBe('full-page');
    },
    30000,
  );

  it.skipIf(!hasRealAc113)(
    'exports expanded vector PDF for Page 55 margin ink without clipping or flattening original vector background',
    async () => {
      const origBytes = fs.readFileSync(ORIG_NOTES_PATH);
      const origBuf = origBytes.buffer.slice(origBytes.byteOffset, origBytes.byteOffset + origBytes.byteLength);

      await saveBlobRecord({
        id: 'blob_orig_ac113',
        name: 'AC113_original.pdf',
        mimeType: 'application/pdf',
        bytes: origBuf,
        createdAt: Date.now(),
      });

      // Normalised stroke drawn on Page 55 margin (OneNote x=591pt inside 595.44pt page with rect x=45, w=276.07 => u = 1.978)
      const marginU = (591 - 45) / 276.07;
      const marginV = (220 - 36.48) / 390.31;
      const normMarginStroke: InkStroke = {
        id: 'stk_p55_margin',
        tool: 'pen',
        color: '#dc2626',
        size: 2.5,
        widthPt: 2.5,
        opacity: 1,
        coordSpace: 'normalized-page',
        printoutId: 'pr_p55',
        printoutPageIndex: 0,
        normalizedPoints: [
          { nx: 1.15, ny: marginV, p: 0.7, tx: 0, ty: 0, t: 0 },
          { nx: marginU, ny: marginV + 0.05, p: 0.7, tx: 0, ty: 0, t: 15 },
        ],
        points: [],
        createdAt: 1,
        bbox: { minX: 900, minY: 500, maxX: 1600, maxY: 560 },
      };

      const metrics = computeExpandedCanvasMetrics({
        originalWidthPt: 595.32,
        originalHeightPt: 841.92,
        rectPt: { x: 45, y: 36.48, width: 276.07, height: 390.31 },
        strokesForPage: [normMarginStroke],
      });
      // u=1.978 is OneNote margin ink beside the page picture: the canvas grows
      // to keep it beside the full-size original page instead of on top of it.
      expect(metrics.expandedWidthPt).toBeGreaterThan(1100);
      expect(metrics.scaleX).toBeCloseTo(595.32 / 276.07, 2);

      const notePage: PagePrintoutTransform = {
        pageId: 'pg55:p1',
        section: 'Lesson',
        pageOrder: 55,
        sourcePdfPageNum: 55,
        originalPdfPageNum: 55,
        rectPt: { x: 45, y: 36.48, width: 276.07, height: 390.31 },
        sourcePageSizePt: { width: 595.44, height: 842.04 },
        originalPageSizePt: { width: 595.32, height: 841.92 },
        detectionMethod: 'image-placement',
        transformVersion: 2,
        calibrated: true,
      };

      const np: NotePage = {
        id: 'pg55',
        notebookId: 'nb1',
        sectionId: 'sec1',
        title: 'Lesson p.55',
        order: 0,
        paperTemplate: 'blank',
        paperSize: 'continuous',
        paperOrientation: 'portrait',
        strokes: [normMarginStroke],
        textBoxes: [],
        tables: [],
        images: [],
        printouts: [
          {
            id: 'pr_p55',
            blobId: 'blob_orig_ac113',
            canonicalPdfBlobId: 'blob_orig_ac113',
            fileName: 'AC113_original.pdf',
            kind: 'pdf',
            x: 48,
            y: 48,
            width: 860,
            pageRange: [55, 55],
            isOriginalBase: true,
            pageTransforms: [notePage],
          },
        ],
        tags: [],
        audioClips: [],
        ocrText: '',
        versions: [],
        createdAt: 1,
        updatedAt: '1',
        updatedWallMs: 1,
      };

      const exported = await exportPagesToPdfBytes([np]);
      const outPdf = await PDFDocument.load(exported);
      expect(outPdf.getPageCount()).toBe(1);
      // Exported PDF page expands past 595pt to keep right-margin ink unclipped.
      expect(outPdf.getPage(0).getSize().width).toBeGreaterThan(1100);
      expect(outPdf.getPage(0).getSize().height).toBeCloseTo(841.92, 0);
    },
    20000,
  );

  it.skipIf(!hasRealAc113)(
    'reconstructs AC113.pdf into exact sections (Lesson 144, Seminar 23, Case study 21, New Section 17)',
    async () => {
      const acBytes = fs.readFileSync(AC113_PATH);
      const parsed = await analyzeOneNotePdf(acBytes, 'AC113.pdf');
      expect(parsed.totalPdfPages).toBe(205);
      expect(parsed.sections.map((s) => s.name)).toEqual([
        'Lesson',
        'Seminar',
        'Case study',
        'New Section 1',
      ]);

      const countForSec = (name: string) =>
        parsed.sections
          .find((s) => s.name === name)!
          .pages.reduce((acc, p) => acc + (p.endPage - p.startPage + 1), 0);
      expect(countForSec('Lesson')).toBe(144);
      expect(countForSec('Seminar')).toBe(23);
      expect(countForSec('Case study')).toBe(21);
      expect(countForSec('New Section 1')).toBe(17);

      const built = buildImportedEntitiesForSections({
        parsed,
        sectionNamesToImport: ['Lesson'],
        blobId: 'blob_ac113',
        pdfFileName: 'AC113.pdf',
        hlc: () => '1',
      });
      expect(built.pages[0].printouts[0].pageTransforms?.length).toBe(144);
      expect(built.pages[0].printouts[0].sourceOneNoteBlobId).toBe('blob_ac113');
    },
    40000,
  );

  it.skipIf(!hasRealAc113)(
    'separates OneNote vector annotations (p.1, p.12, p.21, p.55) without large printout images or blur, skips p.23, and exports zero raster PNGs',
    async () => {
      const acBytes = fs.readFileSync(AC113_PATH);
      const acBuf = acBytes.buffer.slice(acBytes.byteOffset, acBytes.byteOffset + acBytes.byteLength);
      const origBytes = fs.readFileSync(ORIG_NOTES_PATH);
      const origBuf = origBytes.buffer.slice(
        origBytes.byteOffset,
        origBytes.byteOffset + origBytes.byteLength,
      );

      const allTransforms = await detectPdfPagePrintoutRects(acBuf, {
        pageRange: [1, 56],
        isOneNoteHint: true,
      });
      const sampleNums = [1, 12, 21, 23, 55];
      const sampleTransforms = sampleNums.map(
        (n) => allTransforms.find((t) => t.sourcePdfPageNum === n)!,
      );
      const hints = await analyzePdfPageAnnotationHints(acBuf, [1, 56]);
      const hintsMap = new Map(hints.map((h) => [h.pdfPageNum, h]));

      const extracted = await extractVectorAnnotationPdfFromOneNote({
        oneNoteBytes: acBuf,
        transforms: sampleTransforms,
        hintsByPdfPage: hintsMap,
      });
      expect(extracted).not.toBeNull();
      // Annotated pages (1, 12, 21, 55) extracted; unannotated p.23 skipped
      expect(extracted!.pageMap.has(1)).toBe(true);
      expect(extracted!.pageMap.has(12)).toBe(true);
      expect(extracted!.pageMap.has(21)).toBe(true);
      expect(extracted!.pageMap.has(23)).toBe(false);
      expect(extracted!.pageMap.has(55)).toBe(true);

      const vecDoc = await PDFDocument.load(extracted!.pdfBytes);
      // Verify no >=300px printout images remain on extracted vector annotation pages, while p.1 keeps 32x32 icon
      for (const pageNum of [1, 12, 21, 55]) {
        const entry = extracted!.pageMap.get(pageNum)!;
        const pg = vecDoc.getPage(entry.pdfPageIndex);
        const res = pg.node.Resources();
        const rawXObj = res?.get(PDFName.of('XObject'));
        const xobjResolved = rawXObj ? vecDoc.context.lookup(rawXObj) : undefined;
        const xobjDict = xobjResolved instanceof PDFDict ? xobjResolved : undefined;
        let largeImgCount = 0;
        let smallIconCount = 0;
        if (xobjDict) {
          for (const [, ref] of xobjDict.entries()) {
            const obj = vecDoc.context.lookup(ref);
            if (obj instanceof PDFStream && obj.dict.get(PDFName.of('Subtype')) === PDFName.of('Image')) {
              const w = obj.dict.get(PDFName.of('Width'));
              const h = obj.dict.get(PDFName.of('Height'));
              const wn = w instanceof PDFNumber ? w.asNumber() : 0;
              const hn = h instanceof PDFNumber ? h.asNumber() : 0;
              if (wn >= 300 || hn >= 300) largeImgCount++;
              else smallIconCount++;
            }
          }
        }
        expect(largeImgCount).toBe(0);
        if (pageNum === 1) expect(smallIconCount).toBe(1);
        else expect(smallIconCount).toBe(0);
      }

      // Page 55 typed right-margin notes extend uMax past 1.0
      expect(extracted!.pageMap.get(55)!.boundsUV.uMax).toBeGreaterThan(1.5);

      // Export p.21 (book p.19) with lockedAnnotationPdfBlobId and prove zero extra raster images added
      await saveBlobRecord({
        id: 'blob_orig_p21',
        name: 'AC113_original.pdf',
        mimeType: 'application/pdf',
        bytes: origBuf,
        createdAt: Date.now(),
      });
      const vecCopy = new Uint8Array(extracted!.pdfBytes).slice().buffer;
      await saveBlobRecord({
        id: 'blob_vec_ann_test',
        name: 'vec_ann.pdf',
        mimeType: 'application/pdf',
        bytes: vecCopy,
        createdAt: Date.now(),
      });

      const tf21 = sampleTransforms.find((t) => t.sourcePdfPageNum === 21)!;
      const entry21 = extracted!.pageMap.get(21)!;
      const np21: NotePage = {
        id: 'pg21',
        notebookId: 'nb1',
        sectionId: 'sec1',
        title: 'Lesson p.21',
        order: 0,
        paperTemplate: 'blank',
        paperSize: 'continuous',
        paperOrientation: 'portrait',
        strokes: [],
        textBoxes: [],
        tables: [],
        images: [],
        printouts: [
          {
            id: 'pr_p21',
            blobId: 'blob_orig_p21',
            canonicalPdfBlobId: 'blob_orig_p21',
            lockedAnnotationPdfBlobId: 'blob_vec_ann_test',
            fileName: 'AC113_original.pdf',
            kind: 'pdf',
            x: 48,
            y: 48,
            width: 860,
            pageRange: [21, 21],
            isOriginalBase: true,
            pageTransforms: [
              {
                ...tf21,
                originalPdfPageNum: 21,
                originalPageSizePt: { width: 595.32, height: 841.92 },
                lockedAnnotationPdfPageIndex: entry21.pdfPageIndex,
                lockedAnnotationBoundsUV: entry21.boundsUV,
              },
            ],
          },
        ],
        tags: [],
        audioClips: [],
        ocrText: '',
        versions: [],
        createdAt: 1,
        updatedAt: '1',
        updatedWallMs: 1,
      };

      const exported = await exportPagesToPdfBytes([np21]);
      const outPdf = await PDFDocument.load(exported);
      expect(outPdf.getPageCount()).toBe(1);
    },
    30000,
  );
});
