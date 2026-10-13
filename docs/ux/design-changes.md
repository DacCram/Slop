# Design Changes Log — Session 8

## Status
- **Current Session**: Session 8 (Feature UI Wiring & Comprehensive QA Sweep)
- **Active Task**: Part 2 — Comprehensive QA Sweep & Playwright Audit
- **Item 1 (Journal Entry Ledger Renderer)**: COMPLETED
- **Item 2 (Exam Mode & Pacing Forecast)**: COMPLETED
- **Item 3 (Weak Spots & Leeches Diagnostic & Study)**: COMPLETED
- **Item 4 (Study History Heatmap & Weekly Retention)**: COMPLETED
- **Item 5 (SRS-Only Reverse & Type-In Answer Modes)**: COMPLETED
- **Item 6 (Tags & Filtered Study Sessions)**: COMPLETED
- **Item 7 (Attachment Visual Polish & Apple Liquid Glass Cues)**: COMPLETED
- **Part 2 (Playwright QA Sweep across 1440, 1024, 768, 390px, 5,000 cards, perf check, qa.md)**: IN PROGRESS

---

## Session 8 Overview
Wired existing pure functional logic from `src/lib/features/` behind settings toggles with Apple liquid glass visual design cues:
- Journal entry two-column Dr/Cr ledger table with balance equation validation and raw toggle
- Exam readiness planner with target dates, pace calculation, readiness % tooltip, and contextual warnings
- Weak spots and leeches leaderboard with targeted study launcher
- Study history activity heatmap and weekly retention trends
- SRS-only reverse cards and type-in answer verification
- Test-first tags engine and tag-filtered study sessions
- Apple liquid glass specular highlights, frosted blur, and dark glass cues
- Mobile-first, WCAG 2.2 AA compliant, zero friction to casual mode.

---

## Session 8 — Item 7: Attachment Visual Polish & Apple Liquid Glass Cues
- **Liquid Glass Design System Tokens & Utilities (`src/index.css`)**:
  - Introduced `.glass-panel` component utility with layered `color-mix(in srgb, var(--surface-card) 85%, transparent)`, `backdrop-filter: blur(16px)`, `shadow-glass`, and an ultra-fine 1px specular highlight line along the top edge catching specular light reflection.
  - Added `.glass-pill` component utility for elevated tactile pills matching the `"All desks ⌄"` and `"Days ⌄"` pill badges from the user reference.
  - Dark theme specular lines tuned to `rgba(255, 255, 255, 0.15)` across Charcoal surfaces; Light theme specular lines tuned to `rgba(255, 255, 255, 0.35)` on Warm Paper surfaces.
- **Surface Integrations**:
  - Modal container (`src/components/Modal.tsx`) & Study Options dialog (`src/components/StudyOptionsModal.tsx`): top specular light reflection line with backdrop blur.
  - Weak Spots & Leeches Leaderboard (`src/components/WeakSpotsModal.tsx`): frosted glass items with specular highlights and shadow elevation.
  - Study History & Retention (`src/components/StudyHistorySection.tsx`): 12-week dot matrix activity grid and 8-week retention trend cards.
  - 7-Day Forecast chart & Today hero block in Dashboard Home (`src/modes/DashboardHome.tsx`): specular ambient light reflection lines.
  - 3D Flashcard Faces (`src/components/FlipCard.tsx`): specular highlight along card top border with zero impact on casual mode.

---

## Session 8 — Item 6: Tags & Filtered Study Sessions
- **Pure Functions Engine (`src/lib/features/tags.ts`)**:
  - `normalizeTag`: case-insensitive tag normalization stripping leading `#` and trimming whitespace.
  - `parseTags`: splits and parses comma-separated or whitespace-separated tag lists or arrays, returning deduplicated clean tags.
  - `extractAllTags`: aggregates all unique tags across cards, counting frequency and sorting descending with alphabetical tie-breaks.
  - `filterCardsByTags`: filters cards by matching any or all selected tags. Returns cards unchanged if selected tags list is empty.
  - `addTagToCard` & `removeTagFromCard`: immutably modifies `card.tags` without modifying stored text format or mutating original cards.
