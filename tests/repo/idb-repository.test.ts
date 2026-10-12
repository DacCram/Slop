/**
 * PART 3 - IndexedDB repository boundary tests (red first):
 * empty db, zero-card deck, duplicate ids, orphan cards, 5,000-card deck with long history,
 * storage full, storage unavailable, failed load, write-behind, two tabs.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { openIdbRepository, type IdbRepository } from '../../src/lib/repo/idb/idbRepository';
import { openIdbBackend } from '../../src/lib/repo/idb/backend';
import { createReadOnlyRepository } from '../../src/lib/repo/memoryRepository';
import { schedule } from '../../src/lib/sm2';
import type { AppData, Rating } from '../../src/types';
import { makeCard, makeData, makeDeck, makeFolder, reviewedCard } from '../helpers/fixtures';
import { faulty, fakeLifecycle, fakeLocks, newFactory, openFresh, quotaError, unavailableError, waitFor } from '../helpers/idb';

const opened: IdbRepository[] = [];
async function open(opts: Partial<Parameters<typeof openIdbRepository>[0]> & { backend: Parameters<typeof openIdbRepository>[0]['backend'] }) {
  const repo = await openIdbRepository({ deviceId: 'dev-A', flushDelayMs: 5, retry: { baseMs: 5, maxMs: 20 }, seedDemo: false, ...opts });
  opened.push(repo);
  return repo;
}
afterEach(() => {
  while (opened.length) opened.pop()!.dispose();
  vi.restoreAllMocks();
});

const NOW = 1_800_000_000_000;
const sample = (): AppData =>
  makeData({
    folders: [makeFolder({ id: 'f1', deckIds: ['d1'] }), makeFolder({ id: 'f2' })],
    decks: [
      makeDeck({ id: 'd1', folderId: 'f1', cards: [makeCard({ id: 'c1' }), reviewedCard('c2', 5), makeCard({ id: 'c3', front: 'Dr X £100 | Cr Y £100', back: 'multi\nline' })] }),
      makeDeck({ id: 'empty', cards: [], settings: { newPerDay: 0, reviewsPerDay: 0 } }),
    ],
    stats: { days: { '2026-03-10': 7 } },
  });

describe('empty database', () => {
  it('opens empty, writable, with no data and no demo seed when seeding is off', async () => {
    const { backend } = await openFresh();
    const repo = await open({ backend });
    expect(repo.getData()).toEqual({ version: 1, decks: [], folders: [], stats: { days: {} } });
    expect(repo.getStatus()).toMatchObject({ backend: 'indexeddb', readOnly: false, load: 'fresh', saveError: false });
  });

  it('seeds the demo deck exactly once on first run, and never re-seeds after the user deletes everything', async () => {
    const { backend } = await openFresh();
    const first = await open({ backend, seedDemo: true });
    expect(first.getDecks()).toHaveLength(1);
    first.commit({ ...first.getData(), decks: [] });
    await first.flush();
    first.dispose();
    const second = await open({ backend, seedDemo: true });
    expect(second.getDecks()).toEqual([]);
  });
});

describe('round trip', () => {
  it('everything survives close and re-open: order, history, zero values, stats, text', async () => {
    const { backend } = await openFresh();
    const a = await open({ backend });
    const data = sample();
    a.commit(data);
    expect(await a.flush()).toBe(true);
    const expected = a.getData();
    a.dispose();
    const b = await open({ backend });
    expect(b.getData()).toEqual(expected);
    expect(b.getDeck('empty')!.cards).toEqual([]);
    expect(b.getDeck('empty')!.settings).toEqual({ newPerDay: 0, reviewsPerDay: 0 });
    expect(b.getCards('d1').map((c) => c.id)).toEqual(['c1', 'c2', 'c3']);
    expect(b.getCards('d1')[1].history).toHaveLength(5);
    expect(b.getCards('d1')[2].back).toBe('multi\nline');
    expect(b.getFolders().map((f) => f.id)).toEqual(['f1', 'f2']);
    expect(b.getStatsDays()).toEqual({ '2026-03-10': 7 });
    expect(b.getReviewLog('d1', 'c2')).toHaveLength(5);
  });

  it('card order changes (prepend, delete) are persisted', async () => {
    const { backend } = await openFresh();
    const a = await open({ backend });
    a.commit(sample());
    const d = a.getData();
    a.commit({ ...d, decks: d.decks.map((x) => (x.id === 'd1' ? { ...x, cards: [makeCard({ id: 'new' }), ...x.cards.filter((c) => c.id !== 'c1')] } : x)) });
    await a.flush();
    a.dispose();
    const b = await open({ backend });
    expect(b.getCards('d1').map((c) => c.id)).toEqual(['new', 'c2', 'c3']);
  });

  it('stamps updated_at and device id, and only on records that actually changed', async () => {
    const { backend } = await openFresh();
    let t = NOW;
    const a = await open({ backend, now: () => t });
    a.commit(sample());
    await a.flush();
    t = NOW + 5000;
    const d = a.getData();
    a.commit({ ...d, decks: d.decks.map((x) => (x.id === 'd1' ? { ...x, cards: x.cards.map((c) => (c.id === 'c1' ? { ...c, front: 'edited' } : c)) } : x)) });
    await a.flush();
    const snap = await backend.loadAll();
    const byId = Object.fromEntries(snap.cards.map((c) => [c.id, c.sync]));
    expect(byId.c1).toEqual({ updatedAt: NOW + 5000, deletedAt: null, deviceId: 'dev-A' });
    expect(byId.c2.updatedAt).toBe(NOW);
    expect(byId.c3.updatedAt).toBe(NOW);
  });
});

describe('soft delete (tombstones) and review log', () => {
  it('deleting cards, decks and folders keeps tombstoned records and every review row', async () => {
    const { backend } = await openFresh();
    let t = NOW;
    const a = await open({ backend, now: () => t });
    a.commit(sample());
    await a.flush();
    t = NOW + 1000;
    a.commit({ ...a.getData(), folders: [], decks: a.getData().decks.filter((x) => x.id !== 'd1') });
    await a.flush();
    const snap = await backend.loadAll();
    expect(snap.decks.find((d) => d.id === 'd1')!.sync.deletedAt).toBe(NOW + 1000);
    expect(snap.cards.filter((c) => c.deckId === 'd1').every((c) => c.sync.deletedAt === NOW + 1000)).toBe(true);
    expect(snap.folders.every((f) => f.sync.deletedAt === NOW + 1000)).toBe(true);
    expect(snap.reviewLog).toHaveLength(5);
    expect(snap.reviewLog.every((r) => r.voidedAt === null)).toBe(true);
    a.dispose();
    const b = await open({ backend });
    expect(b.getDecks().map((d) => d.id)).toEqual(['empty']);
    expect(b.getFolders()).toEqual([]);
  });

  it('a deleted card that is restored (undo) is resurrected with its history', async () => {
    const { backend } = await openFresh();
    const a = await open({ backend });
    a.commit(sample());
    const removed = a.getCards('d1')[1];
    a.commit({ ...a.getData(), decks: a.getData().decks.map((x) => (x.id === 'd1' ? { ...x, cards: x.cards.filter((c) => c.id !== 'c2') } : x)) });
    a.commit({ ...a.getData(), decks: a.getData().decks.map((x) => (x.id === 'd1' ? { ...x, cards: [...x.cards, removed] } : x)) });
    await a.flush();
    a.dispose();
    const b = await open({ backend });
    expect(b.getCards('d1').find((c) => c.id === 'c2')!.history).toHaveLength(5);
    expect((await backend.loadAll()).cards.find((c) => c.id === 'c2')!.sync.deletedAt).toBeNull();
  });

  it('grading appends exactly one uniquely-identified log row per review and the history window trim never voids rows', async () => {
    const { backend } = await openFresh();
    const a = await open({ backend });
    a.commit(makeData({ decks: [makeDeck({ id: 'd', cards: [makeCard({ id: 'c' })] })] }));
    for (let i = 0; i < 70; i++) {
      const d = a.getData();
      const card = d.decks[0].cards[0];
      a.commit({ ...d, decks: [{ ...d.decks[0], cards: [schedule(card, ((i % 4) + 1) as Rating, NOW + i * 60_000)] }] });
    }
    await a.flush();
    const rows = (await backend.loadAll()).reviewLog;
    expect(rows).toHaveLength(70);
    expect(new Set(rows.map((r) => r.id)).size).toBe(70);
    expect(rows.every((r) => r.voidedAt === null && r.cardId === 'c' && r.deckId === 'd')).toBe(true);
    expect(a.getCards('d')[0].history).toHaveLength(60); // in-memory window as today
    a.dispose();
    const b = await open({ backend });
    expect(b.getReviewLog('d', 'c').length).toBe(70); // disk keeps everything
  });

  it('undo voids the review row (kept on disk, hidden from history); reset voids all rows of the card', async () => {
    const { backend } = await openFresh();
    const a = await open({ backend });
    const base = reviewedCard('c', 3);
    a.commit(makeData({ decks: [makeDeck({ id: 'd', cards: [base] })] }));
    const graded = schedule(base, 3, NOW);
    a.commit({ ...a.getData(), decks: [{ ...a.getData().decks[0], cards: [graded] }] });
    a.commit({ ...a.getData(), decks: [{ ...a.getData().decks[0], cards: [base] }] }); // undo
    await a.flush();
    let rows = (await backend.loadAll()).reviewLog;
    expect(rows).toHaveLength(4);
    expect(rows.filter((r) => r.voidedAt !== null)).toHaveLength(1);
    expect(a.getReviewLog('d', 'c')).toHaveLength(3);
    a.commit({ ...a.getData(), decks: [{ ...a.getData().decks[0], cards: [{ ...base, history: [], reps: 0, state: 'new' }] }] }); // reset
    await a.flush();
    rows = (await backend.loadAll()).reviewLog;
    expect(rows).toHaveLength(4);
    expect(rows.every((r) => r.voidedAt !== null)).toBe(true);
    a.dispose();
    expect((await open({ backend })).getReviewLog('d', 'c')).toEqual([]);
  });
});

describe('duplicate ids and orphan cards', () => {
  it('a commit with the same card id in two decks keeps BOTH cards (one gets a fresh id) and tells the store', async () => {
    const { backend } = await openFresh();
    const a = await open({ backend });
    const events: string[] = [];
    a.subscribe((e) => events.push(e.type));
    a.commit(
      makeData({
        decks: [
          makeDeck({ id: 'd1', cards: [makeCard({ id: 'dup', front: 'one' })] }),
          makeDeck({ id: 'd2', cards: [makeCard({ id: 'dup', front: 'two' })] }),
        ],
      }),
    );
    await a.flush();
    expect(events).toContain('external-data');
    a.dispose();
    const b = await open({ backend });
    const all = b.getDecks().flatMap((d) => d.cards);
    expect(all.map((c) => c.front).sort()).toEqual(['one', 'two']);
    expect(new Set(all.map((c) => c.id)).size).toBe(2);
  });

  it('orphan cards (deck missing) are never deleted, never shown, and are reported', async () => {
    const { backend } = await openFresh();
    await backend.apply([
      { store: 'cards', kind: 'put', record: { id: 'lost', deckId: 'ghost', data: { id: 'lost', front: 'Q', back: 'A' }, sync: { updatedAt: 1, deletedAt: null, deviceId: 'x' } } },
    ]);
    const a = await open({ backend });
    expect(a.getDecks()).toEqual([]);
    expect(a.getOrphanCards().map((c) => c.id)).toEqual(['lost']);
    expect(a.getStatus().orphanCards).toBe(1);
    a.commit(sample());
    await a.flush();
    const snap = await backend.loadAll();
    expect(snap.cards.find((c) => c.id === 'lost')!.sync.deletedAt).toBeNull();
  });
});

describe('5,000-card deck with long review history', () => {
  it('hydrates correctly and per-review commits stay fast', async () => {
    const { backend } = await openFresh();
    const cards = Array.from({ length: 5000 }, (_, i) => reviewedCard('c' + i, i % 50 === 0 ? 40 : 8, NOW - 1e9));
    const totalRows = cards.reduce((n, c) => n + c.history!.length, 0);
    const a = await open({ backend, flushDelayMs: 1000 });
    a.commit(makeData({ decks: [makeDeck({ id: 'big', cards })] }));
    expect(await a.flush()).toBe(true);
    a.dispose();

    const t0 = performance.now();
    const b = await open({ backend });
    const hydrateMs = performance.now() - t0;
    expect(b.getCards('big')).toHaveLength(5000);
    expect(b.getReviewLog('big', 'c0')).toHaveLength(40);
    expect((await backend.loadAll()).reviewLog).toHaveLength(totalRows);
    expect(hydrateMs).toBeLessThan(20_000);

    const t1 = performance.now();
    for (let i = 0; i < 200; i++) {
      const d = b.getData();
      const deck = d.decks[0];
      const idx = (i * 25) % 5000;
      const next = schedule(deck.cards[idx], 3, NOW + i);
      b.commit({ ...d, decks: [{ ...deck, cards: deck.cards.map((c, k) => (k === idx ? next : c)) }] });
    }
    const perCommit = (performance.now() - t1) / 200;
    expect(perCommit).toBeLessThan(10);
    expect(await b.flush()).toBe(true);
    expect((await backend.loadAll()).reviewLog).toHaveLength(totalRows + 200);
  }, 120_000);
});

describe('write-behind queue', () => {
  it('commit never waits for IndexedDB: state is visible synchronously, durable shortly after', async () => {
    const { backend } = await openFresh();
    const a = await open({ backend, flushDelayMs: 30 });
    a.commit(sample());
    expect(a.getDecks()).toHaveLength(2);
    expect(a.getStatus().pending).toBeGreaterThan(0);
    expect((await backend.loadAll()).decks).toHaveLength(0);
    await waitFor(async () => (await backend.loadAll()).decks.length === 2);
    expect(a.getStatus().pending).toBe(0);
  });

  it('coalesces repeated edits to the same record into one write', async () => {
    const { backend } = await openFresh();
    const f = faulty(backend);
    const a = await open({ backend: f, flushDelayMs: 1000 });
    a.commit(makeData({ decks: [makeDeck({ id: 'd', cards: [makeCard({ id: 'c' })] })] }));
    await a.flush();
    f.applied.length = 0;
    for (let i = 0; i < 100; i++) {
      const d = a.getData();
      a.commit({ ...d, decks: [{ ...d.decks[0], cards: [{ ...d.decks[0].cards[0], front: 'v' + i }] }] });
    }
    await a.flush();
    const cardPuts = f.applied.flat().filter((o) => o.store === 'cards');
    expect(cardPuts).toHaveLength(1);
    expect(a.getCards('d')[0].front).toBe('v99');
    expect((await backend.loadAll()).cards[0].data.front).toBe('v99');
  });

  it('flushes immediately on pagehide and when the page becomes hidden', async () => {
    const { backend } = await openFresh();
    const life = fakeLifecycle();
    const a = await open({ backend, flushDelayMs: 60_000, lifecycle: { window: life, document: life } });
    a.commit(sample());
    life.fire('pagehide');
    await waitFor(async () => (await backend.loadAll()).decks.length === 2);
    a.commit({ ...a.getData(), folders: [] });
    life.visibilityState = 'visible';
    life.fire('visibilitychange');
    await new Promise((r) => setTimeout(r, 30));
    expect((await backend.loadAll()).folders.filter((f) => f.sync.deletedAt === null)).toHaveLength(2); // visible: no flush
    life.visibilityState = 'hidden';
    life.fire('visibilitychange');
    await waitFor(async () => (await backend.loadAll()).folders.every((f) => f.sync.deletedAt !== null));
    a.dispose();
    expect(life.count('pagehide')).toBe(0);
    expect(life.count('visibilitychange')).toBe(0);
  });

  it('retries after a failure and loses nothing', async () => {
    const { backend } = await openFresh();
    const f = faulty(backend);
    f.failApply = unavailableError;
    const a = await open({ backend: f });
    a.commit(sample());
    await waitFor(() => a.getStatus().saveError);
    expect(a.getStatus()).toMatchObject({ saveError: true, errorKind: 'unavailable' });
    expect(a.getDecks()).toHaveLength(2); // in-memory data intact
    f.failApply = null;
    await waitFor(() => !a.getStatus().saveError && a.getStatus().pending === 0);
    expect((await backend.loadAll()).decks).toHaveLength(2);
  });

  it('storage full: keeps working in memory, reports quota, keeps retrying, and saves once space returns', async () => {
    const { backend } = await openFresh();
    const f = faulty(backend);
    const a = await open({ backend: f });
    a.commit(sample());
    await a.flush();
    f.failApply = quotaError;
    const d = a.getData();
    a.commit({ ...d, decks: d.decks.map((x) => (x.id === 'd1' ? { ...x, cards: [...x.cards, makeCard({ id: 'late', front: 'written after quota' })] } : x)) });
    expect(await a.flush()).toBe(false);
    expect(a.getStatus()).toMatchObject({ saveError: true, errorKind: 'quota', readOnly: false });
    expect(a.getCards('d1').map((c) => c.id)).toContain('late');
    expect((await backend.loadAll()).cards.map((c) => c.id)).not.toContain('late');
    // earlier good data on disk is untouched
    expect((await backend.loadAll()).cards).toHaveLength(3);
    f.failApply = null;
    await waitFor(async () => (await backend.loadAll()).cards.some((c) => c.id === 'late'));
    expect(a.getStatus().saveError).toBe(false);
  });

  it('a failed LOAD never leads to an overwrite: read-only, no writes ever attempted', async () => {
    const { backend } = await openFresh();
    const seed = await open({ backend });
    seed.commit(sample());
    await seed.flush();
    seed.dispose();
    const f = faulty(backend);
    f.failLoad = () => new Error('read failed');
    const a = await open({ backend: f });
    expect(a.getStatus()).toMatchObject({ load: 'failed', readOnly: true, readOnlyReason: 'load-failed' });
    expect(a.commit(sample())).toBe(false);
    await a.flush();
    expect(f.applied).toEqual([]);
    expect((await backend.loadAll()).decks).toHaveLength(2); // good data still there
  });
});

describe('storage unavailable', () => {
  it('a read-only repository is available when IndexedDB cannot be opened: shows no data, accepts no writes', () => {
    const repo = createReadOnlyRepository('storage-unavailable');
    expect(repo.getStatus()).toMatchObject({ readOnly: true, readOnlyReason: 'storage-unavailable', load: 'failed' });
    expect(repo.getData().decks).toEqual([]);
    expect(repo.commit(makeData({ decks: [makeDeck({ id: 'x' })] }))).toBe(false);
    expect(repo.getData().decks).toEqual([]);
  });

  it('opening without IndexedDB rejects with a typed error the boot code can handle', async () => {
    await expect(openIdbBackend(undefined as unknown as IDBFactory)).rejects.toMatchObject({ name: 'StorageUnavailableError' });
  });
});

describe('two tabs', () => {
  it('only one tab writes; the second is read-only, refused, and unable to corrupt data', async () => {
    const factory = newFactory();
    const locks = fakeLocks();
    const b1 = await openIdbBackend(factory);
    const b2 = await openIdbBackend(factory);
    const tab1 = await open({ backend: b1, locks, deviceId: 'tab1' });
    const tab2 = await open({ backend: b2, locks, deviceId: 'tab2' });
    expect(tab1.getStatus().readOnly).toBe(false);
    expect(tab2.getStatus()).toMatchObject({ readOnly: true, readOnlyReason: 'other-tab' });

    tab1.commit(sample());
    await tab1.flush();
    expect(tab2.commit(makeData({ decks: [] }))).toBe(false);
    expect(await tab2.flush()).toBe(true);
    expect((await b1.loadAll()).decks).toHaveLength(2);
  });

  it('when the writer tab closes, the second tab takes over with the writer\'s latest data (no stale overwrite)', async () => {
    const factory = newFactory();
    const locks = fakeLocks();
    const tab1 = await open({ backend: await openIdbBackend(factory), locks, deviceId: 'tab1' });
    const tab2 = await open({ backend: await openIdbBackend(factory), locks, deviceId: 'tab2' });
    const events: string[] = [];
    tab2.subscribe((e) => events.push(e.type));
    tab1.commit(sample());
    await tab1.flush();
    tab1.dispose();
    await waitFor(() => !tab2.getStatus().readOnly);
    expect(events).toContain('external-data');
    expect(tab2.getDecks().map((d) => d.id)).toEqual(['d1', 'empty']);
    const d = tab2.getData();
    expect(tab2.commit({ ...d, decks: d.decks.filter((x) => x.id !== 'empty') })).toBe(true);
    await tab2.flush();
    const check = await open({ backend: await openIdbBackend(factory) });
    expect(check.getDecks().map((x) => x.id)).toEqual(['d1']);
  });

  it('a read-only tab can refresh to see what the writer saved', async () => {
    const factory = newFactory();
    const locks = fakeLocks();
    const tab1 = await open({ backend: await openIdbBackend(factory), locks });
    const tab2 = await open({ backend: await openIdbBackend(factory), locks });
    tab1.commit(sample());
    await tab1.flush();
    expect(tab2.getDecks()).toHaveLength(0);
    await tab2.refresh();
    expect(tab2.getDecks()).toHaveLength(2);
  });
});

describe('settings', () => {
  it('settings are cached synchronously, durable, and removable', async () => {
    const { backend } = await openFresh();
    const a = await open({ backend });
    a.setSetting('recall.theme', 'dark');
    a.setSetting('recall_gemini_api_key', 'k');
    expect(a.getSetting('recall.theme')).toBe('dark');
    a.setSetting('recall_gemini_api_key', null);
    await a.flush();
    a.dispose();
    const b = await open({ backend });
    expect(b.getSetting('recall.theme')).toBe('dark');
    expect(b.getSetting('recall_gemini_api_key')).toBeNull();
  });
});
