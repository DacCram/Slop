import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import pdfWorkerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';
import type { PDFDocumentProxy, PDFPageProxy, RenderTask } from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { PagePrintoutTransform, PdfRectPt, SourceImageSpec } from '../data/types';
export type { SourceImageSpec };
import type { PrintoutDocument, PrintoutPageInfo } from './types';

const isVitestOrNode =
  typeof window === 'undefined' ||
  (typeof process !== 'undefined' && Boolean(process.env?.VITEST));

if (!isVitestOrNode) {
  pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
}

const activeRenderTasks = new WeakMap<HTMLCanvasElement, RenderTask>();

const MAX_CANVAS_DIM = 4096;
const MAX_CANVAS_AREA =
  typeof navigator !== 'undefined' && (navigator.maxTouchPoints ?? 0) > 1
    ? 8_000_000
    : 12_000_000;
const SECTION_FOOTER_RE = /^(.+?)\s+Page\s+(\d+)$/;

interface CachedPdfEntry {
  proxy: PDFDocumentProxy;
  lastUsed: number;
}

const pdfProxyCache = new Map<string, CachedPdfEntry>();
const MAX_PDF_PROXY_CACHE = 6;

function getOrCachePdfProxy(
  cacheKey: string | undefined,
  factory: () => Promise<PDFDocumentProxy>,
): { promise: Promise<PDFDocumentProxy>; isCached: boolean } {
  if (!cacheKey) {
    return { promise: factory(), isCached: false };
  }
  const existing = pdfProxyCache.get(cacheKey);
  if (existing) {
    existing.lastUsed = Date.now();
    pdfProxyCache.delete(cacheKey);
    pdfProxyCache.set(cacheKey, existing);
    return { promise: Promise.resolve(existing.proxy), isCached: true };
  }
  const promise = factory().then((proxy) => {
    pdfProxyCache.set(cacheKey, { proxy, lastUsed: Date.now() });
    while (pdfProxyCache.size > MAX_PDF_PROXY_CACHE) {
      const oldestKey = pdfProxyCache.keys().next().value;
      if (oldestKey === undefined) break;
      const evicted = pdfProxyCache.get(oldestKey);
      pdfProxyCache.delete(oldestKey);
      void evicted?.proxy.cleanup().catch(() => {});
    }
    return proxy;
  });
  return { promise, isCached: true };
}

export function normalizePdfPageSize(
  rawWidth: number,
  rawHeight: number,
): { width: number; height: number; logicalScale: number } {
  const targetWidth = rawWidth >= rawHeight ? 960 : 794;
  const logicalScale = targetWidth / Math.max(1, rawWidth);
  return {
    width: Math.round(rawWidth * logicalScale),
    height: Math.round(rawHeight * logicalScale),
    logicalScale,
  };
}

type Matrix6 = [number, number, number, number, number, number];

function multiplyMatrices(m1: Matrix6, m2: Matrix6): Matrix6 {
  return [
    m1[0] * m2[0] + m1[2] * m2[1],
    m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3],
    m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
    m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
  ];
}

function roundPt(n: number): number {
  return Math.round(n * 100) / 100;
}

function rectFromCtmUnitSquare(ctm: Matrix6, rawHeightPt: number): PdfRectPt {
  const xs = [ctm[4], ctm[0] + ctm[4], ctm[2] + ctm[4], ctm[0] + ctm[2] + ctm[4]];
  const ys = [ctm[5], ctm[1] + ctm[5], ctm[3] + ctm[5], ctm[1] + ctm[3] + ctm[5]];
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  return {
    x: roundPt(minX),
    y: roundPt(rawHeightPt - maxY),
    width: roundPt(Math.max(0, maxX - minX)),
    height: roundPt(Math.max(0, maxY - minY)),
  };
}

function transformBoxTopDown(box: ArrayLike<number>, ctm: Matrix6, rawHeightPt: number): PdfRectPt {
  const [bx0, by0, bx1, by1] = [box[0], box[1], box[2], box[3]];
  const corners = [
    [ctm[0] * bx0 + ctm[2] * by0 + ctm[4], ctm[1] * bx0 + ctm[3] * by0 + ctm[5]],
    [ctm[0] * bx1 + ctm[2] * by0 + ctm[4], ctm[1] * bx1 + ctm[3] * by0 + ctm[5]],
    [ctm[0] * bx0 + ctm[2] * by1 + ctm[4], ctm[1] * bx0 + ctm[3] * by1 + ctm[5]],
    [ctm[0] * bx1 + ctm[2] * by1 + ctm[4], ctm[1] * bx1 + ctm[3] * by1 + ctm[5]],
  ];
  const xs = corners.map((c) => c[0]);
  const ys = corners.map((c) => c[1]);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  return {
    x: roundPt(minX),
    y: roundPt(rawHeightPt - maxY),
    width: roundPt(Math.max(0, maxX - minX)),
    height: roundPt(Math.max(0, maxY - minY)),
  };
}

function unionRects(rects: readonly PdfRectPt[]): PdfRectPt | null {
  if (rects.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const r of rects) {
    if (r.width <= 0 && r.height <= 0) continue;
    minX = Math.min(minX, r.x);
    minY = Math.min(minY, r.y);
    maxX = Math.max(maxX, r.x + r.width);
    maxY = Math.max(maxY, r.y + r.height);
  }
  if (!Number.isFinite(minX) || maxX <= minX || maxY <= minY) return null;
  return {
    x: roundPt(minX),
    y: roundPt(minY),
    width: roundPt(maxX - minX),
    height: roundPt(maxY - minY),
  };
}

