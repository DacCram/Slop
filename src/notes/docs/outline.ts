import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import pdfWorkerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { OutlineEntry, PagePrintoutTransform, PdfRectPt } from '../data/types';
import { callNotesGeminiGenerateContent } from '../features/geminiConfig';
import { parsePptxPackage } from './pptxDocument';

const isVitestOrNode =
  typeof window === 'undefined' ||
  (typeof process !== 'undefined' && Boolean(process.env?.VITEST));

if (!isVitestOrNode) {
  pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
}

export interface ExtractPdfOutlineOptions {
  printoutId?: string;
  pageOffsets?: number[];
  baseYOffset?: number;
  geminiApiKey?: string;
  cropRectsPt?: Array<PdfRectPt | undefined>;
  /** Office-converted PDFs: use embedded bookmarks only (no heuristic page detection). */
  bookmarksOnly?: boolean;
}

interface OutlineNodeLike {
  title?: string;
  dest?: string | unknown[] | null;
  items?: OutlineNodeLike[];
}

interface PdfLine {
  text: string;
  yFromTop: number; // 0 at top of page/crop, pageHeight at bottom
  maxFontSize: number;
}

interface PageLinesData {
  pageIdx: number;
  lines: PdfLine[];
  pageHeight: number;
}

interface ParsedContentsItem {
  title: string;
  chapterNum: number | null;
  level: 1 | 2;
  printedPage: number;
}

interface TitlePageCandidate {
  title: string;
  chapterNum: number | null;
  level: 1 | 2;
  pageIdx: number;
  yRatio: number;
  source: 'heading';
  isTitlePageCue: boolean;
}

function makeOutlineId(prefix: string, idx: number): string {
  return `ol_${prefix}_${idx}_${Math.random().toString(36).slice(2, 6)}`;
}

function estimateWorldY(
  pageIdx: number,
  yRatioFromTop: number,
  options?: ExtractPdfOutlineOptions,
): number {
  const offsets = options?.pageOffsets;
  if (offsets && offsets[pageIdx] !== undefined) {
    const pageTop = offsets[pageIdx];
    const nextTop = offsets[pageIdx + 1];
    const estHeight = nextTop !== undefined && nextTop > pageTop ? nextTop - pageTop - 36 : 800;
    return Math.round(pageTop + Math.max(0, Math.min(1, yRatioFromTop)) * estHeight);
  }
  const base = options?.baseYOffset ?? 0;
  return Math.round(base + pageIdx * 1000 + Math.max(0, Math.min(1, yRatioFromTop)) * 900);
}

async function resolveDestToPageAndY(
  pdf: PDFDocumentProxy,
  dest: string | unknown[] | null | undefined,
): Promise<{ pageIdx: number; yFromTopRatio: number } | null> {
  try {
    let destArray: unknown[] | null = null;
    if (typeof dest === 'string') {
      destArray = (await pdf.getDestination(dest)) as unknown[] | null;
    } else if (Array.isArray(dest)) {
      destArray = dest;
    }
    if (!destArray || destArray.length === 0 || !destArray[0]) return null;

    let pageIdx = -1;
    if (typeof destArray[0] === 'number') {
      pageIdx = destArray[0];
    } else if (typeof destArray[0] === 'object') {
      pageIdx = await pdf.getPageIndex(destArray[0] as Parameters<PDFDocumentProxy['getPageIndex']>[0]);
    }
    if (pageIdx < 0 || pageIdx >= pdf.numPages) return null;

    let yFromTopRatio = 0;
    const fitTypeObj = destArray[1] as { name?: string } | undefined;
    const fitName = fitTypeObj?.name;
    let rawTopPt: number | null = null;
    if (fitName === 'XYZ' && typeof destArray[3] === 'number') {
      rawTopPt = destArray[3];
    } else if ((fitName === 'FitH' || fitName === 'FitBH') && typeof destArray[2] === 'number') {
      rawTopPt = destArray[2];
    } else if (fitName === 'FitR' && typeof destArray[5] === 'number') {
      rawTopPt = destArray[5];
    }

    if (rawTopPt !== null) {
      const page = await pdf.getPage(pageIdx + 1);
      const vp = page.getViewport({ scale: 1 });
      if (vp.height > 0) {
        yFromTopRatio = Math.max(0, Math.min(1, (vp.height - rawTopPt) / vp.height));
      }
    }

    return { pageIdx, yFromTopRatio };
  } catch {
    return null;
  }
}

async function extractPageLines(
  page: PDFPageProxy,
  cropRectPt?: PdfRectPt,
): Promise<{ lines: PdfLine[]; pageHeight: number }> {
  const vp = page.getViewport({ scale: 1 });
  const tc = await page.getTextContent();
  const rawItems: Array<{ str: string; x: number; yFromTop: number; fontSize: number }> = [];

  for (const item of tc.items) {
    if (!('str' in item) || !item.str.trim()) continue;
    const tr = item.transform as number[];
    const x = tr[4] ?? 0;
    const yPdf = tr[5] ?? 0;
    const yFromTop = vp.height - yPdf;

    // For OneNote printouts, restrict text extraction strictly to the cropped printout rect
    if (cropRectPt) {
      const tol = 4;
      if (
        x < cropRectPt.x - tol ||
        x > cropRectPt.x + cropRectPt.width + tol ||
        yFromTop < cropRectPt.y - tol ||
        yFromTop > cropRectPt.y + cropRectPt.height + tol
      ) {
        continue;
      }
    }

    const fontSize = Math.max(6, Math.hypot(tr[2] ?? 0, tr[3] ?? 0) || Math.abs(tr[0] ?? 12));
    rawItems.push({
      str: item.str,
      x: cropRectPt ? x - cropRectPt.x : x,
      yFromTop: cropRectPt ? yFromTop - cropRectPt.y : yFromTop,
      fontSize,
    });
  }

  rawItems.sort((a, b) => {
    if (Math.abs(a.yFromTop - b.yFromTop) > 4) return a.yFromTop - b.yFromTop;
    return a.x - b.x;
  });

  const lines: PdfLine[] = [];
  for (const it of rawItems) {
    const prev = lines[lines.length - 1];
    if (prev && Math.abs(prev.yFromTop - it.yFromTop) <= 4.5) {
      prev.text = `${prev.text} ${it.str}`.replace(/\s+/g, ' ').trim();
      prev.maxFontSize = Math.max(prev.maxFontSize, it.fontSize);
    } else {
      lines.push({
        text: it.str.replace(/\s+/g, ' ').trim(),
        yFromTop: it.yFromTop,
        maxFontSize: it.fontSize,
      });
    }
  }

  return {
    lines,
    pageHeight: cropRectPt ? Math.max(1, cropRectPt.height) : vp.height,
  };
}

