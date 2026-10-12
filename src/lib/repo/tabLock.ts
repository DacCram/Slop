/**
 * src/lib/repo/tabLock.ts
 * Single-writer guarantee across tabs using the Web Locks API.
 *
 * The first tab to ask holds the exclusive "recall-writer" lock for as long as it lives (released
 * automatically by the browser when the tab closes or crashes). Any other tab is READ-ONLY and queues
 * for the lock; when it is granted it is promoted to writer (the caller re-hydrates first so a stale
 * cache can never overwrite newer data).
 */

export const WRITER_LOCK_NAME = 'recall-writer';

/** Subset of `navigator.locks` that we rely on. */
export interface LockManagerLike {
  request(name: string, callback: (lock: unknown) => unknown): Promise<unknown>;
  request(name: string, options: { ifAvailable?: boolean; mode?: 'exclusive' | 'shared' }, callback: (lock: unknown) => unknown): Promise<unknown>;
}

export interface WriterLock {
  /** True when this tab holds the lock right now. */
  readonly isWriter: boolean;
  /** Called (once) when a previously read-only tab is granted the lock. */
  onPromoted(cb: () => void): void;
  release(): void;
}

export function defaultLocks(): LockManagerLike | null {
  const nav = (globalThis as { navigator?: { locks?: LockManagerLike } }).navigator;
  return nav?.locks ?? null;
}

export async function acquireWriterLock(locks: LockManagerLike | null): Promise<WriterLock> {
  // No Web Locks (very old browsers): best effort, behave as the writer.
  if (!locks) return { isWriter: true, onPromoted() {}, release() {} };

  let released = false;
  let isWriter = false;
  let promotedCb: (() => void) | null = null;
  let releaseHeld: () => void = () => {};
  const held = new Promise<void>((r) => (releaseHeld = r));

  const decided = new Promise<boolean>((resolve) => {
    void locks
      .request(WRITER_LOCK_NAME, { ifAvailable: true }, async (lock) => {
        if (!lock) {
          resolve(false);
          return;
        }
        isWriter = true;
        resolve(true);
        await held;
      })
      .catch(() => resolve(false));
  });

  if (!(await decided)) {
    // Queue behind the current writer; promoted when it goes away.
    void locks
      .request(WRITER_LOCK_NAME, async () => {
        if (released) return;
        isWriter = true;
        promotedCb?.();
        await held;
      })
      .catch(() => {});
  }

  return {
    get isWriter() {
      return isWriter;
    },
    onPromoted(cb) {
      promotedCb = cb;
      if (isWriter && !released) {
        /* already writer from the start: nothing to promote */
      }
    },
    release() {
      released = true;
      isWriter = false;
      releaseHeld();
    },
  };
}
