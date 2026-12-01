// Visibility, hierarchy, jump resolution and per-printout merge helpers used by the Contents
// drawer and the editor (no PDFs involved).
import { describe, expect, it } from 'vitest';
import type { OutlineEntry, PrintoutPlacement } from '../data/types';
import type { PlacedPageRect } from '../ink/coordinates';
import {
  buildOutlineTree,
  findActiveOutlineEntry,
  findOutlineAncestorIds,
  getOutlineRefreshPlan,
  getVisibleChaptersWithDebug,
  isNoisyOutline,
  mergeOutlineForPrintout,
  OUTLINE_ALGO_VERSION,
  placedPageMetricsForPrintout,
  resolveOutlineEntryWorldY,
} from './outline';

function entry(partial: Partial<OutlineEntry> & Pick<OutlineEntry, 'id' | 'title'>): OutlineEntry {
  return { level: 1, pageNumber: 1, yOffset: 0, source: 'toc', ...partial };
}

function rect(printoutId: string, pageIndex: number, y: number, height = 1000, contentInset = 0): PlacedPageRect {
  return {
    printoutId,
    pageIndex,
    x: 32,
    y,
    width: 760,
    height,
    contentX: 32,
    contentY: y + contentInset,
    contentWidth: 760,
    contentHeight: height - contentInset * 2,
  };
}

describe('getVisibleChaptersWithDebug (hierarchy)', () => {
  it('returns level-2/3 toc and bookmark entries and still rejects generic heuristic titles at any level', () => {
    const outline: OutlineEntry[] = [
      entry({ id: 'c1', title: '1: Concept of assurance', level: 1, pageNumber: 6, yOffset: 600 }),
      entry({ id: 's1', title: '1. What is assurance?', level: 2, pageNumber: 8, yOffset: 800 }),
      entry({ id: 'b3', title: 'Physical RSI', level: 3, pageNumber: 9, yOffset: 950, source: 'bookmark' }),
      entry({ id: 'g2', title: 'Page 3', level: 2, pageNumber: 9, yOffset: 960, source: 'heading' }),
      entry({ id: 'h2', title: 'Levels of assurance', level: 2, pageNumber: 10, yOffset: 1000, source: 'heading' }),
      entry({ id: 'sl', title: 'Slide title', level: 2, pageNumber: 11, yOffset: 1100, source: 'slide' }),
      entry({ id: 'm1', title: 'My bookmark', level: 1, pageNumber: 12, yOffset: 1200, source: 'manual' }),
    ];
    const res = getVisibleChaptersWithDebug(outline);
    expect(res.visibleChapters.map((e) => e.id)).toEqual(['c1', 's1', 'b3', 'h2', 'm1']);
    expect(res.rejections.map((r) => [r.entry.id, r.reason])).toEqual([
      ['g2', 'generic-auto-title'],
      ['sl', 'slide-entry-hidden'],
    ]);
    expect(res.chapterCount).toBe(1);
    expect(res.sectionCount).toBe(3);
    expect(res.bookmarkCount).toBe(1);
  });

  it('never discards long bookmark or printed-Contents trees as noisy, but still judges heuristic headings', () => {
    const many = Array.from({ length: 35 }, (_, i) =>
      entry({ id: `b${i}`, title: `Chapter ${i + 1}: Topic`, pageNumber: i + 1, yOffset: i * 1000, source: 'bookmark' }),
    );
    expect(isNoisyOutline(many)).toBe(false);
    expect(getVisibleChaptersWithDebug(many).chapterCount).toBe(35);

    const headings = many.map((e) => ({ ...e, source: 'heading' as const }));
    expect(isNoisyOutline(headings)).toBe(true);
    expect(getVisibleChaptersWithDebug(headings).visibleChapters).toHaveLength(0);
  });

  it('orders entries by their live world position so two printouts never interleave', () => {
    const outline: OutlineEntry[] = [
      entry({ id: 'a1', title: 'A first', pageNumber: 1, yOffset: 0, yRatio: 0.1, printoutId: 'A' }),
      entry({ id: 'b1', title: 'B first', pageNumber: 1, yOffset: 50, yRatio: 0.1, printoutId: 'B' }),
      entry({ id: 'a2', title: 'A second', pageNumber: 2, yOffset: 1100, yRatio: 0.1, printoutId: 'A' }),
    ];
    // Printout B is placed below both pages of A.
    const placed = [rect('A', 0, 0), rect('A', 1, 1036), rect('B', 0, 2072)];
    const ids = getVisibleChaptersWithDebug(outline, { placedPages: placed }).visibleChapters.map((e) => e.id);
    expect(ids).toEqual(['a1', 'a2', 'b1']);
  });
});