const CHAPTER_RE = /^(chapter|part|unit|module)\s+([0-9ivxlcdm]+)\b[:.\-\s]*(.*)$/i;
const COLON_CHAPTER_RE = /^(\d{1,2})\s*:\s+([A-Z][^\r\n]{2,110})$/;
const NUMBERED_HEADING_RE = /^(\d+(?:\.\d+){1,2})[.)]?\s+([A-Z][^\r\n]{2,110})$/;
const TOC_LINE_RE = /^(.{3,115}?)\s*(?:\.{2,}|\s{2,})\s*(\d{1,6})$/;
const TOC_SPACE_LINE_RE = /^(.{3,115}?)\s+(\d{1,6})$/;
const TITLE_PAGE_CUE_RE = /\b(learning outcomes|syllabus references?)\b/i;
const GENERIC_TITLE_RE = /^(?:(?:lesson\s+)?page\s*\d+|p\.?\s*\d+|slide\s*\d+|\d+|none)$/i;

export function isGenericChapterTitle(title: string): boolean {
  const t = title.trim();
  return t.length < 3 || GENERIC_TITLE_RE.test(t);
}

export interface OutlineRejection {
  entry: OutlineEntry;
  reason: string;
}

export interface VisibleChaptersResult {
  visibleChapters: OutlineEntry[];
  rejections: OutlineRejection[];
}

/**
 * Single source of truth for Contents drawer header count, list, and empty state.
 * Generic-title rejection applies only to auto page/footer/heading/ocr entries, never to contents titles or manual bookmarks.
 */
export function getVisibleChaptersWithDebug(
  outline: ReadonlyArray<OutlineEntry>,
): VisibleChaptersResult {
  const rejections: OutlineRejection[] = [];
  const manuals: OutlineEntry[] = [];
  const explicitSubheadings: OutlineEntry[] = [];
  const autoCandidates: OutlineEntry[] = [];

  for (const e of outline) {
    if (e.source === 'manual') {
      manuals.push(e);
      continue;
    }
    if (e.visibleSubheading && e.level !== 1) {
      explicitSubheadings.push(e);
      continue;
    }
    if (e.level !== 1) {
      rejections.push({ entry: e, reason: `level-${e.level}-not-chapter` });
      continue;
    }
    if ((e.source === 'heading' || e.source === 'ocr') && isGenericChapterTitle(e.title)) {
      rejections.push({ entry: e, reason: 'generic-auto-title' });
      continue;
    }
    autoCandidates.push(e);
  }

  let keptAuto = autoCandidates;
  if (isNoisyOutline(autoCandidates)) {
    const tocOnly = autoCandidates.filter((e) => e.source === 'toc');
    if (tocOnly.length > 0 && !isNoisyOutline(tocOnly)) {
      for (const e of autoCandidates) {
        if (e.source !== 'toc') {
          rejections.push({ entry: e, reason: 'noisy-outline-fallback-to-toc' });
        }
      }
      keptAuto = tocOnly;
    } else {
      for (const e of autoCandidates) {
        rejections.push({ entry: e, reason: 'noisy-outline-discarded' });
      }
      keptAuto = [];
    }
  }

  const visibleChapters = [...keptAuto, ...explicitSubheadings, ...manuals].sort(
    (a, b) => a.pageNumber - b.pageNumber || a.yOffset - b.yOffset,
  );
  return { visibleChapters, rejections };
}

export function getVisibleChapters(outline: ReadonlyArray<OutlineEntry>): OutlineEntry[] {
  return getVisibleChaptersWithDebug(outline).visibleChapters;
}

