# Work Package B1: Daily Revision Feasibility (`daily-habits.md`)

## Status

- **Package**: B1 — Daily Revision Feasibility (Items 6, 8, 9)
- **Current Phase**: Initializing workspace (`npm ci`), designing pure helper modules and tests for Item 6 (Daily Goal Widget), Item 8 (Streak Hygiene & Weekly Freeze), and Item 9 (Vacation / Backlog Mode).
- **Completed Items**:
  - [x] Item 6: Daily goal widget (`src/lib/features/dailyGoal.ts`, `src/components/DailyGoalWidget.tsx`, mounted on `DashboardHome.tsx`)
  - [x] Item 8: Streak hygiene (`src/lib/features/streakHygiene.ts`, `src/lib/stats.ts`, surfaced on `DashboardHome.tsx` & `Sidebar.tsx`)
  - [ ] Item 9: Vacation / backlog mode (`src/lib/features/vacationBacklog.ts`, `src/lib/counts.ts`, `src/components/VacationBacklogModal.tsx`, mounted on `DashboardHome.tsx`)

---

## Architecture & Implementation Plan

### Item 6: Daily Goal Widget
- **Settings key**: `recall.daily.goal` (stored via `readSetting` / `writeSetting`, default `30` cards/day, presets `15`, `30`, `50`, `100`, plus `+/-` stepper with 44px touch targets).
- **Pure module**: `src/lib/features/dailyGoal.ts`
  - `DEFAULT_DAILY_GOAL = 30`, `DAILY_GOAL_PRESETS = [15, 30, 50, 100]`, `MIN_DAILY_GOAL = 5`, `MAX_DAILY_GOAL = 500`
  - `readDailyGoal(): number`, `writeDailyGoal(goal: number): number`
  - `computeDailyGoalStatus({ cardsCoveredToday, dailyGoal, totalDueRemaining }): DailyGoalStatus`
  - Returns `cardsCoveredToday`, `dailyGoal`, `progressPct` (0..100), `remainingToGoal`, `goalMet` (`cardsCoveredToday >= dailyGoal`), `queueCleared` (`totalDueRemaining === 0`), `isCaughtUp` (`goalMet || queueCleared`), and `caughtUpReason` (`'both' | 'goal' | 'queue' | null`).
- **Component**: `src/components/DailyGoalWidget.tsx` mounted on `DashboardHome.tsx`.

### Item 8: Streak Hygiene & Weekly Freeze
- **Settings key**: `recall.streak.log` (JSON object storing `{ clearedDates: string[]; freezeUsedDates: string[]; claimedFreezeWeeks?: string[] }`).
- **Backward Compatibility**: `calculateStreak(days, today, options?)` in `src/lib/stats.ts` preserves exact behavior when called with 1 or 2 arguments (`calculateStreak(days, today)`) so `tests/lab/sim.test.ts` and existing callers remain 100% green.
- **Pure module**: `src/lib/features/streakHygiene.ts` & `calculateQualifiedStreak` in `src/lib/stats.ts`
  - A day `d` qualifies if `(days[d] ?? 0) >= dailyGoal` OR `clearedDates.includes(d)`.
  - Weekly streak freeze: 1 freeze per ISO week (`YYYY-Www`). Can be claimed manually or auto-applied to a single missed day in an ISO week to bridge a streak.
  - "Streak at risk" state when `streak > 0` and today (`todayKey`) is not yet qualified (`!todayQualified`).
- **Surfaces**: `DashboardHome.tsx` and `Sidebar.tsx`.

### Item 9: Vacation / Backlog Mode
- **Settings key**: `recall.vacation.until` (`YYYY-MM-DD` or empty string).
- **Pure module**: `src/lib/features/vacationBacklog.ts`
  - `readVacationUntil()`, `writeVacationUntil(dateStr | null)`, `pauseNewCardsForDays(days, today)`, `resumeNewCards()`, `isVacationActive(today, vacationUntil?)`
  - `calculateCatchUpPlan({ dueBacklog, currentPace, spreadDays, today })`: reuses burn-down pace math from `StudyHistorySection.tsx` to compute a day-by-day catch-up schedule spreading the due review backlog over `N` days.
- **Counts enforcement**: `src/lib/counts.ts` (`getDeckCounts`, `getFolderCounts`, `getQueueCounts`, `findNextQueueItem`) checks `isVacationActive(today)` so `new` available is `0` across Home, Sidebar, Library, and SRS while `srsToday(now) <= vacationUntil` without altering any card data.
- **UI**: `src/components/VacationBacklogModal.tsx` (and banner/trigger on `DashboardHome.tsx`).
