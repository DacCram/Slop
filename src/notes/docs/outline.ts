import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import pdfWorkerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { OutlineEntry, PagePrintoutTransform, PdfRectPt, PrintoutPlacement } from '../data/types';
import type { PlacedPageRect } from '../ink/coordinates';
import { callNotesGeminiGenerateContent } from '../features/geminiConfig';
import { parsePptxPackage } from './pptxDocument';

const isVitestOrNode =
  typeof window === 'undefined' ||
  (typeof process !== 'undefined' && Boolean(process.env?.VITEST));

if (!isVitestOrNode) {
  pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
}

/**
 * Version of the PDF Contents detector. Printouts store the version that produced their
 * entries (`PrintoutPlacement.outlineVersion`); anything older is re-extracted once in idle
 * time. Bump whenever detection output changes materially.
 *
 * v2: hierarchy (levels 1-3) kept, exact heading match with real y, printed-page offset chain,
 * generalized printed Contents parser, font-statistics heading scan, bookmark snapping and
 * title cleanup, `yRatio` on every entry.
 */
export const OUTLINE_ALGO_VERSION = 2;

export interface ExtractPdfOutlineOptions {
  printoutId?: string;
  /** World Y of each page's content top (index = 0-based PDF page). */
  pageOffsets?: number[];
  /** World height of each page's content rect; estimated from `pageOffsets` when absent. */
  pageHeights?: number[];
  baseYOffset?: number;
  geminiApiKey?: string;
  cropRectsPt?: Array<PdfRectPt | undefined>;
  /** Office-converted PDFs: use embedded bookmarks only (no heuristic page detection). */
  bookmarksOnly?: boolean;
  /** Diagnostics and tests: ignore embedded bookmarks (forces the printed-Contents path). */
  skipBookmarks?: boolean;
  /** Diagnostics and tests: ignore printed Contents pages (forces the heading scan). */
  skipContents?: boolean;
}

interface OutlineNodeLike {
  title?: string;
  dest?: string | unknown[] | null;
  items?: OutlineNodeLike[];
}

function makeOutlineId(prefix: string, idx: number): string {
  return `ol_${prefix}_${idx}_${Math.random().toString(36).slice(2, 6)}`;
}

const clamp01 = (v: number): number => (Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0);
const roundRatio = (v: number): number => Math.round(clamp01(v) * 10000) / 10000;

function estimateWorldY(
  pageIdx: number,
  yRatioFromTop: number,
  options?: Pick<ExtractPdfOutlineOptions, 'pageOffsets' | 'pageHeights' | 'baseYOffset'>,
): number {
  const ratio = clamp01(yRatioFromTop);
  const offsets = options?.pageOffsets;
  if (offsets && offsets[pageIdx] !== undefined) {
    const pageTop = offsets[pageIdx];
    const explicit = options?.pageHeights?.[pageIdx];
    const nextTop = offsets[pageIdx + 1];
    const prevTop = pageIdx > 0 ? offsets[pageIdx - 1] : undefined;
    const estHeight =
      explicit !== undefined && explicit > 0
        ? explicit
        : nextTop !== undefined && nextTop > pageTop
          ? nextTop - pageTop - 36
          : prevTop !== undefined && pageTop > prevTop
            ? pageTop - prevTop - 36
            : 800;
    return Math.round(pageTop + ratio * Math.max(1, estHeight));
  }
  const base = options?.baseYOffset ?? 0;
  return Math.round(base + pageIdx * 1000 + ratio * 900);
}

// ---------------------------------------------------------------------------
// Text normalisation helpers
// ---------------------------------------------------------------------------

/** Lower-case, accent- and punctuation-free form used for exact heading comparison. */
function normTitle(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[‘’“”"'`]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

const NUMBERING_PREFIX_RE =
  /^(?:(?:part|chapter|unit|module|section|topic|lecture|week|lesson|appendix)\s+)?(?:[0-9]{1,3}(?:\.[0-9]{1,3})*|[ivxlc]{1,6}[a-z]?|[a-z])\s*[:.)\-–—]\s*/i;

/** Drops a leading numbering label ("1.", "2:", "Ia.", "A.", "Appendix A:", "Chapter 3:"). */
function stripNumbering(s: string): string {
  return s.replace(NUMBERING_PREFIX_RE, '').trim();
}

/** Letters and digits only; survives glyphs lost in PDFDocEncoding (arrows, smart quotes). */
function alnumKey(s: string): string {
  return s
    .toLowerCase()
    .replace(/``|''/g, '')
    .replace(/[^a-z0-9]+/g, '');
}

function tokenSet(s: string): Set<string> {
  return new Set(
    normTitle(s)
      .split(' ')
      .filter(Boolean)
      .map((t) => (t.length > 4 ? t.replace(/s$/, '') : t)),
  );
}

/** Jaccard similarity of plural-stemmed word sets. */
function tokenSimilarity(a: string, b: string): number {
  const sa = tokenSet(a);
  const sb = tokenSet(b);
  if (sa.size === 0 || sb.size === 0) return 0;
  let inter = 0;
  for (const t of sa) if (sb.has(t)) inter++;
  return inter / (sa.size + sb.size - inter);
}

/**
 * Cleans a bookmark/Contents title: TeX quote pairs become curly quotes, control
 * characters become spaces, whitespace collapses.
 */
export function cleanOutlineTitle(title: string): string {
  return title
    .replace(/``/g, '“')
    .replace(/''/g, '”')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const CHAPTER_RE = /^(chapter|part|unit|module)\s+([0-9]+|[ivxlcdm]+)\b[:.\-–\s]*(.*)$/i;
const COLON_CHAPTER_RE = /^(\d{1,2})\s*:\s+(\S.{1,140})$/;
const GENERIC_TITLE_RE = /^(?:(?:lesson\s+)?page\s*\d+|p\.?\s*\d+|slide\s*\d+|\d+|none)$/i;
const LABEL_STOP_RE = /^(figure|fig\.|table|source|sources|note|notes|exhibit|chart)\b/i;

export function isGenericChapterTitle(title: string): boolean {
  const t = title.trim();
  return t.length < 3 || GENERIC_TITLE_RE.test(t);
}

function chapterNumOf(title: string): number | null {
  const colon = title.match(/^(\d{1,3})\s*:/);
  if (colon) return Number(colon[1]);
  const ch = title.match(/^(?:chapter|unit|module)\s+(\d{1,3})\b/i);
  if (ch) return Number(ch[1]);
  return null;
}

/**
 * Numbering rank of a Contents/heading title (lower = more senior). `null` when the title is
 * unnumbered (the caller decides by indentation).
 */
function rankOfTitle(title: string): number | null {
  if (/^part\s+([ivxlc]+|\d+)\b/i.test(title)) return 0;
  if (/^(chapter|unit|module|lecture|week|topic|session|lesson)\s+[\divxlc]+\b/i.test(title)) return 1;
  if (/^\d{1,3}\s*:\s*\S/.test(title)) return 1;
  if (/^appendix\b/i.test(title)) return 1;
  if (/^[IVXLC]{1,6}\.\s/.test(title)) return 1;
  if (/^[IVXLC]{1,6}[a-z]\.\s/.test(title)) return 2;
  if (/^\d+\.\d+\.\d+/.test(title)) return 4;
  if (/^\d+\.\d+\b/.test(title)) return 3;
  if (/^\d{1,3}[.)]\s/.test(title)) return 2;
  if (/^[A-Z][.)]\s/.test(title)) return 2;
  return null;
}

// ---------------------------------------------------------------------------
// Line model: rows split on large horizontal gaps so margin notes and table
// columns never merge into a heading.
// ---------------------------------------------------------------------------

interface RawTextItem {
  s: string;
  x: number;
  xEnd: number;
  /** Baseline, measured from the top of the page (or crop rect). */
  y: number;
  size: number;
  font: string;
}

interface DetLine {
  row: number;
  text: string;
  x: number;
  xEnd: number;
  y: number;
  size: number;
  font: string;
}

interface DetPage {
  idx: number;
  lines: DetLine[];
  /** Height of the page (or crop rect) the line coordinates are measured in. */
  height: number;
  width: number;
  /** Viewport height of the uncropped page, for converting destination tops. */
  fullHeight: number;
  /** Top of the crop rect in page coordinates (0 when uncropped). */
  cropY: number;
}

