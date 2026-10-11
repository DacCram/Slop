# Correctness Verification & Logic Fixes (Session 2)

> **Context**: Session 2 focused entirely on mathematical, scheduling, and state correctness. No visual or styling changes were introduced. All logic fixes were preceded by failing unit tests, proven passing, and committed atomically. Casual flashcard mode behavior and performance budgets were protected without alteration.

---

## 1. Audit Findings Verification & Re-Ranking

Every finding flagged as `NEEDS-REVIEW` in `docs/ux/audit.md` was inspected against the code:

| Finding | Original Rank | Code Verification | Verdict / Action | Updated Rank |
| :--- | :--- | :--- | :--- | :--- |
| **P0-1: CSV Import Content Mutation** (`formatNumberedList`) | P0 | Verified in `src/lib/csv.ts:225-248`. Parser strips trailing commas/semicolons and regex-mutates legal/accounting prose before numbers. | **CONFIRMED**. Non-negotiable #1 violation. Per Session 2 rules, import code changes are deferred to a dedicated ingestion session. | **P0 (Deferred)** |
| **P0-2: Uncapped Global Daily Limits & Disconnected Forecast** | P0 | Verified in `DashboardHome.tsx` & `GlobalReviewMode.tsx`. Decks lacked course-level caps; global review induced study avalanche; Day 0 mixed new+learning+review while Days 1–6 only checked reviews. | **CONFIRMED & RESOLVED**. Created unified counts engine with course-level daily cap (`folder.settings.newPerDay`), queue cap enforcement, and cap-aware 7-day forecast. | **RESOLVED** (`1740ada`) |
| **P0-3: Storage Eviction Risk & Synchronous Persistence** | P0 | Verified in `src/lib/storage.ts:224-260`. Browser `localStorage` has a synchronous 5MB quota and no eviction lock (`navigator.storage.persist()`). Large accounting decks risk `QuotaExceededError`. | **CONFIRMED**. Transition to IndexedDB repository architecture is scheduled for the persistence session. | **P0 (Deferred)** |
| **P0-4: Desktop-Only File System Access API on Mobile** | P0 | Verified in `src/lib/fsSync.ts:24-26`. `window.showDirectoryPicker` is desktop Chromium only; mobile browsers hit an error toast. | **CONFIRMED**. Re-ranked to P1 because core study, casual mode, and local storage work 100% on mobile; folder sync is an auxiliary feature. Scheduled for sync session. | **P1 (Deferred)** |
| **P1-5: Course Progress Bar "Not started" vs Learning/Due Disconnect** | P1 | Verified in `DashboardHome.tsx:463-472`. Progress was computed strictly on mature cards (interval >= 21d). Cards in learning or early review showed 0% and `"Not started"`. | **CONFIRMED & RESOLVED**. Redefined progress to count started cards (`learningTotal + learned`) over total cards. "Not started" is only displayed if `started === 0`. | **RESOLVED** (`1740ada`) |
| **P1-6: Flawed Study Duration Estimate (~8s Hardcoded)** | P1 | Verified in `DashboardHome.tsx:110-116`. Hardcoded `totalDue * 8` seconds was completely unrealistic for complex accounting questions. | **CONFIRMED & RESOLVED**. Implemented `calculateReviewDurationEstimate()` based on actual card review timestamps in `card.history`, fallback default of 30s, and 1.6x slower weighting for new cards. | **RESOLVED** (`1740ada`) |
| **P1-7: Habit Streak Rollover & Pluralization Bug** | P1 | Verified in `Sidebar.tsx:48-57, 521` and `LibraryView.tsx`. Rollover was not DST-safe or configurable; streak checked yesterday naively; pluralization typo showed `"1 day streak" / "2 day streak"`. | **CONFIRMED & RESOLVED**. Implemented DST-safe `srsToday()` with configurable `cutoffHour` (default 4 AM), unified `calculateStreak()` counting through yesterday, and fixed pluralization. | **RESOLVED** (`d97b309`) |

---

## 2. Completed Fixes & Verification Evidence