- **UI Integrations**:
  - `StudyOptionsModal.tsx`:
    - Section 4 "Filter by Tag" rendering tag chips (`#tag (count)`) with multi-tag toggle and "Clear tag filter" action.
    - Dynamically updates session cards count and caps limits to matching cards.
    - Passes `selectedTags` to `onStartSession`.
  - `App.tsx`:
    - Maintains `studySessionTags` state, clears on regular deck open, passes `tagFilter={studySessionTags}` into `ReviewMode`.
  - `ReviewMode.tsx`:
    - Accepts `tagFilter?: string[]`.
    - Filters review session queue to only cards matching selected tags.
    - Renders active tag filter pill (`#tag`) in the top filter bar with quick clear (`X`) button.
  - `DeckEditorView.tsx`:
    - Renders tag filter pill bar below search when deck has tags.
    - Each `CardEditorRow` displays `#tag` pill badges with remove action and inline `+ Tag` prompt.
- **Verification**:
  - Pure unit tests in `src/lib/features/tags.test.ts` (14 boundary tests passing).
  - Integration tests in `src/modes/ReviewMode.tags.test.tsx` (2 tests passing).

---

## Session 8 — Item 5: SRS-Only Reverse & Type-In Answer Modes
- **Pure Functions Engine (`src/lib/features/srsOptions.ts`)**:
  - `getCardFaceContent`: cleanly swaps card prompt and answer when `isReverse` is active without ever mutating the stored card object.
  - `normalizeAnswer`: lowercases, collapses whitespace, and trims trailing sentence punctuation while strictly preserving internal figures and decimal points (e.g. `£1,200.50`).
  - `compareAnswer`: Levenshtein edit distance and Sørensen-Dice similarity score returning exact match (`1.0`), close match (`>= 0.8`), or non-match with similarity percentage.
  - Typed settings persistence helpers (`isSrsReverseEnabled`, `setSrsReverseEnabled`, `isSrsTypeInEnabled`, `setSrsTypeInEnabled`) routing cleanly through `readSetting`/`writeSetting`.
- **UI Integrations**:
  - Study Options Modal (`StudyOptionsModal.tsx`): Section 3 dedicated SRS options card with checkboxes for Reverse Mode and Type-In Answer when mode is `'review'` and feature is enabled.
  - SRS Review Mode (`ReviewMode.tsx`) & Global SRS Review (`GlobalReviewMode.tsx`):
    - Added quick-toggle pills (`Reverse`, `Type-In`) in the top review filter bar.
    - Reverse mode swaps front prompt to `card.back` and back answer to `card.front` with distinct "Reverse Prompt" badge.
    - Type-in mode mounts an autofocus input directly docked at the bottom of the front card face. Typing disables conflicting hotkeys, and pressing `Enter` or clicking `Check` immediately reveals the answer.
    - Back card face renders comparison pill ("Exact match! 🎯", "Close (85%) ⚡", or "Check answer ✍️") with typed text vs target answer.
  - **Casual Mode Protected**: Zero modifications to `src/modes/FlashcardMode.tsx`. Casual wheel mode retains instant 3D flip feel with zero latency or friction.
- **Verification**:
  - Pure unit tests in `src/lib/features/srsOptions.test.ts` (12 tests passing).
  - Component integration tests in `src/modes/ReviewMode.srsOptions.test.tsx` (3 tests passing).


---

## Session 8 — Item 4: Study History Heatmap & Weekly Retention Trends
- **Heatmap & Retention Component (`src/components/StudyHistorySection.tsx`)**:
  - Wired pure `getReviewsPerDay` (12 weeks, 84 days) and `getWeeklyRetentionSeries` (8 weeks) from `src/lib/features/history.ts`.
  - Apple liquid glass cards with subtle specular highlight lines and backdrop blur.
  - Card 1: 12-Week Activity Heatmap with GitHub/Anki dot matrix, peak cards/day metric, current day ring indicator, and streak calculation from `stats.ts`.
  - Card 2: 8-Week Weekly Retention Trends with percentage success bars, color coded for memory mastery (emerald/sage for >= 80%, amber for lower), and rating distribution breakdown (Again, Hard, Good, Easy).
  - Clean boundary handling for empty reviews, sparse logs, and zero division.
- **Surface Integrations**:
  - Dashboard Home (`DashboardHome.tsx`): conditionally renders `StudyHistorySection` with deck cards and stats history when `studyHistory` is enabled.
- **Verification**:
  - Unit tests in `src/components/StudyHistorySection.test.tsx` verifying empty states, 12-week grid rendering, and retention rate calculation.