interface ImageObjLike {
  width?: number;
  height?: number;
}

function resolvePageImageObj(page: PDFPageProxy, objId: string): Promise<ImageObjLike | null> {
  try {
    if (page.objs.has(objId)) {
      return Promise.resolve(page.objs.get(objId) as ImageObjLike);
    }
    if (page.commonObjs.has(objId)) {
      return Promise.resolve(page.commonObjs.get(objId) as ImageObjLike);
    }
  } catch {
    // fallback to callback
  }

  return new Promise((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve(null);
      }
    }, 35);

    try {
      page.objs.get(objId, (obj: unknown) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve((obj as ImageObjLike) ?? null);
        }
      });
    } catch {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        resolve(null);
      }
    }
  });
}

interface AnalyzedPageGeometry {
  spec: SourceImageSpec & { coveredRatio: number };
  placedImages: PdfRectPt[];
  nonClipPathRects: PdfRectPt[];
  annotationContentRects: PdfRectPt[];
  complexPathCount: number;
  footerSection?: string;
  nonFooterTextCount: number;
  nonFooterCharsInsideRect: (r: PdfRectPt) => number;
  textContentBBox: PdfRectPt | null;
}

async function analyzePageGeometry(
  page: PDFPageProxy,
  pageIndex: number,
  rawWidthPt: number,
  rawHeightPt: number,
  resolveImages: boolean,
): Promise<AnalyzedPageGeometry> {
  let maxArea = 0;
  let maxDrawnArea = 0;
  let bestWidthPx = 0;
  let bestHeightPx = 0;
  let bestPpiX = 0;
  let bestPpiY = 0;
  let bestCoveredRatio = 0;
  let bestRectPt: PdfRectPt | undefined;

  const placedImages: PdfRectPt[] = [];
  const nonClipPathRects: PdfRectPt[] = [];
  const annotationContentRects: PdfRectPt[] = [];
  let complexPathCount = 0;
  let footerSection: string | undefined;
  let nonFooterTextCount = 0;
  const nonFooterTextItems: Array<{ x: number; y: number; w: number; h: number; len: number }> = [];

  try {
    const [ops, textContent] = await Promise.all([page.getOperatorList(), page.getTextContent()]);
    const { OPS } = pdfjsLib;
    const stack: Matrix6[] = [];
    let ctm: Matrix6 = [1, 0, 0, 1, 0, 0];

    for (const item of textContent.items) {
      if (!('str' in item) || !item.str.trim()) continue;
      const tr = item.transform as number[] | undefined;
      const x = tr ? Number(tr[4]) || 0 : 0;
      const yBottom = tr ? Number(tr[5]) || 0 : 0;
      const yTop = rawHeightPt - yBottom;
      const s = item.str.trim();

      if (yBottom < 36) {
        const fm = s.match(SECTION_FOOTER_RE);
        if (fm) {
          footerSection = fm[1].trim();
        }
      } else {
        nonFooterTextCount++;
        const w = Math.max(4, Number(item.width) || s.length * 5);
        const h = Math.max(6, Number(item.height) || 10);
        const trRect = { x, y: Math.max(0, yTop - h), width: w, height: h };
        nonFooterTextItems.push({ x, y: trRect.y, w, h, len: s.length });
        annotationContentRects.push(trRect);
      }
    }

    const formStack: Matrix6[] = [];
    for (let i = 0; i < ops.fnArray.length; i++) {
      const fn = ops.fnArray[i];
      const args = ops.argsArray[i];

      if (fn === OPS.save) {
        stack.push([...ctm]);
      } else if (fn === OPS.restore) {
        ctm = stack.pop() ?? [1, 0, 0, 1, 0, 0];
      } else if (fn === OPS.transform && Array.isArray(args) && args.length >= 6) {
        ctm = multiplyMatrices(ctm, [
          Number(args[0]) || 0,
          Number(args[1]) || 0,
          Number(args[2]) || 0,
          Number(args[3]) || 0,
          Number(args[4]) || 0,
          Number(args[5]) || 0,
        ]);
      } else if (fn === OPS.paintFormXObjectBegin) {
        formStack.push([...ctm]);
        if (Array.isArray(args?.[0]) && args[0].length >= 6) {
          ctm = multiplyMatrices(ctm, args[0] as Matrix6);
        }
      } else if (fn === OPS.paintFormXObjectEnd) {
        ctm = formStack.pop() ?? ctm;
      } else if (fn === OPS.constructPath && Array.isArray(args)) {
        const paintOp = Number(args[0]);
        const dataArr = args[1]?.[0] as ArrayLike<number> | undefined;
        const box = args[2] as ArrayLike<number> | undefined;
        // Skip pure clipping paths (OPS.clip = 28, OPS.eoClip = 29, OPS.endPath = 27)
        if (paintOp !== OPS.clip && paintOp !== OPS.eoClip && paintOp !== OPS.endPath) {
          if (dataArr && dataArr.length > 15) {
            complexPathCount++;
          }
          if (box && box.length >= 4) {
            const pRect = transformBoxTopDown(box, ctm, rawHeightPt);
            const coversWholePage =
              pRect.width >= rawWidthPt * 0.92 && pRect.height >= rawHeightPt * 0.92;
            const isFooterRule = pRect.y > rawHeightPt - 28 && pRect.height < 4;
            if (!coversWholePage && !isFooterRule) {
              if (pRect.width >= 6 || pRect.height >= 6) {
                nonClipPathRects.push(pRect);
              }
              if (pRect.width >= 0.5 || pRect.height >= 0.5) {
                annotationContentRects.push(pRect);
              }
            }
          }
        }
      } else if (
        fn === OPS.paintImageXObject ||
        fn === OPS.paintInlineImageXObject ||
        fn === OPS.paintImageXObjectRepeat
      ) {
        const rectPt = rectFromCtmUnitSquare(ctm, rawHeightPt);
        if (rectPt.width >= 4 && rectPt.height >= 4) {
          placedImages.push(rectPt);
        }
        if (
          rectPt.width >= 4 &&
          rectPt.height >= 4 &&
          rectPt.width < 100 &&
          rectPt.height < 100 &&
          rectPt.y < rawHeightPt - 28
        ) {
          annotationContentRects.push(rectPt);
        }
        const drawnW = rectPt.width;
        const drawnH = rectPt.height;
        const drawnArea = drawnW * drawnH;
        const pageAreaPt = Math.max(1, rawWidthPt * rawHeightPt);

        let imgW = 0;
        let imgH = 0;
        if (fn === OPS.paintInlineImageXObject && args?.[0] && typeof args[0] === 'object') {
          const inlineImg = args[0] as ImageObjLike;
          imgW = Number(inlineImg.width ?? 0);
          imgH = Number(inlineImg.height ?? 0);
        } else if (resolveImages && typeof args?.[0] === 'string') {
          const obj = await resolvePageImageObj(page, args[0]);
          if (obj) {
            imgW = Number(obj.width ?? 0);
            imgH = Number(obj.height ?? 0);
          }
        }

        if (imgW > 0 && imgH > 0) {
          const area = imgW * imgH;
          if (area > maxArea) {
            maxArea = area;
            bestWidthPx = Math.round(imgW);
            bestHeightPx = Math.round(imgH);
            const effW = drawnW > 1 ? drawnW : rawWidthPt;
            const effH = drawnH > 1 ? drawnH : rawHeightPt;
            bestPpiX = effW > 0 ? Math.round((imgW / effW) * 72) : 0;
            bestPpiY = effH > 0 ? Math.round((imgH / effH) * 72) : 0;
            bestCoveredRatio = (effW * effH) / pageAreaPt;
            bestRectPt = rectPt;
          }
        } else if (drawnArea > maxDrawnArea && maxArea === 0) {
          maxDrawnArea = drawnArea;
          bestCoveredRatio = drawnArea / pageAreaPt;
          bestRectPt = rectPt;
        }
      }
    }
  } catch {
    // ignore operatorList failures on malformed PDFs
  }

  const textRects: PdfRectPt[] = nonFooterTextItems.map((it) => ({
    x: it.x,
    y: it.y,
    width: it.w,
    height: it.h,
  }));

  return {
    spec: {
      pageIndex,
      widthPx: bestWidthPx,
      heightPx: bestHeightPx,
      ppiX: bestPpiX,
      ppiY: bestPpiY,
      rectPt: bestRectPt,
      coveredRatio: bestCoveredRatio,
    },
    placedImages,
    nonClipPathRects,
    annotationContentRects,
    complexPathCount,
    footerSection,
    nonFooterTextCount,
    textContentBBox: unionRects(textRects),
    nonFooterCharsInsideRect: (r: PdfRectPt) => {
      let chars = 0;
      for (const it of nonFooterTextItems) {
        const cx = it.x + it.w * 0.5;
        const cy = it.y + it.h * 0.5;
        if (cx >= r.x && cx <= r.x + r.width && cy >= r.y && cy <= r.y + r.height) {
          chars += it.len;
        }
      }
      return chars;
    },
  };
}

