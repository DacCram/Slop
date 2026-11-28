import type { InkPoint, PenTool, ToolKind } from '../ink/types';

export interface NativeStageRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface NativePencilKitStrokePayload {
  tool: ToolKind;
  color: string;
  size: number;
  opacity: number;
  points: InkPoint[];
}

export interface SlopNotesPencilKitPluginInterface {
  configure(opts: {
    enabled: boolean;
    fingerDrawing: boolean;
    stageRect: NativeStageRect;
  }): Promise<void>;
  setTool(opts: {
    tool: ToolKind;
    color: string;
    size: number;
    opacity: number;
  }): Promise<void>;
  setViewport(opts: {
    tx: number;
    ty: number;
    scale: number;
    stageRect?: NativeStageRect;
  }): Promise<void>;
  setVisible(opts: { visible: boolean }): Promise<void>;
  clear(): Promise<void>;
  addListener(
    eventName: 'pencilKitStroke',
    listenerFunc: (data: { strokes: NativePencilKitStrokePayload[] }) => void,
  ): Promise<{ remove: () => Promise<void> }> | { remove: () => void };
}

function getNativePlugin(): SlopNotesPencilKitPluginInterface | null {
  if (typeof window === 'undefined') return null;
  const cap = (
    window as Window & {
      Capacitor?: {
        isNativePlatform?: () => boolean;
        Plugins?: { SlopNotesPencilKit?: SlopNotesPencilKitPluginInterface };
      };
    }
  ).Capacitor;
  if (!cap?.Plugins?.SlopNotesPencilKit) return null;
  if (typeof cap.isNativePlatform === 'function' && !cap.isNativePlatform()) {
    return null;
  }
  return cap.Plugins.SlopNotesPencilKit;
}

export function isNativePencilKitAvailable(): boolean {
  return getNativePlugin() !== null;
}

export async function configureNativePencilKit(opts: {
  enabled: boolean;
  fingerDrawing: boolean;
  stageRect: NativeStageRect;
}): Promise<boolean> {
  const plugin = getNativePlugin();
  if (!plugin) return false;
  await plugin.configure(opts);
  return true;
}

export async function syncNativePencilKitTool(opts: {
  tool: ToolKind;
  color: string;
  size: number;
  opacity: number;
}): Promise<boolean> {
  const plugin = getNativePlugin();
  if (!plugin) return false;
  await plugin.setTool(opts);
  return true;
}

export async function syncNativePencilKitViewport(opts: {
  tx: number;
  ty: number;
  scale: number;
  stageRect?: NativeStageRect;
}): Promise<boolean> {
  const plugin = getNativePlugin();
  if (!plugin) return false;
  await plugin.setViewport(opts);
  return true;
}

export async function setNativePencilKitVisible(visible: boolean): Promise<boolean> {
  const plugin = getNativePlugin();
  if (!plugin) return false;
  await plugin.setVisible({ visible });
  return true;
}

export function subscribeNativePencilKitStrokes(
  onStroke: (stroke: { tool: PenTool; color: string; size: number; opacity: number; points: InkPoint[] }) => void,
): () => void {
  const plugin = getNativePlugin();
  if (!plugin) return () => {};

  let disposed = false;
  let removeHandle: (() => void | Promise<void>) | null = null;

  const sub = plugin.addListener('pencilKitStroke', (data) => {
    if (disposed || !data?.strokes) return;
    for (const item of data.strokes) {
      if (!Array.isArray(item.points) || item.points.length === 0) continue;
      const tool: PenTool = item.tool === 'highlighter' ? 'highlighter' : 'pen';
      onStroke({
        tool,
        color: item.color,
        size: item.size,
        opacity: item.opacity,
        points: item.points,
      });
    }
  });

  if (sub && typeof (sub as Promise<{ remove: () => Promise<void> }>).then === 'function') {
    void (sub as Promise<{ remove: () => Promise<void> }>).then((handle) => {
      if (disposed) void handle.remove();
      else removeHandle = () => handle.remove();
    });
  } else if (sub && 'remove' in sub) {
    removeHandle = () => (sub as { remove: () => void }).remove();
  }

  return () => {
    disposed = true;
    if (removeHandle) void removeHandle();
  };
}
