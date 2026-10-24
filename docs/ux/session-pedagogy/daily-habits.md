# Work Package B1: Daily Revision Feasibility (`daily-habits.md`)

## Status

- **Package**: B1 — Daily Revision Feasibility (Items 6, 8, 9)
- **Current Phase**: Completed all 3 items (Items 6, 8, 9). Running final full TypeScript (`npx tsc --noEmit`) and Vitest (`npx vitest run`) verification before final commit.
- **Completed Items**:
  - [x] Item 6: Daily goal widget (`src/lib/features/dailyGoal.ts`, `src/components/DailyGoalWidget.tsx`, mounted on `DashboardHome.tsx`)
  - [x] Item 8: Streak hygiene (`src/lib/features/streakHygiene.ts`, `src/lib/stats.ts`, surfaced on `DashboardHome.tsx` & `Sidebar.tsx`)
  - [x] Item 9: Vacation / backlog mode (`src/lib/features/vacationBacklog.ts`, `src/lib/counts.ts`, `src/components/VacationBacklogModal.tsx`, mounted on `DashboardHome.tsx`)

---

## Architecture & Implementation Summary

### Item 6: Daily Goal Widget
- **Settings key**: `recall.daily.goal` (stored via `readSetting` / `writeSetting`, default `30` cards/day, presets `15`, `30`, `50`, `100`, plus `+/-` stepper with 44px touch targets).
- **Pure module**: `src/lib/features/dailyGoal.ts`
  - `DEFAULT_DAILY_GOAL = 30`, `DAILY_GOAL_PRESETS = [15, 30, 50, 100]`, `MIN_DAILY_GOAL = 5`, `MAX_DAILY_GOAL = 500`
  - `readDailyGoal(): number`, `writeDailyGoal(goal: number): number`, `stepDailyGoal(currentGoal, deltaSteps)`
  - `calculateDailyGoalProgress({ cardsCoveredToday, dailyGoal, totalDue }): DailyGoalProgress`
  - Returns `cardsCoveredToday`, `dailyGoal`, `progressPct` (0..100), `remainingToGoal`, `goalMet` (`cardsCoveredToday >= dailyGoal`), `queueCleared` (`totalDue <= 0`), `isCaughtUp` (`goalMet || queueCleared`), and `caughtUpReason` (`'both' | 'goal' | 'queue' | null`).
- **Component**: `src/components/DailyGoalWidget.tsx` mounted on `DashboardHome.tsx` inside the focal Today block.
- **Tests**: `src/lib/features/dailyGoal.test.ts`, `src/components/DailyGoalWidget.test.tsx`, `src/modes/DashboardHome.test.tsx`.

### Item 8: Streak Hygiene & Weekly Freeze
- **Settings key**: `recall.streak.log` (JSON object storing `{ clearedDates: string[]; freezeUsedDates: string[] }`).
- **Backward Compatibility**: `calculateStreak(days, today, options?)` in `src/lib/stats.ts` preserves exact legacy behavior when called without `options` (`calculateStreak(days, today)`) so `tests/lab/sim.test.ts` and existing callers remain 100% green.
- **Pure module**: `src/lib/features/streakHygiene.ts` & `calculateQualifiedStreak` in `src/lib/stats.ts`
  - A day `d` qualifies only if `(days[d] ?? 0) >= dailyGoal` OR `clearedDates.includes(d)`.
  - Weekly streak freeze: 1 freeze per ISO week (`YYYY-Www`). Can be claimed manually (`claimWeeklyStreakFreeze`) or auto-applied to a single missed day in an ISO week when preceded by a qualified day.
  - "Streak at risk" state when `streak > 0` and today (`todayKey`) is not yet qualified (`!todayQualified`).
- **Surfaces**: `DashboardHome.tsx` (Today block subtitle row) and `Sidebar.tsx` (Motivating Habit Streak Widget).
- **Tests**: `src/lib/features/streakHygiene.test.ts`, `src/components/StreakHygieneUI.test.tsx`, `src/lib/stats.test.ts`, `tests/lab/sim.test.ts`.

### Item 9: Vacation / Backlog Mode
- **Settings key**: `recall.vacation.until` (`YYYY-MM-DD` or `null`).
- **Pure module**: `src/lib/features/vacationBacklog.ts`
  - `readVacationUntil()`, `writeVacationUntil(dateStr | null)`, `pauseNewCardsForDays(days, today)`, `resumeNewCards()`, `isVacationActive(today, vacationUntil?)`, `getVacationStatus(today, vacationUntil?)`
  - `computeBurnDownProjection(...)` shared with `src/components/StudyHistorySection.tsx`
  - `calculateCatchUpPlan({ dueBacklog, spreadDays, today, scheduledByDate })`: computes a day-by-day catch-up schedule spreading the due review backlog over `N` days.
- **Counts enforcement**: `src/lib/counts.ts` (`getDeckCounts`, `getFolderCounts`, `getQueueCounts`, `findNextQueueItem`, `calculateReviewForecast`) checks `isVacationActive(today)` so `new` available is `0` across Home, Sidebar, Library, and SRS while `srsToday(now) <= vacationUntil` without altering any card data.
- **UI**: `src/components/VacationBacklogModal.tsx` and trigger button / active vacation banner on `DashboardHome.tsx`.
- **Tests**: `src/lib/features/vacationBacklog.test.ts`, `src/components/VacationBacklogModal.test.tsx`, `src/lib/counts.test.ts`.
