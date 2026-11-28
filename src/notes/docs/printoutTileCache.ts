export type CachedTileSource = ImageBitmap | HTMLCanvasElement;

export interface CachedTileEntry {
  key: string;
  cacheKey: string;
  pageIndex: number;
  source: CachedTileSource;
  width: number;
  height: number;
  byteSize: number;
  lastUsedAt: number;
}

export const PRINTOUT_TILE_SIZE = 512;

function isTouchCoarseDevice(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return (
      window.matchMedia?.('(pointer: coarse)').matches ||
      (typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0)
    );
  } catch {
    return false;
  }
}

export function getDefaultTileCacheBudgetBytes(): number {
  return isTouchCoarseDevice() ? 48 * 1024 * 1024 : 96 * 1024 * 1024;
}

function disposeTileSource(source: CachedTileSource): void {
  try {
    if (typeof ImageBitmap !== 'undefined' && source instanceof ImageBitmap) {
      source.close();
      return;
    }
    if ('close' in source && typeof (source as { close?: () => void }).close === 'function') {
      (source as { close: () => void }).close();
      return;
    }
    if ('width' in source && 'height' in source) {
      (source as HTMLCanvasElement).width = 0;
      (source as HTMLCanvasElement).height = 0;
    }
  } catch {
    // ignore cleanup errors
  }
}

function parseMetaFromKey(key: string): { cacheKey: string; pageIndex: number } {
  const idx = key.indexOf(':p');
  if (idx < 0) return { cacheKey: key, pageIndex: 0 };
  const cacheKey = key.slice(0, idx);
  const rest = key.slice(idx + 2);
  const colonIdx = rest.indexOf(':');
  const pageNum = Number.parseInt(colonIdx >= 0 ? rest.slice(0, colonIdx) : rest, 10);
  return { cacheKey, pageIndex: Number.isFinite(pageNum) ? pageNum : 0 };
}

export class PrintoutTileCache {
  private entries = new Map<string, CachedTileEntry>();
  private totalBytes = 0;
  private budgetBytes: number;
  private seq = 0;

  constructor(budgetBytes = getDefaultTileCacheBudgetBytes()) {
    this.budgetBytes = budgetBytes;
  }

  setBudgetBytes(budgetBytes: number): void {
    this.budgetBytes = Math.max(1024 * 1024, budgetBytes);
    this.evictToBudget();
  }

  getTile(key: string): CachedTileEntry | null {
    const entry = this.entries.get(key);
    if (!entry) return null;
    // Refresh LRU order
    this.entries.delete(key);
    entry.lastUsedAt = ++this.seq;
    this.entries.set(key, entry);
    return entry;
  }

  hasTile(key: string): boolean {
    return this.entries.has(key);
  }

  setTile(key: string, source: CachedTileSource, width: number, height: number): CachedTileEntry {
    const existing = this.entries.get(key);
    if (existing) {
      this.totalBytes = Math.max(0, this.totalBytes - existing.byteSize);
      if (existing.source !== source) {
        disposeTileSource(existing.source);
      }
      this.entries.delete(key);
    }

    const byteSize = Math.max(4, Math.round(width) * Math.round(height) * 4);
    const meta = parseMetaFromKey(key);
    const entry: CachedTileEntry = {
      key,
      cacheKey: meta.cacheKey,
      pageIndex: meta.pageIndex,
      source,
      width,
      height,
      byteSize,
      lastUsedAt: ++this.seq,
    };
    this.entries.set(key, entry);
    this.totalBytes += byteSize;
    this.evictToBudget();
    return entry;
  }

  evictDocument(cacheKey: string): void {
    for (const [key, entry] of this.entries.entries()) {
      if (entry.cacheKey === cacheKey) {
        this.entries.delete(key);
        this.totalBytes = Math.max(0, this.totalBytes - entry.byteSize);
        disposeTileSource(entry.source);
      }
    }
  }

  evictPagesOutside(cacheKey: string, minPageIndex: number, maxPageIndex: number): void {
    for (const [key, entry] of this.entries.entries()) {
      if (
        entry.cacheKey === cacheKey &&
        (entry.pageIndex < minPageIndex || entry.pageIndex > maxPageIndex)
      ) {
        this.entries.delete(key);
        this.totalBytes = Math.max(0, this.totalBytes - entry.byteSize);
        disposeTileSource(entry.source);
      }
    }
  }

  clear(): void {
    for (const entry of this.entries.values()) {
      disposeTileSource(entry.source);
    }
    this.entries.clear();
    this.totalBytes = 0;
  }

  getStats(): { count: number; totalBytes: number; budgetBytes: number } {
    return {
      count: this.entries.size,
      totalBytes: this.totalBytes,
      budgetBytes: this.budgetBytes,
    };
  }