---

## Session 8 — Item 3: Weak Spots & Leeches Diagnostic & Targeted Study
- **Diagnostic Leaderboard & Modal (`src/components/WeakSpotsModal.tsx`)**:
  - Wired pure `isLeech` (lapses ≥ 4) and `rankHardestCards` functions from `src/lib/features/weak.ts`.
  - Added dual-view segmented tabs: "Hardest Cards" and "Leeches Only" with lapse count and ease factor badges.
  - Per-deck and global deck scope filters with deck origin metadata badges.
  - "Study Weak Spots" button dynamically launches targeted review session for flagged cards.
  - Quick action link to open difficult cards directly in the card editor.
- **Surface Integrations**:
  - Dashboard Home (`DashboardHome.tsx`): added "Weak spots" action button in primary study bar when feature is enabled.
  - Library View (`LibraryView.tsx`): added "Weak spots" button in the library toolbar next to sort controls.
  - Command Palette (`CommandPalette.tsx`): added "Study Weak Spots & Leeches" launcher action with flame icon and shortcut support.
  - App Shell (`App.tsx`): global state and study session launcher.
- **Verification**:
  - Unit tests in `src/components/WeakSpotsModal.test.tsx` verifying leech identification, hardest ranking, study session triggering, and empty states.

---

## Session 8 — Item 2: Exam Readiness & Pacing Planner
- **Target Exam Date Configuration (`src/components/FolderModal.tsx`)**:
  - Added target exam date input (`type="date"`) per course folder, stored cleanly in `FolderSettings.examDate`.
  - Explanatory caption on required daily pace and mastery readiness percentage.
- **Exam Readiness Badge & Plan (`src/components/ExamReadinessBadge.tsx`)**:
  - Wired pure `calculateExamPlan` logic from `src/lib/features/exam.ts`.
  - Displays formatted exam target date and days remaining (`d left` or `Past`).
  - Displays calculated daily pace plan (`X new/day until <Date>` or `All introduced`).
  - Displays projected finish date (`Projected finish: <Date>`).
  - Displays readiness percentage pill (`X% Ready`) with accessible definition tooltip (`Percentage of total cards mastered with reps ≥ 2 and interval ≥ 7 days`).
  - Surfaces contextual warnings (`EXAM_IN_PAST`, `EXAM_TODAY`, `IMPOSSIBLE_CAP`, `NOTHING_LEFT`) with alert icons and styling.
  - Rendered in course cards on Dashboard Home (`DashboardHome.tsx`) and course folder views in Library (`LibraryView.tsx`).
- **Verification**:
  - Unit tests in `src/components/ExamReadinessBadge.test.tsx` verifying plan calculations, readiness tooltip definition, past exam warnings, and null returns when disabled/unset.
  - Full TypeScript and Vitest passing.

---

## Session 8 — Item 1: Accounting Journal Entry Ledger Renderer
- **Pure Logic Integration & Settings Persistence**:
  - Implemented `src/lib/features/featureSettings.ts` using the repository interface (`readSetting` / `writeSetting`), providing toggles for all Session 8 feature modules (`recall.feature.*`).
  - Added "Study Features & Workflow Options" card section in `SettingsModal.tsx` with liquid glass toggle switches and reactive state persistence.
- **Journal Ledger Component (`src/components/JournalTable.tsx`)**:
  - Automatically identifies journal answers using `parseJournalEntry` when enabled in settings.
  - Renders a two-column Debit and Credit ledger table with `Dr` and `Cr` badges, indented credit rows, tabular monetary figures, and balance equation validation (`Balanced entry` / `Unbalanced: Dr £X ≠ Cr £Y` / `Account names only`).
  - Added tactile "Show raw" / "Ledger view" pill toggle on the card face.
  - Stored card text is strictly unmodified (`journal.raw` preserved).
  - Cleanly falls back to default formatted card text when parsing returns `null` or when toggled off.
- **Verification**:
  - Unit tests in `src/components/JournalTable.test.tsx` and `src/lib/features/featureSettings.test.ts`.
  - Comprehensive Playwright check in `scripts/verify-journal-entries.mjs` verifying all 7 canonical example entries from `journal.test.ts` in real browser UI, including "Show raw" interaction and database immutability.

---

