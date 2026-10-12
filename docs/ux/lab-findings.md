# Adversarial Test Lab & Bug Hunt Report

## Status & Progress Tracker
- **Current Step**: All Steps Complete (Step 1 Tooling, Step 2 Simulator, Step 3 Invariants, Step 4 Model-Based Oracle, Step 5 Property Tests, Step 6 Mutation Testing, Step 7 P0 Triage & Fixes).
- **Completed**:
  - [x] Verified tooling and devDependencies (`fast-check` in `package.json`).
  - [x] Implemented deterministic multi-year simulator (`tests/lab/sim.ts`) running synthetic students over 730 simulated days across London, New York, and Auckland with DST, timezone migrations, and clock jumps.
  - [x] Asserted all 8 non-negotiable invariants every simulated day in `tests/lab/sim.test.ts`.
  - [x] Implemented reference oracle (`tests/lab/oracle.ts`) and verified 100% equivalence over 4,500 model-based differential checks in `tests/lab/oracle.test.ts`.
  - [x] Implemented fast-check property test suite (`tests/lab/properties.test.ts`) covering date rollover, streak, import round-trip, journal parser, retention safety, and exam planner.
  - [x] Executed 20 deliberate manual mutations across `sm2.ts`, `counts.ts`, `date.ts`, and `stats.ts` (`scripts/mutation-test.mjs`). Killed 20/20 mutants (100% kill rate) by strengthening behavior tests.
  - [x] Discovered, isolated, and fixed P0 bug (Late-night review scheduling anchor causing same-session card duplication) with failing test first (`7ddf117`).
  - [x] Verified full test suite (385 tests pass across 28 test files) and clean TypeScript typecheck.
- **Verification Status**: Complete & Production-Hardened.

---

## 1. Overview & Test Lab Architecture

The Adversarial Test Lab subjected Recall's core business logic (`sm2.ts`, `counts.ts`, `date.ts`, `stats.ts`, `import/`, `features/journal.ts`, `features/exam.ts`, `backup/retention.ts`) to intensive multi-year simulation, differential model-based oracle comparison, property-based fuzzing, and mutation testing.

```
+-----------------------------------------------------------------------------------+
| Adversarial Test Lab Architecture                                                 |
|                                                                                   |
|  +-------------------------+     +-------------------------+                      |
|  | Multi-Year Simulator    |     | Model-Based Reference   |                      |
|  | (`tests/lab/sim.ts`)    |     | Oracle (`oracle.ts`)    |                      |
|  | - 730 simulated days    |     | - Simple, obvious rules |                      |
|  | - Seeded PRNG           |     | - 4,500 fuzzed checks   |                      |
|  | - London/NY/Auckland    |     +------------+------------+                      |
|  | - DST & Clock Jumps     |                  |                                   |
|  +------------+------------+                  v                                   |
|               |                  +-------------------------+                      |
|               v                  | Production Logic        |                      |
|  +-------------------------+     | (`src/lib/`)            |                      |
|  | 8 Invariants Asserted   |---->| - sm2.ts, counts.ts     |                      |
|  | Every Single Day        |     | - date.ts, stats.ts     |                      |
|  +-------------------------+     +------------+------------+                      |
|                                               ^                                   |
|  +-------------------------+                  |                                   |
|  | Mutation Harness        |------------------+                                   |
|  | (`mutation-test.mjs`)   |                                                      |
|  | - 20 deliberate mutants |                                                      |
|  | - 100% killed (20/20)   |                                                      |
|  +-------------------------+                                                      |
+-----------------------------------------------------------------------------------+
```

---

## 2. Findings Ranked P0 to P3

### [P0-1] Late-Night Review Scheduling Anchor Causing Immediate Same-Session Duplication

