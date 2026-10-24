# Work Package C: Optionality & Games (`games.md`)

## Status
- **Branch**: `subagent-Games-Experience-Engineer-self-ca1a8f2d`
- **Item 12 (Default Tesla Roadster Study Breaks OFF)**: Completed & Committed
- **Item 14 (Falling Terms Wave Difficulty Curve & HUD)**: Completed & Verified
- **Item 15 (Time-Boxed 3-Minute Game Break Timer)**: In Progress
- **Last Verified**: Item 14 unit & component tests green (`src/lib/games/difficultyProgression.test.ts`, `src/modes/FallingMode.test.tsx`). Running full `tsc` + `vitest` before commit.

## Plan & Architecture

### Item 12: Default 'Tesla Roadster Study Breaks (Every 15 Cards)' OFF
- **Goal**: Interrupting flashcard flow must be opt-in. When `recall.settings.roadsterIncentive` is unset (`null` or `undefined`), `isRoadsterIncentiveEnabled()` returns `false`.
- **Files**:
  - `src/lib/roadsterGame.ts`: Update `isRoadsterIncentiveEnabled()` to return `raw === 'true' || raw === '1'` (and `false` when `null`/`undefined`). Add `resetRoadsterIncentiveInMemoryForTests()` or ensure `inMemorySettings` handles resets cleanly.
  - `src/components/SettingsModal.tsx`: Ensure the toggle switch in `SettingsModal > Study Features > Tesla Roadster Study Breaks (Every 15 Cards)` reflects `false` by default and persists `true`/`false` when toggled.
  - `src/modes/CrossyRoadMode.test.tsx`, `src/components/CrossyRoadBreakModal.test.tsx`: Add unit & component tests verifying fresh user defaults to `false`, toggling ON enables it, and toggling OFF disables it.

### Item 14: Falling Terms Escalating Wave Difficulty Curve & HUD
- **Goal**: Explicit escalating fall speed, spawn cadence, concurrent cap, and denser distractors per wave, displayed prominently as `"Wave N"` (`data-testid="falling-wave-badge"`) with wave-up indicator.
- **Files**:
  - `src/lib/games/difficultyProgression.ts`: Enhance `getFallingWaveConfig(waveNumber)` to return `{ wave, label: 'Wave N', fallSpeed, spawnIntervalSec, maxConcurrent, distractorCount, optionCount, goldChance }` (clamped for 390px mobile ergonomics: e.g. Wave 1 has 3 distractors / 4 options, Wave 2-3 has 4 distractors / 5 options, Wave 4+ has 5 distractors / 6 options, with escalating speed and tighter spawn intervals).
  - `src/lib/studyQuestions.ts`: Allow `buildMultipleChoiceOptions` to accept an optional `distractorCount = 3` parameter (backwards-compatible default `3`) so higher waves can present denser distractors.
  - `src/modes/FallingMode.tsx`: Wire `getFallingWaveConfig(wave)` into capsule creation, spawn loop, and strike options (`mcOptions`), render prominent `data-testid="falling-wave-badge"` (`Wave {wave}`) and wave-up indicator banner, while keeping the MCQ/Written (`4-Choice Strike` / `Type-In`) switch working seamlessly.

### Item 15: Optional 3-Minute 'Game Break' Timer
- **Goal**: Time-boxed game sessions so games stay a break, not a sink.
- **Files**:
  - `src/lib/games/gameBreakTimer.ts`: Pure state & settings helper (`GAME_BREAK_TIMER_ENABLED_KEY = 'recall.games.breakTimer'`, `GAME_BREAK_TIMER_DURATION_KEY = 'recall.games.breakTimerSec'`, default off, default duration 180s / 3m, formatting helpers, countdown & `+3 min extension` state transitions).
  - `src/components/GameBreakTimerBar.tsx`: Reusable Liquid Glass countdown pill (`tabular-nums`) and calm full-screen completion overlay (`"Game break complete · Ready to return to study?"` with `"Back to Study"` and `"+3 min extension"` buttons, zero em dashes).
  - `src/components/GamesHubModal.tsx`: Optional toggle `"3-Minute Game Break Timer"` persisted via `writeSetting('recall.games.breakTimer', ...)`.
  - `src/modes/MatchMode.tsx`, `src/modes/FallingMode.tsx`, `src/modes/BlocksMode.tsx`, `src/modes/CrossyRoadMode.tsx`: Integrate `GameBreakTimerBar` in HUD and handle `"Back to Study"` (`onExit`).
