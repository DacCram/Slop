# Work Package B2: Reminders + Widgets & Analytics (Items 7, 18, 19, 20)

## Status
- [x] Item 7: PWA Push / Notification & Optional Email/Webhook Reminders (`src/lib/pwa/reminders.ts` + `src/components/SettingsModal.tsx` + `src/hooks/usePwa.ts`)
- [x] Item 18: Weak Spots Nudge Widget (`src/lib/features/weak.ts` + `src/components/WeakSpotsNudgeWidget.tsx` + `src/modes/DashboardHome.tsx`)
- [ ] Item 19: Collapsible 12-Week Activity Grid (`hasMeaningfulActivityData` in `src/lib/features/history.ts` + `src/components/StudyHistorySection.tsx` + `src/modes/DashboardHome.tsx`)
- [ ] Item 20: Per-Deck Retention & Forecast Accuracy (`calculatePerDeckRetention`, `calculateForecastAccuracy` in `src/lib/features/history.ts` + `src/components/StudyHistorySection.tsx`)

## Architecture & Implementation Notes
- Zero stored data format changes (`AppData`, `Deck`, `SRSCard`).
- Preferences persisted via `readSetting` / `writeSetting` from `src/lib/repo` (`recall.reminders.config`, `recall.reminders.lastSentDay`).
- Tests written before logic changes (`npx tsc --noEmit` and `npx vitest run` green before each commit).
- Zero em dashes in UI copy; mobile-first 390px layout with 44px touch targets and 16px input font size where applicable.