function normalizeTitleKey(s: string): string {
  return s
    .toLowerCase()
    .replace(/^\d+(?:\.\d+)*\s*[:.)]?\s*/, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function extractChapterNum(s: string): number | null {
  const colon = s.match(/^(\d{1,2})\s*:/);
  if (colon) return Number(colon[1]);
  const ch = s.match(/^(?:chapter|part|unit|module)\s+(\d{1,2})\b/i);
  if (ch) return Number(ch[1]);
  return null;
}

/**
 * Step 1: Parse Contents pages (including multi-page Contents continuations) strictly for
 * chapter titles (colon pattern `1: Title` -> level 1, numbered dot lines -> level 2)
 * and record `tocPageIndices` so Contents pages are excluded from jump-target scanning.
 */
function parseContentsPages(pagesLines: PageLinesData[]): {
  tocPageIndices: Set<number>;
  parsedItems: ParsedContentsItem[];
} {
  const tocPageIndices = new Set<number>();
  const parsedItems: ParsedContentsItem[] = [];
  const seen = new Set<string>();
  let inTocBlock = false;

  for (const p of pagesLines.slice(0, Math.min(12, pagesLines.length))) {
    const pageH = Math.max(1, p.pageHeight);
    const bodyLines = p.lines.filter((l) => l.yFromTop >= pageH * 0.068 && l.yFromTop <= pageH * 0.92);
    const pageText = bodyLines.map((l) => l.text).join('\n');
    const hasContentsTitle = /\b(table of contents|contents)\b/i.test(pageText);
    const hasTitlePageCue = bodyLines.some(
      (l) =>
        TITLE_PAGE_CUE_RE.test(l.text) ||
        (/^\d{1,2}$/.test(l.text.trim()) && l.maxFontSize >= 30 && l.yFromTop < pageH * 0.35),
    );

    if (hasTitlePageCue && !hasContentsTitle) {
      inTocBlock = false;
      continue;
    }

    const allowSpaceToc = hasContentsTitle || inTocBlock;
    const pageMatches: ParsedContentsItem[] = [];

    for (const l of bodyLines) {
      const m = l.text.match(TOC_LINE_RE) ?? (allowSpaceToc ? l.text.match(TOC_SPACE_LINE_RE) : null);
      if (!m) continue;
      const rawTitle = m[1].replace(/[.\s]+$/, '').trim();
      const printedPage = Number(m[2]);
      if (rawTitle.length < 3 || /^\d+$/.test(rawTitle) || printedPage < 1) {
        continue;
      }

      const isColonChapter = COLON_CHAPTER_RE.test(rawTitle);
      const isNamedChapter = CHAPTER_RE.test(rawTitle);
      const numDotMatch = rawTitle.match(/^(\d+(?:\.\d+)*)\.\s+/);

      if (isColonChapter || isNamedChapter) {
        pageMatches.push({
          title: rawTitle,
          chapterNum: extractChapterNum(rawTitle),
          level: 1,
          printedPage,
        });
      } else if (numDotMatch || /^\d+\.\d+/.test(rawTitle)) {
        const depth = rawTitle.match(/^(\d+(?:\.\d+)*)/)?.[1].split('.').length ?? 2;
        if (depth <= 2) {
          pageMatches.push({
            title: rawTitle,
            chapterNum: null,
            level: 2,
            printedPage,
          });
        }
      }
    }

    const minNeeded = hasContentsTitle ? 1 : inTocBlock ? 1 : 3;
    if (pageMatches.length >= minNeeded) {
      inTocBlock = true;
      tocPageIndices.add(p.pageIdx);
      for (const item of pageMatches) {
        const key = `${item.level}:${item.title.toLowerCase()}`;
        if (seen.has(key)) continue;
        seen.add(key);
        parsedItems.push(item);
      }
    } else if (inTocBlock) {
      inTocBlock = false;
    }
  }

  return { tocPageIndices, parsedItems };
}

/**
 * Step 2: Identify repeated running headers and footers across pages so they are ignored.
 */
function collectRunningHeadersAndFooters(
  pagesLines: PageLinesData[],
  tocPageIndices: Set<number>,
): Set<string> {
  const counts = new Map<string, number>();
  let nonTocCount = 0;

  for (const p of pagesLines) {
    if (tocPageIndices.has(p.pageIdx)) continue;
    nonTocCount++;
    const pageH = Math.max(1, p.pageHeight);
    const seenOnPage = new Set<string>();
    for (const l of p.lines) {
      if (l.yFromTop < pageH * 0.1 || l.yFromTop > pageH * 0.9) {
        const norm = l.text.replace(/\d+/g, '#').toLowerCase().trim();
        if (norm.length >= 3 && !seenOnPage.has(norm)) {
          seenOnPage.add(norm);
          counts.set(norm, (counts.get(norm) ?? 0) + 1);
        }
      }
    }
  }

  const running = new Set<string>();
  const minRepeats = Math.max(3, Math.ceil(nonTocCount * 0.25));
  for (const [norm, count] of counts.entries()) {
    if (count >= minRepeats) {
      running.add(norm);
    }
  }
  return running;
}

/**
 * Step 3: Map printed footer/header page numbers to 0-based PDF page indices, validating monotonicity.
 * Only used to resolve jump targets for Contents entries — never creates entries on its own.
 */
function buildPrintedFooterPageMap(
  pagesLines: PageLinesData[],
  tocPageIndices: Set<number>,
): Map<number, number> {
  const candidates: Array<{ printedPage: number; pdfPageIdx: number }> = [];

  for (const p of pagesLines) {
    if (tocPageIndices.has(p.pageIdx)) continue;
    const pageH = Math.max(1, p.pageHeight);
    let foundNum: number | null = null;

    // Prefer bottom footer standalone page numbers
    const footerLines = p.lines.filter((l) => l.yFromTop > pageH * 0.85);
    for (const l of footerLines) {
      const m =
        l.text.match(/^(\d{1,4})$/) ??
        l.text.match(/^(?:page|p\.?)\s*(\d{1,4})(?:\s*(?:of|\/)\s*\d+)?$/i);
      if (m) {
        foundNum = Number(m[1]);
        break;
      }
    }

    // Also check top running header (e.g. "14 2 : T h e ..." or "... 21")
    if (foundNum === null) {
      const headerLines = p.lines.filter((l) => l.yFromTop < pageH * 0.09);
      for (const l of headerLines) {
        const m = l.text.match(/^(\d{1,4})\s+/) ?? l.text.match(/\s+(\d{1,4})$/);
        if (m) {
          foundNum = Number(m[1]);
          break;
        }
      }
    }

    if (foundNum !== null && foundNum >= 1 && foundNum <= 2000) {
      candidates.push({ printedPage: foundNum, pdfPageIdx: p.pageIdx });
    }
  }

  const map = new Map<number, number>();
  let lastPrinted = 0;
  for (const c of candidates) {
    if (c.printedPage > lastPrinted) {
      map.set(c.printedPage, c.pdfPageIdx);
      lastPrinted = c.printedPage;
    }
  }
  return map;
}

/**
 * Step 4: Scan non-TOC pages for chapter title pages (standalone chapter number + title,
 * Learning Outcomes, Syllabus reference, or colon/named chapter headings).
 */
function detectTitlePageCandidates(
  pagesLines: PageLinesData[],
  tocPageIndices: Set<number>,
  runningNoise: Set<string>,
  medianFont: number,
): TitlePageCandidate[] {
  const candidates: TitlePageCandidate[] = [];
  const seen = new Set<string>();

  for (const p of pagesLines) {
    if (tocPageIndices.has(p.pageIdx)) continue;
    const pageH = Math.max(1, p.pageHeight);
    const hasTitlePageCue = p.lines.some((l) => TITLE_PAGE_CUE_RE.test(l.text));

    for (let li = 0; li < p.lines.length; li++) {
      const l = p.lines[li];
      const text = l.text.trim();
      if (text.length < 1 || text.length > 100) continue;

      const normNoise = text.replace(/\d+/g, '#').toLowerCase().trim();
      if (runningNoise.has(normNoise)) continue;

      // Pattern A: Standalone large chapter number ("1") followed by title ("Introduction to accounting")
      if (
        /^\d{1,2}$/.test(text) &&
        l.yFromTop < pageH * 0.35 &&
        (l.maxFontSize >= medianFont * 1.4 || hasTitlePageCue)
      ) {
        const nextLine = p.lines[li + 1];
        if (
          nextLine &&
          nextLine.yFromTop - l.yFromTop < pageH * 0.16 &&
          nextLine.text.trim().length >= 3 &&
          !/^\d+$/.test(nextLine.text.trim()) &&
          !TITLE_PAGE_CUE_RE.test(nextLine.text) &&
          (nextLine.maxFontSize >= medianFont * 1.2 || hasTitlePageCue)
        ) {
          const combined = `${text}: ${nextLine.text.trim()}`;
          const key = `${p.pageIdx}:${combined.toLowerCase()}`;
          if (!seen.has(key)) {
            seen.add(key);
            candidates.push({
              title: combined,
              chapterNum: Number(text),
              level: 1,
              pageIdx: p.pageIdx,
              yRatio: l.yFromTop / pageH,
              source: 'heading',
              isTitlePageCue: true,
            });
          }
          li++;
          continue;
        }
      }

      if (text.length < 3) continue;
      if (/^\d+$/.test(text) || /^page\s+\d+$/i.test(text)) continue;
      if (/[?;,]$/.test(text)) continue;

      let matchedLevel: 1 | 2 | null = null;
      let isCue = false;

      if (isGenericChapterTitle(text)) continue;

      if (CHAPTER_RE.test(text) || COLON_CHAPTER_RE.test(text)) {
        matchedLevel = 1;
        isCue = true;
      } else {
        const numMatch = text.match(NUMBERED_HEADING_RE);
        if (numMatch && !TOC_LINE_RE.test(text)) {
          const depth = numMatch[1].split('.').length;
          if (depth === 2 && l.maxFontSize >= medianFont) {
            matchedLevel = 2;
          }
        } else if (
          hasTitlePageCue &&
          l.yFromTop < pageH * 0.35 &&
          l.maxFontSize >= medianFont * 1.25 &&
          !/\.$/.test(text)
        ) {
          matchedLevel = 1;
          isCue = true;
        }
      }

      if (matchedLevel !== null) {
        const key = `${p.pageIdx}:${text.toLowerCase()}`;
        if (seen.has(key)) continue;
        seen.add(key);
        candidates.push({
          title: text,
          chapterNum: matchedLevel === 1 ? extractChapterNum(text) : null,
          level: matchedLevel,
          pageIdx: p.pageIdx,
          yRatio: l.yFromTop / pageH,
          source: 'heading',
          isTitlePageCue: isCue,
        });
      }
    }
  }

  return candidates;
}

/**
 * Validates that level-1 chapters are monotonically non-decreasing in pageNumber and chapterNum,
 * and rejects noisy/implausible outlines (e.g. generic Page N titles, consecutive pages, or
 * exceeding contents chapter count by more than front matter).
 */
export function isNoisyOutline(
  entries: ReadonlyArray<OutlineEntry>,
  opts?: { totalPages?: number; contentsChapterCount?: number },
): boolean {
  const auto = entries.filter((e) => e.source !== 'manual');
  if (auto.length === 0) return false;
  const level1 = auto.filter((e) => e.level === 1);
  if (level1.length === 0) return false;

  if (auto.some((e) => (e.source === 'heading' || e.source === 'ocr') && isGenericChapterTitle(e.title))) {
    return true;
  }

  const pageCounts = new Map<number, number>();
  for (const e of level1) {
    pageCounts.set(e.pageNumber, (pageCounts.get(e.pageNumber) ?? 0) + 1);
  }
  for (const count of pageCounts.values()) {
    if (count >= 5) return true;
  }

  if (level1.length > 30) return true;

  // Check if non-TOC level-1 entries run consecutively page after page (>= 4 consecutive pages)
  const nonTocLevel1 = level1.filter((e) => e.source !== 'toc');
  if (nonTocLevel1.length >= 4) {
    const sortedPages = Array.from(new Set(nonTocLevel1.map((e) => e.pageNumber))).sort((a, b) => a - b);
    let consec = 1;
    for (let i = 1; i < sortedPages.length; i++) {
      if (sortedPages[i] === sortedPages[i - 1] + 1) {
        consec++;
        if (consec >= 4) return true;
      } else {
        consec = 1;
      }
    }
  }

  if (opts?.totalPages && opts.totalPages >= 6 && nonTocLevel1.length >= Math.ceil(opts.totalPages * 0.5)) {
    return true;
  }

  if (
    opts?.contentsChapterCount !== undefined &&
    opts.contentsChapterCount > 0 &&
    level1.length > opts.contentsChapterCount + 2
  ) {
    return true;
  }

  let prevPage = 0;
  for (const e of level1) {
    if (e.pageNumber < prevPage) return true;
    prevPage = e.pageNumber;
  }
  return false;
}

function validateMonotonicChapters(entries: OutlineEntry[]): OutlineEntry[] {
  const result: OutlineEntry[] = [];
  let lastLevel1Page = 0;
  let lastChapterNum = 0;

  for (const entry of entries) {
    if (entry.level === 1 && entry.source !== 'manual') {
      if (entry.pageNumber < lastLevel1Page) continue;
      const chNum = extractChapterNum(entry.title);
      if (chNum !== null && chNum <= lastChapterNum && entry.pageNumber === lastLevel1Page) {
        continue;
      }
      lastLevel1Page = entry.pageNumber;
      if (chNum !== null && chNum > lastChapterNum) {
        lastChapterNum = chNum;
      }
    }
    result.push(entry);
  }
  return result;
}

function pageContainsTitle(pageData: PageLinesData | undefined, title: string): boolean {
  if (!pageData) return false;
  const target = normalizeTitleKey(title);
  if (target.length < 3) return false;
  const pageText = normalizeTitleKey(pageData.lines.map((l) => l.text).join(' '));
  return pageText.includes(target);
}

function detectTocAndHeadings(
  pagesLines: PageLinesData[],
  options?: ExtractPdfOutlineOptions,
): OutlineEntry[] {
  const allFontSizes: number[] = [];
  for (const p of pagesLines) {
    for (const l of p.lines) {
      if (l.text.length >= 4) allFontSizes.push(l.maxFontSize);
    }
  }
  allFontSizes.sort((a, b) => a - b);
  const medianFont = allFontSizes.length > 0 ? allFontSizes[Math.floor(allFontSizes.length * 0.5)] : 11;

  // 1. Parse Contents pages strictly for titles (never assuming printedPage === pdfPageIdx)
  const { tocPageIndices, parsedItems } = parseContentsPages(pagesLines);
  // 2. Collect repeated running headers/footers to ignore
  const runningNoise = collectRunningHeadersAndFooters(pagesLines, tocPageIndices);
  // 3. Map printed footer page numbers -> actual 0-based PDF page index
  const footerPageMap = buildPrintedFooterPageMap(pagesLines, tocPageIndices);
  // 4. Detect title pages & prominent headings on non-TOC pages
  const titleCandidates = detectTitlePageCandidates(pagesLines, tocPageIndices, runningNoise, medianFont);

  const entries: OutlineEntry[] = [];
  const coveredPagesAndTitles = new Set<string>();

  // 5. Resolve each Contents item to an actual PDF page index.
  // Contents level-1 chapters are ALWAYS kept — title-page detection & footer mapping only resolve jump targets.
  let lastResolvedPdfIdx = 0;
  for (const item of parsedItems) {
    let resolvedPageIdx: number | undefined;
    let resolvedYRatio = 0;

    // A. Match against detected title-page candidates (by chapter number or normalized title)
    const itemNorm = normalizeTitleKey(item.title);
    const matchedTitlePage = titleCandidates.find((c) => {
      if (item.chapterNum !== null && c.chapterNum !== null) {
        return item.chapterNum === c.chapterNum;
      }
      const cNorm = normalizeTitleKey(c.title);
      return cNorm.length >= 4 && (cNorm === itemNorm || cNorm.includes(itemNorm) || itemNorm.includes(cNorm));
    });

    if (matchedTitlePage) {
      resolvedPageIdx = matchedTitlePage.pageIdx;
      resolvedYRatio = matchedTitlePage.yRatio;
    } else if (footerPageMap.has(item.printedPage)) {
      // B. Map printed footer/header page number -> PDF page index
      resolvedPageIdx = footerPageMap.get(item.printedPage);
    } else {
      // C. Check if direct page index actually contains the title
      const directIdx = item.printedPage - 1;
      if (directIdx >= 0 && directIdx < pagesLines.length && !tocPageIndices.has(directIdx)) {
        if (pageContainsTitle(pagesLines[directIdx], item.title)) {
          resolvedPageIdx = directIdx;
        }
      }
    }

    // D. Never delete a Contents level-1 chapter if no title page / footer match was found
    if (resolvedPageIdx === undefined && item.level === 1) {
      const clamped = Math.min(pagesLines.length - 1, Math.max(lastResolvedPdfIdx, item.printedPage - 1));
      resolvedPageIdx = Math.max(0, clamped);
    }

    if (resolvedPageIdx !== undefined) {
      if (item.level === 1 && resolvedPageIdx > lastResolvedPdfIdx) {
        lastResolvedPdfIdx = resolvedPageIdx;
      }
      const key = `${resolvedPageIdx}:${itemNorm}`;
      if (!coveredPagesAndTitles.has(key)) {
        coveredPagesAndTitles.add(key);
        entries.push({
          id: makeOutlineId('toc', entries.length),
          title: item.title,
          level: item.level,
          pageNumber: resolvedPageIdx + 1,
          yOffset: estimateWorldY(resolvedPageIdx, resolvedYRatio, options),
          printoutId: options?.printoutId,
          source: 'toc',
        });
      }
    }
  }

  // 6. Add title-page / heading candidates not already resolved from Contents
  // When Contents already provided level-1 chapters, do not inject extra random level-1 headings
  const hasContentsLevel1 = parsedItems.some((i) => i.level === 1);
  for (const cand of titleCandidates) {
    if (hasContentsLevel1 && cand.level === 1) continue;
    const key = `${cand.pageIdx}:${normalizeTitleKey(cand.title)}`;
    if (coveredPagesAndTitles.has(key)) continue;
    coveredPagesAndTitles.add(key);
    entries.push({
      id: makeOutlineId('hdg', entries.length),
      title: cand.title,
      level: cand.level,
      pageNumber: cand.pageIdx + 1,
      yOffset: estimateWorldY(cand.pageIdx, cand.yRatio, options),
      printoutId: options?.printoutId,
      source: cand.source,
    });
  }

  entries.sort((a, b) => a.pageNumber - b.pageNumber || a.yOffset - b.yOffset);
  const validated = validateMonotonicChapters(entries);
  const contentsChapterCount = parsedItems.filter((i) => i.level === 1).length;

  if (isNoisyOutline(validated, { totalPages: pagesLines.length, contentsChapterCount })) {
    // Discard noisy auto entries and fall back to contents-only level-1 chapters if valid, else empty
    const contentsOnly = validated.filter((e) => e.source === 'toc' && e.level === 1);
    if (
      contentsOnly.length > 0 &&
      !isNoisyOutline(contentsOnly, { totalPages: pagesLines.length, contentsChapterCount })
    ) {
      return contentsOnly;
    }
    return [];
  }

  return validated;
}

/**
 * Preserves user-created manual bookmarks/overrides when replacing an automated outline.
 */
export function mergeOutlinePreservingManual(
  existingOutline: ReadonlyArray<OutlineEntry> | undefined,
  nextOutline: OutlineEntry[],
): OutlineEntry[] {
  const manuals = (existingOutline ?? []).filter((e) => e.source === 'manual');
  if (manuals.length === 0) return nextOutline;
  const merged = [...nextOutline, ...manuals];
  merged.sort((a, b) => a.pageNumber - b.pageNumber || a.yOffset - b.yOffset);
  return merged;
}

/**
 * Transfers an original PDF's outline onto a OneNote printout by matching `originalPdfPageNum`
 * in `pageTransforms` to its 0-based Lesson Page index.
 */
export function transferOutlineByLessonPageIndex(
  originalOutline: ReadonlyArray<OutlineEntry>,
  pageTransforms: ReadonlyArray<PagePrintoutTransform>,
  pageOffsets?: number[],
  printoutId?: string,
): OutlineEntry[] {
  if (originalOutline.length === 0 || pageTransforms.length === 0) return [];
  const origPageToLessonIdx = new Map<number, number>();
  pageTransforms.forEach((t, idx) => {
    const origNum = t.originalPdfPageNum ?? t.sourcePdfPageNum;
    if (origNum >= 1 && !origPageToLessonIdx.has(origNum)) {
      origPageToLessonIdx.set(origNum, idx);
    }
  });

  const transferred: OutlineEntry[] = [];
  for (const entry of originalOutline) {
    const lessonIdx = origPageToLessonIdx.get(entry.pageNumber);
    if (lessonIdx === undefined) continue;
    transferred.push({
      ...entry,
      id: makeOutlineId('xfer', transferred.length),
      pageNumber: lessonIdx + 1,
      yOffset:
        pageOffsets && pageOffsets[lessonIdx] !== undefined
          ? pageOffsets[lessonIdx]
          : lessonIdx * 1000,
      printoutId: printoutId ?? entry.printoutId,
    });
  }
  return validateMonotonicChapters(transferred);
}

async function ocrPageTitleWithGemini(
  page: PDFPageProxy,
  apiKey: string,
  cropRectPt?: PdfRectPt,
): Promise<string | null> {
  if (typeof document === 'undefined' || typeof fetch !== 'function') return null;
  try {
    const vp = page.getViewport({ scale: 1 });
    const targetWidth = cropRectPt ? cropRectPt.width : vp.width;
    const scale = Math.min(1.5, 960 / Math.max(1, targetWidth));
    const renderVp = page.getViewport({ scale });
    const fullCanvas = document.createElement('canvas');
    fullCanvas.width = Math.max(1, Math.round(renderVp.width));
    fullCanvas.height = Math.max(1, Math.round(renderVp.height));
    const fullCtx = fullCanvas.getContext('2d');
    if (!fullCtx) return null;
    await page.render({ canvasContext: fullCtx, canvas: fullCanvas, viewport: renderVp }).promise;

    let targetCanvas = fullCanvas;
    if (cropRectPt) {
      const sx = Math.max(0, Math.round(cropRectPt.x * scale));
      const sy = Math.max(0, Math.round(cropRectPt.y * scale));
      const sw = Math.max(1, Math.min(fullCanvas.width - sx, Math.round(cropRectPt.width * scale)));
      const sh = Math.max(1, Math.min(fullCanvas.height - sy, Math.round(cropRectPt.height * scale)));
      const cropped = document.createElement('canvas');
      cropped.width = sw;
      cropped.height = sh;
      const cCtx = cropped.getContext('2d');
      if (cCtx) {
        cCtx.drawImage(fullCanvas, sx, sy, sw, sh, 0, 0, sw, sh);
        targetCanvas = cropped;
      }
    }

    const dataUrl = targetCanvas.toDataURL('image/png');
    const base64 = dataUrl.split(',')[1];
    if (!base64) return null;

    const { text: title } = await callNotesGeminiGenerateContent({
      apiKey: apiKey.trim(),
      body: {
        contents: [
          {
            parts: [
              {
                text: 'Read the main heading or chapter title at the top of this page. Reply with ONLY that short title (max 8 words), or "NONE" if there is no title.',
              },
              { inline_data: { mime_type: 'image/png', data: base64 } },
            ],
          },
        ],
        generationConfig: { temperature: 0, maxOutputTokens: 40 },
      },
    });
    if (!title || /^none$/i.test(title)) return null;
    return title.replace(/^["']|["']$/g, '').slice(0, 90);
  } catch {
    return null;
  }
}

/**
 * Extracts a structured outline from a PDF buffer:
 * 1) Embedded PDF bookmarks via pdf.getOutline()
 * 2) Separated Contents parsing + jump-target detection (title-page pattern & printed footer mapping)
 * 3) Image-only page OCR fallback (cropped to printout rect when supplied, else clean Page N entries)
 */
export async function extractPdfOutline(
  buffer: ArrayBuffer | Uint8Array,
  options?: ExtractPdfOutlineOptions,
): Promise<OutlineEntry[]> {
  const bytes = buffer instanceof Uint8Array ? buffer.slice() : new Uint8Array(buffer).slice();
  const loadingTask = pdfjsLib.getDocument({ data: bytes, useSystemFonts: true });
  const pdf = await loadingTask.promise;

  try {
    // 1. Embedded PDF Bookmarks
    const rawOutline = (await pdf.getOutline().catch(() => null)) as OutlineNodeLike[] | null;
    if (rawOutline && rawOutline.length > 0) {
      const bookmarkEntries: OutlineEntry[] = [];
      const walk = async (nodes: OutlineNodeLike[], level: number) => {
        for (const node of nodes) {
          const title = (node.title ?? '').trim();
          const resolved = await resolveDestToPageAndY(pdf, node.dest);
          const pageIdx = resolved?.pageIdx ?? 0;
          const yRatio = resolved?.yFromTopRatio ?? 0;
          if (title) {
            bookmarkEntries.push({
              id: makeOutlineId('bm', bookmarkEntries.length),
              title,
              level: Math.min(3, Math.max(1, level)),
              pageNumber: pageIdx + 1,
              yOffset: estimateWorldY(pageIdx, yRatio, options),
              printoutId: options?.printoutId,
              source: 'bookmark',
            });
          }
          if (node.items && node.items.length > 0) {
            await walk(node.items, level + 1);
          }
        }
      };
      await walk(rawOutline, 1);
      if (bookmarkEntries.length > 0 && !isNoisyOutline(bookmarkEntries)) {
        return bookmarkEntries;
      }
    }

    // Office renderers must not invent Contents entries from page-detection heuristics.
    if (options?.bookmarksOnly) return [];

    // 2. Separated Contents parsing & jump-target detection (cropped to printout rect when provided)
    const pagesLines: PageLinesData[] = [];
    for (let p = 1; p <= pdf.numPages; p++) {
      const page = await pdf.getPage(p);
      const cropRectPt = options?.cropRectsPt?.[p - 1];
      const { lines, pageHeight } = await extractPageLines(page, cropRectPt);
      pagesLines.push({ pageIdx: p - 1, lines, pageHeight });
    }

    const detected = detectTocAndHeadings(pagesLines, options);
    if (detected.length > 0) {
      return detected;
    }

    // 3. Optional Gemini OCR on cropped printout rect when API key is provided (never emit generic Page N entries)
    const geminiKey = options?.geminiApiKey?.trim() ?? '';
    if (!geminiKey) {
      return [];
    }
    const ocrEntries: OutlineEntry[] = [];
    const ocrLimit = Math.min(pdf.numPages, 12);
    for (let i = 0; i < ocrLimit; i++) {
      const page = await pdf.getPage(i + 1);
      const cropRectPt = options?.cropRectsPt?.[i];
      const ocrTitle = await ocrPageTitleWithGemini(page, geminiKey, cropRectPt);
      if (ocrTitle && !isGenericChapterTitle(ocrTitle)) {
        ocrEntries.push({
          id: makeOutlineId('ocr', i),
          title: ocrTitle,
          level: 1,
          pageNumber: i + 1,
          yOffset: estimateWorldY(i, 0, options),
          printoutId: options?.printoutId,
          source: 'ocr',
        });
      }
    }

    return isNoisyOutline(ocrEntries, { totalPages: pdf.numPages }) ? [] : ocrEntries;
  } finally {
    await pdf.cleanup();
  }
}

/**
 * Extracts OutlineEntry[] from a PPTX deck using sections and slide titles.
 */
export async function extractPptxOutlineEntries(
  buffer: ArrayBuffer | Uint8Array,
  printoutId: string,
  pageOffsets?: number[],
): Promise<OutlineEntry[]> {
  const pkg = await parsePptxPackage(buffer);
  const entries: OutlineEntry[] = [];

  const getOffset = (slideNumber: number): number => {
    const idx = Math.max(0, slideNumber - 1);
    if (pageOffsets && pageOffsets[idx] !== undefined) return pageOffsets[idx];
    return idx * 576;
  };

  if (pkg.sections.length > 0) {
    const sectionStarts = new Map<number, string[]>();
    for (const sec of pkg.sections) {
      const first = sec.slideNumbers[0];
      if (!first) continue;
      const list = sectionStarts.get(first) ?? [];
      list.push(sec.name);
      sectionStarts.set(first, list);
    }

    for (let i = 0; i < pkg.slides.length; i++) {
      const slideNum = i + 1;
      const secNames = sectionStarts.get(slideNum);
      if (secNames) {
        for (const secName of secNames) {
          entries.push({
            id: makeOutlineId('pptx_sec', entries.length),
            title: secName,
            level: 1,
            pageNumber: slideNum,
            yOffset: getOffset(slideNum),
            printoutId,
            source: 'pptx-section',
          });
        }
      }
      const slide = pkg.slides[i];
      entries.push({
        id: makeOutlineId('pptx_sld', entries.length),
        title: slide.title?.trim() || `Slide ${slideNum}`,
        level: 2,
        pageNumber: slideNum,
        yOffset: getOffset(slideNum),
        printoutId,
        source: 'slide',
      });
    }
    return entries;
  }

  for (let i = 0; i < pkg.slides.length; i++) {
    const slideNum = i + 1;
    const slide = pkg.slides[i];
    entries.push({
      id: makeOutlineId('pptx_sld', entries.length),
      title: slide.title?.trim() || `Slide ${slideNum}`,
      level: 1,
      pageNumber: slideNum,
      yOffset: getOffset(slideNum),
      printoutId,
      source: 'slide',
    });
  }
  return entries;
}

export interface DocxHeading {
  title: string;
  level: 1 | 2 | 3;
}

/** Parses Title/Heading1-3 and outlineLvl paragraphs from a DOCX in document order. */
export async function parseDocxHeadings(buffer: ArrayBuffer | Uint8Array): Promise<DocxHeading[]> {
  const JSZip = (await import('jszip')).default;
  const zip = await JSZip.loadAsync(buffer);
  const xml = await zip.file('word/document.xml')?.async('string');
  if (!xml) return [];

  const styleLevels = new Map<string, number>();
  const stylesXml = await zip.file('word/styles.xml')?.async('string');
  if (stylesXml) {
    for (const m of stylesXml.matchAll(/<w:style\b[^>]*w:styleId="([^"]+)"[^>]*>([\s\S]*?)<\/w:style>/g)) {
      const id = m[1];
      const name = /<w:name w:val="([^"]+)"/.exec(m[2])?.[1]?.toLowerCase() ?? '';
      const outlineLevel = /<w:outlineLvl w:val="(\d)"/.exec(m[2])?.[1];
      const heading = /^heading (\d)$/.exec(name)?.[1];
      if (heading) styleLevels.set(id, Number(heading));
      else if (name === 'title') styleLevels.set(id, 1);
      else if (outlineLevel !== undefined) styleLevels.set(id, Number(outlineLevel) + 1);
    }
  }

  const out: DocxHeading[] = [];
  for (const match of xml.matchAll(/<w:p\b[\s\S]*?<\/w:p>/g)) {
    const para = match[0];
    const styleId = /<w:pStyle w:val="([^"]+)"/.exec(para)?.[1];
    let level = styleId ? styleLevels.get(styleId) : undefined;
    if (level === undefined && styleId) {
      const headingStyle = /^Heading(\d)$/i.exec(styleId);
      if (headingStyle) level = Number(headingStyle[1]);
      else if (/^Title$/i.test(styleId)) level = 1;
    }
    const directLevel = /<w:outlineLvl w:val="(\d)"/.exec(para)?.[1];
    if (directLevel !== undefined) level = Number(directLevel) + 1;
    if (level === undefined || level > 3) continue;

    const text = Array.from(para.matchAll(/<w:t\b[^>]*>([^<]*)<\/w:t>/g))
      .map((t) => t[1])
      .join('')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .trim();
    if (text.length < 2) continue;
    out.push({ title: text, level: Math.min(3, Math.max(1, level)) as 1 | 2 | 3 });
  }
  return out;
}

