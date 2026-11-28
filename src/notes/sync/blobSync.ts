import { readNotesSetting, writeNotesSetting } from '../data/idbStore';
import type { NotePage, StoredBlobRecord } from '../data/types';
import { getNotesApiEndpoint } from './endpoint';

export const SETTING_NOTES_PENDING_BLOBS = 'slopnotes.sync.pending_blobs';
export const SETTING_NOTES_UPLOADED_BLOBS = 'slopnotes.sync.uploaded_blobs';
const MAX_BLOB_SYNC_BYTES = 20 * 1024 * 1024;
const MAX_PERSISTED_UPLOADED_BLOBS = 4000;

let currentAuthToken: string | null = null;
const inFlightDownloads = new Map<string, Promise<StoredBlobRecord | null>>();
let uploadedBlobIds: Set<string> | null = null;

function ensureUploadedBlobIds(): Set<string> {
  if (uploadedBlobIds) return uploadedBlobIds;
  const set = new Set<string>();
  const raw = readNotesSetting(SETTING_NOTES_UPLOADED_BLOBS);
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        for (const id of parsed) {
          if (typeof id === 'string' && id) set.add(id);
        }
      }
    } catch {
      // ignore corrupt cache
    }
  }
  uploadedBlobIds = set;
  return set;
}

function markBlobUploaded(blobId: string): void {
  const set = ensureUploadedBlobIds();
  if (set.has(blobId)) return;
  set.add(blobId);
  const arr = Array.from(set);
  const trimmed =
    arr.length > MAX_PERSISTED_UPLOADED_BLOBS
      ? arr.slice(arr.length - MAX_PERSISTED_UPLOADED_BLOBS)
      : arr;
  writeNotesSetting(SETTING_NOTES_UPLOADED_BLOBS, JSON.stringify(trimmed));
}

export function resetUploadedBlobCache(): void {
  uploadedBlobIds = new Set<string>();
  writeNotesSetting(SETTING_NOTES_UPLOADED_BLOBS, null);
}

export function setRemoteBlobAuthToken(token: string | null): void {
  currentAuthToken = token;
}

