// @vitest-environment jsdom
// The zoom pill (+ / - / %) and Ctrl/Cmd +/-/0 used to zoom around the document origin,
// so on page 10 of a long printout one press threw the reader a full screen away. They now
// zoom around the middle of the visible stage, like pinch and Ctrl+wheel.
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NotePage } from '../data/types';
import type { PrintoutDocument } from '../docs/types';
import { clearMemoryFallbackForTests, saveBlobRecord } from '../data/idbStore';
import {
  ContinuousPageStage,
  zoomTransformAround,
  type ContinuousPageStageHandle,
} from './ContinuousPageStage';

const longDoc: PrintoutDocument = {
  id: 'doc-zoom-long',
  name: 'long.pdf',
  kind: 'pdf',
  pageCount: 60,
  getPageInfo: (index: number) => ({
    index,
    width: 794,
    height: 1123,
    label: `Page ${index + 1}`,
    rawWidthPt: 595,
    rawHeightPt: 842,
  }),
  renderPage: vi.fn(async () => {}),
};

vi.mock('../docs/pdfDocument', () => ({
  loadPdfFromBuffer: vi.fn(async () => longDoc),
}));

function makePage(): NotePage {
  return {
    id: 'pg_zoom',
    notebookId: 'nb_1',
    sectionId: 'sec_1',
    title: 'Zoom',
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
    printouts: [
      { id: 'pr_long', blobId: 'blob_long', fileName: 'long.pdf', kind: 'pdf', x: 32, y: 48, width: 760 },
    ],
    tags: [],
    order: 0,
    createdAt: 1000,
    updatedAt: '0000000001000-0001-test',
    updatedWallMs: 1000,
  };
}

describe('zoomTransformAround', () => {
  it('keeps the world point under the anchor fixed and clamps the scale', () => {
    const cases = [
      { prev: { tx: 304, ty: 76, scale: 1 }, next: 1.1, ax: 590, ay: 370 },
      { prev: { tx: -812, ty: -48_000, scale: 2.06 }, next: 2.2, ax: 683, ay: 512 },
      { prev: { tx: 24, ty: -9_000, scale: 0.7 }, next: 0.6, ax: 400, ay: 300 },
    ];
    for (const { prev, next, ax, ay } of cases) {
      const out = zoomTransformAround(prev, next, ax, ay);
      expect(out.scale).toBeCloseTo(next, 9);
      expect((ax - out.tx) / out.scale).toBeCloseTo((ax - prev.tx) / prev.scale, 6);
      expect((ay - out.ty) / out.scale).toBeCloseTo((ay - prev.ty) / prev.scale, 6);
    }
    expect(zoomTransformAround({ tx: 0, ty: 0, scale: 1 }, 9, 0, 0).scale).toBe(3);
    expect(zoomTransformAround({ tx: 0, ty: 0, scale: 1 }, 0.1, 0, 0).scale).toBe(0.5);
  });
});

describe('ContinuousPageStage zoom buttons keep the reading position', () => {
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

  it('zooms +/-/reset around the middle of the stage, not the top of the document', async () => {
    await saveBlobRecord({
      id: 'blob_long',
      name: 'long.pdf',
      mimeType: 'application/pdf',
      bytes: new Uint8Array([1, 2, 3, 4]).buffer,
      createdAt: 1000,
    });
    const ref = React.createRef<ContinuousPageStageHandle>();
    act(() => {
      root.render(
        <ContinuousPageStage
          ref={ref}
          page={makePage()}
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
        />,
      );
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 80));
    });
    const stage = host.querySelector('[data-testid="continuous-page-stage"]') as HTMLElement;
    const world = stage.querySelector('[data-stage-world="true"]') as HTMLElement;
    const read = () => {
      const m = world.style.transform.match(/translate3d\(([-\d.]+)px,\s*([-\d.]+)px/);
      return { tx: Number(m?.[1]), ty: Number(m?.[2]), scale: Number(stage.getAttribute('data-zoom') || '1') };
    };
    // jsdom has no layout, so the stage falls back to its default 1180x740 viewport.
    const centre = () => {
      const t = read();
      return { x: (590 - t.tx) / t.scale, y: (370 - t.ty) / t.scale };
    };

    // Read somewhere deep in the document (about page 18).
    act(() => ref.current!.scrollToWorldY(20_000));
    const before = centre();
    expect(before.y).toBeGreaterThan(19_000);

    act(() => ref.current!.stepZoom(0.1));
    expect(read().scale).toBeCloseTo(1.1, 5);
    expect(centre().x).toBeCloseTo(before.x, 0);
    expect(centre().y).toBeCloseTo(before.y, 0);

    act(() => ref.current!.stepZoom(-0.1));
    expect(read().scale).toBeCloseTo(1, 5);
    expect(centre().y).toBeCloseTo(before.y, 0);

    // 206% steps onto the 10% grid: + gives 220%, - gives 200%.
    act(() => ref.current!.setZoom(2.06));
    expect(centre().y).toBeCloseTo(before.y, 0);
    act(() => ref.current!.stepZoom(0.1));
    expect(read().scale).toBeCloseTo(2.2, 5);
    act(() => ref.current!.stepZoom(-0.1));
    act(() => ref.current!.stepZoom(-0.1));
    expect(read().scale).toBeCloseTo(2.0, 5);
    expect(centre().y).toBeCloseTo(before.y, 0);

    // The % label / Ctrl+0 returns to 100% in place instead of jumping to the top.
    act(() => ref.current!.resetZoom());
    expect(read().scale).toBeCloseTo(1, 5);
    expect(read().ty).not.toBe(76);
    expect(centre().y).toBeCloseTo(before.y, 0);
  }, 15000);
});
