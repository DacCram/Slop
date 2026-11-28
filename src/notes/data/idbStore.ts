import type {
  CustomPageTemplate,
  NoteNotebook,
  NotePage,
  NoteSection,
  NotesDatabaseState,
  StoredBlobRecord,
} from './types';

const DB_NAME = 'slopnotes-idb-v1';
const DB_VERSION = 1;

const memoryFallback = {
  notebooks: new Map<string, NoteNotebook>(),
  sections: new Map<string, NoteSection>(),
  pages: new Map<string, NotePage>(),
  templates: new Map<string, CustomPageTemplate>(),
  blobs: new Map<string, StoredBlobRecord>(),
  settings: new Map<string, string>(),
  stats: new Map<string, number>(),
};

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openIdb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        for (const store of ['notebooks', 'sections', 'pages', 'templates', 'blobs', 'settings', 'stats']) {
          if (!db.objectStoreNames.contains(store)) {
            db.createObjectStore(store, { keyPath: 'id' });
          }
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onclose = () => {
          dbPromise = null;
        };
        db.onversionchange = () => {
          try {
            db.close();
          } catch {
            // ignore
          }
          dbPromise = null;
        };
        resolve(db);
      };
      req.onerror = () => {
        dbPromise = null;
        resolve(null);
      };
    } catch {
      dbPromise = null;
      resolve(null);
    }
  });
  return dbPromise;
}

function isRetriableIdbError(err: unknown): boolean {
  if (!err) return false;
  const name = err instanceof Error ? err.name : String((err as { name?: unknown }).name ?? '');
  const msg = err instanceof Error ? err.message : String(err);
  return (
    name === 'InvalidStateError' ||
    name === 'TransactionInactiveError' ||
    name === 'AbortError' ||
    /closing|closed|InvalidStateError|TransactionInactiveError/i.test(msg)
  );
}

async function withIdbRetry<T>(
  op: (db: IDBDatabase) => Promise<T>,
  fallback: () => T,
): Promise<T> {
  const db = await openIdb();
  if (!db) return fallback();
  try {
    return await op(db);
  } catch (err) {
    if (!isRetriableIdbError(err)) {
      throw err;
    }
    dbPromise = null;
    const reopened = await openIdb();
    if (!reopened) return fallback();
    return await op(reopened);
  }
}

async function idbGetAll<T>(storeName: string): Promise<T[]> {
  const fallback = (): T[] => {
    const map = (memoryFallback as Record<string, Map<string, unknown>>)[storeName];
    return map ? (Array.from(map.values()) as T[]) : [];
  };
  try {
    return await withIdbRetry(
      (db) =>
        new Promise<T[]>((resolve, reject) => {
          const tx = db.transaction(storeName, 'readonly');
          const store = tx.objectStore(storeName);
          const req = store.getAll();
          req.onsuccess = () => resolve((req.result as T[]) ?? []);
          req.onerror = () => reject(req.error ?? new Error('IDB getAll failed'));
        }),
      fallback,
    );
  } catch {
    return fallback();
  }
}

async function idbPut<T extends { id: string }>(storeName: string, record: T): Promise<void> {
  const fallback = () => {
    const map = (memoryFallback as Record<string, Map<string, unknown>>)[storeName];
    map?.set(record.id, record);
  };
  await withIdbRetry(
    (db) =>
      new Promise<void>((resolve, reject) => {
        const tx = db.transaction(storeName, 'readwrite');
        tx.objectStore(storeName).put(record);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error('IDB put failed'));
        tx.onabort = () => reject(tx.error ?? new Error('IDB put aborted'));
      }),
    fallback,
  );
}

async function idbGet<T>(storeName: string, id: string): Promise<T | null> {
  const fallback = (): T | null => {
    const map = (memoryFallback as Record<string, Map<string, unknown>>)[storeName];
    return (map?.get(id) as T) ?? null;
  };
  try {
    return await withIdbRetry(
      (db) =>
        new Promise<T | null>((resolve, reject) => {
          const tx = db.transaction(storeName, 'readonly');
          const req = tx.objectStore(storeName).get(id);
          req.onsuccess = () => resolve((req.result as T) ?? null);
          req.onerror = () => reject(req.error ?? new Error('IDB get failed'));
        }),
      fallback,
    );
  } catch {
    return fallback();
  }
}

export async function loadNotesDatabase(): Promise<NotesDatabaseState> {
  const [notebooks, sections, pages, templates, statsRows] = await Promise.all([
    idbGetAll<NoteNotebook>('notebooks'),
    idbGetAll<NoteSection>('sections'),
    idbGetAll<NotePage>('pages'),
    idbGetAll<CustomPageTemplate>('templates'),
    idbGetAll<{ id: string; count: number }>('stats'),
  ]);
  const stats: Record<string, number> = {};
  for (const row of statsRows) {
    stats[row.id] = row.count;
  }
  return { notebooks, sections, pages, templates, stats };
}

export async function saveNotebookRecord(nb: NoteNotebook): Promise<void> {
  await idbPut('notebooks', nb);
}

export async function saveSectionRecord(sec: NoteSection): Promise<void> {
  await idbPut('sections', sec);
}

