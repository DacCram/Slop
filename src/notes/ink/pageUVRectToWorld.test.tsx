// @vitest-environment jsdom
// Find-in-document boxes are normalised to a printout page's viewport. They must land
// exactly on the canvas the stage paints that page into, for plain pages, pages with
// a detected/OneNote rectPt crop, and relinked original-base pages with margins.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NotePage, PrintoutPlacement } from '../data/types';
import type { PrintoutDocument } from '../docs/types';
import { clearMemoryFallbackForTests, saveBlobRecord } from '../data/idbStore';
import { getContentRect, normalizedUVToWorldPoint, pageUVRectToWorld, type PlacedPageRect } from './coordinates';

const PAGE_W_PT = 595;
const PAGE_H_PT = 842;
const CROP = { x: 50, y: 80, width: 400, height: 600 };

const fakeDoc: PrintoutDocument = {
  id: 'doc-uv',
  name: 'uv.pdf',
  kind: 'pdf',
  pageCount: 2,
  getPageInfo: (index: number) => ({
    index,
    width: 794,
    height: 1123,
    label: `Page ${index + 1}`,
    rawWidthPt: PAGE_W_PT,
    rawHeightPt: PAGE_H_PT,
  }),
  renderPage: vi.fn(async () => {}),
};

vi.mock('../docs/pdfDocument', () => ({
  loadPdfFromBuffer: vi.fn(async () => fakeDoc),
}));

// Imported after the mock so the stage loads the fake document.
const { ContinuousPageStage } = await import('../canvas/ContinuousPageStage');

describe('pageUVRectToWorld (pure)', () => {
  it('maps a plain page box onto the placed rect', () => {
    const rect: PlacedPageRect = { printoutId: 'p', pageIndex: 0, x: 32, y: 48, width: 760, height: 1075 };
    expect(pageUVRectToWorld(rect, 0, 0, 1, 1)).toEqual({ x: 32, y: 48, width: 760, height: 1075 });
    const r = pageUVRectToWorld(rect, 0.25, 0.5, 0.1, 0.02);
    expect(r.x).toBeCloseTo(32 + 190, 6);
    expect(r.y).toBeCloseTo(48 + 537.5, 6);
    expect(r.width).toBeCloseTo(76, 6);
    expect(r.height).toBeCloseTo(21.5, 6);
  });

  it('maps a rectPt-cropped page onto its content rect, like normalised ink', () => {
    const wPerPt = 760 / PAGE_W_PT;
    const rect: PlacedPageRect = {
      printoutId: 'p',
      pageIndex: 0,
      x: 32,
      y: 48,
      width: 760,
      height: Math.round(PAGE_H_PT * wPerPt),
      contentX: 32 + CROP.x * wPerPt,
      contentY: 48 + CROP.y * wPerPt,
      contentWidth: CROP.width * wPerPt,
      contentHeight: CROP.height * wPerPt,
      sourceWidthPt: PAGE_W_PT,
      sourceHeightPt: PAGE_H_PT,
      rectPt: CROP,
    };
    const content = getContentRect(rect);
    expect(pageUVRectToWorld(rect, 0, 0, 1, 1)).toEqual(content);
    const r = pageUVRectToWorld(rect, 0.3, 0.6, 0.2, 0.05);
    const ink = normalizedUVToWorldPoint(0.3, 0.6, content);
    expect(r.x).toBeCloseTo(ink.x, 6);
    expect(r.y).toBeCloseTo(ink.y, 6);
    expect(r.width).toBeCloseTo(0.2 * content.width, 6);
    expect(r.height).toBeCloseTo(0.05 * content.height, 6);
  });

  it('ignores the OneNote rectPt on original-base pages and skips the margin canvas', () => {
    const rect: PlacedPageRect = {
      printoutId: 'p',
      pageIndex: 0,
      // Expanded margin canvas around the original page.
      x: -20,
      y: 10,
      width: 900,
      height: 1200,
      contentX: 40,
      contentY: 60,
      contentWidth: 760,
      contentHeight: 1075,
      rawWidthPt: PAGE_W_PT,
      rawHeightPt: PAGE_H_PT,
      rectPt: CROP,
      isOriginalBase: true,
    };
    expect(pageUVRectToWorld(rect, 0, 0, 1, 1)).toEqual({ x: 40, y: 60, width: 760, height: 1075 });
    const r = pageUVRectToWorld(rect, 0.5, 0.5, 0.1, 0.1);
    expect(r.x).toBeCloseTo(40 + 380, 6);
    expect(r.y).toBeCloseTo(60 + 537.5, 6);
  });
});

function makePage(printouts: PrintoutPlacement[]): NotePage {
  return {
    id: 'pg_uv',
    notebookId: 'nb_1',
    sectionId: 'sec_1',
    title: 'UV',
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
    printouts,
    tags: [],
    order: 0,
    createdAt: 1000,
    updatedAt: '0000000001000-0001-test',
    updatedWallMs: 1000,
  };
}

const transform = (pageOrder: number) => ({
  pageId: 'pg_uv',
  section: 'S',
  pageOrder,
  sourcePdfPageNum: pageOrder,
  rectPt: CROP,
  sourcePageSizePt: { width: PAGE_W_PT, height: PAGE_H_PT },
  originalPageSizePt: { width: PAGE_W_PT, height: PAGE_H_PT },
  detectionMethod: 'image-placement' as const,
  transformVersion: 1,
});

