/**
 * Test harness: mounts the real <StoreProvider> in jsdom and exposes the live store API.
 * Used by the Part 1 characterisation tests and re-used unchanged after the repository refactor,
 * which is what proves the refactor is behaviour-identical.
 */
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { StoreProvider, useStore } from '../../src/store/StoreContext';
import { setRepository } from '../../src/lib/repo';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

export type StoreApiLike = ReturnType<typeof useStore>;

export interface StoreHarness {
  /** Always the most recently rendered store API. */
  readonly store: StoreApiLike;
  /** Run mutations inside act() so React flushes state. */
  run<T>(fn: (store: StoreApiLike) => T): T;
  unmount(): void;
}

export function mountStore(): StoreHarness {
  setRepository(null); // every mount starts from a fresh repository (re-reads storage)
  let latest: StoreApiLike | null = null;
  const Probe = () => {
    latest = useStore();
    return null;
  };
  const container = document.createElement('div');
  const root: Root = createRoot(container);
  act(() => {
    root.render(createElement(StoreProvider, null, createElement(Probe)));
  });
  return {
    get store() {
      if (!latest) throw new Error('store not mounted');
      return latest;
    },
    run<T>(fn: (store: StoreApiLike) => T): T {
      let out!: T;
      act(() => {
        out = fn(latest as StoreApiLike);
      });
      return out;
    },
    unmount() {
      act(() => root.unmount());
    },
  };
}

/** Advance the debounce timer (requires vi.useFakeTimers()). */
export function advance(ms: number, vi: { advanceTimersByTime(ms: number): unknown }): void {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}
