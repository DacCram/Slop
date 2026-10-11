# Casual Flashcard Mode Specification

> **PROTECTION DIRECTIVE**: This document defines the exact architecture, motion physics, input handling, and performance characteristics of the Casual Flashcard Mode as audited in Session 1. **Do not regress these behaviours in any future session.** Future enhancements must build upon this foundation (e.g. enhancing the wheel-style feel) while preserving snappy responsiveness.

---

## 1. Files & Components Involved

| File / Component | Responsibility |
| :--- | :--- |
| [`src/modes/FlashcardMode.tsx`](file:///c:/Users/pande/Documents/antigravity/zealous-hubble/src/modes/FlashcardMode.tsx) | Main casual study container. Manages deck ordering, active card index, flip orientation, navigation direction, shuffle seed, starred filter, reversed question/answer mode, TTS speech, hotkeys, drag thresholding, and progress indicators. |
| [`src/components/FlipCard.tsx`](file:///c:/Users/pande/Documents/antigravity/zealous-hubble/src/components/FlipCard.tsx) | 3D card presentation layer. Handles CSS perspective (`perspective: 1000px`), `transform-style: preserve-3d`, Y-axis flip rotation (`rotateY: 0deg` vs `180deg`), `backface-visibility: hidden`, text selection guards (preventing flip on copy), and interactive button click isolation. |
| [`src/components/FormattedCardText.tsx`](file:///c:/Users/pande/Documents/antigravity/zealous-hubble/src/components/FormattedCardText.tsx) | Card content renderer. Dynamically scales typography based on character length and formatting complexity (markdown lists, code blocks, tables, callouts). |
| [`src/hooks/useHotkeys.ts`](file:///c:/Users/pande/Documents/antigravity/zealous-hubble/src/hooks/useHotkeys.ts) | Window keyboard event hook that filters out inputs/textareas to prevent shortcut collisions. |
| [`src/lib/tts.ts`](file:///c:/Users/pande/Documents/antigravity/zealous-hubble/src/lib/tts.ts) | Web Speech API wrapper for pronunciation and read-aloud functionality. |
| [`src/lib/util.ts`](file:///c:/Users/pande/Documents/antigravity/zealous-hubble/src/lib/util.ts) | Math and array utilities: `clamp`, `mulberry32` deterministic pseudo-random generator, and array `shuffle`. |

---

## 2. Motion Architecture & Wheel-Style Navigation

### 2.1 Mechanism: Transform-Based (Not Native Scroll)
The current navigation does not use native browser scrolling or CSS `scroll-snap-type`. Instead, it uses **Framer Motion transform animations** applied to the card container inside `<AnimatePresence mode="popLayout" custom={direction}>`:

```tsx
variants={{
  enter: (d: number) => ({ x: d > 0 ? 120 : -120, opacity: 0, rotate: d > 0 ? 3 : -3 }),
  center: { x: 0, opacity: 1, rotate: 0 },
  exit: (d: number) => ({ x: d > 0 ? -120 : 120, opacity: 0, rotate: d > 0 ? -3 : 3 }),
}}
transition={{ type: 'spring', stiffness: 300, damping: 30 }}
```

### 2.2 Why It Feels "Wheely"
The wheel illusion arises from the **synchronized angular tilt combined with horizontal displacement**:
1. When advancing forward (`direction = 1`), the exiting card slides left (`x: -120px`) while tilting slightly downwards (`rotate: -3deg`).
2. The incoming card enters from the right (`x: 120px`) with an opposing tilt (`rotate: 3deg`), snapping to center (`rotate: 0deg`).
3. This circular tangent gives the psychological impression of a rotating wheel or cylinder drum.

### 2.3 Physics, Easing Curves & Durations
- **Card Slide / Wheel Step Transition**: Spring physics with `stiffness: 300` and `damping: 30`. No fixed duration; naturally settles in approximately 180ms–220ms.
- **3D Flip Transition**: High-speed cubic-bezier ease:
  `transition={{ duration: 0.12, ease: [0.16, 1, 0.3, 1] }}`
  Completes in **120ms** with zero bounce, feeling instantaneous and physical.
- **Progress Line (Top Bar)**: Spring physics with `stiffness: 140` and `damping: 22`.

### 2.4 Drag, Touch & Snapping Thresholds
- Drag is enabled along the horizontal axis: `drag="x"`, `dragConstraints={{ left: 0, right: 0 }}`, `dragElastic={0.6}`.
- **Release Threshold (`onDragEnd`)**:
  - `info.offset.x < -90px`: Triggers `go(1)` (advances to next card).
  - `info.offset.x > 90px`: Triggers `go(-1)` (returns to previous card).
  - `|info.offset.x| <= 90px`: Rubber-bands back to origin (`x: 0`) via spring.
- **Click Lock**: A `dragged.current` flag is asserted on `dragStart` and cleared 80ms after `dragEnd` to ensure a swipe release never triggers an accidental flip.

### 2.5 Input Bindings Matrix

| Input Channel | Event / Key | Action | Current Behaviour |
| :--- | :--- | :--- | :--- |
| **Keyboard** | `Space` / `ArrowUp` / `ArrowDown` | Flip | Toggles card front/back (120ms flip). |
| **Keyboard** | `ArrowRight` | Next | Advances index (`direction = 1`), resets `flipped` to `false`. |
| **Keyboard** | `ArrowLeft` | Previous | Decrements index (`direction = -1`), resets `flipped` to `false`. |
| **Keyboard** | `S` / `s` | Star | Toggles card `starred` status. |
| **Keyboard** | `T` / `t` | Read Aloud | Speaks front or back via TTS; stops on navigation. |
| **Keyboard** | `R` / `r` | Shuffle | Reseeded PRNG shuffle; resets index to 0. |
| **Keyboard** | `E` / `e` | Edit | Opens modal inline editor for active card. |
| **Keyboard** | `G` / `g` | Gemini | Opens AI explanation modal (when showing back). |
| **Mouse Click** | Card surface click | Flip | Flips card (ignored if selecting text or clicking buttons). |
| **Mouse Drag** | Drag horizontally | Move / Snap | Elastic drag (`0.6`); switches card if dragged `> 90px`. |
| **Mouse Wheel** | Trackpad / Scroll wheel | **Unhandled** | Currently no `onWheel` listener; wheel scrolling does not advance cards. *(Opportunity for enhancement)* |
| **Touchscreen** | Swipe left / right | Next / Prev | Elastic touch swipe; `> 90px` offset triggers step. |

---

## 3. Snappiness, Performance & Virtualisation Architecture

### 3.1 State Update Latency
- The active card index is stored in React local state (`useState(0)`).
- When a navigation event fires, `setIndex((i) => clamp(i + delta, 0, total))` executes synchronously within the microtask queue.
- No asynchronous storage calls or round-trips block the transition.

### 3.2 Preloading & DOM Footprint
- Card list data resides entirely in memory (`order` array).
- Only the **single active card** is rendered into the DOM during rest. During animation, Framer Motion's `AnimatePresence` temporarily mounts 2 cards (the exiting card and entering card) for the duration of the transition (~200ms), then cleans up the exiting node.

### 3.3 Large Deck Scalability (5,000 Cards)
- **Track Virtualisation**: For small decks (`total <= 60`), discrete clickable dot buttons are rendered. For larger decks (`total > 60`), the UI switches automatically to a lightweight native `<input type="range">` slider. This prevents creating 5,000 DOM nodes in the dot track.
- **Future Wheel Virtualisation Requirement**: To enhance the wheel experience for 5,000-card decks, a virtualized 3D cylindrical wheel (rendering only 5–7 cards: current ± 2-3 slices) should replace the single-card container.

---

## 4. Measured Input-to-Visual Response Times

Measured using Playwright via `requestAnimationFrame` + `performance.now()` across Chrome on Windows:

| Viewport / Theme | Space Flip Response | Arrow Navigation Response | 60 FPS Target Status |
| :--- | :--- | :--- | :--- |
| **Desktop 1440px (Dark)** | **10.0 ms** | **14.6 ms** | Pass (< 16.6ms) |
| **Desktop 1440px (Light)** | **10.0 ms** | **14.7 ms** | Pass (< 16.6ms) |
| **Mobile 390px (Dark)** | **10.2 ms** | **15.3 ms** | Pass (< 16.6ms) |
| **Mobile 390px (Light)** | **8.5 ms** | **12.4 ms** | Pass (< 16.6ms) |

*Both input channels comfortably beat the non-negotiable < 100ms threshold, achieving sub-16ms first-frame paint.*

---

## 5. Manual Regression Checklist (Under 2 Minutes)

Run these 10 checks after touching any code related to casual flashcard mode:

1. [ ] **Instant Flip**: Press `Spacebar`. Card flips to reverse side in 120ms with no visual stutter.
2. [ ] **Arrow Traversal**: Press `ArrowRight` then `ArrowLeft`. Cards glide with the slight tilt (`±3deg`) and snap cleanly to center.
3. [ ] **Text Selection Protection**: Click and drag across a line of text on the card face. Release mouse. The card must **not** flip.
4. [ ] **Touch / Drag Threshold**: Drag card 50px left and release: it springs back to center. Drag 100px left and release: it advances to the next card.
5. [ ] **Reverse Mode ("Answer First")**: Toggle `Question first / Answer first`. The card flips cleanly and displays the definition side first.
6. [ ] **Shuffle Integrity**: Press `R`. Cards re-order deterministically without mutating the stored deck data. Press `R` again: restores original order.
7. [ ] **Starring Persistence**: Press `S` on card #1. Toggle `Starred (1)` filter. Only card #1 appears. Press `S` again to unstar; list adjusts without crash.
8. [ ] **Corner Button Isolation**: Click the speaker icon (TTS) or pencil icon (Edit) on the card corner. The action executes **without** flipping the card.
9. [ ] **Deck Completion Screen**: Navigate to the final card and press `ArrowRight`. Celebration screen renders with "Restart" and "Shuffle & restart" buttons.
10. [ ] **Long Accounting Content**: View a card with a long multi-line accounting journal entry or table. Text is readable, centered, and does not clip outside card boundaries.
