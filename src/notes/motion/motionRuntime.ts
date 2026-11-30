/**
 * Small, global, passive helpers that drive the CSS motion system:
 *
 * - Tap replay: touch and Pencil have no hover, so a tap on any button marks it with
 *   `data-sn-play` for one animation cycle and its icon acts out its job (see iconMotion.css).
 * - Glass sheen: on hover-capable devices, glass cards (`.sn-folio`, `.lg-vessel`,
 *   `[data-sn-sheen]`) get `--sn-mx/--sn-my` (highlight position) and `--sn-rx/--sn-ry`
 *   (a tilt of at most ~3 degrees) from the pointer, so light moves across the glass.
 *
 * Both listeners are passive and never call preventDefault, so inking is unaffected.
 */

const PLAY_MS = 900;
const INTERACTIVE = "button, a, [role='tab'], [role='menuitem'], [role='option']";
const SHEEN = ".sn-folio, .lg-vessel, [data-sn-sheen]";

let installed = false;

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

export function installMotionRuntime(): void {
  if (installed || typeof document === 'undefined') return;
  installed = true;

  const playTimers = new WeakMap<Element, number>();
  document.addEventListener(
    'pointerdown',
    (e) => {
      if (e.pointerType === 'mouse' || prefersReducedMotion()) return;
      const target = e.target instanceof Element ? e.target.closest(INTERACTIVE) : null;
      if (!target || !target.querySelector('svg.lucide')) return;
      if (target.hasAttribute('data-sn-play')) {
        target.removeAttribute('data-sn-play');
        // Restart the CSS animation on a second tap.
        void (target as HTMLElement).offsetWidth;
      }
      target.setAttribute('data-sn-play', '');
      const prev = playTimers.get(target);
      if (prev) window.clearTimeout(prev);
      playTimers.set(
        target,
        window.setTimeout(() => target.removeAttribute('data-sn-play'), PLAY_MS),
      );
    },
    { capture: true, passive: true },
  );

  if (!window.matchMedia?.('(hover: hover) and (pointer: fine)').matches) return;

  let current: HTMLElement | null = null;
  let raf = 0;
  let lastEvent: PointerEvent | null = null;

  const reset = (el: HTMLElement) => {
    el.style.removeProperty('--sn-mx');
    el.style.removeProperty('--sn-my');
    el.style.removeProperty('--sn-rx');
    el.style.removeProperty('--sn-ry');
    el.removeAttribute('data-sn-lit');
  };

  const apply = () => {
    raf = 0;
    const e = lastEvent;
    if (!e) return;
    const el = e.target instanceof Element ? (e.target.closest(SHEEN) as HTMLElement | null) : null;
    if (current && current !== el) reset(current);
    current = el;
    if (!el || prefersReducedMotion()) return;
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return;
    const px = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    const py = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
    el.style.setProperty('--sn-mx', `${(px * 100).toFixed(1)}%`);
    el.style.setProperty('--sn-my', `${(py * 100).toFixed(1)}%`);
    // Larger cards tilt less, so a wide hero card never looks like it is swinging.
    const tilt = Math.max(1.2, Math.min(3, 600 / Math.max(r.width, r.height)));
    el.style.setProperty('--sn-rx', `${((0.5 - py) * tilt).toFixed(2)}deg`);
    el.style.setProperty('--sn-ry', `${((px - 0.5) * tilt).toFixed(2)}deg`);
    el.setAttribute('data-sn-lit', '');
  };

  document.addEventListener(
    'pointermove',
    (e) => {
      if (e.pointerType !== 'mouse') return;
      lastEvent = e;
      if (!raf) raf = window.requestAnimationFrame(apply);
    },
    { passive: true },
  );
  document.addEventListener(
    'pointerleave',
    () => {
      if (current) reset(current);
      current = null;
    },
    { passive: true },
  );
}
