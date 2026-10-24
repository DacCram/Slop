# Work Package C: Optionality & Games (`games.md`)

## Status
- **Branch**: `subagent-Games-Experience-Engineer-self-ca1a8f2d`
- **Item 12 (Default Tesla Roadster Study Breaks OFF)**: Completed & Committed (`d89f32c`)
- **Item 14 (Falling Terms Wave Difficulty Curve & HUD)**: Completed & Committed (`410a65d`)
- **Item 15 (Time-Boxed 3-Minute Game Break Timer)**: Completed & Verified
- **Last Verified**: Full `npx tsc --noEmit` + `npx vitest run` green across all 107 test files.

## Summary of Delivered Items

### Item 12: Default 'Tesla Roadster Study Breaks (Every 15 Cards)' OFF
- **What Changed**:
  - `src/lib/roadsterGame.ts`: Changed `isRoadsterIncentiveEnabled()` so that when `recall.settings.roadsterIncentive` is unset (`null` or `undefined`), it returns `false` (OFF) rather than `true`. Updated `setRoadsterIncentiveEnabled()` and `writeRoadsterPref()` to support `null` resets cleanly.
  - `src/components/SettingsModal.tsx`: Preserved the `SettingsModal > Study Features > Tesla Roadster Study Breaks (Every 15 Cards)` toggle switch (`aria-label="Toggle Tesla Roadster Study Breaks"`), which now initializes to `false` for new users and persists `'true'` / `'false'` when toggled.
- **Tests**:
  - `src/modes/CrossyRoadMode.test.tsx`: Verifies `isRoadsterIncentiveEnabled()` defaults to `false` when unset and toggles ON/OFF.
  - `src/components/CrossyRoadBreakModal.test.tsx`: Verifies the `SettingsModal` switch renders with `aria-checked="false"` by default when unset and toggles ON/OFF.

### Item 14: Falling Terms Escalating Wave Difficulty Curve & HUD
- **What Changed**:
  - `src/lib/games/difficultyProgression.ts`: Updated `getFallingWaveConfig(waveNumber)` to return `{ wave, label: "Wave N", fallSpeed, spawnIntervalSec, maxConcurrent, distractorCount, optionCount, goldChance }`, escalating fall speed (`4.6%/s` up to `11.1%/s`), tightening spawn cadence (`3.2s` down to `1.5s`), increasing concurrent capsules (`2` up to `5`), and escalating distractor count (`3` distractors / `4` options in Wave 1, `4` distractors / `5` options in Waves 2-3, `5` distractors / `6` options in Wave 4+, clamped for 390px mobile ergonomics).
  - `src/lib/studyQuestions.ts`: Extended `buildMultipleChoiceOptions(targetCard, pool, answerSide, seed, distractorCount = 3)` with an optional `distractorCount` parameter (clamped `1..5`, default `3`).
  - `src/modes/FallingMode.tsx`: Wired `getFallingWaveConfig(wave)` into capsule spawning, fall speed, and strike options (`mcOptions`), added prominent `data-testid="falling-wave-badge"` (`Wave N`) in the top header HUD, enhanced the wave-up banner (`data-testid="falling-wave-banner"`), and preserved the `Switch to Type-In` / `Switch to 4-Choice Strike` MCQ/Written toggle.
- **Tests**:
  - `src/lib/games/difficultyProgression.test.ts`: Unit tests for `getFallingWaveConfig(wave)` speed, spawn interval, max concurrent, and distractor/option escalation.
  - `src/modes/FallingMode.test.tsx`: Component tests verifying `data-testid="falling-wave-badge"`, wave advancement after 6 cleared capsules, `data-testid="falling-wave-banner"`, and strike option density scaling from 4 to 5 choices in Wave 2.

### Item 15: Optional 3-Minute 'Game Break' Timer
- **What Changed**:
  - `src/lib/games/gameBreakTimer.ts`: Pure state & settings module persisting `recall.games.breakTimer` (default `false`) and `recall.games.breakTimerSec` (default `180` seconds / 3 minutes) via `readSetting`/`writeSetting`, plus `createGameBreakTimerState`, `tickGameBreakTimerState`, `extendGameBreakTimerState`, and `formatGameBreakSeconds`.
  - `src/components/GameBreakTimerBar.tsx`: Reusable Liquid Glass tabular-nums countdown pill (`data-testid="game-break-timer-pill"`, `data-testid="game-break-timer-countdown"`) and calm completion overlay (`data-testid="game-break-complete-overlay"`, `"Game break complete · Ready to return to study?"`) with `"Back to Study"` (`data-testid="game-break-back-to-study"`) and `"+3 min extension"` (`data-testid="game-break-extend-button"`) buttons.
  - `src/components/GamesHubModal.tsx`: Added `"3-Minute Game Break Timer"` toggle switch (`data-testid="games-hub-break-timer-toggle"`) under Step 1 in the Games Hub modal.
  - `src/modes/MatchMode.tsx`, `src/modes/FallingMode.tsx`, `src/modes/BlocksMode.tsx`, `src/modes/CrossyRoadMode.tsx`: Wired `<GameBreakTimerBar onBackToStudy={onExit} />` into the top HUD of all four arcade game modes.
- **Tests**:
  - `src/lib/games/gameBreakTimer.test.ts`: Unit tests for default OFF state, persistence, formatting, countdown tick, and `+3 min extension`.
  - `src/components/GameBreakTimerBar.test.tsx`: Component tests for toggling the countdown pill, counting down to `00:00`, displaying the completion overlay, extending by `+3 min`, and returning to study.
  - `src/components/GamesHubModal.test.tsx`: Component test for the `"3-Minute Game Break Timer"` toggle in `GamesHubModal`.
