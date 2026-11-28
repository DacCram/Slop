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
  splitStrokeByEraserSegment,
} from '../ink/geometry';
import { StrokeSpatialIndex } from '../ink/spatialIndex';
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

  it('commits Stroke 1 on hover lift (missed pointerup) and never connects it to Stroke 2', () => {
    let latestPage = makePage();
    const onMutate = vi.fn((next: NotePage) => {
      latestPage = next;
    });
    const { stage } = renderStage(latestPage, 'pen', onMutate);

    act(() => {
      // Stroke 1 at (350, 200) -> (420, 200), pointerup is dropped by browser/OS
      dispatchPenEvent(stage, 'pointerdown', { pointerId: 1, clientX: 350, clientY: 200 });
      dispatchPenEvent(window, 'pointermove', { pointerId: 1, clientX: 420, clientY: 200 });
      // Pen lifts and hovers over (600, 450) with buttons: 0, pressure: 0
      dispatchPenEvent(window, 'pointermove', {
        pointerId: 1,
        clientX: 600,
        clientY: 450,
        buttons: 0,
        pressure: 0,
      });
    });

    expect(onMutate).toHaveBeenCalledTimes(1);
    expect(latestPage.strokes).toHaveLength(1);
    expect(latestPage.strokes[0].bbox.maxX).toBeLessThan(500);

    // Now start Stroke 2 at (620, 460)
    act(() => {
      dispatchPenEvent(stage, 'pointerdown', { pointerId: 2, clientX: 620, clientY: 460 });
      dispatchPenEvent(window, 'pointermove', { pointerId: 2, clientX: 680, clientY: 480 });
      dispatchPenEvent(window, 'pointerup', { pointerId: 2, clientX: 680, clientY: 480 });
    });

    expect(onMutate).toHaveBeenCalledTimes(2);
    expect(latestPage.strokes).toHaveLength(2);
    expect(latestPage.strokes[1].bbox.minX).toBeGreaterThan(550);
  });

  it('splits reassigned pointerId across a spatial jump into two separate strokes instead of connecting them', () => {
    let latestPage = makePage();
    const onMutate = vi.fn((next: NotePage) => {
      latestPage = next;
    });
    const { stage } = renderStage(latestPage, 'pen', onMutate);

    act(() => {
      dispatchPenEvent(stage, 'pointerdown', { pointerId: 10, clientX: 350, clientY: 180 });
      dispatchPenEvent(window, 'pointermove', { pointerId: 10, clientX: 390, clientY: 180 });
      // WebKit assigns new pointerId 11 far away at (650, 420) without pointerup on 10
      dispatchPenEvent(window, 'pointermove', { pointerId: 11, clientX: 650, clientY: 420 });
      dispatchPenEvent(window, 'pointermove', { pointerId: 11, clientX: 700, clientY: 430 });
      dispatchPenEvent(window, 'pointerup', { pointerId: 11, clientX: 700, clientY: 430 });
    });

    expect(onMutate).toHaveBeenCalledTimes(2);
    expect(latestPage.strokes).toHaveLength(2);
    expect(latestPage.strokes[0].bbox.maxX).toBeLessThan(450);
    expect(latestPage.strokes[1].bbox.minX).toBeGreaterThan(600);
  });

  it('does not lock out pen after invalid/non-primary pointerdown and preserves rapid consecutive strokes before React re-render', () => {
    let latestPage = makePage();
    const onMutate = vi.fn((next: NotePage) => {
      latestPage = next;
    });
    const { stage } = renderStage(latestPage, 'pen', onMutate);

    act(() => {
      // Invalid button=-1 with pressure=0 should be ignored cleanly without locking refs
      dispatchPenEvent(stage, 'pointerdown', {
        pointerId: 20,
        clientX: 350,
        clientY: 200,
        button: -1,
        buttons: 0,
        pressure: 0,
      });

      // Draw 3 rapid strokes without re-rendering <ContinuousPageStage> in between
      for (let i = 0; i < 3; i++) {
        const x = 360 + i * 60;
        dispatchPenEvent(stage, 'pointerdown', { pointerId: 21 + i, clientX: x, clientY: 220 });
        dispatchPenEvent(window, 'pointermove', { pointerId: 21 + i, clientX: x + 30, clientY: 240 });
        dispatchPenEvent(window, 'pointerup', { pointerId: 21 + i, clientX: x + 30, clientY: 240 });
      }
    });

    expect(onMutate).toHaveBeenCalledTimes(3);
    expect(latestPage.strokes).toHaveLength(3);
  });

  it('handles 500+ strokes in spatial index and erases/splits normalized-page strokes without crashing or snapping back', () => {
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

    const index = new StrokeSpatialIndex();
    index.build(strokes);
    const hits = index.queryRect(180, 180, 340, 220);
    expect(hits.some((s) => s.id === 'stk_malformed')).toBe(true);
    expect(() => hitTestStroke(malformed, 260, 200, 12)).not.toThrow();

    const split = splitStrokeByEraser(malformed, 260, 200, 12);
    expect(split.length).toBe(2);
    expect(split[0].coordSpace).toBeUndefined();
    expect(split[0].normalizedPoints).toBeUndefined();

    const segStroke = {
      ...makeStroke('stk_seg', 100, 100, 260, 100),
      points: [
        { x: 100, y: 100, p: 0.6, tx: 0, ty: 0, t: 1 },
        { x: 130, y: 100, p: 0.6, tx: 0, ty: 0, t: 2 },
        { x: 180, y: 100, p: 0.6, tx: 0, ty: 0, t: 3 },
        { x: 230, y: 100, p: 0.6, tx: 0, ty: 0, t: 4 },
        { x: 260, y: 100, p: 0.6, tx: 0, ty: 0, t: 5 },
      ],
    };
    const sweptSplit = splitStrokeByEraserSegment(
      segStroke,
      180,
      60,
      180,
      140,
      12,
    );
    expect(sweptSplit.length).toBe(2);

    // Full UI pixel-eraser drag over 500+ strokes + window.blur commit
    let latestPage = makePage({ strokes });
    const onMutate = vi.fn((next: NotePage) => {
      latestPage = next;
    });
    const { stage } = renderStage(latestPage, 'eraser-pixel', onMutate);

    act(() => {
      dispatchPenEvent(stage, 'pointerdown', { pointerId: 40, clientX: 400, clientY: 156 });
      dispatchPenEvent(window, 'pointermove', { pointerId: 40, clientX: 520, clientY: 156 });
      window.dispatchEvent(new Event('blur'));
    });

    expect(onMutate).toHaveBeenCalled();
    expect(latestPage.strokes.length).not.toBe(0);
  });

  it('restores newer page.lastViewport and does not clamp deep scroll while printout PDF is loading', async () => {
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

    // Wheel scroll down by 20px should keep us around -12020px instead of clamping back to page 1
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
    expect(Number(match![2])).toBeLessThan(-11500);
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

  it('erases pen strokes even when WebKit reassigns pointerId and clears live eraser circle on lift & tool switch', () => {
    const s1 = makeStroke('s_erase_target', 120, 120, 260, 120);
    const page = makePage({ strokes: [s1] });
    const { stage, onPageMutate } = renderStage(page, 'eraser-stroke');
    const liveCanvas = stage.querySelector('canvas[data-preview-layer="live"]') as HTMLCanvasElement;
    const liveCtx = liveCanvas?.getContext('2d') as unknown as {
      arc: ReturnType<typeof vi.fn>;
      clearRect: ReturnType<typeof vi.fn>;
    } | null;

    // 1) Start erasing with pointerId 201 at default tx=24,ty=76 -> world (120..260, 120) is client (144..284, 196)
    act(() => {
      dispatchPenEvent(stage, 'pointerdown', {
        pointerId: 201,
        clientX: 120,
        clientY: 196,
        buttons: 1,
        pressure: 0.5,
      });
      // Reassigned pointerId 202 mid-drag across stroke
      dispatchPenEvent(window, 'pointermove', {
        pointerId: 202,
        clientX: 220,
        clientY: 196,
        buttons: 1,
        pressure: 0.5,
      });
      // Pen lifts and hovers with a NEW pointerId 203 (buttons: 0, pressure: 0)
      dispatchPenEvent(window, 'pointermove', {
        pointerId: 203,
        clientX: 250,
        clientY: 220,
        buttons: 0,
        pressure: 0,
      });
    });

    expect(onPageMutate).toHaveBeenCalled();
    const lastMutated = onPageMutate.mock.calls[onPageMutate.mock.calls.length - 1][0] as NotePage;
    expect(lastMutated.strokes).toHaveLength(0);

    // Live overlay must have been cleared after hover-lift so no persistent circle remains
    if (liveCtx) {
      expect(liveCtx.clearRect).toHaveBeenCalled();
    }

    // Switching tool also clears any live overlay cleanly
    const page2 = makePage({ strokes: [makeStroke('s_keep', 120, 180, 260, 180)] });
    renderStage(page2, 'pen');
    if (liveCtx) {
      expect(liveCtx.clearRect).toHaveBeenCalled();
    }
  });

  it('scales smoothly during active pinch without mid-gesture full repaint and sharpens on settle', () => {
    vi.useFakeTimers();
    const page = makePage({ strokes: [makeStroke('s_pinch', 100, 100, 220, 140)] });
    const { stage } = renderStage(page, 'pen');
    const inkCanvas = stage.querySelector('canvas[data-preview-layer="ink"]') as HTMLCanvasElement;
    const inkCtx = inkCanvas.getContext('2d') as unknown as {
      clearRect: ReturnType<typeof vi.fn>;
    };
    const initialClears = inkCtx.clearRect.mock.calls.length;

    act(() => {
      dispatchPenEvent(document, 'pointerdown', {
        pointerId: 501,
        pointerType: 'touch',
        clientX: 200,
        clientY: 200,
      });
      dispatchPenEvent(document, 'pointerdown', {
        pointerId: 502,
        pointerType: 'touch',
        clientX: 300,
        clientY: 200,
      });
      // Scale > 1.5x during active pinch
      dispatchPenEvent(document, 'pointermove', {
        pointerId: 502,
        pointerType: 'touch',
        clientX: 460,
        clientY: 200,
      });
      vi.advanceTimersByTime(50);
    });

    // Mid-pinch must NOT trigger full ink canvas clear/repaint
    expect(inkCtx.clearRect.mock.calls.length).toBe(initialClears);
    expect(inkCanvas.style.transform).toContain('scale(');

    // Lift fingers -> settles and repaints sharply once
    act(() => {
      dispatchPenEvent(document, 'pointerup', {
        pointerId: 502,
        pointerType: 'touch',
        clientX: 460,
        clientY: 200,
      });
      dispatchPenEvent(document, 'pointerup', {
        pointerId: 501,
        pointerType: 'touch',
        clientX: 200,
        clientY: 200,
      });
      vi.advanceTimersByTime(150);
    });

    expect(inkCtx.clearRect.mock.calls.length).toBeGreaterThan(initialClears);
    vi.useRealTimers();
  });

  it('erases stroke visually while pen is still held down and never draws a circle for stroke eraser', () => {
    vi.useFakeTimers();
    const s1 = makeStroke('s_instant', 120, 120, 260, 120);
    const page = makePage({ strokes: [s1] });
    const { stage, onPageMutate } = renderStage(page, 'eraser-stroke');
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
      dispatchPenEvent(window, 'pointermove', {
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
      dispatchPenEvent(window, 'pointerup', {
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
        dispatchPenEvent(window, 'pointermove', {
          pointerId: 401,
          clientX: 60 + step * 18,
          clientY: 116,
          buttons: 1,
          pressure: 0.5,
        });
      }
      dispatchPenEvent(window, 'pointerup', {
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
      dispatchPenEvent(window, 'pointermove', { pointerId: 403, clientX: 280, clientY: 260 });
      dispatchPenEvent(window, 'pointerup', { pointerId: 403, clientX: 280, clientY: 260 });
    });
    expect(onMutatePen).toHaveBeenCalled();
  });
});
