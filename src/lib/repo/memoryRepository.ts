/**
 * src/lib/repo/memoryRepository.ts
 * In-memory / read-only repository fallback when durable storage cannot be opened.
 */
import type { AppData } from '../../types';
import { readersFor } from './readers';
import type { ReadOnlyReason, RepoEvent, RepoStatus, Repository } from './types';

const EMPTY_DATA: AppData = {
  version: 1,
  decks: [],
  folders: [],
  stats: { days: {} },
};

export function createReadOnlyRepository(reason: ReadOnlyReason = 'storage-unavailable', initialData: AppData = EMPTY_DATA): Repository {
  const data = initialData;
  const readers = readersFor(() => data);

  return {
    getStatus(): RepoStatus {
      return {
        backend: 'memory',
        load: 'failed',
        readOnly: true,
        readOnlyReason: reason,
        saveError: false,
        pending: 0,
      };
    },
    subscribe(_listener: (e: RepoEvent) => void) {
      return () => {};
    },
    getData: () => data,
    ...readers,
    getSetting: () => null,
    setSetting: () => {},
    commit: () => false,
    flush: async () => true,
    dispose: () => {},
  };
}

export function createMemoryRepository(initialData: AppData = EMPTY_DATA): Repository {
  let data: AppData = initialData;
  const settings = new Map<string, string>();
  const listeners = new Set<(e: RepoEvent) => void>();
  const readers = readersFor(() => data);

  return {
    getStatus(): RepoStatus {
      return {
        backend: 'memory',
        load: 'ok',
        readOnly: false,
        saveError: false,
        pending: 0,
      };
    },
    subscribe(listener: (e: RepoEvent) => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getData: () => data,
    ...readers,
    getSetting: (key: string) => settings.get(key) ?? null,
    getAllSettings: () => Object.fromEntries(settings.entries()),
    setSetting: (key: string, value: string | null) => {
      const prev = settings.get(key) ?? null;
      if (prev === value) return;
      if (value === null) settings.delete(key);
      else settings.set(key, value);
      if (
        key.startsWith('recall.global.') ||
        key.startsWith('recall.fsrs.') ||
        key.startsWith('recall.deck.')
      ) {
        listeners.forEach((l) => l({ type: 'change' }));
      }
    },
    commit: (next: AppData) => {
      data = next;
      listeners.forEach((l) => l({ type: 'external-data' }));
      return true;
    },
    flush: async () => true,
    dispose: () => {
      listeners.clear();
    },
  };
}