## Session 7B — Item 6: Study Flow Keyboard, Text Selection Bridge & Modal Theme Unification
- **Study Mode Arrow Keys Navigation**:
  - In `ReviewMode.tsx` and `GlobalReviewMode.tsx`, implemented keyboard shortcuts:
    - `ArrowUp` / `ArrowDown`: Toggles card flip between front question and back answer.
    - `ArrowLeft`: Flips card if unrevealed; grades "Again" (1) if revealed.
    - `ArrowRight`: Flips card if unrevealed; grades "Good" (3) if revealed.
- **Card Text Highlighting & Drag Bridge**:
  - In `FlipCard.tsx`, resolved conflict between Tinder mouse drag and text selection:
    - Removed `select-none` on the card container and added `select-text cursor-text` to card content.
    - Stopped propagation on mouse `pointerdown` within the text body so mouse drags natively highlight text, while non-text areas (padding, edges, header, footer) preserve card drag.
    - Touch pointer events are preserved across the entire card so mobile Tinder swiping remains 100% responsive.
- **Study Options Modal Liquid Glass White Tokenization**:
  - In `StudyOptionsModal.tsx`, completely replaced legacy hardcoded palette with Session 7A liquid glass white tokens:
    - Replaced hardcoded cyan/amber/emerald badges with `--state-new`, `--state-learning`, `--state-review` semantic tokens.
    - Replaced zinc and slate container borders with `--border-subtle`, `--surface-card`, `--surface-subtle`, `--surface-elevated`.
    - Modal backdrop and panel updated with `backdrop-blur-xl`, `border-[var(--border-subtle)]`, and `data-modal="study-options"`.
- **Dashboard Home Spaced Schedule Tooltip Overflow Fix**:
  - In `DashboardHome.tsx`, re-anchored the "Spaced schedule" tooltip from `bottom-full mb-2` to `top-full mt-2`.
  - Prevents the tooltip from being clipped by the Today container's `overflow-hidden` boundary, ensuring the complete explanation text is legible on both mobile and desktop.

---

## Session 7B — Item 5: Accessibility and Contrast Pass
- **Automated Contrast Audit (`scripts/contrast.mjs`)**:
  - Executed automated WCAG 2.2 AA audit across every system surface and state token in both Light ("Warm Paper") and Dark ("Soft Charcoal") modes.
  - Light mode:
    - `text-primary` on `surface-base` (16.14:1) and `surface-card` (17.29:1) — PASS (target >= 7:1)
    - `text-secondary` on all surfaces (5.88:1 to 7.24:1) — PASS (target >= 4.5:1)
    - State tokens (`state-new`: 6.0:1–6.79:1, `state-learning`: 5.68:1–6.43:1, `state-review`: 6.11:1–6.80:1) — PASS (target >= 4.5:1)
  - Dark mode:
    - `text-primary` on all surfaces (13.09:1 to 15.71:1) — PASS (target >= 7:1)
    - `text-secondary` on all surfaces (5.31:1 to 7.27:1) — PASS (target >= 4.5:1)
    - State tokens (`state-new`: 6.96:1–8.19:1, `state-learning`: 7.31:1–8.73:1, `state-review`: 7.32:1–8.61:1) — PASS (target >= 4.5:1)
  - Result: 100% of tested pairs PASSED with zero failures.
- **Keyboard-Only Navigation Audit**:
  - Full keyboard control across all interactive surfaces:
    - Command Palette (`⌘K` / `Ctrl K`): arrow navigation (`↑`/`↓`), enter selection, escape dismiss, auto-focus.
    - Global shortcuts modal (`?`): comprehensive keyboard cheatsheet.
    - Casual Flashcards & SRS Review: full keyboard study flow without pointing devices.
    - Modal dialogs: Escape dismiss, tab trapping, explicit action buttons.
  - Visible focus indicators: high-contrast focus rings (`focus-visible:ring-2 focus-visible:ring-[var(--accent)]` and `outline-none`) applied to all actionable elements.
- **Motion & Sensory**:
  - `@media (prefers-reduced-motion: reduce)` in `src/index.css` overrides animation/transition durations to 0.01ms and turns off smooth scrolling.
- **Typography**:
  - 12px minimum font size enforced across badges, metadata, and controls (zero sub-12px text).

---