### 2.1 Day Rollover & Habit Streak Engine
- **Files Modified**: `src/lib/date.ts`, `src/lib/date.test.ts`, `src/lib/stats.ts`, `src/lib/stats.test.ts`, `src/components/Sidebar.tsx`, `src/modes/LibraryView.tsx`.
- **Commit**: `d97b309` (*fix(scheduler): DST-safe day rollover, configurable cutoff, and unified streak calculation*).
- **Behavior**:
  - `srsToday(now, cutoffHour)` offsets the day boundary by `cutoffHour` (default 4 AM local time), preventing night-owl study sessions past midnight from breaking streaks.
  - DST changes are handled safely via local calendar arithmetic (`Date(y, m, d)`), avoiding raw 86,400,000ms drift.
  - `calculateStreak(statsDays, now, cutoffHour)` awards credit if today was studied; if today is not yet studied, it checks yesterday and keeps the streak alive through yesterday.
  - UI displays grammatical pluralization: `1 day streak` vs `X days streak`.

### 2.2 Per-Course Daily New-Card Cap
- **Files Modified**: `src/types.ts`, `src/lib/storage.ts`, `src/lib/counts.ts`, `src/components/FolderModal.tsx`, `src/store/StoreContext.tsx`, `src/App.tsx`.
- **Commit**: `1740ada` (*fix(counts): unified count engine, per-course daily cap, studied progress, duration estimate, and cap-aware forecast*).
- **Behavior**:
  - `FolderSettings` added with optional `newPerDay?: number` (defaults to 20).
  - Normalization in `normalizeFolder()` handles backwards compatibility safely without schema breaking changes (Non-Negotiable #2).
  - Course modal provides configuration input (`FolderModal.tsx`) with validation `[0, 9999]`.
  - Daily new cards studied across all decks in a course are deducted from `folder.settings.newPerDay`.

### 2.3 Single Source of Truth for SRS Counts
- **Files Created / Modified**: `src/lib/counts.ts`, `src/lib/counts.test.ts`, `src/components/Sidebar.tsx`, `src/modes/DashboardHome.tsx`, `src/modes/GlobalReviewMode.tsx`, `src/modes/LibraryView.tsx`, `src/components/StudyOptionsModal.tsx`.
- **Commit**: `1740ada`.
- **Behavior**:
  - Replaced ad-hoc counting loops across Home, Sidebar, Library, Global Review, and Study Options with `getQueueCounts()`, `getFolderCounts()`, and `getDeckCounts()`.
  - Guarantees exact agreement of `new`, `learning`, `review`, and `totalDue` across every screen for any deck or course configuration.
  - `findNextQueueItem()` in `GlobalReviewMode` strictly enforces course-level daily new-card limits when selecting the next card.

### 2.4 Resolution of "Not started" vs Learning/Due Contradiction
- **Files Modified**: `src/lib/counts.ts`, `src/modes/DashboardHome.tsx`.
- **Commit**: `1740ada`.
- **Behavior**:
  - Progress on course cards is defined as `started = learningTotal + learned` and `progressPct = Math.round((started / total) * 100)`.
  - A course card displays `"Not started"` only when `started === 0`.
  - Even if all cards have interval < 21 days (young review or learning), actual progress is accurately reflected (e.g. 94% started), eliminating student demoralization.

### 2.5 Realistic Review Duration Estimate
- **Files Modified**: `src/lib/counts.ts`, `src/modes/DashboardHome.tsx`.
- **Commit**: `1740ada`.
- **Behavior**:
  - `calculateReviewDurationEstimate(counts, decks)` samples historical time differences between review log events in `card.history`.
  - Outliers (> 180s) and multi-session idle gaps are filtered out.
  - If historical data exists, average seconds per review is computed (clamped between 15s and 90s). If no history exists, defaults to 30s per card.
  - New cards are weighted 1.6x slower than reviews (e.g. 48s per new card) to reflect first-time reading and conceptual comprehension.

### 2.6 Cap-Aware 7-Day Queue Forecast
- **Files Modified**: `src/lib/counts.ts`, `src/modes/DashboardHome.tsx`.
- **Commit**: `1740ada`.
- **Behavior**:
  - Day 0 in the forecast identically matches `totalDue` ready today.
  - Days 1–6 include scheduled review-phase cards due on that date plus new-card backlog metered out at the course/deck daily cap.
  - Eliminates the contradiction where Day 0 showed 114 cards and Day 1 abruptly dropped to 0 due to ignoring new-card pipelines.

### 2.7 SM-2 Edge-Case Test Suite
- **Files Modified**: `src/lib/sm2.test.ts`.
- **Commit**: `025a10f` (*test(sm2): add edge-case tests for lapses, ease floor, interval rounding, and relearning*).
- **Behavior Verified**:
  - **Lapses**: Multiple consecutive lapses increment `card.lapses` count, reset reps to 0, reset interval to 1 day, apply Anki's -0.20 ease penalty, and enter relearning (`relearning: true`, 10m delay).
  - **Ease Floor**: Repeated Hard ratings or lapses on low-ease cards never drop `easeFactor` below `MIN_EASE = 1.30`. Ease values are strictly rounded to 2 decimal places.
  - **Interval Rounding**: All intervals generated for Hard, Good, and Easy are strictly positive integers (`Number.isInteger()`), clamped to `MAX_INTERVAL = 36,500`.
  - **Same-Day Relearning**: Answering Again while in relearning reschedules to 1m and retains relearning state; answering Good graduates the card back to review mode with interval 1 day; queue prioritizes due relearning cards ahead of new cards.

### 2.8 Casual Flashcard Mode Regression Suite
- **Files Created / Modified**: `src/modes/FlashcardMode.tsx`, `src/modes/FlashcardMode.test.ts`.
- **Commit**: `d03f87d` (*test(casual-mode): add regression tests for keyboard, swipe, and performance budget*).
- **Behavior Verified**:
  - Advancing by keyboard (`ArrowRight`, `ArrowLeft`) clamps index to `[0, total]`, sets transition direction, and resets flip state.
  - Advancing by swipe strictly enforces the 90px threshold (`SWIPE_THRESHOLD_PX = 90`): offset < -90px advances (+1), offset > 90px decrements (-1), and |offset| <= 90px springs back to center (0).
  - Flip duration constant is locked to 120ms (`FLIP_DURATION_MS = 120`).
  - Large deck scalability: decks with > 60 cards automatically switch from dot buttons to a lightweight range slider, protecting DOM rendering performance.
  - Performance budget: 2,000 index transitions on a 5,000-card deck execute in < 5ms (well under the 100ms budget).
  - Data integrity: shuffle operations using `mulberry32` PRNG do not mutate the raw cards array; passing a null seed restores original card order.

---

## 3. Test Suite Status

All 129 tests across 10 test suites pass cleanly:
- `src/lib/date.test.ts`: 10 passed (DST, day rollover, cutoff hours)
- `src/lib/stats.test.ts`: 8 passed (habit streak counting through yesterday)
- `src/lib/counts.test.ts`: 14 passed (unified counts, caps, progress, estimates, forecast)
- `src/lib/sm2.test.ts`: 23 passed (SM-2 intervals, lapses, ease floor, relearning)
- `src/modes/FlashcardMode.test.ts`: 5 passed (casual mode keyboard, swipe, budget, immutability)
- `src/components/FormattedCardText.test.ts`: 7 passed (formatting parser)
- `src/lib/csv.test.ts`: 43 passed (CSV parsing baseline)
- `src/lib/duplicates.test.ts`: 11 passed (deduplication)
- `src/lib/gemini.test.ts`: 5 passed (Gemini API fallback)
- `src/lib/sync.test.ts`: 3 passed (sync utilities)

TypeScript typecheck (`tsc --noEmit`): **0 errors**.

---

## 4. What Remains for Subsequent Sessions

1. **Session 3 / 4 (CSV Ingestion & Non-Negotiable #1)**:
   - Remove `formatNumberedList` text stripping from `parseFlashcards` and `parsePastedText` in `src/lib/csv.ts`.
   - Preserve raw question and answer strings byte-for-byte upon import.
   - Shift numbered list beautification exclusively to the display layer (`FormattedCardText.tsx`).
2. **Session 5 (Persistence & Storage Architecture)**:
   - Migrate from synchronous 5MB `localStorage` to IndexedDB repository with automated schema versioning, automatic backup export before migration, and tested rollback (Non-Negotiable #2).
   - Request `navigator.storage.persist()` on supported browsers.
3. **Session 6 (Mobile File Sync Fallback)**:
   - Add mobile-friendly alternative for File System Access API (e.g. folder zip upload / directory input fallback) to satisfy Non-Negotiable #6.
