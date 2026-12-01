// iPadOS Safari zooms the whole page when the user pinches on a Magic Keyboard / trackpad: it
// sends the page no gesture, touch or wheel events it could cancel, and it ignores the viewport
// meta's scale limits for user zoom. The fixed toolbars then scale off-screen. Recovery: once the
// page zoom settles, hand the zoom to the canvas (so the user sees the same thing) and snap
// Safari's page zoom back to 1 by briefly pinning the viewport meta's scale range.

export interface ViewportLike {
  scale: number;
  offsetLeft: number;
  offsetTop: number;
  width: number;
  height: number;
}

export interface StageTransform {
  tx: number;
  ty: number;
  scale: number;
}

/**
 * The canvas transform that, at page zoom 1, shows what the user sees now at page zoom `vv.scale`.
 * `rect` is the stage container's layout-viewport position. When the result would leave
 * [minZoom, maxZoom] the zoom is clamped and anchored on the centre of what was visible.
 */
export function pageZoomToStageTransform(
  t: StageTransform,
  vv: ViewportLike,
  rect: { left: number; top: number },
  minZoom: number,
  maxZoom: number,
): StageTransform {
  const s = vv.scale;
  const scale = Math.min(maxZoom, Math.max(minZoom, t.scale * s));
  const r = scale / t.scale;
  // Visible centre in stage coordinates (layout), and where it sits on screen once zoom is 1.
  const ax = vv.offsetLeft + vv.width / 2 - rect.left;
  const ay = vv.offsetTop + vv.height / 2 - rect.top;
  const bx = (ax + rect.left - vv.offsetLeft) * s - rect.left;
  const by = (ay + rect.top - vv.offsetTop) * s - rect.top;
  return { scale, tx: bx - (ax - t.tx) * r, ty: by - (ay - t.ty) * r };
}

export interface PageZoomRecoveryOptions {
  getViewport: () => ViewportLike | null;
  /** True while something (a finger, an editable field) means the zoom should be left alone. */
  isBusy: () => boolean;
  /** Called with the page zoom state captured just before it is reset. */
  onConvert: (captured: ViewportLike) => void;
  settleMs?: number;
  resetTimeoutMs?: number;
}

const PINNED = 'minimum-scale=1.0, maximum-scale=1.0';

export function createPageZoomRecovery(opts: PageZoomRecoveryOptions) {
  const settleMs = opts.settleMs ?? 220;
  const resetTimeoutMs = opts.resetTimeoutMs ?? 700;
  let settleTimer: number | null = null;
  let resetTimer: number | null = null;
  let resetting: { captured: ViewportLike; meta: HTMLMetaElement; original: string } | null = null;
  // After a reset Safari refused, leave the page zoom to the user until it returns to 1.
  let gaveUp = false;

  const zoomed = (vv: ViewportLike) => Math.abs(vv.scale - 1) > 0.01;

  const restoreMeta = () => {
    if (!resetting) return;
    resetting.meta.setAttribute('content', resetting.original);
  };

  const finishReset = (applied: boolean) => {
    if (resetTimer !== null) window.clearTimeout(resetTimer);
    resetTimer = null;
    const r = resetting;
    restoreMeta();
    resetting = null;
    if (!r) return;
    if (applied) {
      if (window.scrollX !== 0 || window.scrollY !== 0) window.scrollTo(0, 0);
      opts.onConvert(r.captured);
    } else {
      gaveUp = true;
    }
  };

  const startReset = () => {
    settleTimer = null;
    const vv = opts.getViewport();
    if (!vv || !zoomed(vv) || resetting || gaveUp) return;
    if (opts.isBusy()) {
      settleTimer = window.setTimeout(startReset, settleMs);
      return;
    }
    const meta = document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
    if (!meta) return;
    const original = meta.getAttribute('content') ?? '';
    resetting = { captured: { ...vv }, meta, original };
    meta.setAttribute('content', `${original.replace(/,?\s*(minimum|maximum)-scale=[^,]*/g, '')}, ${PINNED}`);
    resetTimer = window.setTimeout(() => finishReset(false), resetTimeoutMs);
    // Some engines apply the meta synchronously.
    const after = opts.getViewport();
    if (after && !zoomed(after)) finishReset(true);
  };

  const onViewportChange = () => {
    const vv = opts.getViewport();
    if (!vv) return;
    if (resetting) {
      if (!zoomed(vv)) finishReset(true);
      return;
    }
    if (!zoomed(vv)) {
      gaveUp = false;
      if (settleTimer !== null) window.clearTimeout(settleTimer);
      settleTimer = null;
      return;
    }
    if (gaveUp) return;
    if (settleTimer !== null) window.clearTimeout(settleTimer);
    settleTimer = window.setTimeout(startReset, settleMs);
  };

  const dispose = () => {
    if (settleTimer !== null) window.clearTimeout(settleTimer);
    if (resetTimer !== null) window.clearTimeout(resetTimer);
    settleTimer = null;
    resetTimer = null;
    restoreMeta();
    resetting = null;
  };

  return { onViewportChange, dispose };
}
