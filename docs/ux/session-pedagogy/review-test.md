# Work Package D: Endless Review + Practice Test (Items 10, 16, 17)

## Status
- **Current Step**: Items 10 and 16 complete and tested. Moving to Item 17 (Exam-realism pack: per-section timing, negative marking with Skip 0 pts button and Raw/Net Exam Score, persistent test-history archive).
- **Completed Items**:
  - Item 10: Endless review option (`'endless'` preset alongside 10/20/All and 5m/15m sprints in `src/lib/studySessions.ts`, `src/components/StudyOptionsModal.tsx`, `src/modes/ReviewMode.tsx`, `src/modes/GlobalReviewMode.tsx`, with non-blocking checkpoint banner `data-testid="review-checkpoint-banner"`).
  - Item 16: Answer explanations in `TestMode.tsx` report view and pure helper `src/lib/test/explanations.ts` (offline deterministic 1-line "Why:" summary + on-demand "Explain with Gemini" button on each question row).
- **Pending Items**:
  - Item 17: Exam-realism pack in `src/lib/test/examRealism.ts` and `src/modes/TestMode.tsx` (per-section timing option, negative-marking option with "Skip (0 pts)" button and Raw/Net Exam Score, persistent test-history archive via `recall.test.history` and "Test History" drawer/view).

## Plan & Architecture Notes
1. **Item 10 (Endless Review)**:
   - Extend `src/lib/studySessions.ts` with session preset types (`'10' | '20' | 'all' | '5m' | '15m' | 'endless' | 'custom'`), checkpoint calculation helpers (`shouldShowReviewCheckpoint`, `formatReviewCheckpointBanner`, practice-ahead card selection when due/new queues are exhausted in endless mode).
   - Update `src/components/StudyOptionsModal.tsx` to offer `'endless'` ("Endless · Keep going until I stop") alongside `10`, `20`, `All`, `5m`, `15m`, and `Custom`.
   - Update `src/modes/ReviewMode.tsx` and `src/modes/GlobalReviewMode.tsx` to support endless review mode (can be toggled or entered via StudyOptionsModal or in-header/toolbar toggle), cycling practice/ahead cards seamlessly when due/new queues are exhausted, and showing the non-blocking checkpoint banner (`data-testid="review-checkpoint-banner"`) every N (e.g. 20, or configurable/15-20) reviewed cards with "Keep Going" and "Finish Session" buttons.
2. **Item 16 (Answer Explanations)**:
   - Create `src/lib/test/explanations.ts` with pure deterministic `buildOfflineWhyExplanation(question, response)` that extracts key facts/differences from the card's prompt and expected answer without HTML or hallucinated facts, plus helper for 1-line AI prompt/explanation.
   - Wire into `src/modes/TestMode.tsx` report view on each graded question row (`data-testid="test-question-why-${q.id}"`) and add an "Explain with Gemini" button (`data-testid="test-explain-gemini-${q.id}"`) that opens `GeminiExplainModal` (or fetches inline AI explanation when configured).
3. **Item 17 (Exam-Realism Pack)**:
   - Create `src/lib/test/examRealism.ts` with pure functions and types for:
     - Per-section timing (`SectionTimeLimits`, computing section order/bounds, remaining section time, section lock/auto-advance).
     - Negative marking (`NegativeMarkingPenalty`: `0 | 0.25 | 0.5 | 1`, `Skipped` response handling = `0` marks, `calculateExamScores` returning both Raw Score and Net Exam Score).
     - Persistent test-history archive (`TEST_HISTORY_STORAGE_KEY = 'recall.test.history'`, `loadTestHistory`, `saveTestAttempt`, bounded to last 50 attempts, filterable by deck).
   - Wire into `src/modes/TestMode.tsx` config screen, active taking screen ("Skip (0 pts)" button when negative marking is active, section timer badge in header), report screen (Raw Score + Net Exam Score), and "Test History" archive drawer/view accessible from both config and report screens.
