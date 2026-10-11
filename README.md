# Recall · Spaced Repetition & Flashcard Web Application

A single-page web application merging the UI/UX of **Quizlet** (3D flip cards, swipe gestures, Match game mode, clean card browser) with the memory engine of **Anki** (SuperMemo SM-2 algorithm, learning steps, daily review limits, and dynamic interval badges), featuring frictionless **Google Gemini Notebook CSV drag-and-drop import**.

---

## Features

### 1. Gemini Notebook CSV Import & Parser
- **Native Gemini Format**: Direct support for 2-column exports (`Question,"Answer"`).
- **RFC 4180 Client-Side Engine**: Robust parser handling commas inside quotes, escaped double quotes (`""`), and multiline answers with zero external backend services.
- **Smart Header Detection**: Detects generic headers like `Front,Back` or `Question,Answer` and discards them; real card content on row 1 is preserved as Card #1.
- **Full-Screen Drag & Drop**: Drop `.csv`, `.tsv`, `.txt`, or Recall `.json` backups anywhere onto the window or open the dedicated Import modal.
- **Instant Preview**: Shows detected card count, recognized delimiter, skipped empty rows, sample card preview, and destination selector (new deck vs. append to existing).
- **Clipboard Fallback**: Dedicated "Paste Text / CSV" tab for quick copy-pastes.

### 2. Anki Spaced Repetition Engine (SM-2)
- **Mathematical SM-2 Implementation**:
  - Initial Ease Factor: `2.5` (minimum `1.3`).
  - Intervals: $I(1) = 1\text{d}$, $I(2) = 6\text{d}$, $I(n) = \text{round}(I(n-1) \times EF)$.
  - Canonical Ease update: $EF' = EF + (0.1 - (5 - q) \times (0.08 + (5 - q) \times 0.02))$.
  - Modifiers: Hard ($1.2\times$), Good (SM-2 standard), Easy ($1.3\times$ bonus).
  - Lapses: Repetitions reset to 0, ease drops by 0.2, card enters 10m relearning step.
  - Intra-day learning steps ($1\text{m} \rightarrow 10\text{m} \rightarrow \text{graduate}$).
- **Queue & Limits**: Daily new card and review limits with in-session "Custom study" limit extensions (+10 new, +50 reviews).
- **Dynamic Next-Interval Badges**: Real-time interval previews directly on the rating buttons (`<10m`, `1d`, `6d`, etc.).
- **Live Counter Pill**: `[New: X (Sky)]` `[Learning: Y (Orange)]` `[To Review: Z (Emerald)]`.
- **Session Undo**: Revert accidental ratings via `U` or `Ctrl+Z`.
- **Celebration Screen**: Accuracy rate, total study duration, speed per card, rating distribution bar, and countdown until next card is due.

### 3. Quizlet-Style Casual Flashcard Mode
- Smooth 3D card flips with CSS `perspective: 1000px`, `transform-style: preserve-3d`, and Framer Motion spring physics.
- Arrow button navigation, arrow keys (`←` / `→`), and touch swipe gestures.
- Seeded pseudo-random shuffle (`R`).
- Star/bookmark toggle (`S`) with "Study starred only" filter.
- Reverse mode ("Question first" vs "Answer first").
- Web Speech API text-to-speech reader (`T`).
- Visual dot track navigation with interactive slider for large card sets.

### 4. Match / Scatter Game Mode
- Scrambled grid of floating tiles (Terms & Definitions) with 6-pair ($3 \times 4$) or 8-pair ($4 \times 4$) configurations.
- Match recognition: correct pairings glow emerald and vanish; incorrect pairings flash rose with a shake animation and add a $+1\text{s}$ penalty.
- High-precision `requestAnimationFrame` stopwatch timer.
- Local persistent leaderboard tracking personal best records with confetti bursts.

### 5. Card Browser & Deck Editor
- Search with real-time text highlighting across fronts, backs, and tags.
- Quick filter pills (`All`, `Due`, `New`, `Learning`, `Review`, `Starred`) with dynamic count badges.
- Tag filter dropdown.
- Inline card editor (double-click any row to edit) and quick card creator.
- Multi-select bulk actions: Bulk Star/Unstar, Bulk Reset to New, and Bulk Delete with undo toast.
- Export options:
  - **Gemini CSV**: 2-column clean format (re-importable).
  - **Anki TSV**: `#separator:tab`, `#html:true`, `<br>` tags ready for Anki desktop/mobile.
  - **JSON**: Full deck data with SRS schedule and review history.

### 6. Persistence & UI Delights
- Client-side persistence in `localStorage` with JSON backup export and restore.
- Pre-loaded with 50 Accounting Fundamentals cards (covering multiline entries, financial ratios, IAS standards, and escaped quotes).
- Theme: Dark / Light mode with zero flash on page reload.
- Full keyboard shortcut navigation (`?` opens reference dialog).

---

## Getting Started

### Development
```bash
npm run dev
```

### Run Tests
```bash
npm test
```
Runs the 42 unit tests covering the RFC 4180 CSV parser and the SM-2 engine.

### Production Build
```bash
npm run build
```
Generates production assets in `/dist`.