function buildLines(rawItems: RawTextItem[]): DetLine[] {
  // Drop exact overprints (fake-bold renderers draw the same string twice).
  const items: RawTextItem[] = [];
  const seen = new Set<string>();
  for (const it of rawItems) {
    const key = `${it.s}|${Math.round(it.x)}|${Math.round(it.y)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    items.push(it);
  }
  items.sort((a, b) => a.y - b.y || a.x - b.x);

  // Group into rows (vertical tolerance relative to the smaller glyph size).
  const rows: RawTextItem[][] = [];
  let anchor: RawTextItem | null = null;
  for (const it of items) {
    const row = rows[rows.length - 1];
    if (row && anchor) {
      const tol = Math.max(2.5, Math.min(anchor.size, it.size) * 0.45);
      if (Math.abs(it.y - anchor.y) <= tol) {
        row.push(it);
        if (it.size > anchor.size) anchor = it;
        continue;
      }
    }
    rows.push([it]);
    anchor = it;
  }

  const lines: DetLine[] = [];
  rows.forEach((row, rowIdx) => {
    row.sort((a, b) => a.x - b.x);
    let cur: (DetLine & { fontChars: Map<string, number> }) | null = null;
    const flush = () => {
      if (!cur) return;
      let best = '';
      let bestCount = -1;
      for (const [f, c] of cur.fontChars) {
        if (c > bestCount) {
          best = f;
          bestCount = c;
        }
      }
      const text = cur.text.replace(/\s+/g, ' ').trim();
      if (text) {
        lines.push({ row: rowIdx, text, x: cur.x, xEnd: cur.xEnd, y: cur.y, size: cur.size, font: best });
      }
      cur = null;
    };
    for (const it of row) {
      if (cur) {
        const gap = it.x - cur.xEnd;
        if (gap < Math.max(cur.size, it.size) * 2.5) {
          const needSpace = gap > Math.min(cur.size, it.size) * 0.18 && !cur.text.endsWith(' ');
          cur.text += (needSpace ? ' ' : '') + it.s;
          cur.xEnd = Math.max(cur.xEnd, it.xEnd);
          // Superscripts (footnote markers) must not raise the line size.
          if (it.size >= cur.size * 0.8 && it.size > cur.size) {
            cur.size = it.size;
            cur.y = it.y;
          }
          cur.fontChars.set(it.font, (cur.fontChars.get(it.font) ?? 0) + it.s.trim().length);
          continue;
        }
        flush();
      }
      cur = {
        row: rowIdx,
        text: it.s,
        x: it.x,
        xEnd: it.xEnd,
        y: it.y,
        size: it.size,
        font: it.font,
        fontChars: new Map([[it.font, it.s.trim().length]]),
      };
    }
    flush();
  });
  return lines;
}

async function extractDetPage(page: PDFPageProxy, idx: number, crop?: PdfRectPt): Promise<DetPage> {
  const vp = page.getViewport({ scale: 1 });
  const tc = await page.getTextContent();
  const items: RawTextItem[] = [];
  for (const item of tc.items) {
    if (!('str' in item) || !item.str.trim()) continue;
    const tr = item.transform as number[];
    const size = Math.max(4, Math.hypot(tr[2] ?? 0, tr[3] ?? 0) || Math.abs(tr[0] ?? 12));
    let x = tr[4] ?? 0;
    let y = vp.height - (tr[5] ?? 0);
    if (crop) {
      const tol = 4;
      if (
        x < crop.x - tol ||
        x > crop.x + crop.width + tol ||
        y < crop.y - tol ||
        y > crop.y + crop.height + tol
      ) {
        continue;
      }
      x -= crop.x;
      y -= crop.y;
    }
    const w = typeof item.width === 'number' && item.width > 0 ? item.width : item.str.length * size * 0.5;
    items.push({ s: item.str, x, xEnd: x + w, y, size, font: item.fontName ?? '' });
  }
  return {
    idx,
    lines: buildLines(items),
    height: crop ? Math.max(1, crop.height) : vp.height,
    width: crop ? Math.max(1, crop.width) : vp.width,
    fullHeight: vp.height,
    cropY: crop ? crop.y : 0,
  };
}

/** Index of the line directly below `lines[j]` (next row, overlapping horizontally), or -1. */
function nextLineBelow(lines: DetLine[], j: number): number {
  const base = lines[j];
  let nextRow = -1;
  for (let k = j + 1; k < lines.length; k++) {
    const c = lines[k];
    if (c.row === base.row) continue;
    if (nextRow < 0) nextRow = c.row;
    if (c.row !== nextRow) break;
    const overlaps = c.x < base.xEnd && c.xEnd > base.x;
    if (overlaps || Math.abs(c.x - base.x) < Math.max(base.size, c.size) * 2) return k;
  }
  return -1;
}

/** Index of the line directly above `lines[j]` (previous row, overlapping horizontally), or -1. */
function prevLineAbove(lines: DetLine[], j: number): number {
  const base = lines[j];
  let prevRow = -1;
  for (let k = j - 1; k >= 0; k--) {
    const c = lines[k];
    if (c.row === base.row) continue;
    if (prevRow < 0) prevRow = c.row;
    if (c.row !== prevRow) break;
    const overlaps = c.x < base.xEnd + base.size * 4 && c.xEnd > base.x - base.size * 4;
    if (overlaps) return k;
  }
  return -1;
}

// ---------------------------------------------------------------------------
// Document statistics, running headers/footers and printed page numbers
// ---------------------------------------------------------------------------

interface DocStats {
  body: number;
  bodyFont: string;
  numPages: number;
}

interface PrintedPair {
  printed: number;
  idx: number;
}

interface BandInfo {
  noise: Set<string>;
  printed: PrintedPair[];
  /** printed -> pdf index offset found by locating a Contents heading (when no page numbers). */
  calibratedOffset: number | null;
}

interface DetCtx {
  stats: DocStats;
  bands: BandInfo;
}

const sizeBucket = (size: number): number => Math.round(size * 2) / 2;

function computeDocStats(pages: DetPage[], numPages: number): DocStats {
  const sizeChars = new Map<number, number>();
  let total = 0;
  for (const p of pages) {
    for (const l of p.lines) {
      const k = sizeBucket(l.size);
      sizeChars.set(k, (sizeChars.get(k) ?? 0) + l.text.length);
      total += l.text.length;
    }
  }
  let body = 11;
  let bestCount = -1;
  for (const [k, c] of sizeChars) {
    if (c > bestCount) {
      body = k;
      bestCount = c;
    }
  }
  if (total < 200) body = Math.min(body, 11);
  const fontChars = new Map<string, number>();
  for (const p of pages) {
    for (const l of p.lines) {
      if (Math.abs(sizeBucket(l.size) - body) > 0.6) continue;
      fontChars.set(l.font, (fontChars.get(l.font) ?? 0) + l.text.length);
    }
  }
  let bodyFont = '';
  bestCount = -1;
  for (const [f, c] of fontChars) {
    if (c > bestCount) {
      bodyFont = f;
      bestCount = c;
    }
  }
  return { body, bodyFont, numPages };
}

function bandOf(l: DetLine, p: DetPage): 'top' | 'bottom' | null {
  if (l.y < p.height * 0.08) return 'top';
  if (l.y > p.height * 0.93) return 'bottom';
  return null;
}

const bandKey = (text: string): string => text.toLowerCase().replace(/\d+/g, '#').replace(/\s+/g, '');

/** Longest chain of (printed, pdf index) pairs where printed numbers advance with the pages. */
function longestPrintedChain(cands: PrintedPair[]): PrintedPair[] {
  if (cands.length === 0) return [];
  const sorted = [...cands].sort((a, b) => a.idx - b.idx || a.printed - b.printed);
  const best: number[] = new Array(sorted.length).fill(1);
  const prev: number[] = new Array(sorted.length).fill(-1);
  const WINDOW = 240;
  for (let i = 0; i < sorted.length; i++) {
    const c = sorted[i];
    for (let j = Math.max(0, i - WINDOW); j < i; j++) {
      const d = sorted[j];
      if (d.idx >= c.idx || c.printed <= d.printed) continue;
      if (c.printed - d.printed > c.idx - d.idx + 2) continue;
      if (best[j] + 1 > best[i]) {
        best[i] = best[j] + 1;
        prev[i] = j;
      }
    }
  }
  let end = 0;
  for (let i = 1; i < sorted.length; i++) if (best[i] > best[end]) end = i;
  const chain: PrintedPair[] = [];
  for (let i = end; i >= 0; i = prev[i]) chain.unshift(sorted[i]);
  return chain.length >= 2 ? chain : [];
}

function analyseBands(pages: DetPage[]): BandInfo {
  const keyPages = new Map<string, number>();
  const cands: PrintedPair[] = [];
  for (const p of pages) {
    const seen = new Set<string>();
    const nums = new Set<number>();
    for (const l of p.lines) {
      if (!bandOf(l, p)) continue;
      const key = bandKey(l.text);
      if (!seen.has(key)) {
        seen.add(key);
        keyPages.set(key, (keyPages.get(key) ?? 0) + 1);
      }
      const lead = l.text.match(/^(\d{1,4})(?:\s|$)/);
      const trail = l.text.match(/(?:^|\s)(\d{1,4})$/);
      const word = l.text.match(/^(?:page|p\.)\s*(\d{1,4})/i);
      for (const m of [lead, trail, word]) {
        if (m) nums.add(Number(m[1]));
      }
    }
    for (const n of nums) {
      if (n >= 1 && n <= 5000) cands.push({ printed: n, idx: p.idx });
    }
  }
  const noise = new Set<string>();
  const minRepeats = Math.max(3, pages.length * 0.3);
  for (const [k, c] of keyPages) if (c >= minRepeats) noise.add(k);
  return { noise, printed: longestPrintedChain(cands), calibratedOffset: null };
}

function isBandNoise(l: DetLine, p: DetPage, ctx: DetCtx): boolean {
  if (!bandOf(l, p)) return false;
  if (l.size <= ctx.stats.body * 1.15) return true;
  return ctx.bands.noise.has(bandKey(l.text));
}

function printedToIdx(bands: BandInfo, printed: number): number {
  let best: PrintedPair | null = null;
  for (const c of bands.printed) {
    if (c.printed <= printed && (!best || c.printed > best.printed)) best = c;
  }
  if (!best) best = bands.printed[0] ?? null;
  if (!best) return printed - 1 + (bands.calibratedOffset ?? 0);
  return printed + (best.idx - best.printed);
}

// ---------------------------------------------------------------------------
// Heading lookup on a page (exact, never substring)
// ---------------------------------------------------------------------------

interface HeadingHit {
  /** Top of the heading (or of its big chapter number), page/crop coordinates. */
  y: number;
  /** Baseline of the last line of the heading. */
  baseline: number;
  size: number;
  font: string;
  score: number;
  text: string;
}

function findHeadingOnPage(
  p: DetPage,
  title: string,
  ctx: DetCtx,
  minBaseline = -1,
  mode: 'exact' | 'fuzzy' = 'exact',
): HeadingHit | null {
  const target = normTitle(stripNumbering(title));
  const targetFull = normTitle(title);
  if (target.length < 2) return null;
  const body = ctx.stats.body;
  const lines = p.lines;
  let best: HeadingHit | null = null;
  for (let i = 0; i < lines.length; i++) {
    const l0 = lines[i];
    if (l0.y <= minBaseline) continue;
    if (l0.size < body * 0.95) continue;
    if (mode === 'fuzzy' && l0.size < body * 1.1) continue;
    if (isBandNoise(l0, p, ctx)) continue;
    let text = l0.text;
    let last = i;
    for (let k = 0; k < 3; k++) {
      const n = normTitle(stripNumbering(text));
      const nf = normTitle(text);
      const exact = n === target || nf === targetFull;
      const prefix = target.length >= 12 && n.startsWith(target) && l0.size >= body * 1.1;
      const fuzzy =
        mode === 'fuzzy' && target.split(' ').length >= 3 && tokenSimilarity(text, title) >= 0.8;
      if (exact || prefix || fuzzy) {
        // A big standalone chapter number just above the title ("1" at 60pt) anchors the jump.
        let anchorY = l0.y - l0.size;
        const ai = prevLineAbove(lines, i);
        const above = ai >= 0 ? lines[ai] : null;
        if (
          above &&
          /^\d{1,3}$/.test(above.text) &&
          above.size >= l0.size * 1.3 &&
          l0.y - above.y < above.size * 1.2
        ) {
          anchorY = above.y - above.size * 0.8;
        }
        const score = l0.size / body + (exact ? 1 : 0) + (n === target ? 0.25 : 0);
        if (!best || score > best.score) {
          best = {
            y: Math.max(0, anchorY),
            baseline: lines[last].y,
            size: l0.size,
            font: l0.font,
            score,
            text: cleanOutlineTitle(text),
          };
        }
        break;
      }
      const nx = nextLineBelow(lines, last);
      if (nx < 0) break;
      const next = lines[nx];
      if (Math.abs(next.size - l0.size) > 0.6 || next.y - lines[last].y > l0.size * 1.8) break;
      text = `${text} ${next.text}`;
      last = nx;
    }
  }
  return best;
}

function findHeadingByAlnum(p: DetPage, title: string, ctx: DetCtx): HeadingHit | null {
  const t = alnumKey(title);
  if (t.length < 3) return null;
  const lines = p.lines;
  for (let i = 0; i < lines.length; i++) {
    const l0 = lines[i];
    if (l0.size < ctx.stats.body * 0.95) continue;
    let text = l0.text;
    let last = i;
    for (let k = 0; k < 3; k++) {
      if (alnumKey(text) === t) {
        return { y: Math.max(0, l0.y - l0.size), baseline: lines[last].y, size: l0.size, font: l0.font, score: 0, text: cleanOutlineTitle(text) };
      }
      const nx = nextLineBelow(lines, last);
      if (nx < 0 || lines[nx].y - lines[last].y > Math.max(l0.size, lines[nx].size) * 2) break;
      text = `${text} ${lines[nx].text}`;
      last = nx;
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// Printed Contents parser (Roman, Roman+letter, lettered, Appendix, unnumbered, wrapped)
// ---------------------------------------------------------------------------

interface TocItem {
  title: string;
  printed: number;
  x: number;
  font: string;
  size: number;
  pageIdx: number;
  level: number;
}

interface ParsedContents {
  tocPages: Set<number>;
  entries: TocItem[];
  hasTitle: boolean;
}

const TOC_ENTRY_RE = /^(.*?[A-Za-zÀ-ɏ].*?)\s*(?:\.{2,}|…+|\s)\s*(\d{1,5})$/;
const CONTENTS_TITLE_RE = /^(?:table\s+of\s+)?contents(?:\s*\((?:cont(?:inued|'d|\.)?)\))?$/i;

/** Re-joins a title segment with a right-aligned page-number segment on the same row. */
function joinTocRows(lines: DetLine[]): DetLine[] {
  const out: DetLine[] = [];
  for (const l of lines) {
    const prev = out[out.length - 1];
    if (prev && prev.row === l.row && /^\d{1,5}$/.test(l.text)) {
      out[out.length - 1] = { ...prev, text: `${prev.text} ${l.text}`, xEnd: l.xEnd };
      continue;
    }
    out.push(l);
  }
  return out;
}

/**
 * Page number printed after a Contents title. Word TOC fields sometimes print a doubled tail
 * ("16969" for 169); the doubled suffix is dropped when the full value is out of range.
 */
function parsePrintedNumber(raw: string, maxPage: number): number | null {
  const n = Number(raw);
  if (n >= 1 && n <= maxPage) return n;
  for (let cut = raw.length - 1; cut >= 1; cut--) {
    const head = raw.slice(0, cut);
    const tail = raw.slice(cut);
    if (tail.length <= head.length && head.endsWith(tail)) {
      const v = Number(head);
      if (v >= 1 && v <= maxPage) return v;
    }
  }
  return null;
}

function parseContents(pages: DetPage[], ctx: DetCtx): ParsedContents {
  const numPages = ctx.stats.numPages;
  const limit = Math.min(pages.length, Math.max(12, Math.min(30, Math.ceil(numPages * 0.2))));
  const tocPages = new Set<number>();
  const items: TocItem[] = [];
  let inBlock = false;
  let anyTitle = false;

  for (const p of pages.slice(0, limit)) {
    const lines = joinTocRows(p.lines.filter((l) => !isBandNoise(l, p, ctx)));
    const hasTitle = lines.some((l) => CONTENTS_TITLE_RE.test(l.text.trim()));
    const entries: Array<TocItem & { y: number }> = [];
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i];
      const m = l.text.match(TOC_ENTRY_RE);
      if (!m) continue;
      let title = m[1].replace(/[.\s…]+$/, '').trim();
      const printed = parsePrintedNumber(m[2], numPages + 60);
      if (printed === null || title.length < 2) continue;
      // Wrapped entry: the previous line(s) share the font and size, carry no page number
      // and sit directly above (same indent, or a numbered first line with a hanging indent).
      let top = l;
      for (let j = i - 1; j >= 0 && j >= i - 2; j--) {
        const pl = lines[j];
        if (TOC_ENTRY_RE.test(pl.text) || CONTENTS_TITLE_RE.test(pl.text.trim())) break;
        if (pl.font !== l.font || Math.abs(pl.size - l.size) > 0.6) break;
        if (top.y - pl.y > l.size * 1.7 || top.y <= pl.y) break;
        const sameIndent = Math.abs(pl.x - l.x) <= 3;
        const hanging = pl.x < l.x && l.x - pl.x <= l.size * 4 && rankOfTitle(pl.text) !== null;
        if (!sameIndent && !hanging) break;
        title = `${pl.text} ${title}`;
        top = pl;
      }
      entries.push({
        title: cleanOutlineTitle(title),
        printed,
        x: top.x,
        y: top.y,
        font: l.font,
        size: l.size,
        pageIdx: p.idx,
        level: 1,
      });
    }
    let mono = 0;
    for (let i = 1; i < entries.length; i++) if (entries[i].printed >= entries[i - 1].printed) mono++;
    const monoOk = entries.length < 2 || mono / (entries.length - 1) >= 0.8;
    const qualifies =
      monoOk && (hasTitle ? entries.length >= 1 : inBlock ? entries.length >= 2 : entries.length >= 6);
    if (qualifies) {
      tocPages.add(p.idx);
      inBlock = true;
      if (hasTitle) anyTitle = true;
      items.push(...entries);
    } else if (inBlock) {
      inBlock = false;
    }
  }

  // Drop entries whose printed page goes backwards (tables of weightings, stray numbers).
  const kept: TocItem[] = [];
  let maxPrinted = 0;
  for (const e of items) {
    if (e.printed + 2 < maxPrinted) continue;
    kept.push(e);
    maxPrinted = Math.max(maxPrinted, e.printed);
  }
  if (kept.length === 0) return { tocPages, entries: [], hasTitle: anyTitle };

  // Levels: numbering rank, else indentation relative to the leftmost entry.
  const minX = Math.min(...kept.map((e) => e.x));
  const ranks = kept.map((e) => rankOfTitle(e.title) ?? (e.x <= minX + 4 ? 1 : 2));
  const distinct = [...new Set(ranks)].sort((a, b) => a - b);
  kept.forEach((e, i) => {
    e.level = Math.min(3, distinct.indexOf(ranks[i]) + 1);
  });
  return { tocPages, entries: kept, hasTitle: anyTitle };
}

// ---------------------------------------------------------------------------
// Font-statistics heading scan
// ---------------------------------------------------------------------------

interface HeadingCandidate {
  text: string;
  pageIdx: number;
  y: number;
  size: number;
  font: string;
  forced: boolean;
  chapterNum: number | null;
}

interface DetEntry {
  title: string;
  level: number;
  pageIdx: number;
  yRatio: number;
  source: OutlineEntry['source'];
  matched?: boolean;
  style?: string;
}

const styleKeyOf = (font: string, size: number): string => `${font}@${sizeBucket(size)}`;

/** Merges a heading with the lines directly below it in the same size. */
function mergeHeadingRun(lines: DetLine[], start: number, used: Set<number>): string {
  const first = lines[start];
  let text = first.text;
  let last = start;
  used.add(start);
  for (let n = 1; n < 4; n++) {
    const k = nextLineBelow(lines, last);
    if (k < 0 || used.has(k)) break;
    const c = lines[k];
    if (Math.abs(c.size - first.size) > 0.6) break;
    if (c.y - lines[last].y > first.size * 1.7) break;
    if (Math.abs(c.x - first.x) > first.size * 2 && !(c.x < first.xEnd && c.xEnd > first.x)) break;
    text = `${text} ${c.text}`;
    last = k;
    used.add(k);
  }
  return text;
}

function collectHeadingCandidates(pages: DetPage[], ctx: DetCtx, skip: Set<number>): HeadingCandidate[] {
  const { body, bodyFont } = ctx.stats;
  const out: HeadingCandidate[] = [];
  for (const p of pages) {
    if (skip.has(p.idx)) continue;
    const lines = p.lines;
    const used = new Set<number>();
    for (let i = 0; i < lines.length; i++) {
      if (used.has(i)) continue;
      const l = lines[i];
      if (isBandNoise(l, p, ctx)) continue;
      const big = l.size >= body * 1.18;
      const chapterLabel = l.text.match(CHAPTER_RE);
      const bareLabel = /^\d{1,3}$/.test(l.text) || (chapterLabel !== null && !chapterLabel[3].trim());

      // "1" (big) or "Part I" followed by a title line -> "1: Title" / "Part I: Title".
      if (bareLabel) {
        if (!big && !(chapterLabel && l.size >= body * 1.1)) continue;
        let ti = -1;
        for (let k = i + 1; k < Math.min(lines.length, i + 5); k++) {
          const c = lines[k];
          if (c.y - l.y > Math.max(l.size, c.size) * 1.6) break;
          if (/^\d{1,4}$/.test(c.text) || used.has(k)) continue;
          if (c.size >= body * 1.18 && !isBandNoise(c, p, ctx)) {
            ti = k;
            break;
          }
        }
        if (ti < 0) continue;
        used.add(i);
        const titleText = cleanOutlineTitle(mergeHeadingRun(lines, ti, used));
        if (!/[a-z]/i.test(titleText)) continue;
        out.push({
          text: `${l.text}: ${titleText}`,
          pageIdx: p.idx,
          y: Math.max(0, l.y - l.size * 0.8),
          size: lines[ti].size,
          font: lines[ti].font,
          forced: true,
          chapterNum: /^\d/.test(l.text) ? Number(l.text) : chapterNumOf(l.text),
        });
        continue;
      }

      const pattern = chapterLabel !== null || COLON_CHAPTER_RE.test(l.text);
      const forced =
        pattern &&
        l.text.length <= 120 &&
        !/[.,;]$/.test(l.text) &&
        (l.size >= body * 1.1 || (l.size >= body * 0.95 && l.font !== bodyFont && l.text.length <= 90));
      if (!big && !forced) continue;
      const text = cleanOutlineTitle(mergeHeadingRun(lines, i, used));
      if (!forced) {
        if (text.length < 3 || text.length > 140 || !/[a-z]/i.test(text)) continue;
        if (/[,;]$/.test(text) || LABEL_STOP_RE.test(text)) continue;
        if (text.split(' ').length > 18) continue;
      }
      out.push({
        text,
        pageIdx: p.idx,
        y: Math.max(0, l.y - l.size),
        size: l.size,
        font: l.font,
        forced,
        chapterNum: chapterNumOf(text),
      });
    }
  }
  return out;
}

/** Style, recurring-label and call-out filters applied to raw heading candidates. */
function filterHeadingCandidates(cands: HeadingCandidate[], ctx: DetCtx): HeadingCandidate[] {
  const stylePages = new Map<string, Set<number>>();
  const textPages = new Map<string, Set<number>>();
  // Label text without its numbering -> pages where it is unnumbered / numbered.
  const labelPages = new Map<string, { plain: Set<number>; numbered: Set<number> }>();
  const capsFirst = new Map<string, number>();
  for (const c of cands) {
    const sk = styleKeyOf(c.font, c.size);
    if (!stylePages.has(sk)) stylePages.set(sk, new Set());
    stylePages.get(sk)!.add(c.pageIdx);
    const tk = normTitle(c.text);
    if (!textPages.has(tk)) textPages.set(tk, new Set());
    textPages.get(tk)!.add(c.pageIdx);
    const lk = normTitle(stripNumbering(c.text));
    if (!labelPages.has(lk)) labelPages.set(lk, { plain: new Set(), numbered: new Set() });
    const lp = labelPages.get(lk)!;
    (rankOfTitle(c.text) === null ? lp.plain : lp.numbered).add(c.pageIdx);
    if (c.text === c.text.toUpperCase() && /[A-Z]/.test(c.text)) {
      const fw = c.text.split(/\s+/)[0];
      capsFirst.set(fw, (capsFirst.get(fw) ?? 0) + 1);
    }
  }
  const smallDoc = ctx.stats.numPages < 6;
  return cands.filter((c) => {
    if (c.forced) return true;
    // Chart titles and call-outs use one-off embedded fonts.
    if (!smallDoc && (stylePages.get(styleKeyOf(c.font, c.size))?.size ?? 0) < 3) return false;
    // Recurring labels ("Summary", "Key term") unless numbered ("3. Deficiencies").
    if ((textPages.get(normTitle(c.text))?.size ?? 0) >= 3 && rankOfTitle(c.text) === null) return false;
    // A label that is mostly unnumbered elsewhere stays a label even when one chapter numbers
    // it ("4. Knowledge Diagnostic" vs fifteen plain "Knowledge Diagnostic" headings).
    const label = labelPages.get(normTitle(stripNumbering(c.text)));
    if (label && label.plain.size >= 3 && label.plain.size >= label.numbered.size) return false;
    if (c.text === c.text.toUpperCase() && /[A-Z]/.test(c.text)) {
      if ((capsFirst.get(c.text.split(/\s+/)[0]) ?? 0) >= 4) return false;
    }
    return true;
  });
}

function levelHeadingCandidates(cands: HeadingCandidate[], maxLevels: number): Array<HeadingCandidate & { level: number }> {
  const sizes = [...new Set(cands.map((c) => sizeBucket(c.size)))].sort((a, b) => b - a);
  const forced = cands.filter((c) => c.forced);
  let leveled: Array<HeadingCandidate & { level: number }>;
  if (forced.length > 0) {
    const forcedSize = Math.min(...forced.map((c) => c.size));
    const smaller = sizes.filter((s) => s < forcedSize - 0.6);
    leveled = cands.map((c) => ({
      ...c,
      level: c.forced || c.size >= forcedSize - 0.6 ? 1 : 2 + smaller.indexOf(sizeBucket(c.size)),
    }));
  } else {
    leveled = cands.map((c) => ({ ...c, level: sizes.indexOf(sizeBucket(c.size)) + 1 }));
  }
  leveled = leveled.filter((c) => c.level >= 1 && c.level <= maxLevels);
  // A heading repeated at the top of the next page ("... (continued)") collapses into the first.
  return leveled.filter(
    (c, i) =>
      !leveled
        .slice(Math.max(0, i - 3), i)
        .some((p) => p.level === c.level && normTitle(p.text) === normTitle(c.text) && c.pageIdx - p.pageIdx <= 2),
  );
}

function scanHeadings(pages: DetPage[], ctx: DetCtx, skip: Set<number>): DetEntry[] {
  const filtered = filterHeadingCandidates(collectHeadingCandidates(pages, ctx, skip), ctx);
  if (filtered.length === 0) return [];
  const heights = new Map(pages.map((p) => [p.idx, p.height]));
  for (let maxLevels = 3; maxLevels >= 1; maxLevels--) {
    const leveled = levelHeadingCandidates(filtered, maxLevels);
    if (leveled.length === 0) return [];
    // Density guard: too many entries on one level or one page means body-like text slipped in.
    const perLevel = new Map<number, number>();
    const perPage = new Map<number, number>();
    for (const c of leveled) {
      perLevel.set(c.level, (perLevel.get(c.level) ?? 0) + 1);
      perPage.set(c.pageIdx, (perPage.get(c.pageIdx) ?? 0) + 1);
    }
    const tooDense =
      [...perLevel.values()].some((n) => n > 120) || [...perPage.values()].some((n) => n > 8);
    const deepest = Math.max(...leveled.map((c) => c.level));
    if (tooDense && deepest > 1) continue;
    const entries: DetEntry[] = leveled.map((c) => ({
      title: c.text,
      level: c.level,
      pageIdx: c.pageIdx,
      yRatio: c.y / (heights.get(c.pageIdx) ?? 1),
      source: 'heading',
    }));
    const asOutline = entries
      .filter((e) => e.level === 1)
      .map((e, i) => ({
        id: String(i),
        title: e.title,
        level: 1,
        pageNumber: e.pageIdx + 1,
        yOffset: e.pageIdx * 1000 + e.yRatio * 900,
        source: 'heading' as const,
      }));
    if (isNoisyOutline(asOutline, { totalPages: ctx.stats.numPages })) return [];
    return entries;
  }
  return [];
}

// ---------------------------------------------------------------------------
// Contents resolution: printed page -> PDF page, exact heading match, real y
// ---------------------------------------------------------------------------

function calibrateOffset(pages: DetPage[], toc: ParsedContents, ctx: DetCtx): number | null {
  const lastToc = toc.tocPages.size > 0 ? Math.max(...toc.tocPages) : -1;
  for (const e of toc.entries.slice(0, 4)) {
    const from = lastToc + 1;
    const to = Math.min(pages.length, from + 80);
    for (let idx = from; idx < to; idx++) {
      const h = findHeadingOnPage(pages[idx], e.title, ctx);
      if (h && h.size >= ctx.stats.body * 1.1) return idx - (e.printed - 1);
    }
  }
  return null;
}

function resolveContents(
  pages: DetPage[],
  toc: ParsedContents,
  ctx: DetCtx,
  chapterCands: HeadingCandidate[],
): DetEntry[] {
  const out: DetEntry[] = [];
  const n = pages.length;
  let prevIdx = 0;
  let prevBaseline = -1;
  let prevRatio = 0;
  for (const e of toc.entries) {
    const expected = Math.max(0, Math.min(n - 1, printedToIdx(ctx.bands, e.printed)));
    let hit: (HeadingHit & { idx: number }) | null = null;
    for (const d of [0, 1, -1, 2, 3, -2]) {
      const idx = expected + d;
      if (idx < prevIdx || idx >= n || toc.tocPages.has(idx)) continue;
      const h = findHeadingOnPage(pages[idx], e.title, ctx, idx === prevIdx ? prevBaseline : -1);
      if (h) {
        hit = { ...h, idx };
        break;
      }
    }
    // Chapters: a big "N" + title page with the same chapter number.
    const num = e.level === 1 ? chapterNumOf(e.title) : null;
    if (!hit && num !== null) {
      const c = chapterCands.find(
        (cand) =>
          cand.forced &&
          cand.chapterNum === num &&
          cand.pageIdx >= prevIdx &&
          !toc.tocPages.has(cand.pageIdx) &&
          Math.abs(cand.pageIdx - expected) <= 6,
      );
      if (c) {
        hit = { y: c.y, baseline: c.y + c.size, size: c.size, font: c.font, score: 0, text: c.text, idx: c.pageIdx };
      }
    }
    // Wording differs slightly between Contents and heading ("departments" vs "department").
    if (!hit) {
      for (const d of [0, 1]) {
        const idx = expected + d;
        if (idx < prevIdx || idx >= n || toc.tocPages.has(idx)) continue;
        const h = findHeadingOnPage(pages[idx], e.title, ctx, idx === prevIdx ? prevBaseline : -1, 'fuzzy');
        if (h) {
          hit = { ...h, idx };
          break;
        }
      }
    }
    let idx: number;
    let ratio: number;
    if (hit) {
      idx = hit.idx;
      ratio = hit.y / pages[idx].height;
    } else {
      idx = Math.max(prevIdx, expected);
      ratio = idx === prevIdx ? prevRatio : 0;
    }
    out.push({
      title: e.title,
      level: e.level,
      pageIdx: idx,
      yRatio: ratio,
      source: 'toc',
      matched: Boolean(hit),
      style: hit ? styleKeyOf(hit.font, hit.size) : undefined,
    });
    if (idx !== prevIdx) prevBaseline = -1;
    if (hit) prevBaseline = hit.baseline;
    prevIdx = idx;
    prevRatio = ratio;
  }
  return out;
}

/** Adds scan headings that share the style of the resolved Contents headings of a level. */
function augmentWithHeadings(resolved: DetEntry[], scan: HeadingCandidate[], pages: DetPage[]): DetEntry[] {
  const heights = new Map(pages.map((p) => [p.idx, p.height]));
  const additions: DetEntry[] = [];
  const levels = [...new Set(resolved.map((e) => e.level))];
  for (const level of levels) {
    const matched = resolved.filter((e) => e.level === level && e.matched && e.style);
    if (matched.length === 0) continue;
    const styleCounts = new Map<string, number>();
    for (const e of matched) styleCounts.set(e.style!, (styleCounts.get(e.style!) ?? 0) + 1);
    let style = '';
    let count = 0;
    for (const [s, c] of styleCounts) {
      if (c > count) {
        style = s;
        count = c;
      }
    }
    if (count < matched.length * 0.5) continue;
    const numbered = matched.filter((e) => rankOfTitle(e.title) !== null).length;
    const requireNumbering = numbered >= matched.length * 0.7;
    for (const c of scan) {
      if (styleKeyOf(c.font, c.size) !== style) continue;
      if (requireNumbering && rankOfTitle(c.text) === null) continue;
      const ratio = c.y / (heights.get(c.pageIdx) ?? 1);
      const key = normTitle(stripNumbering(c.text));
      const dup = [...resolved, ...additions].some(
        (e) =>
          e.pageIdx === c.pageIdx &&
          (Math.abs(e.yRatio - ratio) < 0.015 || normTitle(stripNumbering(e.title)) === key),
      );
      if (dup) continue;
      additions.push({ title: c.text, level, pageIdx: c.pageIdx, yRatio: ratio, source: 'heading' });
    }
  }
  if (additions.length === 0) return resolved;
  const merged = [...resolved, ...additions];
  const order = new Map(merged.map((e, i) => [e, i]));
  merged.sort((a, b) => a.pageIdx - b.pageIdx || a.yRatio - b.yRatio || order.get(a)! - order.get(b)!);
  return merged;
}

function dedupeEntries(entries: DetEntry[]): DetEntry[] {
  const out: DetEntry[] = [];
  for (const e of entries) {
    const dup = out.some(
      (o) =>
        o.pageIdx === e.pageIdx &&
        o.level === e.level &&
        o.title === e.title &&
        Math.abs(o.yRatio - e.yRatio) < 0.01,
    );
    if (!dup) out.push(e);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Slide-deck PDFs (landscape pages, large body text)
// ---------------------------------------------------------------------------

function isSlideDeck(pages: DetPage[], stats: DocStats): boolean {
  const withText = pages.filter((p) => p.lines.length > 0);
  if (withText.length < 3) return false;
  const landscape = pages.filter((p) => p.width > p.height * 1.05).length;
  if (landscape < pages.length * 0.7) return false;
  if (stats.body >= 18) return true;
  const counts = withText.map((p) => p.lines.length).sort((a, b) => a - b);
  return counts[Math.floor(counts.length / 2)] <= 25;
}

const CONTINUED_RE = /\b(?:continued|cont'?d|cont\.)/i;

/**
 * One title per slide (the largest line in the top 35% of the page). "Chapter N" / "N: Title"
 * slides become level-1 chapters; every other slide title is stored as a level-2 'slide' entry,
 * which the drawer keeps hidden like PPTX slides.
 */
function detectSlideTitles(pages: DetPage[], ctx: DetCtx): DetEntry[] {
  const body = ctx.stats.body;
  const out: DetEntry[] = [];
  let prevKey = '';
  for (const p of pages) {
    let best = -1;
    for (let i = 0; i < p.lines.length; i++) {
      const l = p.lines[i];
      if (l.y > p.height * 0.35 || l.size < body * 1.1 || isBandNoise(l, p, ctx)) continue;
      if (!/[a-z]/i.test(l.text) || /^\d{1,4}$/.test(l.text)) continue;
      const cur = best >= 0 ? p.lines[best] : null;
      if (!cur || l.size > cur.size + 0.6) best = i;
    }
    if (best < 0) continue;
    const l = p.lines[best];
    const title = cleanOutlineTitle(mergeHeadingRun(p.lines, best, new Set()));
    if (title.length < 2 || title.length > 140) continue;
    const key = normTitle(title.replace(/[-–—:(]*\s*(?:continued|cont'?d|cont\.)\)?:?\s*$/i, ''));
    if (CONTINUED_RE.test(title) || key === prevKey) {
      prevKey = key;
      continue;
    }
    prevKey = key;
    const chapter = CHAPTER_RE.test(title) || COLON_CHAPTER_RE.test(title);
    out.push({
      title,
      level: chapter ? 1 : 2,
      pageIdx: p.idx,
      yRatio: Math.max(0, l.y - l.size) / p.height,
      source: chapter ? 'heading' : 'slide',
    });
  }
  return out;
}

/** Contents/heading detection for a document without usable bookmarks. */
function detectFromPages(
  pages: DetPage[],
  numPages: number,
  opts: { skipContents?: boolean },
): DetEntry[] {
  const stats = computeDocStats(pages, numPages);
  const ctx: DetCtx = { stats, bands: { noise: new Set(), printed: [], calibratedOffset: null } };
  ctx.bands = analyseBands(pages);

  const toc: ParsedContents = opts.skipContents
    ? { tocPages: new Set(), entries: [], hasTitle: false }
    : parseContents(pages, ctx);
  const tocUsable = toc.entries.length >= 3 || (toc.hasTitle && toc.entries.length >= 1);
  const rawCands = collectHeadingCandidates(pages, ctx, toc.tocPages);

  if (tocUsable) {
    if (ctx.bands.printed.length === 0) ctx.bands.calibratedOffset = calibrateOffset(pages, toc, ctx);
    const resolved = resolveContents(pages, toc, ctx, rawCands);
    const matchedShare = resolved.filter((e) => e.matched).length / Math.max(1, resolved.length);
    if (matchedShare >= 0.25 || resolved.length < 6) {
      const augmented = augmentWithHeadings(resolved, filterHeadingCandidates(rawCands, ctx), pages);
      return dedupeEntries(augmented);
    }
    // Most Contents titles were not found: the "Contents" was probably a table; try headings.
    const scanned = scanHeadings(pages, ctx, toc.tocPages);
    return scanned.length > 0 ? scanned : dedupeEntries(resolved);
  }
  if (isSlideDeck(pages, stats)) {
    const slides = detectSlideTitles(pages, ctx);
    if (slides.length > 0) return slides;
  }
  return scanHeadings(pages, ctx, toc.tocPages);
}

// ---------------------------------------------------------------------------
// Embedded bookmarks
// ---------------------------------------------------------------------------

interface RawBookmark {
  title: string;
  level: number;
  pageIdx: number;
  /** Destination top in PDF user space (bottom-up), null when the destination has none. */
  topPt: number | null;
}

async function resolveDestination(
  pdf: PDFDocumentProxy,
  dest: string | unknown[] | null | undefined,
): Promise<{ pageIdx: number; topPt: number | null } | null> {
  try {
    let destArray: unknown[] | null = null;
    if (typeof dest === 'string') {
      destArray = (await pdf.getDestination(dest)) as unknown[] | null;
    } else if (Array.isArray(dest)) {
      destArray = dest;
    }
    if (!destArray || destArray.length === 0 || destArray[0] == null) return null;
    let pageIdx = -1;
    if (typeof destArray[0] === 'number') {
      pageIdx = destArray[0];
    } else if (typeof destArray[0] === 'object') {
      pageIdx = await pdf.getPageIndex(destArray[0] as Parameters<PDFDocumentProxy['getPageIndex']>[0]);
    }
    if (pageIdx < 0 || pageIdx >= pdf.numPages) return null;
    const fitName = (destArray[1] as { name?: string } | undefined)?.name;
    let topPt: number | null = null;
    if (fitName === 'XYZ' && typeof destArray[3] === 'number') topPt = destArray[3];
    else if ((fitName === 'FitH' || fitName === 'FitBH') && typeof destArray[2] === 'number') topPt = destArray[2];
    else if (fitName === 'FitR' && typeof destArray[5] === 'number') topPt = destArray[5];
    return { pageIdx, topPt };
  } catch {
    return null;
  }
}

async function collectRawBookmarks(pdf: PDFDocumentProxy): Promise<RawBookmark[]> {
  const rawOutline = (await pdf.getOutline().catch(() => null)) as OutlineNodeLike[] | null;
  if (!rawOutline || rawOutline.length === 0) return [];
  const out: RawBookmark[] = [];
  const walk = async (nodes: OutlineNodeLike[], level: number) => {
    for (const node of nodes) {
      const title = cleanOutlineTitle(node.title ?? '');
      if (title) {
        const resolved = await resolveDestination(pdf, node.dest);
        if (resolved) out.push({ title, level, pageIdx: resolved.pageIdx, topPt: resolved.topPt });
      }
      if (node.items && node.items.length > 0) await walk(node.items, level + 1);
    }
  };
  await walk(rawOutline, 1);
  return out;
}

/**
 * Bookmark trees are author-made, so only reject degenerate ones: every entry on one page of a
 * multi-page document, or almost only generic titles ("Page 3", "Slide 4").
 */
function isDegenerateBookmarkTree(entries: ReadonlyArray<{ title: string; pageIdx: number }>, numPages: number): boolean {
  if (entries.length === 0) return true;
  if (numPages > 1 && entries.length >= 3 && new Set(entries.map((e) => e.pageIdx)).size === 1) return true;
  const generic = entries.filter((e) => isGenericChapterTitle(e.title)).length;
  return generic >= entries.length * 0.8;
}

const MAX_SNAP_PAGES = 400;

async function snapBookmarks(
  pdf: PDFDocumentProxy,
  raw: RawBookmark[],
  options?: ExtractPdfOutlineOptions,
): Promise<DetEntry[]> {
  const destPages = [...new Set(raw.map((b) => b.pageIdx))].sort((a, b) => a - b).slice(0, MAX_SNAP_PAGES);
  const pageMap = new Map<number, DetPage>();
  for (const idx of destPages) {
    try {
      const page = await pdf.getPage(idx + 1);
      pageMap.set(idx, await extractDetPage(page, idx, options?.cropRectsPt?.[idx]));
      page.cleanup();
    } catch {
      // unreadable page: keep the destination position
    }
  }
  const loaded = [...pageMap.values()];
  const ctx: DetCtx = {
    stats: computeDocStats(loaded, pdf.numPages),
    bands: { noise: new Set(), printed: [], calibratedOffset: null },
  };
  ctx.bands = analyseBands(loaded);

  const out: DetEntry[] = [];
  for (const b of raw) {
    const p = pageMap.get(b.pageIdx);
    let title = b.title;
    let yPt: number | null = null;
    let height = 1;
    if (p) {
      height = p.height;
      if (b.topPt !== null) {
        const fromTop = p.fullHeight - b.topPt;
        if (fromTop >= 0 && fromTop <= p.fullHeight) yPt = Math.max(0, Math.min(p.height, fromTop - p.cropY));
      }
      // Snap to the visible heading (fixes out-of-range tops and glyphs lost in the bookmark).
      const h = findHeadingOnPage(p, title, ctx) ?? findHeadingByAlnum(p, title, ctx);
      if (h) {
        if (yPt === null || Math.abs(h.y - yPt) < p.height * 0.5) yPt = h.y;
        if (alnumKey(h.text) === alnumKey(title)) title = h.text;
      }
    } else if (b.topPt !== null) {
      try {
        const page = await pdf.getPage(b.pageIdx + 1);
        const vpH = page.getViewport({ scale: 1 }).height;
        if (b.topPt >= 0 && b.topPt <= vpH) {
          yPt = vpH - b.topPt;
          height = vpH;
        }
      } catch {
        // ignore
      }
    }
    out.push({
      title,
      level: Math.min(3, Math.max(1, b.level)),
      pageIdx: b.pageIdx,
      yRatio: yPt === null ? 0 : yPt / Math.max(1, height),
      source: 'bookmark',
    });
  }
  return out;
}

function toOutlineEntries(
  entries: DetEntry[],
  options: ExtractPdfOutlineOptions | undefined,
  prefix: string,
): OutlineEntry[] {
  return entries.map((e, i) => {
    const yRatio = roundRatio(e.yRatio);
    return {
      id: makeOutlineId(prefix, i),
      title: e.title,
      level: Math.min(3, Math.max(1, e.level)),
      pageNumber: e.pageIdx + 1,
      yOffset: estimateWorldY(e.pageIdx, yRatio, options),
      yRatio,
      printoutId: options?.printoutId,
      source: e.source,
    };
  });
}

// ---------------------------------------------------------------------------
// Visibility, hierarchy and jump resolution (drawer + editor)
// ---------------------------------------------------------------------------

export interface OutlineRejection {
  entry: OutlineEntry;
  reason: string;
}

export interface VisibleChaptersResult {
  /** Visible entries in world (document) order; levels 1-3. */
  visibleChapters: OutlineEntry[];
  rejections: OutlineRejection[];
  /** Visible non-manual level-1 entries. */
  chapterCount: number;
  /** Visible non-manual entries below level 1 (sections and sub-sections, front matter included). */
  sectionCount: number;
  /** Visible manual bookmarks. */
  bookmarkCount: number;
}

const TRUSTED_SUBLEVEL_SOURCES = new Set<OutlineEntry['source']>(['bookmark', 'toc', 'heading', 'pptx-section']);

/**
 * Single source of truth for the Contents drawer list, its counts and its empty state.
 * - Bookmark, Contents and heading entries keep levels 1-3.
 * - PPTX slide entries below a section stay hidden (one row per slide is too long).
 * - Generic titles ("Page 3") are rejected for heuristic sources at every level.
 * - The density/noise fallback only applies to heuristic level-1 headings; author bookmarks and
 *   printed Contents are never discarded for being long.
 * Pass `placedPages` to order entries by their live world position.
 */
export function getVisibleChaptersWithDebug(
  outline: ReadonlyArray<OutlineEntry>,
  opts?: { placedPages?: ReadonlyArray<PlacedPageRect> },
): VisibleChaptersResult {
  const rejections: OutlineRejection[] = [];
  let kept: OutlineEntry[] = [];

  for (const e of outline) {
    if (e.source === 'manual') {
      kept.push(e);
      continue;
    }
    const level = e.level ?? 1;
    if (e.visibleSubheading && level !== 1) {
      kept.push(e);
      continue;
    }
    if (level > 3) {
      rejections.push({ entry: e, reason: `level-${level}-too-deep` });
      continue;
    }
    if (level > 1 && e.source === 'slide') {
      rejections.push({ entry: e, reason: 'slide-entry-hidden' });
      continue;
    }
    if (level > 1 && !TRUSTED_SUBLEVEL_SOURCES.has(e.source)) {
      rejections.push({ entry: e, reason: `level-${level}-untrusted-${e.source}` });
      continue;
    }
    if ((e.source === 'heading' || e.source === 'ocr') && isGenericChapterTitle(e.title)) {
      rejections.push({ entry: e, reason: 'generic-auto-title' });
      continue;
    }
    kept.push(e);
  }

  const heuristicL1 = kept.filter((e) => (e.source === 'heading' || e.source === 'ocr') && e.level === 1);
  if (heuristicL1.length > 0 && isNoisyOutline(heuristicL1)) {
    const next: OutlineEntry[] = [];
    for (const e of kept) {
      if ((e.source === 'heading' || e.source === 'ocr') && !e.visibleSubheading) {
        rejections.push({ entry: e, reason: 'noisy-heading-outline' });
      } else {
        next.push(e);
      }
    }
    kept = next;
  }

  const placed = opts?.placedPages;
  const order = new Map(kept.map((e, i) => [e.id, i]));
  const worldY = new Map(
    kept.map((e) => [e.id, placed && placed.length > 0 ? resolveOutlineEntryWorldY(e, placed) : e.yOffset]),
  );
  const visibleChapters = [...kept].sort(
    (a, b) => (worldY.get(a.id) ?? 0) - (worldY.get(b.id) ?? 0) || (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0),
  );
  let chapterCount = 0;
  let sectionCount = 0;
  let bookmarkCount = 0;
  for (const e of visibleChapters) {
    if (e.source === 'manual') bookmarkCount++;
    else if ((e.level ?? 1) <= 1) chapterCount++;
    else sectionCount++;
  }
  return { visibleChapters, rejections, chapterCount, sectionCount, bookmarkCount };
}

export function getVisibleChapters(
  outline: ReadonlyArray<OutlineEntry>,
  opts?: { placedPages?: ReadonlyArray<PlacedPageRect> },
): OutlineEntry[] {
  return getVisibleChaptersWithDebug(outline, opts).visibleChapters;
}

export interface OutlineTreeNode {
  entry: OutlineEntry;
  depth: number;
  children: OutlineTreeNode[];
}

/**
 * Groups visible entries (in document order) into a tree: each entry adopts the following
 * entries of a deeper level. Entries before the first chapter (front matter) stay at the root.
 * Manual bookmarks never adopt children; they sit inside the chapter or section they fall in
 * (never below a level-3 detail entry).
 */
export function buildOutlineTree(entries: ReadonlyArray<OutlineEntry>): OutlineTreeNode[] {
  const roots: OutlineTreeNode[] = [];
  const stack: OutlineTreeNode[] = [];
  for (const entry of entries) {
    const level = Math.max(1, Math.min(3, entry.level ?? 1));
    if (entry.source === 'manual') {
      const parent = [...stack].reverse().find((n) => Math.max(1, Math.min(3, n.entry.level ?? 1)) < 3);
      const node: OutlineTreeNode = { entry, depth: parent ? parent.depth + 1 : 0, children: [] };
      if (parent) parent.children.push(node);
      else roots.push(node);
      continue;
    }
    while (stack.length > 0 && Math.max(1, Math.min(3, stack[stack.length - 1].entry.level ?? 1)) >= level) {
      stack.pop();
    }
    const parent = stack[stack.length - 1];
    const node: OutlineTreeNode = { entry, depth: parent ? parent.depth + 1 : 0, children: [] };
    if (parent) parent.children.push(node);
    else roots.push(node);
    stack.push(node);
  }
  return roots;
}

/** Ids of the ancestors of `entryId` in the tree (outermost first), or [] when absent. */
export function findOutlineAncestorIds(tree: ReadonlyArray<OutlineTreeNode>, entryId: string): string[] {
  const path: string[] = [];
  const visit = (nodes: ReadonlyArray<OutlineTreeNode>): boolean => {
    for (const n of nodes) {
      if (n.entry.id === entryId) return true;
      path.push(n.entry.id);
      if (visit(n.children)) return true;
      path.pop();
    }
    return false;
  };
  return visit(tree) ? [...path] : [];
}

/**
 * World Y of an outline entry against the live page layout (`stage.getPlacedPages()`):
 * content top + yRatio x content height. Legacy entries without yRatio keep their stored
 * yOffset when it still lies on the page, else jump to the page's content top.
 */
export function resolveOutlineEntryWorldY(
  entry: OutlineEntry,
  placedPages: ReadonlyArray<PlacedPageRect>,
): number {
  const hasRatio = typeof entry.yRatio === 'number' && Number.isFinite(entry.yRatio);
  if (!entry.printoutId || (entry.source === 'manual' && !hasRatio)) return entry.yOffset;
  const rect = placedPages.find(
    (r) => r.printoutId === entry.printoutId && r.pageIndex === entry.pageNumber - 1,
  );
  if (!rect) return entry.yOffset;
  const top = rect.contentY ?? rect.y;
  const height = rect.contentHeight ?? rect.height;
  if (hasRatio) return top + clamp01(entry.yRatio as number) * height;
  if (entry.yOffset >= rect.y && entry.yOffset <= rect.y + rect.height) return entry.yOffset;
  return top;
}

/**
 * The entry to highlight for a reading position: the last of `visibleEntries` (from
 * getVisibleChapters) whose resolved world Y is at or above `currentWorldY + lookahead`, else
 * the first entry. Use it for the drawer's active row and for a scroll-spy.
 */
export function findActiveOutlineEntry(
  visibleEntries: ReadonlyArray<OutlineEntry>,
  currentWorldY: number,
  placedPages?: ReadonlyArray<PlacedPageRect>,
  lookahead = 80,
): OutlineEntry | null {
  if (visibleEntries.length === 0) return null;
  const withY = visibleEntries.map((entry, i) => ({
    entry,
    i,
    y: placedPages && placedPages.length > 0 ? resolveOutlineEntryWorldY(entry, placedPages) : entry.yOffset,
  }));
  withY.sort((a, b) => a.y - b.y || a.i - b.i);
  let active = withY[0].entry;
  for (const item of withY) {
    if (item.y <= currentWorldY + lookahead) active = item.entry;
    else break;
  }
  return active;
}

/**
 * World content top and height of each page of one printout (index = 0-based page), taken from
 * the stage's live layout. Pass both to extractPdfOutline as `pageOffsets` / `pageHeights`.
 */
export function placedPageMetricsForPrintout(
  placedPages: ReadonlyArray<PlacedPageRect>,
  printoutId: string,
): { pageOffsets: number[]; pageHeights: number[] } {
  const pageOffsets: number[] = [];
  const pageHeights: number[] = [];
  for (const r of placedPages) {
    if (r.printoutId !== printoutId || r.pageIndex < 0) continue;
    pageOffsets[r.pageIndex] = r.contentY ?? r.y;
    pageHeights[r.pageIndex] = r.contentHeight ?? r.height;
  }
  return { pageOffsets, pageHeights };
}

/**
 * How to re-run Contents detection for an existing printout, or null when it should be left
 * alone: already at OUTLINE_ALGO_VERSION, an Office/image printout (their Contents come from the
 * source document) or a OneNote section slice that does not start at page 1.
 */
export function getOutlineRefreshPlan(printout: PrintoutPlacement): {
  blobId: string;
  cropRectsPt?: Array<PdfRectPt | undefined>;
  /** Drop entries past this page (the printout shows only the first N pages of the file). */
  pageLimit?: number;
} | null {
  if ((printout.outlineVersion ?? 0) >= OUTLINE_ALGO_VERSION) return null;
  if (printout.kind !== 'pdf') return null;
  const range = printout.pageRange;
  if (range && range[0] !== 1) return null;
  return {
    blobId: printout.canonicalPdfBlobId ?? printout.blobId,
    // Relinked original PDFs show whole pages; flattened OneNote pages show their crop rect.
    cropRectsPt: printout.isOriginalBase ? undefined : printout.pageTransforms?.map((t) => t.rectPt),
    pageLimit: range ? Math.max(1, range[1] - range[0] + 1) : undefined,
  };
}

/**
 * Re-extracts one printout's Contents against the live layout (heal / version upgrade path).
 * Returns [] when the printout has no refresh plan. Merge the result with
 * {@link mergeOutlineForPrintout} and stamp `outlineVersion: OUTLINE_ALGO_VERSION`.
 */
export async function reextractPrintoutOutline(
  bytes: ArrayBuffer | Uint8Array,
  printout: PrintoutPlacement,
  placedPages: ReadonlyArray<PlacedPageRect>,
  opts?: { geminiApiKey?: string },
): Promise<OutlineEntry[]> {
  const plan = getOutlineRefreshPlan({ ...printout, outlineVersion: undefined });
  if (!plan) return [];
  const metrics = placedPageMetricsForPrintout(placedPages, printout.id);
  const extracted = await extractPdfOutline(bytes, {
    printoutId: printout.id,
    pageOffsets: metrics.pageOffsets.length > 0 ? metrics.pageOffsets : undefined,
    pageHeights: metrics.pageHeights.length > 0 ? metrics.pageHeights : undefined,
    baseYOffset: printout.y,
    geminiApiKey: opts?.geminiApiKey,
    cropRectsPt: plan.cropRectsPt,
  });
  return plan.pageLimit ? extracted.filter((e) => e.pageNumber <= plan.pageLimit!) : extracted;
}

/**
 * Replaces one printout's automatic Contents entries with a fresh extraction. Manual bookmarks
 * and every other printout's entries are kept untouched; automatic entries that name no printout
 * (legacy data) are treated as this printout's. The result is in world order.
 */
export function mergeOutlineForPrintout(
  existing: ReadonlyArray<OutlineEntry> | undefined,
  printoutId: string,
  extracted: ReadonlyArray<OutlineEntry>,
): OutlineEntry[] {
  const kept = (existing ?? []).filter(
    (e) => e.source === 'manual' || (e.printoutId !== undefined && e.printoutId !== printoutId),
  );
  const fresh = extracted.map((e) => (e.printoutId === printoutId ? e : { ...e, printoutId }));
  const merged = [...kept, ...fresh];
  const order = new Map(merged.map((e, i) => [e, i]));
  merged.sort((a, b) => a.yOffset - b.yOffset || order.get(a)! - order.get(b)!);
  return merged;
}

/**
 * Noise check for heuristic outlines. Only 'heading' and 'ocr' entries are judged on density
 * (many level-1 entries per page, on consecutive pages, > 30 chapters, half the pages);
 * bookmarks and printed Contents are author-made and never noisy for being long.
 */
export function isNoisyOutline(
  entries: ReadonlyArray<OutlineEntry>,
  opts?: { totalPages?: number; contentsChapterCount?: number },
): boolean {
  const heuristic = entries.filter((e) => e.source === 'heading' || e.source === 'ocr');
  if (heuristic.length === 0) return false;
  if (heuristic.some((e) => isGenericChapterTitle(e.title))) return true;
  const level1 = heuristic.filter((e) => e.level === 1);
  if (level1.length === 0) return false;

  const pageCounts = new Map<number, number>();
  for (const e of level1) pageCounts.set(e.pageNumber, (pageCounts.get(e.pageNumber) ?? 0) + 1);
  for (const count of pageCounts.values()) if (count >= 5) return true;

  if (level1.length > 30) return true;

  if (level1.length >= 4) {
    const sortedPages = Array.from(new Set(level1.map((e) => e.pageNumber))).sort((a, b) => a - b);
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

  if (opts?.totalPages && opts.totalPages >= 6 && level1.length >= Math.ceil(opts.totalPages * 0.5)) {
    return true;
  }
  if (
    opts?.contentsChapterCount !== undefined &&
    opts.contentsChapterCount > 0 &&
    level1.length > opts.contentsChapterCount + 2
  ) {
    return true;
  }

  const perPrintout = new Map<string, number>();
  for (const e of level1) {
    const key = e.printoutId ?? '';
    const prev = perPrintout.get(key) ?? 0;
    if (e.pageNumber < prev) return true;
    perPrintout.set(key, e.pageNumber);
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
      const chNum = chapterNumOf(entry.title);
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

/**
 * Preserves user-created manual bookmarks/overrides when replacing an automated outline.
 * Prefer {@link mergeOutlineForPrintout}, which also keeps other printouts' entries.
 */
export function mergeOutlinePreservingManual(
  existingOutline: ReadonlyArray<OutlineEntry> | undefined,
  nextOutline: OutlineEntry[],
): OutlineEntry[] {
  const manuals = (existingOutline ?? []).filter((e) => e.source === 'manual');
  if (manuals.length === 0) return nextOutline;
  const merged = [...nextOutline, ...manuals];
  const order = new Map(merged.map((e, i) => [e, i]));
  merged.sort((a, b) => a.yOffset - b.yOffset || order.get(a)! - order.get(b)!);
  return merged;
}

/**
 * Transfers an original PDF's outline onto a OneNote printout by matching `originalPdfPageNum`
 * in `pageTransforms` to its 0-based Lesson Page index. Keeps each entry's yRatio.
 */
export function transferOutlineByLessonPageIndex(
  originalOutline: ReadonlyArray<OutlineEntry>,
  pageTransforms: ReadonlyArray<PagePrintoutTransform>,
  pageOffsets?: number[],
  printoutId?: string,
  pageHeights?: number[],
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
    const ratio = typeof entry.yRatio === 'number' ? entry.yRatio : 0;
    transferred.push({
      ...entry,
      id: makeOutlineId('xfer', transferred.length),
      pageNumber: lessonIdx + 1,
      yOffset:
        pageOffsets && pageOffsets[lessonIdx] !== undefined
          ? estimateWorldY(lessonIdx, ratio, { pageOffsets, pageHeights })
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
 * Extracts a structured outline (levels 1-3, each entry with a page-relative `yRatio`):
 * 1) Embedded bookmarks, titles cleaned and positions snapped to the visible heading.
 * 2) Printed Contents pages resolved through the printed-page offset chain to the exact heading,
 *    augmented with same-style headings; otherwise a font-statistics heading scan.
 * 3) Image-only page OCR fallback (cropped to the printout rect) when a Gemini key is set.
 */
export async function extractPdfOutline(
  buffer: ArrayBuffer | Uint8Array,
  options?: ExtractPdfOutlineOptions,
): Promise<OutlineEntry[]> {
  const bytes = buffer instanceof Uint8Array ? buffer.slice() : new Uint8Array(buffer).slice();
  const loadingTask = pdfjsLib.getDocument({ data: bytes, useSystemFonts: true });
  const pdf = await loadingTask.promise;

  try {
    // 1. Embedded PDF bookmarks
    if (!options?.skipBookmarks) {
      const raw = await collectRawBookmarks(pdf);
      if (raw.length > 0 && !isDegenerateBookmarkTree(raw, pdf.numPages)) {
        const snapped = await snapBookmarks(pdf, raw, options);
        return toOutlineEntries(snapped, options, 'bm');
      }
    }

    // Office renderers must not invent Contents entries from page-detection heuristics.
    if (options?.bookmarksOnly) return [];

    // 2. Printed Contents + heading detection (cropped to the printout rect when provided)
    const pages: DetPage[] = [];
    for (let p = 1; p <= pdf.numPages; p++) {
      const page = await pdf.getPage(p);
      pages.push(await extractDetPage(page, p - 1, options?.cropRectsPt?.[p - 1]));
      page.cleanup();
    }
    const detected = detectFromPages(pages, pdf.numPages, { skipContents: options?.skipContents });
    if (detected.length > 0) {
      return toOutlineEntries(
        detected,
        options,
        detected.some((e) => e.source === 'toc') ? 'toc' : 'hdg',
      );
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
          yRatio: 0,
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
            yRatio: 0,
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
        yRatio: 0,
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
      yRatio: 0,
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
        yRatio: 0,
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
