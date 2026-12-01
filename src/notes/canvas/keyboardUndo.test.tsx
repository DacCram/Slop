// @vitest-environment jsdom
// Keyboard undo/redo belongs to EditorView alone. The stage used to handle Ctrl/Cmd+Z and
// Shift+Z on window as well, so one press undid two steps. It now only tracks Space (for
// Space-drag pan) and keeps onUndo/onRedo for the two- and three-finger taps.
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NotePage } from '../data/types';
import { clearMemoryFallbackForTests } from '../data/idbStore';
import { ContinuousPageStage, type ContinuousPageStageHandle } from './ContinuousPageStage';

function makePage(): NotePage {
  return {
    id: 'pg_keys',
    notebookId: 'nb_1',
    sectionId: 'sec_1',
    title: 'Keys',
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

describe('ContinuousPageStage keyboard: undo/redo is not handled here', () => {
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

  function renderStage() {
    const ref = React.createRef<ContinuousPageStageHandle>();
    const onUndo = vi.fn();
    const onRedo = vi.fn();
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
          onUndo={onUndo}
          onRedo={onRedo}
          onZoomChange={vi.fn()}
        />,
      );
    });
    const stage = host.querySelector('[data-testid="continuous-page-stage"]') as HTMLElement;
    return { ref, stage, onUndo, onRedo };
  }

  const key = (type: 'keydown' | 'keyup', init: KeyboardEventInit, target: EventTarget = window) => {
    const evt = new KeyboardEvent(type, { bubbles: true, cancelable: true, ...init });
    act(() => {
      target.dispatchEvent(evt);
    });
    return evt;
  };

  it('ignores Ctrl+Z, Cmd+Z, Cmd+Shift+Z, Ctrl+Shift+Z and Ctrl+Y on window (EditorView owns them)', () => {
    const { stage, onUndo, onRedo } = renderStage();
    const presses: KeyboardEventInit[] = [
      { key: 'z', code: 'KeyZ', ctrlKey: true },
      { key: 'z', code: 'KeyZ', metaKey: true },
      { key: 'Z', code: 'KeyZ', metaKey: true, shiftKey: true },
      { key: 'Z', code: 'KeyZ', ctrlKey: true, shiftKey: true },
      { key: 'y', code: 'KeyY', ctrlKey: true },
    ];
    for (const init of presses) {
      const down = key('keydown', init);
      key('keyup', init);
      // Not swallowed either: the editor's own listener must still see an untouched event.
      expect(down.defaultPrevented).toBe(false);
    }
    // Also when the keys are pressed with focus inside the stage.
    key('keydown', { key: 'z', code: 'KeyZ', ctrlKey: true }, stage);
    key('keydown', { key: 'z', code: 'KeyZ', metaKey: true, shiftKey: true }, stage);

    expect(onUndo).not.toHaveBeenCalled();
    expect(onRedo).not.toHaveBeenCalled();
  });

  it('still tracks Space for Space-drag panning', () => {
    const { ref, stage } = renderStage();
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
    const ty = () => -ref.current!.clientToWorld(0, 0).y;
    const mouse = (type: string, x: number, y: number) => {
      const evt = new MouseEvent(type, {
        bubbles: true,
        cancelable: true,
        button: 0,
        buttons: type === 'pointerup' ? 0 : 1,
        clientX: x,
        clientY: y,
      });
      Object.assign(evt, { pointerId: 3, pointerType: 'mouse', pressure: 0.5 });
      act(() => {
        stage.dispatchEvent(evt);
      });
    };

    const start = ty();
    key('keydown', { key: ' ', code: 'Space' });
    mouse('pointerdown', 500, 400);
    mouse('pointermove', 500, 340);
    mouse('pointerup', 500, 340);
    key('keyup', { key: ' ', code: 'Space' });
    expect(ty()).toBeCloseTo(start - 60, 5);

    // Space released: the same drag draws instead of panning.
    mouse('pointerdown', 500, 400);
    mouse('pointermove', 500, 340);
    mouse('pointerup', 500, 340);
    expect(ty()).toBeCloseTo(start - 60, 5);
  });
});
