# Design References & Analysis

Notes and takeaways from the visual references specified in the project brief. (Original design principles only — layouts, assets, or wording must never be copied).
Reviewed directly via live reference links.

---

## 1. Dima Strizhak — Anki Redesign (Contra)
**URL**: [https://contra.com/p/ZR2gUMYF-anki](https://contra.com/p/ZR2gUMYF-anki)

### Key Observations & Design Takeaways:
- **Study Flow**: Seamless card traversal with intuitive physical gestures — swipe on mobile touchscreens and smooth arrow key navigation on desktop keyboards.
- **Statistics & Progress**: Clear, calm per-deck and overall retention metrics without overwhelming technical clutter.
- **Cross-Platform Cohesion**: Unified aesthetic and layout hierarchy that adapts cleanly between compact phone viewports (390px) and wide desktop displays (1440px+).
- **Tactile Transitions**: Transitions feel like physical cards moving in space rather than digital web elements flashing on and off.
- **Restraint**: Information density is carefully calibrated; secondary numbers and metadata sit in muted captions rather than screaming for attention.

---

## 2. Rosso Archive — Contemporary Art Gallery Website (Contra)
**URL**: [https://contra.com/community/KIJxm30I-contemporary-art-gallery-archive-website-with](https://contra.com/community/KIJxm30I-contemporary-art-gallery-archive-website-with)

### Key Observations & Design Takeaways:
- **Quiet Interface**: The chrome and container elements recede into the background, allowing the subject matter (the cards/works) to take center stage.
- **Editorial Typography**: Elegant editorial serif for content/reading paired with a clean neutral sans-serif for functional UI controls, and disciplined monospace for captions, metadata, and numeral tags.
- **Subtle Layered Palette**: Soft grey and warm paper hues; avoiding harsh pure black (`#000000`) or blinding stark white (`#ffffff`). Layering surfaces through elevation and tone rather than heavy borders or bright glows.
- **Generous Whitespace**: Ample breathing room around headers, cards, and interactive controls prevents cognitive fatigue during long study sessions.
- **Deliberate Micro-Interactions**: Micro-animations are crisp, springy, purposeful, and never distracting. Respects user motion preferences (`prefers-reduced-motion`).

---

## 3. Supplementary System References

### Linear (Structure, Command Palette & Keyboard Speed)
- Keyboard-first interaction architecture: every key press responds in under 100ms.
- Sub-15ms visual feedback on key actions (Space to flip, 1-4 to rate, arrows to navigate).
- Minimal friction navigation, clean shortcut badges that adapt to the user's OS (`⌘K` on macOS, `Ctrl K` on Windows/Linux).
- Information hierarchy: dense where needed (table editor), spacious where reading (study canvas).

### Things 3 (Calm & Focus)
- Uncluttered visual layout: eliminates visual noise, harsh borders, and heavy dropshadows.
- Soft, pillowed cards and subtle elevation steps that feel like physical paper slips on a wooden desk.
- Encouraging, non-punitive progress tracking.

### Readwise Reader (Reading Typography for Card Faces)
- High-legibility serif typeface for long prose questions, accounting explanations, and figures.
- Balanced line height (1.5 to 1.6) and comfortable line length (max ~65 characters) so that complex accounting principles and multi-line financial reports are effortless to scan.
- Careful styling of journal entries (`Dr`, `Cr`, currency symbols like `£`, tabular formatting) to preserve financial legibility.

### Apple Fitness (Progress Rings & Habits)
- Unambiguous visual indicators: closed loops and clear streak indicators with explicit legends and date alignments.
- Clear distinction between "today's activity" and historical weekly streaks.
- No ambiguous dots without labels or unexplained states.
