// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NotePage } from '../data/types';
import type { PrintoutDocument } from '../docs/types';
import { clearMemoryFallbackForTests, saveBlobRecord } from '../data/idbStore';
import { ContinuousPageStage } from './ContinuousPageStage';

const mockRenderPage = vi.fn(async () => {});
const mockDoc: PrintoutDocument = {
  id: 'doc-test-1',
  name: 'sample.pdf',
  kind: 'pdf',
  pageCount: 1,
  getPageInfo: () => ({
    index: 0,
    width: 794,
    height: 1123,
    label: 'Page 1',
    rawWidthPt: 595,
    rawHeightPt: 842,
  }),
  renderPage: mockRenderPage,
};

vi.mock('../docs/pdfDocument', () => ({
  loadPdfFromBuffer: vi.fn(async () => mockDoc),
}));

function makeTestPage(withPrintout = false): NotePage {
  return {
    id: 'pg_pinch_test',
    notebookId: 'nb_1',
    sectionId: 'sec_1',
    title: 'Pinch Test Page',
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
    printouts: withPrintout
      ? [
          {
            id: 'pr_1',
            blobId: 'blob_pdf_1',
            fileName: 'sample.pdf',
            kind: 'pdf',
            x: 32,
            y: 48,
            width: 760,
          },
        ]
      : [],
    tags: [],
    order: 0,
    createdAt: 1000,
    updatedAt: '0000000001000-0001-test',
    updatedWallMs: 1000,
  };
}

