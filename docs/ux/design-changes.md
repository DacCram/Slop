# Design Changes Log — Session 7A

## Status
- **Current Session**: Session 7A (Design System, Home, and SRS Study)
- **Active Task**: Item 4 — Focus rings, reduced motion, accessibility audit, screenshots, digest update
- **Item 1 (Design System)**: COMPLETED
- **Item 2 (Home)**: COMPLETED
- **Item 3 (SRS Study)**: COMPLETED
- **Item 4 (Accessibility, Focus Rings & Final Review)**: IN PROGRESS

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
