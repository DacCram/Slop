# Slopcards Pedagogy, Habit, Games, Test & Scheduler Overhaul — Session Status

## Status (Completed 2026-10-24)
- **Baseline**: `c91c495`
- **Final Master Head**: `1909e4b`
- **Test Suite**: 124 test files / 1,049 unit & component tests passing (0 failures).
- **TypeScript**: `tsc --noEmit` clean (0 errors).
- **Em Dash Audit**: Zero em dashes across all UI code and test suites.
- **Production Build**: Vite + PWA precache (53 entries) clean.
- **Cloudflare Deployment**: Deployed live at `https://recall.recall-flashcards.workers.dev` (Version ID: `c2812287-6271-4938-aa0d-04471e4fc50f`).

## Completed Work Packages & Acceptance Matrix

### LEARN MODE PEDAGOGY
- **Item 1 (I was right override)**: Full recourse override (`src/lib/learn/learnEngine.ts`, `computeOverrideTransition`) in `src/modes/LearnMode.tsx`. Reverses demotions, removes wrong-answer requeue, prevents Weak Spots miss attribution, and awards strike progress and SRS sync rating (`data-testid="learn-override-correct"`).
- **Item 2 (Two-strike mastery)**: Requires 2 correct answers per stage (`0 -> 1 Familiar`, `1 -> 2 Mastered`) with interleaved in-round spacing. Rendered as 2 pips on the card header (`data-testid="learn-stage-pips"`) and progress feedback.
- **Item 3 (True adaptive round composition)**: `buildAdaptiveRoundQueue` in `src/lib/learn/learnEngine.ts`. Weighted selection by ease deficit, lapses, and misses, with expanding spacing gaps (2, 4, 6 cards apart). Truthful adaptive indicator in top bar (`data-testid="learn-adaptive-badge"`). Written remains fully disable-able.
- **Item 4 (Wrong-answer teaching moment)**: Wrong-answer panel provides `"Explain with Gemini"` (`data-testid="learn-explain-gemini"`), opens `src/components/GeminiExplainModal.tsx`, and requeues card later in round.
- **Item 5 (Checkpoints & Daily Goal)**: Round checkpoint banner (`data-testid="learn-checkpoint-banner"`, `"{mastered}/{total} mastered · pause and resume anytime"`). Optional daily goal (`"Master X cards today"`, presets 0/10/15/25 in Learn options, persisted via `recall.learn.daily_goal`) with header progress badge and celebratory banner.

### DAILY REVISION FEASIBILITY
- **Item 6 (Daily goal widget)**: `src/components/DailyGoalWidget.tsx` mounted on `DashboardHome.tsx` (`data-testid="daily-goal-widget"`). User-set goal (`recall.daily.goal`, presets 15/30/50/100/steppers), tabular progress bar, and `"Caught up for today"` state (`data-testid="daily-goal-caught-up-badge"`).
- **Item 7 (Reminders)**: `src/lib/pwa/reminders.ts` and `src/components/SettingsModal.tsx`. Client-side SW notifications, time picker (`HH:MM`), Web Push subscription, test notification trigger, and optional email reminder address.
- **Item 8 (Streak hygiene)**: `src/lib/features/streakHygiene.ts`. Streak requires clearing due queue or hitting daily goal. Shows `"Streak at risk"` badge (`data-testid="streak-at-risk-badge"`, `data-testid="sidebar-streak-at-risk-badge"`) and 1 weekly freeze (`recall.streak.log`). Backward-compatible with `tests/lab/sim.test.ts`.
- **Item 9 (Vacation / Backlog mode)**: `src/lib/features/vacationBacklog.ts` and `src/components/VacationBacklogModal.tsx`. One-tap `"Pause new cards for N days"` (`recall.vacation.until`), enforced across `src/lib/counts.ts`. Backlog catch-up planner spreading due cards over 3/5/7/14 days.
- **Item 10 (Endless review option)**: `src/lib/studySessions.ts`, `src/components/StudyOptionsModal.tsx`, `src/modes/ReviewMode.tsx`, and `GlobalReviewMode.tsx`. Adds `"Endless · Keep going until I stop"` session preset, cycling cards seamlessly with non-blocking checkpoints every 20 reviews (`data-testid="review-checkpoint-banner"`).