describe('ContinuousPageStage iPad Pinch Isolation & Printout Stability', () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
    window.localStorage.clear();
    clearMemoryFallbackForTests();
    mockRenderPage.mockClear();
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
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => {
      return {
        save: vi.fn(),
        restore: vi.fn(),
        setTransform: vi.fn(),
        clearRect: vi.fn(),
        fillRect: vi.fn(),
        strokeRect: vi.fn(),
        beginPath: vi.fn(),
        moveTo: vi.fn(),
        lineTo: vi.fn(),
        stroke: vi.fn(),
        fill: vi.fn(),
        arc: vi.fn(),
        closePath: vi.fn(),
        quadraticCurveTo: vi.fn(),
        setLineDash: vi.fn(),
        drawImage: vi.fn(),
        rect: vi.fn(),
        clip: vi.fn(),
      } as unknown as CanvasRenderingContext2D;
    });
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    host.remove();
    window.history.replaceState({}, '', '/');
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  const settlePenGuard = async () => {
    await new Promise((r) => setTimeout(r, 320));
  };

  function renderStage() {
    const onZoomChange = vi.fn();
    act(() => {
      root.render(
        <div>
          <header data-testid="mock-top-toolbar">Toolbar</header>
          <div style={{ width: 1024, height: 768 }}>
            <ContinuousPageStage
              page={makeTestPage(false)}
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
              onZoomChange={onZoomChange}
            />
          </div>
        </div>,
      );
    });
    const stage = host.querySelector('[data-testid="continuous-page-stage"]') as HTMLElement;
    expect(stage).not.toBeNull();
    vi.spyOn(stage, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      right: 1024,
      bottom: 768,
      width: 1024,
      height: 768,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });
    const toolbar = host.querySelector('[data-testid="mock-top-toolbar"]') as HTMLElement;
    return { stage, toolbar, onZoomChange };
  }

  it('uses direct TouchEvent pinch, Safari GestureEvent, and ctrl+wheel without platform engine overrides', async () => {
    const { stage } = renderStage();
    expect(stage.getAttribute('data-pinch-engine')).toBeNull();
    expect(host.querySelector('[data-testid="ipad-pinch-debug-overlay"]')).toBeNull();
    expect(stage.style.touchAction).toBe('none');
    expect(stage.style.overscrollBehavior).toBe('none');

    const touchEvent = (
      type: 'touchstart' | 'touchmove' | 'touchend',
      touches: Array<{ identifier: number; clientX: number; clientY: number }>,
      changedTouches = touches,
    ): Event => {
      const evt = new Event(type, { bubbles: true, cancelable: true });
      Object.assign(evt, { touches, targetTouches: touches, changedTouches });
      stage.dispatchEvent(evt);
      return evt;
    };

    const twoFingers = [
      { identifier: 1, clientX: 200, clientY: 200 },
      { identifier: 2, clientX: 300, clientY: 200 },
    ];
    const spreadFingers = [
      { identifier: 1, clientX: 150, clientY: 200 },
      { identifier: 2, clientX: 350, clientY: 200 },
    ];
    const start = touchEvent('touchstart', twoFingers);
    expect(start.defaultPrevented).toBe(true);
    const move = touchEvent('touchmove', spreadFingers);
    expect(move.defaultPrevented).toBe(true);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 150));
    });
    const zoomAfterTouch = Number(stage.getAttribute('data-zoom'));
    expect(zoomAfterTouch).toBeGreaterThan(1.5);
    touchEvent('touchend', [], twoFingers);

    const gesture = (scale: number): Event => {
      const evt = new Event('gesturechange', { bubbles: true, cancelable: true });
      Object.assign(evt, { scale, clientX: 300, clientY: 200 });
      document.dispatchEvent(evt);
      return evt;
    };
    const gChange = gesture(1.4);
    expect(gChange.defaultPrevented).toBe(true);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 150));
    });
    document.dispatchEvent(new Event('gestureend', { bubbles: true, cancelable: true }));
    const zoomAfterGesture = Number(stage.getAttribute('data-zoom'));
    expect(zoomAfterGesture).toBeGreaterThan(zoomAfterTouch);

    const wheelEvt = new WheelEvent('wheel', {
      bubbles: true,
      cancelable: true,
      ctrlKey: true,
      deltaY: -30,
      clientX: 300,
      clientY: 200,
    });
    await act(async () => {
      stage.dispatchEvent(wheelEvt);
      await new Promise((r) => setTimeout(r, 140));
    });
    expect(wheelEvt.defaultPrevented).toBe(true);
    expect(Number(stage.getAttribute('data-zoom'))).toBeGreaterThan(zoomAfterGesture);
  });

  it('clamps wheel panning to viewport bounds without applying wheel momentum', async () => {
    const { stage } = renderStage();
    const stageWorld = stage.querySelector('[data-stage-world="true"]') as HTMLElement;
    const readTy = () => {
      const m = stageWorld.style.transform.match(/translate3d\(([-\d.]+)px,\s*([-\d.]+)px/);
      return m ? Number(m[2]) : 76;
    };

    const initialTy = readTy();
    act(() => {
      stage.dispatchEvent(
        new WheelEvent('wheel', {
          bubbles: true,
          cancelable: true,
          deltaX: 0,
          deltaY: 18,
          deltaMode: 0,
        }),
      );
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 12));
    });
    act(() => {
      stage.dispatchEvent(
        new WheelEvent('wheel', {
          bubbles: true,
          cancelable: true,
          deltaX: 0,
          deltaY: 34,
          deltaMode: 0,
        }),
      );
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 12));
    });
    act(() => {
      stage.dispatchEvent(
        new WheelEvent('wheel', {
          bubbles: true,
          cancelable: true,
          deltaX: 0,
          deltaY: 42,
          deltaMode: 0,
        }),
      );
    });

    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 120));
    });
    const tyAfterWheel = readTy();
    expect(tyAfterWheel).toBe(initialTy - 94);

    // Wheel scrolling does not start pan momentum; it stays where the last tick put it.
    await act(async () => {
      await new Promise((r) => setTimeout(r, 180));
    });
    expect(readTy()).toBe(tyAfterWheel);
  });

  it('does NOT apply momentum for single-line, multi-line, fractional, or line-mode mouse scroll wheel ticks', async () => {
    const { stage } = renderStage();
    const stageWorld = stage.querySelector('[data-stage-world="true"]') as HTMLElement;
    const readTy = () => {
      const m = stageWorld.style.transform.match(/translate3d\(([-\d.]+)px,\s*([-\d.]+)px/);
      return m ? Number(m[2]) : 76;
    };

    const initialTy = readTy();
    // 1. Multi-line / fractional DPI-scaled mouse wheel ticks (e.g., 5 lines @ 150% DPI = 166.6667, 266.6667)
    act(() => {
      stage.dispatchEvent(
        new WheelEvent('wheel', {
          bubbles: true,
          cancelable: true,
          deltaX: 0,
          deltaY: 166.6667,
          deltaMode: 0,
        }),
      );
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 14));
    });
    act(() => {
      stage.dispatchEvent(
        new WheelEvent('wheel', {
          bubbles: true,
          cancelable: true,
          deltaX: 0,
          deltaY: 266.6667,
          deltaMode: 0,
        }),
      );
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    const tyAfterMultiLine = readTy();
    expect(tyAfterMultiLine).toBeCloseTo(initialTy - 433.3334, 1);

    await act(async () => {
      await new Promise((r) => setTimeout(r, 160));
    });
    expect(readTy()).toBeCloseTo(tyAfterMultiLine, 1);

    // 2. Repeated uniform small fractional mouse wheel ticks (33.3333)
    act(() => {
      stage.dispatchEvent(
        new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaX: 0, deltaY: 33.3333, deltaMode: 0 }),
      );
      stage.dispatchEvent(
        new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaX: 0, deltaY: 33.3333, deltaMode: 0 }),
      );
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 160));
    });
    expect(readTy()).toBeCloseTo(tyAfterMultiLine - 66.6666, 1);

    // 3. Line-mode wheel (deltaMode: 1)
    const tyBeforeLineMode = readTy();
    act(() => {
      stage.dispatchEvent(
        new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaX: 0, deltaY: 5, deltaMode: 1 }),
      );
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 160));
    });
    expect(readTy()).toBeCloseTo(tyBeforeLineMode - 5, 1);
  });

  it('draws consecutive Apple Pencil strokes <100ms apart, discards cancelled ink, and keeps the stylus touch fallback', async () => {
    const onPageMutate = vi.fn();
    let currentPage = makeTestPage(false);
    const renderWithPage = (pg: NotePage) => {
      act(() => {
        root.render(
          <div style={{ width: 1024, height: 768 }}>
            <ContinuousPageStage
              page={pg}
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
              onPageMutate={(next, opts) => {
                currentPage = next;
                onPageMutate(next, opts);
              }}
              onUndo={vi.fn()}
              onRedo={vi.fn()}
              onZoomChange={vi.fn()}
            />
          </div>,
        );
      });
    };
    renderWithPage(currentPage);

    const stage = host.querySelector('[data-testid="continuous-page-stage"]') as HTMLElement;
    vi.spyOn(stage, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      right: 1024,
      bottom: 768,
      width: 1024,
      height: 768,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    const dispatchStagePointer = (
      type: 'pointerdown' | 'pointermove' | 'pointerup' | 'pointercancel',
      opts: { pointerId: number; clientX: number; clientY: number; pressure?: number },
    ) => {
      const evt = new MouseEvent(type, {
        bubbles: true,
        cancelable: true,
        button: 0,
        buttons: type === 'pointerup' || type === 'pointercancel' ? 0 : 1,
        clientX: opts.clientX,
        clientY: opts.clientY,
      });
      Object.assign(evt, {
        pointerId: opts.pointerId,
        pointerType: 'pen',
        pressure: opts.pressure ?? 0.6,
      });
      stage.dispatchEvent(evt);
    };

    await settlePenGuard();

    // 1. Stroke 1 via pen PointerEvent
    act(() => {
      dispatchStagePointer('pointerdown', { pointerId: 101, clientX: 400, clientY: 200 });
      dispatchStagePointer('pointermove', { pointerId: 101, clientX: 440, clientY: 210 });
      dispatchStagePointer('pointerup', { pointerId: 101, clientX: 440, clientY: 210 });
    });
    expect(onPageMutate).toHaveBeenCalledTimes(1);
    expect(currentPage.strokes.length).toBe(1);
    renderWithPage(currentPage);

    // 2. Consecutive pen stroke <100ms later with pointercancel discards that in-progress stroke
    act(() => {
      dispatchStagePointer('pointerdown', { pointerId: 102, clientX: 460, clientY: 200 });
      dispatchStagePointer('pointermove', { pointerId: 102, clientX: 500, clientY: 215 });
      dispatchStagePointer('pointercancel', { pointerId: 102, clientX: 505, clientY: 215 });
    });
    expect(onPageMutate).toHaveBeenCalledTimes(1);
    expect(currentPage.strokes.length).toBe(1);
    renderWithPage(currentPage);

    // 3. A pointermove without a matching pointerdown is ignored; the next valid stroke commits
    act(() => {
      dispatchStagePointer('pointermove', { pointerId: 103, clientX: 520, clientY: 220, pressure: 0.6 });
      dispatchStagePointer('pointerup', { pointerId: 103, clientX: 565, clientY: 235 });
    });
    expect(onPageMutate).toHaveBeenCalledTimes(1);
    expect(currentPage.strokes.length).toBe(1);

    act(() => {
      dispatchStagePointer('pointerdown', { pointerId: 104, clientX: 520, clientY: 220 });
      dispatchStagePointer('pointermove', { pointerId: 104, clientX: 560, clientY: 235 });
      dispatchStagePointer('pointerup', { pointerId: 104, clientX: 565, clientY: 235 });
    });
    expect(onPageMutate).toHaveBeenCalledTimes(2);
    expect(currentPage.strokes.length).toBe(2);
    renderWithPage(currentPage);

    // 4. Stylus TouchEvent fallback still commits ink when PointerEvents are dropped
    act(() => {
      const tStart = new Event('touchstart', { bubbles: true, cancelable: true });
      Object.assign(tStart, {
        changedTouches: [{ identifier: 201, clientX: 580, clientY: 240, force: 0.65, touchType: 'stylus' }],
        touches: [{ identifier: 201, clientX: 580, clientY: 240, force: 0.65, touchType: 'stylus' }],
      });
      stage.dispatchEvent(tStart);

      const tMove = new Event('touchmove', { bubbles: true, cancelable: true });
      Object.assign(tMove, {
        changedTouches: [{ identifier: 201, clientX: 620, clientY: 255, force: 0.65, touchType: 'stylus' }],
        touches: [{ identifier: 201, clientX: 620, clientY: 255, force: 0.65, touchType: 'stylus' }],
      });
      stage.dispatchEvent(tMove);

      const tEnd = new Event('touchend', { bubbles: true, cancelable: true });
      Object.assign(tEnd, {
        changedTouches: [{ identifier: 201, clientX: 620, clientY: 255, force: 0.65, touchType: 'stylus' }],
        touches: [],
      });
      stage.dispatchEvent(tEnd);
    });
    expect(onPageMutate).toHaveBeenCalledTimes(3);
    expect(currentPage.strokes.length).toBe(3);
  });

  it('allows Apple Pencil drawing over accounting templates without opening the accounting menu', async () => {
    const onSelectAccountingShape = vi.fn();
    const onPageMutate = vi.fn();
    const pgWithAccounting: NotePage = {
      ...makeTestPage(false),
      accountingShapes: [
        {
          id: 'tacc_test_1',
          kind: 't-account',
          x: 60,
          y: 80,
          width: 520,
          title: '',
          showTitle: true,
          titleInputMode: 'keyboard',
          currencySymbol: '£',
          showDateCol: true,
          showDetailsCol: true,
          showAmountCol: true,
          debitRows: [{ id: 'r1', date: '', details: '', amount: '' }],
          creditRows: [{ id: 'r2', date: '', details: '', amount: '' }],
          showTotals: false,
          showBalanceLines: false,
        },
      ],
    };

    act(() => {
      root.render(
        <div style={{ width: 1024, height: 768 }}>
          <ContinuousPageStage
            page={pgWithAccounting}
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
            selectedAccountingShapeId={null}
            onSelectAccountingShape={onSelectAccountingShape}
            onPageMutate={onPageMutate}
            onUndo={vi.fn()}
            onRedo={vi.fn()}
            onZoomChange={vi.fn()}
          />
        </div>,
      );
    });

    const stage = host.querySelector('[data-testid="continuous-page-stage"]') as HTMLElement;
    vi.spyOn(stage, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      right: 1024,
      bottom: 768,
      width: 1024,
      height: 768,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    const accInput = host.querySelector('[data-accounting-shape="true"] input') as HTMLInputElement;
    expect(accInput).not.toBeNull();

    await settlePenGuard();

    const dispatchPen = (type: 'pointerdown' | 'pointermove' | 'pointerup', x: number, y: number) => {
      const evt = new MouseEvent(type, {
        bubbles: true,
        cancelable: true,
        button: 0,
        buttons: type === 'pointerup' ? 0 : 1,
        clientX: x,
        clientY: y,
      });
      Object.assign(evt, { pointerId: 301, pointerType: 'pen', pressure: 0.6 });
      (type === 'pointerdown' ? accInput : stage).dispatchEvent(evt);
    };

    act(() => {
      dispatchPen('pointerdown', 140, 180);
      dispatchPen('pointermove', 220, 195);
      dispatchPen('pointerup', 220, 195);
    });

    expect(onPageMutate).toHaveBeenCalledTimes(1);
    expect(onSelectAccountingShape).not.toHaveBeenCalledWith('tacc_test_1');
  });

  it('rerenders printouts once when zoom settles and keeps them stable when strokes are added', async () => {
    await saveBlobRecord({
      id: 'blob_pdf_1',
      name: 'sample.pdf',
      mimeType: 'application/pdf',
      bytes: new Uint8Array([1, 2, 3, 4]).buffer,
      createdAt: 1000,
    });

    const basePage = makeTestPage(true);
    act(() => {
      root.render(
        <div style={{ width: 1024, height: 768 }}>
          <ContinuousPageStage
            page={basePage}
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
      await new Promise((r) => setTimeout(r, 60));
    });
    expect(mockRenderPage.mock.calls.map((c) => (c as unknown[])[2])).toEqual([2]);

    const stage = host.querySelector('[data-testid="continuous-page-stage"]') as HTMLElement;
    // Zoom to ~1.4x (within Tier 1 hysteresis) -> should NOT re-render printout
    act(() => {
      stage.dispatchEvent(
        new WheelEvent('wheel', {
          bubbles: true,
          cancelable: true,
          ctrlKey: true,
          deltaY: -34,
          clientX: 400,
          clientY: 300,
        }),
      );
    });
    // Let the transform commit first, then let the delayed PDF backing-scale effect run.
    await act(async () => {
      await new Promise((r) => setTimeout(r, 180));
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 320));
    });
    const settledScales = mockRenderPage.mock.calls.map((c) => (c as unknown[])[2]);
    expect(settledScales.length).toBeGreaterThan(1);
    expect(settledScales.at(-1)).toBeGreaterThan(2);

    // Add an ink stroke -> should NOT re-render printout
    act(() => {
      root.render(
        <div style={{ width: 1024, height: 768 }}>
          <ContinuousPageStage
            page={{
              ...basePage,
              strokes: [
                {
                  id: 's_1',
                  tool: 'pen',
                  color: '#000000',
                  size: 3,
                  opacity: 1,
                  points: [
                    { x: 100, y: 100, p: 0.5, tx: 0, ty: 0, t: 1 },
                    { x: 120, y: 120, p: 0.5, tx: 0, ty: 0, t: 2 },
                  ],
                  createdAt: 1001,
                  bbox: { minX: 98, minY: 98, maxX: 122, maxY: 122 },
                },
              ],
            }}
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
      await new Promise((r) => setTimeout(r, 60));
    });
    expect(mockRenderPage.mock.calls.map((c) => (c as unknown[])[2])).toEqual(settledScales);
  });

  it('mounts the page tiles a zoom-out pinch brings into view before the fingers lift', async () => {
    await saveBlobRecord({
      id: 'blob_pdf_1',
      name: 'sample.pdf',
      mimeType: 'application/pdf',
      bytes: new Uint8Array([1, 2, 3, 4]).buffer,
      createdAt: 1000,
    });
    const docWithPages = mockDoc as { pageCount: number };
    docWithPages.pageCount = 14;
    try {
      act(() => {
        root.render(
          <div style={{ width: 1024, height: 768 }}>
            <ContinuousPageStage
              page={makeTestPage(true)}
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
      const tiles = () => host.querySelectorAll('[data-testid^="printout-tile-"]').length;
      const before = tiles();
      expect(before).toBeGreaterThan(0);
      expect(before).toBeLessThan(14);

      const touch = (
        type: string,
        touches: Array<{ identifier: number; clientX: number; clientY: number }>,
        changed = touches,
      ) => {
        const evt = new Event(type, { bubbles: true, cancelable: true });
        Object.assign(evt, { touches, targetTouches: touches, changedTouches: changed });
        stage.dispatchEvent(evt);
      };
      const fingers = [
        { identifier: 801, clientX: 200, clientY: 400 },
        { identifier: 802, clientX: 800, clientY: 400 },
      ];
      const pinched = [
        { identifier: 801, clientX: 420, clientY: 400 },
        { identifier: 802, clientX: 580, clientY: 400 },
      ];
      act(() => {
        touch('touchstart', fingers);
        touch('touchmove', pinched);
      });
      await act(async () => {
        await new Promise((r) => setTimeout(r, 60));
      });
      // Fingers still down, zoom not committed yet: the newly visible pages are already there.
      expect(stage.getAttribute('data-zoom')).not.toBe('1.00');
      expect(tiles()).toBeGreaterThan(before);

      act(() => touch('touchend', [], pinched));
      await act(async () => {
        await new Promise((r) => setTimeout(r, 500));
      });
      expect(stage.getAttribute('data-zoom')).toBe('0.50');
      expect(tiles()).toBeGreaterThan(before);
    } finally {
      docWithPages.pageCount = 1;
    }
  });

  it('waits for fingers to lift and the view to settle before capturing the page preview', async () => {
    await saveBlobRecord({
      id: 'blob_pdf_1',
      name: 'sample.pdf',
      mimeType: 'application/pdf',
      bytes: new Uint8Array([1, 2, 3, 4]).buffer,
      createdAt: 1000,
    });
    const onViewportSettled = vi.fn();
    act(() => {
      root.render(
        <div style={{ width: 1024, height: 768 }}>
          <ContinuousPageStage
            page={makeTestPage(true)}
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
            onViewportSettled={onViewportSettled}
          />
        </div>,
      );
    });
    const stage = host.querySelector('[data-testid="continuous-page-stage"]') as HTMLElement;
    const touch = (type: string, touches: Array<{ identifier: number; clientX: number; clientY: number }>, changed = touches) => {
      const evt = new Event(type, { bubbles: true, cancelable: true });
      Object.assign(evt, { touches, targetTouches: touches, changedTouches: changed });
      stage.dispatchEvent(evt);
    };
    const finger = [{ identifier: 701, clientX: 500, clientY: 400 }];

    // The page tile renders while a finger is already on the glass.
    act(() => touch('touchstart', finger));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 60));
    });
    expect(mockRenderPage).toHaveBeenCalled();
    await act(async () => {
      await new Promise((r) => setTimeout(r, 1000));
    });
    // Mid-gesture: the capture (a long main-thread job) must not run.
    expect(onViewportSettled).not.toHaveBeenCalled();

    act(() => touch('touchend', [], finger));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 1000));
    });
    expect(onViewportSettled).toHaveBeenCalledTimes(1);
  });

  it('grows the printout surface with extension without moving the original page content', async () => {
    await saveBlobRecord({
      id: 'blob_pdf_extension_1',
      name: 'sample.pdf',
      mimeType: 'application/pdf',
      bytes: new Uint8Array([1, 2, 3, 4]).buffer,
      createdAt: 1000,
    });

    const basePage: NotePage = {
      ...makeTestPage(true),
      printouts: [
        {
          id: 'pr_extension_1',
          blobId: 'blob_pdf_extension_1',
          fileName: 'sample.pdf',
          kind: 'pdf',
          x: 32,
          y: 48,
          width: 760,
          annotationExtensionPt: 0,
        },
      ],
    };

    const renderExtensionStage = (page: NotePage) => {
      act(() => {
        root.render(
          <div style={{ width: 1024, height: 768 }}>
            <ContinuousPageStage
              page={page}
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
    };

    const readTileMetrics = () => {
      const tile = host.querySelector('[data-testid="printout-tile-1"]') as HTMLElement | null;
      expect(tile).not.toBeNull();
      return {
        expandedWidth: Number(tile!.getAttribute('data-expanded-width')),
        contentWidth: Number(tile!.getAttribute('data-content-width')),
        contentX: Number(tile!.getAttribute('data-content-x')),
      };
    };

    renderExtensionStage(basePage);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 60));
    });
    const before = readTileMetrics();

    renderExtensionStage({
      ...basePage,
      printouts: basePage.printouts.map((pr) => ({ ...pr, annotationExtensionPt: 120 })),
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 60));
    });
    const after = readTileMetrics();

    expect(after.expandedWidth).toBeGreaterThan(before.expandedWidth + 200);
    expect(after.contentWidth).toBe(before.contentWidth);
    expect(after.contentX).toBe(before.contentX);
  });
});