function selectDetectedPrintoutRect(
  geo: AnalyzedPageGeometry,
  rawWidthPt: number,
  rawHeightPt: number,
  isOneNoteDoc: boolean,
): { rectPt: PdfRectPt; method: 'image-placement' | 'content-bbox' | 'full-page' } {
  const pageArea = Math.max(1, rawWidthPt * rawHeightPt);

  if (isOneNoteDoc) {
    // Primary: largest placed printout image >= 100x100pt (ignores 14.9x14.9pt / 23.9x24pt icons)
    const largeImgs = geo.placedImages.filter((r) => r.width >= 100 && r.height >= 100);
    if (largeImgs.length > 0) {
      const largest = largeImgs.reduce((best, cur) =>
        cur.width * cur.height > best.width * best.height ? cur : best,
      );
      return { rectPt: largest, method: 'image-placement' };
    }

    // Fallback: union of non-footer vector content, small icons, and text
    const fallbackRect = unionRects([
      ...geo.nonClipPathRects,
      ...geo.placedImages.filter((r) => r.width >= 8 && r.height >= 8),
      ...(geo.textContentBBox ? [geo.textContentBBox] : []),
    ]);
    if (fallbackRect && fallbackRect.width >= 40 && fallbackRect.height >= 40) {
      const clampedX = Math.max(0, fallbackRect.x);
      const clampedY = Math.max(0, fallbackRect.y);
      return {
        rectPt: {
          x: roundPt(clampedX),
          y: roundPt(clampedY),
          width: roundPt(Math.min(rawWidthPt - clampedX, fallbackRect.width)),
          height: roundPt(Math.min(rawHeightPt - clampedY, fallbackRect.height)),
        },
        method: 'content-bbox',
      };
    }

    return {
      rectPt: { x: 0, y: 0, width: roundPt(rawWidthPt), height: roundPt(rawHeightPt) },
      method: 'full-page',
    };
  }

  // Non-OneNote PDFs: only detect a sub-page printout rect if there is a single page-proportioned
  // bitmap printout image with minimal vector text inside it (so native textbooks stay full-page).
  const pageShapedImgs = geo.placedImages.filter((r) => {
    const ar = r.width / Math.max(1, r.height);
    const cov = (r.width * r.height) / pageArea;
    return r.width >= 160 && r.height >= 200 && ar >= 0.55 && ar <= 1.85 && cov < 0.94;
  });
  if (pageShapedImgs.length === 1) {
    const candidate = pageShapedImgs[0];
    const charsInside = geo.nonFooterCharsInsideRect(candidate);
    const charsOnPage = geo.nonFooterCharsInsideRect({
      x: 0,
      y: 0,
      width: rawWidthPt,
      height: rawHeightPt,
    });
    // A slide or handout that places a picture beside its own text (e.g. a
    // "Homework" panel next to a photo) is a document page, not a scanned
    // printout. Cropping to the picture would squeeze the whole page into the
    // picture's box and cut off the right-edge text, so keep it full-page.
    const charsOutside = Math.max(0, charsOnPage - charsInside);
    if (charsInside < 20 && charsOutside < 20) {
      return { rectPt: candidate, method: 'image-placement' };
    }
  }

  return {
    rectPt: { x: 0, y: 0, width: roundPt(rawWidthPt), height: roundPt(rawHeightPt) },
    method: 'full-page',
  };
}

