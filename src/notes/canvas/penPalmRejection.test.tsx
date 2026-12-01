// @vitest-environment jsdom
// Apple Pencil wins over fingers and palms. While a pen is engaged (Pencil touch, pen pointer,
// or PEN_GRACE_MS after it lifts) finger contacts are palms: they never pan, pinch, fire Safari
// gesture zoom, tap-undo/redo, drag a template or take the ink away from the pen. With no pen
// involved, finger pan, pinch and the two/three-finger taps behave exactly as before.
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AccountingShapeItem, NotePage } from '../data/types';
import { clearMemoryFallbackForTests } from '../data/idbStore';
import { StrokePointSmoother, type RawPointerSample } from '../ink/filter';
import type { InkPoint } from '../ink/types';
import {
  ContinuousPageStage,
  PALM_LEAD_MS,
  PEN_GRACE_MS,
  type ContinuousPageStageHandle,
} from './ContinuousPageStage';

function makePage(accountingShapes?: AccountingShapeItem[]): NotePage {
  return {
    id: 'pg_palm',
    notebookId: 'nb_1',
    sectionId: 'sec_1',
    title: 'Palm',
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
    accountingShapes,
    tags: [],
    order: 0,
    createdAt: 1000,
    updatedAt: '0000000001000-0001-test',
    updatedWallMs: 1000,
  };
}

const tAccount: AccountingShapeItem = {
  id: 'tacc_palm',
  kind: 't-account',
  x: 400,
  y: 300,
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
};

interface FakeTouch {
  identifier: number;
  clientX: number;
  clientY: number;
  force: number;
  touchType: 'stylus' | 'direct';
}

