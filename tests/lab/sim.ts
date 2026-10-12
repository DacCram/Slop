/**
 * tests/lab/sim.ts
 *
 * Deterministic Multi-Year Spaced-Repetition Simulator.
 * Simulates synthetic students across 730 consecutive days (2 years),
 * arbitrary timezones (London, New York, Auckland), DST changes,
 * mid-run timezone migrations, and device clock jumps.
 */

import type { Deck, Folder, SRSCard, Rating } from '../../src/types';
import { schedule, bumpDaily, MIN_EASE } from '../../src/lib/sm2';
import {
  getQueueCounts,
  getFolderCounts,
  getDeckCounts,
  findNextQueueItem,
  getFolderNewCap,
  getFolderNewDone,
  calculateReviewForecast,
  type CountsBreakdown,
  type ReviewForecast,
} from '../../src/lib/counts';
import { srsToday, addDays, diffDays } from '../../src/lib/date';
import { calculateStreak } from '../../src/lib/stats';

// ----------------------------------------------------------------------------
// 1. Seeded Deterministic PRNG (Mulberry32)
// ----------------------------------------------------------------------------
export class SeededRNG {
  private state: number;

  constructor(seed: number) {
    this.state = seed >>> 0;
  }

  /** Returns float in [0, 1) */
  next(): number {
    this.state = (this.state + 0x6d2b79f5) | 0;
    let t = Math.imul(this.state ^ (this.state >>> 15), 1 | this.state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /** Integer in [min, max] inclusive */
  nextInt(min: number, max: number): number {
    return Math.floor(this.next() * (max - min + 1)) + min;
  }

  /** Float in [min, max) */
  nextFloat(min: number, max: number): number {
    return min + this.next() * (max - min);
  }

  nextBoolean(probability: number = 0.5): boolean {
    return this.next() < probability;
  }

  choice<T>(items: T[]): T {
    if (items.length === 0) throw new Error('Cannot choose from empty array');
    return items[Math.floor(this.next() * items.length)];
  }

  shuffle<T>(array: T[]): T[] {
    const copy = [...array];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(this.next() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }
}

// ----------------------------------------------------------------------------
// 2. Synthetic Student Profiles
// ----------------------------------------------------------------------------
export interface StudentProfile {
  name: string;
  /** Accuracy probability between 0.50 and 0.98 */
  accuracy: number;
  /** Probability of studying on any given day (0.30 to 1.00) */
  studyFrequency: number;
  /** Min and max cards attempted per session */
  sessionMinCards: number;
  sessionMaxCards: number;
  /** Probability of studying past the 4 AM cutoff (e.g. 04:15 AM) */
  lateNightProbability: number;
  /** Probability of taking a 7-day vacation */
  skipWeekProbability: number;
}

export const STUDENT_PROFILES: Record<string, StudentProfile> = {
  hardworking: {
    name: 'Hardworking Student',
    accuracy: 0.95,
    studyFrequency: 0.95,
    sessionMinCards: 30,
    sessionMaxCards: 60,
    lateNightProbability: 0.05,
    skipWeekProbability: 0.005,
  },
  struggling: {
    name: 'Struggling Student',
    accuracy: 0.55,
    studyFrequency: 0.50,
    sessionMinCards: 15,
    sessionMaxCards: 30,
    lateNightProbability: 0.20,
    skipWeekProbability: 0.04,
  },
  erratic: {
    name: 'Erratic Accounting Crammer',
    accuracy: 0.75,
    studyFrequency: 0.65,
    sessionMinCards: 10,
    sessionMaxCards: 80,
    lateNightProbability: 0.35,
    skipWeekProbability: 0.02,
  },
};

// ----------------------------------------------------------------------------
// 3. Deck & Awkward Card Generator
// ----------------------------------------------------------------------------
const SAMPLE_JOURNAL_ENTRIES = [
  'Dr Purchases £1,000, Dr VAT £200 | Cr Trade Payables £1,200',
  'Dr Bank £5,000 | Cr Share Capital £5,000',
  'Dr Rent Expense £2,500, Dr Prepaid Rent £500 | Cr Bank £3,000',
  'Dr Depreciation £800 | Cr Accumulated Depreciation £800',
  'Dr Bad Debt £450 | Cr Allowance for Receivables £450',
];

const UNICODE_SNIPPETS = [
  'Accounting Formula: Assets = Liabilities + Equity (Σ Assets = £1,500,000 📈)',
  'IAS 36 Impairment: Carrying Amount > Recoverable Amount (Max(FV - Costs, VIU))',
  'Audit Risk = Inherent Risk × Control Risk × Detection Risk (α = 0.05, β = 0.20)',
  'IFRS 16 Leases: Right-of-use Asset & Lease Liability (PV @ incremental borrowing rate)',
  'Foreign Currency Translation: £ / $ / € / ¥ / ₿ exchange gain/loss',
];

export function generateCardContent(rng: SeededRNG, index: number): { front: string; back: string } {
  const type = rng.nextInt(0, 5);
  switch (type) {
    case 0:
      // Standard accounting definition
      return {
        front: `What is the definition of materiality under IAS 1 (Card #${index})?`,
        back: `Information is material if omitting, misstating or obscuring it could reasonably be expected to influence decisions of primary users of general purpose financial reports. Tested under ACCA SBR standards.`,
      };
    case 1:
      // Accounting journal entry with pipe and pound amounts
      return {
        front: `Record the journal entry for transaction #${index}:`,
        back: rng.choice(SAMPLE_JOURNAL_ENTRIES),
      };
    case 2:
      // Very long prose question and answer
      return {
        front: `Explain the five-step revenue recognition model under IFRS 15 in comprehensive detail (#${index}):`.padEnd(250, ' Detail.'),
        back: `1. Identify the contract(s) with a customer.\n2. Identify the performance obligations in the contract.\n3. Determine the transaction price (£1,200,000 with variable consideration).\n4. Allocate the transaction price to the performance obligations.\n5. Recognise revenue when (or as) the entity satisfies a performance obligation.`.padEnd(800, ' Extended regulatory guidance.'),
      };
    case 3:
      // Unicode math and emojis
      return {
        front: `Financial metrics & risk calculations (#${index}): ${rng.choice(UNICODE_SNIPPETS)}`,
        back: `Formula verified: £1,200.50 | Return on Capital Employed (ROCE) = Operating Profit / Capital Employed × 100% 🎯`,
      };
    case 4:
      // Edge case: empty strings or minimal text
      return {
        front: index % 2 === 0 ? '' : `Minimal prompt #${index}`,
        back: index % 2 === 0 ? `Minimal answer #${index}` : '',
      };
    default:
      return {
        front: `Accounting Card #${index}`,
        back: `Answer #${index}`,
      };
  }
}

export function buildSyntheticDeck(
  rng: SeededRNG,
  deckId: string,
  name: string,
  cardCount: number,
  folderId?: string,
  settings: { newPerDay: number; reviewsPerDay: number } = { newPerDay: 20, reviewsPerDay: 100 },
  todayStr: string = '2026-01-01',
): Deck {
  const cards: SRSCard[] = [];
  for (let i = 0; i < cardCount; i++) {
    const { front, back } = generateCardContent(rng, i + 1);
    cards.push({
      id: `${deckId}-c-${i + 1}`,
      front,
      back,
      state: 'new',
      reps: 0,
      interval: 0,
      easeFactor: 2.5,
      dueDate: todayStr,
      lapses: 0,
      history: [],
    });
  }

  return {
    id: deckId,
    name,
    folderId,
    cards,
    settings,
  };
}

// ----------------------------------------------------------------------------
// 4. Invariant Assertion Helpers
// ----------------------------------------------------------------------------
export interface InvariantViolation {
  day: number;
  dateStr: string;
  invariant: string;
  details: string;
}

export function verifyDayInvariants(
  day: number,
  currentTimeMs: number,
  decks: Deck[],
  folders: Folder[],
  initialCardIds: Set<string>,
  statsDays: Record<string, number>,
  previousStreak: number,
  forecastDay0Snapshot?: ReviewForecast,
): InvariantViolation[] {
  const violations: InvariantViolation[] = [];
  const todayStr = srsToday(currentTimeMs);

  // Invariant 1: No card is ever lost or duplicated
  const currentCardIds = new Set<string>();
  let totalCardsCount = 0;
  for (const d of decks) {
    for (const c of d.cards) {
      totalCardsCount++;
      if (currentCardIds.has(c.id)) {
        violations.push({
          day,
          dateStr: todayStr,
          invariant: 'Invariant 1: No duplicate card IDs',
          details: `Card ID ${c.id} appears multiple times in deck ${d.id}`,
        });
      }
      currentCardIds.add(c.id);
      if (!initialCardIds.has(c.id)) {
        violations.push({
          day,
          dateStr: todayStr,
          invariant: 'Invariant 1: No invented cards',
          details: `Card ID ${c.id} was not in initial card set`,
        });
      }
    }
  }
  if (currentCardIds.size !== initialCardIds.size) {
    violations.push({
      day,
      dateStr: todayStr,
      invariant: 'Invariant 1: Total card count preserved',
      details: `Expected ${initialCardIds.size} cards, found ${currentCardIds.size}`,
    });
  }

  // Invariant 2: Intervals are non-negative integers, ease >= MIN_EASE (1.30), no NaN/Infinity
  for (const d of decks) {
    for (const c of d.cards) {
      if (!Number.isInteger(c.interval) || c.interval < 0) {
        violations.push({
          day,
          dateStr: todayStr,
          invariant: 'Invariant 2: Interval is non-negative integer',
          details: `Card ${c.id} has invalid interval: ${c.interval}`,
        });
      }
      if (typeof c.easeFactor !== 'number' || Number.isNaN(c.easeFactor) || c.easeFactor < MIN_EASE - 0.001) {
        violations.push({
          day,
          dateStr: todayStr,
          invariant: 'Invariant 2: Ease factor at or above floor (1.30)',
          details: `Card ${c.id} has easeFactor: ${c.easeFactor} (MIN_EASE = ${MIN_EASE})`,
        });
      }
      for (const field of ['reps', 'interval', 'easeFactor', 'lapses'] as const) {
        const val = c[field];
        if (typeof val === 'number' && (!Number.isFinite(val) || Number.isNaN(val))) {
          violations.push({
            day,
            dateStr: todayStr,
            invariant: 'Invariant 2: No NaN or Infinity',
            details: `Card ${c.id} field ${field} is ${val}`,
          });
        }
      }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(c.dueDate)) {
        violations.push({
          day,
          dateStr: todayStr,
          invariant: 'Invariant 2: Due date format YYYY-MM-DD',
          details: `Card ${c.id} has invalid dueDate: ${c.dueDate}`,
        });
      }
    }
  }

  // Invariant 3: The new-card cap is never exceeded within a study day
  for (const f of folders) {
    const fDecks = decks.filter((d) => d.folderId === f.id);
    const done = getFolderNewDone(f, fDecks, todayStr);
    const cap = getFolderNewCap(f);
    if (done > cap) {
      violations.push({
        day,
        dateStr: todayStr,
        invariant: 'Invariant 3: Course folder new-card cap respected',
        details: `Folder ${f.id} has newDone ${done} exceeding cap ${cap}`,
      });
    }
  }

  for (const d of decks) {
    if (!d.folderId) {
      const daily = d.daily?.date === todayStr ? d.daily : { newDone: 0, newBonus: 0 };
      const limit = d.settings.newPerDay + (daily.newBonus ?? 0);
      if (daily.newDone > limit) {
        violations.push({
          day,
          dateStr: todayStr,
          invariant: 'Invariant 3: Unassigned deck new-card cap respected',
          details: `Deck ${d.id} has newDone ${daily.newDone} exceeding limit ${limit}`,
        });
      }
    }
  }

  // Invariant 4: Sum of per-course counts + unassigned deck counts equals global counts
  const globalCounts = getQueueCounts(decks, folders, currentTimeMs);
  let summedNew = 0;
  let summedLearning = 0;
  let summedReview = 0;
  let summedTotal = 0;

  for (const f of folders) {
    const fCounts = getFolderCounts(f, decks, currentTimeMs);
    summedNew += fCounts.new;
    summedLearning += fCounts.learning;
    summedReview += fCounts.review;
    summedTotal += fCounts.total;
  }
  for (const d of decks.filter((d) => !d.folderId)) {
    const dCounts = getDeckCounts(d, { now: currentTimeMs });
    summedNew += dCounts.new;
    summedLearning += dCounts.learning;
    summedReview += dCounts.review;
    summedTotal += dCounts.total;
  }

  if (
    summedNew !== globalCounts.new ||
    summedLearning !== globalCounts.learning ||
    summedReview !== globalCounts.review ||
    summedTotal !== globalCounts.total
  ) {
    violations.push({
      day,
      dateStr: todayStr,
      invariant: 'Invariant 4: Sum of course + deck counts equals global counts',
      details: `Summed (new=${summedNew}, lrn=${summedLearning}, rev=${summedReview}, tot=${summedTotal}) vs Global (new=${globalCounts.new}, lrn=${globalCounts.learning}, rev=${globalCounts.review}, tot=${globalCounts.total})`,
    });
  }

  // Invariant 5: Forecast Today equals headline due count
  const forecast = calculateReviewForecast(decks, folders, todayStr, currentTimeMs);
  if (forecast.days[0].count !== globalCounts.totalDue) {
    violations.push({
      day,
      dateStr: todayStr,
      invariant: 'Invariant 5: Forecast Day 0 matches global totalDue',
      details: `Forecast Today count ${forecast.days[0].count} !== globalCounts.totalDue ${globalCounts.totalDue}`,
    });
  }

  // Invariant 6: Streak never increases without review today and never goes negative
  const currentStreak = calculateStreak(statsDays, todayStr);
  if (currentStreak < 0) {
    violations.push({
      day,
      dateStr: todayStr,
      invariant: 'Invariant 6: Streak never negative',
      details: `Calculated streak is negative: ${currentStreak}`,
    });
  }
  const reviewsToday = statsDays[todayStr] ?? 0;
  if (reviewsToday === 0 && currentStreak > previousStreak) {
    violations.push({
      day,
      dateStr: todayStr,
      invariant: 'Invariant 6: Streak cannot increase without reviews today',
      details: `Streak increased from ${previousStreak} to ${currentStreak} with 0 reviews today`,
    });
  }

  return violations;
}

// ----------------------------------------------------------------------------
// 5. Simulation Runner Engine
// ----------------------------------------------------------------------------
export interface SimulationOptions {
  seed: number;
  days: number;
  profile: StudentProfile;
  timezones: string[];
  deckSizes: number[];
  simulateClockJumpBack?: boolean;
}

export interface SimulationResult {
  daysCompleted: number;
  totalReviewsDone: number;
  totalNewCardsLearned: number;
  finalStreak: number;
  violations: InvariantViolation[];
  finalStateHash: string;
}

export function runMultiYearSimulation(options: SimulationOptions): SimulationResult {
  const rng = new SeededRNG(options.seed);
  const originalTZ = process.env.TZ;

  try {
    let currentTzIdx = 0;
    process.env.TZ = options.timezones[currentTzIdx];

    // Build Decks & Folders
    // Folder 1: Course Accounting 101 with newPerDay = 15
    const folder1: Folder = {
      id: 'folder-acc101',
      name: 'Financial Accounting 101',
      deckIds: ['deck-1', 'deck-2'],
      settings: { newPerDay: 15 },
    };
    const folders = [folder1];

    const deck1 = buildSyntheticDeck(rng, 'deck-1', 'Debits & Credits', options.deckSizes[0], 'folder-acc101');
    const deck2 = buildSyntheticDeck(rng, 'deck-2', 'Balance Sheet & Income', options.deckSizes[1] ?? 50, 'folder-acc101');
    const deck3 = buildSyntheticDeck(rng, 'deck-3', 'Unassigned Leases & Tax', options.deckSizes[2] ?? 100, undefined, {
      newPerDay: 25,
      reviewsPerDay: 100,
    });
    const decks = [deck1, deck2, deck3];

    const initialCardIds = new Set<string>();
    for (const d of decks) {
      for (const c of d.cards) initialCardIds.add(c.id);
    }

    // Start on Jan 1, 2026 at 09:00:00 local time
    let currentTimeMs = new Date('2026-01-01T09:00:00Z').getTime();

    const statsDays: Record<string, number> = {};
    let totalReviewsDone = 0;
    let totalNewCardsLearned = 0;
    let previousStreak = 0;
    const allViolations: InvariantViolation[] = [];

    let vacationDaysLeft = 0;

    for (let simDay = 1; simDay <= options.days; simDay++) {
      // Periodic Timezone Switch (e.g. traveling student)
      if (simDay % 90 === 0 && options.timezones.length > 1) {
        currentTzIdx = (currentTzIdx + 1) % options.timezones.length;
        process.env.TZ = options.timezones[currentTzIdx];
      }

      // Occasional Device Clock Jump Back 1 hour (NTP sync / manual clock adjustment)
      if (options.simulateClockJumpBack && simDay === 180) {
        currentTimeMs -= 3600_000;
      }

      const currentDayStr = srsToday(currentTimeMs);

      // Check for vacation week
      if (vacationDaysLeft > 0) {
        vacationDaysLeft--;
      } else if (rng.nextBoolean(options.profile.skipWeekProbability)) {
        vacationDaysLeft = 6; // skip 7 days total
      }

      const isStudyingToday = vacationDaysLeft === 0 && rng.nextBoolean(options.profile.studyFrequency);

      if (isStudyingToday) {
        // Decide session start time: normal daytime (10:00 - 20:00) or late-night (02:00 - 04:15)
        const isLateNight = rng.nextBoolean(options.profile.lateNightProbability);
        const [y, m, d] = currentDayStr.split('-').map(Number);
        
        if (isLateNight) {
          // Late night session: early hours of next calendar morning (e.g. 02:30 - 04:15)
          // Starting before 4 AM counts towards current study day, but may cross 4 AM cutoff
          const startHour = rng.nextInt(2, 4);
          const startMin = rng.nextInt(0, 59);
          const nextCalDate = addDays(currentDayStr, 1);
          const [ncy, ncm, ncd] = nextCalDate.split('-').map(Number);
          currentTimeMs = new Date(ncy, ncm - 1, ncd, startHour, startMin, 0).getTime();
        } else {
          // Normal daytime session: between 10:00 and 20:00 of current calendar day
          const startHour = rng.nextInt(10, 20);
          const startMin = rng.nextInt(0, 59);
          currentTimeMs = new Date(y, m - 1, d, startHour, startMin, 0).getTime();
        }

        const sessionCardCount = rng.nextInt(options.profile.sessionMinCards, options.profile.sessionMaxCards);
        const seenInSession = new Set<string>();

        for (let studyStep = 0; studyStep < sessionCardCount; studyStep++) {
          const nextItem = findNextQueueItem(decks, folders, currentTimeMs);
          if (!nextItem) break; // queue exhausted for today

          const { card, deck } = nextItem;
          const answerDayStr = srsToday(currentTimeMs);

          // Invariant 7: No card is offered twice in a session unless it is in 'learning' state
          if (seenInSession.has(card.id) && card.state !== 'learning') {
            allViolations.push({
              day: simDay,
              dateStr: answerDayStr,
              invariant: 'Invariant 7: No card offered twice in session unless relearning',
              details: `Card ${card.id} offered again while in state '${card.state}'`,
            });
          }
          seenInSession.add(card.id);

          // Grade the card
          const isAccurate = rng.nextBoolean(options.profile.accuracy);
          const rating: Rating = isAccurate
            ? (rng.nextBoolean(0.8) ? 3 : 4) // Good (3) or Easy (4)
            : (rng.nextBoolean(0.7) ? 1 : 2); // Again (1) or Hard (2)

          const prevState = card.state;
          const updatedCard = schedule(card, rating, currentTimeMs);

          // Invariant 7 (Lapse): A relearning card returns the same day
          if (prevState === 'review' && rating === 1) {
            if (updatedCard.state !== 'learning' || updatedCard.dueDate !== answerDayStr) {
              allViolations.push({
                day: simDay,
                dateStr: answerDayStr,
                invariant: 'Invariant 7: Relearning card returns the same day',
                details: `Lapsed card ${card.id} dueDate is ${updatedCard.dueDate}, expected ${answerDayStr}`,
              });
            }
          }

          // Replace card in deck
          const cardIdx = deck.cards.findIndex((c) => c.id === card.id);
          deck.cards[cardIdx] = updatedCard;

          // Bump daily counters
          deck.daily = bumpDaily(deck, prevState, currentTimeMs);

          // Update stats and review count
          statsDays[answerDayStr] = (statsDays[answerDayStr] ?? 0) + 1;
          totalReviewsDone++;
          if (prevState === 'new') {
            totalNewCardsLearned++;
          }

          // Advance virtual clock by 15-45 seconds between card answers
          currentTimeMs += rng.nextInt(15_000, 45_000);
        }
      }

      // End of simulated day: verify all invariants
      const violations = verifyDayInvariants(
        simDay,
        currentTimeMs,
        decks,
        folders,
        initialCardIds,
        statsDays,
        previousStreak,
      );
      if (violations.length > 0) {
        allViolations.push(...violations);
      }

      previousStreak = calculateStreak(statsDays, srsToday(currentTimeMs));

      // Advance clock forward to next day's morning (10:00 local time)
      const currentDay = srsToday(currentTimeMs);
      const nextDayStr = addDays(currentDay, 1);
      const [ny, nm, nd] = nextDayStr.split('-').map(Number);
      currentTimeMs = new Date(ny, nm - 1, nd, 10, 0, 0).getTime();
    }

    // Final state hash for determinism check
    const finalStateHash = JSON.stringify({
      totalReviewsDone,
      totalNewCardsLearned,
      previousStreak,
      sampleCard: decks[0].cards[0],
    });

    return {
      daysCompleted: options.days,
      totalReviewsDone,
      totalNewCardsLearned,
      finalStreak: previousStreak,
      violations: allViolations,
      finalStateHash,
    };
  } finally {
    process.env.TZ = originalTZ;
  }
}
