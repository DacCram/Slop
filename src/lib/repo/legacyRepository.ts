/**
 * src/lib/repo/legacyRepository.ts
 * Repository over the CURRENT storage (one JSON blob in localStorage under `recall.data.v1`).
 * Behaviour is deliberately identical to the pre-repository StoreContext persistence:
 *  - load once (lazily, on first data access),
 *  - persist 250ms after the latest change (debounced), and immediately on `pagehide`,
 *  - a failed save sets `saveError` and keeps the in-memory state.
 * Added safety (redteam A3-1): an unreadable stored payload is quarantined and never overwritten; if it
 * cannot be quarantined the repository is read-only and never writes.
 */
import type { AppData } from '../../types';
import { loadDataResult, readPref, saveData, writePref, type LegacyLoadResult } from '../storage';
import { readersFor } from './readers';
import type { RepoEvent, RepoStatus, Repository } from './types';

export const LEGACY_DEBOUNCE_MS = 250;

export function createLegacyRepository(): Repository {
  let data: AppData | null = null;
  let loaded: LegacyLoadResult | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let dirty = false;
  let saveError = false;
  let disposed = false;
  const listeners = new Set<(e: RepoEvent) => void>();

  const emit = (e: RepoEvent) => listeners.forEach((l) => l(e));
  const isFailed = () => loaded?.outcome === 'failed';

  const ensure = (): AppData => {
    if (data === null) {
      loaded = loadDataResult();
      data = loaded.data;
      // First-run / initial persistence, as the previous effect-on-mount did. Never persist over an
      // unreadable payload (recovered: wait for a real user change; failed: never).
      if (loaded.outcome === 'ok' || loaded.outcome === 'fresh') schedule();
    }
    return data;
  };

  function persist(): boolean {
    if (data === null) return true;
    if (isFailed()) return false;
    const ok = saveData(data);
    dirty = !ok;
    if (saveError === ok) {
      saveError = !ok;
      emit({ type: 'status' });
    }
    return ok;
  }

  function schedule() {
    dirty = true;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      if (!disposed) persist();
    }, LEGACY_DEBOUNCE_MS);
  }

  const onPageHide = () => {
    if (data !== null && dirty) persist();
  };
  const onStorage = (e: StorageEvent) => {
    if (disposed) return;
    if (e.key === 'recall.data.v1' && !dirty) {
      loaded = loadDataResult();
      data = loaded.data;
      emit({ type: 'external-data' });
    }
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('storage', onStorage);
  }

  const readers = readersFor(ensure);

  return {
    getStatus(): RepoStatus {
      const failed = isFailed();
      return {
        backend: 'legacy',
        load: loaded?.outcome ?? 'ok',
        readOnly: failed,
        readOnlyReason: failed ? 'load-failed' : undefined,
        saveError,
        pending: dirty ? 1 : 0,
        quarantineKey: loaded?.quarantineKey,
      };
    },
    subscribe(l) {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    getData: ensure,
    ...readers,
    getSetting: readPref,
    getAllSettings(): Record<string, string> {
      const res: Record<string, string> = {};
      if (typeof localStorage !== 'undefined') {
        try {
          for (let i = 0; i < localStorage.length; i++) {
            const k = localStorage.key(i);
            if (k) {
              const v = localStorage.getItem(k);
              if (v !== null) res[k] = v;
            }
          }
        } catch {
          // ignore
        }
      }
      return res;
    },
    commit(next) {
      ensure();
      if (isFailed()) return false; // never overwrite what we could not read
      if (next === data) return true;
      data = next;
      schedule();
      emit({ type: 'change' });
      return true;
    },
    setSetting(key: string, value: string | null) {
      const prev = readPref(key);
      if (prev === value) return;
      writePref(key, value);
      if (
        key.startsWith('recall.global.') ||
        key.startsWith('recall.fsrs.') ||
        key.startsWith('recall.deck.')
      ) {
        emit({ type: 'change' });
      }
    },
    async flush() {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      if (data === null || !dirty) return true;
      return persist();
    },
    dispose() {
      disposed = true;
      if (timer) clearTimeout(timer);
      timer = null;
      if (typeof window !== 'undefined') {
        window.removeEventListener('pagehide', onPageHide);
        window.removeEventListener('storage', onStorage);
      }
      listeners.clear();
    },
  };
}