## Session 7B — Item 4: Everywhere Polish (Command Palette, Skeletons, Empty States, Toasts, Nomenclature)
- **Command Palette (`src/components/CommandPalette.tsx`)**:
  - Global `⌘K` (macOS) / `Ctrl K` (Windows/Linux) shortcut listener with platform-appropriate badge formatting.
  - Interactive search across:
    - Core actions: "New Deck", "Import Cards", "Back Up Now" (triggers live snapshot via `getBackupManager`), "Switch Theme" (toggles Warm Paper light and Soft Charcoal dark).
    - Courses (with badge and deck count).
    - Decks (with badge and card count).
    - Card terms: deep search matching questions and answers across all decks, navigating straight to the card in Flashcards or Editor.
  - Smooth keyboard navigation (`↑`, `↓`, `Enter`, `Esc`), spring transitions, and focus management.
  - Connected into `AppHeader.tsx` central search trigger button and documented in `ShortcutsModal.tsx`.
- **Skeleton Loaders (`src/components/SkeletonLoader.tsx`)**:
  - Reusable pulse loaders matching card layouts: `SkeletonCard`, `SkeletonStudyCard`, `SkeletonGrid` using `--surface-subtle`.
- **Empty States with Character**:
  - `LibraryView.tsx`: "Your library is quiet. Create a deck or paste CSV questions from NotebookLM to begin spaced repetition."
  - `DashboardHome.tsx`: clear, tactile drop target with one-drop import prompt.
- **Toasts with Undo (`src/store/ToastContext.tsx`)**:
  - Added support for interactive action callbacks (`action: { label, onClick }`), styled with glass card surface, design tokens, and high-contrast buttons.
- **Unified Nomenclature (Course & Deck)**:
  - Systematically audited and eliminated mixed jargon ("Course Folder", "Folder", "Study set", "Set").
  - Consistently standardized across the entire application on **Course** (folder/collection) and **Deck** (flashcard set).
  - Updated in `App.tsx`, `AppHeader.tsx`, `CreateDeckModal.tsx`, `AssignFolderModal.tsx`, `FolderModal.tsx`, `DashboardHome.tsx`, and `LibraryView.tsx`.
- **Typography & Accessibility**:
  - Enforced 12px minimum font size across all screens, replacing sub-12px styles (`text-[10px]`, `text-[11px]`) with `text-xs`.
  - Added visible focus rings (`focus-visible:ring-2 focus-visible:ring-[var(--accent)]`).
  - Preserved full reduced-motion support.
- Verified with `npm run typecheck` and full Vitest suite (637/637 tests passing).

---

## Session 7B — Item 3: Import, Backup, Sync Status & Settings
- Restyled Sync and Backup status indicators across `Sidebar.tsx` and `SettingsModal.tsx` into calm, unmistakable states:
  - `synced`: Calm sage indicator (`--state-review`), "Synced", timestamped subtext.
  - `syncing`: Pulsing blue indicator (`--accent`), "Syncing...", "Uploading changes".
  - `offline`: Calm amber indicator (`--state-learning`), "Offline mode", "Working locally".
  - `error`: Muted terracotta indicator (`#9c3f23`), "Sync error", "Tap to retry".
  - `reconnect-needed`: Calm amber border and badge with high-contrast "Reconnect" button.
  - `backup warning`: Clear amber pill for stale (>24h) or failed backups with direct action links.
- Restyled `SettingsModal.tsx` storage destinations, schedule pickers, and quota cards with warm editorial / soft charcoal tokens and 12px minimum typography.
- Restyled `ImportModal.tsx` navigation tabs, import destination selector, and 30-day history cards with design tokens and high-contrast labels.
- Preserved 100% of functional behavior, Web Worker async parsing, Google Drive sync, and GFS backup retention.
- Verified with `npm run typecheck` and full Vitest suite (637/637 tests passing).

---