const normalizeForHeadingMatch = (value: string): string =>
  value.toLowerCase().replace(/[^a-z0-9]+/g, '');

/** Maps DOCX headings to canonical-PDF pages; never creates one entry per page. */
export async function extractDocxOutlineEntries(
  docxBytes: ArrayBuffer | Uint8Array,
  pdfBytes: ArrayBuffer | Uint8Array,
  options: { printoutId: string; pageOffsets?: number[]; baseYOffset?: number },
): Promise<OutlineEntry[]> {
  const headings = await parseDocxHeadings(docxBytes);
  if (headings.length === 0) return [];
  const data = pdfBytes instanceof Uint8Array ? pdfBytes.slice() : new Uint8Array(pdfBytes).slice();
  const pdf = await pdfjsLib.getDocument({ data, useSystemFonts: true }).promise;
  try {
    const pageTexts: string[] = [];
    for (let p = 1; p <= pdf.numPages; p++) {
      const textContent = await (await pdf.getPage(p)).getTextContent();
      pageTexts.push(
        normalizeForHeadingMatch(textContent.items.map((item) => ('str' in item ? item.str : '')).join(' ')),
      );
    }
    const entries: OutlineEntry[] = [];
    let cursor = 0;
    for (const heading of headings) {
      const needle = normalizeForHeadingMatch(heading.title);
      if (!needle) continue;
      let found = -1;
      for (let p = cursor; p < pageTexts.length; p++) {
        if (pageTexts[p].includes(needle)) {
          found = p;
          break;
        }
      }
      if (found < 0) continue;
      cursor = found;
      entries.push({
        id: makeOutlineId('docx', entries.length),
        title: heading.title.slice(0, 120),
        level: heading.level === 1 ? 1 : 2,
        pageNumber: found + 1,
        yOffset: estimateWorldY(found, 0, options),
        printoutId: options.printoutId,
        source: 'heading',
        visibleSubheading: heading.level > 1 ? true : undefined,
      });
    }
    return entries;
  } finally {
    await pdf.cleanup();
  }
}
