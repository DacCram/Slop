import { describe, expect, it } from 'vitest';
import type { PageTextIndex } from './types';
import {
  buildSnippet,
  findInPageIndex,
  findMatchesInPageIndex,
  findRawMatches,
  normalizeForSearch,
  normalizeWithMap,
} from './textSearch';

/** Builds an index from items laid out left to right on numbered lines. */
function indexOf(items: Array<{ str: string; line: number; u: number; w: number; eol?: boolean }>): PageTextIndex {
  let text = '';
  const spans: PageTextIndex['spans'] = [];
  for (const it of items) {
    const start = text.length;
    text += it.str;
    spans.push({ start, end: text.length, u: it.u, v: 0.1 + it.line * 0.05, w: it.w, h: 0.02 });
    if (it.eol) text += '\n';
  }
  return { text, spans };
}

const close = (a: number, b: number) => expect(a).toBeCloseTo(b, 6);

describe('normalizeForSearch', () => {
  it('lower-cases, collapses whitespace and trims', () => {
    expect(normalizeForSearch('  The   Most\n\tImportant  ')).toBe('the most important');
  });

  it('expands ligatures and full-width forms and drops accents', () => {
    expect(normalizeForSearch('\uFB01nancial \uFB02ow')).toBe('financial flow');
    expect(normalizeForSearch('\uFF26\uFF49\uFF4E\uFF41\uFF4C')).toBe('final');
    expect(normalizeForSearch('Caf\u00E9 na\u00EFve \u00C6sop Stra\u00DFe')).toBe('cafe naive aesop strasse');
  });

  it('turns curly quotes and dashes into ASCII', () => {
    expect(normalizeForSearch('\u201CIt\u2019s\u201D \u2014 a \u2018test\u2019 \u2013 1\u22122')).toBe(
      '"it\'s" - a \'test\' - 1-2',
    );
  });

  it('removes soft hyphens and zero-width characters', () => {
    expect(normalizeForSearch('ac\u00ADcount\u200Bing')).toBe('accounting');
  });

  it('de-hyphenates a word broken across lines, but keeps real hyphens', () => {
    expect(normalizeForSearch('impor-\ntant')).toBe('important');
    expect(normalizeForSearch('impor\u00AD\ntant')).toBe('important');
    expect(normalizeForSearch('impor-  \n  tant')).toBe('important');
    // Mid-line hyphens, capitalised continuations and dashes stay.
    expect(normalizeForSearch('e-mail')).toBe('e-mail');
    expect(normalizeForSearch('well-\nKnown')).toBe('well- known');
    expect(normalizeForSearch('end\u2014\nand')).toBe('end- and');
  });

  it('maps every folded character back to its raw range', () => {
    const raw = 'A \uFB01ne  day';
    const n = normalizeWithMap(raw);
    expect(n.text).toBe('a fine day');
    // "fi" both come from the ligature at raw offset 2.
    expect(n.starts.slice(2, 4)).toEqual([2, 2]);
    expect(n.ends.slice(2, 4)).toEqual([3, 3]);
    // The double space (raw 5-6) folds to one space at raw offset 5.
    expect(n.starts[6]).toBe(5);
    expect(n.ends[6]).toBe(6);
    expect(raw.slice(n.starts[7], n.ends[9])).toBe('day');
  });
});

describe('findRawMatches', () => {
  it('returns raw ranges of folded matches', () => {
    const raw = 'Cash \u2013 flow, CASH flow';
    const q = normalizeForSearch('cash');
    expect(findRawMatches(raw, q).map((m) => raw.slice(m.start, m.end))).toEqual(['Cash', 'CASH']);
    expect(findRawMatches(raw, q, 1)).toHaveLength(1);
  });
});

