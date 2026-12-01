// @vitest-environment jsdom
// Find in the open document: streams page text indexes from the visible page outward,
// keeps hits in document order, cancels stale searches, and falls back to the stored
// per-page text when a printout has no text index.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NotePage, PrintoutPlacement, TextBoxItem } from '../data/types';
import type { PageTextIndex, PrintoutDocument } from '../docs/types';
import type { PlacedPageRect } from '../ink/coordinates';
import {
  outwardOrder,
  useDocumentFind,
  type DocumentFindHit,
  type UseDocumentFindOptions,
  type UseDocumentFindResult,
} from './useDocumentFind';

const PAGE_H = 1000;
const GAP = 36;

function placedFor(printoutId: string, count: number, top = 0): PlacedPageRect[] {
  return Array.from({ length: count }, (_, i) => ({
    printoutId,
    pageIndex: i,
    x: 0,
    y: top + i * (PAGE_H + GAP),
    width: 800,
    height: PAGE_H,
  }));
}

/** One text item per page, laid out on a single line at v = 0.5. */
function indexFor(text: string): PageTextIndex {
  return { text, spans: [{ start: 0, end: text.length, u: 0.1, v: 0.5, w: 0.8, h: 0.02 }] };
}

function makePage(over: Partial<NotePage> = {}): NotePage {
  return {
    id: 'pg_find',
    notebookId: 'nb_1',
    sectionId: 'sec_1',
    title: 'Find',
    paperTemplate: 'lined',
    paperSize: 'continuous',
    paperOrientation: 'portrait',
    strokes: [],
    textBoxes: [],
    images: [],
    tables: [],
    audioClips: [],
    ocrText: '',
    versions: [],
    printouts: [],
    tags: [],
    order: 0,
    createdAt: 1000,
    updatedAt: '0000000001000-0001-test',
    updatedWallMs: 1000,
    ...over,
  };
}

const printout = (over: Partial<PrintoutPlacement> = {}): PrintoutPlacement => ({
  id: 'pr1',
  blobId: 'blob1',
  fileName: 'doc.pdf',
  kind: 'pdf',
  x: 0,
  y: 0,
  width: 800,
  ...over,
});

function textBox(over: Partial<TextBoxItem>): TextBoxItem {
  return {
    id: 'tb1',
    x: 40,
    y: 40,
    width: 300,
    height: 40,
    text: '',
    fontFamily: 'sans',
    fontSize: 16,
    bold: false,
    italic: false,
    underline: false,
    color: '#000',
    ...over,
  };
}

/** A document whose page indexes resolve immediately, recording the order they were asked for. */
function fakeDoc(texts: string[]) {
  const asked: number[] = [];
  const doc: PrintoutDocument = {
    id: 'doc',
    name: 'doc.pdf',
    kind: 'pdf',
    pageCount: texts.length,
    getPageInfo: (index) => ({ index, width: 800, height: PAGE_H }),
    renderPage: async () => {},
    getPageTextIndex: (index) => {
      asked.push(index);
      return Promise.resolve(indexFor(texts[index]));
    },
  };
  return { doc, asked };
}

let host: HTMLDivElement;
let root: Root;
let latest: UseDocumentFindResult;

function Harness({ opts }: { opts: UseDocumentFindOptions }) {
  latest = useDocumentFind(opts);
  return null;
}

async function wait(ms: number) {
  await act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });
}

function render(opts: UseDocumentFindOptions) {
  act(() => root.render(<Harness opts={opts} />));
}

