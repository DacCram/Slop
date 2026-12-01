import type { PageTextIndex, PageTextSpan } from './types';

/**
 * Find-in-document text matching.
 *
 * Page text and the query go through the same folding: lower case, accents
 * removed, ligatures (fi, fl, ...) expanded, curly quotes and dashes made ASCII,
 * soft hyphens and zero-width characters dropped, and every whitespace run
 * collapsed to one space. A hyphen (or soft hyphen) at the end of a line is
 * removed together with the line break when the next line continues the word
 * in lower case, so "impor-\ntant" matches "important".
 *
 * Folding keeps, for every folded character, the raw range it came from, so a
 * match can be mapped back to text item spans and then to page boxes.
 *
 * Non-ASCII characters are written as \u escapes on purpose: U+2028 and U+2029
 * are line terminators inside a JS regular expression literal.
 */

export interface NormalizedSearchText {
  text: string;
  /** Raw start offset of each folded character. */
  starts: number[];
  /** Raw end offset (exclusive) of each folded character. */
  ends: number[];
}

export interface PageUVRect {
  u: number;
  v: number;
  w: number;
  h: number;
}

export interface PageTextMatch {
  /** Raw offsets into PageTextIndex.text. */
  start: number;
  end: number;
  rects: PageUVRect[];
}

const CHAR_FOLD: Record<string, string> = {
  '\uFB00': 'ff',
  '\uFB01': 'fi',
  '\uFB02': 'fl',
  '\uFB03': 'ffi',
  '\uFB04': 'ffl',
  '\uFB05': 'st',
  '\uFB06': 'st',
  '\u00C6': 'ae',
  '\u00E6': 'ae',
  '\u0152': 'oe',
  '\u0153': 'oe',
  '\u00DF': 'ss',
  '\u2018': "'",
  '\u2019': "'",
  '\u201A': "'",
  '\u201B': "'",
  '\u2032': "'",
  '\u02BC': "'",
  '\u201C': '"',
  '\u201D': '"',
  '\u201E': '"',
  '\u201F': '"',
  '\u2033': '"',
  '\u00AB': '"',
  '\u00BB': '"',
  '\u2010': '-',
  '\u2011': '-',
  '\u2012': '-',
  '\u2013': '-',
  '\u2014': '-',
  '\u2015': '-',
  '\u2212': '-',
  '\uFE58': '-',
  '\uFE63': '-',
  '\uFF0D': '-',
  '\u2026': '...',
};

const SOFT_HYPHEN = '\u00AD';
/** Hyphens that may split a word across lines (not en or em dashes). */
const WORD_HYPHENS = new Set(['-', '\u2010', '\u2011']);
const DROPPED = /[\u200B-\u200D\u2060\uFEFF]/;
const WHITESPACE = /\s/;
const LINE_BREAK = /[\n\r\u2028\u2029]/;
const LETTER = /\p{L}/u;
const LOWER = /\p{Ll}/u;
const COMBINING = /\p{M}/gu;

const foldCache = new Map<string, string>();

function foldChar(ch: string): string {
  const code = ch.charCodeAt(0);
  if (ch.length === 1 && code < 128) {
    return code >= 65 && code <= 90 ? String.fromCharCode(code + 32) : ch;
  }
  const cached = foldCache.get(ch);
  if (cached !== undefined) return cached;
  // Compatibility decomposition expands ligatures and full-width forms and splits
  // accents off so they can be dropped; the table then catches what it leaves.
  const out =
    CHAR_FOLD[ch] ??
    Array.from(ch.normalize('NFKD').replace(COMBINING, '').toLowerCase(), (c) => CHAR_FOLD[c] ?? c).join('');
  if (foldCache.size < 4096) foldCache.set(ch, out);
  return out;
}

/**
 * Looks past a hyphen at raw offset `i` (whose raw length is `len`). When the
 * hyphen ends a line (a whitespace run containing a line break follows) and the
 * next line continues the word, returns the raw offset of that next letter;
 * otherwise -1. A soft hyphen joins before any letter; a visible hyphen only
 * before a lower case one ("well-\nKnown" keeps its hyphen).
 */