describe('ContinuousPageStage: Apple Pencil wins over fingers and palms', () => {
  let host: HTMLDivElement;
  let root: Root;
  let now = 10_000;
  const tick = (ms: number) => {
    now += ms;
  };

  beforeEach(() => {
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
    window.localStorage.clear();
    clearMemoryFallbackForTests();
    now = 10_000;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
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

  function renderStage(
    opts: { fingerDrawing?: boolean; accountingShapes?: AccountingShapeItem[]; darkPaper?: boolean } = {},
  ) {
    const ref = React.createRef<ContinuousPageStageHandle>();
    const onUndo = vi.fn();
    const onRedo = vi.fn();
    const onSelectAccountingShape = vi.fn();
    const state = { page: makePage(opts.accountingShapes) };
    const draw = (darkPaper: boolean) =>
      root.render(
        <div style={{ width: 1024, height: 768 }}>
          <ContinuousPageStage
            ref={ref}
            page={state.page}
            activeTool="pen"
            activeColor="#000000"
            activeSize={3}
            activeOpacity={1}
            darkPaper={darkPaper}
            fingerDrawing={opts.fingerDrawing ?? false}
            shapeSnapEnabled={false}
            scribbleEraseEnabled={false}
            ruler={{ visible: false, cx: 400, cy: 300, angleDeg: 0, length: 400 }}
            onRulerChange={vi.fn()}
            selectedStrokeIds={[]}
            onSelectionChange={vi.fn()}
            selectedAccountingShapeId={null}
            onSelectAccountingShape={onSelectAccountingShape}
            onPageMutate={(next) => {
              state.page = next;
            }}
            onUndo={onUndo}
            onRedo={onRedo}
            onZoomChange={vi.fn()}
          />
        </div>,
      );
    act(() => draw(opts.darkPaper ?? false));
    const rerender = (next: { darkPaper: boolean }) => act(() => draw(next.darkPaper));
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

    // Live viewport straight from the stage's transform ref (no React commit or rAF needed).
    const view = () => {
      const w0 = ref.current!.clientToWorld(0, 0);
      const w1 = ref.current!.clientToWorld(1, 0);
      const scale = 1 / (w1.x - w0.x);
      return { tx: -w0.x * scale, ty: -w0.y * scale, scale };
    };
    const world = (x: number, y: number) => ref.current!.clientToWorld(x, y);

    // TouchEvents with Safari's touchType; e.touches tracks what is still on the glass.
    const active = new Map<number, FakeTouch>();
    const fire = (type: string, changed: FakeTouch[], target: EventTarget = stage) => {
      const evt = new Event(type, { bubbles: true, cancelable: true });
      const touches = Array.from(active.values());
      Object.assign(evt, { changedTouches: changed, touches, targetTouches: touches });
      act(() => {
        target.dispatchEvent(evt);
      });
      return evt;
    };
    const touch = {
      down: (...ts: Array<{ id: number; x: number; y: number; stylus?: boolean }>) => {
        const objs = ts.map<FakeTouch>((t) => ({
          identifier: t.id,
          clientX: t.x,
          clientY: t.y,
          force: 0.5,
          touchType: t.stylus ? 'stylus' : 'direct',
        }));
        for (const o of objs) active.set(o.identifier, o);
        return fire('touchstart', objs);
      },
      move: (...ts: Array<{ id: number; x: number; y: number }>) => {
        const objs = ts.map<FakeTouch>((t) => ({ ...active.get(t.id)!, clientX: t.x, clientY: t.y }));
        for (const o of objs) active.set(o.identifier, o);
        return fire('touchmove', objs);
      },
      up: (...ids: number[]) => {
        const objs = ids.map((id) => active.get(id)!);
        for (const id of ids) active.delete(id);
        return fire('touchend', objs);
      },
      cancel: (...ids: number[]) => {
        const objs = ids.map((id) => active.get(id)!);
        for (const id of ids) active.delete(id);
        return fire('touchcancel', objs);
      },
    };

    const gesture = (type: 'gesturestart' | 'gesturechange' | 'gestureend', scale: number) => {
      const evt = new Event(type, { bubbles: true, cancelable: true });
      Object.assign(evt, { scale, clientX: 460, clientY: 350 });
      act(() => {
        document.dispatchEvent(evt);
      });
    };

    // PC / Android pen (and iPad's first pen pointerdown) via React pointer handlers.
    const pen = (
      type: 'pointerdown' | 'pointermove' | 'pointerup' | 'pointercancel',
      pointerId: number,
      x: number,
      y: number,
      target: EventTarget = stage,
    ) => {
      const evt = new MouseEvent(type, {
        bubbles: true,
        cancelable: true,
        button: 0,
        buttons: type === 'pointerup' || type === 'pointercancel' ? 0 : 1,
        clientX: x,
        clientY: y,
      });
      Object.assign(evt, {
        pointerId,
        pointerType: 'pen',
        pressure: type === 'pointerup' || type === 'pointercancel' ? 0 : 0.6,
      });
      act(() => {
        target.dispatchEvent(evt);
      });
    };
    const fingerPointer = (
      type: 'pointerdown' | 'pointermove' | 'pointerup',
      pointerId: number,
      x: number,
      y: number,
      target: EventTarget,
    ) => {
      const evt = new MouseEvent(type, {
        bubbles: true,
        cancelable: true,
        button: 0,
        buttons: type === 'pointerup' ? 0 : 1,
        clientX: x,
        clientY: y,
      });
      Object.assign(evt, { pointerId, pointerType: 'touch', pressure: 0.5 });
      act(() => {
        target.dispatchEvent(evt);
      });
    };

    // A Pencil stroke on the touch path, one sample per 8ms.
    const pencilStroke = (id: number, pts: Array<[number, number]>, lift = true) => {
      touch.down({ id, x: pts[0][0], y: pts[0][1], stylus: true });
      for (const [x, y] of pts.slice(1)) {
        tick(8);
        touch.move({ id, x, y });
      }
      if (lift) {
        tick(8);
        touch.up(id);
      }
    };

    return {
      ref,
      stage,
      state,
      rerender,
      onUndo,
      onRedo,
      onSelectAccountingShape,
      view,
      world,
      touch,
      gesture,
      pen,
      fingerPointer,
      pencilStroke,
    };
  }

  const settle = (ms = 150) =>
    act(async () => {
      await new Promise((r) => setTimeout(r, ms));
    });

  it('1. palm + Pencil: Safari gesturechange does not zoom mid-stroke, and the ink follows the tip', async () => {
    const { stage, state, view, world, touch, gesture } = renderStage();
    const before = view();
    const lastWorld = world(286, 247);

    touch.down({ id: 1, x: 500, y: 400 }); // palm rests first
    tick(30);
    touch.down({ id: 9, x: 420, y: 300, stylus: true });
    gesture('gesturestart', 1);
    tick(8);
    touch.move({ id: 9, x: 300, y: 250 });
    gesture('gesturechange', 1.9);
    tick(8);
    touch.move({ id: 9, x: 290, y: 248 });
    gesture('gesturechange', 2.2);
    // Slow, tiny final moves so the smoother settles onto the tip.
    for (const [x, y] of [
      [287, 247.4],
      [286, 247],
      [286.3, 247.2],
      [286, 247],
    ] as const) {
      tick(8);
      touch.move({ id: 9, x, y });
    }
    tick(8);
    touch.up(9);
    gesture('gestureend', 2.2);
    touch.up(1);
    await settle();

    expect(view()).toEqual(before);
    expect(stage.getAttribute('data-zoom')).toBe('1.00');
    expect(state.page.strokes).toHaveLength(1);
    const last = state.page.strokes[0].points.at(-1)!;
    expect(Math.hypot(last.x - lastWorld.x, last.y - lastWorld.y)).toBeLessThan(2);
  });

  it('2. two palm contacts landing while the Pencil writes do not pinch', async () => {
    const { stage, state, view, touch } = renderStage();
    const before = view();

    touch.down({ id: 9, x: 400, y: 300, stylus: true });
    tick(8);
    touch.move({ id: 9, x: 430, y: 305 });
    touch.down({ id: 1, x: 600, y: 500 });
    touch.down({ id: 2, x: 650, y: 520 });
    tick(8);
    touch.move({ id: 2, x: 700, y: 540 });
    touch.move({ id: 9, x: 470, y: 310 });
    expect(view()).toEqual(before);
    tick(8);
    touch.up(9);
    touch.up(1, 2);
    await settle();

    expect(view()).toEqual(before);
    expect(stage.getAttribute('data-zoom')).toBe('1.00');
    expect(state.page.strokes).toHaveLength(1);
  });

  it('3. a quick two-contact palm tap while writing does not undo', () => {
    const { state, onUndo, onRedo, touch } = renderStage();

    touch.down({ id: 9, x: 400, y: 300, stylus: true });
    touch.down({ id: 1, x: 600, y: 500 }, { id: 2, x: 640, y: 520 });
    tick(8);
    touch.move({ id: 9, x: 440, y: 310 });
    tick(50);
    touch.up(1, 2);
    tick(8);
    touch.move({ id: 9, x: 480, y: 310 });
    tick(8);
    touch.up(9);

    // Same with three contacts (redo).
    tick(PEN_GRACE_MS + 50);
    touch.down({ id: 10, x: 400, y: 400, stylus: true });
    touch.down({ id: 3, x: 600, y: 500 }, { id: 4, x: 640, y: 520 }, { id: 5, x: 680, y: 530 });
    tick(50);
    touch.up(3, 4, 5);
    tick(8);
    touch.move({ id: 10, x: 450, y: 410 });
    tick(8);
    touch.up(10);

    expect(onUndo).not.toHaveBeenCalled();
    expect(onRedo).not.toHaveBeenCalled();
    expect(state.page.strokes).toHaveLength(2);
  });

  it('4. Finger Draw: a palm landing mid-stroke cannot take the ink from the Pencil', () => {
    const { state, view, world, touch } = renderStage({ fingerDrawing: true });
    const before = view();

    touch.down({ id: 9, x: 400, y: 300, stylus: true });
    tick(8);
    touch.move({ id: 9, x: 430, y: 305 });
    touch.down({ id: 1, x: 600, y: 500 });
    tick(8);
    touch.move({ id: 9, x: 480, y: 310 });
    touch.move({ id: 1, x: 640, y: 520 });
    tick(8);
    touch.move({ id: 9, x: 520, y: 315 });
    tick(8);
    touch.up(9);
    touch.up(1);

    expect(state.page.strokes).toHaveLength(1);
    const stroke = state.page.strokes[0];
    // Every Pencil sample made it in, including those after the palm landed (the stroke runs
    // past the third sample at x=480; before the fix it was cut after two points)...
    expect(stroke.points.length).toBeGreaterThanOrEqual(4);
    const maxPointX = Math.max(...stroke.points.map((p) => p.x));
    expect(maxPointX).toBeGreaterThan(world(480, 0).x);
    // ...and nothing from the palm (x >= 600 on screen) did.
    expect(stroke.bbox.maxX).toBeLessThan(world(600, 500).x);
    expect(view()).toEqual(before);
  });

  it('5. Finger Draw: a finger smear that began just before the Pencil is dropped; an older finger stroke is kept', () => {
    const { state, world, touch, pencilStroke } = renderStage({ fingerDrawing: true });

    // a) The palm lands 120ms before the Pencil: its "finger ink" is the palm, not writing.
    touch.down({ id: 1, x: 600, y: 500 });
    tick(16);
    touch.move({ id: 1, x: 610, y: 505 });
    tick(PALM_LEAD_MS / 4);
    pencilStroke(9, [
      [300, 300],
      [340, 305],
      [380, 310],
    ]);
    touch.up(1);
    expect(state.page.strokes).toHaveLength(1);
    expect(state.page.strokes[0].bbox.maxX).toBeLessThan(world(450, 0).x);

    // b) A finger stroke drawn well before the Pencil lands is real writing and is kept.
    tick(PEN_GRACE_MS + 50);
    touch.down({ id: 3, x: 600, y: 600 });
    tick(16);
    touch.move({ id: 3, x: 640, y: 610 });
    tick(PALM_LEAD_MS + 100);
    pencilStroke(10, [
      [300, 400],
      [340, 405],
      [380, 410],
    ]);
    touch.move({ id: 3, x: 700, y: 640 }); // now a palm: ignored
    touch.up(3);
    expect(state.page.strokes).toHaveLength(3);
    const fingerStroke = state.page.strokes[1];
    expect(fingerStroke.bbox.minX).toBeGreaterThan(world(590, 0).x);
    expect(fingerStroke.bbox.maxX).toBeLessThan(world(660, 0).x);
  });

  it('6. Finger Draw on PC: a finger-ink session does not block the pen PointerEvents', () => {
    const { state, world, touch, pen } = renderStage({ fingerDrawing: true });

    touch.down({ id: 1, x: 600, y: 500 });
    tick(16);
    touch.move({ id: 1, x: 620, y: 520 });
    tick(60);
    pen('pointerdown', 55, 300, 300);
    tick(8);
    pen('pointermove', 55, 340, 310);
    tick(8);
    pen('pointermove', 55, 380, 320);
    tick(8);
    pen('pointerup', 55, 380, 320);
    touch.move({ id: 1, x: 660, y: 540 });
    touch.up(1);

    expect(state.page.strokes).toHaveLength(1);
    const stroke = state.page.strokes[0];
    expect(stroke.bbox.minX).toBeLessThan(world(310, 0).x);
    expect(stroke.bbox.maxX).toBeLessThan(world(450, 0).x);
  });

  it('7. grace period: a finger landing just after the Pencil lifts is a palm; later it pans normally', () => {
    const { view, touch, pencilStroke } = renderStage();
    pencilStroke(9, [
      [400, 300],
      [440, 310],
      [480, 320],
    ]);
    const before = view();

    tick(100);
    touch.down({ id: 1, x: 600, y: 500 });
    tick(16);
    touch.move({ id: 1, x: 600, y: 420 });
    expect(view()).toEqual(before);
    tick(16);
    touch.up(1);

    tick(PEN_GRACE_MS + 50);
    touch.down({ id: 2, x: 600, y: 500 });
    tick(16);
    touch.move({ id: 2, x: 600, y: 420 });
    expect(view().ty).toBeCloseTo(before.ty - 80, 5);
    tick(200);
    touch.up(2);
  });

  it('8. a palm resting through a stroke stays ignored after the Pencil lifts, until it lifts and touches again', () => {
    const { view, touch, pencilStroke } = renderStage();

    touch.down({ id: 1, x: 600, y: 500 });
    tick(30);
    pencilStroke(9, [
      [400, 300],
      [440, 310],
      [480, 320],
    ]);
    const before = view();
    tick(PEN_GRACE_MS + 200);
    touch.move({ id: 1, x: 600, y: 420 });
    touch.move({ id: 1, x: 640, y: 380 });
    expect(view()).toEqual(before);
    touch.up(1);

    tick(16);
    touch.down({ id: 2, x: 600, y: 500 });
    tick(16);
    touch.move({ id: 2, x: 600, y: 420 });
    expect(view().ty).toBeCloseTo(before.ty - 80, 5);
    tick(200);
    touch.up(2);
  });

  it('9. a pen PointerEvent freezes a finger pan already in progress, and the stroke commits', () => {
    const { state, view, touch, pen } = renderStage();
    const start = view();

    touch.down({ id: 1, x: 600, y: 500 });
    tick(16);
    touch.move({ id: 1, x: 600, y: 460 });
    const panned = view();
    expect(panned.ty).toBeCloseTo(start.ty - 40, 5);

    pen('pointerdown', 77, 300, 300);
    tick(8);
    touch.move({ id: 1, x: 600, y: 400 });
    expect(view()).toEqual(panned);
    pen('pointermove', 77, 340, 310);
    tick(8);
    pen('pointermove', 77, 380, 320);
    tick(8);
    pen('pointerup', 77, 380, 320);
    touch.move({ id: 1, x: 600, y: 350 });
    tick(PEN_GRACE_MS + 50);
    touch.move({ id: 1, x: 600, y: 300 });
    expect(view()).toEqual(panned);
    touch.up(1);

    expect(state.page.strokes).toHaveLength(1);
  });

  it('10. a stylus touchcancel keeps a drawn stroke; a cancelled dot and pointercancel are still discarded', () => {
    const { state, touch, pen } = renderStage();

    // Palm, then an 8-point Pencil stroke; iPadOS cancels every touch.
    touch.down({ id: 1, x: 600, y: 500 });
    tick(30);
    touch.down({ id: 9, x: 400, y: 300, stylus: true });
    for (let i = 1; i < 8; i++) {
      tick(8);
      touch.move({ id: 9, x: 400 + i * 15, y: 300 + i });
    }
    tick(8);
    touch.cancel(1, 9);
    expect(state.page.strokes).toHaveLength(1);
    expect(state.page.strokes[0].points.length).toBeGreaterThanOrEqual(8);

    // A Pencil touch cancelled before it drew anything is discarded.
    tick(PEN_GRACE_MS + 50);
    touch.down({ id: 10, x: 300, y: 400, stylus: true });
    tick(8);
    touch.cancel(10);
    expect(state.page.strokes).toHaveLength(1);

    // pointercancel still discards (unchanged).
    tick(400);
    pen('pointerdown', 88, 300, 500);
    tick(8);
    pen('pointermove', 88, 360, 510);
    tick(8);
    pen('pointercancel', 88, 360, 510);
    expect(state.page.strokes).toHaveLength(1);
  });

  it('11. no pen: one-finger pan, two-finger pinch, two-finger tap undo and three-finger tap redo still work', () => {
    const { state, view, touch, onUndo, onRedo } = renderStage();
    const start = view();

    touch.down({ id: 1, x: 500, y: 400 });
    tick(16);
    touch.move({ id: 1, x: 500, y: 340 });
    tick(16);
    touch.move({ id: 1, x: 500, y: 300 });
    expect(view().ty).toBeCloseTo(start.ty - 100, 5);
    expect(view().scale).toBe(1);
    tick(200);
    touch.up(1);

    tick(50);
    touch.down({ id: 2, x: 200, y: 200 }, { id: 3, x: 300, y: 200 });
    tick(16);
    touch.move({ id: 2, x: 150, y: 200 }, { id: 3, x: 350, y: 200 });
    expect(view().scale).toBeCloseTo(2, 5);
    tick(200);
    touch.up(2, 3);

    tick(50);
    touch.down({ id: 4, x: 300, y: 300 }, { id: 5, x: 360, y: 300 });
    tick(60);
    touch.up(4, 5);
    expect(onUndo).toHaveBeenCalledTimes(1);

    tick(50);
    touch.down({ id: 6, x: 300, y: 300 }, { id: 7, x: 360, y: 300 }, { id: 8, x: 420, y: 300 });
    tick(60);
    touch.up(6, 7, 8);
    expect(onRedo).toHaveBeenCalledTimes(1);
    expect(onUndo).toHaveBeenCalledTimes(1);
    expect(state.page.strokes).toHaveLength(0);
  });

  it('marks the stage data-pen-active while the pen is engaged; a palm on an accounting template neither selects nor drags it', async () => {
    const { stage, state, touch, fingerPointer, onSelectAccountingShape } = renderStage({
      accountingShapes: [tAccount],
    });
    const card = host.querySelector('[data-accounting-shape="true"]') as HTMLElement;
    expect(card).not.toBeNull();
    expect(stage.hasAttribute('data-pen-active')).toBe(false);

    touch.down({ id: 9, x: 200, y: 200, stylus: true });
    expect(stage.hasAttribute('data-pen-active')).toBe(true);
    // The palm's pointer events land on the template card.
    fingerPointer('pointerdown', 31, 700, 400, card);
    fingerPointer('pointermove', 31, 760, 460, card);
    fingerPointer('pointerup', 31, 760, 460, card);
    tick(8);
    touch.move({ id: 9, x: 240, y: 210 });
    tick(8);
    touch.up(9);
    expect(onSelectAccountingShape).not.toHaveBeenCalledWith('tacc_palm');
    expect(state.page.accountingShapes?.[0].x).toBe(400);
    expect(state.page.strokes).toHaveLength(1);

    // Cleared shortly after the lift (real timer; the attribute is DOM-only, no React state).
    expect(stage.hasAttribute('data-pen-active')).toBe(true);
    await settle(PEN_GRACE_MS + 60);
    expect(stage.hasAttribute('data-pen-active')).toBe(false);

    // With no pen around, the same finger drag moves the template.
    tick(PEN_GRACE_MS + 50);
    fingerPointer('pointerdown', 32, 700, 400, card);
    fingerPointer('pointermove', 32, 760, 460, card);
    fingerPointer('pointerup', 32, 760, 460, card);
    expect(onSelectAccountingShape).toHaveBeenCalledWith('tacc_palm');
    expect(state.page.accountingShapes?.[0].x).not.toBe(400);
  });

  it('a pen palm that started on a template before the pen landed is dropped when the pen lands', () => {
    const { stage, state, touch, fingerPointer } = renderStage({ accountingShapes: [tAccount] });
    const card = host.querySelector('[data-accounting-shape="true"]') as HTMLElement;

    fingerPointer('pointerdown', 41, 700, 400, card);
    fingerPointer('pointermove', 41, 720, 420, card);
    touch.down({ id: 9, x: 200, y: 200, stylus: true });
    expect(stage.hasAttribute('data-pen-active')).toBe(true);
    fingerPointer('pointermove', 41, 790, 470, card);
    fingerPointer('pointerup', 41, 790, 470, card);
    tick(8);
    touch.move({ id: 9, x: 240, y: 210 });
    tick(8);
    touch.up(9);
    expect(state.page.accountingShapes?.[0].x).toBe(400);
  });

  it('a palm on a template resize grip while the pen writes does not resize it', async () => {
    const { state, touch, fingerPointer } = renderStage({ accountingShapes: [tAccount] });
    const grip = host.querySelector('[data-testid="accounting-resize-right-tacc_palm"]') as HTMLElement;
    expect(grip).not.toBeNull();

    touch.down({ id: 9, x: 200, y: 200, stylus: true });
    fingerPointer('pointerdown', 51, 900, 400, grip);
    fingerPointer('pointermove', 51, 980, 400, grip);
    fingerPointer('pointerup', 51, 980, 400, grip);
    tick(8);
    touch.move({ id: 9, x: 240, y: 210 });
    tick(8);
    touch.up(9);
    expect(state.page.accountingShapes?.[0].width).toBe(520);

    // No pen around: the same finger drag resizes.
    await settle(PEN_GRACE_MS + 60);
    tick(PEN_GRACE_MS + 50);
    fingerPointer('pointerdown', 52, 900, 400, grip);
    fingerPointer('pointermove', 52, 980, 400, grip);
    fingerPointer('pointerup', 52, 980, 400, grip);
    expect(state.page.accountingShapes?.[0].width).toBeGreaterThan(520);
  });

  it('clears data-pen-active when the stage unmounts mid-stroke', () => {
    const { stage, touch } = renderStage();
    touch.down({ id: 9, x: 300, y: 300, stylus: true });
    expect(stage.hasAttribute('data-pen-active')).toBe(true);
    act(() => root.unmount());
    expect(stage.hasAttribute('data-pen-active')).toBe(false);
    // afterEach unmounts again; give it a fresh root so that is a no-op.
    root = createRoot(host);
  });

  it('registers touchforcechange once: re-running the touch effect removes the old handler', () => {
    const added: EventListenerOrEventListenerObject[] = [];
    const removed: EventListenerOrEventListenerObject[] = [];
    const add = EventTarget.prototype.addEventListener;
    const remove = EventTarget.prototype.removeEventListener;
    vi.spyOn(EventTarget.prototype, 'addEventListener').mockImplementation(function (
      this: EventTarget,
      type: string,
      listener: EventListenerOrEventListenerObject | null,
      options?: boolean | AddEventListenerOptions,
    ) {
      if (type === 'touchforcechange' && listener) added.push(listener);
      return add.call(this, type, listener, options);
    });
    vi.spyOn(EventTarget.prototype, 'removeEventListener').mockImplementation(function (
      this: EventTarget,
      type: string,
      listener: EventListenerOrEventListenerObject | null,
      options?: boolean | EventListenerOptions,
    ) {
      if (type === 'touchforcechange' && listener) removed.push(listener);
      return remove.call(this, type, listener, options);
    });

    const { rerender } = renderStage();
    rerender({ darkPaper: true });
    rerender({ darkPaper: false });

    // The effect did re-run (otherwise this test proves nothing)...
    expect(added.length).toBeGreaterThanOrEqual(2);
    // ...and every handler but the live one was removed by reference.
    const live = added.filter((h) => !removed.includes(h));
    expect(live).toHaveLength(1);
  });

  describe('lift-off point (StrokePointSmoother.finish, contract C6)', () => {
    let restoreFinish: () => void = () => {};
    let finish: ReturnType<typeof vi.fn<(sample?: RawPointerSample) => InkPoint | null>>;

    beforeEach(() => {
      // Stub finish() whether or not ink/filter.ts already has it, and put the original back.
      const proto = StrokePointSmoother.prototype as unknown as Record<string, unknown>;
      const original = Object.getOwnPropertyDescriptor(proto, 'finish');
      finish = vi.fn((sample?: RawPointerSample) =>
        sample ? { x: sample.x, y: sample.y, p: 0.5, tx: sample.tiltX, ty: sample.tiltY, t: sample.t } : null,
      );
      Object.defineProperty(proto, 'finish', { value: finish, configurable: true, writable: true });
      restoreFinish = () => {
        if (original) Object.defineProperty(proto, 'finish', original);
        else delete proto.finish;
      };
    });

    afterEach(() => restoreFinish());

    it('pen pointerup hands the exact lift point (world coords, last pressure) to finish()', () => {
      const { state, world, pen } = renderStage();
      pen('pointerdown', 61, 300, 300);
      tick(8);
      pen('pointermove', 61, 340, 310);
      tick(8);
      pen('pointermove', 61, 380, 320);
      tick(8);
      pen('pointerup', 61, 386, 322);

      expect(finish).toHaveBeenCalledTimes(1);
      const sample = finish.mock.calls[0][0]!;
      const lift = world(386, 322);
      expect(sample.x).toBeCloseTo(lift.x, 6);
      expect(sample.y).toBeCloseTo(lift.y, 6);
      // pointerup reports pressure 0; the last move's pressure is used instead.
      expect(sample.pressure).toBeCloseTo(0.6, 6);
      expect(sample.pointerType).toBe('pen');
      expect(state.page.strokes).toHaveLength(1);
      const last = state.page.strokes[0].points.at(-1)!;
      expect(Math.hypot(last.x - lift.x, last.y - lift.y)).toBeLessThan(1);
    });

    it('Pencil touchend finishes at the touch point; a cancel never calls finish()', () => {
      const { state, world, touch, pen } = renderStage();
      touch.down({ id: 9, x: 300, y: 300, stylus: true });
      tick(8);
      touch.move({ id: 9, x: 340, y: 305 });
      tick(8);
      touch.move({ id: 9, x: 380, y: 310 });
      tick(8);
      touch.up(9);
      expect(finish).toHaveBeenCalledTimes(1);
      const sample = finish.mock.calls[0][0]!;
      expect(sample.x).toBeCloseTo(world(380, 310).x, 6);
      expect(sample.y).toBeCloseTo(world(380, 310).y, 6);
      expect(sample.pointerType).toBe('pen');
      expect(state.page.strokes).toHaveLength(1);

      // touchcancel that keeps the stroke, and a discarded pointercancel: no finish().
      tick(PEN_GRACE_MS + 50);
      touch.down({ id: 10, x: 300, y: 400, stylus: true });
      tick(8);
      touch.move({ id: 10, x: 340, y: 405 });
      tick(8);
      touch.move({ id: 10, x: 380, y: 410 });
      tick(8);
      touch.cancel(10);
      expect(state.page.strokes).toHaveLength(2);
      tick(400);
      pen('pointerdown', 62, 300, 500);
      tick(8);
      pen('pointermove', 62, 360, 510);
      tick(8);
      pen('pointercancel', 62, 360, 510);
      expect(state.page.strokes).toHaveLength(2);
      expect(finish).toHaveBeenCalledTimes(1);
    });
  });
});
