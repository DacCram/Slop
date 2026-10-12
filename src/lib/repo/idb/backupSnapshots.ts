/**
 * src/lib/repo/idb/backupSnapshots.ts
 *
 * Durable IndexedDB storage engine for rolling backup snapshots and GFS retention pruning.
 * Resides in the repository layer (src/lib/repo/idb/) to maintain repository containment.
 */
import { evaluateRetention, type SnapshotMeta } from '../../backup/retention';
import { parseSnapshot, serializeSnapshot, type Snapshot } from '../../backup/snapshot';
import type { BackupMeta, BackupPayload, BackupWriteResult } from '../../backup/types';

const DB_NAME = 'recall_backups_db';
const STORE_NAME = 'snapshots';
const DB_VERSION = 1;

export interface StoredSnapshotRow {
  id: string;
  createdAt: number;
  checksum: string;
  deckCount: number;
  cardCount: number;
  source: 'idb';
  json: string;
}

function getFactory(custom?: IDBFactory): IDBFactory | undefined {
  if (custom) return custom;
  if (typeof indexedDB !== 'undefined') return indexedDB;
  if (typeof globalThis !== 'undefined' && (globalThis as any).indexedDB) {
    return (globalThis as any).indexedDB;
  }
  return undefined;
}

export function openBackupDb(customFactory?: IDBFactory): Promise<IDBDatabase> {
  const factory = getFactory(customFactory);
  return new Promise((resolve, reject) => {
    if (!factory) {
      return reject(new Error('IndexedDB storage is not available in this environment'));
    }
    const req = factory.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        store.createIndex('createdAt', 'createdAt', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function isIdbStorageAvailable(customFactory?: IDBFactory): Promise<boolean> {
  return !!getFactory(customFactory);
}

export async function saveIdbSnapshot(
  data: BackupPayload,
  customFactory?: IDBFactory
): Promise<BackupWriteResult> {
  try {
    const snap = data.snapshot;
    const db = await openBackupDb(customFactory);

    let cardCount = 0;
    for (const d of snap.data.decks ?? []) {
      cardCount += d.cards?.length ?? 0;
    }
    const deckCount = snap.data.decks?.length ?? 0;

    const row: StoredSnapshotRow = {
      id: snap.id,
      createdAt: snap.createdAt,
      checksum: snap.checksum,
      deckCount,
      cardCount,
      source: 'idb',
      json: serializeSnapshot(snap),
    };

    // 1. Store snapshot
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const putReq = store.put(row);
      putReq.onsuccess = () => resolve();
      putReq.onerror = () => reject(putReq.error);
    });

    // 2. Evaluate GFS retention policy
    const allMetas = await listIdbSnapshots(customFactory);
    const retentionInput: SnapshotMeta[] = allMetas.map((m) => ({
      id: m.id,
      createdAt: m.createdAt,
    }));

    const plan = evaluateRetention(retentionInput, {
      keepLastN: 20,
      keepDaysD: 14,
      keepWeeksW: 8,
      cutoffHour: 4,
      now: snap.createdAt,
    });

    // Prune deleted snapshots
    if (plan.deleteIds.length > 0) {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        let remaining = plan.deleteIds.length;
        let failed = false;

        for (const delId of plan.deleteIds) {
          const req = store.delete(delId);
          req.onsuccess = () => {
            remaining--;
            if (remaining === 0 && !failed) resolve();
          };
          req.onerror = () => {
            failed = true;
            reject(req.error);
          };
        }
      });
    }

    db.close();
    return { success: true, id: snap.id };
  } catch (err: unknown) {
    return {
      success: false,
      id: data.snapshot.id,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function listIdbSnapshots(customFactory?: IDBFactory): Promise<BackupMeta[]> {
  try {
    const db = await openBackupDb(customFactory);
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => {
        const records = (req.result || []) as StoredSnapshotRow[];
        records.sort((a, b) => b.createdAt - a.createdAt);
        const metas: BackupMeta[] = records.map((r) => ({
          id: r.id,
          createdAt: r.createdAt,
          checksum: r.checksum,
          deckCount: r.deckCount,
          cardCount: r.cardCount,
          source: 'idb',
          filename: `recall-backup-${new Date(r.createdAt).toISOString().replace(/[:.]/g, '-')}.json`,
        }));
        db.close();
        resolve(metas);
      };
      req.onerror = () => {
        db.close();
        reject(req.error);
      };
    });
  } catch {
    return [];
  }
}

export async function readIdbSnapshot(id: string, customFactory?: IDBFactory): Promise<Snapshot> {
  const db = await openBackupDb(customFactory);
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const req = store.get(id);
    req.onsuccess = () => {
      db.close();
      const record = req.result as StoredSnapshotRow | undefined;
      if (!record) {
        return reject(new Error(`Snapshot ${id} not found in storage`));
      }
      try {
        const parsed = parseSnapshot(record.json);
        resolve(parsed);
      } catch (e) {
        reject(e);
      }
    };
    req.onerror = () => {
      db.close();
      reject(req.error);
    };
  });
}

export async function deleteIdbSnapshot(id: string, customFactory?: IDBFactory): Promise<boolean> {
  try {
    const db = await openBackupDb(customFactory);
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.delete(id);
      req.onsuccess = () => {
        db.close();
        resolve(true);
      };
      req.onerror = () => {
        db.close();
        reject(req.error);
      };
    });
  } catch {
    return false;
  }
}
