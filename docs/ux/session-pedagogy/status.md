# Slopcards Pedagogy, Habit, Games, Test & Scheduler Overhaul — Session Status

## Status (Updated 2026-10-24)
- **Baseline**: Prior WIP committed at `c91c495` (105 test files / 932 tests green, `tsc --noEmit` clean). Unfinished SM-2 learning ease experiment parked on `wip/sm2-learning-ease`.
- **Work Packages in Progress**:
  - [ ] **WP-A (Learn Mode Pedagogy)**: Items 1, 2, 3, 4, 5, 13
  - [ ] **WP-B1 (Daily Revision Feasibility)**: Items 6, 8, 9
  - [ ] **WP-B2 (Reminders + Widgets & Analytics)**: Items 7, 18, 19, 20
  - [ ] **WP-C (Optionality + Games)**: Items 12, 14, 15 (Item 11 is blank in spec)
  - [ ] **WP-D (Endless Review + Practice Test)**: Items 10, 16, 17
  - [ ] **WP-E (Backend / Scheduler & Anki Import)**: Items 21, 22
- **Next Steps**:
  1. Complete isolated branch implementations across WP-A..WP-E with unit & component tests first.
  2. Merge branches sequentially into `master`, resolving shared-file conflicts (`SettingsModal.tsx`, `DashboardHome.tsx`, `featureSettings.ts`, `counts.ts`, `App.tsx`).
  3. Run full test suite (`npx vitest run`) and typecheck (`npx tsc --noEmit`) before final verification and summary.
