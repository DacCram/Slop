import { describe, expect, it } from 'vitest';
import type { SRSCard } from '../../types';
import {
  buildWrongTapTeachingNote,
  canPlayBounceMatch,
  computeOptionDimensions,
  createInitialBodies,
  DEFAULT_BOUNCE_MATCH_OPTION_COUNT,
  generateBounceMatchRound,
  resizeBodies,
  stepBouncePhysics,
} from './bounceMatch';

function makeCard(
  id: string,
  front: string,
  back: string,
  hidden = false,
  tags?: string[],
): SRSCard {
  return {
    id,
    front,
    back,
    hidden,
    tags,
    reps: 1,
    lapses: 0,
    interval: 1,
    easeFactor: 2.5,
    state: 'review',
    dueDate: '2026-11-15',
    createdAt: Date.now(),
  };
}

describe('Bounce Match Engine (bounceMatch.ts)', () => {
  const sampleCards: SRSCard[] = [
    makeCard('c1', 'Asset', 'Present economic resource controlled by the entity'),
    makeCard('c2', 'Liability', 'Present obligation to transfer an economic resource'),
    makeCard('c3', 'Equity', 'Residual interest after deducting all liabilities'),
    makeCard('c4', 'Revenue', 'Increases in assets or decreases in liabilities from operations'),
    makeCard('c5', 'Expense', 'Decreases in economic benefits during the accounting period'),
  ];

  it('requires at least 4 active cards with unique answers', () => {
    expect(canPlayBounceMatch(sampleCards.slice(0, 3))).toBe(false);
    expect(generateBounceMatchRound(sampleCards.slice(0, 3), 1)).toBeNull();

    // 4 cards where 1 is hidden -> only 3 active
    expect(canPlayBounceMatch([...sampleCards.slice(0, 3), makeCard('c6', 'X', 'Y', true)])).toBe(false);

    // 4 cards with duplicate backs -> fewer than 4 unique options
    const dupBacks = [
      makeCard('d1', 'Term 1', 'Same definition'),
      makeCard('d2', 'Term 2', 'same   definition '),
      makeCard('d3', 'Term 3', 'Def 3'),
      makeCard('d4', 'Term 4', 'Def 4'),
    ];
    expect(canPlayBounceMatch(dupBacks)).toBe(false);
    expect(generateBounceMatchRound(dupBacks, 1)).toBeNull();

    expect(canPlayBounceMatch(sampleCards)).toBe(true);
  });

  it('generates 4 unique options from the same deck with exactly 1 exact match and 3 distinct distractors', () => {
    const allowedBacks = new Set(sampleCards.map((c) => c.back.trim()));

    for (let i = 1; i <= 15; i++) {
      const round = generateBounceMatchRound(sampleCards, i);
      expect(round).not.toBeNull();
      expect(round!.options).toHaveLength(4);

      const correctOpts = round!.options.filter((o) => o.isCorrect);
      const wrongOpts = round!.options.filter((o) => !o.isCorrect);
      expect(correctOpts).toHaveLength(1);
      expect(wrongOpts).toHaveLength(3);
      expect(correctOpts[0].cardId).toBe(round!.keyCardId);
      expect(correctOpts[0].text).toBe(round!.correctAnswer);

      // Every option comes from the selected deck's cards and has unique text
      const normalized = new Set<string>();
      for (const opt of round!.options) {
        expect(allowedBacks.has(opt.text)).toBe(true);
        normalized.add(opt.text.trim().toLowerCase().replace(/\s+/g, ' '));
      }
      expect(normalized.size).toBe(4);

      // Distractors never contain the correct answer text
      for (const distractor of wrongOpts) {
        expect(distractor.text.trim().toLowerCase()).not.toBe(round!.correctAnswer.trim().toLowerCase());
      }
    }
  });

  it('gives each option independent velocity/angle and keeps bodies inside bounds and separated', () => {
    const round = generateBounceMatchRound(sampleCards, 1)!;
    const viewports = [
      { width: 336, height: 380 }, // ~360px mobile play area
      { width: 366, height: 420 }, // ~390px mobile play area
      { width: 720, height: 460 }, // desktop play area
    ];

    for (const vp of viewports) {
      const dims = computeOptionDimensions(vp.width, vp.height);
      expect(dims.width).toBeGreaterThanOrEqual(44);
      expect(dims.height).toBeGreaterThanOrEqual(44);

      let bodies = createInitialBodies(round.options, vp.width, vp.height);
      expect(bodies).toHaveLength(4);

      // Angles and speeds are not in lockstep
      const angles = new Set(bodies.map((b) => Math.round((Math.atan2(b.vy, b.vx) * 180) / Math.PI)));
      expect(angles.size).toBe(4);

      // Simulate 400 animation frames (~6.6 seconds at 60fps)
      for (let step = 0; step < 400; step++) {
        bodies = stepBouncePhysics(bodies, vp.width, vp.height, 1 / 60);

        for (const b of bodies) {
          expect(b.x).toBeGreaterThanOrEqual(0);
          expect(b.y).toBeGreaterThanOrEqual(0);
          expect(b.x + b.width).toBeLessThanOrEqual(vp.width);
          expect(b.y + b.height).toBeLessThanOrEqual(vp.height);
        }

        // Verify pairwise non-overlapping
        for (let i = 0; i < bodies.length; i++) {
          for (let j = i + 1; j < bodies.length; j++) {
            const a = bodies[i];
            const b = bodies[j];
            const overlapX = a.x < b.x + b.width && a.x + a.width > b.x;
            const overlapY = a.y < b.y + b.height && a.y + a.height > b.y;
            expect(overlapX && overlapY).toBe(false);
          }
        }
      }
    }
  });

  it('supports 4, 6 (default constant), and 8 option modes and checks minimum card counts per option count', () => {
    expect(DEFAULT_BOUNCE_MATCH_OPTION_COUNT).toBe(6);

    const eightPlusCards: SRSCard[] = [
      ...sampleCards,
      makeCard('c6', 'Drawings', 'Withdrawals by the owner reducing business equity'),
      makeCard('c7', 'Prepaid Expense', 'Advance cash payment recorded as an asset until consumed'),
      makeCard('c8', 'Accrued Revenue', 'Revenue earned before cash has been received'),
      makeCard('c9', 'Working Capital', 'Current assets minus current liabilities'),
    ];

    // 5 cards can play 4 options, not 6 or 8
    expect(canPlayBounceMatch(sampleCards, 4)).toBe(true);
    expect(canPlayBounceMatch(sampleCards, 6)).toBe(false);
    expect(canPlayBounceMatch(sampleCards, 8)).toBe(false);
    expect(generateBounceMatchRound(sampleCards, 1, { optionCount: 6 })).toBeNull();

    // 9 cards can play 4, 6, and 8
    expect(canPlayBounceMatch(eightPlusCards, 6)).toBe(true);
    expect(canPlayBounceMatch(eightPlusCards, 8)).toBe(true);

    const r6 = generateBounceMatchRound(eightPlusCards, 1, { optionCount: 6 })!;
    expect(r6.options).toHaveLength(6);
    expect(r6.options.filter((o) => o.isCorrect)).toHaveLength(1);
    expect(r6.options.filter((o) => !o.isCorrect)).toHaveLength(5);

    const r8 = generateBounceMatchRound(eightPlusCards, 1, { optionCount: 8 })!;
    expect(r8.options).toHaveLength(8);
    expect(r8.options.filter((o) => o.isCorrect)).toHaveLength(1);
    expect(r8.options.filter((o) => !o.isCorrect)).toHaveLength(7);

    // 8-option cards shrink around ~200px wide on desktop and stay separated & inside bounds for 6 and 8
    const dims8 = computeOptionDimensions(1024, 580, 8);
    expect(dims8.width).toBeGreaterThanOrEqual(170);
    expect(dims8.width).toBeLessThanOrEqual(220);

    for (const [round, vp] of [
      [r6, { width: 366, height: 520 }],
      [r6, { width: 1024, height: 580 }],
      [r8, { width: 366, height: 600 }],
      [r8, { width: 1024, height: 580 }],
    ] as const) {
      let bodies = createInitialBodies(round.options, vp.width, vp.height);
      expect(bodies).toHaveLength(round.options.length);
      for (let step = 0; step < 180; step++) {
        bodies = stepBouncePhysics(bodies, vp.width, vp.height, 1 / 60);
        for (const b of bodies) {
          expect(b.width).toBeGreaterThanOrEqual(44);
          expect(b.height).toBeGreaterThanOrEqual(44);
          expect(b.x).toBeGreaterThanOrEqual(0);
          expect(b.y).toBeGreaterThanOrEqual(0);
          expect(b.x + b.width).toBeLessThanOrEqual(vp.width);
          expect(b.y + b.height).toBeLessThanOrEqual(vp.height);
        }
        for (let i = 0; i < bodies.length; i++) {
          for (let j = i + 1; j < bodies.length; j++) {
            const a = bodies[i];
            const b = bodies[j];
            const overlapX = a.x < b.x + b.width && a.x + a.width > b.x;
            const overlapY = a.y < b.y + b.height && a.y + a.height > b.y;
            expect(overlapX && overlapY).toBe(false);
          }
        }
      }
    }
  });

  it('picks same-topic near-miss distractors first and never fills rounds solely with unrelated topics', () => {
    const receivablesCards: SRSCard[] = [
      makeCard('rec1', 'Bad debt expense', 'Income statement expense recorded for estimated uncollectible credit sales'),
      makeCard('rec2', 'Bad debt', 'A specific customer receivable judged uncollectible and written off'),
      makeCard('rec3', 'Allowance for doubtful accounts', 'Contra-asset estimating the portion of receivables expected not to be collected'),
      makeCard('rec4', 'Aging of receivables schedule', 'Classifying unpaid customer receivables by overdue days to estimate doubtful debt'),
      makeCard('rec5', 'Accounts receivable turnover', 'Ratio measuring how quickly credit sales are collected into cash from debtors'),
      makeCard('rec6', 'Direct write-off method', 'Removing an uncollectible customer receivable directly when confirmed bad'),
    ];
    const inventoryCards: SRSCard[] = [
      makeCard('inv1', 'FIFO inventory', 'Inventory assumption assigning the oldest purchase costs to cost of goods sold'),
      makeCard('inv2', 'Weighted average inventory', 'Inventory valuation averaging total purchase cost across units available for sale'),
      makeCard('inv3', 'Net realizable value', 'Estimated selling price of inventory less completion and selling costs'),
      makeCard('inv4', 'Perpetual inventory system', 'Continuous inventory tracking updating cost of goods sold after each sale'),
      makeCard('inv5', 'Periodic inventory system', 'Inventory method determining cost of goods sold after physical count at period end'),
      makeCard('inv6', 'LIFO inventory', 'Inventory assumption assigning most recent purchase costs first to cost of goods sold'),
    ];
    const depreciationCards: SRSCard[] = [
      makeCard('dep1', 'Straight-line depreciation', 'Allocating equipment cost evenly over useful life after deducting residual value'),
      makeCard('dep2', 'Accumulated depreciation', 'Contra-asset showing total depreciation expense charged on equipment to date'),
      makeCard('dep3', 'Reducing balance depreciation', 'Accelerated depreciation applying a constant rate to carrying value of equipment'),
      makeCard('dep4', 'Residual value', 'Estimated disposal value of equipment at the end of its useful life'),
      makeCard('dep5', 'Carrying amount of equipment', 'Historical cost of PPE less accumulated depreciation and impairment'),
      makeCard('dep6', 'Impairment loss', 'Write-down when recoverable amount of equipment falls below carrying value'),
    ];

    const topicOf = (cardId: string) => cardId.slice(0, 3);
    const mixedDeck = [...receivablesCards, ...inventoryCards, ...depreciationCards];

    for (let roundNum = 1; roundNum <= 15; roundNum++) {
      const round = generateBounceMatchRound(mixedDeck, roundNum, { optionCount: 6 })!;
      expect(round).not.toBeNull();
      const keyTopic = topicOf(round.keyCardId);
      const wrongOpts = round.options.filter((o) => !o.isCorrect);
      const sameTopicDistractors = wrongOpts.filter((o) => topicOf(o.cardId) === keyTopic);

      // Fail immediately if distractors are all unrelated topics (must have at least 2 same-topic near-misses,
      // and with 5 same-topic cards available, should prioritize them strongly)
      expect(sameTopicDistractors.length).toBeGreaterThanOrEqual(2);
      expect(sameTopicDistractors.length).toBe(5);
    }
  });

  it('de-duplicates key terms across a 10-round session and stops cleanly once distinct terms run out', () => {
    const tenPlusDeck: SRSCard[] = Array.from({ length: 12 }, (_, idx) =>
      makeCard(`t${idx + 1}`, `Term ${idx + 1}`, `Unique definition number ${idx + 1} for accounting`),
    );

    const seenIds = new Set<string>();
    const seenTerms = new Set<string>();
    for (let r = 1; r <= 10; r++) {
      const round = generateBounceMatchRound(tenPlusDeck, r, {
        optionCount: 6,
        excludedKeyCardIds: seenIds,
        excludedKeyTerms: seenTerms,
      });
      expect(round).not.toBeNull();
      expect(seenIds.has(round!.keyCardId)).toBe(false);
      expect(seenTerms.has(round!.keyTerm)).toBe(false);
      seenIds.add(round!.keyCardId);
      seenTerms.add(round!.keyTerm);
    }
    expect(seenIds.size).toBe(10);

    // Exhausting all 7 distinct terms in a 7-card deck yields null on round 8
    const sevenDeck = tenPlusDeck.slice(0, 7);
    const smallIds = new Set<string>();
    const smallTerms = new Set<string>();
    for (let r = 1; r <= 7; r++) {
      const round = generateBounceMatchRound(sevenDeck, r, {
        optionCount: 6,
        excludedKeyCardIds: smallIds,
        excludedKeyTerms: smallTerms,
      });
      expect(round).not.toBeNull();
      smallIds.add(round!.keyCardId);
      smallTerms.add(round!.keyTerm);
    }
    const r8 = generateBounceMatchRound(sevenDeck, 8, {
      optionCount: 6,
      excludedKeyCardIds: smallIds,
      excludedKeyTerms: smallTerms,
    });
    expect(r8).toBeNull();

    // Teaching note explains what wrong option defines vs target
    const sampleRound = generateBounceMatchRound(tenPlusDeck, 1, { optionCount: 6 })!;
    const wrongOpt = sampleRound.options.find((o) => !o.isCorrect)!;
    const note = buildWrongTapTeachingNote(wrongOpt, sampleRound);
    expect(note).toContain(wrongOpt.front);
    expect(note).toContain(sampleRound.keyTerm);
  });

  it('separates wall-pinned 4-card vertical piles via orthogonal fallback and respreads desktop 6-card clusters', () => {
    const round4 = generateBounceMatchRound(sampleCards, 1, { optionCount: 4 })!;
    const dims4 = computeOptionDimensions(984, 521, 4);
    // Force all 4 cards stacked in the same narrow X column against top/bottom walls
    const jammed = round4.options.map((opt, idx) => ({
      id: opt.id,
      x: 35 + (idx % 2) * 20,
      y: 8 + idx * 115,
      vx: 40,
      vy: 30,
      speed: 50,
      width: dims4.width,
      height: dims4.height,
    }));

    const separated = stepBouncePhysics(jammed, 984, 521, 0);
    for (let i = 0; i < separated.length; i++) {
      expect(separated[i].x).toBeGreaterThanOrEqual(0);
      expect(separated[i].x + separated[i].width).toBeLessThanOrEqual(984);
      expect(separated[i].y).toBeGreaterThanOrEqual(0);
      expect(separated[i].y + separated[i].height).toBeLessThanOrEqual(521);
      for (let j = i + 1; j < separated.length; j++) {
        const a = separated[i];
        const b = separated[j];
        const ox = a.x < b.x + b.width && a.x + a.width > b.x;
        const oy = a.y < b.y + b.height && a.y + a.height > b.y;
        expect(ox && oy).toBe(false);
      }
    }

    // Cards bounce only when touching arena borders (zero border cushion) and travel faster than 65 px/s
    const wallTestBody = [
      {
        id: 'wall-test',
        x: 2,
        y: 2,
        vx: -90,
        vy: -90,
        speed: Math.hypot(90, 90),
        width: 120,
        height: 80,
      },
    ];
    const bounced = stepBouncePhysics(wallTestBody, 600, 400, 1 / 30);
    expect(bounced[0].x).toBe(0);
    expect(bounced[0].y).toBe(0);
    expect(bounced[0].vx).toBeGreaterThan(0);
    expect(bounced[0].vy).toBeGreaterThan(0);
    const initialSpeeds = createInitialBodies(round4.options, 984, 521).map((b) => b.speed);
    expect(Math.min(...initialSpeeds)).toBeGreaterThanOrEqual(65);

    const sixCards: SRSCard[] = [
      ...sampleCards,
      makeCard('c6', 'Dividend', 'Distribution of corporate earnings to shareholders'),
    ];
    const round6 = generateBounceMatchRound(sixCards, 1, { optionCount: 6 })!;
    const narrowCluster = createInitialBodies(round6.options, 360, 360);
    const expanded = resizeBodies(narrowCluster, 984, 521);
    const maxRightExpanded = Math.max(...expanded.map((b) => b.x + b.width));
    expect(maxRightExpanded).toBeGreaterThan(984 * 0.65);
    for (let i = 0; i < expanded.length; i++) {
      for (let j = i + 1; j < expanded.length; j++) {
        const a = expanded[i];
        const b = expanded[j];
        const ox = a.x < b.x + b.width && a.x + a.width > b.x;
        const oy = a.y < b.y + b.height && a.y + a.height > b.y;
        expect(ox && oy).toBe(false);
      }
    }

    // Wrong-tap teaching notes never truncate long definitions with "..."
    const longAnswer =
      'Comprehensive systematic allocation of the depreciable cost of a long-lived tangible fixed asset across its estimated useful economic life under historical cost accounting.';
    const fullNote = buildWrongTapTeachingNote(
      { front: 'Accrual', text: 'Recognizing revenue when earned' },
      { keyTerm: 'Depreciation', correctAnswer: longAnswer },
    );
    expect(fullNote).not.toContain('...');
    expect(fullNote).toContain(longAnswer);
  });
});