/**
 * Inspects embedded raster images on every PDF page using pdfjs-dist operatorList & objs,
 * returning each page's dominant embedded image dimensions, effective PPI, and placement rect.
 */
export async function inspectPdfPageImages(
  buffer: ArrayBuffer | Uint8Array,
): Promise<SourceImageSpec[]> {
  const bytes = buffer instanceof Uint8Array ? buffer.slice() : new Uint8Array(buffer).slice();
  const loadingTask = pdfjsLib.getDocument({ data: bytes, useSystemFonts: true });
  const pdf = await loadingTask.promise;

  try {
    const specs: SourceImageSpec[] = [];
    for (let p = 1; p <= pdf.numPages; p++) {
      const page = await pdf.getPage(p);
      const vp = page.getViewport({ scale: 1 });
      const geo = await analyzePageGeometry(page, p - 1, vp.width, vp.height, true);
      specs.push({
        pageIndex: geo.spec.pageIndex,
        widthPx: geo.spec.widthPx,
        heightPx: geo.spec.heightPx,
        ppiX: geo.spec.ppiX,
        ppiY: geo.spec.ppiY,
        rectPt: geo.spec.rectPt,
      });
    }
    return specs;
  } finally {
    await pdf.cleanup();
  }
}

/**
 * Detects per-page printout placement rects (`rectPt` in top-down PDF points), section names,
 * per-section page ordering, and transform metadata for an imported PDF (e.g., OneNote export).
 */
export async function detectPdfPagePrintoutRects(
  buffer: ArrayBuffer | Uint8Array,
  opts?: {
    pageRange?: [number, number];
    sectionName?: string;
    printoutId?: string;
    isOneNoteHint?: boolean;
  },
): Promise<PagePrintoutTransform[]> {
  const bytes = buffer instanceof Uint8Array ? buffer.slice() : new Uint8Array(buffer).slice();
  const loadingTask = pdfjsLib.getDocument({ data: bytes, useSystemFonts: true });
  const pdf = await loadingTask.promise;

  try {
    const startPage = opts?.pageRange
      ? Math.max(1, Math.min(pdf.numPages, opts.pageRange[0]))
      : 1;
    const endPage = opts?.pageRange
      ? Math.max(startPage, Math.min(pdf.numPages, opts.pageRange[1]))
      : pdf.numPages;

    const sectionCounters = new Map<string, number>();
    let lastSection = opts?.sectionName ?? 'Imported';
    const results: PagePrintoutTransform[] = [];

    for (let pdfPageNum = startPage; pdfPageNum <= endPage; pdfPageNum++) {
      const page = await pdf.getPage(pdfPageNum);
      const vp = page.getViewport({ scale: 1 });
      const geo = await analyzePageGeometry(page, pdfPageNum - 1, vp.width, vp.height, false);
      const isOneNotePage = Boolean(opts?.isOneNoteHint || geo.footerSection);
      const section = geo.footerSection || opts?.sectionName || lastSection;
      lastSection = section;

      const pageOrder = (sectionCounters.get(section) ?? 0) + 1;
      sectionCounters.set(section, pageOrder);

      const { rectPt, method } = selectDetectedPrintoutRect(
        geo,
        vp.width,
        vp.height,
        isOneNotePage,
      );

      results.push({
        pageId: `${opts?.printoutId ?? 'pdf'}_p${pdfPageNum}`,
        section,
        pageOrder,
        sourcePdfPageNum: pdfPageNum,
        rectPt,
        sourcePageSizePt: { width: roundPt(vp.width), height: roundPt(vp.height) },
        originalPageSizePt: { width: roundPt(vp.width), height: roundPt(vp.height) },
        detectionMethod: method,
        transformVersion: 1,
      });
    }

    return results;
  } finally {
    await pdf.cleanup();
  }
}

function isPrintoutBorderRect(b: PdfRectPt, rectPt: PdfRectPt): boolean {
  if (Math.min(b.width, b.height) > 2.5) return false;
  const tol = 3.2;
  const rx1 = rectPt.x + rectPt.width;
  const ry1 = rectPt.y + rectPt.height;
  const nearLeft = Math.abs(b.x - rectPt.x) <= tol && b.width <= 2.5 && b.height >= rectPt.height * 0.6;
  const nearRight = Math.abs(b.x - rx1) <= tol && b.width <= 2.5 && b.height >= rectPt.height * 0.6;
  const nearTop = Math.abs(b.y - rectPt.y) <= tol && b.height <= 2.5 && b.width >= rectPt.width * 0.6;
  const nearBottom = Math.abs(b.y - ry1) <= tol && b.height <= 2.5 && b.width >= rectPt.width * 0.6;
  return nearLeft || nearRight || nearTop || nearBottom;
}

