// @vitest-environment jsdom
/**
 * PART 1 - CHARACTERISATION: StoreContext behaviour (create / edit / delete folders, decks and cards,
 * grading + review log, daily counters, undo, persistence timing, save errors).
 * Mounts the REAL <StoreProvider>. After the repository refactor these same tests must pass unchanged.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { STORAGE_KEY } from '../../src/lib/storage';
import { schedule } from '../../src/lib/sm2';
import { srsToday } from '../../src/lib/date';
import type { ParsedCard } from '../../src/types';
import { advance, mountStore, type StoreHarness } from '../helpers/storeHarness';
import { legacyBlob, makeCard, makeDeck, makeFolder } from '../helpers/fixtures';

const NOW = new Date('2026-03-10T12:00:00').getTime();
let h: StoreHarness;

function seed(opts: { decks?: unknown[]; folders?: unknown[]; stats?: unknown } = {}) {
  localStorage.setItem(STORAGE_KEY, legacyBlob(opts));
}
const stored = () => JSON.parse(localStorage.getItem(STORAGE_KEY)!);
const parsed = (n: number): ParsedCard[] => Array.from({ length: n }, (_, i) => ({ front: `Q${i}`, back: `A${i}`, tags: [] }));

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});
afterEach(() => {
  h?.unmount();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('mounting', () => {
  it('first run: shows the demo deck and persists it after the 250ms debounce', () => {
    h = mountStore();
    expect(h.store.decks).toHaveLength(1);
    expect(h.store.folders).toHaveLength(3);
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
    advance(249, vi);
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
    advance(2, vi);
    expect(stored().decks).toHaveLength(1);
  });

  it('loads existing stored data', () => {
    seed({ decks: [makeDeck({ id: 'd1', name: 'Mine', cards: [makeCard({ id: 'c1' })] })] });
    h = mountStore();
    expect(h.store.decks.map((d) => d.name)).toEqual(['Mine']);
    expect(h.store.getDeck('d1')!.cards[0].id).toBe('c1');
    expect(h.store.getDeck('nope')).toBeUndefined();
    expect(h.store.getDeck(null)).toBeUndefined();
  });
});

describe('folders', () => {
  beforeEach(() => {
    seed({ folders: [makeFolder({ id: 'f1', name: 'One' })], decks: [makeDeck({ id: 'd1', folderId: 'f1' })] });
    h = mountStore();
  });

  it('addFolder trims, defaults the name and colour, and appends', () => {
    const f = h.run((s) => s.addFolder('  Tax Law  ', undefined, '  desc  ', { newPerDay: 5 }));
    expect(f).toMatchObject({ name: 'Tax Law', color: 'indigo', description: 'desc', deckIds: [], settings: { newPerDay: 5 } });
    expect(h.store.folders.map((x) => x.name)).toEqual(['One', 'Tax Law']);
    const blank = h.run((s) => s.addFolder('   '));
    expect(blank.name).toBe('Untitled Course');
    expect(blank.description).toBeUndefined();
  });

  it('updateFolder patches only the target folder', () => {
    h.run((s) => s.updateFolder('f1', { name: 'Renamed', color: 'amber' }));
    expect(h.store.getFolder('f1')).toMatchObject({ name: 'Renamed', color: 'amber' });
  });

  it('deleteFolder clears folderId on its decks but keeps the decks and cards', () => {
    h.run((s) => s.deleteFolder('f1'));
    expect(h.store.folders).toEqual([]);
    expect(h.store.getDeck('d1')!.folderId).toBeUndefined();
    expect(h.store.decks).toHaveLength(1);
  });

  it('deleteFolder with deleteDecks=true deletes the folder and its associated decks and cards', () => {
    h.run((s) => s.deleteFolder('f1', true));
    expect(h.store.folders).toEqual([]);
    expect(h.store.decks).toHaveLength(0);
    expect(h.store.getDeck('d1')).toBeUndefined();
  });
});

describe('decks', () => {
  beforeEach(() => {
    seed({
      folders: [makeFolder({ id: 'f1', deckIds: ['d1'] }), makeFolder({ id: 'f2' })],
      decks: [makeDeck({ id: 'd1', folderId: 'f1', cards: [makeCard({ id: 'c1' })] })],
    });
    h = mountStore();
  });

  it('addDeck creates cards in file order, default settings, and registers the deck in the folder', () => {
    const deck = h.run((s) => s.addDeck('  Ledgers ', parsed(3), 'file.csv', 'f2'));
    expect(deck).toMatchObject({ name: 'Ledgers', title: 'Ledgers', source: 'file.csv', folderId: 'f2' });
    expect(deck.settings).toEqual({
      newPerDay: 20,
      reviewsPerDay: 200,
      scheduler: 'fsrs',
      desiredRetention: 0.9,
    });
    expect(deck.cards.map((c) => c.front)).toEqual(['Q0', 'Q1', 'Q2']);
    expect(deck.cards.map((c) => c.createdAt)).toEqual([NOW, NOW + 1, NOW + 2]);
    expect(h.store.getFolder('f2')!.deckIds).toEqual([deck.id]);
    expect(h.store.decks).toHaveLength(2);
  });

  it('addDeck with a blank name uses the default and with zero cards still creates the deck', () => {
    const deck = h.run((s) => s.addDeck('  ', [], undefined, undefined));
    expect(deck.name).toBe('Untitled Deck');
    expect(deck.cards).toEqual([]);
    expect(h.store.getDeck(deck.id)).toBeDefined();
  });

  it('addDecks gives an incoming deck a fresh id when it collides with an existing one', () => {
    h.run((s) => s.addDecks([makeDeck({ id: 'd1', name: 'Clash' }), makeDeck({ id: 'new', name: 'Fresh' })]));
    expect(h.store.decks).toHaveLength(3);
    expect(h.store.decks.filter((d) => d.id === 'd1')).toHaveLength(1);
    expect(h.store.decks.find((d) => d.name === 'Clash')!.id).not.toBe('d1');
    expect(h.store.getDeck('new')!.name).toBe('Fresh');
  });

  it('updateDeckMeta renames (title follows), ignores blank names, merges settings and stamps updatedAt', () => {
    h.run((s) => s.updateDeckMeta('d1', { name: '  New Name ', description: 'D', settings: { newPerDay: 0 } }));
    const d = h.store.getDeck('d1')!;
    expect(d).toMatchObject({ name: 'New Name', title: 'New Name', description: 'D', updatedAt: NOW });
    expect(d.settings).toEqual({ newPerDay: 0, reviewsPerDay: 200 });
    h.run((s) => s.updateDeckMeta('d1', { name: '   ' }));
    expect(h.store.getDeck('d1')!.name).toBe('New Name');
  });

  it('updateDeckMeta moving between folders updates both folders deckIds', () => {
    h.run((s) => s.updateDeckMeta('d1', { folderId: 'f2' }));
    expect(h.store.getFolder('f1')!.deckIds).toEqual([]);
    expect(h.store.getFolder('f2')!.deckIds).toEqual(['d1']);
    expect(h.store.getDeck('d1')!.folderId).toBe('f2');
  });

  it('assignDeckToFolder moves and unassigns', () => {
    h.run((s) => s.assignDeckToFolder('d1', 'f2'));
    expect(h.store.getFolder('f2')!.deckIds).toEqual(['d1']);
    h.run((s) => s.assignDeckToFolder('d1', undefined));
    expect(h.store.getFolder('f2')!.deckIds).toEqual([]);
    expect(h.store.getFolder('f1')!.deckIds).toEqual([]);
    expect(h.store.getDeck('d1')!.folderId).toBeUndefined();
  });

  it('deleteDeck removes the deck and its folder references', () => {
    h.run((s) => s.deleteDeck('d1'));
    expect(h.store.decks).toEqual([]);
    expect(h.store.getFolder('f1')!.deckIds).toEqual([]);
  });
});

describe('cards', () => {
  beforeEach(() => {
    seed({ decks: [makeDeck({ id: 'd', cards: [makeCard({ id: 'a', createdAt: 1 }), makeCard({ id: 'b', createdAt: 2 }), makeCard({ id: 'c', createdAt: 3 })] })] });
    h = mountStore();
  });
  const ids = () => h.store.getDeck('d')!.cards.map((c) => c.id);

  it('addCard prepends a trimmed new card with default scheduling', () => {
    const c = h.run((s) => s.addCard('d', '  Dr X £100 | Cr Y £100 ', ' back ', ['t']));
    expect(ids()[0]).toBe(c.id);
    expect(c).toMatchObject({ front: 'Dr X £100 | Cr Y £100', back: 'back', state: 'new', reps: 0, easeFactor: 2.5, tags: ['t'], history: [] });
    expect(h.store.getDeck('d')!.updatedAt).toBe(NOW);
  });

  it('appendCards adds to the end', () => {
    h.run((s) => s.appendCards('d', parsed(2)));
    expect(ids().slice(0, 3)).toEqual(['a', 'b', 'c']);
    expect(ids()).toHaveLength(5);
  });

  it('updateCard / updateCards patch only the targeted cards', () => {
    h.run((s) => s.updateCard('d', 'a', { front: 'edited', tags: ['x'] }));
    expect(h.store.getDeck('d')!.cards[0]).toMatchObject({ front: 'edited', tags: ['x'] });
    h.run((s) => s.updateCards('d', ['b', 'c'], { starred: true, hidden: true }));
    expect(h.store.getDeck('d')!.cards.map((c) => [c.starred, c.hidden])).toEqual([[false, false], [true, true], [true, true]]);
  });

  it('deleteCards returns the removed cards and restoreCards re-inserts by createdAt without duplicating', () => {
    const removed = h.run((s) => s.deleteCards('d', ['a', 'c']));
    expect(removed.map((c) => c.id)).toEqual(['a', 'c']);
    expect(ids()).toEqual(['b']);
    h.run((s) => s.restoreCards('d', [...removed, makeCard({ id: 'b' })]));
    expect(ids()).toEqual(['a', 'b', 'c']);
  });

  it('deleting the last card leaves a valid empty deck', () => {
    h.run((s) => s.deleteCards('d', ['a', 'b', 'c']));
    expect(h.store.getDeck('d')).toBeDefined();
    expect(ids()).toEqual([]);
  });

  it('updateDeckCards replaces the whole card list', () => {
    h.run((s) => s.updateDeckCards('d', [makeCard({ id: 'z' })]));
    expect(ids()).toEqual(['z']);
  });

  it('resetCards resets scheduling and history for given ids or all', () => {
    h.run((s) => s.answerCard('d', 'a', 3, NOW));
    expect(h.store.getDeck('d')!.cards[0].history).toHaveLength(1);
    h.run((s) => s.resetCards('d', ['a']));
    expect(h.store.getDeck('d')!.cards[0]).toMatchObject({ state: 'new', reps: 0, history: [] });
    h.run((s) => s.answerCard('d', 'b', 3, NOW));
    h.run((s) => s.resetCards('d', 'all'));
    expect(h.store.getDeck('d')!.cards.every((c) => c.history!.length === 0 && c.state === 'new')).toBe(true);
  });

  it('operations on unknown deck ids are no-ops', () => {
    const before = h.store.data;
    h.run((s) => s.addCard('missing', 'q', 'a'));
    h.run((s) => s.updateCard('missing', 'a', { front: 'x' }));
    expect(h.store.decks).toEqual(before.decks);
  });
});

describe('grading and the review log', () => {
  beforeEach(() => {
    seed({ decks: [makeDeck({ id: 'd', cards: [makeCard({ id: 'a' }), makeCard({ id: 'b', state: 'review', reps: 3, interval: 6, dueDate: '2026-03-10' })] })] });
    h = mountStore();
  });

  it('answerCard applies schedule(), appends one log entry, bumps daily counters and stats', () => {
    const before = h.store.getDeck('d')!.cards[0];
    const res = h.run((s) => s.answerCard('d', 'a', 3, NOW))!;
    const expected = schedule(before, 3, NOW);
    expect(res.updated).toEqual(expected);
    const after = h.store.getDeck('d')!.cards[0];
    expect(after).toEqual(expected);
    expect(after.history).toHaveLength(1);
    expect(after.history![0]).toMatchObject({ t: NOW, r: 3, s: 'new' });
    expect(h.store.getDeck('d')!.daily).toMatchObject({ date: srsToday(NOW), newDone: 1, reviewDone: 0 });
    expect(h.store.getDeck('d')!.updatedAt).toBe(NOW);
    expect(h.store.data.stats.days[srsToday(NOW)]).toBe(1);
    expect(res.token).toMatchObject({ deckId: 'd', statsDay: srsToday(NOW), statsPrev: undefined });
  });

  it('reviewing a review-state card counts as a review, not a new card', () => {
    h.run((s) => s.answerCard('d', 'b', 4, NOW));
    expect(h.store.getDeck('d')!.daily).toMatchObject({ newDone: 0, reviewDone: 1 });
  });

  it('answerCard returns null for unknown deck or card and changes nothing', () => {
    const before = h.store.data;
    expect(h.run((s) => s.answerCard('nope', 'a', 3, NOW))).toBeNull();
    expect(h.run((s) => s.answerCard('d', 'nope', 3, NOW))).toBeNull();
    expect(h.store.data).toBe(before);
  });

  it('keeps the review history capped at the 60 most recent entries and never touches other cards', () => {
    for (let i = 0; i < 65; i++) h.run((s) => s.answerCard('d', 'a', 3, NOW + i * 1000));
    const hist = h.store.getDeck('d')!.cards[0].history!;
    expect(hist).toHaveLength(60);
    expect(hist[0].t).toBe(NOW + 5 * 1000);
    expect(hist.at(-1)!.t).toBe(NOW + 64 * 1000);
    expect(h.store.getDeck('d')!.cards[1].history).toEqual([]);
    expect(h.store.data.stats.days[srsToday(NOW)]).toBe(65);
  });

  it('undoAnswer restores card, daily counters and stats (removing the day when it did not exist)', () => {
    const card0 = h.store.getDeck('d')!.cards[0];
    const daily0 = h.store.getDeck('d')!.daily;
    const { token } = h.run((s) => s.answerCard('d', 'a', 3, NOW))!;
    h.run((s) => s.undoAnswer(token));
    expect(h.store.getDeck('d')!.cards[0]).toEqual(card0);
    expect(h.store.getDeck('d')!.daily).toEqual(daily0);
    expect(h.store.data.stats.days[srsToday(NOW)]).toBeUndefined();
  });

  it('undoAnswer restores the previous stats count when the day already had reviews', () => {
    h.run((s) => s.answerCard('d', 'b', 3, NOW));
    const { token } = h.run((s) => s.answerCard('d', 'a', 3, NOW + 1))!;
    expect(h.store.data.stats.days[srsToday(NOW)]).toBe(2);
    h.run((s) => s.undoAnswer(token));
    expect(h.store.data.stats.days[srsToday(NOW)]).toBe(1);
  });

  it('A4-1 FIXED: undoAnswer restores scheduling only and keeps content edits made after the review', () => {
    const card0 = h.store.getDeck('d')!.cards[0];
    const { token } = h.run((s) => s.answerCard('d', 'a', 3, NOW))!;
    h.run((s) => s.updateCard('d', 'a', { front: 'EDITED DURING REVIEW', back: 'new back', tags: ['kept'], starred: true, hidden: true }));
    h.run((s) => s.undoAnswer(token));
    const c = h.store.getDeck('d')!.cards[0];
    expect(c).toMatchObject({ front: 'EDITED DURING REVIEW', back: 'new back', tags: ['kept'], starred: true, hidden: true });
    expect(c).toMatchObject({
      reps: card0.reps, interval: card0.interval, easeFactor: card0.easeFactor, dueDate: card0.dueDate,
      state: card0.state, lapses: card0.lapses, history: card0.history,
    });
  });
  it('extendLimits bumps only the requested bonus for today', () => {
    h.run((s) => s.extendLimits('d', 'new', 5));
    h.run((s) => s.extendLimits('d', 'review', 7));
    h.run((s) => s.extendLimits('d', 'new', 1));
    expect(h.store.getDeck('d')!.daily).toMatchObject({ newBonus: 6, reviewBonus: 7 });
  });

  it('addMatchScore keeps the 30 fastest scores sorted ascending', () => {
    for (let i = 40; i > 0; i--) h.run((s) => s.addMatchScore('d', { ms: i * 100, at: i, pairs: 6 }));
    const scores = h.store.getDeck('d')!.matchScores;
    expect(scores).toHaveLength(30);
    expect(scores[0].ms).toBe(100);
    expect(scores[29].ms).toBe(3000);
  });
});

describe('replaceAll', () => {
  it('swaps the entire data set', () => {
    h = mountStore();
    h.run((s) => s.replaceAll({ version: 1, decks: [makeDeck({ id: 'r' })], folders: [], stats: { days: { '2026-01-01': 9 } } }));
    expect(h.store.decks.map((d) => d.id)).toEqual(['r']);
    expect(h.store.data.stats.days['2026-01-01']).toBe(9);
  });
});

describe('persistence', () => {
  beforeEach(() => {
    seed({ decks: [makeDeck({ id: 'd', cards: [makeCard({ id: 'a' })] })] });
    h = mountStore();
    advance(300, vi);
  });

  it('debounces writes to 250ms after the latest change', () => {
    h.run((s) => s.addCard('d', 'q1', 'a1'));
    advance(200, vi);
    h.run((s) => s.addCard('d', 'q2', 'a2'));
    advance(200, vi);
    expect(stored().decks[0].cards).toHaveLength(1);
    advance(100, vi);
    expect(stored().decks[0].cards).toHaveLength(3);
  });

  it('pagehide flushes immediately', () => {
    h.run((s) => s.addCard('d', 'q1', 'a1'));
    expect(stored().decks[0].cards).toHaveLength(1);
    window.dispatchEvent(new Event('pagehide'));
    expect(stored().decks[0].cards).toHaveLength(2);
  });

  it('saveError turns true when storage is full and recovers on the next successful save', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    h.run((s) => s.addCard('d', 'q1', 'a1'));
    advance(300, vi);
    expect(h.store.saveError).toBe(true);
    expect(h.store.getDeck('d')!.cards).toHaveLength(2); // in-memory state is kept
    spy.mockRestore();
    h.run((s) => s.addCard('d', 'q2', 'a2'));
    advance(300, vi);
    expect(h.store.saveError).toBe(false);
    expect(stored().decks[0].cards).toHaveLength(3);
  });

  it('persists grading including the review log', () => {
    h.run((s) => s.answerCard('d', 'a', 3, NOW));
    window.dispatchEvent(new Event('pagehide'));
    const c = stored().decks[0].cards[0];
    expect(c.history).toHaveLength(1);
    expect(c.history[0]).toMatchObject({ t: NOW, r: 3 });
    expect(stored().stats.days[srsToday(NOW)]).toBe(1);
  });
});

describe('unreadable stored data', () => {
  it('A3-1 FIXED: corrupted JSON is quarantined, the demo deck is shown, and the payload is not overwritten by the app merely running', () => {
    const raw = '{"decks":[{"id":"precious"';
    localStorage.setItem(STORAGE_KEY, raw);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    h = mountStore();
    expect(h.store.decks).toHaveLength(1);
    expect(h.store.decks[0].id).not.toBe('precious');
    advance(300, vi);
    expect(localStorage.getItem(STORAGE_KEY)).toBe(raw);
    const q = Object.keys(localStorage).filter((k) => k.startsWith('recall.data.corrupted.'));
    expect(q).toHaveLength(1);
    expect(localStorage.getItem(q[0])).toBe(raw);
  });
});
