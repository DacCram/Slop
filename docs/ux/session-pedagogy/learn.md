# Work Package A: Learn Mode Pedagogy (Items 1, 2, 3, 4, 5 & 13)

## Status
- **Branch**: `subagent-Learn-Pedagogy-Engineer-self-ef156c1d`
- **Overall Progress**: Complete (Verifying full `tsc --noEmit` and `vitest run`)
- **Completed Items**:
  - **Item 1**: True recourse `'Override: I was right'` (`data-testid="learn-override-correct"`) in `src/modes/LearnMode.tsx` & `src/lib/learn/learnEngine.ts`. Defers `optionalStore?.recordCardMiss(card.id, 'game')` until the user advances without overriding; when overridden, reverses session miss counters, restores streaks, removes the wrong-answer requeued item, and applies the exact correct-answer transition (stage pips, stage advancement, SRS sync rating, and accuracy stats).
  - **Item 2**: Two-strike mastery per stage (`strikesPerStage = 2` default in `LearnOptions`, no Stage 0 -> 2 shortcut). Requires 2 correct answers per stage with the second strike interleaved after at least 2 other cards when possible (or in the next round). Displays 2-dot stage progress pips on the question card header (`data-testid="learn-stage-pips"`) and in feedback copy (`"Correct · 1 of 2 for Familiar"`, `"Correct! Advanced to Familiar (2/2)"`, `"Correct! Card Mastered (2/2)"`). Resets pip count for the current stage on a wrong answer. Backward-compatible with existing saved checkpoints (`recall.learn.session.<deckId>`).
  - **Item 3**: True adaptive round composition in `src/lib/learn/learnEngine.ts` (`computeCardAdaptiveWeight`, `selectAdaptiveRoundCards`, `requeueItemWithSpacing`, `buildAdaptiveRoundQueue`). Weights unmastered cards by `easeFactor` (lower = higher priority), `lapses` (and history `r === 1`), `testMisses`, `gameMisses` (when `linkGameResults` is enabled), and `sessionMisses`; spaces repeat appearances in-round with expanding gaps (gap 2 after 1st exposure, gap 4 after 2nd, gap 6 after 3rd+). Truthful UI badge (`data-testid="learn-adaptive-badge"`) and roundSize selector (`data-testid="learn-round-size-{5|7|10|15}"`).
  - **Item 4**: Wrong-answer teaching moment in `src/modes/LearnMode.tsx`. Shows the expected answer, offers `"Explain with Gemini"` (`data-testid="learn-explain-gemini"`) opening `GeminiExplainModal` across both stages and all question types (MC, TF, Written), and requeues missed cards later in the round.
  - **Item 5**: Checkpoints banner (`data-testid="learn-checkpoint-banner"` with exact text `{mastered}/{total} mastered · pause and resume anytime`) on the round-complete screen (`data-testid="learn-round-checkpoint"`), plus optional daily/session card mastery goal (`"Master X cards today"`, presets Off / 10 / 15 / 25 via `data-testid="learn-daily-goal-{0|10|15|25}"`) persisted under `recall.learn.daily_goal` (`writeSetting`), header progress badge (`data-testid="learn-daily-goal-badge"`), and celebratory notice (`data-testid="learn-daily-goal-celebration"`) when met.
  - **Item 13**: Optional `'Link Game Results to Scheduling'` (`linkGameResults` under `recall.feature.game_priority`, default `false`) in `src/lib/features/featureSettings.ts`, `src/components/SettingsModal.tsx` (automatic via `FEATURE_METADATA`), `src/modes/LearnMode.tsx` (`data-testid="learn-toggle-game-priority"`), and `findNextQueueItem` in `src/lib/counts.ts`.

---

## Files Touched
- `src/lib/learn/learnEngine.ts` (new pure module)
- `src/lib/learn/learnEngine.test.ts` (new unit test suite)
- `src/modes/LearnMode.tsx`
- `src/modes/LearnMode.test.tsx`
- `src/lib/features/featureSettings.ts`
- `src/lib/features/featureSettings.test.ts`
- `src/lib/counts.ts`
- `src/lib/counts.test.ts`
- `docs/ux/session-pedagogy/learn.md`