export interface PdfPageAnnotationHint {
  pdfPageNum: number;
  hasVectorInk: boolean;
  hasNonFooterText: boolean;
  rectPt: PdfRectPt;
  annotationBBoxPt: PdfRectPt | null;
}

/**
 * Fast inspection pass returning which pages in a PDF slice carry flattened OneNote vector ink
 * paths or non-footer margin text, along with each page's detected printout rect and tight
 * annotation bounding box (excluding printout border rules and footer).
 */
export async function analyzePdfPageAnnotationHints(
  buffer: ArrayBuffer | Uint8Array,
  pageRange?: [number, number],
): Promise<PdfPageAnnotationHint[]> {
  const bytes = buffer instanceof Uint8Array ? buffer.slice() : new Uint8Array(buffer).slice();
  const loadingTask = pdfjsLib.getDocument({ data: bytes, useSystemFonts: true });
  const pdf = await loadingTask.promise;

  try {
    const startPage = pageRange ? Math.max(1, Math.min(pdf.numPages, pageRange[0])) : 1;
    const endPage = pageRange ? Math.max(startPage, Math.min(pdf.numPages, pageRange[1])) : pdf.numPages;
    const out: PdfPageAnnotationHint[] = [];

    for (let p = startPage; p <= endPage; p++) {
      const page = await pdf.getPage(p);
      const vp = page.getViewport({ scale: 1 });
      const geo = await analyzePageGeometry(page, p - 1, vp.width, vp.height, false);
      const { rectPt } = selectDetectedPrintoutRect(geo, vp.width, vp.height, true);
      const filtered = geo.annotationContentRects.filter((r) => !isPrintoutBorderRect(r, rectPt));
      out.push({
        pdfPageNum: p,
        hasVectorInk: geo.complexPathCount > 0,
        hasNonFooterText: geo.nonFooterTextCount > 0,
        rectPt,
        annotationBBoxPt: unionRects(filtered),
      });
    }
    return out;
  } finally {
    await pdf.cleanup();
  }
}

