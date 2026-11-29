// @vitest-environment jsdom
// iPad regression: a fast finger swipe on a long PDF printout used to snap back
// to page 2 because fling momentum (and wheel scrolling) were clamped to one
// screen height instead of the document height.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NotePage } from '../data/types';
import type { PrintoutDocument } from '../docs/types';
import { clearMemoryFallbackForTests, saveBlobRecord } from '../data/idbStore';
import { ContinuousPageStage, clampStagePan } from './ContinuousPageStage';

// Same page count and A4 portrait size as "AC113 ARF Course notes to be used in class.pdf".
const PAGE_COUNT = 144;
const longDoc: PrintoutDocument = {
  id: 'doc-ac113-long',
  name: 'AC113 ARF Course notes to be used in class.pdf',
  kind: 'pdf',
  pageCount: PAGE_COUNT,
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
    id: 'pg_fling',
    notebookId: 'nb_1',
    sectionId: 'sec_1',
    title: 'AC113',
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
      {
        id: 'pr_ac113',
        blobId: 'blob_ac113',
        fileName: 'AC113 ARF Course notes to be used in class.pdf',
        kind: 'pdf',
        x: 32,
        y: 48,
        width: 760,
      },
    ],
    tags: [],
    order: 0,
    createdAt: 1000,
    updatedAt: '0000000001000-0001-test',
    updatedWallMs: 1000,
  };
}

describe('clampStagePan', () => {
  it('bounds panning by the document height, not the screen height', () => {
    const viewport = { width: 1024, height: 768 };
    const world = { width: 1480, height: 144 * 1111 };
    // Old bound was -(768 - 120) = -648, i.e. about page 2.
    expect(clampStagePan(0, -50_000, 1, world, viewport).ty).toBe(-50_000);
    expect(clampStagePan(0, -1e9, 1, world, viewport).ty).toBe(-(world.height - 120));
    expect(clampStagePan(0, 500, 1, world, viewport).ty).toBe(180);
    // Short pages keep the previous viewport-based floor.
    expect(clampStagePan(0, -1e9, 1, { width: 400, height: 300 }, viewport).ty).toBe(-(768 - 120));
  });
});

describe('ContinuousPageStage fast finger swipe on a long PDF printout', () => {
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
      () =>
        new Proxy({}, { get: () => vi.fn() }) as unknown as CanvasRenderingContext2D,
    );
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('keeps travelling past page 2 after a quick flick instead of snapping back', async () => {
    await saveBlobRecord({
      id: 'blob_ac113',
      name: 'AC113 ARF Course notes to be used in class.pdf',
      mimeType: 'application/pdf',
      bytes: new Uint8Array([1, 2, 3, 4]).buffer,
      createdAt: 1000,
    });
    act(() => {
      root.render(
        <div style={{ width: 1024, height: 768 }}>
          <ContinuousPageStage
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
          />
        </div>,
      );
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 80));
    });
    const stage = host.querySelector('[data-testid="continuous-page-stage"]') as HTMLElement;
    const world = stage.querySelector('[data-stage-world="true"]') as HTMLElement;
    expect(host.querySelectorAll('[data-testid^="printout-tile-"]').length).toBeGreaterThan(0);
    const readTy = () => {
      const m = world.style.transform.match(/translate3d\(([-\d.]+)px,\s*([-\d.]+)px/);
      return m ? Number(m[2]) : NaN;
    };
    const scale = () => Number(stage.getAttribute('data-zoom') || '1');

    const touch = (type: 'touchstart' | 'touchmove' | 'touchend', y: number | null) => {
      const pts = y === null ? [] : [{ identifier: 7, clientX: 500, clientY: y, touchType: 'direct' }];
      const changed = [{ identifier: 7, clientX: 500, clientY: y ?? 120, touchType: 'direct' }];
      const evt = new Event(type, { bubbles: true, cancelable: true });
      Object.assign(evt, { touches: pts, targetTouches: pts, changedTouches: type === 'touchend' ? changed : pts });
      stage.dispatchEvent(evt);
    };

    // Quick upward flick: ~480px in ~50ms, released while still moving.
    const startTy = readTy();
    act(() => touch('touchstart', 650));
    for (const y of [560, 440, 320, 200, 120]) {
      await act(async () => {
        await new Promise((r) => setTimeout(r, 10));
        touch('touchmove', y);
      });
    }
    act(() => touch('touchend', null));
    const tyAtRelease = readTy();
    expect(tyAtRelease).toBeLessThan(startTy - 400);

    // Let momentum run out.
    await act(async () => {
      await new Promise((r) => setTimeout(r, 1500));
    });
    const settledTy = readTy();
    const oldScreenBound = -(768 * scale() - 120);
    // Momentum carries further down the document, past the old one-screen bound,
    // and never jumps back up towards page 2.
    expect(settledTy).toBeLessThan(tyAtRelease);
    expect(settledTy).toBeLessThan(oldScreenBound - 200);
  }, 15000);
});