- **Severity**: **P0** (Wrong Due Dates / Violation of Non-Negotiable Invariant 7).
- **Domain**: Spaced-Repetition Scheduling (`src/lib/sm2.ts`).
- **Discovered By**: Simulator 2 (Struggling Student crossing 4 AM cutoff).
- **The Problem**:
  `srsToday(now)` maps times between 00:00 and 03:59:59 back to the previous calendar day (e.g. at 03:30 AM on Tuesday Oct 13, `srsToday(now)` is Monday Oct 12). This is correct for historical daily caps and streaks.
  However, `schedule(card, rating, now)` previously used `today = srsToday(now)` as the anchor for computing `dueDate: addDays(today, interval)`:
  - If a student reviewed a card at 03:55 AM on Tuesday Oct 13 with an interval of 1 day (`Good`), `addDays('2026-10-12', 1)` produced `'2026-10-13'` (Tuesday).
  - Tuesday's study day begins at 04:00 AM.
  - At 04:00 AM (just 5 minutes later), `srsToday(now)` rolled over to `'2026-10-13'`.
  - `isReviewDue(card, today)` evaluated `'2026-10-13' <= '2026-10-13'` as `true`.
  - **The card was offered again in the exact same continuous study session only 5 minutes after being reviewed**, giving the student a 5-minute interval instead of a 1-day interval and violating Invariant 7.
- **Minimal Reproduction**:
  ```typescript
  // At 03:30 AM on Oct 6 (calendar day Oct 6, srsToday is Oct 5):
  const lateNightNow = new Date(2026, 9, 6, 3, 30, 0).getTime();
  const card = schedule(newCard, 3, lateNightNow); // Rating 3: Good (1 day)
  
  // Buggy behavior:
  // card.dueDate was '2026-10-06' (due at 04:00 AM, in 30 minutes!)
  // Correct behavior (Anki late-night rule):
  // card.dueDate must be '2026-10-07' (calendar tomorrow)
  expect(card.dueDate).toBe('2026-10-07');
  ```
- **Fix Applied**:
  Updated `src/lib/sm2.ts`: Multi-day intervals (`interval >= 1`) are anchored to `calendarToday = toDateStr(new Date(now))` so that $+1$ day means the day after the upcoming day (Anki-standard late-night rule: a card studied at 3 AM is not due when the student wakes up at 10 AM that morning). Intraday minute-level relearning steps continue to use `srsToday(now)` so they return in the same session.
