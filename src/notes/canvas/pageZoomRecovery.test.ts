// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createPageZoomRecovery,
  pageZoomToStageTransform,
  pinChromeToViewport,
  snapshotViewport,
  type ViewportLike,
} from './pageZoomRecovery';

// Like the real VisualViewport: every field is a prototype getter, so object spread copies nothing.
class GetterViewport implements ViewportLike {
  constructor(private v: ViewportLike) {}
  get scale() { return this.v.scale; }
  get offsetLeft() { return this.v.offsetLeft; }
  get offsetTop() { return this.v.offsetTop; }
  get width() { return this.v.width; }
  get height() { return this.v.height; }
}

describe('pageZoomToStageTransform', () => {
  const t = { tx: 40, ty: -300, scale: 1.2 };
  const rect = { left: 0, top: 0 };

  it('keeps every world point where Safari page zoom was showing it', () => {
    const vv = { scale: 2, offsetLeft: 300, offsetTop: 200, width: 512, height: 384 };
    const out = pageZoomToStageTransform(t, vv, rect, 0.5, 3);
    expect(out.scale).toBeCloseTo(2.4);
    for (const w of [{ x: 100, y: 500 }, { x: 420, y: 610 }]) {
      const layoutX = t.scale * w.x + t.tx;
      const layoutY = t.scale * w.y + t.ty;
      const screenX = (layoutX - vv.offsetLeft) * vv.scale;
      const screenY = (layoutY - vv.offsetTop) * vv.scale;
      expect(out.scale * w.x + out.tx).toBeCloseTo(screenX);
      expect(out.scale * w.y + out.ty).toBeCloseTo(screenY);
    }
  });

  it('clamps to the canvas zoom limits around the centre of what was visible', () => {
    const vv = { scale: 4, offsetLeft: 384, offsetTop: 288, width: 256, height: 192 };
    const out = pageZoomToStageTransform(t, vv, rect, 0.5, 3);
    expect(out.scale).toBe(3);
    // World point under the visible centre lands on the screen centre.
    const cx = vv.offsetLeft + vv.width / 2;
    const cy = vv.offsetTop + vv.height / 2;
    const wx = (cx - t.tx) / t.scale;
    const wy = (cy - t.ty) / t.scale;
    expect(out.scale * wx + out.tx).toBeCloseTo(512);
    expect(out.scale * wy + out.ty).toBeCloseTo(384);
  });
});

describe('viewport snapshots', () => {
  it('copies getter-backed VisualViewport fields (spread would drop them and make NaN)', () => {
    const live = new GetterViewport({ scale: 2, offsetLeft: 10, offsetTop: 20, width: 500, height: 400 });
    expect(({ ...live } as Partial<ViewportLike>).scale).toBeUndefined();
    expect(snapshotViewport(live)).toEqual({ scale: 2, offsetLeft: 10, offsetTop: 20, width: 500, height: 400 });
  });
  it('never produces a NaN transform', () => {
    const t = { tx: 5, ty: 6, scale: 1 };
    const bad = { scale: undefined, offsetLeft: 0, offsetTop: 0, width: 1, height: 1 } as unknown as ViewportLike;
    expect(pageZoomToStageTransform(t, bad, { left: 0, top: 0 }, 0.5, 3)).toBe(t);
  });
  it('hands a real-shaped viewport through the reset with its values intact', () => {
    vi.useFakeTimers();
    const meta = document.createElement('meta');
    meta.name = 'viewport';
    meta.setAttribute('content', 'width=device-width');
    document.head.appendChild(meta);
    let v: ViewportLike = { scale: 1.8, offsetLeft: 40, offsetTop: 30, width: 560, height: 420 };
    const onConvert = vi.fn();
    const r = createPageZoomRecovery({ getViewport: () => new GetterViewport(v), isBusy: () => false, onConvert });
    r.onViewportChange();
    vi.advanceTimersByTime(250);
    v = { scale: 1, offsetLeft: 0, offsetTop: 0, width: 1024, height: 768 };
    r.onViewportChange();
    expect(onConvert).toHaveBeenCalledWith({ scale: 1.8, offsetLeft: 40, offsetTop: 30, width: 560, height: 420 });
    meta.remove();
    vi.useRealTimers();
  });
});