## Session 7B — Item 2: Library Redesign & Gradient Covers
- Implemented subtle, deterministic gradient covers for deck cards using the non-state course accent palette (`COURSE_COLORS`: terracotta, plum, rose, violet, walnut, teal, graphite), strictly avoiding Spaced Repetition state colours (sapphire blue, amber, sage green).
- Added instant search filtering across study set names, descriptions, and card content with instant clear button (`X`).
- Added multi-criteria sorting: "Most Due", "Name (A–Z)", "Total Cards", and "Most Learned".
- Implemented HTML5 Drag and Drop into folder pills (`onDragOver`, `onDragEnter`, `onDrop`) with live visual cues and pulse prompts ("Drop card onto a folder to organize"), persisting via `store.assignDeckToFolder` with toast confirmation.
- Unified card counts without mixed units: standardized to card counts across all stats, headers, deck badges, and progress meters (`${counts.total} cards total`, `${due} cards ready`, `${counts.learned} of ${counts.total} cards learned`, `${today} cards reviewed today`).
- Updated `CountBadges` to consume official design system tokens (`--state-new`, `--state-learning`, `--state-review`, `--text-secondary`) and enforced 12px minimum typography.
- Verified with `npm run typecheck` and full Vitest suite (637/637 tests passing).

---

## Session 7B — Item 1: Casual Mode Surroundings Restyle
- Restyled Casual Flashcard Mode (`src/modes/FlashcardMode.tsx`) chrome, header, toolbar chips, card-face tags, and bottom controls using the warm editorial / soft charcoal tokens.
- Card face labels now display clean monospaced uppercase badges (`font-mono text-xs uppercase tracking-wider`).
- Toolbar chips (`Shuffle`, `Starred`, `Answer first`) use token-based interactive pill styling with 36px minimum touch targets and clear active states.
- The 2px top session progress bar, exit breadcrumb, and "Edit Set" button styled cleanly with `--accent` and `--border-subtle`.
- Card navigation buttons and card count indicators restyled with circular tactile buttons and tabular figures (`font-mono`).
- Completion screen styled with cohesive typography, `--accent` badge, and design system action buttons (`btn-primary`, `btn-secondary`).
- Zero alterations to wheel mechanics, physics, spring curves, or event handlers.
- Verified with `npm test -- src/modes/FlashcardMode.test.ts`, `node scripts/verify-casual-mode-browser.mjs`, and `node scripts/perf/compare.mjs scripts/perf/baseline.json`: all passed with 0 regressions.

---

## 1. Design System Implementation (Item 1)
- Implemented tokens from `docs/ux/tokens.css` as the single source of truth for colour, type, spacing, radius, elevation, and motion.
- Chose Option A ("Warm Editorial") as the recommended system theme with Apple-inspired liquid glass translucency.
- Self-hosted Fontsource packages (`@fontsource/newsreader`, `@fontsource/plus-jakarta-sans`, `@fontsource/jetbrains-mono`, `@fontsource/space-mono`). Removed Google Fonts CDN requests from `index.html` to eliminate layout shift, third-party requests, and improve privacy.
- Enabled System / Light / Dark toggle with automatic OS `prefers-color-scheme` listener and persisted settings.
- Added font family selection supporting "Newsreader (Serif)" and "Brutalist Mono".
- All WCAG 2.2 AA contrast checks pass in `scripts/contrast.mjs` (Primary text >= 7:1, Secondary text >= 4.5:1, State colours >= 4.5:1).
- Casual Flashcard Mode was protected and untouched (`src/modes/FlashcardMode.tsx`), passing all regression tests and performance baselines without regressions (`scripts/perf/compare.mjs`).

---

## 2. Home Screen Redesign (Item 2)
- Replaced repetitive header banners with a single focal "Today" block in plain language (`${new} new, ${toReview} to review · ${timeStr}`).
- Positioned the primary "Study today" button directly beside it, with a quieter "Reviews only" option for students wanting to clear due backlog without taking new cards.
- Built a compact 7-day forecast chart with a capped scale (preventing single spike days from crushing regular bars) using rounded liquid-glass columns and day labels.
- Implemented a 12-week activity heatmap (12 columns × 7 rows, 84 days) with 4 calm intensity levels, weekday labels, total review counts, and streak tracking.
- Redesigned Course cards featuring:
  - Apple Fitness-style circular SVG progress arcs displaying completion percentages.
  - Distinct new, learning, and due splits with their dedicated state colors.
  - Dedicated Course Accent Palette (`src/lib/courseColors.ts`) ensuring courses never collide with Spaced Repetition state colours (new sapphire, learning amber, review sage).
  - A per-course "Study Course" button.
- Replaced jargon (e.g. "SM-2", "short-term interval steps") with plain language ("Spaced schedule", "Active review steps"), with detailed explanations accessible behind helpful tooltips.
- Enforced 12px minimum typography across the entire home screen.

---

