import { describe, expect, it } from 'vitest';
import type { Deck, Folder, SRSCard } from '../types';
import { srsToday } from './date';
import {
  getDeckCounts,
  getFolderCounts,
  getFolderNewCap,
  getFolderNewLeft,
  getQueueCounts,
  findNextQueueItem,
  pickNextDeckCard,
  calculateReviewDurationEstimate,
  calculateReviewForecast,
  cardLapseProbability,
} from './counts';

const NOW = new Date(2026, 9, 11, 12, 0, 0).getTime();
const TODAY = srsToday(NOW);

function makeCard(over: Partial<SRSCard> = {}): SRSCard {
  return {
    id: Math.random().toString(36).slice(2),
    front: 'Question',
    back: 'Answer',
    reps: 0,
    interval: 0,
    easeFactor: 2.5,
    dueDate: TODAY,
    state: 'new',
    ...over,
  };
}

function makeDeck(cards: SRSCard[], over: Partial<Deck> = {}): Deck {
  return {
    id: Math.random().toString(36).slice(2),
    name: 'Test Deck',
    createdAt: NOW,
    updatedAt: NOW,
    cards,
    settings: { newPerDay: 20, reviewsPerDay: 200 },
    daily: { date: TODAY, newDone: 0, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
    matchScores: [],
    ...over,
  };
}

function makeFolder(over: Partial<Folder> = {}): Folder {
  return {
    id: Math.random().toString(36).slice(2),
    name: 'Accounting Course',
    deckIds: [],
    createdAt: new Date(NOW).toISOString(),
    ...over,
  };
}

describe('Daily new-card cap per course', () => {
  it('defaults to 20 when folder.settings is undefined', () => {
    const folder = makeFolder();
    expect(getFolderNewCap(folder)).toBe(20);
  });

  it('respects configurable newPerDay on the course', () => {
    const f1 = makeFolder({ settings: { newPerDay: 15 } });
    expect(getFolderNewCap(f1)).toBe(15);

    const f2 = makeFolder({ settings: { newPerDay: 0 } });
    expect(getFolderNewCap(f2)).toBe(0);
  });

  it('each set in a course keeps its own daily new-card limit (no shared course cap)', () => {
    const folder = makeFolder({ id: 'course-1', settings: { newPerDay: 20 } });
    const deck1 = makeDeck(Array.from({ length: 30 }, () => makeCard({ state: 'new' })), {
      folderId: 'course-1',
    });
    const deck2 = makeDeck(Array.from({ length: 30 }, () => makeCard({ state: 'new' })), {
      folderId: 'course-1',
    });

    const folderCounts = getFolderCounts(folder, [deck1, deck2], NOW);
    expect(folderCounts.newTotal).toBe(60); // 60 total in backlog
    expect(folderCounts.new).toBe(40); // 20 per set, not 20 for the whole course
  });

  it('new cards studied in one set do not reduce another set in the course', () => {
    const folder = makeFolder({ id: 'course-1', settings: { newPerDay: 20 } });
    // 12 new cards already completed today in deck 1
    const deck1 = makeDeck(Array.from({ length: 30 }, () => makeCard({ state: 'new' })), {
      folderId: 'course-1',
      daily: { date: TODAY, newDone: 12, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
    });
    const deck2 = makeDeck(Array.from({ length: 30 }, () => makeCard({ state: 'new' })), {
      folderId: 'course-1',
    });

    const folderCounts = getFolderCounts(folder, [deck1, deck2], NOW);
    expect(folderCounts.new).toBe(28); // deck1: 20 - 12 = 8, deck2: its own 20
  });

  it('yields 0 new cards when the set has used its own daily limit', () => {
    const folder = makeFolder({ id: 'course-1', settings: { newPerDay: 20 } });
    const deck1 = makeDeck(Array.from({ length: 30 }, () => makeCard({ state: 'new' })), {
      folderId: 'course-1',
      daily: { date: TODAY, newDone: 20, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
    });

    const folderCounts = getFolderCounts(folder, [deck1], NOW);
    expect(folderCounts.new).toBe(0);
  });
});

describe('One source of truth for counts across all screens', () => {
  it('Home, Sidebar, Library and Review Queues agree on a seeded dataset', () => {
    // Course 1: cap 20. 2 decks, total 50 new, 4 learning, 6 review.
    const f1 = makeFolder({ id: 'f1', settings: { newPerDay: 20 } });
    const d1 = makeDeck(
      [
        ...Array.from({ length: 30 }, () => makeCard({ state: 'new' })),
        makeCard({ state: 'learning', dueAt: NOW - 1000 }),
        makeCard({ state: 'review', dueDate: TODAY }),
      ],
      { folderId: 'f1' },
    );
    const d2 = makeDeck(
      [
        ...Array.from({ length: 20 }, () => makeCard({ state: 'new' })),
        makeCard({ state: 'learning', dueAt: NOW - 1000 }),
        makeCard({ state: 'learning', dueAt: NOW - 1000 }),
        makeCard({ state: 'learning', dueAt: NOW - 1000 }),
        ...Array.from({ length: 5 }, () => makeCard({ state: 'review', dueDate: TODAY })),
      ],
      { folderId: 'f1' },
    );

    // Course 2: cap 10. 1 deck, 25 new, 2 learning, 4 review.
    const f2 = makeFolder({ id: 'f2', settings: { newPerDay: 10 } });
    const d3 = makeDeck(
      [
        ...Array.from({ length: 25 }, () => makeCard({ state: 'new' })),
        makeCard({ state: 'learning', dueAt: NOW - 1000 }),
        makeCard({ state: 'learning', dueAt: NOW - 1000 }),
        ...Array.from({ length: 4 }, () => makeCard({ state: 'review', dueDate: TODAY })),
      ],
      { folderId: 'f2' },
    );

    // Unassigned deck: 15 new (deck cap 20), 1 learning, 3 review.
    const d4 = makeDeck([
      ...Array.from({ length: 15 }, () => makeCard({ state: 'new' })),
      makeCard({ state: 'learning', dueAt: NOW - 1000 }),
      ...Array.from({ length: 3 }, () => makeCard({ state: 'review', dueDate: TODAY })),
    ]);

    const allDecks = [d1, d2, d3, d4];
    const allFolders = [f1, f2];

    const overall = getQueueCounts(allDecks, allFolders, NOW);

    // Each set gives up to its own 20: Course 1 = 20 + 20, Course 2 = 20, Unassigned = 15.
    // Total new ready today: 40 + 20 + 15 = 75.
    expect(overall.new).toBe(75);
    // Total learning: (1 + 3) + 2 + 1 = 7.
    expect(overall.learning).toBe(7);
    // Total review: (1 + 5) + 4 + 3 = 13.
    expect(overall.review).toBe(13);
    // Total due: 75 + 7 + 13 = 95.
    expect(overall.totalDue).toBe(95);

    // Course 1 counts
    const f1Counts = getFolderCounts(f1, [d1, d2], NOW);
    expect(f1Counts.new).toBe(40);
    expect(f1Counts.learning).toBe(4);
    expect(f1Counts.review).toBe(6);
    expect(f1Counts.totalDue).toBe(50);

    // Course 2 counts
    const f2Counts = getFolderCounts(f2, [d3], NOW);
    expect(f2Counts.new).toBe(20);
    expect(f2Counts.learning).toBe(2);
    expect(f2Counts.review).toBe(4);
    expect(f2Counts.totalDue).toBe(26);

    // Filtered by course in Home or Library matches getFolderCounts:
    const queueF1 = getQueueCounts([d1, d2], allFolders, NOW);
    expect(queueF1.new).toBe(f1Counts.new);
    expect(queueF1.learning).toBe(f1Counts.learning);
    expect(queueF1.review).toBe(f1Counts.review);
    expect(queueF1.totalDue).toBe(f1Counts.totalDue);

    // Deck-level counts used by StudyOptionsModal, Library rows, and Home recent decks
    const d4Counts = getDeckCounts(d4, { now: NOW });
    expect(d4Counts.new).toBe(15);
    expect(d4Counts.learning).toBe(1);
    expect(d4Counts.review).toBe(3);
    expect(d4Counts.totalDue).toBe(19);
  });
});

describe('Course card status: resolves "Not started" vs learning/due contradiction', () => {
  it('marks course as started when cards are in learning or due review even with 0 mature cards', () => {
    const folder = makeFolder({ id: 'c1' });
    // 12 cards in learning, 35 in young review (interval 1d to 6d, none >= 21d mature)
    const deck = makeDeck(
      [
        ...Array.from({ length: 12 }, () => makeCard({ state: 'learning', reps: 0 })),
        ...Array.from({ length: 35 }, () => makeCard({ state: 'review', reps: 1, interval: 6, dueDate: TODAY })),
        ...Array.from({ length: 3 }, () => makeCard({ state: 'new' })),
      ],
      { folderId: 'c1' },
    );

    const counts = getFolderCounts(folder, [deck], NOW);
    expect(counts.total).toBe(50);
    expect(counts.learningTotal).toBe(12);
    expect(counts.learned).toBe(35);
    expect(counts.mature).toBe(0);
    expect(counts.started).toBe(47); // 12 learning + 35 review = 47 active cards
    expect(counts.isStarted).toBe(true);
    // Progress percentage reflects started/learned cards, NOT 0%
    expect(counts.progressPct).toBe(94); // 47 / 50 = 94%
  });

  it('marks course as "Not started" only when all cards are new', () => {
    const folder = makeFolder({ id: 'c1' });
    const deck = makeDeck(Array.from({ length: 20 }, () => makeCard({ state: 'new' })), {
      folderId: 'c1',
    });
    const counts = getFolderCounts(folder, [deck], NOW);
    expect(counts.started).toBe(0);
    expect(counts.isStarted).toBe(false);
    expect(counts.progressPct).toBe(0);
  });
});

describe('findNextQueueItem enforces the set daily new limit', () => {
  it('does not yield a new card from a set that has used its daily limit', () => {
    const folder = makeFolder({ id: 'c1', settings: { newPerDay: 20 } });
    const exhaustedDeck = makeDeck(
      Array.from({ length: 10 }, () => makeCard({ state: 'new' })),
      {
        folderId: 'c1',
        daily: { date: TODAY, newDone: 20, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
      },
    );

    const next = findNextQueueItem([exhaustedDeck], [folder], NOW);
    expect(next).toBeNull();
  });
});

describe('calculateReviewDurationEstimate', () => {
  it('returns "0 min" when totalDue is 0', () => {
    const counts = getQueueCounts([]);
    expect(calculateReviewDurationEstimate([], counts).estimatedTimeStr).toBe('0 min');
  });

  it('uses default ~30s per review and weights new cards slower (~48s) when no history exists', () => {
    const counts = {
      new: 10,
      learning: 0,
      review: 10,
      newTotal: 10,
      learningTotal: 0,
      reviewDueTotal: 10,
      total: 20,
      totalDue: 20,
      learned: 10,
      mature: 0,
      started: 10,
      isStarted: true,
      progressPct: 50,
      masteryPct: 0,
    };
    // 10 reviews @ 30s + 10 new @ 48s = 300 + 480 = 780s = 13 mins
    const res = calculateReviewDurationEstimate([], counts);
    expect(res.estimatedTimeStr).toBe('about 13 min');
    expect(res.totalSecs).toBe(780);
  });

  it('adapts to real history duration when history logs exist', () => {
    // 4 reviews separated by 20 seconds each
    const t0 = NOW - 100_000;
    const cardWithHistory = makeCard({
      state: 'review',
      history: [
        { t: t0, r: 3, ivl: 1, ef: 2.5, s: 'new' },
        { t: t0 + 20_000, r: 3, ivl: 1, ef: 2.5, s: 'learning' },
        { t: t0 + 40_000, r: 3, ivl: 6, ef: 2.5, s: 'review' },
        { t: t0 + 60_000, r: 3, ivl: 15, ef: 2.5, s: 'review' },
      ],
    });
    const deck = makeDeck([cardWithHistory]);

    const counts = {
      new: 5,
      learning: 0,
      review: 5,
      newTotal: 5,
      learningTotal: 0,
      reviewDueTotal: 5,
      total: 10,
      totalDue: 10,
      learned: 5,
      mature: 0,
      started: 5,
      isStarted: true,
      progressPct: 50,
      masteryPct: 0,
    };
    // Average review duration from history is 20s.
    // 5 reviews @ 20s + 5 new @ (20 * 1.6 = 32s) = 100 + 160 = 260s = ~4 min
    const res = calculateReviewDurationEstimate([deck], counts);
    expect(res.totalSecs).toBe(260);
    expect(res.estimatedTimeStr).toBe('about 4 min');
  });
});

describe('calculateReviewForecast', () => {
  it('Day 0 matches totalDue from getQueueCounts exactly', () => {
    const folder = makeFolder({ id: 'c1', settings: { newPerDay: 20 } });
    const deck = makeDeck(
      [
        ...Array.from({ length: 67 }, () => makeCard({ state: 'new' })),
        ...Array.from({ length: 12 }, () => makeCard({ state: 'learning', dueAt: NOW - 1000 })),
        ...Array.from({ length: 35 }, () => makeCard({ state: 'review', dueDate: TODAY })),
      ],
      { folderId: 'c1' },
    );

    const counts = getQueueCounts([deck], [folder], NOW);
    // Capped: 20 new + 12 learning + 35 review = 67 due today (not 114 uncapped!)
    expect(counts.totalDue).toBe(67);

    const forecast = calculateReviewForecast([deck], [folder], TODAY, NOW);
    expect(forecast.days[0].count).toBe(67);
    expect(forecast.days[0].count).toBe(counts.totalDue);
    expect(forecast.days[0].isToday).toBe(true);
  });

  it('distributes remaining new backlog across subsequent forecast days within the daily cap', () => {
    const folder = makeFolder({ id: 'c1', settings: { newPerDay: 20 } });
    const deck = makeDeck(
      [
        ...Array.from({ length: 67 }, () => makeCard({ state: 'new' })),
        makeCard({ state: 'review', dueDate: '2026-10-12' }), // 1 review scheduled tomorrow
      ],
      { folderId: 'c1' },
    );

    const forecast = calculateReviewForecast([deck], [folder], TODAY, NOW);
    // Day 0: 20 new cards
    expect(forecast.days[0].count).toBe(20);
    // Day 1 (tomorrow): 20 new cards + 1 scheduled review = 21 cards
    expect(forecast.days[1].count).toBe(21);
    // Day 2: 20 new cards = 20
    expect(forecast.days[2].count).toBe(20);
    // Day 3: 7 new cards (remaining 67 - 20 - 20 - 20 = 7) = 7
    expect(forecast.days[3].count).toBe(7);
    // Day 4: 0 new cards = 0
    expect(forecast.days[4].count).toBe(0);
  });
});

describe('Per-deck review queue ignores other sets in the course (pickNextDeckCard)', () => {
  it('serves a set its own new cards even when another set in the course used 20 today', () => {
    const folder = makeFolder({ id: 'course-1', settings: { newPerDay: 20 } });
    // Deck 1 has already completed 20 new cards today
    const deck1 = makeDeck(
      Array.from({ length: 30 }, () => makeCard({ state: 'new' })),
      {
        folderId: 'course-1',
        daily: { date: TODAY, newDone: 20, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
      },
    );
    // Deck 2 has 25 new cards and 1 review due
    const revCard = makeCard({ id: 'rev-due', state: 'review', dueDate: TODAY });
    const deck2 = makeDeck(
      [
        ...Array.from({ length: 25 }, () => makeCard({ state: 'new' })),
        revCard,
      ],
      { folderId: 'course-1' },
    );

    const counts = getDeckCounts(deck2, { folder, allDecksInFolder: [deck1, deck2], now: NOW });
    // deck1 using its 20 does not reduce deck2's own 20
    expect(counts.new).toBe(20);
    expect(counts.review).toBe(1);

    // When picking next card for deck2, review card must be served
    const first = pickNextDeckCard(deck2, { folder, allDecksInFolder: [deck1, deck2], now: NOW });
    expect(first?.id).toBe('rev-due');

    // With no reviews left, deck2 serves its new cards
    const deck2NoReviews = makeDeck(
      Array.from({ length: 25 }, () => makeCard({ state: 'new' })),
      { folderId: 'course-1' },
    );
    const second = pickNextDeckCard(deck2NoReviews, { folder, allDecksInFolder: [deck1, deck2NoReviews], now: NOW });
    expect(second?.state).toBe('new');
  });

  it('gives a set its full limit regardless of other sets studied today', () => {
    const folder = makeFolder({ id: 'course-1', settings: { newPerDay: 20 } });
    // 15 new cards done in deck 1
    const deck1 = makeDeck([], {
      folderId: 'course-1',
      daily: { date: TODAY, newDone: 15, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
    });
    // Deck 2 has 30 new cards
    const deck2 = makeDeck(
      Array.from({ length: 30 }, (_, i) => makeCard({ id: `new-${i}`, state: 'new' })),
      { folderId: 'course-1' },
    );

    const counts = getDeckCounts(deck2, { folder, allDecksInFolder: [deck1, deck2], now: NOW });
    expect(counts.new).toBe(20); // deck2's own limit

    const next = pickNextDeckCard(deck2, { folder, allDecksInFolder: [deck1, deck2], now: NOW });
    expect(next).not.toBeNull();
    expect(next?.state).toBe('new');
  });

  it('newBonus adds to the set limit', () => {
    const folder = makeFolder({ id: 'course-1', settings: { newPerDay: 20 } });
    // 20 new cards already completed in deck 1 today (course cap reached)
    const deck1 = makeDeck([], {
      folderId: 'course-1',
      daily: { date: TODAY, newDone: 20, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
    });
    // Deck 2 has 25 brand new cards, but newBonus = 10 (user clicked "+ Study 10 more new cards")
    const deck2 = makeDeck(
      Array.from({ length: 25 }, (_, i) => makeCard({ id: `c7-${i}`, state: 'new' })),
      {
        folderId: 'course-1',
        daily: { date: TODAY, newDone: 0, reviewDone: 0, newBonus: 10, reviewBonus: 0 },
      },
    );

    // Courses no longer cap new cards
    expect(getFolderNewLeft(folder, [deck1, deck2], TODAY)).toBe(Number.POSITIVE_INFINITY);

    const counts = getDeckCounts(deck2, { folder, allDecksInFolder: [deck1, deck2], now: NOW });
    expect(counts.new).toBe(25); // 20 + 10 bonus, limited by the 25 cards
    expect(counts.newTotal).toBe(25);

    // Next card must be served from deck 2
    const next = pickNextDeckCard(deck2, { folder, allDecksInFolder: [deck1, deck2], now: NOW });
    expect(next).not.toBeNull();
    expect(next?.id).toBe('c7-0');
    expect(next?.state).toBe('new');
  });
});

describe('Mutation Testing Killer Suite: Behavior & Boundary Invariants', () => {
  it('review count strictly respects reviewLeft, independent of newLeft (kills Mutant 8)', () => {
    // Deck with 0 new cards allowed, but 10 reviews due within review limit of 50
    const deck = makeDeck(
      Array.from({ length: 10 }, () => makeCard({ state: 'review', dueDate: TODAY })),
      { settings: { newPerDay: 0, reviewsPerDay: 50 } },
    );
    const counts = getDeckCounts(deck, { now: NOW });
    expect(counts.new).toBe(0);
    expect(counts.review).toBe(10);
  });

  it('learning count strictly includes cards due within learn-ahead window (kills Mutant 9)', () => {
    // Card due in 15 minutes (within 20m window) and card due in 25 minutes (outside window)
    const cardSoon = makeCard({ id: 'c-soon', state: 'learning', dueAt: NOW + 15 * 60_000 });
    const cardLater = makeCard({ id: 'c-later', state: 'learning', dueAt: NOW + 25 * 60_000 });
    const deck = makeDeck([cardSoon, cardLater]);

    const counts = getDeckCounts(deck, { now: NOW });
    expect(counts.learning).toBe(1);
    expect(counts.learningTotal).toBe(2);
  });

  it('mature count strictly includes cards at exactly MATURE_INTERVAL (21 days) (kills Mutant 10)', () => {
    const card20 = makeCard({ state: 'review', interval: 20 });
    const card21 = makeCard({ state: 'review', interval: 21 });
    const deck = makeDeck([card20, card21]);

    const counts = getDeckCounts(deck, { now: NOW });
    expect(counts.mature).toBe(1);
  });

  it('progress percentage rounds mathematically rather than truncating (kills Mutant 11)', () => {
    // 2 started out of 3 total = 66.67% -> rounds to 67%
    const c1 = makeCard({ state: 'review', interval: 5 });
    const c2 = makeCard({ state: 'learning' });
    const c3 = makeCard({ state: 'new' });
    const deck = makeDeck([c1, c2, c3]);

    const counts = getDeckCounts(deck, { now: NOW });
    expect(counts.started).toBe(2);
    expect(counts.progressPct).toBe(67);
  });

  it('queue counts started total strictly includes learning cards (kills Mutant 12)', () => {
    // Deck with 4 learning cards and 0 review cards
    const deck = makeDeck(Array.from({ length: 4 }, () => makeCard({ state: 'learning' })));
    const counts = getQueueCounts([deck], [], NOW);

    expect(counts.learningTotal).toBe(4);
    expect(counts.learned).toBe(0);
    expect(counts.started).toBe(4);
    expect(counts.isStarted).toBe(true);
  });

  it('set new count strictly clamps to zero when newDone exceeds the set limit (kills Mutant 13)', () => {
    const folder = makeFolder({ id: 'course-1' });
    const deck = makeDeck(Array.from({ length: 5 }, () => makeCard({ state: 'new' })), {
      folderId: 'course-1',
      settings: { newPerDay: 10, reviewsPerDay: 200 },
      daily: { date: TODAY, newDone: 15, reviewDone: 0, newBonus: 0, reviewBonus: 0 },
    });
    expect(getDeckCounts(deck, { folder, allDecksInFolder: [deck], now: NOW }).new).toBe(0);
    expect(getFolderCounts(folder, [deck], NOW).new).toBe(0);
  });
});


describe('Item 13: Optional linkGameResults scheduling priority in findNextQueueItem', () => {
  it('when linkGameResults is OFF (default), preserves baseline ordering 100% regardless of gameMisses', async () => {
    const { setRepository } = await import('./repo');
    const { createMemoryRepository } = await import('./repo/memoryRepository');
    setRepository(createMemoryRepository());

    const rev1 = makeCard({ id: 'rev-1', state: 'review', dueDate: '2026-10-10', gameMisses: 0 });
    const rev2 = makeCard({ id: 'rev-2', state: 'review', dueDate: '2026-10-09', gameMisses: 0 });
    const rev3 = makeCard({ id: 'rev-3', state: 'review', dueDate: TODAY, gameMisses: 5 });
    const deck = makeDeck([rev1, rev2, rev3]);

    // Default (OFF): sorts by dueDate ascending -> rev2 ('2026-10-09') comes first, even though rev3 has 5 gameMisses
    const next = findNextQueueItem([deck], [], NOW);
    expect(next?.card.id).toBe('rev-2');

    // Learning cards: sorts by dueAt ascending -> lrn1 comes first even if lrn2 has higher gameMisses
    const lrn1 = makeCard({ id: 'lrn-1', state: 'learning', dueAt: NOW - 5000, gameMisses: 0 });
    const lrn2 = makeCard({ id: 'lrn-2', state: 'learning', dueAt: NOW - 1000, gameMisses: 4 });
    const deckLrn = makeDeck([lrn1, lrn2]);
    expect(findNextQueueItem([deckLrn], [], NOW)?.card.id).toBe('lrn-1');
  });

  it('when linkGameResults is ON, prioritizes due learning and due review cards with higher gameMisses without altering queue counts', async () => {
    const { setRepository } = await import('./repo');
    const { createMemoryRepository } = await import('./repo/memoryRepository');
    const { setFeatureEnabled } = await import('./features/featureSettings');
    setRepository(createMemoryRepository());

    const rev1 = makeCard({ id: 'rev-1', state: 'review', dueDate: '2026-10-09', gameMisses: 0 });
    const rev2 = makeCard({ id: 'rev-2', state: 'review', dueDate: TODAY, gameMisses: 3 });
    const rev3 = makeCard({ id: 'rev-3', state: 'review', dueDate: '2026-10-10', gameMisses: 7 });
    const revFuture = makeCard({ id: 'rev-future', state: 'review', dueDate: '2026-10-25', gameMisses: 99 });
    const deck = makeDeck([rev1, rev2, rev3, revFuture]);

    const countsBefore = getQueueCounts([deck], [], NOW);
    setFeatureEnabled('linkGameResults', true);

    try {
      const countsAfter = getQueueCounts([deck], [], NOW);
      expect(countsAfter).toEqual(countsBefore);

      // Due review card with highest gameMisses (rev3: 7) comes first, while future card is NOT pulled in
      const nextRev = findNextQueueItem([deck], [], NOW);
      expect(nextRev?.card.id).toBe('rev-3');

      // Avoiding rev-3 picks rev-2 (gameMisses: 3) over rev-1 (gameMisses: 0)
      const secondRev = findNextQueueItem([deck], [], NOW, 'rev-3');
      expect(secondRev?.card.id).toBe('rev-2');

      // Ready learning cards also prioritize higher gameMisses when due now
      const lrn1 = makeCard({ id: 'lrn-1', state: 'learning', dueAt: NOW - 5000, gameMisses: 0 });
      const lrn2 = makeCard({ id: 'lrn-2', state: 'learning', dueAt: NOW - 1000, gameMisses: 4 });
      const deckLrn = makeDeck([lrn1, lrn2]);
      expect(findNextQueueItem([deckLrn], [], NOW)?.card.id).toBe('lrn-2');

      // Learn-ahead learning cards also prioritize higher gameMisses
      const ahead1 = makeCard({ id: 'ahead-1', state: 'learning', dueAt: NOW + 60_000, gameMisses: 0 });
      const ahead2 = makeCard({ id: 'ahead-2', state: 'learning', dueAt: NOW + 120_000, gameMisses: 2 });
      const deckAhead = makeDeck([ahead1, ahead2]);
      expect(findNextQueueItem([deckAhead], [], NOW)?.card.id).toBe('ahead-2');
    } finally {
      setFeatureEnabled('linkGameResults', false);
    }
  });
});

describe('skip: avoided card alone in a higher-priority bucket', () => {
  it('falls through to review/new cards instead of returning the avoided card', () => {
    const learning = makeCard({ state: 'learning', dueAt: NOW - 1000 });
    const review = makeCard({ state: 'review', dueDate: TODAY });
    const fresh = makeCard({ state: 'new' });
    const deck = makeDeck([learning, review, fresh]);
    const next = pickNextDeckCard(deck, { now: NOW, avoidCardId: learning.id });
    expect(next?.id).toBe(review.id);
  });
  it('still returns the only card when nothing else exists', () => {
    const learning = makeCard({ state: 'learning', dueAt: NOW - 1000 });
    const deck = makeDeck([learning]);
    expect(pickNextDeckCard(deck, { now: NOW, avoidCardId: learning.id })?.id).toBe(learning.id);
  });
});

describe('calculateReviewForecast predictive model', () => {
  it('keeps scheduled counts but adds predicted lapses, follow-ups and effort', () => {
    const folder = makeFolder({ id: 'c1', settings: { newPerDay: 10 } });
    const deck = makeDeck(
      [
        ...Array.from({ length: 30 }, () => makeCard({ state: 'new' })),
        ...Array.from({ length: 20 }, () => makeCard({ state: 'review', dueDate: TODAY, reps: 5 })),
      ],
      { folderId: 'c1' },
    );
    const f = calculateReviewForecast([deck], [folder], TODAY, NOW);
    expect(f.days[0].count).toBe(getQueueCounts([deck], [folder], NOW).totalDue);
    expect(f.days[0].predictedLapses).toBeGreaterThan(0);
    // Today's new cards and lapses come back tomorrow even with nothing scheduled
    expect(f.days[1].predictedExtra).toBeGreaterThan(0);
    expect(f.days[1].predictedCount).toBeGreaterThan(f.days[1].count);
    expect(f.days[0].effortSecs).toBeGreaterThan(0);
    expect(f.days[0].effortLevel).toBeDefined();
  });

  it('predicts more lapses for a leech-like card than a steady one', () => {
    const steady = makeCard({ state: 'review', reps: 20, lapses: 0 });
    const leech = makeCard({ state: 'review', reps: 20, lapses: 8 });
    expect(cardLapseProbability(leech, 0.1)).toBeGreaterThan(cardLapseProbability(steady, 0.1) * 2);
  });
});
