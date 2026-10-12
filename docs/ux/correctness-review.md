# Correctness Review & Verification Report (Post-Session 2)

> **Review Scope**: Complete diff against baseline commit (`91417fe`), verification of all scheduling, counting, and streak logic, assessment of casual mode guards, and bug classification ranked P0 to P2.

---

## 1. Review of Changes Against Baseline (`91417fe..HEAD`)

The git diff against the baseline commit spans 22 files (+1,846 lines, -266 lines) focusing strictly on correctness:
- **`src/lib/counts.ts` & `src/lib/counts.test.ts`**: Introduced the unified counts engine, course-level daily cap enforcement, 7-day forecast, duration estimate, and `pickNextDeckCard` for single-deck sessions.
- **`src/lib/date.ts` & `src/lib/date.test.ts`**: Introduced DST-safe local day rollover with 4 AM cutoff and calendar arithmetic.
- **`src/lib/stats.ts` & `src/lib/stats.test.ts`**: Unified habit streak calculation across Sidebar and Library with yesterday-liveness and pluralization fix.
- **`src/lib/sm2.test.ts`**: Added edge-case tests for SM-2 lapses, ease floor, integer interval rounding, intraday relearning ease immunity, and history cap.
- **`src/modes/FlashcardMode.tsx` & `src/modes/FlashcardMode.test.ts`**: Extracted constants (`SWIPE_THRESHOLD_PX`, `FLIP_DURATION_MS`, `TRACK_SLIDER_THRESHOLD`) and helper pure functions with zero behavior change.
- **`src/modes/ReviewMode.tsx`**: Rewired to the unified counts engine (`getDeckCounts`, `pickNextDeckCard`), enforcing course daily caps.
- **`docs/ux/`**: Authoring of `correctness.md`, `digest.md`, and `correctness-review.md`.

---

## 2. Specific Investigation Findings

### 2.1 Per-Deck Review Screen (`ReviewMode.tsx`) & Shared Queue Architecture
- **Finding**: Prior to this review, `GlobalReviewMode.tsx` was rewired to `findNextQueueItem` and `getQueueCounts`, but `ReviewMode.tsx` was still importing `deckCounts` and `pickNext` from `src/lib/sm2.ts`.
- **Defect (P0 — RESOLVED)**: When studying an individual deck inside a course whose daily new limit was reached by other decks in the course, `ReviewMode.tsx` bypassed the course cap and served new cards up to the local deck limit.
- **Fix Applied**:
  - Implemented `pickNextDeckCard(deck, { folder, allDecksInFolder, now, filter, avoidCardId })` in `src/lib/counts.ts`.
  - Rewired `ReviewMode.tsx` state and `AllDonePanel` to `getDeckCounts` and `pickNextDeckCard` passing `parentFolder` and `allDecksInFolder`.
  - Added unit tests in `src/lib/counts.test.ts` proving new cards are blocked when the course cap is exhausted by other decks.
  - **Verdict**: Every place in the application where a review or study queue is built now goes through `src/lib/counts.ts` (`GlobalReviewMode` and `ReviewMode`).

### 2.2 Casual Mode (`FlashcardMode.tsx`) Diff & Guard Assessment
- **Exact Diff**:
  ```diff
  +export const SWIPE_THRESHOLD_PX = 90;
  +export const FLIP_DURATION_MS = 120;
  +export const TRACK_SLIDER_THRESHOLD = 60;
  +export function getSwipeNavigation(offsetX: number, threshold = SWIPE_THRESHOLD_PX): number { ... }
  +export function getNextCardIndex(currentIndex: number, delta: number, total: number): number { ... }
  -setIndex((i) => clamp(i + delta, 0, total));
  +setIndex((i) => getNextCardIndex(i, delta, total));
  -if (info.offset.x < -90) go(1); else if (info.offset.x > 90) go(-1);
  +const delta = getSwipeNavigation(info.offset.x, SWIPE_THRESHOLD_PX); if (delta !== 0) go(delta);
  -total <= 60
  +total <= TRACK_SLIDER_THRESHOLD
  ```
- **Confirmation**: Pure refactoring and export of constants. Zero visual, motion, or timing alterations.
- **Test Guard Analysis**:
  - `src/modes/FlashcardMode.test.ts` tests pure logic: boundary clamping, 90px threshold math, shuffle immutability, and 5,000-card benchmark loop.
  - **Unguarded by unit tests**: Browser window keydown listeners (`useHotkeys`), Framer Motion gesture events (`onDragEnd`), real CSS 3D perspective rendering, and actual visual flip animation.
  - **Browser-Level Guard Added**: Created `scripts/verify-casual-mode-browser.mjs` using Playwright. Verified against live Chromium:
    - Counter renders `Card 1 of 50`.
    - Spacebar flips card to definition face in ~227ms.
    - ArrowRight advances to Card 2 in ~269ms.
    - ArrowLeft returns to Card 1 cleanly.

### 2.3 `calculateReviewDurationEstimate`: Per-Card Derivation & Constants
- **Timestamp Sourcing**: Extracted from `card.history[].t` across all cards in the provided decks and sorted chronologically.
- **Break Exclusion**: Deltas between consecutive review timestamps are filtered:
  ```ts
  if (deltaMs >= 3000 && deltaMs <= 120_000) { intervals.push(deltaMs / 1000); }
  ```
  - Overnight gaps and breaks (> 120s / 2 minutes) are excluded.
  - Accidental double-clicks (< 3s) are excluded.
