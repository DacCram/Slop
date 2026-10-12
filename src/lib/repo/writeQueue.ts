/**
 * src/lib/repo/writeQueue.ts
 * Durable write-behind queue.
 *
 *  - `enqueue` is synchronous and never waits on storage (render paths stay await-free).
 *  - Ops are coalesced per record (latest wins) so 100 edits to a card cost one write.
 *  - Nothing leaves the queue until its transaction has COMMITTED. Failed batches are put back (without
 *    overriding newer edits) and retried with exponential backoff, forever, until storage works again.
 *  - Failures are classified (quota / unavailable / unknown) and reported; the in-memory state is never touched.
 */
import { opKey, type DbOp } from './idb/schema';
import type { PersistErrorKind } from './types';

export interface QueueOptions {
  /** Debounce before an automatic flush after the latest enqueue. */
  flushDelayMs?: number;
  retry?: { baseMs: number; maxMs: number };
  /** Max ops per transaction. */
  batchSize?: number;
}

export interface QueueState {
  pending: number;
  saveError: boolean;
  errorKind?: PersistErrorKind;
}

export function classifyError(err: unknown): PersistErrorKind {
  const e = err as { name?: string; code?: number } | null;
  if (e && (e.name === 'QuotaExceededError' || e.code === 22 || e.name === 'NS_ERROR_DOM_QUOTA_REACHED')) return 'quota';
  if (e && (e.name === 'InvalidStateError' || e.name === 'StorageUnavailableError' || e.name === 'UnknownError' || e.name === 'AbortError' || e.name === 'TransactionInactiveError')) return 'unavailable';
  return 'unknown';
}

export class WriteQueue {
  private map = new Map<string, DbOp>();
  private flushing: Promise<boolean> | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private retryDelay: number;
  private disposed = false;
  private paused = false;
  private state: QueueState = { pending: 0, saveError: false };

  constructor(
    private readonly apply: (ops: DbOp[]) => Promise<void>,
    private readonly onChange: () => void,
    private readonly opts: Required<QueueOptions>,
  ) {
    this.retryDelay = opts.retry.baseMs;
  }

  static withDefaults(o: QueueOptions = {}): Required<QueueOptions> {
    return { flushDelayMs: o.flushDelayMs ?? 100, retry: o.retry ?? { baseMs: 500, maxMs: 30_000 }, batchSize: o.batchSize ?? 2000 };
  }

  getState(): QueueState {
    return { ...this.state, pending: this.map.size };
  }

  enqueue(ops: DbOp[]): void {
    if (this.disposed || this.paused) return;
    for (const op of ops) {
      const key = opKey(op);
      const prev = this.map.get(key);
      if (prev && prev.store === 'reviewLog') {
        // append-only: a queued 'add' stays an 'add' (carrying the newest content, e.g. a void marker)
        if (prev.kind === 'add' && op.store === 'reviewLog' && op.kind === 'put') {
          this.map.set(key, { store: 'reviewLog', kind: 'add', record: op.record });
          continue;
        }
        if (op.kind === 'add') continue; // duplicate add of the same id: keep the first
      }
      this.map.set(key, op);
    }
    this.state.pending = this.map.size;
    this.schedule(this.opts.flushDelayMs);
    this.onChange();
  }

  /** Stop accepting and flushing writes (e.g. tab lost the writer lock). Pending ops are kept. */
  pause(): void {
    this.paused = true;
    this.clearTimers();
  }
  resume(): void {
    this.paused = false;
    if (this.map.size) this.schedule(0);
  }
  /** Drop everything queued (used when this tab must not write what it holds). */
  discard(): void {
    this.map.clear();
    this.state = { pending: 0, saveError: false };
    this.clearTimers();
  }

  private clearTimers() {
    if (this.timer) clearTimeout(this.timer);
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.timer = this.retryTimer = null;
  }

  private schedule(ms: number) {
    if (this.disposed || this.paused) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.flush();
    }, ms);
  }

  /** Write everything queued now. Resolves true when the queue is empty and the last write succeeded. */
  flush(): Promise<boolean> {
    if (this.paused) return Promise.resolve(this.map.size === 0);
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    if (this.flushing) {
      // chain: another round after the in-flight one so late enqueues are not stranded
      return this.flushing.then(() => this.flush());
    }
    this.flushing = this.run().finally(() => {
      this.flushing = null;
    });
    return this.flushing;
  }

  private async run(): Promise<boolean> {
    while (this.map.size > 0 && !this.disposed && !this.paused) {
      const entries = Array.from(this.map.entries());
      const batch = entries.slice(0, this.opts.batchSize);
      for (const [k] of batch) this.map.delete(k);
      try {
        await this.apply(batch.map(([, op]) => op));
        this.retryDelay = this.opts.retry.baseMs;
        if (this.state.saveError) {
          this.state = { pending: this.map.size, saveError: false };
        }
        this.onChange();
      } catch (err) {
        // put back without clobbering anything enqueued while we were writing
        for (const [k, op] of batch) if (!this.map.has(k)) this.map.set(k, op);
        this.state = { pending: this.map.size, saveError: true, errorKind: classifyError(err) };
        this.onChange();
        if (!this.disposed && !this.paused) {
          if (this.retryTimer) clearTimeout(this.retryTimer);
          const delay = this.retryDelay;
          this.retryDelay = Math.min(this.opts.retry.maxMs, this.retryDelay * 2);
          this.retryTimer = setTimeout(() => {
            this.retryTimer = null;
            void this.flush();
          }, delay);
        }
        return false;
      }
    }
    this.state.pending = this.map.size;
    return this.map.size === 0 && !this.state.saveError;
  }

  dispose(): void {
    this.disposed = true;
    this.clearTimers();
  }
}
