export function uid(): string {
  const c = globalThis.crypto as Crypto | undefined;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}-${Math.random()
    .toString(36)
    .slice(2, 10)}`;
}

/** Deterministic PRNG so shuffles are stable across re-renders. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffle<T>(items: readonly T[], rand: () => number = Math.random): T[] {
  const a = items.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

export function cx(...classes: Array<string | false | null | undefined>): string {
  return classes.filter(Boolean).join(' ');
}

/**
 * Returns true when a wheel event originates inside a scrollable container
 * (e.g., long card content or journal table) that has overflow in the scroll axis,
 * so card-flip / carousel wheel handlers yield to normal content scrolling.
 */
export function shouldYieldWheelToScrollableAncestor(
  target: EventTarget | null,
  deltaX: number,
  deltaY: number,
  boundaryEl?: EventTarget | null,
): boolean {
  let el = target instanceof HTMLElement ? target : null;
  const boundary = boundaryEl instanceof HTMLElement ? boundaryEl : null;
  const isVertical = Math.abs(deltaY) >= Math.abs(deltaX);

  while (el && el !== boundary) {
    const tag = el.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
      return true;
    }
    const style = typeof window !== 'undefined' ? window.getComputedStyle(el) : null;
    if (style) {
      if (isVertical) {
        const oy = style.overflowY;
        if ((oy === 'auto' || oy === 'scroll' || oy === 'overlay') && el.scrollHeight > el.clientHeight + 2) {
          return true;
        }
      } else {
        const ox = style.overflowX;
        if ((ox === 'auto' || ox === 'scroll' || ox === 'overlay') && el.scrollWidth > el.clientWidth + 2) {
          return true;
        }
      }
    }
    el = el.parentElement;
  }
  return false;
}