const pendingPageWrites = new Map<string, NotePage>();
const activePageWriteLoops = new Map<string, Promise<void>>();

export async function savePageRecord(page: NotePage): Promise<void> {
  pendingPageWrites.set(page.id, page);
  const existingLoop = activePageWriteLoops.get(page.id);
  if (existingLoop) {
    return existingLoop;
  }
  const loop = (async () => {
    try {
      while (pendingPageWrites.has(page.id)) {
        const latest = pendingPageWrites.get(page.id)!;
        pendingPageWrites.delete(page.id);
        await idbPut('pages', latest);
      }
    } finally {
      activePageWriteLoops.delete(page.id);
    }
  })();
  activePageWriteLoops.set(page.id, loop);
  return loop;
}

export async function flushPendingPageSaves(): Promise<void> {
  const loops = Array.from(activePageWriteLoops.values());
  if (loops.length > 0) {
    await Promise.allSettled(loops);
  }
}

export async function saveTemplateRecord(tpl: CustomPageTemplate): Promise<void> {
  await idbPut('templates', tpl);
}

export async function saveStatDay(day: string, count: number): Promise<void> {
  await idbPut('stats', { id: day, count });
}

export async function loadSingleRecord<T>(
  storeName: 'notebooks' | 'sections' | 'pages' | 'templates',
  id: string,
): Promise<T | null> {
  return idbGet<T>(storeName, id);
}

export async function loadStatDay(day: string): Promise<number | null> {
  const row = await idbGet<{ id: string; count: number }>('stats', day);
  return row ? row.count : null;
}

const blobMemoryCache = new Map<string, StoredBlobRecord>();
const MAX_BLOB_MEMORY_CACHE = 10;

function cacheBlobInMemory(record: StoredBlobRecord): void {
  if (blobMemoryCache.has(record.id)) {
    blobMemoryCache.delete(record.id);
  }
  blobMemoryCache.set(record.id, record);
  while (blobMemoryCache.size > MAX_BLOB_MEMORY_CACHE) {
    const oldestKey = blobMemoryCache.keys().next().value;
    if (oldestKey !== undefined) blobMemoryCache.delete(oldestKey);
    else break;
  }
}

export async function saveBlobRecord(record: StoredBlobRecord): Promise<void> {
  cacheBlobInMemory(record);
  await idbPut('blobs', record);
  if (remoteBlobSaver) {
    try {
      remoteBlobSaver(record);
    } catch {
      // non-fatal background upload hook
    }
  }
}

let remoteBlobLoader: ((id: string) => Promise<StoredBlobRecord | null>) | null = null;
let remoteBlobSaver: ((record: StoredBlobRecord) => void) | null = null;

export function registerRemoteBlobLoader(
  fn: ((id: string) => Promise<StoredBlobRecord | null>) | null,
): void {
  remoteBlobLoader = fn;
}

export function registerRemoteBlobSaver(
  fn: ((record: StoredBlobRecord) => void) | null,
): void {
  remoteBlobSaver = fn;
}

export async function loadLocalBlobRecord(id: string): Promise<StoredBlobRecord | null> {
  const cached = blobMemoryCache.get(id);
  if (cached) {
    cacheBlobInMemory(cached);
    return cached;
  }
  const local = await idbGet<StoredBlobRecord>('blobs', id);
  if (local) cacheBlobInMemory(local);
  return local;
}

export async function loadBlobRecord(id: string): Promise<StoredBlobRecord | null> {
  const cached = blobMemoryCache.get(id);
  if (cached) {
    cacheBlobInMemory(cached);
    return cached;
  }
  const local = await idbGet<StoredBlobRecord>('blobs', id);
  if (local) {
    cacheBlobInMemory(local);
    return local;
  }
  if (remoteBlobLoader) {
    const remote = await remoteBlobLoader(id);
    if (remote) {
      cacheBlobInMemory(remote);
      await idbPut('blobs', remote);
      return remote;
    }
  }
  return null;
}

export function readNotesSetting(key: string): string | null {
  if (typeof localStorage !== 'undefined') {
    try {
      return localStorage.getItem(key);
    } catch {
      // ignore
    }
  }
  return memoryFallback.settings.get(key) ?? null;
}

export function writeNotesSetting(key: string, value: string | null): void {
  if (typeof localStorage !== 'undefined') {
    try {
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, value);
    } catch {
      // ignore
    }
  }
  if (value === null) memoryFallback.settings.delete(key);
  else memoryFallback.settings.set(key, value);
}

export function clearMemoryFallbackForTests(): void {
  pendingPageWrites.clear();
  memoryFallback.notebooks.clear();
  memoryFallback.sections.clear();
  memoryFallback.pages.clear();
  memoryFallback.templates.clear();
  memoryFallback.blobs.clear();
  memoryFallback.settings.clear();
  memoryFallback.stats.clear();
  blobMemoryCache.clear();
  pagePreviewMemoryCache.clear();
}

const pagePreviewMemoryCache = new Map<string, string>();
const PREVIEW_KEY_PREFIX = 'preview:v3:';