function loadPendingBlobIds(): string[] {
  const raw = readNotesSetting(SETTING_NOTES_PENDING_BLOBS);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function savePendingBlobIds(ids: string[]): void {
  writeNotesSetting(
    SETTING_NOTES_PENDING_BLOBS,
    ids.length > 0 ? JSON.stringify(Array.from(new Set(ids))) : null,
  );
}

export function enqueuePendingBlobUpload(blobId: string): void {
  const list = loadPendingBlobIds();
  if (!list.includes(blobId)) {
    list.push(blobId);
    savePendingBlobIds(list);
  }
}

function dequeuePendingBlobUpload(blobId: string): void {
  const list = loadPendingBlobIds();
  if (list.includes(blobId)) {
    savePendingBlobIds(list.filter((id) => id !== blobId));
  }
}

export async function uploadNotesBlobToCloud(
  record: StoredBlobRecord,
  authToken: string | null = currentAuthToken,
  fetchFn: typeof fetch = (...args) => globalThis.fetch(...args),
): Promise<boolean> {
  if (!authToken) {
    enqueuePendingBlobUpload(record.id);
    return false;
  }
  if (record.bytes.byteLength > MAX_BLOB_SYNC_BYTES) {
    dequeuePendingBlobUpload(record.id);
    return false;
  }
  if (ensureUploadedBlobIds().has(record.id)) {
    dequeuePendingBlobUpload(record.id);
    return true;
  }

  const url = getNotesApiEndpoint(`/api/blobs/${encodeURIComponent(record.id)}`);
  try {
    const headRes = await fetchFn(url, {
      method: 'HEAD',
      headers: { Authorization: `Bearer ${authToken}` },
    });
    if (headRes.ok) {
      markBlobUploaded(record.id);
      dequeuePendingBlobUpload(record.id);
      return true;
    }

    const putRes = await fetchFn(url, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${authToken}`,
        'Content-Type': record.mimeType || 'application/octet-stream',
        'X-Blob-Name': encodeURIComponent(record.name || record.id),
      },
      body: record.bytes,
    });
    if (putRes.ok) {
      markBlobUploaded(record.id);
      dequeuePendingBlobUpload(record.id);
      return true;
    }
    enqueuePendingBlobUpload(record.id);
    return false;
  } catch {
    enqueuePendingBlobUpload(record.id);
    return false;
  }
}

export async function downloadNotesBlobFromCloud(
  blobId: string,
  authToken: string | null = currentAuthToken,
  fetchFn: typeof fetch = (...args) => globalThis.fetch(...args),
): Promise<StoredBlobRecord | null> {
  if (!authToken) return null;
  const existing = inFlightDownloads.get(blobId);
  if (existing) return existing;

  const task = (async (): Promise<StoredBlobRecord | null> => {
    try {
      const res = await fetchFn(
        getNotesApiEndpoint(`/api/blobs/${encodeURIComponent(blobId)}`),
        {
          method: 'GET',
          headers: { Authorization: `Bearer ${authToken}` },
        },
      );
      if (!res.ok) return null;
      const bytes = await res.arrayBuffer();
      const rawName = res.headers.get('X-Blob-Name') || blobId;
      let name = rawName;
      try {
        name = decodeURIComponent(rawName);
      } catch {
        // keep raw
      }
      const mimeType = res.headers.get('Content-Type') || 'application/octet-stream';
      markBlobUploaded(blobId);
      dequeuePendingBlobUpload(blobId);
      return {
        id: blobId,
        name,
        mimeType,
        bytes,
        createdAt: Date.now(),
      };
    } catch {
      return null;
    } finally {
      inFlightDownloads.delete(blobId);
    }
  })();

  inFlightDownloads.set(blobId, task);
  return task;
}

export function collectReferencedBlobIds(pages: NotePage[]): string[] {
  const ids = new Set<string>();
  for (const page of pages) {
    if (page.deleted) continue;
    for (const pr of page.printouts ?? []) {
      if (pr.blobId) ids.add(pr.blobId);
      if (pr.canonicalPdfBlobId) ids.add(pr.canonicalPdfBlobId);
      if (pr.sourceOneNoteBlobId) ids.add(pr.sourceOneNoteBlobId);
      if (pr.lockedAnnotationPdfBlobId) ids.add(pr.lockedAnnotationPdfBlobId);
      for (const tf of pr.pageTransforms ?? []) {
        if (tf.lockedAnnotationBlobId) ids.add(tf.lockedAnnotationBlobId);
      }
    }
    for (const img of page.images ?? []) {
      if (img.blobId) ids.add(img.blobId);
    }
    for (const clip of page.audioClips ?? []) {
      if (clip.blobId) ids.add(clip.blobId);
    }
  }
  return Array.from(ids);
}

let isFlushingBlobs = false;

export async function flushPendingNotesBlobUploads(
  pages: NotePage[],
  loadLocalBlob: (id: string) => Promise<StoredBlobRecord | null>,
  authToken: string | null = currentAuthToken,
  fetchFn: typeof fetch = (...args) => globalThis.fetch(...args),
): Promise<void> {
  if (!authToken || isFlushingBlobs) return;
  isFlushingBlobs = true;
  try {
    const candidates = Array.from(
      new Set([...loadPendingBlobIds(), ...collectReferencedBlobIds(pages)]),
    );
    for (const id of candidates) {
      if (ensureUploadedBlobIds().has(id)) {
        dequeuePendingBlobUpload(id);
        continue;
      }
      const rec = await loadLocalBlob(id);
      if (rec) {
        await uploadNotesBlobToCloud(rec, authToken, fetchFn);
      }
    }
  } finally {
    isFlushingBlobs = false;
  }
}
