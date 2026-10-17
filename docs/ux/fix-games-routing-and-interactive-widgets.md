# Fix Game Routing, Interactive Analytics Widgets, Bottom Clipping & Exam Countdown

## Status
- [x] **Step 1 (Bug 1)**: Fix game routing (`roadster` / `crossy`, `falling`, `blocks`, `match`) in `src/App.tsx`, `src/components/TopNav.tsx`, `src/components/AppHeader.tsx`, `src/components/StudyModeSwitcher.tsx`, `src/components/BottomNav.tsx`, and remove duplicate `<StudyModeSwitcher />` from `src/modes/DeckEditorView.tsx`.
- [x] **Step 2 (Bug 2)**: Fix bottom clipping on `DashboardHome.tsx` (`lg:!h-auto lg:!overflow-visible lg:pb-10`, `<main>` smooth scroll with `overflow-y-auto overflow-x-hidden pb-12`), fix redundant `"No cards covered yet today (Covered today: 0 cards)"` subtitle, and surface the `Exam Countdown & Priority Target` card in Row 2 alongside `7-Day Forecast` and unify Row 3 (`12-Week Activity + Accuracy Trend`, `Weekly Retention & Ratings`, `14-Day Backlog Burn-Down`).
- [x] **Step 3 (Bug 3)**: Make all 3 new widgets (`Time to Clear`, `Accuracy Trend`, and `14-Day Backlog Burn-Down`) genuinely interactive (`DashboardHome.tsx` & `StudyHistorySection.tsx`).
- [x] **Step 4**: Write/update automated tests (`npm test -- --run` -> 99 files / 857 tests passing), run full verification gate (`typecheck`, `test`, `compare.mjs`, `build`), and deploy live via `npx wrangler deploy` (`https://recall.recall-flashcards.workers.dev`, Version ID `12aa5f0c-b49e-4b2a-9f9a-f2dfd930b9b4`).

---

## Root Cause Analysis & Architecture Notes
1. **Bug 1 (Game Routing Opens Chapter 1 DeckEditorView)**:
   - In `src/App.tsx`, `isStudyView` was missing `mode === 'roadster'` and `mode === 'falling'`. When `roadster` (`crossy`) or `falling` was selected, `isStudyView` evaluated to `false`, causing `App.tsx` to fall into the `!isStudyView` branch where `activeDeck ? <DeckEditorView ... /> : ...` rendered `DeckEditorView` (`Browse`) instead of the game.
   - Added `normalizeStudyMode()` in `src/App.tsx` so both `'roadster'` and `'crossy'`, `'falling'`, `'blocks'`, and `'match'` resolve properly in `parseHash()` and `handleLaunchGame()`.
   - Updated `TopNav.tsx` (`MODES` used by `AppHeader.tsx`) to include `roadster` and `falling`, enabled `includeAllGames` on `<StudyModeSwitcher />` across study modes, and removed the duplicate `<StudyModeSwitcher compact />` from `src/modes/DeckEditorView.tsx`.
2. **Bug 2 (Bottom Clipping on Home, Redundant Subtitle, Missing Exam Countdown)**:
   - Updated `DashboardHome.tsx` root container with `lg:!h-auto lg:!overflow-visible lg:pb-10` and `src/App.tsx` `<main>` container with `overflow-y-auto overflow-x-hidden pb-12` so `14-Day Backlog Burn-Down` is never clipped at the bottom.
   - Replaced the redundant subtitle under `Today` with `"Covered today: X cards · Active streak: Y days"`.
   - Reorganized `DashboardHome.tsx` Row 2 into a 12-column desktop bento grid (`lg:col-span-7` `7-Day Forecast` + `lg:col-span-5` `Exam Countdown & Priority Target` with active exam countdowns or 1-click course target buttons for `AC116`, `AC113`, and `Law and Business`) and Row 3 into a 3-column desktop analytics bento row (`lg:col-span-4` each).
3. **Bug 3 (Interactive Analytics Widgets)**:
   - `Time to Clear` ring widget in `DashboardHome.tsx` now cycles through `Queue Pace`, `Quick 5m Sprint` (with 1-click `Start 5m Sprint ->`), and `Due Only Time` (with 1-click `Reviews Only ->`), plus `5m Sprint` and `15m` quick-launch pills.
   - `Accuracy Trend` sparkline in `StudyHistorySection.tsx` now supports `14D | 30D` range toggling and clickable/hoverable day points with a live readout pill that syncs with the `12-Week Activity` summary.
   - `14-Day Backlog Burn-Down` in `StudyHistorySection.tsx` now includes interactive pace simulator pills (`Current Pace | +15/day | +30/day | +50/day`) that recalculate the dashed projection line, `"Clear in ~Xd"` badge, and sprint target, plus clickable/hoverable historical (`-14d` to `Today`) and projected (`+1d` to `+7d`) points with a live readout bar at the bottom.