export function getCachedPagePreview(pageId: string): string | null {
  return pagePreviewMemoryCache.get(pageId) ?? null;
}

export async function loadPagePreview(pageId: string): Promise<string | null> {
  const cached = pagePreviewMemoryCache.get(pageId);
  if (cached) return cached;
  const row = await idbGet<{ id: string; value: string }>(
    'settings',
    `${PREVIEW_KEY_PREFIX}${pageId}`,
  );
  if (row?.value) {
    pagePreviewMemoryCache.set(pageId, row.value);
    return row.value;
  }
  return null;
}

export async function savePagePreview(pageId: string, dataUrl: string): Promise<void> {
  pagePreviewMemoryCache.set(pageId, dataUrl);
  await idbPut('settings', { id: `${PREVIEW_KEY_PREFIX}${pageId}`, value: dataUrl });
  if (typeof window !== 'undefined') {
    try {
      window.dispatchEvent(
        new CustomEvent('slopnotes:preview-updated', { detail: { pageId } }),
      );
    } catch {
      /* ignore */
    }
  }
}

export async function deletePagePreview(pageId: string): Promise<void> {
  pagePreviewMemoryCache.delete(pageId);
  const key = `${PREVIEW_KEY_PREFIX}${pageId}`;
  memoryFallback.settings.delete(key);
  try {
    await withIdbRetry(
      (db) =>
        new Promise<void>((resolve, reject) => {
          const tx = db.transaction('settings', 'readwrite');
          tx.objectStore('settings').delete(key);
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error ?? new Error('IDB delete failed'));
          tx.onabort = () => reject(tx.error ?? new Error('IDB delete aborted'));
        }),
      () => undefined,
    );
  } catch {
    // non-fatal
  }
}

const LAST_VIEWED_MAP_KEY = 'slopnotes.lastViewedMap';
const NB_LAST_PAGE_PREFIX = 'slopnotes.nbLastPage.';
const VP_STORAGE_PREFIX = 'slopnotes.vp.';

export interface StoredPageViewport {
  tx: number;
  ty: number;
  scale: number;
  worldX?: number;
  worldY?: number;
  updatedAt?: number;
}

export function readLastViewedMap(): Record<string, number> {
  const raw = readNotesSetting(LAST_VIEWED_MAP_KEY);
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') return parsed as Record<string, number>;
  } catch {
    /* ignore */
  }
  return {};
}

export function recordPageViewed(pageId: string, atMs: number = Date.now()): number {
  const map = readLastViewedMap();
  map[pageId] = atMs;
  writeNotesSetting(LAST_VIEWED_MAP_KEY, JSON.stringify(map));
  return atMs;
}

export function getNotebookLastPageId(notebookId: string): string | null {
  return readNotesSetting(`${NB_LAST_PAGE_PREFIX}${notebookId}`);
}

export function setNotebookLastPageId(notebookId: string, pageId: string | null): void {
  writeNotesSetting(`${NB_LAST_PAGE_PREFIX}${notebookId}`, pageId);
}

export function readPageViewport(pageId: string): StoredPageViewport | null {
  const raw = readNotesSetting(`${VP_STORAGE_PREFIX}${pageId}`);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<StoredPageViewport>;
    if (
      typeof parsed.tx === 'number' &&
      Number.isFinite(parsed.tx) &&
      typeof parsed.ty === 'number' &&
      Number.isFinite(parsed.ty) &&
      typeof parsed.scale === 'number' &&
      Number.isFinite(parsed.scale)
    ) {
      const result: StoredPageViewport = {
        tx: parsed.tx,
        ty: parsed.ty,
        scale: Math.min(3.0, Math.max(0.5, parsed.scale)),
        worldX: typeof parsed.worldX === 'number' ? parsed.worldX : undefined,
        worldY: typeof parsed.worldY === 'number' ? parsed.worldY : undefined,
      };
      if (typeof parsed.updatedAt === 'number' && Number.isFinite(parsed.updatedAt)) {
        result.updatedAt = parsed.updatedAt;
      }
      return result;
    }
  } catch {
    /* ignore */
  }
  return null;
}

export function writePageViewport(pageId: string, vp: StoredPageViewport): void {
  writeNotesSetting(`${VP_STORAGE_PREFIX}${pageId}`, JSON.stringify(vp));
}

async function idbClearStore(storeName: string): Promise<void> {
  const map = (memoryFallback as Record<string, Map<string, unknown>>)[storeName];
  map?.clear();
  try {
    await withIdbRetry(
      (db) =>
        new Promise<void>((resolve, reject) => {
          const tx = db.transaction(storeName, 'readwrite');
          tx.objectStore(storeName).clear();
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error ?? new Error('IDB clear failed'));
          tx.onabort = () => reject(tx.error ?? new Error('IDB clear aborted'));
        }),
      () => undefined,
    );
  } catch {
    // non-fatal
  }
}

export async function clearAllNotesStores(): Promise<void> {
  await Promise.all([
    idbClearStore('notebooks'),
    idbClearStore('sections'),
    idbClearStore('pages'),
    idbClearStore('templates'),
    idbClearStore('blobs'),
    idbClearStore('stats'),
  ]);
}
