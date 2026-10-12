# Design Changes Log — Session 7A

## Status
- **Current Session**: Session 7A (Design System, Home, and SRS Study)
- **Active Task**: Item 3 — SRS Study (centered card, dynamic type scaling, spring flip, next intervals, fading keyboard hints, progress bar, undo, focus mode, touch swipe)
- **Item 1 (Design System)**: COMPLETED
- **Item 2 (Home)**: COMPLETED
- **Item 3 (SRS Study)**: IN PROGRESS
- **Item 4 (Accessibility, Focus Rings & Final Review)**: PENDING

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
