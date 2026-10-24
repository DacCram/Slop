# Work Package A: Learn Mode Pedagogy (Items 1, 2, 3, 4, 5 & 13)

## Status
- **Branch**: `subagent-Learn-Pedagogy-Engineer-self-ef156c1d`
- **Overall Progress**: In Progress (Setting up status doc & starting Item 13)
- **Completed Items**: None yet
- **In Progress**:
  - Item 13: Optional `linkGameResults` (`recall.feature.game_priority`, default `false`) in `featureSettings.ts`, `counts.ts`, `SettingsModal.tsx`, and Learn Mode options.
- **Pending**:
  - Pure Learn engine (`src/lib/learn/learnEngine.ts` + `src/lib/learn/adaptive.ts`) with full unit test coverage
  - Item 1: True recourse "Override: I was right" (hidden on skipped, reverses/defers miss side-effects, restores stage/pips/SRS/stats/queue)
  - Item 2: Two-strike mastery per stage with interleaving delay, header & feedback pips (`data-testid="learn-stage-pips"`), backward-compatible checkpointing
  - Item 3: True adaptive round composition (weighted by easeFactor, lapses, testMisses, gameMisses when enabled, session misses; expanding spacing gaps; truthful Adaptive UI subtitle)
  - Item 4: Wrong-answer teaching moment ("Explain with Gemini" button `data-testid="learn-explain-gemini"` opening `GeminiExplainModal` in both stages and all question types, requeue later in round)
  - Item 5: Checkpoints banner (`data-testid="learn-checkpoint-banner"` with `{mastered}/{total} mastered · pause and resume anytime`) and optional daily/session card mastery goal ("Master X cards today")

---

## Detailed Design & Implementation Notes

### Item 13: Link Game Results to Scheduling (`recall.feature.game_priority`)
- Key: `linkGameResults` -> `'recall.feature.game_priority'`, default `false`.
- `src/lib/features/featureSettings.ts`: Added to `FeatureKey`, `FeatureSettings`, `FEATURE_STORAGE_KEYS`, `FEATURE_METADATA`.
- `src/lib/counts.ts`: When `isFeatureEnabled('linkGameResults')` is true, `findNextQueueItem` prioritizes due learning/review cards with higher `gameMisses` (without changing which cards are due or total queue counts). When false, 100% identical to baseline.
- `src/components/SettingsModal.tsx` & `src/modes/LearnMode.tsx`: Toggleable in Settings and in Learn's options panel.