  private evictToBudget(): void {
    while (this.totalBytes > this.budgetBytes && this.entries.size > 1) {
      const oldest = this.entries.entries().next();
      if (oldest.done) break;
      const [key, entry] = oldest.value;
      this.entries.delete(key);
      this.totalBytes = Math.max(0, this.totalBytes - entry.byteSize);
      disposeTileSource(entry.source);
    }
  }
}

export const printoutTileCache = new PrintoutTileCache();

export type TileRenderPriority = 'visible' | 'preload';

interface QueuedRenderJob {
  key: string;
  priority: TileRenderPriority;
  signal?: AbortSignal;
  task: () => Promise<void>;
  resolve: () => void;
  reject: (err: unknown) => void;
}

const visibleQueue: QueuedRenderJob[] = [];
const preloadQueue: QueuedRenderJob[] = [];
const activeJobKeys = new Set<string>();
let activeVisibleCount = 0;
let activePreloadCount = 0;
let preloadTimerId: number | null = null;
const MAX_VISIBLE_CONCURRENCY = 2;

function scheduleQueuePump(): void {
  while (activeVisibleCount < MAX_VISIBLE_CONCURRENCY && visibleQueue.length > 0) {
    const job = visibleQueue.shift()!;
    if (job.signal?.aborted) {
      job.resolve();
      continue;
    }
    activeVisibleCount++;
    activeJobKeys.add(job.key);
    void job
      .task()
      .then(() => job.resolve())
      .catch((err) => job.reject(err))
      .finally(() => {
        activeVisibleCount = Math.max(0, activeVisibleCount - 1);
        activeJobKeys.delete(job.key);
        scheduleQueuePump();
      });
  }

  // Only run nearby preload tasks when zero visible jobs are pending/active
  if (
    activeVisibleCount === 0 &&
    visibleQueue.length === 0 &&
    activePreloadCount === 0 &&
    preloadQueue.length > 0 &&
    preloadTimerId === null
  ) {
    const runPreload = () => {
      preloadTimerId = null;
      if (activeVisibleCount > 0 || visibleQueue.length > 0 || activePreloadCount > 0) {
        return;
      }
      const job = preloadQueue.shift();
      if (!job) return;
      if (job.signal?.aborted) {
        job.resolve();
        scheduleQueuePump();
        return;
      }
      activePreloadCount++;
      activeJobKeys.add(job.key);
      void job
        .task()
        .then(() => job.resolve())
        .catch(() => job.resolve())
        .finally(() => {
          activePreloadCount = Math.max(0, activePreloadCount - 1);
          activeJobKeys.delete(job.key);
          scheduleQueuePump();
        });
    };

    if (typeof window !== 'undefined') {
      const ric = (
        window as Window & {
          requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
        }
      ).requestIdleCallback;
      if (typeof ric === 'function') {
        preloadTimerId = ric(runPreload, { timeout: 120 });
      } else {
        preloadTimerId = window.setTimeout(runPreload, 24);
      }
    } else {
      preloadTimerId = setTimeout(runPreload, 0) as unknown as number;
    }
  }
}

export function enqueueTileRender(opts: {
  key: string;
  priority: TileRenderPriority;
  signal?: AbortSignal;
  task: () => Promise<void>;
}): Promise<void> {
  if (opts.signal?.aborted) return Promise.resolve();
  if (activeJobKeys.has(opts.key)) return Promise.resolve();

  // Promote existing preload job if now visible
  if (opts.priority === 'visible') {
    const idx = preloadQueue.findIndex((j) => j.key === opts.key);
    if (idx >= 0) {
      const [promoted] = preloadQueue.splice(idx, 1);
      promoted.priority = 'visible';
      promoted.signal = opts.signal;
      visibleQueue.push(promoted);
      scheduleQueuePump();
      return Promise.resolve();
    }
  } else {
    if (
      visibleQueue.some((j) => j.key === opts.key) ||
      preloadQueue.some((j) => j.key === opts.key)
    ) {
      return Promise.resolve();
    }
  }

  return new Promise<void>((resolve, reject) => {
    const job: QueuedRenderJob = {
      key: opts.key,
      priority: opts.priority,
      signal: opts.signal,
      task: opts.task,
      resolve,
      reject,
    };
    if (opts.priority === 'visible') {
      visibleQueue.push(job);
    } else {
      preloadQueue.push(job);
    }
    scheduleQueuePump();
  });
}

export function clearTileRenderQueues(): void {
  while (visibleQueue.length > 0) {
    visibleQueue.shift()?.resolve();
  }
  while (preloadQueue.length > 0) {
    preloadQueue.shift()?.resolve();
  }
}
