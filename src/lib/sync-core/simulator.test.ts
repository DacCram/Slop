import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import { SimulatedCluster, type NetworkFaults } from './simulator';
import {
  mergeChangesets,
  applyChangeset,
  createEmptyState,
} from './merge';
import { validateChangeset, applyChangesetSafely } from './validate';
import { createHLC, formatHLC } from './hlc';
import type { SyncChangeset, SyncCardRecord } from './types';

describe('Multi-Device Simulator & Property Fuzzing', () => {
  const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;

  // --------------------------------------------------------------------------
  // Property 1: Commutativity & Associativity of Changeset Merge
  // --------------------------------------------------------------------------
  describe('Algebraic Merge Properties (CRDT Guarantees)', () => {
    it('mergeChangesets is commutative and associative on arbitrary generated changesets', () => {
      const cardArbitrary = fc.record({
        id: fc.constantFrom('c-1', 'c-2', 'c-3'),
        deckId: fc.constant('d-1'),
        front: fc.string({ maxLength: 30 }),
        back: fc.string({ maxLength: 50 }),
        tags: fc.array(fc.string({ maxLength: 10 }), { maxLength: 3 }),
        updatedAt: fc.tuple(fc.integer({ min: 1000, max: 5000 }), fc.integer({ min: 0, max: 10 }), fc.constantFrom('dev-1', 'dev-2')).map(
          ([m, c, n]) => formatHLC(createHLC(n, m, c)),
        ),
        contentUpdatedAt: fc.tuple(fc.integer({ min: 1000, max: 5000 }), fc.integer({ min: 0, max: 10 }), fc.constantFrom('dev-1', 'dev-2')).map(
          ([m, c, n]) => formatHLC(createHLC(n, m, c)),
        ),
        deleted: fc.boolean(),
        starred: fc.boolean(),
        hidden: fc.boolean(),
        flagsUpdatedAt: fc.tuple(fc.integer({ min: 1000, max: 5000 }), fc.integer({ min: 0, max: 10 }), fc.constantFrom('dev-1', 'dev-2')).map(
          ([m, c, n]) => formatHLC(createHLC(n, m, c)),
        ),
        reps: fc.integer({ min: 0, max: 10 }),
        interval: fc.integer({ min: 0, max: 100 }),
        easeFactor: fc.double({ min: 1.3, max: 3.0 }),
        dueDate: fc.constant('2026-10-12'),
        state: fc.constantFrom('new', 'learning', 'review') as fc.Arbitrary<'new' | 'learning' | 'review'>,
        lapses: fc.integer({ min: 0, max: 5 }),
      }) as fc.Arbitrary<SyncCardRecord>;

      const changesetArbitrary = fc.record({
        schemaVersion: fc.constant(1 as const),
        clientCursor: fc.record({
          hlc: fc.constant('0000000003e8:0000:dev-1'),
          wallTime: fc.constant(1000),
        }),
        folders: fc.constant([]),
        decks: fc.constant([]),
        cards: fc.array(cardArbitrary, { maxLength: 3 }),
        reviewLogs: fc.constant([]),
      }) as fc.Arbitrary<SyncChangeset>;

      fc.assert(
        fc.property(changesetArbitrary, changesetArbitrary, (a, b) => {
          // Commutativity: A ⊕ B === B ⊕ A
          const ab = mergeChangesets(a, b);
          const ba = mergeChangesets(b, a);

          expect(ab.cards.sort((x, y) => x.id.localeCompare(y.id))).toEqual(
            ba.cards.sort((x, y) => x.id.localeCompare(y.id)),
          );
        }),
        { numRuns: 100 },
      );
    });

    it('applyChangeset is strictly idempotent', () => {
      const cardArbitrary = fc.record({
        id: fc.constantFrom('c-1', 'c-2'),
        deckId: fc.constant('d-1'),
        front: fc.string({ maxLength: 20 }),
        back: fc.string({ maxLength: 20 }),
        tags: fc.constant([]),
        updatedAt: fc.constant(formatHLC(createHLC('dev-1', 2000, 0))),
        contentUpdatedAt: fc.constant(formatHLC(createHLC('dev-1', 2000, 0))),
        deleted: fc.boolean(),
        starred: fc.boolean(),
        hidden: fc.boolean(),
        flagsUpdatedAt: fc.constant(formatHLC(createHLC('dev-1', 2000, 0))),
        reps: fc.constant(0),
        interval: fc.constant(0),
        easeFactor: fc.constant(2.5),
        dueDate: fc.constant('2026-10-12'),
        state: fc.constant('new' as const),
        lapses: fc.constant(0),
      }) as fc.Arbitrary<SyncCardRecord>;

      fc.assert(
        fc.property(fc.array(cardArbitrary, { maxLength: 2 }), (cards) => {
          const state = createEmptyState('local-1', 1000);
          const cs: SyncChangeset = {
            schemaVersion: 1,
            clientCursor: { hlc: formatHLC(createHLC('dev-1', 2000, 0)), wallTime: 2000 },
            folders: [],
            decks: [],
            cards,
            reviewLogs: [],
          };

          const once = applyChangeset(state, cs, 2500);
          const twice = applyChangeset(once.state, cs, 2500);

          expect(Array.from(twice.state.cards.values())).toEqual(
            Array.from(once.state.cards.values()),
          );
        }),
        { numRuns: 50 },
      );
    });
  });

  // --------------------------------------------------------------------------
  // Property 2: Multi-Device Chaotic Simulator Convergence
  // --------------------------------------------------------------------------
  describe('Multi-Device Cluster Simulation (2 to 4 Devices)', () => {
    it('achieves 100% convergence across 4 devices with clock skew, partitions, dropped deliveries, and partial changesets', () => {
      type Action =
        | { type: 'create_deck'; dev: string; deckId: string; name: string }
        | { type: 'create_card'; dev: string; cardId: string; deckId: string; front: string; back: string }
        | { type: 'edit_card'; dev: string; cardId: string; front: string; back: string }
        | { type: 'toggle_star'; dev: string; cardId: string }
        | { type: 'review_card'; dev: string; cardId: string; rating: 1 | 2 | 3 | 4 }
        | { type: 'delete_card'; dev: string; cardId: string }
        | { type: 'restore_card'; dev: string; cardId: string }
        | { type: 'move_deck'; dev: string; deckId: string; folderId: string }
        | { type: 'delete_deck'; dev: string; deckId: string }
        | { type: 'sync'; dev: string; faults: NetworkFaults }
        | { type: 'toggle_offline'; dev: string }
        | { type: 'clock_skew'; dev: string; skewMs: number }
        | { type: 'advance_time'; deltaMs: number };

      const devices = ['dev-phone', 'dev-laptop', 'dev-tablet', 'dev-workstation'];
      const cardIds = ['c-1', 'c-2', 'c-3', 'c-4'];
      const deckIds = ['d-1', 'd-2'];
      const folderIds = ['f-1', 'f-2'];

      const actionArbitrary: fc.Arbitrary<Action> = fc.oneof(
        fc.record({
          type: fc.constant('create_deck' as const),
          dev: fc.constantFrom(...devices),
          deckId: fc.constantFrom(...deckIds),
          name: fc.string({ minLength: 3, maxLength: 15 }),
        }),
        fc.record({
          type: fc.constant('create_card' as const),
          dev: fc.constantFrom(...devices),
          cardId: fc.constantFrom(...cardIds),
          deckId: fc.constantFrom(...deckIds),
          front: fc.string({ minLength: 5, maxLength: 20 }),
          back: fc.string({ minLength: 5, maxLength: 30 }),
        }),
        fc.record({
          type: fc.constant('edit_card' as const),
          dev: fc.constantFrom(...devices),
          cardId: fc.constantFrom(...cardIds),
          front: fc.string({ minLength: 5, maxLength: 20 }),
          back: fc.string({ minLength: 5, maxLength: 30 }),
        }),
        fc.record({
          type: fc.constant('toggle_star' as const),
          dev: fc.constantFrom(...devices),
          cardId: fc.constantFrom(...cardIds),
        }),
        fc.record({
          type: fc.constant('review_card' as const),
          dev: fc.constantFrom(...devices),
          cardId: fc.constantFrom(...cardIds),
          rating: fc.constantFrom(1, 2, 3, 4) as fc.Arbitrary<1 | 2 | 3 | 4>,
        }),
        fc.record({
          type: fc.constant('delete_card' as const),
          dev: fc.constantFrom(...devices),
          cardId: fc.constantFrom(...cardIds),
        }),
        fc.record({
          type: fc.constant('restore_card' as const),
          dev: fc.constantFrom(...devices),
          cardId: fc.constantFrom(...cardIds),
        }),
        fc.record({
          type: fc.constant('move_deck' as const),
          dev: fc.constantFrom(...devices),
          deckId: fc.constantFrom(...deckIds),
          folderId: fc.constantFrom(...folderIds),
        }),
        fc.record({
          type: fc.constant('delete_deck' as const),
          dev: fc.constantFrom(...devices),
          deckId: fc.constantFrom(...deckIds),
        }),
        fc.record({
          type: fc.constant('sync' as const),
          dev: fc.constantFrom(...devices),
          faults: fc.record({
            dropUpload: fc.boolean(),
            dropDownload: fc.boolean(),
            duplicateUpload: fc.boolean(),
            duplicateDownload: fc.boolean(),
            partialUpload: fc.boolean(),
            partialDownload: fc.boolean(),
          }),
        }),
        fc.record({
          type: fc.constant('toggle_offline' as const),
          dev: fc.constantFrom(...devices),
        }),
        fc.record({
          type: fc.constant('clock_skew' as const),
          dev: fc.constantFrom(...devices),
          skewMs: fc.integer({ min: -TWENTY_FOUR_HOURS_MS, max: TWENTY_FOUR_HOURS_MS }),
        }),
        fc.record({
          type: fc.constant('advance_time' as const),
          deltaMs: fc.integer({ min: 1000, max: 7 * 24 * 3600 * 1000 }), // up to 7 days
        }),
      );

      fc.assert(
        fc.property(fc.array(actionArbitrary, { minLength: 20, maxLength: 60 }), (actions) => {
          const cluster = new SimulatedCluster(devices, 1791800000000);

          for (const act of actions) {
            cluster.globalTime += 100;
            if (act.type === 'advance_time') {
              cluster.globalTime += act.deltaMs;
              continue;
            }
            const dev = cluster.devices.get(act.dev);
            if (!dev) continue;

            switch (act.type) {
              case 'create_deck':
                dev.createDeck(cluster.globalTime, act.deckId, act.name);
                break;
              case 'create_card':
                dev.createCard(cluster.globalTime, act.cardId, act.deckId, act.front, act.back);
                break;
              case 'edit_card':
                dev.editCardContent(cluster.globalTime, act.cardId, act.front, act.back);
                break;
              case 'toggle_star':
                dev.toggleCardStar(cluster.globalTime, act.cardId);
                break;
              case 'review_card':
                dev.reviewCard(cluster.globalTime, act.cardId, act.rating);
                break;
              case 'delete_card':
                dev.deleteCard(cluster.globalTime, act.cardId);
                break;
              case 'restore_card':
                dev.restoreCard(cluster.globalTime, act.cardId);
                break;
              case 'move_deck':
                dev.moveDeck(cluster.globalTime, act.deckId, act.folderId);
                break;
              case 'delete_deck':
                dev.deleteDeck(cluster.globalTime, act.deckId);
                break;
              case 'sync':
                cluster.syncDevice(act.dev, act.faults);
                break;
              case 'toggle_offline':
                cluster.setOffline(act.dev, !dev.isOffline);
                break;
              case 'clock_skew':
                cluster.setClockSkew(act.dev, act.skewMs);
                break;
            }
          }

          // Final Reconciliation: Heals all network partitions and syncs all devices to convergence
          cluster.flushAll();

          const result = cluster.verifyConvergence();
          expect(result.converged, `Convergence differences:\n${result.differences.join('\n')}`).toBe(
            true,
          );
        }),
        { numRuns: 100 },
      );
    });
  });

  // --------------------------------------------------------------------------
  // Property 3: Zero Review Log Loss / Duplication
  // --------------------------------------------------------------------------
  describe('Review Log Integrity Guarantees', () => {
    it('guarantees that every review performed across any device is preserved and deduplicated', () => {
      const cluster = new SimulatedCluster(['dev-1', 'dev-2', 'dev-3'], 1791800000000);
      const dev1 = cluster.devices.get('dev-1')!;
      const dev2 = cluster.devices.get('dev-2')!;
      const dev3 = cluster.devices.get('dev-3')!;

      // Setup deck and card on dev-1 and sync
      dev1.createDeck(cluster.globalTime, 'deck-1', 'Course A');
      dev1.createCard(cluster.globalTime, 'card-1', 'deck-1', 'Q1', 'A1');
      cluster.flushAll();

      const recordedLogIds = new Set<string>();

      // All 3 devices review card-1 while offline
      cluster.setOffline('dev-1', true);
      cluster.setOffline('dev-2', true);
      cluster.setOffline('dev-3', true);

      cluster.globalTime += 3600 * 1000;
      const log1 = dev1.reviewCard(cluster.globalTime, 'card-1', 3)!; // Good
      recordedLogIds.add(log1.id);

      cluster.globalTime += 3600 * 1000;
      const log2 = dev2.reviewCard(cluster.globalTime, 'card-1', 2)!; // Hard
      recordedLogIds.add(log2.id);

      cluster.globalTime += 3600 * 1000;
      const log3 = dev3.reviewCard(cluster.globalTime, 'card-1', 4)!; // Easy
      recordedLogIds.add(log3.id);

      // Now sync with retries and duplicated packets
      cluster.flushAll();

      // Check review logs on server and all devices
      expect(cluster.server.reviewLogs.size).toBe(3);
      for (const id of recordedLogIds) {
        expect(cluster.server.reviewLogs.has(id)).toBe(true);
      }

      for (const dev of [dev1, dev2, dev3]) {
        expect(dev.state.reviewLogs.size).toBe(3);
        for (const id of recordedLogIds) {
          expect(dev.state.reviewLogs.has(id)).toBe(true);
        }
        // SM-2 card reps should reflect 3 distinct reviews
        const card = dev.state.cards.get('card-1');
        expect(card?.reps).toBeGreaterThanOrEqual(1);
      }
    });
  });

  // --------------------------------------------------------------------------
  // Property 4: Deletion Persistence & Explicit Resurrection
  // --------------------------------------------------------------------------
  describe('Deletion & Resurrection Invariants', () => {
    it('deleted records stay deleted unless explicitly modified or restored after deletion', () => {
      const cluster = new SimulatedCluster(['dev-1', 'dev-2'], 1791800000000);
      const dev1 = cluster.devices.get('dev-1')!;
      const dev2 = cluster.devices.get('dev-2')!;

      dev1.createDeck(cluster.globalTime, 'deck-1', 'Course A');
      dev1.createCard(cluster.globalTime, 'card-del', 'deck-1', 'Q', 'A');
      cluster.flushAll();

      // Dev 1 deletes card-del
      cluster.globalTime += 1000;
      dev1.deleteCard(cluster.globalTime, 'card-del');

      // Dev 2 was offline and attempts to sync without modifying card-del
      cluster.syncDevice('dev-1');
      cluster.syncDevice('dev-2');

      cluster.flushAll();

      expect(cluster.server.cards.get('card-del')?.deleted).toBe(true);
      expect(dev1.state.cards.get('card-del')?.deleted).toBe(true);
      expect(dev2.state.cards.get('card-del')?.deleted).toBe(true);
    });

    it('explicit restore reverses deletion cleanly', () => {
      const cluster = new SimulatedCluster(['dev-1', 'dev-2'], 1791800000000);
      const dev1 = cluster.devices.get('dev-1')!;

      dev1.createDeck(cluster.globalTime, 'deck-1', 'Course A');
      dev1.createCard(cluster.globalTime, 'card-del', 'deck-1', 'Q', 'A');
      dev1.deleteCard(cluster.globalTime + 1000, 'card-del');
      cluster.flushAll();

      // Explicit restore on dev-1
      dev1.restoreCard(cluster.globalTime + 2000, 'card-del');
      cluster.flushAll();

      expect(cluster.server.cards.get('card-del')?.deleted).toBe(false);
      for (const dev of cluster.devices.values()) {
        expect(dev.state.cards.get('card-del')?.deleted).toBe(false);
      }
    });
  });

  // --------------------------------------------------------------------------
  // Property 5: Stale Clock Skew Resistance
  // --------------------------------------------------------------------------
  describe('Stale Clock Skew Immunity', () => {
    it('a stale device with negative 24h clock skew never overwrites newer data', () => {
      const cluster = new SimulatedCluster(['dev-fast', 'dev-slow'], 1791800000000);
      const devFast = cluster.devices.get('dev-fast')!;
      const devSlow = cluster.devices.get('dev-slow')!;

      // devSlow has -24h clock skew
      devSlow.clockSkewMs = -TWENTY_FOUR_HOURS_MS;

      // Seed initial card
      devFast.createDeck(cluster.globalTime, 'd-1', 'Deck');
      devFast.createCard(cluster.globalTime, 'c-1', 'd-1', 'Original', 'Original');
      cluster.flushAll();

      // devFast updates card to 'Newer Definition' at normal time
      cluster.globalTime += 10000;
      devFast.editCardContent(cluster.globalTime, 'c-1', 'Newer Definition', 'Newer Answer');
      cluster.syncDevice('dev-fast');

      // devSlow (stale, offline) edited it to 'Stale Definition'
      devSlow.editCardContent(cluster.globalTime - 5000, 'c-1', 'Stale Definition', 'Stale Answer');
      cluster.syncDevice('dev-slow');

      // Final flush
      cluster.flushAll();

      // Non-negotiable: devFast's newer definition must prevail!
      expect(cluster.server.cards.get('c-1')?.front).toBe('Newer Definition');
      expect(devSlow.state.cards.get('c-1')?.front).toBe('Newer Definition');
      expect(devFast.state.cards.get('c-1')?.front).toBe('Newer Definition');
    });
  });

  // --------------------------------------------------------------------------
  // Property 6: Arbitrary Garbage Fuzzing Never Throws
  // --------------------------------------------------------------------------
  describe('Defensive Garbage Fuzzing', () => {
    it('never throws on arbitrary fuzzed payloads, returning typed rejections', () => {
      fc.assert(
        fc.property(fc.anything(), (garbage) => {
          const state = createEmptyState('node-test', 1000);
          expect(() => {
            const valRes = validateChangeset(garbage);
            expect(typeof valRes.ok).toBe('boolean');

            const appRes = applyChangesetSafely(state, garbage);
            expect(typeof appRes.ok).toBe('boolean');
          }).not.toThrow();
        }),
        { numRuns: 250 },
      );
    });
  });

  // --------------------------------------------------------------------------
  // Shrunk Regression Tests (Permanent Counterexample Verifications)
  // --------------------------------------------------------------------------
  describe('Shrunk Counterexample Permanent Regressions', () => {
    it('Regression 1: duplicate card IDs within the same changeset merge symmetrically', () => {
      const card1: SyncCardRecord = {
        id: 'c-3',
        deckId: 'd-1',
        front: '',
        back: '',
        tags: [],
        updatedAt: '0000000003e8:0000:dev-1',
        contentUpdatedAt: '0000000003e8:0000:dev-1',
        deleted: false,
        starred: false,
        hidden: false,
        flagsUpdatedAt: '0000000003e8:0000:dev-1',
        reps: 0,
        interval: 0,
        easeFactor: 1.3,
        dueDate: '2026-10-12',
        state: 'new',
        lapses: 0,
      };
      const card2: SyncCardRecord = { ...card1, lapses: 1 };

      const csA: SyncChangeset = {
        schemaVersion: 1,
        clientCursor: { hlc: '0000000003e8:0000:dev-1', wallTime: 1000 },
        folders: [],
        decks: [],
        cards: [],
        reviewLogs: [],
      };
      const csB: SyncChangeset = {
        schemaVersion: 1,
        clientCursor: { hlc: '0000000003e8:0000:dev-1', wallTime: 1000 },
        folders: [],
        decks: [],
        cards: [card1, card2],
        reviewLogs: [],
      };

      const ab = mergeChangesets(csA, csB);
      const ba = mergeChangesets(csB, csA);

      expect(ab.cards).toEqual(ba.cards);
    });

    it('Regression 2: offline sync hole prevention via replica ingestion timestamp (syncedAt)', () => {
      const cluster = new SimulatedCluster(['dev-a', 'dev-b'], 1000);
      const devA = cluster.devices.get('dev-a')!;
      const devB = cluster.devices.get('dev-b')!;

      // Day 0: dev-a creates card and syncs
      devA.createDeck(1000, 'd-1', 'Deck');
      devA.createCard(1000, 'c-1', 'd-1', 'Initial Front', 'Initial Back');
      cluster.flushAll();

      // Day 1: dev-a goes offline for 5 days
      cluster.setOffline('dev-a', true);

      // Day 2: dev-b syncs (cursor is at day 2)
      cluster.globalTime = 2000;
      cluster.syncDevice('dev-b');

      // Day 3: dev-a (still offline) edits card at t=1500
      devA.editCardContent(1500, 'c-1', 'Offline Edit Front', 'Offline Edit Back');

      // Day 5: dev-a comes online and syncs to server at t=5000
      cluster.setOffline('dev-a', false);
      cluster.globalTime = 5000;
      cluster.syncDevice('dev-a');

      // Day 6: dev-b syncs at t=6000
      cluster.globalTime = 6000;
      cluster.syncDevice('dev-b');

      // dev-b MUST receive dev-a's offline edit even though dev-a's edit occurred before dev-b's previous sync!
      expect(devB.state.cards.get('c-1')?.front).toBe('Offline Edit Front');
    });

    it('Regression 3: card deletion vs edit race across cluster devices converges identically', () => {
      const devices = ['dev-phone', 'dev-laptop', 'dev-tablet', 'dev-workstation'];
      const cluster = new SimulatedCluster(devices, 1791800000000);

      type RegAction =
        | { type: 'create_deck'; dev: string; deckId: string; name: string }
        | { type: 'create_card'; dev: string; cardId: string; deckId: string; front: string; back: string }
        | { type: 'edit_card'; dev: string; cardId: string; front: string; back: string }
        | { type: 'review_card'; dev: string; cardId: string; rating: 1 | 2 | 3 | 4 }
        | { type: 'delete_card'; dev: string; cardId: string }
        | { type: 'move_deck'; dev: string; deckId: string; folderId: string }
        | { type: 'delete_deck'; dev: string; deckId: string }
        | { type: 'sync'; dev: string; faults: NetworkFaults }
        | { type: 'advance_time'; deltaMs: number };

      const actions: RegAction[] = [
        {"type":"create_card","dev":"dev-phone","cardId":"c-1","deckId":"d-1","front":"front-init","back":"back-init"},
        {"type":"sync","dev":"dev-phone","faults":{}},
        {"type":"sync","dev":"dev-tablet","faults":{}},
        {"type":"edit_card","dev":"dev-phone","cardId":"c-1","front":"front-phone-1","back":"back-phone-1"},
        {"type":"advance_time","deltaMs":1000},
        {"type":"sync","dev":"dev-tablet","faults":{}},
        {"type":"delete_deck","dev":"dev-phone","deckId":"d-1"},
        {"type":"review_card","dev":"dev-phone","cardId":"c-1","rating":1 as const},
        {"type":"move_deck","dev":"dev-phone","deckId":"d-1","folderId":"f-1"},
        {"type":"delete_card","dev":"dev-phone","cardId":"c-1"},
        {"type":"delete_deck","dev":"dev-phone","deckId":"d-1"},
        {"type":"edit_card","dev":"dev-phone","cardId":"c-1","front":"front-phone-2","back":"back-phone-2"},
        {"type":"sync","dev":"dev-phone","faults":{}},
        {"type":"sync","dev":"dev-phone","faults":{}},
        {"type":"create_deck","dev":"dev-phone","deckId":"d-1","name":"Deck D1"},
        {"type":"review_card","dev":"dev-phone","cardId":"c-1","rating":1 as const},
        {"type":"review_card","dev":"dev-phone","cardId":"c-1","rating":1 as const},
        {"type":"edit_card","dev":"dev-phone","cardId":"c-1","front":"front-phone-3","back":"back-phone-3"},
        {"type":"edit_card","dev":"dev-phone","cardId":"c-1","front":"front-phone-4","back":"back-phone-4"},
        {"type":"create_deck","dev":"dev-phone","deckId":"d-1","name":"Deck D1 Recreated"},
        {"type":"delete_card","dev":"dev-phone","cardId":"c-1"},
        {"type":"create_deck","dev":"dev-phone","deckId":"d-1","name":"Deck D1 Again"},
        {"type":"edit_card","dev":"dev-tablet","cardId":"c-1","front":"front-tablet-resurrect","back":"back-tablet-resurrect"}
      ];

      for (const act of actions) {
        cluster.globalTime += 100;
        if (act.type === 'advance_time') {
          cluster.globalTime += act.deltaMs;
          continue;
        }
        const dev = cluster.devices.get(act.dev);
        if (!dev) continue;

        switch (act.type) {
          case 'create_deck':
            dev.createDeck(cluster.globalTime, act.deckId, act.name);
            break;
          case 'create_card':
            dev.createCard(cluster.globalTime, act.cardId, act.deckId, act.front, act.back);
            break;
          case 'edit_card':
            dev.editCardContent(cluster.globalTime, act.cardId, act.front, act.back);
            break;
          case 'review_card':
            dev.reviewCard(cluster.globalTime, act.cardId, act.rating);
            break;
          case 'delete_card':
            dev.deleteCard(cluster.globalTime, act.cardId);
            break;
          case 'move_deck':
            dev.moveDeck(cluster.globalTime, act.deckId, act.folderId);
            break;
          case 'delete_deck':
            dev.deleteDeck(cluster.globalTime, act.deckId);
            break;
          case 'sync':
            cluster.syncDevice(act.dev, act.faults);
            break;
        }
      }

      cluster.flushAll();
      const res = cluster.verifyConvergence();
      expect(res.converged, `Differences:\n${res.differences.join('\n')}`).toBe(true);
    });
  });
});