export async function loadPdfFromBuffer(
  buffer: ArrayBuffer | Uint8Array,
  name: string,
  pageRange?: [number, number],
  options?: {
    cacheKey?: string;
    knownTransforms?: PagePrintoutTransform[];
    fast?: boolean;
  },
): Promise<PrintoutDocument> {
  const isFastLoad = Boolean(options?.fast);
  const workerCacheKey = options?.cacheKey ?? `pdf:${name}:${buffer.byteLength}`;

  const { promise: pdfPromise, isCached: isSharedProxy } = getOrCachePdfProxy(
    options?.cacheKey,
    () => {
      const bytes = buffer instanceof Uint8Array ? buffer.slice() : new Uint8Array(buffer).slice();
      return pdfjsLib.getDocument({ data: bytes, useSystemFonts: true }).promise;
    },
  );
  const pdf: PDFDocumentProxy = await pdfPromise;

  const startPage = pageRange ? Math.max(1, Math.min(pdf.numPages, pageRange[0])) : 1;
  const endPage = pageRange ? Math.max(startPage, Math.min(pdf.numPages, pageRange[1])) : pdf.numPages;

  const pageSizes: Array<
    PrintoutPageInfo & {
      logicalScale: number;
      pdfPageNum: number;
      inspectedImageOnly?: boolean;
    }
  > = [];
  const MAX_CACHED_PAGES = 10;
  const pageCache = new Map<number, PDFPageProxy>();

  const getPageLru = async (localIdx: number, pdfPageNum: number): Promise<PDFPageProxy> => {
    const existing = pageCache.get(localIdx);
    if (existing) {
      pageCache.delete(localIdx);
      pageCache.set(localIdx, existing);
      return existing;
    }
    const page = await pdf.getPage(pdfPageNum);
    pageCache.set(localIdx, page);
    while (pageCache.size > MAX_CACHED_PAGES) {
      const oldest = pageCache.entries().next();
      if (oldest.done) break;
      const [oldIdx, oldPage] = oldest.value;
      pageCache.delete(oldIdx);
      try {
        oldPage.cleanup();
      } catch {
        // ignore
      }
    }
    return page;
  };

  const tfBySourcePage = new Map<number, PagePrintoutTransform>();
  if (options?.knownTransforms) {
    for (const tf of options.knownTransforms) {
      if (tf.sourcePdfPageNum) {
        tfBySourcePage.set(tf.sourcePdfPageNum, tf);
      }
    }
  }

  const totalRangePages = endPage - startPage + 1;
  const hasAllKnownTransforms =
    options?.knownTransforms &&
    options.knownTransforms.length >= totalRangePages &&
    Array.from({ length: totalRangePages }, (_, idx) => startPage + idx).every((pNum) => {
      const tf = tfBySourcePage.get(pNum);
      const sz = tf?.sourcePageSizePt ?? tf?.originalPageSizePt;
      return Boolean(sz && sz.width > 0 && sz.height > 0);
    });

  if (hasAllKnownTransforms) {
    for (let pdfPageNum = startPage; pdfPageNum <= endPage; pdfPageNum++) {
      const localIdx = pdfPageNum - startPage;
      const tf = tfBySourcePage.get(pdfPageNum)!;
      const sz = tf.sourcePageSizePt ?? tf.originalPageSizePt;
      const norm = normalizePdfPageSize(sz.width, sz.height);
      pageSizes.push({
        index: localIdx,
        pdfPageNum,
        width: norm.width,
        height: norm.height,
        logicalScale: norm.logicalScale,
        label: `Page ${localIdx + 1}`,
        rawWidthPt: sz.width,
        rawHeightPt: sz.height,
        detectedPrintoutRectPt: tf.rectPt,
        detectedRectMethod: tf.detectionMethod === 'manual' ? 'content-bbox' : tf.detectionMethod,
        inspectedImageOnly: false,
      });
    }
  } else if (isFastLoad) {
    // Fast mount: sample only the first page in range (<10ms) instead of 144+ sequential IPC scans
    const firstPage = await pdf.getPage(startPage);
    const firstVp = firstPage.getViewport({ scale: 1 });
    try {
      firstPage.cleanup();
    } catch {
      // ignore
    }
    const defaultNorm = normalizePdfPageSize(firstVp.width, firstVp.height);
    for (let pdfPageNum = startPage; pdfPageNum <= endPage; pdfPageNum++) {
      const localIdx = pdfPageNum - startPage;
      const tf = tfBySourcePage.get(pdfPageNum);
      const sz = tf?.sourcePageSizePt ?? tf?.originalPageSizePt;
      const norm = sz && sz.width > 0 && sz.height > 0 ? normalizePdfPageSize(sz.width, sz.height) : defaultNorm;
      pageSizes.push({
        index: localIdx,
        pdfPageNum,
        width: norm.width,
        height: norm.height,
        logicalScale: norm.logicalScale,
        label: `Page ${localIdx + 1}`,
        rawWidthPt: sz?.width ?? firstVp.width,
        rawHeightPt: sz?.height ?? firstVp.height,
        detectedPrintoutRectPt: tf?.rectPt,
        detectedRectMethod: tf?.detectionMethod === 'manual' ? 'content-bbox' : tf?.detectionMethod,
        inspectedImageOnly: false,
      });
    }
  } else {
    const BATCH_SIZE = 8;
    const skipEagerAnalysis = Boolean(options?.fast);
    for (let batchStart = startPage; batchStart <= endPage; batchStart += BATCH_SIZE) {
      const batchEnd = Math.min(endPage, batchStart + BATCH_SIZE - 1);
      const batchPromises: Promise<void>[] = [];
      for (let pdfPageNum = batchStart; pdfPageNum <= batchEnd; pdfPageNum++) {
        const localIdx = pdfPageNum - startPage;
        batchPromises.push(
          pdf.getPage(pdfPageNum).then(async (page) => {
            const vp = page.getViewport({ scale: 1 });
            const norm = normalizePdfPageSize(vp.width, vp.height);
            const tf = tfBySourcePage.get(pdfPageNum);

            let nativeImageWidth: number | undefined;
            let nativeImageHeight: number | undefined;
            let isImageOnly = false;
            let detectedPrintoutRectPt: PdfRectPt | undefined = tf?.rectPt;
            let detectedRectMethod: 'image-placement' | 'content-bbox' | 'full-page' | undefined =
              tf?.detectionMethod === 'manual' ? 'content-bbox' : tf?.detectionMethod;

            if (!skipEagerAnalysis) {
              try {
                const geo = await analyzePageGeometry(page, localIdx, vp.width, vp.height, true);
                if (geo.spec.widthPx > 0 && geo.spec.heightPx > 0) {
                  nativeImageWidth = geo.spec.widthPx;
                  nativeImageHeight = geo.spec.heightPx;
                }
                if (
                  geo.spec.widthPx >= 300 &&
                  geo.spec.heightPx >= 300 &&
                  (geo.spec.coveredRatio >= 0.45 || geo.nonFooterTextCount < 5) &&
                  geo.nonFooterTextCount < 15
                ) {
                  isImageOnly = true;
                }
                if (!detectedPrintoutRectPt) {
                  const det = selectDetectedPrintoutRect(
                    geo,
                    vp.width,
                    vp.height,
                    Boolean(geo.footerSection || /OneNote/i.test(name)),
                  );
                  detectedPrintoutRectPt = det.rectPt;
                  detectedRectMethod = det.method;
                }
              } catch {
                // ignore image/text inspection error
              }
            }

            // Immediately release PDFPageProxy resources during dimension scan so 100+ page PDFs don't bloat memory
            try {
              page.cleanup();
            } catch {
              // ignore
            }

            pageSizes[localIdx] = {
              index: localIdx,
              pdfPageNum,
              width: norm.width,
              height: norm.height,
              logicalScale: norm.logicalScale,
              label: `Page ${localIdx + 1}`,
              rawWidthPt: vp.width,
              rawHeightPt: vp.height,
              nativeImageWidth,
              nativeImageHeight,
              isImageOnly,
              detectedPrintoutRectPt,
              detectedRectMethod,
              inspectedImageOnly: !skipEagerAnalysis,
            };
          }),
        );
      }
      await Promise.all(batchPromises);
    }
  }

  const computeTargetPixels = (
    info: (typeof pageSizes)[number],
    backingScale: number,
  ): { pixelW: number; pixelH: number; rawW: number; rawH: number } => {
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 2;
    let targetScale = Math.max(2, dpr, backingScale);

    if (info.isImageOnly && info.nativeImageWidth && info.nativeImageHeight) {
      const nativeScaleX = info.nativeImageWidth / Math.max(1, info.width);
      const nativeScaleY = info.nativeImageHeight / Math.max(1, info.height);
      targetScale = Math.max(targetScale, nativeScaleX, nativeScaleY);
    }

    const rawW = info.rawWidthPt ?? info.width;
    const rawH = info.rawHeightPt ?? info.height;
    let pixelW = Math.max(1, Math.round(rawW * info.logicalScale * targetScale));
    let pixelH = Math.max(1, Math.round(rawH * info.logicalScale * targetScale));

    const dimCap = Math.min(MAX_CANVAS_DIM / pixelW, MAX_CANVAS_DIM / pixelH, 1);
    const area = pixelW * pixelH;
    const areaCap = area > MAX_CANVAS_AREA ? Math.sqrt(MAX_CANVAS_AREA / area) : 1;
    const cap = Math.min(dimCap, areaCap);

    if (cap < 1) {
      pixelW = Math.max(1, Math.round(pixelW * cap));
      pixelH = Math.max(1, Math.round(pixelH * cap));
    }
    return { pixelW, pixelH, rawW, rawH };
  };

  return {
    id: `pdf:${name}:${startPage}-${endPage}`,
    cacheKey: workerCacheKey,
    name,
    kind: 'pdf',
    pageCount: pageSizes.length,
    getPageInfo(index: number): PrintoutPageInfo {
      const clamped = Math.max(0, Math.min(pageSizes.length - 1, index));
      const info = pageSizes[clamped];
      return {
        index: info.index,
        width: info.width,
        height: info.height,
        label: info.label,
        rawWidthPt: info.rawWidthPt,
        rawHeightPt: info.rawHeightPt,
        nativeImageWidth: info.nativeImageWidth,
        nativeImageHeight: info.nativeImageHeight,
        isImageOnly: info.isImageOnly,
        detectedPrintoutRectPt: info.detectedPrintoutRectPt,
        detectedRectMethod: info.detectedRectMethod,
      };
    },
    releasePage(index: number): void {
      const clamped = Math.max(0, Math.min(pageSizes.length - 1, index));
      const cached = pageCache.get(clamped);
      if (cached) {
        pageCache.delete(clamped);
        try {
          cached.cleanup();
        } catch {
          // ignore
        }
      }
    },
    async renderTile(
      index: number,
      targetFullW: number,
      targetFullH: number,
      clipRect?: { x: number; y: number; width: number; height: number },
      renderOpts?: { darkPaper?: boolean; transparentBackground?: boolean },
    ) {
      if (typeof document === 'undefined') return null;
      const clamped = Math.max(0, Math.min(pageSizes.length - 1, index));
      const info = pageSizes[clamped];

      let fullW = Math.max(1, Math.round(targetFullW));
      let fullH = Math.max(1, Math.round(targetFullH));
      const dimCap = Math.min(MAX_CANVAS_DIM / fullW, MAX_CANVAS_DIM / fullH, 1);
      const areaCap = fullW * fullH > MAX_CANVAS_AREA ? Math.sqrt(MAX_CANVAS_AREA / (fullW * fullH)) : 1;
      const cap = Math.min(dimCap, areaCap);
      if (cap < 1 && !clipRect) {
        fullW = Math.max(1, Math.round(fullW * cap));
        fullH = Math.max(1, Math.round(fullH * cap));
      }

      const targetW = clipRect ? Math.max(1, Math.round(clipRect.width)) : fullW;
      const targetH = clipRect ? Math.max(1, Math.round(clipRect.height)) : fullH;
      const offscreen = document.createElement('canvas');
      offscreen.width = targetW;
      offscreen.height = targetH;
      const offCtx = offscreen.getContext('2d');
      if (!offCtx) return null;

      if (renderOpts?.transparentBackground) {
        offCtx.clearRect(0, 0, targetW, targetH);
      } else {
        offCtx.fillStyle = '#ffffff';
        offCtx.fillRect(0, 0, targetW, targetH);
      }

      const page = await getPageLru(clamped, info.pdfPageNum);
      // Always use the page's actual unscaled viewport (handles rotation & MediaBox/CropBox offsets accurately)
      const vp1 = page.getViewport({ scale: 1 });
      const scaleX = fullW / Math.max(1, vp1.width);
      const scaleY = fullH / Math.max(1, vp1.height);
      const viewport = page.getViewport({ scale: scaleX });
      const aspectRatio = scaleY / Math.max(0.0001, scaleX);
      const transform = clipRect
        ? [1, 0, 0, aspectRatio, -clipRect.x, -clipRect.y]
        : Math.abs(aspectRatio - 1) > 0.0001
          ? [1, 0, 0, aspectRatio, 0, 0]
          : undefined;

      const task = page.render({
        canvasContext: offCtx,
        canvas: offscreen,
        viewport,
        ...(transform ? { transform } : {}),
        ...(renderOpts?.transparentBackground ? { background: 'rgba(0,0,0,0)' } : {}),
      });
      try {
        await task.promise;
      } catch (err) {
        const msg = err instanceof Error ? err.name : String(err);
        if (msg !== 'RenderingCancelledException') throw err;
        offscreen.width = 0;
        offscreen.height = 0;
        return null;
      }
      if (typeof createImageBitmap === 'function') {
        try {
          const bmp = await createImageBitmap(offscreen);
          offscreen.width = 0;
          offscreen.height = 0;
          return { source: bmp, width: targetW, height: targetH };
        } catch {
          // fallback to canvas
        }
      }
      return { source: offscreen, width: targetW, height: targetH };
    },
    async renderPage(
      index: number,
      canvas: HTMLCanvasElement,
      backingScale: number,
      options?: { darkPaper?: boolean; transparentBackground?: boolean },
    ): Promise<void> {
      const clamped = Math.max(0, Math.min(pageSizes.length - 1, index));
      const info = pageSizes[clamped];
      const { pixelW, pixelH } = computeTargetPixels(info, backingScale);

      const visCtx = canvas.getContext('2d');
      if (!visCtx) return;

      const page = await getPageLru(clamped, info.pdfPageNum);

      if (!info.inspectedImageOnly && !hasAllKnownTransforms && !isFastLoad) {
        info.inspectedImageOnly = true;
        try {
          const vp1 = page.getViewport({ scale: 1 });
          const geo = await analyzePageGeometry(page, clamped, vp1.width, vp1.height, true);
          if (geo.spec.widthPx > 0 && geo.spec.heightPx > 0) {
            info.nativeImageWidth = geo.spec.widthPx;
            info.nativeImageHeight = geo.spec.heightPx;
          }
          if (
            geo.spec.widthPx >= 300 &&
            geo.spec.heightPx >= 300 &&
            (geo.spec.coveredRatio >= 0.45 || geo.nonFooterTextCount < 5) &&
            geo.nonFooterTextCount < 15
          ) {
            info.isImageOnly = true;
          }
        } catch {
          // ignore lazy image inspection error
        }
      }

      const prevTask = activeRenderTasks.get(canvas);
      if (prevTask) {
        try {
          prevTask.cancel();
        } catch {
          // ignore
        }
      }

      const offscreen =
        typeof document !== 'undefined' ? document.createElement('canvas') : null;
      const offCtx = offscreen ? offscreen.getContext('2d') : null;
      const useDoubleBuffer = Boolean(offscreen && offCtx);
      const renderTarget = useDoubleBuffer ? offscreen! : canvas;
      const renderCtx = useDoubleBuffer ? offCtx! : visCtx;

      if (renderTarget.width !== pixelW) renderTarget.width = pixelW;
      if (renderTarget.height !== pixelH) renderTarget.height = pixelH;

      renderCtx.save();
      renderCtx.setTransform(1, 0, 0, 1, 0, 0);
      if (options?.transparentBackground) {
        renderCtx.clearRect(0, 0, pixelW, pixelH);
      } else {
        renderCtx.fillStyle = '#ffffff';
        renderCtx.fillRect(0, 0, pixelW, pixelH);
      }
      renderCtx.restore();

      const vp1 = page.getViewport({ scale: 1 });
      const scaleX = pixelW / Math.max(1, vp1.width);
      const scaleY = pixelH / Math.max(1, vp1.height);
      const viewport = page.getViewport({ scale: scaleX });
      const aspectRatio = scaleY / Math.max(0.0001, scaleX);
      if (Math.abs(aspectRatio - 1) > 0.0001) {
        renderCtx.setTransform(1, 0, 0, aspectRatio, 0, 0);
      }

      const task = page.render({
        canvasContext: renderCtx,
        canvas: renderTarget,
        viewport,
        ...(options?.transparentBackground ? { background: 'rgba(0,0,0,0)' } : {}),
      });
      activeRenderTasks.set(canvas, task);

      try {
        await task.promise;
        if (useDoubleBuffer && activeRenderTasks.get(canvas) === task) {
          if (canvas.width !== pixelW) canvas.width = pixelW;
          if (canvas.height !== pixelH) canvas.height = pixelH;
          visCtx.save();
          visCtx.setTransform(1, 0, 0, 1, 0, 0);
          visCtx.clearRect(0, 0, pixelW, pixelH);
          visCtx.drawImage(renderTarget, 0, 0);
          visCtx.restore();
        }
      } catch (err) {
        const msg = err instanceof Error ? err.name : String(err);
        if (msg !== 'RenderingCancelledException') {
          throw err;
        }
      } finally {
        if (activeRenderTasks.get(canvas) === task) {
          activeRenderTasks.delete(canvas);
        }
        if (offscreen) {
          offscreen.width = 0;
          offscreen.height = 0;
        }
      }
    },
    async extractAllText(): Promise<string> {
      const chunks: string[] = [];
      for (const info of pageSizes) {
        const p = await getPageLru(info.index, info.pdfPageNum);
        const tc = await p.getTextContent();
        const lines: string[] = [];
        let currentLine: string[] = [];
        let currentY: number | null = null;
        let currentHeight = 0;
        for (const it of tc.items) {
          if (!('str' in it)) continue;
          const str = it.str.trim();
          if (!str) continue;
          const y = Number(it.transform?.[5]);
          const height = Number(it.height) || currentHeight || 12;
          const sameLine =
            currentY !== null &&
            Number.isFinite(y) &&
            Math.abs(y - currentY) <= Math.max(2, Math.min(height, currentHeight) * 0.45);
          if (!sameLine) {
            if (currentLine.length) lines.push(currentLine.join(' ').trim());
            currentLine = [str];
            currentY = Number.isFinite(y) ? y : null;
            currentHeight = height;
          } else {
            currentLine.push(str);
            currentHeight = Math.max(currentHeight, height);
          }
        }
        if (currentLine.length) lines.push(currentLine.join(' ').trim());
        chunks.push(lines.filter(Boolean).join('\n'));
      }
      return chunks.join('\n');
    },
    dispose(): void {
      for (const p of pageCache.values()) {
        try {
          p.cleanup();
        } catch {
          // ignore
        }
      }
      pageCache.clear();
      if (!isSharedProxy) {
        void pdf.cleanup();
      }
    },
  };
}

export async function loadPdfFromUrl(url: string, name: string): Promise<PrintoutDocument> {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Failed to fetch PDF (${res.status}): ${url}`);
  }
  const buf = await res.arrayBuffer();
  return loadPdfFromBuffer(buf, name);
}