### OPTIONALITY & GAMES
- **Item 12 (Default Tesla breaks OFF)**: Defaulted unset `recall.settings.roadsterIncentive` to `false` (OFF) for new users in `src/lib/roadsterGame.ts` while keeping the toggle working in `SettingsModal.tsx`.
- **Item 13 (Link game results to scheduling)**: Feature setting `linkGameResults` (`recall.feature.game_priority`, default `false`) in `src/lib/features/featureSettings.ts`. When ON, prioritizes cards with `gameMisses` in `findNextQueueItem` and Learn rounds; default OFF is 100% baseline-identical.
- **Item 14 (Falling Terms difficulty curve)**: `src/lib/games/difficultyProgression.ts` and `src/modes/FallingMode.tsx`. Escalating speed, spawn cadence, and distractor density (4 to 6 options), with prominent `"Wave N"` badge (`data-testid="falling-wave-badge"`) and wave-up banner.
- **Item 15 (Time-boxed game break timer)**: `src/lib/games/gameBreakTimer.ts` and `src/components/GameBreakTimerBar.tsx`. 3-minute game break timer toggle in `GamesHubModal.tsx`, live countdown pill (`data-testid="game-break-timer-pill"`), and completion overlay with `"Back to Study"` and `"+3 min extension"` across Match, Falling, Blocks, and Roadster modes.

### PRACTICE TEST
- **Item 16 (Answer explanations)**: `src/lib/test/explanations.ts` and `src/modes/TestMode.tsx`. Deterministic offline `"Why:"` explanation line for each question in the test report, plus on-demand `"Explain with Gemini"` action opening `GeminiExplainModal`.
- **Item 17 (Exam realism pack)**: `src/lib/test/examRealism.ts` and `src/modes/TestMode.tsx`. Optional per-section timing with section countdown and auto-advance; optional negative marking (penalty for incorrect answers, skipped scores 0); persistent test history archive (`recall.test.history`) with a drawer/modal viewing past attempts.

### WIDGETS & ANALYTICS
- **Item 18 (Weak spots nudge widget)**: `src/components/WeakSpotsNudgeWidget.tsx` mounted on `DashboardHome.tsx`. Dynamic prompt (`"${count} cards need attention · ${minutes} min fix"`, zero em dashes), launching Weak Spots revision on tap.
- **Item 19 (Collapsible 12-week activity grid)**: `src/lib/features/history.ts` (`hasMeaningfulActivityData`) and `src/components/StudyHistorySection.tsx`. Collapses 84-cell grid into a motivating teaser banner until user accumulates 5 active days or 25 reviews, with expand/collapse toggle (`data-testid="activity-grid-collapse-toggle"`).
- **Item 20 (Per-deck retention & forecast accuracy)**: `src/lib/features/history.ts` and `src/components/StudyHistorySection.tsx` under Intervals/Pace. Renders 30-day per-deck retention pass rates and calibration forecast accuracy comparing exponential forgetting curve predictions $R = 0.9^{t/I}$ against actual outcomes.

### BACKEND / SCHEDULER & IMPORT
- **Item 21 (FSRS-style scheduling & SM-2 bridge)**: `src/lib/fsrs.ts`. FSRS-5 memory model (stability $S$, difficulty $D$, retrievability $R$), target retention slider (85-95%, default 90%), and lossless bidirectional bridge to `SRSCard` without breaking schema changes. Selectable per deck in `DeckSettingsModal.tsx` (`recall.deck.<id>.scheduler`).
- **Item 22 (Anki .apkg import)**: `src/lib/import/apkg.ts`. Pure TypeScript ZIP + SQLite3 database parser for `.apkg` packages (`collection.anki2` / `collection.anki21`), sanitizing HTML to text, cloze conversion, media filtering, and optional scheduling import toggle wired into `ImportModal.tsx` and `CreateDeckModal.tsx`.
