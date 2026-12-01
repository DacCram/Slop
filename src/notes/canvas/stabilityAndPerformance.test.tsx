// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearMemoryFallbackForTests,
  flushPendingPageSaves,
  loadNotesDatabase,
  savePageRecord,
  writePageViewport,
} from '../data/idbStore';
import type { NotePage } from '../data/types';
import {
  computeStrokeBBox,
  hitTestStroke,
  splitStrokeByEraser,
} from '../ink/geometry';
import type { InkStroke } from '../ink/types';
import { ContinuousPageStage } from './ContinuousPageStage';

function makePage(overrides?: Partial<NotePage>): NotePage {
  return {
    id: 'pg_stability_test',
    notebookId: 'nb_1',
    sectionId: 'sec_1',
    title: 'Stability Test Page',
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
    ...overrides,
  };
}

function makeStroke(id: string, x0: number, y0: number, x1: number, y1: number): InkStroke {
  const points = [
    { x: x0, y: y0, p: 0.6, tx: 0, ty: 0, t: 1 },
    { x: (x0 + x1) * 0.5, y: (y0 + y1) * 0.5, p: 0.6, tx: 0, ty: 0, t: 2 },
    { x: x1, y: y1, p: 0.6, tx: 0, ty: 0, t: 3 },
  ];
  return {
    id,
    tool: 'pen',
    color: '#000000',
    size: 3,
    opacity: 1,
    points,
    createdAt: 1000,
    bbox: computeStrokeBBox(points, 4),
  };
}

