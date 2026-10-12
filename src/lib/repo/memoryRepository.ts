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
