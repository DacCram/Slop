// @vitest-environment jsdom
// Stage extras: hold-to-straighten highlighter, optional toolbar fade while writing, and the
// Pencil hover / eraser preview.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NotePage } from '../data/types';
import type { ToolKind } from '../ink/types';
import { clearMemoryFallbackForTests } from '../data/idbStore';
import { detectAndSnapShape } from '../ink/shapes';
import { ContinuousPageStage } from './ContinuousPageStage';

function makePage(): NotePage {
  return {
    id: 'pg_extras',
    notebookId: 'nb_1',
    sectionId: 'sec_1',
    title: 'Extras',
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
  };
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('detectAndSnapShape lineOnly', () => {
  const pt = (x: number, y: number) => ({ x, y, p: 0.5, tx: 0, ty: 0, t: x });
  it('straightens a slightly tilted sweep onto the horizontal with a 10 degree snap', () => {
    const pts = Array.from({ length: 30 }, (_, i) => pt(10 + i * 6, 50 + i * 0.9 + (i % 2) * 0.6));
    const out = detectAndSnapShape(pts, { lineOnly: true, horizontalSnapDeg: 10 });
    expect(out?.shapeKind).toBe('line');
    const ys = out!.points.map((p) => p.y);
    expect(Math.max(...ys) - Math.min(...ys)).toBeLessThan(0.001);
  });
  it('never returns a closed shape in lineOnly mode', () => {
    const circle = Array.from({ length: 40 }, (_, i) =>
      pt(100 + Math.cos((i / 39) * Math.PI * 2) * 40, 100 + Math.sin((i / 39) * Math.PI * 2) * 40),
    );
    expect(detectAndSnapShape(circle)).not.toBeNull();
    expect(detectAndSnapShape(circle, { lineOnly: true })).toBeNull();
  });
});

describe('ContinuousPageStage extras', () => {
  let host: HTMLDivElement;
  let root: Root;
  let current: NotePage;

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
    current = makePage();
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    delete document.documentElement.dataset.snInking;
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  function render(tool: ToolKind, extra: { autoFadeChrome?: boolean; highlighterStraighten?: boolean; shapeSnapEnabled?: boolean } = {}) {
    act(() => {
      root.render(
        <ContinuousPageStage
          page={current}
          activeTool={tool}
          activeColor="#FFF200"
          activeSize={tool === 'highlighter' ? 20 : 3}
          activeOpacity={1}
          darkPaper={false}
          fingerDrawing={false}
          shapeSnapEnabled={false}
          scribbleEraseEnabled={false}
          ruler={{ visible: false, cx: 400, cy: 300, angleDeg: 0, length: 400 }}
          onRulerChange={vi.fn()}
          selectedStrokeIds={[]}
          onSelectionChange={vi.fn()}
          onPageMutate={(next) => {
            current = next;
          }}
          onUndo={vi.fn()}
          onRedo={vi.fn()}
          onZoomChange={vi.fn()}
          {...extra}
        />,
      );
    });
    const stage = host.querySelector('[data-testid="continuous-page-stage"]') as HTMLElement;
    vi.spyOn(stage, 'getBoundingClientRect').mockReturnValue({
      left: 0, top: 0, right: 1024, bottom: 768, width: 1024, height: 768, x: 0, y: 0, toJSON: () => ({}),
    });
    return stage;
  }

  function pen(stage: HTMLElement, type: string, x: number, y: number, buttons = 1) {
    const evt = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, buttons, clientX: x, clientY: y });
    Object.assign(evt, { pointerId: 7, pointerType: 'pen', pressure: buttons ? 0.6 : 0 });
    stage.dispatchEvent(evt);
  }

  it('straightens a highlighter held still for 0.4s into a horizontal line', async () => {
    const stage = render('highlighter');
    await wait(320);
    act(() => {
      pen(stage, 'pointerdown', 300, 300);
      for (let i = 1; i <= 25; i++) pen(stage, 'pointermove', 300 + i * 10, 300 + i * 0.8 + (i % 2));
    });
    await act(async () => {
      await wait(480);
    });
    act(() => pen(stage, 'pointerup', 550, 320, 0));
    expect(current.strokes).toHaveLength(1);
    const ys = current.strokes[0].points.map((p) => p.y);
    expect(Math.max(...ys) - Math.min(...ys)).toBeLessThan(0.01);
    expect(stage.getAttribute('data-last-shape')).not.toBe('line');
  });

  it('hold-to-snap: a held square snaps, then dragging the pen out grows it before lift', async () => {
    const stage = render('pen', { shapeSnapEnabled: true });
    await wait(320);
    const corners = [
      [300, 300], [400, 302], [401, 400], [299, 399], [300, 304],
    ];
    act(() => {
      pen(stage, 'pointerdown', 300, 300);
      for (let c = 0; c < corners.length - 1; c++) {
        const [ax, ay] = corners[c];
        const [bx, by] = corners[c + 1];
        for (let k = 1; k <= 10; k++) pen(stage, 'pointermove', ax + ((bx - ax) * k) / 10, ay + ((by - ay) * k) / 10);
      }
    });
    await act(async () => {
      await wait(480);
    });
    expect(stage.getAttribute('data-last-shape')).toBe('rect');
    // Keep holding and drag away from the centre: the square doubles.
    act(() => {
      for (let k = 1; k <= 10; k++) pen(stage, 'pointermove', 300 - 5 * k, 304 - 5 * k);
    });
    act(() => pen(stage, 'pointerup', 250, 254, 0));
    expect(current.strokes).toHaveLength(1);
    expect(current.strokes[0].shapeKind).toBe('rect');
    const xs = current.strokes[0].points.map((p) => p.x);
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(160);
  });

  it('leaves a held highlighter alone when straightening is off', async () => {
    const stage = render('highlighter', { highlighterStraighten: false });
    await wait(320);
    act(() => {
      pen(stage, 'pointerdown', 300, 300);
      for (let i = 1; i <= 25; i++) pen(stage, 'pointermove', 300 + i * 10, 300 + i * 0.8 + (i % 2));
    });
    await act(async () => {
      await wait(480);
    });
    act(() => pen(stage, 'pointerup', 550, 320, 0));
    const ys = current.strokes[0].points.map((p) => p.y);
    expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThan(5);
  });

  it('marks html[data-sn-inking] while writing only when toolbar fade is on', async () => {
    const stage = render('pen', { autoFadeChrome: true });
    await wait(320);
    act(() => {
      pen(stage, 'pointerdown', 300, 300);
      pen(stage, 'pointermove', 340, 310);
    });
    expect(document.documentElement.dataset.snInking).toBe('1');
    act(() => pen(stage, 'pointerup', 340, 310, 0));
    expect(document.documentElement.dataset.snInking).toBe('1');
    await wait(520);
    expect(document.documentElement.dataset.snInking).toBeUndefined();

    act(() => root.unmount());
    root = createRoot(host);
    const plain = render('pen');
    await wait(320);
    act(() => {
      pen(plain, 'pointerdown', 300, 300);
      pen(plain, 'pointermove', 340, 310);
    });
    expect(document.documentElement.dataset.snInking).toBeUndefined();
    act(() => pen(plain, 'pointerup', 340, 310, 0));
  });

  it('shows a hover preview for a hovering pen and an eraser ring, hidden on pen down', async () => {
    const stage = render('pen');
    const cursor = host.querySelector('[data-testid="stage-hover-cursor"]') as HTMLElement;
    expect(cursor.style.display).toBe('none');
    act(() => pen(stage, 'pointermove', 200, 200, 0));
    expect(cursor.style.display).toBe('block');
    expect(parseFloat(cursor.style.width)).toBeGreaterThan(0);
    await wait(320);
    act(() => pen(stage, 'pointerdown', 200, 200));
    expect(cursor.style.display).toBe('none');
    act(() => pen(stage, 'pointerup', 200, 200, 0));

    const eraser = render('eraser-stroke');
    const ring = host.querySelector('[data-testid="stage-hover-cursor"]') as HTMLElement;
    const evt = new MouseEvent('pointermove', { bubbles: true, clientX: 260, clientY: 260 });
    Object.assign(evt, { pointerId: 1, pointerType: 'mouse' });
    act(() => {
      eraser.dispatchEvent(evt);
    });
    expect(ring.style.display).toBe('block');
    expect(ring.style.border).toContain('solid');
  });
});