describe('SlopNotes Stability, Pen Continuity, Eraser & Viewport Memory', () => {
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
    const ctxByCanvas = new WeakMap<HTMLCanvasElement, CanvasRenderingContext2D>();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
      this: HTMLCanvasElement,
    ) {
      let existing = ctxByCanvas.get(this);
      if (existing) return existing;
      existing = {
        save: vi.fn(),
        restore: vi.fn(),
        setTransform: vi.fn(),
        clearRect: vi.fn(),
        fillRect: vi.fn(),
        strokeRect: vi.fn(),
        beginPath: vi.fn(),
        rect: vi.fn(),
        clip: vi.fn(),
        moveTo: vi.fn(),
        lineTo: vi.fn(),
        stroke: vi.fn(),
        fill: vi.fn(),
        arc: vi.fn(),
        closePath: vi.fn(),
        quadraticCurveTo: vi.fn(),
        setLineDash: vi.fn(),
        drawImage: vi.fn(),
        translate: vi.fn(),
      } as unknown as CanvasRenderingContext2D;
      ctxByCanvas.set(this, existing);
      return existing;
    });
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    host.remove();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  const settlePenGuard = async () => {
    await new Promise((r) => setTimeout(r, 320));
  };

  function renderStage(
    page: NotePage,
    activeTool: 'pen' | 'eraser-stroke' | 'eraser-pixel' = 'pen',
    onPageMutate = vi.fn(),
  ) {
    act(() => {
      root.render(
        <div style={{ width: 1024, height: 768 }}>
          <ContinuousPageStage
            page={page}
            activeTool={activeTool}
            activeColor="#000000"
            activeSize={12}
            activeOpacity={1}
            darkPaper={false}
            fingerDrawing={false}
            shapeSnapEnabled={false}
            scribbleEraseEnabled={false}
            ruler={{ visible: false, cx: 400, cy: 300, angleDeg: 0, length: 400 }}
            onRulerChange={vi.fn()}
            selectedStrokeIds={[]}
            onSelectionChange={vi.fn()}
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
    return { stage, onPageMutate };
  }

  function dispatchPenEvent(
    target: EventTarget,
    type: 'pointerdown' | 'pointermove' | 'pointerup' | 'pointercancel',
    opts: {
      pointerId: number;
      pointerType?: string;
      clientX: number;
      clientY: number;
      button?: number;
      buttons?: number;
      pressure?: number;
    },
  ) {
    const evt = new MouseEvent(type, {
      bubbles: true,
      cancelable: true,
      button: opts.button ?? 0,
      buttons: opts.buttons ?? (type === 'pointerup' || type === 'pointercancel' ? 0 : 1),
      clientX: opts.clientX,
      clientY: opts.clientY,
    });
    Object.assign(evt, {
      pointerId: opts.pointerId,
      pointerType: opts.pointerType ?? 'pen',
      pressure: opts.pressure ?? (type === 'pointerup' || type === 'pointercancel' ? 0 : 0.6),
    });
    target.dispatchEvent(evt);
  }

  it('commits each pen stroke on pointerup without connecting separate strokes', async () => {
    await settlePenGuard();
    let latestPage = makePage();
    const onMutate = vi.fn((next: NotePage) => {
      latestPage = next;
    });
    const { stage } = renderStage(latestPage, 'pen', onMutate);

    act(() => {
      dispatchPenEvent(stage, 'pointerdown', { pointerId: 1, clientX: 350, clientY: 200 });
      dispatchPenEvent(stage, 'pointermove', { pointerId: 1, clientX: 420, clientY: 200 });
      dispatchPenEvent(stage, 'pointerup', { pointerId: 1, clientX: 420, clientY: 200 });
    });
    expect(onMutate).toHaveBeenCalledTimes(1);
    expect(latestPage.strokes).toHaveLength(1);
    expect(latestPage.strokes[0].bbox.maxX).toBeLessThan(500);

    act(() => {
      dispatchPenEvent(stage, 'pointerdown', { pointerId: 2, clientX: 620, clientY: 460 });
      dispatchPenEvent(stage, 'pointermove', { pointerId: 2, clientX: 680, clientY: 480 });
      dispatchPenEvent(stage, 'pointerup', { pointerId: 2, clientX: 680, clientY: 480 });
    });
    expect(onMutate).toHaveBeenCalledTimes(2);
    expect(latestPage.strokes).toHaveLength(2);
    expect(latestPage.strokes[1].bbox.minX).toBeGreaterThan(550);

  });

  it('keeps separate pointerdown sequences as separate pen strokes', async () => {
    await settlePenGuard();
    let latestPage = makePage();
    const onMutate = vi.fn((next: NotePage) => {
      latestPage = next;
    });
    const { stage } = renderStage(latestPage, 'pen', onMutate);

    act(() => {
      dispatchPenEvent(stage, 'pointerdown', { pointerId: 10, clientX: 350, clientY: 180 });
      dispatchPenEvent(stage, 'pointermove', { pointerId: 10, clientX: 390, clientY: 180 });
      dispatchPenEvent(stage, 'pointerup', { pointerId: 10, clientX: 390, clientY: 180 });
    });
    act(() => {
      dispatchPenEvent(stage, 'pointerdown', { pointerId: 11, clientX: 650, clientY: 420 });
      dispatchPenEvent(stage, 'pointermove', { pointerId: 11, clientX: 700, clientY: 430 });
      dispatchPenEvent(stage, 'pointerup', { pointerId: 11, clientX: 700, clientY: 430 });
    });

    expect(onMutate).toHaveBeenCalledTimes(2);
    expect(latestPage.strokes).toHaveLength(2);
    expect(latestPage.strokes[0].bbox.maxX).toBeLessThan(450);
    expect(latestPage.strokes[1].bbox.minX).toBeGreaterThan(600);

  });

  it('preserves rapid consecutive pen strokes without lockout', async () => {
    await settlePenGuard();
    let latestPage = makePage();
    const onMutate = vi.fn((next: NotePage) => {
      latestPage = next;
    });
    const { stage } = renderStage(latestPage, 'pen', onMutate);

    for (let i = 0; i < 3; i++) {
      const x = 200 + i * 120;
      act(() => {
        dispatchPenEvent(stage, 'pointerdown', { pointerId: 21 + i, clientX: x, clientY: 220 });
        dispatchPenEvent(stage, 'pointermove', { pointerId: 21 + i, clientX: x + 30, clientY: 240 });
        dispatchPenEvent(stage, 'pointerup', { pointerId: 21 + i, clientX: x + 30, clientY: 240 });
      });
    }

    expect(onMutate).toHaveBeenCalledTimes(3);
    expect(latestPage.strokes).toHaveLength(3);

  });

  it('handles 500+ strokes and erases/splits normalized-page strokes without crashing or snapping back', async () => {
    await settlePenGuard();
    const strokes: InkStroke[] = [];
    for (let i = 0; i < 500; i++) {
      strokes.push(makeStroke(`stk_${i}`, 100 + (i % 20) * 40, 100 + Math.floor(i / 20) * 35, 130 + (i % 20) * 40, 100 + Math.floor(i / 20) * 35));
    }
    // Include a stroke with missing bbox to verify defensive geometry handling
    const malformedPts = [
      { x: 200, y: 200, p: 0.6, tx: 0, ty: 0, t: 1 },
      { x: 220, y: 200, p: 0.6, tx: 0, ty: 0, t: 2 },
      { x: 260, y: 200, p: 0.6, tx: 0, ty: 0, t: 3 },
      { x: 300, y: 200, p: 0.6, tx: 0, ty: 0, t: 4 },
      { x: 320, y: 200, p: 0.6, tx: 0, ty: 0, t: 5 },
    ];
    const malformed: InkStroke = {
      ...makeStroke('stk_malformed', 200, 200, 320, 200),
      points: malformedPts,
      bbox: undefined as unknown as InkStroke['bbox'],
      coordSpace: 'normalized-page' as const,
      printoutId: 'pr_1',
      printoutPageIndex: 0,
      normalizedPoints: malformedPts.map((pt) => ({
        nx: pt.x / 1000,
        ny: pt.y / 1000,
        p: pt.p,
        tx: pt.tx,
        ty: pt.ty,
        t: pt.t,
      })),
    };
    strokes.push(malformed);

    expect(() => hitTestStroke(malformed, 260, 200, 12)).not.toThrow();

    const split = splitStrokeByEraser(malformed, 260, 200, 12);
    expect(split.length).toBe(2);
    expect(split[0].coordSpace).toBeUndefined();
    expect(split[0].normalizedPoints).toBeUndefined();

    // Full UI pixel-eraser drag over 500+ strokes + window.blur commit
    let latestPage = makePage({ strokes });
    const onMutate = vi.fn((next: NotePage) => {
      latestPage = next;
    });
    const { stage } = renderStage(latestPage, 'eraser-pixel', onMutate);

    act(() => {
      dispatchPenEvent(stage, 'pointerdown', { pointerId: 40, clientX: 400, clientY: 156 });
      dispatchPenEvent(stage, 'pointermove', { pointerId: 40, clientX: 520, clientY: 156 });
      dispatchPenEvent(stage, 'pointerup', { pointerId: 40, clientX: 520, clientY: 156 });
    });

    expect(onMutate).toHaveBeenCalled();
    expect(latestPage.strokes.length).not.toBe(0);
  });

  it('restores newer page.lastViewport and keeps wheel scrolling from the restored position', async () => {
    writePageViewport('pg_vp_test', {
      tx: 304,
      ty: -500,
      scale: 1,
      worldX: 0,
      worldY: 576,
      updatedAt: 1000,
    });
    const pageWithNewerRemoteVp = makePage({
      id: 'pg_vp_test',
      lastViewport: {
        tx: 304,
        ty: -12000,
        scale: 1,
        worldX: 0,
        worldY: 12076,
        updatedAt: 5000,
      },
      printouts: [
        {
          id: 'pr_long',
          blobId: 'missing_blob_still_loading',
          fileName: 'lecture.pdf',
          kind: 'pdf',
          x: 32,
          y: 48,
          width: 760,
          pageRange: [1, 30],
        },
      ],
    });

    const { stage } = renderStage(pageWithNewerRemoteVp, 'pen');
    const stageWorld = stage.querySelector('[data-stage-world="true"]') as HTMLElement;
    expect(stageWorld.style.transform).toContain('-12000px');

    // Wheel scrolling continues from the restored deep offset. It used to clamp to one
    // screen height (ty >= -648), throwing the reader back to page 1 of a long printout.
    act(() => {
      stage.dispatchEvent(
        new WheelEvent('wheel', {
          bubbles: true,
          cancelable: true,
          deltaX: 0,
          deltaY: 20,
          deltaMode: 0,
        }),
      );
    });
    const match = stageWorld.style.transform.match(/translate3d\(([-\d.]+)px,\s*([-\d.]+)px/);
    expect(match).not.toBeNull();
    expect(Number(match![2])).toBe(-12000 - 20);
  });

  it('serializes savePageRecord writes so the latest edit always wins', async () => {
    clearMemoryFallbackForTests();
    const p1 = makePage({ id: 'pg_q', title: 'v1', strokes: [makeStroke('s1', 0, 0, 10, 10)] });
    const p2 = makePage({
      id: 'pg_q',
      title: 'v2',
      strokes: [makeStroke('s1', 0, 0, 10, 10), makeStroke('s2', 20, 20, 30, 30)],
    });
    const p3 = makePage({
      id: 'pg_q',
      title: 'v3',
      strokes: [
        makeStroke('s1', 0, 0, 10, 10),
        makeStroke('s2', 20, 20, 30, 30),
        makeStroke('s3', 40, 40, 50, 50),
      ],
    });

    await Promise.all([savePageRecord(p1), savePageRecord(p2), savePageRecord(p3)]);
    await flushPendingPageSaves();

    const db = await loadNotesDatabase();
    const saved = db.pages.find((p) => p.id === 'pg_q');
    expect(saved?.title).toBe('v3');
    expect(saved?.strokes).toHaveLength(3);
  });

  it('renders original-base printout pages with normalized strokes without TDZ error', () => {
    const pageWithOrigBase = makePage({
      id: 'pg_orig_base',
      printouts: [
        {
          id: 'pr_orig',
          blobId: 'blob_orig',
          fileName: 'course_notes.pdf',
          kind: 'pdf',
          x: 32,
          y: 48,
          width: 760,
          isOriginalBase: true,
        },
      ],
      strokes: [
        {
          id: 's_norm',
          tool: 'pen',
          color: '#111111',
          size: 3,
          opacity: 1,
          points: [
            { x: 100, y: 100, p: 0.5, tx: 0, ty: 0, t: 1 },
            { x: 180, y: 120, p: 0.5, tx: 0, ty: 0, t: 2 },
          ],
          coordSpace: 'normalized-page',
          printoutId: 'pr_orig',
          printoutPageIndex: 0,
          normalizedPoints: [
            { nx: -0.05, ny: 0.1, p: 0.5, tx: 0, ty: 0, t: 1 },
            { nx: 0.2, ny: 0.2, p: 0.5, tx: 0, ty: 0, t: 2 },
          ],
          createdAt: 100,
          bbox: { minX: 96, minY: 96, maxX: 184, maxY: 124 },
        },
      ],
    });

    expect(() => renderStage(pageWithOrigBase, 'pen')).not.toThrow();
  });

  it('erases pen strokes and clears the live eraser overlay on lift', async () => {
    await settlePenGuard();
    const s1 = makeStroke('s_erase_target', 120, 120, 260, 120);
    const page = makePage({ strokes: [s1] });
    const { stage, onPageMutate } = renderStage(page, 'eraser-stroke');
    const liveCanvas = stage.querySelector('canvas[data-preview-layer="live"]') as HTMLCanvasElement;
    const liveCtx = liveCanvas?.getContext('2d') as unknown as {
      arc: ReturnType<typeof vi.fn>;
      clearRect: ReturnType<typeof vi.fn>;
    } | null;

    act(() => {
      dispatchPenEvent(stage, 'pointerdown', {
        pointerId: 201,
        clientX: 120,
        clientY: 196,
        buttons: 1,
        pressure: 0.5,
      });
      dispatchPenEvent(stage, 'pointermove', {
        pointerId: 201,
        clientX: 220,
        clientY: 196,
        buttons: 1,
        pressure: 0.5,
      });
      dispatchPenEvent(stage, 'pointerup', {
        pointerId: 201,
        clientX: 220,
        clientY: 196,
        pressure: 0,
      });
    });

    expect(onPageMutate).toHaveBeenCalled();
    const lastMutated = onPageMutate.mock.calls[onPageMutate.mock.calls.length - 1][0] as NotePage;
    expect(lastMutated.strokes).toHaveLength(0);
    if (liveCtx) {
      expect(liveCtx.clearRect).toHaveBeenCalled();
    }

  });

  it('keeps GPU delta during active touch pinch and repaints sharply after lift', () => {
    vi.useFakeTimers();
    const page = makePage({ strokes: [makeStroke('s_pinch', 100, 100, 220, 140)] });
    const { stage } = renderStage(page, 'pen');
    const inkCanvas = stage.querySelector('canvas[data-preview-layer="ink"]') as HTMLCanvasElement;
    const inkCtx = inkCanvas.getContext('2d') as unknown as {
      clearRect: ReturnType<typeof vi.fn>;
    };
    const initialClears = inkCtx.clearRect.mock.calls.length;

    const dispatchTouch = (
      type: 'touchstart' | 'touchmove' | 'touchend',
      touches: Array<{ identifier: number; clientX: number; clientY: number }>,
      changedTouches = touches,
    ) => {
      const evt = new Event(type, { bubbles: true, cancelable: true });
      Object.assign(evt, { touches, targetTouches: touches, changedTouches });
      stage.dispatchEvent(evt);
    };
    const fingers = [
      { identifier: 501, clientX: 200, clientY: 200 },
      { identifier: 502, clientX: 300, clientY: 200 },
    ];
    const spread = [
      { identifier: 501, clientX: 100, clientY: 200 },
      { identifier: 502, clientX: 400, clientY: 200 },
    ];

    act(() => {
      dispatchTouch('touchstart', fingers);
      dispatchTouch('touchmove', spread);
      vi.advanceTimersByTime(50);
    });

    expect(inkCtx.clearRect.mock.calls.length).toBe(initialClears);
    expect(inkCanvas.style.transform).toContain('scale(');

    act(() => {
      dispatchTouch('touchend', [], fingers);
      vi.advanceTimersByTime(150);
    });

    expect(inkCtx.clearRect.mock.calls.length).toBeGreaterThan(initialClears);
    vi.useRealTimers();
  });

  const parseShift = (transform: string) => {
    const m = transform.match(/translate3d\(([-\d.e]+)px,\s*([-\d.e]+)px/);
    const s = transform.match(/scale\(([-\d.e]+)\)/);
    return { x: m ? Number(m[1]) : 0, y: m ? Number(m[2]) : 0, s: s ? Number(s[1]) : 1 };
  };

  it('slides the painted ink during a finger pan inside the overscan, then repaints once settled', () => {
    vi.useFakeTimers();
    const page = makePage({ strokes: [makeStroke('s_pan', 100, 100, 220, 140)] });
    const { stage } = renderStage(page, 'pen');
    act(() => {
      vi.advanceTimersByTime(200);
    });
    const inkCanvas = stage.querySelector('canvas[data-preview-layer="ink"]') as HTMLCanvasElement;
    const paperCanvas = stage.querySelector('canvas[data-preview-layer="paper"]') as HTMLCanvasElement;
    const inkCtx = inkCanvas.getContext('2d') as unknown as { clearRect: ReturnType<typeof vi.fn> };
    // The canvases are padded by the overscan on every side.
    expect(inkCanvas.style.left).toBe('-128px');
    expect(paperCanvas.style.top).toBe('-128px');
    const clearsBefore = inkCtx.clearRect.mock.calls.length;

    const dispatchTouch = (
      type: 'touchstart' | 'touchmove' | 'touchend',
      touches: Array<{ identifier: number; clientX: number; clientY: number }>,
      changedTouches = touches,
    ) => {
      const evt = new Event(type, { bubbles: true, cancelable: true });
      Object.assign(evt, { touches, targetTouches: touches, changedTouches });
      stage.dispatchEvent(evt);
    };
    act(() => {
      dispatchTouch('touchstart', [{ identifier: 601, clientX: 400, clientY: 400 }]);
      dispatchTouch('touchmove', [{ identifier: 601, clientX: 400, clientY: 340 }]);
      vi.advanceTimersByTime(20);
    });
    // No repaint mid-pan: the existing bitmap is moved 60px up on the GPU.
    expect(inkCtx.clearRect.mock.calls.length).toBe(clearsBefore);
    expect(parseShift(inkCanvas.style.transform)).toEqual({ x: 0, y: -60, s: 1 });
    expect(parseShift(paperCanvas.style.transform)).toEqual({ x: 0, y: -60, s: 1 });

    act(() => {
      dispatchTouch('touchmove', [{ identifier: 601, clientX: 400, clientY: 320 }]);
      vi.advanceTimersByTime(20);
    });
    expect(inkCtx.clearRect.mock.calls.length).toBe(clearsBefore);
    expect(parseShift(inkCanvas.style.transform).y).toBe(-80);

    // Held still: one sharp repaint at the new position, and the shift is cleared.
    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(inkCtx.clearRect.mock.calls.length).toBeGreaterThan(clearsBefore);
    expect(inkCanvas.style.transform).toBe('');
    act(() => {
      dispatchTouch('touchend', [], [{ identifier: 601, clientX: 400, clientY: 320 }]);
      vi.advanceTimersByTime(50);
    });
    vi.useRealTimers();
  });

  it('repaints on every frame once a pan goes past the overscan', () => {
    vi.useFakeTimers();
    const page = makePage({ strokes: [makeStroke('s_far', 100, 100, 220, 140)] });
    const { stage } = renderStage(page, 'pen');
    act(() => {
      vi.advanceTimersByTime(200);
    });
    const inkCanvas = stage.querySelector('canvas[data-preview-layer="ink"]') as HTMLCanvasElement;
    const inkCtx = inkCanvas.getContext('2d') as unknown as { clearRect: ReturnType<typeof vi.fn> };
    const clearsBefore = inkCtx.clearRect.mock.calls.length;
    const evt = (type: string, y: number, changed = true) => {
      const e = new Event(type, { bubbles: true, cancelable: true });
      const t = [{ identifier: 602, clientX: 400, clientY: y }];
      Object.assign(e, { touches: type === 'touchend' ? [] : t, targetTouches: t, changedTouches: changed ? t : [] });
      stage.dispatchEvent(e);
    };
    act(() => {
      evt('touchstart', 500);
      evt('touchmove', 300);
      vi.advanceTimersByTime(20);
    });
    expect(inkCtx.clearRect.mock.calls.length).toBeGreaterThan(clearsBefore);
    expect(inkCanvas.style.transform).toBe('');
    act(() => {
      evt('touchend', 300);
      vi.advanceTimersByTime(50);
    });
    vi.useRealTimers();
  });

  it('keeps padded canvases anchored to the pinch midpoint while zooming', () => {
    vi.useFakeTimers();
    const page = makePage({ strokes: [makeStroke('s_anchor', 100, 100, 220, 140)] });
    const { stage } = renderStage(page, 'pen');
    act(() => {
      vi.advanceTimersByTime(200);
    });
    const inkCanvas = stage.querySelector('canvas[data-preview-layer="ink"]') as HTMLCanvasElement;
    const world = stage.querySelector('[data-stage-world="true"]') as HTMLElement;
    const before = parseShift(world.style.transform);
    const dispatchTouch = (
      type: 'touchstart' | 'touchmove' | 'touchend',
      touches: Array<{ identifier: number; clientX: number; clientY: number }>,
      changedTouches = touches,
    ) => {
      const evt = new Event(type, { bubbles: true, cancelable: true });
      Object.assign(evt, { touches, targetTouches: touches, changedTouches });
      stage.dispatchEvent(evt);
    };
    const fingers = [
      { identifier: 611, clientX: 300, clientY: 300 },
      { identifier: 612, clientX: 400, clientY: 300 },
    ];
    const spread = [
      { identifier: 611, clientX: 250, clientY: 300 },
      { identifier: 612, clientX: 450, clientY: 300 },
    ];
    act(() => {
      dispatchTouch('touchstart', fingers);
      dispatchTouch('touchmove', spread);
      vi.advanceTimersByTime(20);
    });
    const after = parseShift(world.style.transform);
    const shift = parseShift(inkCanvas.style.transform);
    expect(after.s).toBeGreaterThan(before.s);
    // A world point drawn into the padded canvas must land where the world layer puts it.
    const ov = 128;
    for (const w of [0, 150, 600]) {
      const canvasX = before.x + ov + w * before.s; // CSS px inside the padded canvas
      const screenX = -ov + shift.x + shift.s * canvasX;
      expect(screenX).toBeCloseTo(after.x + w * after.s, 3);
      const canvasY = before.y + ov + w * before.s;
      const screenY = -ov + shift.y + shift.s * canvasY;
      expect(screenY).toBeCloseTo(after.y + w * after.s, 3);
    }
    act(() => {
      dispatchTouch('touchend', [], spread);
      vi.advanceTimersByTime(200);
    });
    vi.useRealTimers();
  });

  it('erases stroke visually while pen is still held down and never draws a circle for stroke eraser', () => {
    vi.useFakeTimers();
    const s1 = makeStroke('s_instant', 120, 120, 260, 120);
    const page = makePage({ strokes: [s1] });
    const { stage, onPageMutate } = renderStage(page, 'eraser-stroke');
    vi.advanceTimersByTime(320);
    const inkCanvas = stage.querySelector('canvas[data-preview-layer="ink"]') as HTMLCanvasElement;
    const inkCtx = inkCanvas.getContext('2d') as unknown as {
      clearRect: ReturnType<typeof vi.fn>;
      stroke: ReturnType<typeof vi.fn>;
    };
    const allCanvases = Array.from(stage.querySelectorAll('canvas'));
    const liveCanvas =
      (stage.querySelector('canvas[data-preview-layer="live"]') as HTMLCanvasElement | null) ??
      allCanvases[allCanvases.length - 1] ??
      null;
    const liveCtx = liveCanvas?.getContext('2d') as unknown as {
      arc: ReturnType<typeof vi.fn>;
      clearRect: ReturnType<typeof vi.fn>;
    } | null;
    const initialInkClears = inkCtx.clearRect.mock.calls.length;

    // Drag across s1 WITHOUT releasing (no pointerup yet)
    act(() => {
      dispatchPenEvent(stage, 'pointerdown', {
        pointerId: 301,
        clientX: 120,
        clientY: 196,
        buttons: 1,
        pressure: 0.5,
      });
      vi.advanceTimersByTime(16);
      dispatchPenEvent(stage, 'pointermove', {
        pointerId: 301,
        clientX: 220,
        clientY: 196,
        buttons: 1,
        pressure: 0.5,
      });
      vi.advanceTimersByTime(16);
    });

    // Ink canvas dirty rect must already be cleared while pen is still held down
    expect(inkCtx.clearRect.mock.calls.length).toBeGreaterThan(initialInkClears);
    // Stroke eraser must NOT draw any circle on the live overlay
    if (liveCtx) {
      expect(liveCtx.arc).not.toHaveBeenCalled();
    }

    // Now release -> commits erased stroke
    act(() => {
      dispatchPenEvent(stage, 'pointerup', {
        pointerId: 301,
        clientX: 220,
        clientY: 196,
        buttons: 0,
        pressure: 0,
      });
    });
    expect(onPageMutate).toHaveBeenCalled();
    const lastMutated = onPageMutate.mock.calls[onPageMutate.mock.calls.length - 1][0] as NotePage;
    expect(lastMutated.strokes).toHaveLength(0);
    vi.useRealTimers();
  });

  it('handles 1500 strokes + malformed NaN stroke during rapid eraser drags without freezing or locking touch/pen', () => {
    const strokes: InkStroke[] = [];
    for (let i = 0; i < 1500; i++) {
      const col = i % 30;
      const row = Math.floor(i / 30);
      strokes.push(makeStroke(`s_stress_${i}`, 40 + col * 24, 40 + row * 22, 58 + col * 24, 40 + row * 22));
    }
    // Malformed stroke with NaN points should never crash eraser
    strokes.push({
      id: 's_malformed_nan',
      tool: 'pen',
      color: '#000000',
      size: 3,
      opacity: 1,
      points: [{ x: Number.NaN, y: 120, p: 0.5, tx: 0, ty: 0, t: 1 }],
      createdAt: 1000,
      bbox: { minX: 0, minY: 115, maxX: 10, maxY: 125 },
    });

    let latestPage = makePage({ strokes });
    const onMutate = vi.fn((next: NotePage) => {
      latestPage = next;
    });
    const { stage } = renderStage(latestPage, 'eraser-pixel', onMutate);
    const stageWorld = stage.querySelector('[data-stage-world="true"]') as HTMLElement;

    const t0 = performance.now();
    act(() => {
      dispatchPenEvent(stage, 'pointerdown', {
        pointerId: 401,
        clientX: 60,
        clientY: 116,
        buttons: 1,
        pressure: 0.5,
      });
      for (let step = 1; step <= 20; step++) {
        dispatchPenEvent(stage, 'pointermove', {
          pointerId: 401,
          clientX: 60 + step * 18,
          clientY: 116,
          buttons: 1,
          pressure: 0.5,
        });
      }
      dispatchPenEvent(stage, 'pointerup', {
        pointerId: 401,
        clientX: 420,
        clientY: 116,
        buttons: 0,
        pressure: 0,
      });
    });
    const elapsedMs = performance.now() - t0;

    expect(elapsedMs).toBeLessThan(1500);
    expect(onMutate).toHaveBeenCalled();
    expect(latestPage.strokes.length).toBeLessThan(1501);

    // Immediately after erasing, switching to pen and drawing OR wheel scrolling must still work (no lockout!)
    act(() => {
      stage.dispatchEvent(
        new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaX: 0, deltaY: 120, deltaMode: 0 }),
      );
    });
    expect(stageWorld.style.transform).toContain('translate3d(');

    // Tool-switch mid-erase lockout check: start eraser, switch to pen before pointerup, then draw
    const { stage: stage2, onPageMutate: onMutate2 } = renderStage(makePage(), 'eraser-stroke');
    act(() => {
      dispatchPenEvent(stage2, 'pointerdown', {
        pointerId: 402,
        clientX: 200,
        clientY: 200,
        buttons: 1,
        pressure: 0.5,
      });
    });
    const { stage: stagePen, onPageMutate: onMutatePen } = renderStage(makePage(), 'pen', onMutate2);
    act(() => {
      dispatchPenEvent(stagePen, 'pointerdown', { pointerId: 403, clientX: 240, clientY: 240 });
      dispatchPenEvent(stagePen, 'pointermove', { pointerId: 403, clientX: 280, clientY: 260 });
      dispatchPenEvent(stagePen, 'pointerup', { pointerId: 403, clientX: 280, clientY: 260 });
    });
    expect(onMutatePen).toHaveBeenCalled();
  });
});