beforeEach(() => {
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe('outwardOrder', () => {
  it('visits the anchor, then alternately the next and previous pages', () => {
    expect(outwardOrder(5, 2)).toEqual([2, 3, 1, 4, 0]);
    expect(outwardOrder(4, 0)).toEqual([0, 1, 2, 3]);
    expect(outwardOrder(3, 9)).toEqual([2, 1, 0]);
    expect(outwardOrder(0, 0)).toEqual([]);
  });
});

describe('useDocumentFind', () => {
  it('searches from the visible page outward and reports hits in document order', async () => {
    const { doc, asked } = fakeDoc(['alpha beta', 'beta', 'gamma beta', 'beta and beta']);
    const placed = placedFor('pr1', 4);
    const onHitsChange = vi.fn();
    const onJump = vi.fn();
    const opts: UseDocumentFindOptions = {
      page: makePage({ printouts: [printout()] }),
      getPlacedPages: () => placed,
      getDocument: (id) => (id === 'pr1' ? doc : null),
      getViewportWorldY: () => placed[2].y + 10,
      onHitsChange,
      onJump,
    };
    render(opts);
    act(() => latest.setQuery('Beta'));
    expect(latest.searching).toBe(true);
    await wait(260);

    // The visible page (index 2) is asked for first.
    expect(asked[0]).toBe(2);
    expect(latest.searching).toBe(false);
    expect(latest.hits.map((h) => h.pageNumber)).toEqual([1, 2, 3, 4, 4]);
    expect(latest.hits.every((h) => h.kind === 'pdf' && h.rects.length === 1)).toBe(true);
    // Positions come from the text index: v = 0.5 of each page.
    expect(latest.hits[2].y).toBeCloseTo(placed[2].y + 0.5 * PAGE_H, 6);
    // "beta and beta": the second match is to the right of the first.
    expect(latest.hits[4].x).toBeGreaterThan(latest.hits[3].x);

    // The first hit at or below the viewport is active and jumped to, once.
    expect(latest.activeIndex).toBe(2);
    expect(onJump).toHaveBeenCalledTimes(1);
    expect(onJump.mock.calls[0][0]).toMatchObject({ pageNumber: 3 });
    const [lastHits, lastActive] = onHitsChange.mock.calls.at(-1)!;
    expect(lastHits).toHaveLength(5);
    expect(lastActive).toBe(2);
  });

  it('steps with next/prev, wrapping at both ends', async () => {
    const { doc } = fakeDoc(['one beta', 'two beta', 'three beta']);
    const placed = placedFor('pr1', 3);
    const onJump = vi.fn();
    render({
      page: makePage({ printouts: [printout()] }),
      getPlacedPages: () => placed,
      getDocument: () => doc,
      onHitsChange: vi.fn(),
      onJump,
    });
    act(() => latest.setQuery('beta'));
    await wait(260);
    expect(latest.activeIndex).toBe(0);
    act(() => latest.next());
    expect(latest.activeIndex).toBe(1);
    act(() => latest.next());
    act(() => latest.next());
    expect(latest.activeIndex).toBe(0);
    act(() => latest.prev());
    expect(latest.activeIndex).toBe(2);
    expect((onJump.mock.calls.at(-1)![0] as DocumentFindHit).pageNumber).toBe(3);
    act(() => latest.goTo(1));
    expect(latest.activeIndex).toBe(1);
  });

  it('debounces typing and drops a stale search when the query changes', async () => {
    const resolvers: Array<() => void> = [];
    // Cached per page like the real document, resolved only when the test says so.
    const cache = new Map<number, Promise<PageTextIndex | null>>();
    const doc: PrintoutDocument = {
      id: 'slow',
      name: 'slow.pdf',
      kind: 'pdf',
      pageCount: 2,
      getPageInfo: (index) => ({ index, width: 800, height: PAGE_H }),
      renderPage: async () => {},
      getPageTextIndex: (index) => {
        let p = cache.get(index);
        if (!p) {
          p = new Promise((resolve) => {
            resolvers.push(() => resolve(indexFor(index === 0 ? 'alpha only' : 'beta only')));
          });
          cache.set(index, p);
        }
        return p;
      },
    };
    const placed = placedFor('pr1', 2);
    const onHitsChange = vi.fn();
    render({
      page: makePage({ printouts: [printout()] }),
      getPlacedPages: () => placed,
      getDocument: () => doc,
      onHitsChange,
      onJump: vi.fn(),
    });
    act(() => latest.setQuery('al'));
    act(() => latest.setQuery('alpha'));
    await wait(60);
    // Still inside the debounce: nothing asked yet.
    expect(resolvers).toHaveLength(0);
    await wait(200);
    expect(resolvers.length).toBeGreaterThan(0);

    // A new query arrives while the 'alpha' search waits on its pages; they arrive late.
    act(() => latest.setQuery('beta'));
    await act(async () => {
      resolvers.splice(0).forEach((r) => r());
    });
    await wait(260);

    const everReported = onHitsChange.mock.calls.flatMap(([hits]) => hits as DocumentFindHit[]);
    expect(everReported.some((h) => /alpha/.test(h.snippet))).toBe(false);
    expect(latest.hits.map((h) => h.snippet)).toEqual(['beta only']);
    expect(latest.hits[0].pageNumber).toBe(2);
  });

  it('includes typed text boxes and falls back to stored page text without a text index', async () => {
    const placed = placedFor('pr1', 3, 600);
    const page = makePage({
      printouts: [printout({ y: 600, extractedText: 'Intro\nThe ledger balances\nAppendix ledger' })],
      textBoxes: [textBox({ id: 'tb_note', y: 120, text: 'My ledger notes' })],
    });
    const onHitsChange = vi.fn();
    render({
      page,
      getPlacedPages: () => placed,
      getDocument: () => null,
      onHitsChange,
      onJump: vi.fn(),
    });
    act(() => latest.setQuery('LEDGER'));
    await wait(260);
    expect(latest.hits.map((h) => [h.kind, h.pageNumber ?? null])).toEqual([
      ['text', null],
      ['printout-text', 2],
      ['printout-text', 3],
    ]);
    const typed = latest.hits[0];
    expect(typed).toMatchObject({ x: 40, y: 120, width: 300 });
    expect(typed.snippet.slice(typed.matchStart, typed.matchEnd)).toBe('ledger');
    // Estimated positions stay inside their page.
    for (const h of latest.hits.slice(1)) {
      const rect = placed[h.pageIndex!];
      expect(h.approximate).toBe(true);
      expect(h.y).toBeGreaterThanOrEqual(rect.y);
      expect(h.y + h.height).toBeLessThanOrEqual(rect.y + rect.height);
    }
  });

  it('clear() empties the hits and tells the parent', async () => {
    const { doc } = fakeDoc(['beta']);
    const placed = placedFor('pr1', 1);
    const onHitsChange = vi.fn();
    render({
      page: makePage({ printouts: [printout()] }),
      getPlacedPages: () => placed,
      getDocument: () => doc,
      onHitsChange,
      onJump: vi.fn(),
    });
    act(() => latest.setQuery('beta'));
    await wait(260);
    expect(latest.hits).toHaveLength(1);
    act(() => latest.clear());
    expect(latest.query).toBe('');
    expect(latest.hits).toEqual([]);
    expect(onHitsChange.mock.calls.at(-1)).toEqual([[], -1]);
  });

  it('refreshes without jumping when a text box changes, and keeps the active hit', async () => {
    const placed = placedFor('pr1', 1, 400);
    const onJump = vi.fn();
    const base = makePage({
      textBoxes: [
        textBox({ id: 'a', y: 100, text: 'beta first' }),
        textBox({ id: 'b', y: 200, text: 'beta second' }),
      ],
    });
    const opts = (page: NotePage): UseDocumentFindOptions => ({
      page,
      getPlacedPages: () => placed,
      getDocument: () => null,
      onHitsChange: vi.fn(),
      onJump,
    });
    render(opts(base));
    act(() => latest.setQuery('beta'));
    await wait(260);
    act(() => latest.next());
    expect(latest.activeIndex).toBe(1);
    const jumps = onJump.mock.calls.length;

    render(
      opts({
        ...base,
        textBoxes: [...base.textBoxes, textBox({ id: 'c', y: 300, text: 'beta third' })],
      }),
    );
    await wait(260);
    expect(latest.hits).toHaveLength(3);
    expect(latest.activeIndex).toBe(1);
    expect(onJump.mock.calls.length).toBe(jumps);
  });
});
