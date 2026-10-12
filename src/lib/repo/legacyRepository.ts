/**
 * src/lib/repo/legacyRepository.ts
 * Repository over the CURRENT storage (one JSON blob in localStorage under `recall.data.v1`).
 * Behaviour is deliberately identical to the pre-repository StoreContext persistence:
 *  - load once (lazily, on first data access),
 *  - persist 250ms after the latest change (debounced), and immediately on `pagehide`,
 *  - a failed save sets `saveError` and keeps the in-memory state.
 */
import type { AppData } from '../../types';
import { loadData, readPref, saveData, writePref } from '../storage';
import { readersFor } from './readers';
import type { RepoEvent, RepoStatus, Repository } from './types';

export const LEGACY_DEBOUNCE_MS = 250;

export function createLegacyRepository(): Repository {
  let data: AppData | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let dirty = false;
  let saveError = false;
  let disposed = false;
  const listeners = new Set<(e: RepoEvent) => void>();

  const emit = (e: RepoEvent) => listeners.forEach((l) => l(e));
  const ensure = (): AppData => {
    if (data === null) {
      data = loadData();
      schedule(); // first-run / initial persistence, as the previous effect-on-mount did
    }
    return data;
  };

  function persist(): boolean {
    if (data === null) return true;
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
    if (data !== null) persist();
  };
  if (typeof window !== 'undefined') window.addEventListener('pagehide', onPageHide);

  const readers = readersFor(ensure);

  return {
    getStatus(): RepoStatus {
      return { backend: 'legacy', load: 'ok', readOnly: false, saveError, pending: dirty ? 1 : 0 };
    },
    subscribe(l) {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    getData: ensure,
    ...readers,
    getSetting: readPref,
    commit(next) {
      ensure();
      if (next === data) return true;
      data = next;
      schedule();
      return true;
    },
    setSetting: writePref,
    async flush() {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      return data === null ? true : persist();
    },
    dispose() {
      disposed = true;
      if (timer) clearTimeout(timer);
      timer = null;
      if (typeof window !== 'undefined') window.removeEventListener('pagehide', onPageHide);
      listeners.clear();
    },
  };
}