function lineBreakHyphenJoin(raw: string, i: number, len: number, soft: boolean): number {
  let j = i + len;
  let sawBreak = false;
  while (j < raw.length && WHITESPACE.test(raw[j])) {
    if (LINE_BREAK.test(raw[j])) sawBreak = true;
    j++;
  }
  if (!sawBreak || j >= raw.length) return -1;
  const next = raw[j];
  if (soft ? LETTER.test(next) : LOWER.test(next)) return j;
  return -1;
}

/**
 * Folds `raw` for matching and records where each folded character came from.
 * Whitespace runs are collapsed but not trimmed, so offsets stay aligned.
 */
export function normalizeWithMap(raw: string): NormalizedSearchText {
  let text = '';
  const starts: number[] = [];
  const ends: number[] = [];
  let lastWasSpace = false;
  let lastWasLetter = false;
  let i = 0;
  while (i < raw.length) {
    const cp = raw.codePointAt(i) ?? 0;
    const ch = String.fromCodePoint(cp);
    const len = ch.length;

    if (WHITESPACE.test(ch)) {
      if (!lastWasSpace) {
        text += ' ';
        starts.push(i);
        ends.push(i + len);
        lastWasSpace = true;
        lastWasLetter = false;
      }
      i += len;
      continue;
    }

    if (ch === SOFT_HYPHEN || DROPPED.test(ch)) {
      if (ch === SOFT_HYPHEN && lastWasLetter) {
        const j = lineBreakHyphenJoin(raw, i, len, true);
        if (j >= 0) {
          i = j;
          continue;
        }
      }
      i += len;
      continue;
    }

    if (WORD_HYPHENS.has(ch) && lastWasLetter) {
      const j = lineBreakHyphenJoin(raw, i, len, false);
      if (j >= 0) {
        i = j;
        continue;
      }
    }

    const folded = foldChar(ch);
    for (const out of folded) {
      text += out;
      starts.push(i);
      ends.push(i + len);
    }
    lastWasSpace = false;
    lastWasLetter = LETTER.test(folded);
    i += len;
  }
  return { text, starts, ends };
}

/** Folds a query or any text for comparison (see the module comment), trimmed. */
export function normalizeForSearch(s: string): string {
  return normalizeWithMap(s).text.trim();
}

const normalizedIndexCache = new WeakMap<PageTextIndex, NormalizedSearchText>();

function normalizedIndex(index: PageTextIndex): NormalizedSearchText {
  let n = normalizedIndexCache.get(index);
  if (!n) {
    n = normalizeWithMap(index.text);
    normalizedIndexCache.set(index, n);
  }
  return n;
}

/** Finds non-overlapping occurrences of a folded needle in folded text. */
export function findAllFolded(haystack: string, needle: string, limit = Infinity): number[] {
  const out: number[] = [];
  if (!needle) return out;
  let from = 0;
  while (out.length < limit) {
    const at = haystack.indexOf(needle, from);
    if (at < 0) break;
    out.push(at);
    from = at + needle.length;
  }
  return out;
}

/**
 * Raw ranges of every match of an already folded query `q` in `raw`, for short
 * strings (titles, text boxes). Use findMatchesInPageIndex for page text.
 */
export function findRawMatches(raw: string, q: string, limit = Infinity): Array<{ start: number; end: number }> {
  if (!raw || !q) return [];
  const norm = normalizeWithMap(raw);
  return findAllFolded(norm.text, q, limit).map((at) => ({
    start: norm.starts[at],
    end: norm.ends[at + q.length - 1],
  }));
}

