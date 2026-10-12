// @vitest-environment jsdom
/**
 * PART 1 - CHARACTERISATION: current localStorage-backed data behaviour (load / save / normalise / prefs).
 * These lock what the app does TODAY. Tests tagged KNOWN DEFECT document behaviour that red-team
 * flagged (docs/ux/redteam.md); they are intentionally changed, with a commit message, by the
 * dedicated fix commits, never silently.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  STORAGE_KEY,
  loadData,
  normalizeCard,
  normalizeData,
  normalizeDeck,
  normalizeFolder,
  parseBackup,
  readPref,
  saveData,
  writePref,
} from '../../src/lib/storage';
import { HOSTILE_TEXTS, legacyBlob, makeCard, makeDeck } from '../helpers/fixtures';

beforeEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});

describe('loadData: missing storage', () => {
  it('returns the demo deck, three default folders and empty stats', () => {
    const d = loadData();
    expect(d.version).toBe(1);
    expect(d.decks).toHaveLength(1);
    expect(d.decks[0].cards.length).toBeGreaterThan(10);
    expect(d.decks[0].folderId).toBe('folder-fin-accounting');
    expect(d.folders!.map((f) => f.id)).toEqual(['folder-fin-accounting', 'folder-commercial-law', 'folder-macro-econ']);
    expect(d.folders![0].deckIds).toEqual([d.decks[0].id]);
    expect(d.stats).toEqual({ days: {} });
  });

  it('does not write anything by itself', () => {
    loadData();
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
  });
});

describe('loadData: round trip', () => {
  it('save then load yields identical data', () => {
    const deck = makeDeck({ id: 'd1', folderId: 'f1', cards: [makeCard({ id: 'c1', front: 'Q', back: 'A' })] });
    const data = {
      version: 1 as const,
      decks: [deck],
      folders: [{ id: 'f1', name: 'Course', color: 'indigo', deckIds: ['d1'], createdAt: '2026-01-01T00:00:00.000Z' }],
      stats: { days: { '2026-03-10': 4 } },
    };
    expect(saveData(data)).toBe(true);
    const first = loadData();
    expect(first.decks[0].cards[0]).toMatchObject({ id: 'c1', front: 'Q', back: 'A', hidden: false, step: 0, relearning: false });
    expect(first.folders![0]).toMatchObject({ id: 'f1', name: 'Course', deckIds: ['d1'] });
    expect(first.stats).toEqual(data.stats);
    expect(saveData(first)).toBe(true);
    expect(loadData()).toEqual(first); // normalisation is idempotent
  });

  it('keeps an empty-but-valid store empty (no demo reseed after deleting everything)', () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, decks: [], folders: [], stats: { days: {} } }));
    const d = loadData();
    expect(d.decks).toEqual([]);
    expect(d.folders).toHaveLength(3); // default folders seeded when none exist (current behaviour)
    expect(d.folders!.every((f) => f.deckIds.length === 0)).toBe(true);
  });

  it('a deck with zero cards survives load', () => {
    localStorage.setItem(STORAGE_KEY, legacyBlob({ decks: [makeDeck({ id: 'z', cards: [] })] }));
    const d = loadData();
    expect(d.decks).toHaveLength(1);
    expect(d.decks[0].cards).toEqual([]);
  });
});

describe('loadData: corrupted / hostile stored data', () => {
  it('unparseable JSON currently falls back to the demo deck', () => {
    localStorage.setItem(STORAGE_KEY, '{"decks":[{"id":"x"');
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const d = loadData();
    expect(d.decks).toHaveLength(1);
    expect(d.decks[0].name).not.toBe('x');
  });

  it('valid JSON of the wrong shape currently falls back to the demo deck', () => {
    for (const raw of ['null', '42', '"str"', '[]', '{"decks":"nope"}', '{}']) {
      localStorage.setItem(STORAGE_KEY, raw);
      const d = loadData();
      expect(d.decks).toHaveLength(1);
      expect(d.folders).toHaveLength(3);
    }
  });

  it('empty string stored is treated like missing', () => {
    localStorage.setItem(STORAGE_KEY, '');
    expect(loadData().decks).toHaveLength(1);
  });

  it('does not pollute Object.prototype through stats.days (A3-2 characterised: key silently dropped)', () => {
    localStorage.setItem(STORAGE_KEY, '{"decks":[],"stats":{"days":{"__proto__":5,"constructor":3,"2026-01-01":2}}}');
    const d = loadData();
    expect(({} as Record<string, unknown>)['polluted']).toBeUndefined();
    expect(Object.getPrototypeOf(d.stats.days)).toBe(Object.prototype);
    expect(d.stats.days['2026-01-01']).toBe(2);
    expect(d.stats.days['constructor' as string]).toBe(3);
  });

  it('A3-3 FIXED: duplicate ids get a fresh id on load (first keeps its id); no card is dropped or edited', () => {
    const cards = [makeCard({ id: 'dup', front: 'one', back: 'a' }), makeCard({ id: 'dup', front: 'two', back: 'b' })];
    const other = makeDeck({ id: 'd2', cards: [makeCard({ id: 'dup', front: 'three', back: 'c' })] });
    localStorage.setItem(STORAGE_KEY, legacyBlob({ decks: [makeDeck({ id: 'd', cards }), other, makeDeck({ id: 'd' })] }));
    const d = loadData();
    const all = d.decks.flatMap((x) => x.cards);
    expect(all.map((c) => c.front)).toEqual(['one', 'two', 'three']);
    expect(all[0].id).toBe('dup');
    expect(new Set(all.map((c) => c.id)).size).toBe(3);
    expect(new Set(d.decks.map((x) => x.id)).size).toBe(3);
    expect(d.decks[0].id).toBe('d');
  });

  it('A3-5 FIXED: folder deckIds that point at missing decks (or repeat) are removed on load', () => {
    localStorage.setItem(
      STORAGE_KEY,
      legacyBlob({
        decks: [makeDeck({ id: 'd1' })],
        folders: [{ id: 'f', name: 'F', deckIds: ['d1', 'ghost', 'd1'], createdAt: 'x' }],
      }),
    );
    expect(loadData().folders![0].deckIds).toEqual(['d1']);
  });
  it('KNOWN DEFECT A3-4: fractional reps/interval are kept unrounded', () => {
    const card = { ...makeCard({ id: 'c' }), reps: 2.5, interval: 3.7 };
    localStorage.setItem(STORAGE_KEY, legacyBlob({ decks: [makeDeck({ id: 'd', cards: [card] })] }));
    const c = loadData().decks[0].cards[0];
    expect(c.reps).toBe(2.5);
    expect(c.interval).toBe(3.7);
  });
});

describe('normalisation of legacy-shaped data', () => {
  it('seeds default folders and assigns the first deck when an old store has no folders', () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ decks: [makeDeck({ id: 'a' }), makeDeck({ id: 'b' })], stats: { days: {} } }));
    const d = loadData();
    expect(d.folders![0].deckIds).toEqual(['a']);
    expect(d.decks[0].folderId).toBe('folder-fin-accounting');
    expect(d.decks[1].folderId).toBeUndefined();
  });

  it('fills missing deck settings, daily counters and match scores with defaults', () => {
    const deck = normalizeDeck({ id: 'x', name: 'N', cards: [] })!;
    expect(deck.settings).toEqual({ newPerDay: 20, reviewsPerDay: 200 });
    expect(deck.daily).toMatchObject({ newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 });
    expect(deck.matchScores).toEqual([]);
    expect(deck.title).toBe('N');
  });

  it('allows a legitimate zero for newPerDay / reviewsPerDay', () => {
    const deck = normalizeDeck({ id: 'x', name: 'N', cards: [], settings: { newPerDay: 0, reviewsPerDay: 0 } })!;
    expect(deck.settings).toEqual({ newPerDay: 0, reviewsPerDay: 0 });
  });

  it('migrates legacy card fields: suspended->hidden, invalid state->new, ease floor, negatives clamp', () => {
    const c = normalizeCard({ id: 'c', front: 'f', back: 'b', suspended: true, state: 'weird', easeFactor: 0.2, reps: -4, interval: -1, dueDate: 'tomorrow' })!;
    expect(c.hidden).toBe(true);
    expect(c.state).toBe('new');
    expect(c.easeFactor).toBe(1.3);
    expect(c.reps).toBe(0);
    expect(c.interval).toBe(0);
    expect(c.dueDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('drops cards that have neither front nor back, keeps cards with only one side', () => {
    expect(normalizeCard({ id: 'c', front: '  ', back: '' })).toBeNull();
    expect(normalizeCard({ id: 'c', front: 'only front', back: '' })).not.toBeNull();
    expect(normalizeCard({ id: 'c', front: '', back: 'only back' })).not.toBeNull();
    expect(normalizeCard('nope')).toBeNull();
    expect(normalizeCard(null)).toBeNull();
  });

  it('assigns a fresh id when an id is missing', () => {
    const a = normalizeCard({ front: 'f', back: 'b' })!;
    const b = normalizeCard({ front: 'f', back: 'b' })!;
    expect(a.id).toBeTruthy();
    expect(a.id).not.toBe(b.id);
  });

  it('keeps review history entries untouched', () => {
    const history = [{ t: 1, r: 3, ivl: 1, ef: 2.5, s: 'new' }, { t: 2, r: 1, ivl: 0, ef: 2.3, s: 'review' }];
    expect(normalizeCard({ id: 'c', front: 'f', back: 'b', history })!.history).toEqual(history);
  });

  it('folders: nameless folders are dropped, optional newPerDay setting is kept (0 allowed)', () => {
    expect(normalizeFolder({ id: 'f', name: '   ' })).toBeNull();
    expect(normalizeFolder({ id: 'f', name: 'X', settings: { newPerDay: 0 } })!.settings).toEqual({ newPerDay: 0 });
    expect(normalizeFolder({ id: 'f', name: 'X', settings: {} })!.settings).toBeUndefined();
  });

  it('normalizeData rejects non-objects and missing decks; rewrites version to 1', () => {
    expect(normalizeData(null)).toBeNull();
    expect(normalizeData({ decks: 'x' })).toBeNull();
    expect(normalizeData({ version: 99, decks: [] })!.version).toBe(1);
  });

  it('stats.days keeps only numeric values', () => {
    const d = normalizeData({ decks: [], stats: { days: { a: 1, b: 'x', c: null } } })!;
    expect(d.stats.days).toEqual({ a: 1 });
  });

  it('match scores without a numeric ms are discarded', () => {
    const deck = normalizeDeck({ id: 'x', name: 'N', cards: [], matchScores: [{ ms: 5, at: 1, pairs: 2 }, { ms: 'x' }, null] })!;
    expect(deck.matchScores).toEqual([{ ms: 5, at: 1, pairs: 2 }]);
  });
});

describe('user content fidelity through save and load', () => {
  it('stores accounting content and hostile text byte-for-byte (outer whitespace is trimmed)', () => {
    const cards = HOSTILE_TEXTS.map((t, i) => makeCard({ id: 'c' + i, front: t, back: t + ' / £1,200' }));
    saveData({ version: 1, decks: [makeDeck({ id: 'd', cards })], folders: [], stats: { days: {} } });
    const loaded = loadData().decks[0].cards;
    HOSTILE_TEXTS.forEach((t, i) => {
      expect(loaded[i].front).toBe(t.trim());
      expect(loaded[i].back).toBe((t + ' / £1,200').trim());
    });
  });

  it('currently trims leading/trailing whitespace of card text on load (flagged in docs/ux/local-first.md)', () => {
    const c = normalizeCard({ id: 'c', front: '  Dr Cash £100 | Cr Sales £100  ', back: '\n x \n' })!;
    expect(c.front).toBe('Dr Cash £100 | Cr Sales £100');
    expect(c.back).toBe('x');
  });
});

describe('saveData', () => {
  it('returns false (and does not throw) when storage is full', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    expect(saveData({ version: 1, decks: [], folders: [], stats: { days: {} } })).toBe(false);
  });

  it('writes plain JSON under the versioned key', () => {
    saveData({ version: 1, decks: [], folders: [], stats: { days: {} } });
    expect(STORAGE_KEY).toBe('recall.data.v1');
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).toEqual({ version: 1, decks: [], folders: [], stats: { days: {} } });
  });
});

describe('preferences (readPref / writePref)', () => {
  it('round trips and removes on null', () => {
    writePref('recall.theme', 'dark');
    expect(readPref('recall.theme')).toBe('dark');
    writePref('recall.theme', null);
    expect(readPref('recall.theme')).toBeNull();
  });

  it('readPref returns null and writePref is silent when storage throws', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('denied');
    });
    expect(readPref('k')).toBeNull();
    expect(() => writePref('k', 'v')).not.toThrow();
  });
});

describe('parseBackup', () => {
  it('accepts a full backup, a bare deck and an array of decks', () => {
    const deck = makeDeck({ id: 'd', cards: [makeCard({ id: 'c' })] });
    expect(parseBackup(JSON.stringify({ decks: [deck], folders: [] })).decks).toHaveLength(1);
    expect(parseBackup(JSON.stringify(deck)).decks).toHaveLength(1);
    expect(parseBackup(JSON.stringify([deck, deck])).decks).toHaveLength(2);
    expect(parseBackup('{"nothing":true}').decks).toEqual([]);
  });

  it('throws on invalid JSON', () => {
    expect(() => parseBackup('{')).toThrow();
  });
});
