// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NotePage } from '../data/types';
import type { PrintoutDocument } from '../docs/types';
import { clearMemoryFallbackForTests, saveBlobRecord } from '../data/idbStore';
import { ContinuousPageStage, detectPinchEngine, type PinchEngineKind } from './ContinuousPageStage';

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

  function dispatchPointer(
    target: EventTarget,
    type: 'pointerdown' | 'pointermove' | 'pointerup' | 'pointercancel',
    opts: { pointerId: number; pointerType: string; clientX: number; clientY: number; ctrlKey?: boolean },
  ): Event {
    const evt = new MouseEvent(type, {
      bubbles: true,
      cancelable: true,
      clientX: opts.clientX,
      clientY: opts.clientY,
      ctrlKey: opts.ctrlKey ?? false,
    });
    Object.assign(evt, {
      pointerId: opts.pointerId,
      pointerType: opts.pointerType,
    });
    target.dispatchEvent(evt);
    return evt;
  }

  function renderStage(engineOverride?: PinchEngineKind) {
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
              pinchEngineOverride={engineOverride}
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

  it('detectPinchEngine selects one exclusive engine per platform', () => {
    expect(
      detectPinchEngine({
        userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15',
        platform: 'MacIntel',
        maxTouchPoints: 5,
        hasGestureEvent: true,
      }),
    ).toBe('ios-pointer');

    expect(
      detectPinchEngine({
        userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
        platform: 'iPhone',
        maxTouchPoints: 5,
        hasGestureEvent: true,
      }),
    ).toBe('ios-pointer');

    expect(
      detectPinchEngine({
        userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15',
        platform: 'MacIntel',
        maxTouchPoints: 0,
        hasGestureEvent: true,
      }),
    ).toBe('macos-safari-gesture');

    expect(
      detectPinchEngine({
        userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        platform: 'MacIntel',
        maxTouchPoints: 0,
        hasGestureEvent: false,
      }),
    ).toBe('wheel-ctrl');

    expect(
      detectPinchEngine({
        userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36',
        platform: 'Win32',
        maxTouchPoints: 0,
        hasGestureEvent: false,
      }),
    ).toBe('wheel-ctrl');
  });

  it('ios-pointer engine: supports zero-touch trackpad GestureEvent pinch, 2-pointer touch pinch without double-scaling, and standalone ctrl+wheel', async () => {
    const { stage, toolbar } = renderStage('ios-pointer');
    expect(stage.getAttribute('data-pinch-engine')).toBe('ios-pointer');
    expect(host.querySelector('[data-testid="ipad-pinch-debug-overlay"]')).toBeNull();

    // 1. Trackpad pinch on iPadOS (0 touch pointers active) uses GestureEvent exclusively and suppresses concurrent ctrl+wheel
    act(() => {
      const gStart = new Event('gesturestart', { bubbles: true, cancelable: true });
      Object.assign(gStart, { scale: 1, clientX: 300, clientY: 200 });
      toolbar.dispatchEvent(gStart);
      expect(gStart.defaultPrevented).toBe(true);

      const gChange = new Event('gesturechange', { bubbles: true, cancelable: true });
      Object.assign(gChange, { scale: 1.5, clientX: 300, clientY: 200 });
      toolbar.dispatchEvent(gChange);
      expect(gChange.defaultPrevented).toBe(true);

      // Concurrent ctrl+wheel while gestureAnchor is active must be prevented and NOT double-scale
      const concurrentWheel = new WheelEvent('wheel', {
        bubbles: true,
        cancelable: true,
        ctrlKey: true,
        deltaY: -40,
        clientX: 300,
        clientY: 200,
      });
      toolbar.dispatchEvent(concurrentWheel);
      expect(concurrentWheel.defaultPrevented).toBe(true);

      const gEnd = new Event('gestureend', { bubbles: true, cancelable: true });
      Object.assign(gEnd, { scale: 1.5 });
      toolbar.dispatchEvent(gEnd);
      expect(gEnd.defaultPrevented).toBe(true);
    });
    const zoomAfterTrackpad = Number(stage.getAttribute('data-zoom'));
    expect(zoomAfterTrackpad).toBeCloseTo(1.5, 1);

    // 2. 2-pointer touch pinch zooms exclusively via Pointer Events and rejects concurrent GestureEvent scale
    act(() => {
      dispatchPointer(toolbar, 'pointerdown', { pointerId: 11, pointerType: 'touch', clientX: 200, clientY: 200 });
      dispatchPointer(toolbar, 'pointerdown', { pointerId: 12, pointerType: 'touch', clientX: 300, clientY: 200 });

      const touchGStart = new Event('gesturestart', { bubbles: true, cancelable: true });
      Object.assign(touchGStart, { scale: 1, clientX: 250, clientY: 200 });
      toolbar.dispatchEvent(touchGStart);
      const touchGChange = new Event('gesturechange', { bubbles: true, cancelable: true });
      Object.assign(touchGChange, { scale: 2.5, clientX: 250, clientY: 200 });
      toolbar.dispatchEvent(touchGChange);
      expect(touchGChange.defaultPrevented).toBe(true);

      dispatchPointer(toolbar, 'pointermove', { pointerId: 12, pointerType: 'touch', clientX: 350, clientY: 200 });
      dispatchPointer(toolbar, 'pointerup', { pointerId: 11, pointerType: 'touch', clientX: 200, clientY: 200 });
      dispatchPointer(toolbar, 'pointerup', { pointerId: 12, pointerType: 'touch', clientX: 350, clientY: 200 });
      document.dispatchEvent(new Event('gestureend', { bubbles: true, cancelable: true }));
    });
    const zoomAfterPointer = Number(stage.getAttribute('data-zoom'));
    expect(zoomAfterPointer).toBeGreaterThan(2.0);
    expect(zoomAfterPointer).toBeLessThan(2.5);

    // 3. Standalone ctrl+wheel (when no gesture is active) zooms once
    const wheelEvt = new WheelEvent('wheel', {
      bubbles: true,
      cancelable: true,
      ctrlKey: true,
      deltaY: -20,
      clientX: 300,
      clientY: 200,
    });
    act(() => {
      toolbar.dispatchEvent(wheelEvt);
    });
    expect(wheelEvt.defaultPrevented).toBe(true);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 120));
    });
    expect(Number(stage.getAttribute('data-zoom'))).toBeGreaterThan(zoomAfterPointer);

    // 4. 2-finger TouchEvent still calls preventDefault() without duplicating pinch math
    const tStart = new Event('touchstart', { bubbles: true, cancelable: true });
    Object.assign(tStart, {
      touches: [
        { identifier: 1, clientX: 100, clientY: 100 },
        { identifier: 2, clientX: 200, clientY: 200 },
      ],
    });
    toolbar.dispatchEvent(tStart);
    expect(tStart.defaultPrevented).toBe(true);
  });

  it('macos-safari-gesture engine: uses GestureEvent exclusively and ignores ctrl+wheel and 2-pointer scale', async () => {
    const { stage, toolbar } = renderStage('macos-safari-gesture');
    expect(stage.getAttribute('data-pinch-engine')).toBe('macos-safari-gesture');

    // ctrl+wheel must be prevented but NOT change zoom
    const wheelEvt = new WheelEvent('wheel', {
      bubbles: true,
      cancelable: true,
      ctrlKey: true,
      deltaY: -40,
      clientX: 300,
      clientY: 200,
    });
    act(() => {
      toolbar.dispatchEvent(wheelEvt);
    });
    expect(wheelEvt.defaultPrevented).toBe(true);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 80));
    });
    expect(Number(stage.getAttribute('data-zoom'))).toBe(1);

    // 2-pointer pinch must NOT change zoom on macos-safari-gesture
    act(() => {
      dispatchPointer(toolbar, 'pointerdown', { pointerId: 21, pointerType: 'touch', clientX: 200, clientY: 200 });
      dispatchPointer(toolbar, 'pointerdown', { pointerId: 22, pointerType: 'touch', clientX: 300, clientY: 200 });
      dispatchPointer(toolbar, 'pointermove', { pointerId: 22, pointerType: 'touch', clientX: 400, clientY: 200 });
      dispatchPointer(toolbar, 'pointerup', { pointerId: 21, pointerType: 'touch', clientX: 200, clientY: 200 });
      dispatchPointer(toolbar, 'pointerup', { pointerId: 22, pointerType: 'touch', clientX: 400, clientY: 200 });
    });
    expect(Number(stage.getAttribute('data-zoom'))).toBe(1);

    // GestureEvent zooms exclusively
    act(() => {
      const gStart = new Event('gesturestart', { bubbles: true, cancelable: true });
      Object.assign(gStart, { scale: 1, clientX: 300, clientY: 200 });
      toolbar.dispatchEvent(gStart);

      const gChange = new Event('gesturechange', { bubbles: true, cancelable: true });
      Object.assign(gChange, { scale: 1.5, clientX: 300, clientY: 200 });
      toolbar.dispatchEvent(gChange);

      const gEnd = new Event('gestureend', { bubbles: true, cancelable: true });
      Object.assign(gEnd, { scale: 1.5 });
      toolbar.dispatchEvent(gEnd);
    });
    expect(Number(stage.getAttribute('data-zoom'))).toBeCloseTo(1.5, 1);
  });

  it('wheel-ctrl engine: locks touchAction/overscrollBehavior, zooms around focal point on ctrl+wheel once, and ignores GestureEvent scale', async () => {
    const { stage, toolbar } = renderStage('wheel-ctrl');
    expect(stage.getAttribute('data-pinch-engine')).toBe('wheel-ctrl');

    expect(stage.style.touchAction).toBe('none');
    expect(stage.style.overscrollBehavior).toBe('none');
    stage.querySelectorAll('canvas').forEach((canvas) => {
      expect(canvas.style.touchAction).toBe('none');
      expect(canvas.style.overscrollBehavior).toBe('none');
    });

    // GestureEvent is prevented but ignored
    const gStart = new Event('gesturestart', { bubbles: true, cancelable: true });
    Object.assign(gStart, { scale: 1, clientX: 300, clientY: 20 });
    toolbar.dispatchEvent(gStart);
    expect(gStart.defaultPrevented).toBe(true);

    const gChange = new Event('gesturechange', { bubbles: true, cancelable: true });
    Object.assign(gChange, { scale: 1.8, clientX: 300, clientY: 20 });
    toolbar.dispatchEvent(gChange);
    expect(gChange.defaultPrevented).toBe(true);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 80));
    });
    expect(Number(stage.getAttribute('data-zoom'))).toBe(1);

    // Trackpad pinch (ctrl+wheel) over external toolbar zooms stage around focal point (300, 200)
    const wheelEvt = new WheelEvent('wheel', {
      bubbles: true,
      cancelable: true,
      ctrlKey: true,
      deltaY: -40,
      clientX: 300,
      clientY: 200,
    });
    act(() => {
      toolbar.dispatchEvent(wheelEvt);
    });
    expect(wheelEvt.defaultPrevented).toBe(true);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 150));
    });
    const zoomAfterWheel = Number(stage.getAttribute('data-zoom'));
    expect(zoomAfterWheel).toBeGreaterThan(1.3);

    // Verify focal point world coordinate stayed fixed under (300, 200)
    const stageWorld = stage.querySelector('[data-stage-world="true"]') as HTMLElement;
    const match = stageWorld.style.transform.match(/translate3d\(([-\d.]+)px,\s*([-\d.]+)px/);
    expect(match).not.toBeNull();
    const txAfter = Number(match![1]);
    const tyAfter = Number(match![2]);
    const initTx = window.innerWidth >= 1100 ? 304 : 24;
    const worldXBefore = (300 - initTx) / 1.0;
    const worldYBefore = (200 - 76) / 1.0;
    const worldXAfter = (300 - txAfter) / zoomAfterWheel;
    const worldYAfter = (200 - tyAfter) / zoomAfterWheel;
    expect(Math.abs(worldXAfter - worldXBefore)).toBeLessThan(2);
    expect(Math.abs(worldYAfter - worldYBefore)).toBeLessThan(2);

    // Multi-touch touchmove over stage/margin/toolbar prevents default
    const tStart = new Event('touchstart', { bubbles: true, cancelable: true });
    Object.assign(tStart, {
      touches: [
        { identifier: 1, clientX: 100, clientY: 100 },
        { identifier: 2, clientX: 200, clientY: 200 },
      ],
    });
    toolbar.dispatchEvent(tStart);
    expect(tStart.defaultPrevented).toBe(true);

    const tMove = new Event('touchmove', { bubbles: true, cancelable: true });
    Object.assign(tMove, {
      touches: [
        { identifier: 1, clientX: 80, clientY: 80 },
        { identifier: 2, clientX: 220, clientY: 220 },
      ],
    });
    toolbar.dispatchEvent(tMove);
    expect(tMove.defaultPrevented).toBe(true);

    act(() => {
      document.dispatchEvent(new Event('gestureend', { bubbles: true, cancelable: true }));
    });
  });

  it('renders temporary iPad debug overlay on ?pinchDebug=1 and logs gesture, wheel, pointer count, and visualViewport.scale', async () => {
    window.history.replaceState({}, '', '?pinchDebug=1');
    vi.stubGlobal('visualViewport', {
      scale: 1,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });

    const { toolbar } = renderStage('ios-pointer');
    const overlay = host.querySelector('[data-testid="ipad-pinch-debug-overlay"]') as HTMLElement;
    expect(overlay).not.toBeNull();
    expect(overlay.textContent).toContain('ios-pointer');
    expect(overlay.textContent).toContain('1.000');

    act(() => {
      dispatchPointer(toolbar, 'pointerdown', { pointerId: 31, pointerType: 'touch', clientX: 120, clientY: 120 });
      dispatchPointer(toolbar, 'pointerdown', { pointerId: 32, pointerType: 'touch', clientX: 220, clientY: 120 });

      const gChange = new Event('gesturechange', { bubbles: true, cancelable: true });
      Object.assign(gChange, { scale: 1.25, clientX: 200, clientY: 200 });
      toolbar.dispatchEvent(gChange);

      toolbar.dispatchEvent(
        new WheelEvent('wheel', {
          bubbles: true,
          cancelable: true,
          ctrlKey: true,
          deltaY: -16,
          clientX: 200,
          clientY: 200,
        }),
      );
    });

    await act(async () => {
      await new Promise((r) => setTimeout(r, 80));
    });

    expect(overlay.textContent).toContain('gesturechange');
    expect(overlay.textContent).toContain('1.25');
    expect(overlay.textContent).toContain('wheel(ctrl)');
    expect(overlay.textContent).toContain('pointerdown');
  });

  it('applies inertial momentum after fast touchpad swipe scrolling', async () => {
    const { stage } = renderStage('ios-pointer');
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
    const tyRightAfterSwipe = readTy();
    expect(tyRightAfterSwipe).toBeLessThan(initialTy);

    // Wait past the 38ms wheel-end idle window + OneNote momentum frames
    await act(async () => {
      await new Promise((r) => setTimeout(r, 180));
    });
    const tyAfterMomentum = readTy();
    expect(tyAfterMomentum).toBeLessThan(tyRightAfterSwipe - 30);
  });

  it('does NOT apply momentum for single-line, multi-line, fractional, or line-mode mouse scroll wheel ticks', async () => {
    const { stage } = renderStage('wheel-ctrl');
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
    expect(readTy()).toBeCloseTo(tyBeforeLineMode - 120, 1);
  });

  it('draws consecutive Apple Pencil strokes <100ms apart, blocks palm pan while writing, and preserves ink on pointercancel', async () => {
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
              pinchEngineOverride="ios-pointer"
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

    // 1. Stroke 1 via pen PointerEvent + simultaneous stylus TouchEvent (should NOT block next pen stroke)
    act(() => {
      const tStylus = new Event('touchstart', { bubbles: true, cancelable: true });
      Object.assign(tStylus, {
        changedTouches: [{ identifier: 99, clientX: 400, clientY: 200, force: 0.6, touchType: 'stylus' }],
        touches: [{ identifier: 99, clientX: 400, clientY: 200, force: 0.6, touchType: 'stylus' }],
      });
      stage.dispatchEvent(tStylus);

      dispatchStagePointer('pointerdown', { pointerId: 101, clientX: 400, clientY: 200 });
      dispatchStagePointer('pointermove', { pointerId: 101, clientX: 440, clientY: 210 });
      dispatchStagePointer('pointerup', { pointerId: 101, clientX: 440, clientY: 210 });
    });
    expect(onPageMutate).toHaveBeenCalledTimes(1);
    renderWithPage(currentPage);

    // 2. Resting palm touchmove right after stroke 1 must NOT pan the stage
    const stageWorld = stage.querySelector('[data-stage-world="true"]') as HTMLElement;
    const txBeforePalm = stageWorld.style.transform;
    act(() => {
      const palmStart = new Event('touchstart', { bubbles: true, cancelable: true });
      Object.assign(palmStart, {
        changedTouches: [{ identifier: 55, clientX: 500, clientY: 500, touchType: 'direct' }],
        touches: [{ identifier: 55, clientX: 500, clientY: 500, touchType: 'direct' }],
      });
      stage.dispatchEvent(palmStart);

      const palmMove = new Event('touchmove', { bubbles: true, cancelable: true });
      Object.assign(palmMove, {
        changedTouches: [{ identifier: 55, clientX: 580, clientY: 560, touchType: 'direct' }],
        touches: [{ identifier: 55, clientX: 580, clientY: 560, touchType: 'direct' }],
      });
      stage.dispatchEvent(palmMove);
    });
    expect(stageWorld.style.transform).toBe(txBeforePalm);

    // 3. Consecutive pen stroke <100ms later with pointercancel mid-stroke must commit the ink
    act(() => {
      dispatchStagePointer('pointerdown', { pointerId: 102, clientX: 460, clientY: 200 });
      dispatchStagePointer('pointermove', { pointerId: 102, clientX: 500, clientY: 215 });
      dispatchStagePointer('pointercancel', { pointerId: 102, clientX: 505, clientY: 215 });
    });
    expect(onPageMutate).toHaveBeenCalledTimes(2);
    expect(currentPage.strokes.length).toBe(2);
    renderWithPage(currentPage);

    // 4. Missed pointerdown auto-recovers on pointermove (pen, buttons: 1, pressure: 0.6)
    act(() => {
      dispatchStagePointer('pointermove', { pointerId: 103, clientX: 520, clientY: 220, pressure: 0.6 });
      dispatchStagePointer('pointermove', { pointerId: 103, clientX: 560, clientY: 235, pressure: 0.6 });
      dispatchStagePointer('pointerup', { pointerId: 103, clientX: 565, clientY: 235 });
    });
    expect(onPageMutate).toHaveBeenCalledTimes(3);
    expect(currentPage.strokes.length).toBe(3);
    renderWithPage(currentPage);

    // 5. Dropped PointerEvents seamlessly fall back to TouchEvent (touchType: 'stylus')
    act(() => {
      const tMove1 = new Event('touchmove', { bubbles: true, cancelable: true });
      Object.assign(tMove1, {
        changedTouches: [{ identifier: 201, clientX: 580, clientY: 240, force: 0.65, touchType: 'stylus' }],
        touches: [{ identifier: 201, clientX: 580, clientY: 240, force: 0.65, touchType: 'stylus' }],
      });
      stage.dispatchEvent(tMove1);

      const tMove2 = new Event('touchmove', { bubbles: true, cancelable: true });
      Object.assign(tMove2, {
        changedTouches: [{ identifier: 201, clientX: 620, clientY: 255, force: 0.65, touchType: 'stylus' }],
        touches: [{ identifier: 201, clientX: 620, clientY: 255, force: 0.65, touchType: 'stylus' }],
      });
      stage.dispatchEvent(tMove2);

      const tEnd = new Event('touchend', { bubbles: true, cancelable: true });
      Object.assign(tEnd, {
        changedTouches: [{ identifier: 201, clientX: 620, clientY: 255, force: 0.65, touchType: 'stylus' }],
        touches: [],
      });
      stage.dispatchEvent(tEnd);
    });
    expect(onPageMutate).toHaveBeenCalledTimes(4);
    expect(currentPage.strokes.length).toBe(4);
  });

  it('allows Apple Pencil drawing over accounting templates without opening the accounting menu', () => {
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
            pinchEngineOverride="ios-pointer"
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
      (type === 'pointerdown' ? accInput : window).dispatchEvent(evt);
    };

    act(() => {
      dispatchPen('pointerdown', 140, 180);
      dispatchPen('pointermove', 220, 195);
      dispatchPen('pointerup', 220, 195);
    });

    expect(onPageMutate).toHaveBeenCalledTimes(1);
    expect(onSelectAccountingShape).not.toHaveBeenCalledWith('tacc_test_1');
  });

  it('does not re-render printout PDF tiles during moderate zoom (1.0 -> 1.5) or when strokes are added', async () => {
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
    expect(mockRenderPage.mock.calls.map((c) => (c as unknown[])[2])).toEqual([3]);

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
    await act(async () => {
      await new Promise((r) => setTimeout(r, 260));
    });
    expect(mockRenderPage.mock.calls.map((c) => (c as unknown[])[2])).toEqual([3]);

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
    expect(mockRenderPage.mock.calls.map((c) => (c as unknown[])[2])).toEqual([3]);
  });
});