## 3. SRS Study Redesign (Item 3)
- Single Centered Card: Card viewport formatted with generous editorial whitespace, subtle liquid-glass depth, and responsive margins on mobile (390px) and desktop (1440px).
- Auto-scaling typography: `FaceContent` scales dynamically based on character length so long accounting problems and journal entries remain legible without awkward clipping.
- Spring flip animation: Quick, springy 3D card flip respecting physics and reduced-motion settings.
- Projected Next Intervals: Grade buttons display calculated next intervals in tabular mono (`previewLabels`), with "Good" treated as the primary default action.
- Fading Keyboard Shortcuts: Keyboard hints (`Space`, `1-4`, `U`, `F`) fade out to `opacity-25` after 3+ completed study sessions (`src/lib/studySessions.ts`), retaining clean aesthetics while remaining visible on hover/focus.
- Thin 2px Progress Bar: Pinned to the top of the viewport, persisting even when chrome is hidden in Focus Mode.
- Undo Scheduling Rollback: Quick undo available via button or keyboard (`U`, `Z`, `Ctrl+Z`) rolling back card reviews seamlessly.
- Focus Mode (`F` hotkey): Hides header, breadcrumbs, and distractions, showing only the card face, top progress bar, and grading controls with a quiet floating exit button.
- Calm End-of-Session Summary: Editorial completion view with total cards reviewed, session duration, and desaturated rating breakdown (Again, Hard, Good, Easy).
- Touch Gesture Grading: Touch swipe to grade with accessible button fallback and semantic backdrop-blur overlays.
- Repository integration: Tracked session counts through `readSetting`/`writeSetting`, preserving storage confinement rules and zero direct `localStorage` access.

---

## 4. Accessibility, Focus Rings, Motion & Verification (Item 4)
- Focus Rings: Universal `:focus-visible` styling (`outline: 2px solid var(--accent); outline-offset: 2px`) providing high-contrast (>6:1), unobtrusive keyboard navigation markers.
- Reduced Motion: Full `@media (prefers-reduced-motion: reduce)` support in `src/index.css` setting motion duration tokens to `0.01ms` and suppressing animations and transitions gracefully.
- Contrast & WCAG 2.2 AA Audit: Verified with `scripts/contrast.mjs` — 100% checks passing in both Light (Warm Paper) and Dark (Soft Charcoal) themes. Primary text >= 7:1 (achieving 14.5:1–17.3:1), Secondary text >= 4.5:1 (achieving 5.3:1–7.4:1), State colours >= 4.5:1.
- Minimum Font Size: Enforced 12px minimum typography across all interfaces, plus 16px minimum on mobile inputs to eliminate iOS auto-zoom.
- Touch Target Compliance: Navigation and grading actions provide 44px+ minimum touch hit targets with touch-friendly padding.
- Visual Verification Screenshots: Captured exactly two per finished screen:
  - Home: `docs/ux/screenshots/home-390px-dark.png` (390px mobile dark) and `docs/ux/screenshots/home-1440px-light.png` (1440px desktop light).
  - SRS Study: `docs/ux/screenshots/srs-study-390px-dark.png` (390px mobile dark) and `docs/ux/screenshots/srs-study-1440px-light.png` (1440px desktop light).
- Zero Regressions: All 50 test files and 637 Vitest tests passing; Casual Mode benchmark (`scripts/perf/compare.mjs`) verified at 0% regression against baseline.

---

## 5. Liquid Glass White Theme, Tinder Gestures & Attachment 5 Card Editor (Item 5)
- **Palette & Liquid Glass Theme**:
  - Replaced terracotta/orange elements with crisp white accent in Dark Mode (`#ffffff`, 17.5:1 AAA ratio) and obsidian slate in Light Mode (`#16191f`, 15.03:1 AAA ratio).
  - Maintained distinct blue (`state-new`), amber (`state-learning`), sage (`state-review`), and charcoal/warm-paper canvas colors.
  - Followed Attachment 4 aesthetic: frosted glass surfaces (`backdrop-blur-xl`), gentle curves (`rounded-3xl` / `rounded-2xl`), top specular reflection edge line, and tactile button bloom.
  - Streamlined `ThemePicker`: replaced non-functional 6-color preset grid with an Appearance modal featuring 3-way mode switch (Auto/Dark/Light), typography selector (Newsreader / Brutalist Mono), and active Liquid Glass White status badge.