describe('pinChromeToViewport', () => {
  it('pins top-level chrome to the visible screen while zoomed and clears it at 1x', () => {
    const root = document.createElement('div');
    root.innerHTML =
      '<div class="sn-editor-chrome" id="a"><div data-vv-pin="true" id="nested"></div></div><div data-vv-pin="true" id="b"></div>';
    document.body.appendChild(root);
    const a = root.querySelector('#a') as HTMLElement;
    const b = root.querySelector('#b') as HTMLElement;
    Object.defineProperty(b, 'offsetLeft', { value: 900 });
    Object.defineProperty(b, 'offsetTop', { value: 700 });
    pinChromeToViewport(root, { scale: 2, offsetLeft: 100, offsetTop: 50, width: 512, height: 384 });
    expect(a.style.getPropertyValue('scale')).toBe('0.5');
    expect(b.style.getPropertyValue('translate')).toBe('-350px -300px');
    // Layout position after pin + scale, viewed through Safari's zoom, is the 1x position.
    expect((900 - 350 - 100) * 2).toBe(900);
    expect(root.querySelector<HTMLElement>('#nested')!.dataset.vvPinned).toBeUndefined();
    pinChromeToViewport(root, { scale: 1, offsetLeft: 0, offsetTop: 0, width: 1024, height: 768 });
    expect(a.style.getPropertyValue('scale')).toBe('');
    expect(b.dataset.vvPinned).toBeUndefined();
    root.remove();
  });
});

describe('createPageZoomRecovery', () => {
  let vv: ViewportLike;
  let meta: HTMLMetaElement;
  const ORIGINAL = 'width=device-width, initial-scale=1.0, viewport-fit=cover';

  beforeEach(() => {
    vi.useFakeTimers();
    vv = { scale: 1, offsetLeft: 0, offsetTop: 0, width: 1024, height: 768 };
    meta = document.createElement('meta');
    meta.name = 'viewport';
    meta.setAttribute('content', ORIGINAL);
    document.head.appendChild(meta);
  });
  afterEach(() => {
    meta.remove();
    vi.useRealTimers();
  });

  it('waits for the pinch to settle, pins the meta, and converts once Safari is back at 1x', () => {
    const onConvert = vi.fn();
    const r = createPageZoomRecovery({ getViewport: () => vv, isBusy: () => false, onConvert });
    vv = { scale: 1.6, offsetLeft: 100, offsetTop: 80, width: 640, height: 480 };
    r.onViewportChange();
    vi.advanceTimersByTime(100);
    vv = { ...vv, scale: 2 };
    r.onViewportChange();
    vi.advanceTimersByTime(219);
    expect(meta.getAttribute('content')).toBe(ORIGINAL);
    vi.advanceTimersByTime(5);
    expect(meta.getAttribute('content')).toContain('maximum-scale=1.0');
    expect(onConvert).not.toHaveBeenCalled();

    const zoomed = vv;
    vv = { scale: 1, offsetLeft: 0, offsetTop: 0, width: 1024, height: 768 };
    r.onViewportChange();
    expect(onConvert).toHaveBeenCalledWith(zoomed);
    expect(meta.getAttribute('content')).toBe(ORIGINAL);
  });

  it('gives up without touching the canvas when Safari refuses the reset', () => {
    const onConvert = vi.fn();
    const r = createPageZoomRecovery({ getViewport: () => vv, isBusy: () => false, onConvert });
    vv = { scale: 2, offsetLeft: 0, offsetTop: 0, width: 512, height: 384 };
    r.onViewportChange();
    vi.advanceTimersByTime(1200);
    expect(onConvert).not.toHaveBeenCalled();
    expect(meta.getAttribute('content')).toBe(ORIGINAL);
    // No retry loop while still zoomed.
    r.onViewportChange();
    vi.advanceTimersByTime(1200);
    expect(meta.getAttribute('content')).toBe(ORIGINAL);
  });

  it('holds off while a finger or text field is busy', () => {
    let busy = true;
    const r = createPageZoomRecovery({ getViewport: () => vv, isBusy: () => busy, onConvert: vi.fn() });
    vv = { scale: 2, offsetLeft: 0, offsetTop: 0, width: 512, height: 384 };
    r.onViewportChange();
    vi.advanceTimersByTime(600);
    expect(meta.getAttribute('content')).toBe(ORIGINAL);
    busy = false;
    vi.advanceTimersByTime(240);
    expect(meta.getAttribute('content')).toContain('maximum-scale=1.0');
    r.dispose();
    expect(meta.getAttribute('content')).toBe(ORIGINAL);
  });
});
