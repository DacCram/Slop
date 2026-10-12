/** Test helpers for the IndexedDB layer: isolated fake IndexedDB, fake Web Locks, fault injection. */
import { IDBFactory } from 'fake-indexeddb';
import { openIdbBackend } from '../../src/lib/repo/idb/backend';
import type { DbOp, DbSnapshot, DurableBackend } from '../../src/lib/repo/idb/schema';
import type { LockManagerLike } from '../../src/lib/repo/tabLock';

export const newFactory = (): IDBFactory => new IDBFactory();

export async function openFresh(factory: IDBFactory = newFactory()) {
  const backend = await openIdbBackend(factory);
  return { factory, backend };
}

export async function waitFor(cond: () => boolean | Promise<boolean>, timeoutMs = 4000): Promise<void> {
  const start = Date.now();
  while (!(await cond())) {
    if (Date.now() - start > timeoutMs) throw new Error('waitFor timed out');
    await new Promise((r) => setTimeout(r, 2));
  }
}

/** Wraps a backend so tests can make writes/reads fail on demand. */
export interface FaultyBackend extends DurableBackend {
  failApply: null | (() => Error);
  failLoad: null | (() => Error);
  applied: DbOp[][];
  inner: DurableBackend;
}
export function faulty(inner: DurableBackend): FaultyBackend {
  const f: FaultyBackend = {
    inner,
    failApply: null,
    failLoad: null,
    applied: [],
    async loadAll(): Promise<DbSnapshot> {
      if (f.failLoad) throw f.failLoad();
      return inner.loadAll();
    },
    async apply(ops: DbOp[]) {
      if (f.failApply) throw f.failApply();
      await inner.apply(ops);
      f.applied.push(ops);
    },
    close: () => inner.close(),
  };
  return f;
}

export const quotaError = () => new DOMException('The quota has been exceeded.', 'QuotaExceededError');
export const unavailableError = () => new DOMException('The database connection is closing.', 'InvalidStateError');

/** Minimal exclusive Web Locks implementation (ifAvailable + queued requests). */
export function fakeLocks(): LockManagerLike & { heldNames(): string[] } {
  const held = new Set<string>();
  const waiters = new Map<string, Array<() => void>>();
  const run = async (name: string, cb: (lock: unknown) => unknown) => {
    held.add(name);
    try {
      return await cb({ name });
    } finally {
      held.delete(name);
      const next = waiters.get(name)?.shift();
      if (next) next();
    }
  };
  return {
    heldNames: () => [...held],
    request(name: string, a: unknown, b?: unknown): Promise<unknown> {
      const opts = (typeof a === 'object' && a !== null ? a : {}) as { ifAvailable?: boolean };
      const cb = (typeof a === 'function' ? a : b) as (lock: unknown) => unknown;
      if (!held.has(name)) return run(name, cb);
      if (opts.ifAvailable) return Promise.resolve(cb(null));
      return new Promise((resolve, reject) => {
        const q = waiters.get(name) ?? [];
        q.push(() => run(name, cb).then(resolve, reject));
        waiters.set(name, q);
      });
    },
  };
}

/** Fake lifecycle targets (window / document) so flush-on-hide can be driven from tests. */
export function fakeLifecycle() {
  const listeners: Record<string, Set<() => void>> = {};
  const target = {
    visibilityState: 'visible' as 'visible' | 'hidden',
    addEventListener(type: string, fn: () => void) {
      (listeners[type] ??= new Set()).add(fn);
    },
    removeEventListener(type: string, fn: () => void) {
      listeners[type]?.delete(fn);
    },
    fire(type: string) {
      listeners[type]?.forEach((fn) => fn());
    },
    count: (type: string) => listeners[type]?.size ?? 0,
  };
  return target;
}
