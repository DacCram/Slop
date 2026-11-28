// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  configureNativePencilKit,
  isNativePencilKitAvailable,
  subscribeNativePencilKitStrokes,
  syncNativePencilKitTool,
  syncNativePencilKitViewport,
} from './pencilKitBridge';

describe('Native iOS PencilKit Capacitor Bridge', () => {
  afterEach(() => {
    delete (window as Window & { Capacitor?: unknown }).Capacitor;
  });

  it('safely returns false and no-ops when running in a web browser / PWA', async () => {
    expect(isNativePencilKitAvailable()).toBe(false);
    expect(
      await configureNativePencilKit({
        enabled: true,
        fingerDrawing: false,
        stageRect: { x: 0, y: 0, width: 1024, height: 768 },
      }),
    ).toBe(false);
    expect(
      await syncNativePencilKitTool({ tool: 'pen', color: '#141413', size: 3, opacity: 1 }),
    ).toBe(false);
    expect(await syncNativePencilKitViewport({ tx: 0, ty: 0, scale: 1 })).toBe(false);
    const unsub = subscribeNativePencilKitStrokes(vi.fn());
    expect(() => unsub()).not.toThrow();
  });

  it('syncs tools/viewport and forwards incoming native PKCanvasView strokes', async () => {
    let listener: ((data: { strokes: unknown[] }) => void) | undefined;
    const remove = vi.fn();
    const mockPlugin = {
      configure: vi.fn().mockResolvedValue(undefined),
      setTool: vi.fn().mockResolvedValue(undefined),
      setViewport: vi.fn().mockResolvedValue(undefined),
      setVisible: vi.fn().mockResolvedValue(undefined),
      clear: vi.fn().mockResolvedValue(undefined),
      addListener: vi.fn((_name: string, fn: (data: { strokes: unknown[] }) => void) => {
        listener = fn;
        return { remove };
      }),
    };

    (window as Window & { Capacitor?: unknown }).Capacitor = {
      isNativePlatform: () => true,
      Plugins: { SlopNotesPencilKit: mockPlugin },
    };

    expect(isNativePencilKitAvailable()).toBe(true);
    await configureNativePencilKit({
      enabled: true,
      fingerDrawing: false,
      stageRect: { x: 0, y: 0, width: 1024, height: 768 },
    });
    expect(mockPlugin.configure).toHaveBeenCalledTimes(1);

    await syncNativePencilKitTool({ tool: 'highlighter', color: '#FDE047', size: 8, opacity: 0.5 });
    expect(mockPlugin.setTool).toHaveBeenCalledWith({
      tool: 'highlighter',
      color: '#FDE047',
      size: 8,
      opacity: 0.5,
    });

    await syncNativePencilKitViewport({ tx: 100, ty: 50, scale: 1.5 });
    expect(mockPlugin.setViewport).toHaveBeenCalledWith({ tx: 100, ty: 50, scale: 1.5 });

    const onStroke = vi.fn();
    const unsub = subscribeNativePencilKitStrokes(onStroke);
    const emit = listener as ((data: { strokes: unknown[] }) => void) | undefined;
    emit?.({
      strokes: [
        {
          tool: 'pen',
          color: '#141413',
          size: 3,
          opacity: 1,
          points: [
            { x: 10, y: 20, p: 0.6, tx: 1, ty: 2, t: 100 },
            { x: 30, y: 40, p: 0.7, tx: 1, ty: 2, t: 116 },
          ],
        },
      ],
    });
    expect(onStroke).toHaveBeenCalledTimes(1);
    unsub();
    expect(remove).toHaveBeenCalledTimes(1);
  });
});