function firstSpanEndingAfter(spans: readonly PageTextSpan[], offset: number): number {
  let lo = 0;
  let hi = spans.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (spans[mid].end <= offset) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function partialRect(span: PageTextSpan, f0: number, f1: number): PageUVRect {
  switch (span.dir) {
    case 'rtl':
      return { u: span.u + (1 - f1) * span.w, v: span.v, w: (f1 - f0) * span.w, h: span.h };
    case 'ttb':
      return { u: span.u, v: span.v + f0 * span.h, w: span.w, h: (f1 - f0) * span.h };
    case 'btt':
      return { u: span.u, v: span.v + (1 - f1) * span.h, w: span.w, h: (f1 - f0) * span.h };
    default:
      return { u: span.u + f0 * span.w, v: span.v, w: (f1 - f0) * span.w, h: span.h };
  }
}

/** Joins boxes that continue the same line (e.g. "most", " ", "important"). */
function mergeLineRuns(rects: PageUVRect[]): PageUVRect[] {
  const out: PageUVRect[] = [];
  for (const r of rects) {
    const prev = out[out.length - 1];
    if (prev) {
      const prevRight = prev.u + prev.w;
      const sameLine =
        Math.abs(prev.v - r.v) < 0.5 * Math.min(prev.h, r.h) &&
        Math.abs(prev.h - r.h) < 0.5 * Math.max(prev.h, r.h);
      const gap = r.u - prevRight;
      if (sameLine && gap > -0.01 && gap < 0.02) {
        const u = Math.min(prev.u, r.u);
        const v = Math.min(prev.v, r.v);
        const right = Math.max(prevRight, r.u + r.w);
        const bottom = Math.max(prev.v + prev.h, r.v + r.h);
        out[out.length - 1] = { u, v, w: right - u, h: bottom - v };
        continue;
      }
    }
    out.push(r);
  }
  return out;
}

/**
 * Page boxes covering raw text offsets [start, end): one per text item, cut to
 * the covered characters (widths in proportion to the character offsets), then
 * merged where they continue the same line.
 */
export function rectsForTextRange(index: PageTextIndex, start: number, end: number): PageUVRect[] {
  const { spans, text } = index;
  const rects: PageUVRect[] = [];
  for (let s = firstSpanEndingAfter(spans, start); s < spans.length; s++) {
    const span = spans[s];
    if (span.start >= end) break;
    const a = Math.max(span.start, start);
    const b = Math.min(span.end, end);
    if (b <= a) continue;
    if (text.slice(a, b).trim() === '') continue;
    const len = Math.max(1, span.end - span.start);
    rects.push(partialRect(span, (a - span.start) / len, (b - span.start) / len));
  }
  return mergeLineRuns(rects);
}

/** All matches of `query` on one page with raw offsets and page boxes, in text order. */
export function findMatchesInPageIndex(
  index: PageTextIndex,
  query: string,
  limit = Infinity,
): PageTextMatch[] {
  const q = normalizeForSearch(query);
  if (!q) return [];
  const norm = normalizedIndex(index);
  const matches: PageTextMatch[] = [];
  for (const at of findAllFolded(norm.text, q, limit)) {
    const start = norm.starts[at];
    const end = norm.ends[at + q.length - 1];
    const rects = rectsForTextRange(index, start, end);
    if (rects.length > 0) matches.push({ start, end, rects });
  }
  return matches;
}

/** Page boxes for every match of `query` on one page: one rect list per hit. */
export function findInPageIndex(index: PageTextIndex, query: string): PageUVRect[][] {
  return findMatchesInPageIndex(index, query).map((m) => m.rects);
}

function lastBoundaryBefore(raw: string, from: number, limit: number): number {
  for (let k = from; k < limit; k++) {
    if (WHITESPACE.test(raw[k])) return k + 1;
  }
  return from;
}

/**
 * A short single-line excerpt around raw range [start, end) of `raw`, with the
 * matched part's offsets inside the excerpt (for <mark> highlighting).
 */
export function buildSnippet(
  raw: string,
  start: number,
  end: number,
  before = 36,
  after = 64,
): { text: string; matchStart: number; matchEnd: number } {
  const clean = (s: string) => s.replace(/\s+/g, ' ');
  let from = Math.max(0, start - before);
  // Start the excerpt on a word boundary when one is close.
  if (from > 0) from = lastBoundaryBefore(raw, from, start);
  let to = Math.min(raw.length, end + after);
  if (to < raw.length) {
    for (let k = to; k > end; k--) {
      if (WHITESPACE.test(raw[k])) {
        to = k;
        break;
      }
    }
  }
  const head = (from > 0 ? '\u2026' : '') + clean(raw.slice(from, start)).replace(/^ /, '');
  const match = clean(raw.slice(start, end));
  const tail = clean(raw.slice(end, to)) + (to < raw.length ? '\u2026' : '');
  return {
    text: head + match + tail,
    matchStart: head.length,
    matchEnd: head.length + match.length,
  };
}
