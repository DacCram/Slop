import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import type { Deck, Folder, SRSCard, Rating } from '../../src/types';
import { schedule, reviewIntervals } from '../../src/lib/sm2';
import { getDeckCounts, getQueueCounts } from '../../src/lib/counts';
import {
  oracleSchedule,
  oracleReviewIntervals,
  oracleDeckCounts,
  oracleQueueCounts,
} from './oracle';

describe('Adversarial Test Lab: Model-Based Differential Oracle Tests', () => {
  // --------------------------------------------------------------------------
  // 1. SM-2 Review Intervals Differential Test
  // --------------------------------------------------------------------------
  it('Differential: reviewIntervals matches oracle on 1,000 arbitrary inputs', () => {
    fc.assert(
      fc.property(
        fc.record({
          reps: fc.integer({ min: 0, max: 100 }),
          interval: fc.integer({ min: 0, max: 10_000 }),
          easeFactor: fc.double({ min: 1.3, max: 3.5, noNaN: true }),
        }),
        (card) => {
          const prod = reviewIntervals(card);
          const oracle = oracleReviewIntervals(card);
          expect(prod).toEqual(oracle);
        },
      ),
      { numRuns: 1000 },
    );
  });

  // --------------------------------------------------------------------------
  // 2. SM-2 Scheduling Differential Test
  // --------------------------------------------------------------------------
  it('Differential: schedule matches oracle on 2,500 arbitrary card states and ratings', () => {
    const cardArbitrary = fc.record({
      id: fc.string({ minLength: 1, maxLength: 10 }),
      front: fc.string({ maxLength: 50 }),
      back: fc.string({ maxLength: 50 }),
      state: fc.constantFrom('new', 'learning', 'review') as fc.Arbitrary<'new' | 'learning' | 'review'>,
      reps: fc.integer({ min: 0, max: 50 }),
      interval: fc.integer({ min: 0, max: 5000 }),
      easeFactor: fc.double({ min: 1.3, max: 3.5, noNaN: true }),
      dueDate: fc.constant('2026-10-12'),
      dueAt: fc.option(fc.integer({ min: 1700000000000, max: 1800000000000 }), { nil: undefined }),
      step: fc.integer({ min: 0, max: 2 }),
      relearning: fc.boolean(),
      lapses: fc.integer({ min: 0, max: 10 }),
      history: fc.constant([]),
    }) as fc.Arbitrary<SRSCard>;

    fc.assert(
      fc.property(
        cardArbitrary,
        fc.constantFrom(1, 2, 3, 4) as fc.Arbitrary<Rating>,
        fc.integer({ min: 1767225600000, max: 1830297600000 }), // 2026 to 2027 ms
        (card, rating, now) => {
          const prod = schedule(card, rating, now);
          const oracle = oracleSchedule(card, rating, now);

          expect(prod.state).toBe(oracle.state);
          expect(prod.reps).toBe(oracle.reps);
          expect(prod.interval).toBe(oracle.interval);
          expect(Math.abs(prod.easeFactor - oracle.easeFactor)).toBeLessThan(0.001);
          expect(prod.dueDate).toBe(oracle.dueDate);
          expect(prod.relearning).toBe(oracle.relearning);
          if (prod.dueAt !== undefined || oracle.dueAt !== undefined) {
            expect(prod.dueAt).toBe(oracle.dueAt);
          }
        },
      ),
      { numRuns: 2500 },
    );
  });

  // --------------------------------------------------------------------------
  // 3. Deck Counts Differential Test
  // --------------------------------------------------------------------------
  it('Differential: getDeckCounts matches oracle across 500 randomized deck configurations', () => {
    const cardArbitrary = fc.record({
      id: fc.string({ minLength: 1, maxLength: 8 }),
      front: fc.string({ maxLength: 20 }),
      back: fc.string({ maxLength: 20 }),
      state: fc.constantFrom('new', 'learning', 'review') as fc.Arbitrary<'new' | 'learning' | 'review'>,
      reps: fc.integer({ min: 0, max: 10 }),
      interval: fc.integer({ min: 0, max: 50 }),
      easeFactor: fc.constant(2.5),
      dueDate: fc.constantFrom('2026-10-11', '2026-10-12', '2026-10-13'),
      dueAt: fc.option(fc.integer({ min: 1791800000000 - 3600000, max: 1791800000000 + 3600000 }), { nil: undefined }),
      hidden: fc.boolean(),
    }) as fc.Arbitrary<SRSCard>;

    const deckArbitrary = fc.record({
      id: fc.constant('deck-1'),
      name: fc.constant('Deck 1'),
      folderId: fc.option(fc.constant('folder-1'), { nil: undefined }),
      cards: fc.array(cardArbitrary, { minLength: 5, maxLength: 50 }),
      settings: fc.record({
        newPerDay: fc.integer({ min: 5, max: 50 }),
        reviewsPerDay: fc.integer({ min: 10, max: 200 }),
      }),
      daily: fc.option(
        fc.record({
          date: fc.constant('2026-10-12'),
          newDone: fc.integer({ min: 0, max: 30 }),
          reviewDone: fc.integer({ min: 0, max: 100 }),
          newBonus: fc.integer({ min: 0, max: 10 }),
          reviewBonus: fc.integer({ min: 0, max: 20 }),
        }),
        { nil: undefined },
      ),
    }) as fc.Arbitrary<Deck>;

    const folderArbitrary = fc.option(
      fc.record({
        id: fc.constant('folder-1'),
        name: fc.constant('Folder 1'),
        deckIds: fc.constant(['deck-1']),
        settings: fc.option(
          fc.record({
            newPerDay: fc.integer({ min: 5, max: 40 }),
          }),
          { nil: undefined },
        ),
      }) as fc.Arbitrary<Folder>,
      { nil: undefined },
    );

    fc.assert(
      fc.property(deckArbitrary, folderArbitrary, (deck, folder) => {
        const now = 1791800000000;
        const prod = getDeckCounts(deck, { folder, now });
        const oracle = oracleDeckCounts(deck, folder, undefined, now);

        expect(prod).toEqual(oracle);
      }),
      { numRuns: 500 },
    );
  });

  // --------------------------------------------------------------------------
  // 4. Global Queue Counts Differential Test
  // --------------------------------------------------------------------------
  it('Differential: getQueueCounts matches oracle across 500 multi-deck, multi-course hierarchies', () => {
    const cardArbitrary = fc.record({
      id: fc.string({ minLength: 1, maxLength: 6 }),
      front: fc.constant('Q'),
      back: fc.constant('A'),
      state: fc.constantFrom('new', 'learning', 'review') as fc.Arbitrary<'new' | 'learning' | 'review'>,
      reps: fc.integer({ min: 0, max: 5 }),
      interval: fc.integer({ min: 0, max: 30 }),
      easeFactor: fc.constant(2.5),
      dueDate: fc.constantFrom('2026-10-11', '2026-10-12', '2026-10-13'),
      dueAt: fc.option(fc.constant(1791800000000), { nil: undefined }),
      hidden: fc.boolean(),
    }) as fc.Arbitrary<SRSCard>;

    const clusterArbitrary = fc.record({
      folders: fc.array(
        fc.record({
          id: fc.constantFrom('f-1', 'f-2'),
          name: fc.constant('Folder'),
          deckIds: fc.constant([]),
          settings: fc.option(fc.record({ newPerDay: fc.integer({ min: 5, max: 30 }) }), { nil: undefined }),
        }) as fc.Arbitrary<Folder>,
        { maxLength: 2 },
      ),
      decks: fc.array(
        fc.record({
          id: fc.string({ minLength: 1, maxLength: 6 }),
          name: fc.constant('Deck'),
          folderId: fc.option(fc.constantFrom('f-1', 'f-2'), { nil: undefined }),
          cards: fc.array(cardArbitrary, { minLength: 3, maxLength: 20 }),
          settings: fc.record({
            newPerDay: fc.integer({ min: 5, max: 30 }),
            reviewsPerDay: fc.integer({ min: 10, max: 100 }),
          }),
          daily: fc.option(
            fc.record({
              date: fc.constant('2026-10-12'),
              newDone: fc.integer({ min: 0, max: 20 }),
              reviewDone: fc.integer({ min: 0, max: 50 }),
              newBonus: fc.integer({ min: 0, max: 5 }),
              reviewBonus: fc.integer({ min: 0, max: 10 }),
            }),
            { nil: undefined },
          ),
        }) as fc.Arbitrary<Deck>,
        { minLength: 2, maxLength: 5 },
      ),
    });

    fc.assert(
      fc.property(clusterArbitrary, ({ decks, folders }) => {
        const now = 1791800000000;
        const prod = getQueueCounts(decks, folders, now);
        const oracle = oracleQueueCounts(decks, folders, now);

        expect(prod).toEqual(oracle);
      }),
      { numRuns: 500 },
    );
  });
});