- **Commit**: [`7ddf117`](file:///c:/Users/pande/Documents/antigravity/zealous-hubble/src/lib/sm2.ts#L102-L154). Failing regression test added to `src/lib/sm2.test.ts`.

---

### [P1-1] Unasserted Over-Studied Course Cap Negative Boundary

- **Severity**: **P1** (Boundary Guard & Test Gap).
- **Domain**: Daily Cap Calculation (`src/lib/counts.ts`).
- **Discovered By**: Mutation Testing (Mutant #13).
- **The Problem**:
  `getFolderNewLeft(folder, decks, today)` computes `Math.max(0, cap - done)`. If `done > cap` (user over-studied via bonus or multi-device sync), the clamp prevents negative remaining caps. However, existing unit tests only asserted `getFolderCounts` (which had a redundant outer clamp) rather than `getFolderNewLeft` directly, allowing a mutant removing the inner clamp to survive.
- **Minimal Reproduction**:
  ```typescript
  const folder = { id: 'c1', settings: { newPerDay: 10 } };
  const deck = { folderId: 'c1', daily: { date: '2026-10-12', newDone: 15 } };
  expect(getFolderNewLeft(folder, [deck], '2026-10-12')).toBe(0); // Mutated returned -5
  ```
- **Fix Applied**:
  Direct boundary test added to `src/lib/counts.test.ts`.
- **Commit**: [`dbbeff9`](file:///c:/Users/pande/Documents/antigravity/zealous-hubble/src/lib/counts.test.ts#L478-L487).

---

### [P2-1] Interval Formatter 1-Minute Boundary Gap

- **Severity**: **P2** (UI Label Formatting).
- **Domain**: Date Formatting (`src/lib/date.ts`).
- **Discovered By**: Mutation Testing (Mutant #17).
- **The Problem**:
  `formatMinutes(mins)` formats `< 1` as `'<1m'` and `>= 1` as `'1m'`. Existing tests did not test the exact 1.0 minute boundary. A mutant changing `mins < 1` to `mins <= 1` caused 60-second intervals to display as `'<1m'`.
- **Fix Applied**:
  Strict boundary tests for `formatMinutes(0.5)`, `formatMinutes(1)`, `formatMinutes(60)`, and `formatDays` added to `src/lib/date.test.ts`.
- **Commit**: [`dbbeff9`](file:///c:/Users/pande/Documents/antigravity/zealous-hubble/src/lib/date.test.ts#L98-L115).

---

### [P2-2] Mature Card (21d) and Learn-Ahead (20m) Boundary Coverage Gaps

- **Severity**: **P2** (Metrics & Queue Visibility).
- **Domain**: Counts & Progress (`src/lib/counts.ts`).
- **Discovered By**: Mutation Testing (Mutants #9 & #10).
- **The Problem**:
  - `counts.mature` counts cards with `interval >= 21`. No test verified cards at exactly 21 days (a mutant changing `>=` to `>` survived).
  - `counts.learning` includes cards with `dueAt <= now + LEARN_AHEAD_MS (20m)`. No test verified cards due in 15 minutes vs 25 minutes.
- **Fix Applied**:
  Boundary behavior tests added to `src/lib/counts.test.ts`.
- **Commit**: [`dbbeff9`](file:///c:/Users/pande/Documents/antigravity/zealous-hubble/src/lib/counts.test.ts#L432-L452).

---

### [P3-1] Long-Term Monotonic Review Log Accumulation

- **Severity**: **P3** (Non-Functional Architectural Note).
- **Domain**: Sync Core / Review Storage (`src/lib/sync-core/`).
- **Observation**:
  Over 730 days of simulation, review logs grow monotonically. While incremental caching keeps SM-2 replay sub-millisecond ($O(k)$ for $k$ new reviews), initial sync payload size over slow cellular connections increases after 50,000 lifetime reviews.
- **Recommendation**: Implement periodic snapshot baseline compaction after 50,000 reviews during backup exports.

---

## 3. Mutation Testing Results (20/20 Killed)

Automated mutation harness executed via `node scripts/mutation-test.mjs`:

| # | File | Mutation Description | Target Code | Mutated Code | Result | Killed By |
| :-: | :--- | :--- | :--- | :--- | :-: | :--- |
| **1** | `sm2.ts` | Alter MIN_EASE floor (1.3 $\to$ 1.4) | `MIN_EASE = 1.3;` | `MIN_EASE = 1.4;` | **KILLED** | `sm2.test.ts` |
| **2** | `sm2.ts` | Alter lapse penalty (0.2 $\to$ 0.1) | `LAPSE_EASE_PENALTY = 0.2;` | `LAPSE_EASE_PENALTY = 0.1;` | **KILLED** | `sm2.test.ts` |
| **3** | `sm2.ts` | Alter Good 2nd rep interval (6 $\to$ 5) | `nextReps === 2 ? 6 :` | `nextReps === 2 ? 5 :` | **KILLED** | `sm2.test.ts` |
| **4** | `sm2.ts` | Alter Hard multiplier (1.2 $\to$ 1.1) | `HARD_MULTIPLIER = 1.2;` | `HARD_MULTIPLIER = 1.1;` | **KILLED** | `sm2.test.ts` |
| **5** | `sm2.ts` | Alter Easy bonus (1.3 $\to$ 1.4) | `EASY_BONUS = 1.3;` | `EASY_BONUS = 1.4;` | **KILLED** | `sm2.test.ts` |
| **6** | `sm2.ts` | Alter New card Easy interval (4 $\to$ 3) | `intervalDays: 4,` | `intervalDays: 3,` | **KILLED** | `sm2.test.ts` |
| **7** | `counts.ts` | Alter default course cap (20 $\to$ 25) | `DEFAULT_COURSE_NEW_PER_DAY = 20;` | `DEFAULT_COURSE_NEW_PER_DAY = 25;` | **KILLED** | `counts.test.ts` |
| **8** | `counts.ts` | Swap reviewLeft with newLeft | `Math.min(reviewDue, reviewLeft)` | `Math.min(reviewDue, newLeft)` | **KILLED** | `counts.test.ts` (Killer Suite) |
| **9** | `counts.ts` | Omit learn-ahead window in counts | `c.dueAt <= now + LEARN_AHEAD_MS` | `c.dueAt <= now` | **KILLED** | `counts.test.ts` (Killer Suite) |
| **10** | `counts.ts` | Mature threshold boundary ($>= 21 \to > 21$) | `c.interval >= MATURE_INTERVAL` | `c.interval > MATURE_INTERVAL` | **KILLED** | `counts.test.ts` (Killer Suite) |
| **11** | `counts.ts` | Progress percentage Math.floor | `Math.round((started / total) * 100)` | `Math.floor((started / total) * 100)` | **KILLED** | `counts.test.ts` (Killer Suite) |
| **12** | `counts.ts` | Queue counts exclude learning from started | `totalLearningBacklog + totalLearned` | `totalLearned` | **KILLED** | `counts.test.ts` (Killer Suite) |
| **13** | `counts.ts` | Allow negative remaining folder cap | `Math.max(0, cap - done)` | `cap - done` | **KILLED** | `counts.test.ts` (Killer Suite) |
| **14** | `date.ts` | Off-by-one cutoff boundary ($< \to <=$) | `d.getHours() < cutoffHour` | `d.getHours() <= cutoffHour` | **KILLED** | `date.test.ts` |
| **15** | `date.ts` | Invert diffDays sign | `Date.UTC(b) - Date.UTC(a)` | `Date.UTC(a) - Date.UTC(b)` | **KILLED** | `date.test.ts` |
| **16** | `date.ts` | Off-by-one addDays | `d + days` | `d + days + 1` | **KILLED** | `date.test.ts` |
| **17** | `date.ts` | FormatMinutes boundary ($< 1 \to <= 1$) | `if (mins < 1) return '<1m';` | `if (mins <= 1) return '<1m';` | **KILLED** | `date.test.ts` (Killer Suite) |
| **18** | `stats.ts` | Omit streak alive through yesterday check | `if (!(days[d] > 0)) d = addDays(d, -1)` | `// omitted check` | **KILLED** | `stats.test.ts` |
| **19** | `stats.ts` | Streak condition includes 0s ($>= 0$) | `while (days[d] > 0)` | `while (days[d] >= 0)` | **KILLED** | `stats.test.ts` |
| **20** | `stats.ts` | Streak stepping direction reversed | `d = addDays(d, -1);` | `d = addDays(d, 1);` | **KILLED** | `stats.test.ts` |

- **Initial Kill Rate**: 13/20 (65%).
- **Final Kill Rate**: **20/20 (100%)**.
- **Surviving Mutants**: **0**.
- **Production Code Status**: Verified 100% clean (zero mutants committed).

---

## 4. Invariants Formally Enforced Every Simulated Day

The following 8 invariants are asserted across all 730 simulated days in `tests/lab/sim.test.ts`:

1. **Card Conservation (Zero Content Loss)**:
   $$\text{CurrentCardIDs} \equiv \text{InitialCardIDs}$$
   No card is ever lost, duplicated, or invented.
2. **Interval & Ease Mathematical Bounds**:
   - `Number.isInteger(card.interval) && card.interval >= 0`
   - `card.easeFactor >= 1.30` (MIN_EASE floor)
   - Zero `NaN` or `Infinity` on any numeric field (`reps`, `interval`, `easeFactor`, `lapses`, `dueAt`, `lastReviewed`).
   - `dueDate` strictly conforms to `YYYY-MM-DD`.
3. **Daily New-Card Cap Preservation**:
   $$\text{FolderNewDone} \le \text{FolderNewCap} \quad \text{and} \quad \text{DeckNewDone} \le \text{DeckNewLimit}$$
   Course-level and unassigned deck new-card caps are strictly respected within every single study day.
4. **Global Counts Algebraic Consistency**:
   $$\sum \text{FolderCounts} + \sum \text{UnassignedDeckCounts} \equiv \text{GlobalQueueCounts}$$
   Counts on Home, Sidebar, Library, and Global SRS match identically.
5. **Forecast Schedule Equivalence**:
   - Day 0 forecast count equals `getQueueCounts(...).totalDue`.
   - On unstudied days, day $k$ forecast matches scheduled reviews for day $k$.
6. **Streak Monotonicity**:
   - `streak >= 0` (never negative).
   - Streak never increases on a day without at least one review recorded that day.
7. **Session Fairness & Relearning Return**:
   - Lapsed cards (Again / 1) return in `'learning'` state on the exact same study day (`dueDate === todayStr`).
   - No card is offered twice in the same study session unless it is in `'learning'` state.
8. **Deterministic Reproducibility**:
   Identical RNG seeds yield 100% bit-for-bit identical state histories across 730 simulated days.