describe('pageUVRectToWorld matches the canvas the stage paints', () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
    window.localStorage.clear();
    clearMemoryFallbackForTests();
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
    if (!HTMLCanvasElement.prototype.getContext) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      HTMLCanvasElement.prototype.getContext = (() => null) as any;
    }
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
      () => new Proxy({}, { get: () => vi.fn() }) as unknown as CanvasRenderingContext2D,
    );
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  async function mount(printouts: PrintoutPlacement[]): Promise<PlacedPageRect[]> {
    for (const pr of printouts) {
      await saveBlobRecord({
        id: pr.blobId,
        name: pr.fileName,
        mimeType: 'application/pdf',
        bytes: new Uint8Array([1, 2, 3, 4]).buffer,
        createdAt: 1000,
      });
    }
    let placed: PlacedPageRect[] = [];
    act(() => {
      root.render(
        <ContinuousPageStage
          page={makePage(printouts)}
          activeTool="pen"
          activeColor="#000000"
          activeSize={3}
          activeOpacity={1}
          darkPaper={false}
          fingerDrawing={false}
          shapeSnapEnabled={false}
          scribbleEraseEnabled={false}
          ruler={{ visible: false, cx: 400, cy: 300, angleDeg: 0, length: 400 }}
          onRulerChange={vi.fn()}
          selectedStrokeIds={[]}
          onSelectionChange={vi.fn()}
          onPageMutate={vi.fn()}
          onUndo={vi.fn()}
          onRedo={vi.fn()}
          onZoomChange={vi.fn()}
          onPlacedPagesChange={(p) => {
            placed = p;
          }}
        />,
      );
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 80));
    });
    return placed;
  }

  /**
   * World rect of each painted page canvas (tile position plus the canvas offset inside
   * it), by page index. Only tiles inside jsdom's default viewport are mounted.
   */
  function paintedCanvasRects(): Map<number, { x: number; y: number; width: number; height: number }> {
    const out = new Map<number, { x: number; y: number; width: number; height: number }>();
    for (const c of host.querySelectorAll<HTMLCanvasElement>('canvas[data-preview-layer="printout"]')) {
      const tile = c.parentElement as HTMLElement;
      const pageIdx = Number(c.dataset.testid?.replace('printout-canvas-', '')) - 1;
      out.set(pageIdx, {
        x: parseFloat(tile.style.left) + parseFloat(c.style.left),
        y: parseFloat(tile.style.top) + parseFloat(c.style.top),
        width: parseFloat(c.style.width),
        height: parseFloat(c.style.height),
      });
    }
    return out;
  }

  function expectSameRect(
    a: { x: number; y: number; width: number; height: number },
    b: { x: number; y: number; width: number; height: number },
  ) {
    expect(a.x).toBeCloseTo(b.x, 3);
    expect(a.y).toBeCloseTo(b.y, 3);
    expect(a.width).toBeCloseTo(b.width, 3);
    expect(a.height).toBeCloseTo(b.height, 3);
  }

  it('for a OneNote slice whose pages carry a rectPt crop', async () => {
    const placed = await mount([
      {
        id: 'pr_crop',
        blobId: 'blob_crop',
        fileName: 'onenote.pdf',
        kind: 'pdf',
        x: 32,
        y: 48,
        width: 760,
        annotationExtensionPt: 40,
        pageTransforms: [transform(1), transform(2)],
      },
    ]);
    expect(placed).toHaveLength(2);
    const painted = paintedCanvasRects();
    expect(painted.size).toBeGreaterThan(0);
    for (const [i, canvasRect] of painted) {
      const rect = placed.find((r) => r.pageIndex === i)!;
      // The crop really is a sub-rect of the tile here, so this is not the trivial case.
      expect(getContentRect(rect).width).toBeLessThan(rect.width - 1);
      expectSameRect(pageUVRectToWorld(rect, 0, 0, 1, 1), canvasRect);
    }
  });

  it('for a relinked original-base printout with annotation margins', async () => {
    const placed = await mount([
      {
        id: 'pr_orig',
        blobId: 'blob_orig',
        fileName: 'original.pdf',
        kind: 'pdf',
        x: 32,
        y: 48,
        width: 760,
        isOriginalBase: true,
        annotationExtensionPt: 60,
        pageTransforms: [transform(1), transform(2)],
      },
    ]);
    expect(placed).toHaveLength(2);
    const painted = paintedCanvasRects();
    expect(painted.size).toBeGreaterThan(0);
    for (const [i, canvasRect] of painted) {
      const rect = placed.find((r) => r.pageIndex === i)!;
      expect(rect.width).toBeGreaterThan(getContentRect(rect).width + 1);
      expectSameRect(pageUVRectToWorld(rect, 0, 0, 1, 1), canvasRect);
      const mid = pageUVRectToWorld(rect, 0.5, 0.25, 0.1, 0.01);
      expect(mid.x).toBeCloseTo(canvasRect.x + 0.5 * canvasRect.width, 3);
      expect(mid.y).toBeCloseTo(canvasRect.y + 0.25 * canvasRect.height, 3);
    }
  });
});