describe('buildOutlineTree', () => {
  it('nests sections under chapters and keeps front matter before chapter 1 at the root', () => {
    const visible: OutlineEntry[] = [
      entry({ id: 'f1', title: '1. Introduction', level: 2 }),
      entry({ id: 'f2', title: '2. Accessing the online content', level: 2 }),
      entry({ id: 'c1', title: '1: Concept', level: 1 }),
      entry({ id: 's1', title: '1. What is assurance?', level: 2 }),
      entry({ id: 'x1', title: 'Detail', level: 3 }),
      entry({ id: 'm1', title: 'My bookmark', level: 1, source: 'manual' }),
      entry({ id: 'c2', title: '2: Process', level: 1 }),
    ];
    const tree = buildOutlineTree(visible);
    expect(tree.map((n) => n.entry.id)).toEqual(['f1', 'f2', 'c1', 'c2']);
    const c1 = tree[2];
    expect(c1.children.map((n) => n.entry.id)).toEqual(['s1']);
    // A manual bookmark sits inside the section it falls in (beside the level-3 detail, not
    // under it) and never adopts children: chapter 2 still starts a new root.
    expect(c1.children[0].children.map((n) => n.entry.id)).toEqual(['x1', 'm1']);
    expect(c1.children[0].children[1].depth).toBe(2);
    expect(findOutlineAncestorIds(tree, 'x1')).toEqual(['c1', 's1']);
    expect(findOutlineAncestorIds(tree, 'f2')).toEqual([]);
    expect(findOutlineAncestorIds(tree, 'missing')).toEqual([]);
  });
});

describe('jump resolution', () => {
  const placed = [rect('P', 0, 100, 1000, 20), rect('P', 1, 1136, 1000, 20)];

  it('resolves yRatio against the live content rect', () => {
    const e = entry({ id: 'e', title: 'Heading', pageNumber: 2, yOffset: 99999, yRatio: 0.5, printoutId: 'P' });
    // contentY 1156 + 0.5 * contentHeight 960
    expect(resolveOutlineEntryWorldY(e, placed)).toBe(1156 + 480);
  });

  it('falls back to the stored yOffset when the page is not placed', () => {
    const e = entry({ id: 'e', title: 'Heading', pageNumber: 7, yOffset: 4321, yRatio: 0.5, printoutId: 'P' });
    expect(resolveOutlineEntryWorldY(e, placed)).toBe(4321);
    const noPrintout = entry({ id: 'n', title: 'Legacy', yOffset: 77, yRatio: 0.2 });
    expect(resolveOutlineEntryWorldY(noPrintout, placed)).toBe(77);
  });

  it('keeps a legacy yOffset that still lies on its page, else jumps to the page content top', () => {
    const onPage = entry({ id: 'l1', title: 'Legacy', pageNumber: 1, yOffset: 400, printoutId: 'P' });
    expect(resolveOutlineEntryWorldY(onPage, placed)).toBe(400);
    const stale = entry({ id: 'l2', title: 'Legacy', pageNumber: 2, yOffset: 50, printoutId: 'P' });
    expect(resolveOutlineEntryWorldY(stale, placed)).toBe(1156);
  });

  it('findActiveOutlineEntry picks the last visible entry at or above the reading position', () => {
    const visible = [
      entry({ id: 'a', title: 'A', pageNumber: 1, yOffset: 0, yRatio: 0.1, printoutId: 'P' }),
      entry({ id: 'b', title: 'B', pageNumber: 1, yOffset: 0, yRatio: 0.6, printoutId: 'P' }),
      entry({ id: 'c', title: 'C', pageNumber: 2, yOffset: 0, yRatio: 0.2, printoutId: 'P' }),
    ];
    // b resolves to 120 + 576 = 696, c to 1156 + 192 = 1348
    expect(findActiveOutlineEntry(visible, 0, placed)?.id).toBe('a');
    expect(findActiveOutlineEntry(visible, 650, placed)?.id).toBe('b');
    expect(findActiveOutlineEntry(visible, 1300, placed)?.id).toBe('c');
    expect(findActiveOutlineEntry([], 1300, placed)).toBeNull();
  });
});