describe('findInPageIndex', () => {
  it('finds a phrase spanning several items on one line as one box with partial widths', () => {
    const index = indexOf([
      { str: 'This is the ', line: 0, u: 0.1, w: 0.24 },
      { str: 'most', line: 0, u: 0.34, w: 0.08 },
      { str: ' important thing.', line: 0, u: 0.42, w: 0.34, eol: true },
    ]);
    const hits = findInPageIndex(index, 'the MOST important');
    expect(hits).toHaveLength(1);
    expect(hits[0]).toHaveLength(1);
    const [r] = hits[0];
    // "the " starts at character 8 of the 12-character first item.
    close(r.u, 0.1 + (8 / 12) * 0.24);
    // "important" ends at character 10 of the 17-character last item.
    close(r.u + r.w, 0.42 + (10 / 17) * 0.34);
    close(r.v, 0.1);
    close(r.h, 0.02);
  });

  it('gives one box per line when a phrase wraps, and joins a hyphenated word', () => {
    const index = indexOf([
      { str: 'the most', line: 0, u: 0.6, w: 0.16, eol: true },
      { str: 'important thing', line: 1, u: 0.1, w: 0.3 },
    ]);
    const wrapped = findInPageIndex(index, 'most important');
    expect(wrapped).toHaveLength(1);
    expect(wrapped[0]).toHaveLength(2);
    close(wrapped[0][0].u, 0.6 + (4 / 8) * 0.16);
    close(wrapped[0][0].v, 0.1);
    close(wrapped[0][1].u, 0.1);
    close(wrapped[0][1].w, (9 / 15) * 0.3);
    close(wrapped[0][1].v, 0.15);

    const hyphenated = indexOf([
      { str: 'an impor-', line: 0, u: 0.5, w: 0.18, eol: true },
      { str: 'tant point', line: 1, u: 0.1, w: 0.2 },
    ]);
    const joined = findMatchesInPageIndex(hyphenated, 'important');
    expect(joined).toHaveLength(1);
    expect(joined[0].rects).toHaveLength(2);
    expect(hyphenated.text.slice(joined[0].start, joined[0].end)).toBe('impor-\ntant');
  });

  it('returns every occurrence in text order, including several in one item', () => {
    const index = indexOf([
      { str: 'Assets equal liabilities plus equity.', line: 0, u: 0.1, w: 0.74, eol: true },
      { str: 'Assets are resources; assets', line: 1, u: 0.1, w: 0.56 },
    ]);
    const hits = findInPageIndex(index, 'assets');
    expect(hits).toHaveLength(3);
    expect(hits.map((h) => h.length)).toEqual([1, 1, 1]);
    close(hits[0][0].v, 0.1);
    close(hits[1][0].v, 0.15);
    close(hits[2][0].u, 0.1 + (22 / 28) * 0.56);
    close(hits[2][0].w, (6 / 28) * 0.56);
  });

  it('matches across ligatures and curly quotes in the page text', () => {
    const index = indexOf([{ str: 'The \uFB01rm\u2019s pro\uFB01t', line: 0, u: 0.1, w: 0.4 }]);
    expect(findInPageIndex(index, "firm's profit")).toHaveLength(1);
  });

  it('returns nothing for an empty or whitespace query', () => {
    const index = indexOf([{ str: 'anything', line: 0, u: 0, w: 0.2 }]);
    expect(findInPageIndex(index, '')).toEqual([]);
    expect(findInPageIndex(index, '   ')).toEqual([]);
  });

  it('cuts right-to-left and vertical items from the correct end', () => {
    const index: PageTextIndex = {
      text: 'abcd',
      spans: [{ start: 0, end: 4, u: 0.2, v: 0.2, w: 0.04, h: 0.4, dir: 'ttb' }],
    };
    const [[r]] = findInPageIndex(index, 'cd');
    close(r.v, 0.4);
    close(r.h, 0.2);
    close(r.u, 0.2);
  });
});

describe('buildSnippet', () => {
  it('marks the match inside a single-line excerpt', () => {
    const raw = 'One two three four five six seven eight nine ten eleven twelve thirteen';
    const at = raw.indexOf('seven');
    const s = buildSnippet(raw, at, at + 5, 12, 10);
    expect(s.text.slice(s.matchStart, s.matchEnd)).toBe('seven');
    expect(s.text.startsWith('\u2026')).toBe(true);
    expect(s.text.endsWith('\u2026')).toBe(true);
    expect(s.text).not.toMatch(/\n/);
  });
});
