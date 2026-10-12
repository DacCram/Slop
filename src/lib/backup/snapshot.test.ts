import { describe, it, expect } from 'vitest';
import {
  buildSnapshot,
  verifySnapshot,
  serializeSnapshot,
  parseSnapshot,
  canonicalJson,
  sha256,
  CURRENT_SCHEMA_VERSION,
  type SnapshotPayload,
} from './snapshot';
import type { Deck, SRSCard } from '../../types';

function createSampleDeck(): Deck {
  const card: SRSCard = {
    id: 'card-1',
    front: 'What is IAS 1?',
    back: 'Presentation of Financial Statements',
    reps: 3,
    interval: 10,
    easeFactor: 2.5,
    dueDate: '2026-10-22',
    state: 'review',
    lapses: 0,
    history: [
      { t: 1700000000000, r: 3, ivl: 1, ef: 2.5, s: 'learning' },
      { t: 1700086400000, r: 4, ivl: 6, ef: 2.6, s: 'review' },
    ],
  };

  return {
    id: 'deck-far',
    name: 'Financial Accounting Standards',
    createdAt: 1700000000000,
    updatedAt: 1700086400000,
    cards: [card],
    settings: { newPerDay: 20, reviewsPerDay: 50 },
    daily: {
      date: '2026-10-12',
      newDone: 0,
      reviewDone: 2,
      newBonus: 0,
      reviewBonus: 0,
    },
    matchScores: [],
  };
}