describe('per-printout merge and refresh', () => {
  it('mergeOutlineForPrintout keeps manual bookmarks and other printouts, replaces this printout and unowned auto entries', () => {
    const existing: OutlineEntry[] = [
      entry({ id: 'old', title: 'Old A entry', yOffset: 10, printoutId: 'A' }),
      entry({ id: 'other', title: 'B entry', yOffset: 5000, printoutId: 'B' }),
      entry({ id: 'man', title: 'Mine', yOffset: 700, printoutId: 'A', source: 'manual' }),
      entry({ id: 'legacy', title: 'Unowned auto', yOffset: 20 }),
    ];
    const fresh = [
      entry({ id: 'n1', title: 'New 1', yOffset: 100, printoutId: 'A' }),
      entry({ id: 'n2', title: 'New 2', yOffset: 900 }),
    ];
    const merged = mergeOutlineForPrintout(existing, 'A', fresh);
    expect(merged.map((e) => e.id)).toEqual(['n1', 'man', 'n2', 'other']);
    expect(merged.find((e) => e.id === 'n2')?.printoutId).toBe('A');
  });

  it('placedPageMetricsForPrintout returns content tops and heights by page index', () => {
    const placed = [rect('B', 0, 5000), rect('A', 1, 1136, 1000, 20), rect('A', 0, 100, 1000, 20)];
    expect(placedPageMetricsForPrintout(placed, 'A')).toEqual({
      pageOffsets: [120, 1156],
      pageHeights: [960, 960],
    });
  });

  it('getOutlineRefreshPlan only re-runs outdated whole-file PDF printouts', () => {
    const base: PrintoutPlacement = { id: 'p', blobId: 'blob', fileName: 'a.pdf', kind: 'pdf', x: 0, y: 0, width: 760 };
    expect(getOutlineRefreshPlan(base)).toEqual({ blobId: 'blob', cropRectsPt: undefined, pageLimit: undefined });
    expect(getOutlineRefreshPlan({ ...base, outlineVersion: OUTLINE_ALGO_VERSION })).toBeNull();
    expect(getOutlineRefreshPlan({ ...base, outlineVersion: OUTLINE_ALGO_VERSION - 1 })).not.toBeNull();
    expect(getOutlineRefreshPlan({ ...base, kind: 'docx' })).toBeNull();
    expect(getOutlineRefreshPlan({ ...base, pageRange: [5, 9] })).toBeNull();
    expect(getOutlineRefreshPlan({ ...base, pageRange: [1, 4], canonicalPdfBlobId: 'canon' })).toMatchObject({
      blobId: 'canon',
      pageLimit: 4,
    });
    const rectPt = { x: 10, y: 20, width: 300, height: 400 };
    const tf = {
      pageId: 'pg',
      section: 'Lesson',
      pageOrder: 1,
      sourcePdfPageNum: 1,
      rectPt,
      sourcePageSizePt: { width: 600, height: 800 },
      originalPageSizePt: { width: 600, height: 800 },
      detectionMethod: 'image-placement' as const,
      transformVersion: 1,
    };
    expect(getOutlineRefreshPlan({ ...base, pageTransforms: [tf] })?.cropRectsPt).toEqual([rectPt]);
    expect(getOutlineRefreshPlan({ ...base, pageTransforms: [tf], isOriginalBase: true })?.cropRectsPt).toBeUndefined();
  });
});