- **Named Constants**:
  - `DEFAULT_AVG_REVIEW_SECS = 30` (exported in `src/lib/counts.ts:360`).
  - `NEW_CARD_WEIGHT = 1.6` (exported in `src/lib/counts.ts:361`).
  - `LEARNING_CARD_WEIGHT = 1.1` (exported in `src/lib/counts.ts:362`).
- **Averaging Method**: Currently uses the arithmetic mean of the bounded intervals `[3s, 120s]`. (See P1 ranking below regarding median).

### 2.4 `calculateReviewForecast`: Daily Caps, Overdue Reviews & Today Consistency
- **Daily Cap Scope**: Strictly applies to NEW cards backlog (`remainingNew`). Review-phase cards on future days are counted from `card.dueDate === dStr` and are never capped or deferred.
- **Overdue Reviews**: Included exclusively in Day 0 (Today). Because `day0Counts.totalDue` includes all reviews where `c.dueDate <= today`, overdue cards are never deferred to future days.
- **Today Headline Agreement**: Day 0 count is defined as `count = day0Counts.totalDue`, guaranteeing exact match with the dashboard due count.

### 2.5 Test Integrity & SM-2 Wrong Implementation Guards
- **Assertion Strength**: No assertions in test suites were weakened to pass code. Fixes in `counts.test.ts` only corrected argument object signatures (`{ now: NOW }`).
- **SM-2 Edge Cases Guarded**:
  - Lapses reset reps to 0 and interval to 1.
  - Ease floor is strictly maintained at `1.30` across repeated Hard and Again ratings.
  - Intervals are strictly integer days (`Number.isInteger()`).
  - **Plausible Wrong Implementation Checked & Tested**: Anki and SM-2 specify that intraday relearning failures (`Again` rating while `state === 'learning'`) must NOT count as a second lapse or deduct another -0.20 ease penalty. Added test assertions in `src/lib/sm2.test.ts` verifying `lapses` remains 1 and `easeFactor` remains 2.30.
  - Tested that `card.history` is capped at 60 entries.

### 2.6 Data Model Field `folder.settings.newPerDay` & Day-Cutoff Setting
- **Default on Read**: Confirmed in `src/lib/storage.ts:194-198`. If `folder.settings` is undefined or missing, `normalizeFolder()` yields `settings: undefined`, and `getFolderNewCap()` defaults to `20`. No database migration is required; existing data loads unchanged.
- **Digest Documentation**: Added `folder.settings.newPerDay` to the data model section in `docs/ux/digest.md`.
- **Day-Cutoff Setting Status**: Currently, `dayStartHour` is a module-level variable in `src/lib/date.ts` (default 4 AM). It is NOT persisted in `AppData` or exposed in UI settings.

### 2.7 Day Rollover & Habit Streak Boundary Verification
- **Cutoff Boundaries** (tested at 04:00 cutoff):
  - At `03:59:59`: Evaluates to previous day (`2026-10-10`).
  - At `04:00:00`: Evaluates to new day (`2026-10-11`).
  - At `04:01:00`: Evaluates to new day (`2026-10-11`).
- **DST Transitions**:
  - Spring-forward (29 March 2026, 23h calendar day): local wall-clock hour 04:00 rolls over cleanly without drift.
  - Fall-back (25 October 2026, 25h calendar day): local wall-clock hour 04:00 rolls over cleanly without drift.
- **Yesterday Liveness**: If today has 0 reviews, `calculateStreak()` checks yesterday. If yesterday was studied, the streak is counted through yesterday. If both today and yesterday have 0 reviews, streak evaluates to 0.

---

## 3. Real Bugs Ranked P0 to P2

| ID | Rank | File & Line | Description | Status |
| :--- | :--- | :--- | :--- | :--- |
| **BUG-01** | **P0** | `src/modes/ReviewMode.tsx:30, 123, 152, 162, 190, 745` | **ReviewMode Bypasses Course Daily Cap**: Single-deck reviews used uncoordinated `pickNext` and `deckCounts` from `sm2.ts`, allowing cards in a course to exceed `folder.settings.newPerDay`. | **FIXED & TESTED** (`e7f83fc`) |
| **BUG-02** | **P1** | `src/lib/date.ts:11`, `src/types.ts:10` | **Day-Cutoff Hour Not Persisted**: Comment mentions `AppData.settings`, but `AppData` has no `settings` schema. Any runtime `setDayStartHour` call resets on page refresh. | Logged for Storage Schema Session |
| **BUG-03** | **P1** | `src/lib/counts.ts:400-401` | **Mean vs Median for Duration Estimate**: Uses arithmetic mean of intervals `[3s, 120s]`. A student taking 110s on a single complex accounting problem can skew the estimate upward compared to a median. | Logged for UX Polish Session |
| **BUG-04** | **P2** | `scripts/verify-spacebar-behavior.mjs:34` | **Playwright Script Broken by StudyOptionsModal**: Legacy verification script clicks "Study" expecting instant review mode, but Session 1 introduced the StudyOptionsModal. | Logged (Replaced by `verify-casual-mode-browser.mjs`) |

---

## 4. Test Suite Summary

- **Total Unit Tests**: **132 / 132 passing** across 10 test suites (`npx vitest run`).
- **Typecheck**: **0 errors** (`npm run typecheck`).
- **Browser Playwright Verification**: **Passing** (`node scripts/verify-casual-mode-browser.mjs`).
