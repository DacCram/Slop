import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { NotePage } from '../data/types';
import { buildSnippet, findMatchesInPageIndex, normalizeForSearch } from '../docs/textSearch';
import type { PrintoutDocument } from '../docs/types';
import { searchWithinPage, type InPageHit } from '../features/ocrAndSearch';
import { pageUVRectToWorld, type PlacedPageRect } from '../ink/coordinates';

export interface DocumentFindRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * One find result in world coordinates. x/y/width/height is the union box (use
 * it to scroll); `rects` are the exact boxes to highlight (a phrase that wraps
 * onto the next line has one per line).
 */
export interface DocumentFindHit extends DocumentFindRect {
  key: string;
  kind: 'pdf' | 'printout-text' | 'text' | 'table' | 'tag';
  pageNumber?: number;
  printoutId?: string;
  pageIndex?: number;
  rects: DocumentFindRect[];
  snippet: string;
  matchStart: number;
  matchEnd: number;
  /** Position estimated from text order (printout without a text layer index). */
  approximate?: boolean;
}

export interface UseDocumentFindOptions {
  page: NotePage;
  getPlacedPages(): PlacedPageRect[];
  getDocument(printoutId: string): PrintoutDocument | null;
  onHitsChange(hits: DocumentFindHit[], activeIndex: number): void;
  /** Called with the active hit (a superset of its union rect) when it changes by search, next or prev. */
  onJump(rect: DocumentFindHit): void;
  /** World Y at the top of the viewport; search starts there and the first hit after it becomes active. */
  getViewportWorldY?(): number;
  debounceMs?: number;
  /** False pauses searching (e.g. while the 'All notes' scope is shown). Default true. */
  enabled?: boolean;
}

export interface UseDocumentFindResult {
  query: string;
  setQuery(query: string): void;
  hits: DocumentFindHit[];
  activeIndex: number;
  next(): void;
  prev(): void;
  goTo(index: number): void;
  clear(): void;
  searching: boolean;
  /** True when hits were capped (very common words). */
  truncated: boolean;
}

const MAX_HITS_PER_PAGE = 400;
const MAX_HITS = 3000;
const PREFETCH_AHEAD = 3;
const SLICE_MS = 12;
const EMIT_EVERY_MS = 80;

function unionRect(rects: readonly DocumentFindRect[]): DocumentFindRect {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const r of rects) {
    minX = Math.min(minX, r.x);
    minY = Math.min(minY, r.y);
    maxX = Math.max(maxX, r.x + r.width);
    maxY = Math.max(maxY, r.y + r.height);
  }
  return { x: minX, y: minY, width: Math.max(0, maxX - minX), height: Math.max(0, maxY - minY) };
}

function fromInPageHit(h: InPageHit): DocumentFindHit {
  return {
    key: h.id,
    kind: h.kind === 'printout' ? 'printout-text' : h.kind,
    pageNumber: h.pageNumber,
    printoutId: h.printoutId,
    pageIndex: h.pageIndex,
    ...h.rect,
    rects: [h.rect],
    snippet: h.snippet,
    matchStart: h.matchStart,
    matchEnd: h.matchEnd,
    approximate: h.approximate,
  };
}

function compareHits(a: DocumentFindHit, b: DocumentFindHit): number {
  // Same visual line (within half a line height) reads left to right.
  const tol = Math.min(a.height, b.height) * 0.5;
  if (Math.abs(a.y - b.y) > tol) return a.y - b.y;
  return a.x - b.x;
}

/** Visit order: the anchor page, then alternately the next and previous pages. */
export function outwardOrder(count: number, anchor: number): number[] {
  const out: number[] = [];
  if (count <= 0) return out;
  const a = Math.max(0, Math.min(count - 1, anchor));
  out.push(a);
  for (let d = 1; out.length < count; d++) {
    if (a + d < count) out.push(a + d);
    if (a - d >= 0) out.push(a - d);
  }
  return out;
}

