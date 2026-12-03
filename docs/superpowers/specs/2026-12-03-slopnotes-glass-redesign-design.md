# SlopNotes app redesign — "ink on glass"

Date: 2026-12-03 · App: `slopnotes_app/` (Flutter, iPad SideStore IPA + web PWA)

## Intent

Stop pixel-copying the website. Keep every website feature and the website's
data/sync format, but give the Flutter app its own, better interface: the best
notetaking + whiteboard app we can build. Primary use is **iPad + Apple Pencil**
annotating lecture printouts and blank pages; **PC and phone are mostly for
viewing/reviewing**. The user asked for a modern liquid-glass look with circular
elements over square ones and gave free design reign.

## Goals

- Pencil-first editor on iPad: the page fills the screen, tools sit where the
  non-writing hand rests, nothing important lives under the writing hand.
- One coherent visual language across Dashboard, Library, Editor, drawers,
  popovers, dialogs and the phone companion.
- Pages drawer becomes a real thumbnail strip/grid (it is currently a plain list).
- Feature parity with the website is preserved (every action still reachable).

## Non-goals

- Changing the website (`src/notes`, etc.) — untouched.
- Changing data models, sync (`lib/sync/*`), storage, ink engine maths,
  printout rendering, palm rejection. Visual/interaction layer only.
- New features beyond what the site has (except interaction affordances the
  new layout needs, e.g. rail side switch).

## Anti-goals (failure even if it "works")

- Any control hidden under the writing hand on iPad.
- Square/sharp controls, hard-edged panels, dense grey lists.
- Generic SaaS card kit: identical rounded cards with the same grey shadow.
- Losing user data, breaking sync, or dropping a website feature.
- Breaking existing user theme choices (surface modes, presets, fonts).

## Visual language

**Default palette (new default preset `ink`, light):**

| Token | Hex | Use |
|---|---|---|
| Desk mist | `#E9EDF2` → `#F4F6F9` gradient | app background behind glass |
| Paper | `#FCFCFA` | page surface, cards that hold content |
| Graphite | `#1B1F27` | text, active fill of non-accent controls |
| Ink blue | `#2747C9` | accent: primary actions, selection, active tool ring |
| Marker | `#F6D84A` | only: current page marker, search hits, highlight cues |
| Muted | `#5D6472` / subtle `#8A919E` | secondary text |

Dark default: desk `#0F1218`→`#151A22`, paper `#1A1F28`, text `#E9ECF2`,
ink blue lifted to `#7C93FF`, marker `#F2D04A`.

The existing surface modes / presets / font modes remain selectable and must keep
working: the new look is a new preset + new default, applied through `SlopTokens`.

**Type:** Newsreader (bundled) for notebook/page titles and display moments;
Plus Jakarta Sans (bundled) for all UI. Sentence case everywhere — no tracked
ALL-CAPS eyebrow labels, no `A · B · C` meta strings in new UI.

**Shape:** every control is a circle (icon buttons, swatches, avatars, badges) or
a capsule (text buttons, segmented selectors, search). Panels are large-radius
glass sheets (28–32 px). No square buttons, no sharp corners on chrome.

**Liquid glass:** chrome floats over the page as translucent glass: backdrop blur
(sigma 18–24), white 55–72% fill (dark: 40–55% of paper), 1 px inner highlight on
the top edge, hairline outer border, a single soft ambient shadow. Glass is only
for chrome; content (paper, thumbnails) is opaque.

**The memorable element — the glass bead:** the active control in any tool group
or segmented selector is marked by a single glass "bead" that slides (220 ms
ease-out, respects reduce-motion) between options instead of a fill swap. Used in
the tool rail, segmented selectors, tab bars.

**Motion:** only in answer to the user (open/close, bead slide, press scale 0.96).
No ambient animation, no staggered entrances.

## Layout

### iPad / desktop editor

```
 ( ← )( ▤ )  Notebook ▾ / Section ▾ / Page ▾  ●        ( search… )        ( ⌕ )( ☰ )( + )( ⚙ )( ⋯ )
 ┌─┐
 │↶│                                                                        ( p.3/20 )
 │↷│        ┌──────────────────────────────────────────┐
 │✋│        │                                          │
 │✎│ ←bead  │                 PAPER                    │
 │▬│        │                                          │
 │⌫│        │                                          │
 │◌│        │                                          │
 │T│        └──────────────────────────────────────────┘
 │●│ colour/size ring opens around this orb
 │◇│ shapes & accounting
 │⋯│ more tools (ruler, cleanup, to-dos, lasso actions)
 └─┘                                                              ( − 100% + )
```

- **Tool rail:** vertical glass capsule of circular orbs, vertically centred on the
  left edge (setting `toolRailSide`: left default, right). Order: undo, redo |
  hand, pen, highlighter, eraser, lasso, text | current colour+size orb |
  shapes & accounting | more (ruler, cleanup toggle, to-dos, minimise).
  Context options (eraser stroke/pixel, lasso freeform/rect/→Text/→Math) appear as
  a small glass capsule beside the rail next to the active tool.
- **Colour & size ring:** tapping the colour orb opens a radial ring of colour
  circles around it (4 swatches for the active tool + custom), plus a size
  capsule (3 preset dots + slider). Closes on canvas touch.
- **Top bar:** left capsule (back, pages toggle, breadcrumb switchers, sync dot),
  centred search capsule, right cluster of circular orbs. Fades while writing when
  "Fade toolbars" is on (existing setting).
- **Pages drawer:** glass sheet sliding from the left over the rail: Pages /
  Contents bead selector, section capsules, a 2-column grid of real page
  thumbnails (rounded 18 px, current page ringed in ink blue with a marker dot),
  long-press/⋯ menu for rename/duplicate/subpage/delete, "New page" capsule.
  Contents tab: chapter list with page chips, add bookmark.
- **Page indicator & zoom:** small glass capsules bottom-right.

### Phone (viewing)

Bottom glass tab bar with bead; read-only reader full screen; same tokens.
Tool rail hidden (read-only companion as today).

### Dashboard / Library

Glass top capsule; notebooks shown as covers on the desk (cover colour spine +
circular course badge), "Continue writing" hero showing the last page thumbnail
large; library tabs as a bead segmented selector. Less card clutter: group with
whitespace and type, glass only for chrome.

## Approaches considered

1. **Restyle in place** (keep widget structure, swap styles) — cheapest, but keeps
   the website's layout which the user said feels wrong; rejected.
2. **New design system + rebuild screens on it, keep data/logic layer** — chosen.
   Fresh, consistent UI; logic, models, sync, canvas maths untouched so risk to
   data is low.
3. **Rewrite whole app** — highest risk to sync/ink/printouts for no visual gain;
   rejected.

## Constraints for builders

- Do not edit `lib/sync/*`, `lib/models/*` (except additive settings fields for
  new UI prefs like `toolRailSide`, round-tripped in toJson/fromJson), ink maths in
  `lib/ink/*`, or printout rendering internals of `continuous_canvas.dart`.
- Keep every existing user-visible action reachable. Keep tooltips/semantics
  labels stable where tests use them unless the control is genuinely replaced;
  when replaced, update the tests to the new UI (website behaviour still
  governs *what* happens).
- New shared components live in `lib/widgets/glass/` and are the only way screens
  draw chrome.
- All suites must pass: `flutter analyze --no-pub`, unit tests
  (`test/*_test.dart`), E2E (`test/e2e/e2e_parity_suite.dart`), `flutter build web
  --release`.

## Left to the builder

Exact icon choices, spacing scale details, animation curves within the stated
limits, dark-mode tints beyond the listed tokens.
