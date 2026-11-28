import { afterEach, describe, expect, it, vi } from 'vitest';
import { bootstrapRepository, BACKEND_FLAG_KEY } from '../../src/lib/repo/bootstrap';
import { setRepository } from '../../src/lib/repo';
import { openIdbBackend } from '../../src/lib/repo/idb/backend';
import { STORAGE_KEY } from '../../src/lib/storage';
import { makeCard, makeData, makeDeck, makeFolder, reviewedCard } from '../helpers/fixtures';
import { newFactory } from '../helpers/idb';

function createFakeStorage(initial: Record<string, string> = {}, opts?: { throwOnSet?: boolean }): Storage {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      if (opts?.throwOnSet) {
        throw new DOMException('QuotaExceededError', 'QuotaExceededError');
      }
      map.set(key, value);
    },
  };
}

afterEach(() => {
  setRepository(null);
  vi.restoreAllMocks();
});

describe('IndexedDB repository bootstrap', () => {
  it('migrates legacy localStorage data and settings into IndexedDB and frees redundant cache blobs', async () => {
    const factory = newFactory();
    const data = makeData({
      folders: [makeFolder({ id: 'f1', name: 'AC116', deckIds: ['d1'] })],
      decks: [makeDeck({ id: 'd1', folderId: 'f1', cards: [makeCard({ id: 'c1' }), reviewedCard('c2', 3)] })],
      stats: { days: { '2026-11-24': 4 } },
    });
    const rawData = JSON.stringify(data);
    const fakeLs = createFakeStorage({
      [STORAGE_KEY]: rawData,
      'recall.sync.auth_token': 'tok-123',
      'recall.theme.mode': 'dark',
      'recall.safety_snapshot': '{"huge":true}',
      'recall.deck_backups.v1': '[{"id":"b1"}]',
      'recall.recycle_bin.v1': '[]',
    });

    const repo = await bootstrapRepository({ factory, localStorage: fakeLs });
    expect(repo.getStatus().backend).toBe('indexeddb');
    expect(repo.getStatus().saveError).toBe(false);
    expect(repo.getDecks()).toHaveLength(1);
    expect(repo.getCards('d1')).toHaveLength(2);
    expect(repo.getSetting('recall.sync.auth_token')).toBe('tok-123');
    expect(repo.getSetting('recall.theme.mode')).toBe('dark');
    expect(repo.getSetting('recall.safety_snapshot')).toBe('{"huge":true}');

    // Fail-safe raw data remains intact while redundant cache blobs were freed
    expect(fakeLs.getItem(STORAGE_KEY)).toBe(rawData);
    expect(fakeLs.getItem(BACKEND_FLAG_KEY)).toBe('indexeddb');
    expect(fakeLs.getItem('recall.safety_snapshot')).toBeNull();
    expect(fakeLs.getItem('recall.deck_backups.v1')).toBeNull();

    // Subsequent boot does not re-migrate or overwrite even if all decks are deleted
    repo.commit({ ...repo.getData(), decks: [] });
    await repo.flush();
    setRepository(null);

    const repo2 = await bootstrapRepository({ factory, localStorage: fakeLs });
    expect(repo2.getDecks()).toHaveLength(0);
    expect(repo2.getSetting('recall.sync.auth_token')).toBe('tok-123');
  });

  it('still migrates and confirms IndexedDB even when localStorage throws QuotaExceededError', async () => {
    const factory = newFactory();
    const data = makeData({
      decks: [makeDeck({ id: 'd1', cards: [makeCard({ id: 'c1', front: 'Large card' })] })],
    });
    const fakeLs = createFakeStorage(
      {
        [STORAGE_KEY]: JSON.stringify(data),
        'recall.theme.mode': 'dusk',
      },
      { throwOnSet: true },
    );

    const repo = await bootstrapRepository({ factory, localStorage: fakeLs });
    expect(repo.getStatus().backend).toBe('indexeddb');
    expect(repo.getStatus().saveError).toBe(false);
    expect(repo.getDecks()).toHaveLength(1);
    expect(repo.getSetting('recall.theme.mode')).toBe('dusk');

    // New edits write to IndexedDB cleanly without hitting localStorage quota
    repo.commit({
      ...repo.getData(),
      decks: [
        ...repo.getDecks(),
        makeDeck({ id: 'd2', cards: [makeCard({ id: 'c2', front: 'New card in IDB' })] }),
      ],
    });
    expect(await repo.flush()).toBe(true);
    expect(repo.getStatus().saveError).toBe(false);

    const backend = await openIdbBackend(factory);
    const snap = await backend.loadAll();
    expect(snap.meta.migrationStatus).toBe('confirmed');
    expect(snap.decks.filter((d) => d.sync.deletedAt === null)).toHaveLength(2);
    backend.close();
  });

  it('falls back to legacy repository when IndexedDB is unavailable', async () => {
    const repo = await bootstrapRepository({ factory: null, localStorage: createFakeStorage() });
    expect(repo.getStatus().backend).toBe('legacy');
  });
});