describe('Snapshot Core (snapshot.ts)', () => {
  describe('Canonical JSON & SHA-256 Checksums', () => {
    it('produces identical canonical JSON strings regardless of key insertion order', () => {
      const objA = { z: 1, a: 2, m: { nestedB: true, nestedA: 'val' } };
      const objB = { a: 2, m: { nestedA: 'val', nestedB: true }, z: 1 };

      expect(canonicalJson(objA)).toBe(canonicalJson(objB));
      expect(canonicalJson(objA)).toBe('{"a":2,"m":{"nestedA":"val","nestedB":true},"z":1}');
    });

    it('correctly canonicalizes arrays containing null, booleans, and nested objects with unsorted keys', () => {
      const complex = [null, false, { d: 4, c: 3 }];
      expect(canonicalJson(complex)).toBe('[null,false,{"c":3,"d":4}]');
    });

    it('safely handles non-object inputs in verifySnapshot without throwing', () => {
      expect(verifySnapshot(null)).toBe(false);
      expect(verifySnapshot(undefined)).toBe(false);
      expect(verifySnapshot('not an object')).toBe(false);
      expect(verifySnapshot({})).toBe(false);
      expect(verifySnapshot({ data: {}, checksum: 'abc' })).toBe(false); // missing schemaVersion
    });

    it('computes exact standard SHA-256 checksums matching FIPS 180-4 test vectors', () => {
      expect(sha256('hello')).toBe('2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824');
      expect(sha256('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
    });

    it('computes deterministic checksum for UTF-8 accounting currencies like £1,200', () => {
      const hash1 = sha256('Dr Purchases £1,200 | Cr Cash £1,200');
      const hash2 = sha256('Dr Purchases £1,200 | Cr Cash £1,200');
      expect(hash1).toBe(hash2);
      expect(hash1).toMatch(/^[0-9a-f]{64}$/);
    });
  });

  describe('buildSnapshot and verifySnapshot', () => {
    it('builds a snapshot and verifies cleanly', () => {
      const deck = createSampleDeck();
      const payload: SnapshotPayload = {
        version: CURRENT_SCHEMA_VERSION,
        folders: [],
        decks: [deck],
      };

      const snapshot = buildSnapshot(payload, { id: 'snap-1', createdAt: 1728000000000 });

      expect(snapshot.id).toBe('snap-1');
      expect(snapshot.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
      expect(snapshot.checksum).toMatch(/^[0-9a-f]{64}$/);
      expect(verifySnapshot(snapshot)).toBe(true);
    });

    it('detects a single character change in a card front', () => {
      const deck = createSampleDeck();
      const snapshot = buildSnapshot({
        version: CURRENT_SCHEMA_VERSION,
        folders: [],
        decks: [deck],
      });

      expect(verifySnapshot(snapshot)).toBe(true);

      // Mutate one character
      snapshot.data.decks[0].cards[0].front = 'What is IAS 1? '; // extra space
      expect(verifySnapshot(snapshot)).toBe(false);
    });

    it('detects a change in card scheduling interval or ease factor', () => {
      const deck = createSampleDeck();
      const snapshot = buildSnapshot({
        version: CURRENT_SCHEMA_VERSION,
        folders: [],
        decks: [deck],
      });

      expect(verifySnapshot(snapshot)).toBe(true);

      snapshot.data.decks[0].cards[0].interval = 11; // was 10
      expect(verifySnapshot(snapshot)).toBe(false);
    });

    it('detects a change in review log history entry', () => {
      const deck = createSampleDeck();
      const snapshot = buildSnapshot({
        version: CURRENT_SCHEMA_VERSION,
        folders: [],
        decks: [deck],
      });

      expect(verifySnapshot(snapshot)).toBe(true);

      snapshot.data.decks[0].cards[0].history![0].r = 1; // altered rating
      expect(verifySnapshot(snapshot)).toBe(false);
    });
  });

  describe('Serialization & Schema Version Guard', () => {
    it('serializes and parses a snapshot round-trip without loss', () => {
      const deck = createSampleDeck();
      const snapshot = buildSnapshot({
        version: CURRENT_SCHEMA_VERSION,
        folders: [],
        decks: [deck],
      });

      const serialized = serializeSnapshot(snapshot);
      expect(typeof serialized).toBe('string');

      const parsed = parseSnapshot(serialized);
      expect(parsed).toEqual(snapshot);
      expect(verifySnapshot(parsed)).toBe(true);
    });

    it('refuses to parse snapshots with newer unsupported schema versions', () => {
      const deck = createSampleDeck();
      const snapshot = buildSnapshot({
        version: CURRENT_SCHEMA_VERSION,
        folders: [],
        decks: [deck],
      });

      // Alter schema version to a future version
      snapshot.schemaVersion = 99;
      const serialized = JSON.stringify(snapshot);

      expect(() => parseSnapshot(serialized)).toThrow(/Unsupported schema version: 99/i);
    });

    it('rejects malformed non-JSON strings', () => {
      expect(() => parseSnapshot('invalid json {[[')).toThrow();
    });
  });

  describe('Legitimate Empty and Zero Values', () => {
    it('handles empty folders, empty decks, and cards with 0 values without error', () => {
      const emptyPayload: SnapshotPayload = {
        version: CURRENT_SCHEMA_VERSION,
        folders: [],
        decks: [],
      };

      const snapshot = buildSnapshot(emptyPayload);
      expect(verifySnapshot(snapshot)).toBe(true);
      expect(snapshot.data.decks).toEqual([]);
      expect(snapshot.data.folders).toEqual([]);
    });

    it('preserves cards with 0 reps, 0 interval, and 0 lapses', () => {
      const card: SRSCard = {
        id: 'new-card',
        front: 'Q',
        back: 'A',
        reps: 0,
        interval: 0,
        easeFactor: 2.5,
        dueDate: '2026-10-12',
        state: 'new',
        lapses: 0,
      };

      const snapshot = buildSnapshot({
        version: CURRENT_SCHEMA_VERSION,
        folders: [],
        decks: [
          {
            id: 'd1',
            name: 'D1',
            createdAt: 1000,
            updatedAt: 1000,
            cards: [card],
            settings: { newPerDay: 0, reviewsPerDay: 0 },
            daily: { date: '2026-10-12', newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
            matchScores: [],
          },
        ],
      });

      expect(verifySnapshot(snapshot)).toBe(true);
      expect(snapshot.data.decks[0].cards[0].reps).toBe(0);
      expect(snapshot.data.decks[0].cards[0].interval).toBe(0);
      expect(snapshot.data.decks[0].cards[0].lapses).toBe(0);
    });
  });
});