/**
 * Find in the open note page: PDF text (exact boxes from each document's text
 * index, streamed page by page from the visible page outward), typed text
 * boxes, tables and tags, plus an estimated position from `extractedText` for
 * printouts without a text index. Hits come back in document order.
 */
export function useDocumentFind(opts: UseDocumentFindOptions): UseDocumentFindResult {
  const optsRef = useRef(opts);
  optsRef.current = opts;
  const { page, debounceMs = 180, enabled = true } = opts;

  const [query, setQueryState] = useState('');
  const [hits, setHits] = useState<DocumentFindHit[]>([]);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [searching, setSearching] = useState(false);
  const [truncated, setTruncated] = useState(false);

  const hitsRef = useRef<DocumentFindHit[]>([]);
  const activeKeyRef = useRef<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Page id + folded query of the last search; a change makes the next run a new search. */
  const searchedKeyRef = useRef('');
  const pendingRunRef = useRef<{ run: () => void; isNew: boolean } | null>(null);
  /** A new search has not jumped yet (e.g. its printouts were still loading). */
  const jumpPendingRef = useRef(false);

  // Content that changes find results. Strokes do not, so inking never restarts a search.
  const placed = opts.getPlacedPages();
  const lastPlaced = placed[placed.length - 1];
  const layoutSig = `${placed.length}:${lastPlaced ? Math.round(lastPlaced.y + lastPlaced.height) : 0}`;
  const contentSig = useMemo(
    () => ({ id: page.id, printouts: page.printouts, textBoxes: page.textBoxes, tables: page.tables, tags: page.tags }),
    [page.id, page.printouts, page.textBoxes, page.tables, page.tags],
  );

  const publish = useCallback((next: DocumentFindHit[], nextActiveKey: string | null) => {
    hitsRef.current = next;
    activeKeyRef.current = nextActiveKey;
    const idx = nextActiveKey ? next.findIndex((h) => h.key === nextActiveKey) : -1;
    setHits(next);
    setActiveIndex(idx);
  }, []);

  const jumpTo = useCallback((hit: DocumentFindHit | undefined) => {
    if (hit) optsRef.current.onJump(hit);
  }, []);

  const runSearch = useCallback(
    async (rawQuery: string, preserveActive: boolean) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      const { signal } = controller;
      const q = normalizeForSearch(rawQuery);
      const o = optsRef.current;
      const pageNow = o.page;
      const placedPages = [...o.getPlacedPages()].sort((a, b) => a.y - b.y || a.x - b.x);
      const anchorY = o.getViewportWorldY?.() ?? -Infinity;
      let anchorIdx = 0;
      for (let i = 0; i < placedPages.length; i++) {
        if (placedPages[i].y <= anchorY) anchorIdx = i;
        else break;
      }
      if (!preserveActive) {
        // A new search starts with no active hit; a refresh keeps the current one.
        activeKeyRef.current = null;
        jumpPendingRef.current = true;
      }

      setSearching(true);
      setTruncated(false);

      const typed = searchWithinPage(pageNow, q, placedPages, { includePrintouts: false }).map(fromInPageHit);
      let fallback: Map<string, DocumentFindHit[]> | null = null;
      const fallbackFor = (pageKey: string): DocumentFindHit[] => {
        if (!fallback) {
          fallback = new Map();
          for (const h of searchWithinPage(pageNow, q, placedPages, {
            includeTyped: false,
            perPageLimit: MAX_HITS_PER_PAGE,
            limit: MAX_HITS,
          })) {
            const k = `${h.printoutId}:${h.pageIndex}`;
            const list = fallback.get(k);
            if (list) list.push(fromInPageHit(h));
            else fallback.set(k, [fromInPageHit(h)]);
          }
        }
        return fallback.get(pageKey) ?? [];
      };

      const pageResults = new Map<number, DocumentFindHit[]>();
      const done = new Array<boolean>(placedPages.length).fill(false);
      let total = typed.length;
      let capped = false;

      const collect = (): DocumentFindHit[] => {
        const all = [...typed];
        for (const list of pageResults.values()) all.push(...list);
        all.sort(compareHits);
        return all;
      };

      /** First hit at or after the viewport, once no unsearched page can come before it. */
      const pickActive = (all: DocumentFindHit[], final: boolean): string | null => {
        // Pages from the anchor forward that are all searched; a hit above the
        // first unsearched page cannot be preceded by an unseen one.
        let forward = anchorIdx - 1;
        while (forward + 1 < done.length && done[forward + 1]) forward++;
        const limitY = forward + 1 < placedPages.length ? placedPages[forward + 1].y : Infinity;
        const candidate = all.find((h) => h.y + h.height > anchorY);
        if (candidate && candidate.y < limitY) return candidate.key;
        if (final && all.length > 0) return (candidate ?? all[0]).key;
        return null;
      };

      let lastEmit = 0;
      const emit = (final: boolean) => {
        const all = collect();
        // Always start from the live active key: next/prev/goTo may run while
        // this search is still streaming or refreshing.
        let activeKey = activeKeyRef.current;
        if (activeKey && !all.some((h) => h.key === activeKey)) {
          // The active hit's content changed: move to the next hit below it.
          const gone = hitsRef.current.find((h) => h.key === activeKey);
          activeKey = gone ? (all.find((h) => h.y >= gone.y - 1) ?? all[0])?.key ?? null : null;
        }
        if (!activeKey) activeKey = pickActive(all, final);
        publish(all, activeKey);
        lastEmit = performance.now();
        if (jumpPendingRef.current && activeKey) {
          jumpPendingRef.current = false;
          jumpTo(all.find((h) => h.key === activeKey));
        }
      };

      // A refresh of the same search (text box edited, printout loaded) publishes
      // once at the end so existing highlights do not flicker off and on.
      if (!preserveActive) emit(placedPages.length === 0);

      const order = outwardOrder(placedPages.length, anchorIdx);
      const indexPromise = (i: number) => {
        const r = placedPages[i];
        const doc = optsRef.current.getDocument(r.printoutId);
        if (!doc?.getPageTextIndex) return null;
        const p = doc.getPageTextIndex(r.pageIndex);
        p.catch(() => {});
        return p;
      };

      let sliceStart = performance.now();
      for (let n = 0; n < order.length; n++) {
        if (signal.aborted) return;
        const i = order[n];
        const r = placedPages[i];
        const pageKey = `${r.printoutId}:${r.pageIndex}`;
        let found: DocumentFindHit[] | null = null;
        // Ask for this page first, then queue the next few so pdf.js parses ahead.
        const pending = indexPromise(i);
        for (let k = 1; k <= PREFETCH_AHEAD && n + k < order.length; k++) indexPromise(order[n + k]);
        if (pending) {
          try {
            const index = await pending;
            if (signal.aborted) return;
            if (index) {
              found = findMatchesInPageIndex(index, q, MAX_HITS_PER_PAGE).map((m) => {
                const rects = m.rects.map((uv) => pageUVRectToWorld(r, uv.u, uv.v, uv.w, uv.h));
                const snip = buildSnippet(index.text, m.start, m.end);
                return {
                  key: `pdf:${pageKey}:${m.start}`,
                  kind: 'pdf' as const,
                  pageNumber: r.pageIndex + 1,
                  printoutId: r.printoutId,
                  pageIndex: r.pageIndex,
                  ...unionRect(rects),
                  rects,
                  snippet: snip.text,
                  matchStart: snip.matchStart,
                  matchEnd: snip.matchEnd,
                };
              });
            }
          } catch {
            found = null;
          }
        }
        if (signal.aborted) return;
        if (!found) found = fallbackFor(pageKey);
        if (total + found.length > MAX_HITS) {
          found = found.slice(0, Math.max(0, MAX_HITS - total));
          capped = true;
        }
        total += found.length;
        if (found.length > 0) pageResults.set(i, found);
        done[i] = true;

        const now = performance.now();
        if (
          !preserveActive &&
          ((found.length > 0 && (!activeKeyRef.current || now - lastEmit > EMIT_EVERY_MS)) || now - lastEmit > 250)
        ) {
          emit(false);
        }
        if (capped) break;
        if (now - sliceStart > SLICE_MS) {
          await new Promise<void>((resolve) => setTimeout(resolve, 0));
          sliceStart = performance.now();
        }
      }
      if (signal.aborted) return;
      emit(true);
      setTruncated(capped);
      setSearching(false);
    },
    [publish, jumpTo],
  );

  // Debounced search on query or content change. A content change (typing in a
  // text box, a printout finishing loading) keeps the active hit and does not jump.
  useEffect(() => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = null;
    pendingRunRef.current = null;
    // A search for the previous query (or content) stops now, not when the next one
    // starts, so its late results never replace the new query's.
    abortRef.current?.abort();
    abortRef.current = null;
    const q = normalizeForSearch(query);
    if (!q || !enabled) {
      searchedKeyRef.current = '';
      jumpPendingRef.current = false;
      setSearching(false);
      setTruncated(false);
      if (hitsRef.current.length > 0 || activeKeyRef.current) publish([], null);
      return;
    }
    // Same query on another page (e.g. opened from 'All notes') is a new search
    // and jumps to its first match; on the same page it only refreshes.
    const key = `${contentSig.id}\n${q}`;
    const isNew = key !== searchedKeyRef.current;
    const run = () => {
      timerRef.current = null;
      pendingRunRef.current = null;
      searchedKeyRef.current = key;
      void runSearch(query, !isNew);
    };
    pendingRunRef.current = { run, isNew };
    setSearching(true);
    timerRef.current = setTimeout(run, debounceMs);
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = null;
    };
  }, [query, enabled, contentSig, layoutSig, debounceMs, runSearch, publish]);

  useEffect(() => {
    optsRef.current.onHitsChange(hits, activeIndex);
  }, [hits, activeIndex]);

  useEffect(
    () => () => {
      abortRef.current?.abort();
      if (timerRef.current) clearTimeout(timerRef.current);
      if (hitsRef.current.length > 0) optsRef.current.onHitsChange([], -1);
    },
    [],
  );

  const step = useCallback(
    (delta: 1 | -1) => {
      const pending = pendingRunRef.current;
      if (pending) {
        if (timerRef.current) clearTimeout(timerRef.current);
        timerRef.current = null;
        pending.run();
        // Enter before the debounce fires runs a new search now and jumps to its
        // first hit; a pending refresh of the same search still steps below.
        if (pending.isNew) return;
      }
      const list = hitsRef.current;
      if (list.length === 0) return;
      jumpPendingRef.current = false;
      const cur = activeKeyRef.current ? list.findIndex((h) => h.key === activeKeyRef.current) : -1;
      const nextIdx = cur < 0 ? (delta > 0 ? 0 : list.length - 1) : (cur + delta + list.length) % list.length;
      const hit = list[nextIdx];
      activeKeyRef.current = hit.key;
      setActiveIndex(nextIdx);
      jumpTo(hit);
    },
    [jumpTo],
  );

  const next = useCallback(() => step(1), [step]);
  const prev = useCallback(() => step(-1), [step]);

  const goTo = useCallback(
    (index: number) => {
      const hit = hitsRef.current[index];
      if (!hit) return;
      jumpPendingRef.current = false;
      activeKeyRef.current = hit.key;
      setActiveIndex(index);
      jumpTo(hit);
    },
    [jumpTo],
  );

  const setQuery = useCallback((q: string) => setQueryState(q), []);
  const clear = useCallback(() => setQueryState(''), []);

  return { query, setQuery, hits, activeIndex, next, prev, goTo, clear, searching, truncated };
}
