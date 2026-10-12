import { describe, expect, it } from 'vitest';
import { validateChangeset, applyChangesetSafely } from './validate';
import { createEmptyState } from './merge';
import type { SyncChangeset } from './types';

describe('Defensive Changeset Validation & Rejection Safety', () => {
  const validChangeset: SyncChangeset = {
    schemaVersion: 1,
    clientCursor: { hlc: '0000000003e8:0000:node-1', wallTime: 1000 },
    folders: [],
    decks: [],
    cards: [],
    reviewLogs: [],
  };

  it('accepts well-formed changeset', () => {
    const res = validateChangeset(validChangeset);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.data.schemaVersion).toBe(1);
    }
  });

  it('rejects null, undefined, primitive, and empty payloads without throwing', () => {
    expect(validateChangeset(null).ok).toBe(false);
    expect(validateChangeset(undefined).ok).toBe(false);
    expect(validateChangeset('hello world').ok).toBe(false);
    expect(validateChangeset(42).ok).toBe(false);
    expect(validateChangeset([]).ok).toBe(false);
    expect(validateChangeset({}).ok).toBe(false);
  });

  it('rejects unsupported schema versions', () => {
    const res = validateChangeset({ ...validChangeset, schemaVersion: 99 });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.rejection.reason).toBe('INVALID_SCHEMA_VERSION');
    }
  });

  it('rejects corrupted cursor formats', () => {
    const res1 = validateChangeset({ ...validChangeset, clientCursor: null });
    expect(res1.ok).toBe(false);
    if (!res1.ok) {
      expect(res1.rejection.reason).toBe('CORRUPTED_CURSOR');
    }

    const res2 = validateChangeset({
      ...validChangeset,
      clientCursor: { hlc: 12345, wallTime: 'not-a-number' },
    });
    expect(res2.ok).toBe(false);
    if (!res2.ok) {
      expect(res2.rejection.reason).toBe('CORRUPTED_CURSOR');
    }
  });

  it('rejects non-array collections', () => {
    const res = validateChangeset({ ...validChangeset, cards: 'not-an-array' });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.rejection.reason).toBe('MALFORMED_PAYLOAD');
    }
  });

  it('rejects corrupted card records', () => {
    const corruptedCard = { id: 123, front: true }; // Invalid types
    const res = validateChangeset({ ...validChangeset, cards: [corruptedCard] });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.rejection.reason).toBe('CORRUPTED_RECORD');
    }
  });

  it('rejects corrupted review log records (e.g. invalid rating)', () => {
    const corruptedLog = {
      id: 'log-1',
      cardId: 'c1',
      reviewedAt: 1000,
      rating: 5, // Rating must be 1 | 2 | 3 | 4
      hlc: '0000000003e8:0000:n1',
    };
    const res = validateChangeset({ ...validChangeset, reviewLogs: [corruptedLog] });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.rejection.reason).toBe('CORRUPTED_REVIEW_LOG');
    }
  });

  it('applyChangesetSafely returns typed rejection on garbage input without throwing', () => {
    const state = createEmptyState('dev-1');
    const garbageInputs = [
      null,
      undefined,
      'gibberish',
      { foo: 'bar' },
      { schemaVersion: 1, cards: [{ id: null }] },
      { schemaVersion: 1, clientCursor: { hlc: 'valid:0000:n1', wallTime: 1000 }, cards: [{}] },
    ];

    for (const garbage of garbageInputs) {
      expect(() => {
        const res = applyChangesetSafely(state, garbage);
        expect(res.ok).toBe(false);
        if (!res.ok) {
          expect(res.rejection).toBeDefined();
        }
      }).not.toThrow();
    }
  });
});