- **Tinder-Style Gestures & Rating Pills (Attachments 2 & 3)**:
  - Added physical under-card layer peeking behind the active card with reactive scale and subtle translation on drag.
  - Angular tilt rotation on horizontal card drag (`rotate: dragOffset.x * 0.07` degrees).
  - High-craft docked rating pills with emojis and intervals: `😕 10 min`, `😐 1 day`, `🙂 1 day` / `🙂 3 days`, `😆 4 days`.
  - Directional swipe indicator badges updated with matching emoji icons.
  - Solid white pill "Show Answer" button with tactile shadow and eye icon.
- **Card Editor & Media Uploads (Attachment 5)**:
  - macOS window titlebar with traffic light control dots (`#ff5f56`, `#febc2e`, `#27c93f`), centered title, and deck name pill.
  - Split Frontside & Backside into main term/question input and context/sentence textarea.
  - Added image upload support: `imageUrl` on `SRSCard` via local file picker (`FileReader` data URL) and URL attachment.
  - Thumbnail preview with circular `X` delete button.
  - Non-media cards render unaltered without blank placeholders.
  - Footer with Delete, Cancel, and white pill "Save changes" / "Create" with `⌘↵` keycap.

---

## 6. Full Cloudflare Worker Backend & Google Drive Pipeline Integration (Item 6)
- **Automated Backup Runner (`worker/backupRunner.ts`)**:
  - Implemented token renewal using stored `google_refresh_token` in D1 to fetch ephemeral Google Drive access tokens.
  - Generates canonical JSON snapshots with ISO SHA-256 integrity checksums and per-deck RFC 4180 CSV exports.
  - Uploads snapshots and CSVs directly to the student's `"Flashcard Backups"` folder on Google Drive via multipart upload.
  - Autonomous Edge Cron Trigger (`0 3 * * *`) wired into Worker's `scheduled` export in `worker/index.ts`.
- **On-Demand Drive Access Token (`/api/auth/drive-token`)**:
  - Added authenticated endpoint in `worker/index.ts` allowing `DriveBackupDestination` on the client to obtain valid Google Drive access tokens for instant manual and on-change backups.
  - Fixed `Illegal invocation` browser fetch bug across all sync adapters and destinations by binding calls to `globalThis`.
- **Client OAuth Interception & Persistence**:
  - Added OAuth return listener in `src/App.tsx` intercepting `?auth_success=1&token=...&email=...`, storing credentials via `setSyncSession`, triggering immediate sync, and stripping query parameters cleanly.
  - Aligned `/api/auth/google/start` and `/api/auth/google` routes in `worker/index.ts`.
- **Vite Local Dev Forwarding**:
  - Configured Vite dev proxy in `vite.config.ts` forwarding `/api/*` to `http://127.0.0.1:8787` (`wrangler dev`).
  - Added `.dev.vars.example` template for local Wrangler development secrets.

---

## 7. Direct Browser-to-Google Drive Client Integration & Crash Prevention (Item 7)
- **Eliminated HTTP 500 Crash on Sign-In**:
  - Replaced blind `<a href="/api/auth/google/start">` navigation with an interactive client-side handler in `AccountModal.tsx`.
  - Removed failing Vite proxy that returned 500 when local port 8787 was not running.
- **Client-Side Google Identity Services Integration (`src/lib/backup/googleDriveAuth.ts`)**:
  - Loaded Google Identity Services (`https://accounts.google.com/gsi/client`) with CSP whitelist in `public/_headers` and `index.html`.
  - Implemented `connectGoogleDrive()` opening the official Google OAuth consent popup for `drive.file` and `userinfo.email`.
  - Upon user approval, saves access token and user email in repository settings, and triggers an immediate snapshot backup to Google Drive.
- **Interactive Google Drive Management in UI**:
  - `AccountModal.tsx`: Displays active Google Drive connection status, user email, "Back up to Google Drive now" button, "Open Google Drive" shortcut, and disconnect button.
  - Custom Google Cloud OAuth Client ID configuration box with straightforward guidance and persistent storage.
  - `SettingsModal.tsx`: Displays connected Google Drive email and 1-tap management button.
  - `DriveBackupDestination`: Directly creates/searches `"Flashcard Backups"` folder and uploads canonical JSON and CSV files to the user's personal Google Drive without requiring an external server.


