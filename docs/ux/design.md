# Design Specification & Options

> **Product**: Spaced-repetition flashcard PWA for accounting students (long questions, prose answers, figures like £1,200, journal entries like `Dr X £100, Dr Y £20 | Cr Z £120`).  
> **Aesthetic Direction**: Calm, editorial, tactile. Type-led: readable serif for card faces, clean sans for UI, mono only for numerals and metadata. Generous whitespace, soft layered surfaces instead of borders and glows, one accent colour, desaturated state colours (new, learning, review) used only for those states.  
> **System Guarantees**: Keyboard-first, touch-friendly, mobile-first, WCAG 2.2 AA (primary text >= 7:1, secondary >= 4.5:1, state colours >= 4.5:1). Preserves Casual Mode wheel physics (`stiffness: 300, damping: 30`, `120ms` flip). "Brutalist Mono" remains a selectable font setting.

---

## 1. Option Comparison Summary

| Attribute | Option A: "Warm Editorial" (Recommended) | Option B: "Crisp Modern" |
| :--- | :--- | :--- |
| **Visual Character** | Calm, tactile, literary, paper-like; feels like physical index cards on a library table. | Structured, neutral, clinical, Swiss-modern; feels like Linear or modern productivity tools. |
| **Card Face Font** | `Newsreader` (OFL, Google Fonts / Fontsource) | `Source Serif 4` (OFL, Google Fonts / Fontsource) |
| **UI Font** | `Plus Jakarta Sans` (OFL, Google Fonts / Fontsource) | `Inter` (OFL, Google Fonts / Fontsource) |
| **Mono / Numerals** | `JetBrains Mono` (OFL) + "Brutalist Mono" selectable option | `JetBrains Mono` (OFL) + "Brutalist Mono" selectable option |
| **Base Canvas** | Warm paper light (`#f6f4ef`) / Soft charcoal dark (`#14161b`) | Crisp linen light (`#f4f5f7`) / Neutral dark charcoal (`#121418`) |
| **Single Accent** | Terracotta / Burnt Clay (`#9c3f23` light / `#e8876c` dark) | Precision Cobalt (`#1d54c4` light / `#6398f7` dark) |
| **Radii Philosophy** | Organic, soft pillowed corners (base 8px, card 16px) | Sharp, tight architectural geometry (base 6px, card 10px) |
| **Surface Stacking** | Soft tonal layers with warm ambient occlusion | Flat tonal layering with crisp contrast separation |

---

## 2. OPTION A: "Warm Editorial"

### 2.1 Typography & Font Pairing

1. **Card Face (Serif)**: `Newsreader` (Production Type — SIL Open Font License).
   - *Why*: Created specifically for long-form reading on digital screens with optical sizing (`opsz` 6–72). Provides exquisite character proportion, relaxed rhythm, and graceful italic styling. Highly readable during extended accounting revision sessions where students parse complex standards, statutory prose, and multi-line explanations.
2. **UI Surfaces & Chrome (Sans)**: `Plus Jakarta Sans` (Tokotype — SIL Open Font License).
   - *Why*: A clean humanist sans-serif with subtle geometric warmth, wide aperture, and generous x-height. Harmonizes naturally with the organic curves of Newsreader, avoiding clinical coldness while staying crisp at small UI sizes (11px–14px).
3. **Numerals & Metadata (Mono)**: `JetBrains Mono` (JetBrains — SIL Open Font License).
   - *Why*: Clear tabular numbers with identical glyph widths. Critical for accounting figures (£1,200), currency symbols, balance totals, and journal debit/credit alignment (`Dr Accounts Receivable £500 | Cr Cash £500`).
4. **User Selectable Override**:
   - The user preference toggle for **"Brutalist Mono"** (`Space Mono` / system monospace) is retained in app settings and applies across card faces when selected.

### 2.2 Type Scale (4px Base Alignment)

| Token | Size | Line Height | Tracking | Weight | Target Usage |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `font-display` | 32px (2.0rem) | 40px (2.5rem) | `-0.02em` | 600 SemiBold | Deck title on desktop header |
| `font-title-lg` | 24px (1.5rem) | 32px (2.0rem) | `-0.015em` | 600 SemiBold | Mobile screen titles, modal headers |
| `font-title-md` | 20px (1.25rem) | 28px (1.75rem) | `-0.01em` | 600 SemiBold | Section headings, deck card title |
| `font-card-body` | 18px (1.125rem) | 28px (1.75rem) | `0.01em` | 400 Regular | Card question and answer prose (Newsreader) |
| `font-card-journal`| 15px (0.9375rem) | 24px (1.5rem) | `0.0em` | 500 Medium | Accounting journal entries, Dr/Cr tables (Mono) |
| `font-body` | 15px (0.9375rem) | 22px (1.375rem) | `0.0em` | 400 / 500 | Main UI labels, settings descriptions |
| `font-body-sm` | 13px (0.8125rem) | 18px (1.125rem) | `0.005em` | 400 / 500 | Card metadata, subtitle hints, secondary UI |
| `font-caption` | 11px (0.6875rem) | 16px (1.0rem) | `0.04em` | 600 SemiBold | Monospaced tags, key shortcuts (`Space`, `1-4`), streak numbers |

### 2.3 Spacing Scale (4px Base)

```css
--space-0: 0px;
--space-1: 4px;    /* 0.25rem - tight tag padding, icon gaps */
--space-2: 8px;    /* 0.5rem  - button internal gap, badge padding */
--space-3: 12px;   /* 0.75rem - input field padding, compact card gap */
--space-4: 16px;   /* 1.0rem  - standard container margin, mobile edge gutter */
--space-5: 20px;   /* 1.25rem - card internal padding */
--space-6: 24px;   /* 1.5rem  - section spacing, desktop card padding */
--space-8: 32px;   /* 2.0rem  - header separation */
--space-10: 40px;  /* 2.5rem  - layout section gutters */
--space-12: 48px;  /* 3.0rem  - desktop canvas margin */
--space-16: 64px;  /* 4.0rem  - study canvas vertical breathing room */
```

### 2.4 Radii Tokens

- `--radius-sm`: `6px` — chips, keycap shortcut badges, tooltip containers.
- `--radius-md`: `10px` — action buttons, input fields, rating segment controls.
- `--radius-lg`: `16px` — study flashcards, deck overview cards, modal dialogs.
- `--radius-xl`: `24px` — mobile bottom sheets, study canvas surface wrapper.
- `--radius-full`: `9999px` — pills, status chips, circular progress rings.

### 2.5 Elevation & Surfaces

Soft layered surfaces replace borders and harsh drop shadows:
- `surface-base`: Viewport background canvas (`#f6f4ef` light / `#14161b` dark).
- `surface-card`: Flashcard faces and deck containers (`#fcfbfa` light / `#1b1e25` dark). Elevation shadow:
  - Light: `0 2px 8px -2px rgba(28, 31, 36, 0.04), 0 1px 2px rgba(28, 31, 36, 0.02)`
  - Dark: `0 2px 10px -2px rgba(0, 0, 0, 0.35)`
- `surface-elevated`: Flyouts, command palette, toasts, modals (`#ede9e0` light / `#232731` dark). Elevation shadow:
  - Light: `0 8px 24px -4px rgba(28, 31, 36, 0.07), 0 2px 6px -1px rgba(28, 31, 36, 0.03)`
  - Dark: `0 8px 32px -4px rgba(0, 0, 0, 0.55)`
- `surface-subtle`: Recessed wells, progress slider tracks, chip backgrounds (`#e7e2d7` light / `#2b303c` dark). Zero shadow; recessed tone.

### 2.6 Motion Tokens

| Token | Duration / Spec | Easing Curve | Intended Use |
| :--- | :--- | :--- | :--- |
| `--motion-flip` | `120ms` (`0.12s`) | `cubic-bezier(0.16, 1, 0.3, 1)` | 3D card flip (strictly locked to casual mode spec `FLIP_DURATION_MS = 120`). |
| `--motion-wheel-spring` | `stiffness: 300, damping: 30` | Framer Motion Spring | Card slide transition (`rotate: ±3deg`, `x: ±120px` to `0`). Settle: ~190ms. |
| `--motion-progress-spring`| `stiffness: 140, damping: 22` | Framer Motion Spring | Top progress bar fill animation. |
| `--motion-quick` | `150ms` | `cubic-bezier(0.2, 0, 0, 1)` | Button press feedback, chip toggle, micro-hovers. |
| `--motion-base` | `220ms` | `cubic-bezier(0.16, 1, 0.3, 1)` | Modal slide up, drawer open, toast reveal. |
| `--motion-reduced` | `0.01ms` | `linear` | Automatically applied when `prefers-reduced-motion: reduce`. Only opacity fades. |

### 2.7 Full Colour Tokens (Option A)

#### Light Theme (Warm Paper)
- `--surface-base`: `#f6f4ef` (warm paper desk canvas)
- `--surface-card`: `#fcfbfa` (elevated ivory card surface; never pure white)
- `--surface-elevated`: `#ede9e0` (layered sheet / modal)
- `--surface-subtle`: `#e7e2d7` (recessed input well / track)
- `--text-primary`: `#1c1f24` (dark slate text; never pure black)
- `--text-secondary`: `#525760` (calm medium slate)
- `--text-tertiary`: `#707682` (metadata, caption, shortcut badges)
- `--border-subtle`: `#e3ded3` (faint structural guide)
- `--accent`: `#9c3f23` (Terracotta / Burnt Clay)
- `--accent-subtle`: `#faede8` (pill chip background)
- `--state-new`: `#245a82` (Muted Sapphire)
- `--state-new-subtle`: `#e5eef7` (tint surface for "New" queue pill)
- `--state-learning`: `#875104` (Warm Russet Amber)
- `--state-learning-subtle`: `#f7eee0` (tint surface for "Learning" queue pill)
- `--state-review`: `#21633d` (Muted Forest Sage)
- `--state-review-subtle`: `#e6f2eb` (tint surface for "Review" queue pill)

#### Dark Theme (Soft Charcoal)
- `--surface-base`: `#14161b` (soft charcoal base canvas)
- `--surface-card`: `#1b1e25` (layered dark card face)
- `--surface-elevated`: `#232731` (elevated dialog / command palette)
- `--surface-subtle`: `#2b303c` (recessed well / slider track)
- `--text-primary`: `#ede9e1` (off-white warm paper text; never pure white)
- `--text-secondary`: `#a1a6b0` (soft muted slate)
- `--text-tertiary`: `#7e8490` (metadata, caption, shortcut badges)
- `--border-subtle`: `#282c37` (faint dark boundary)
- `--accent`: `#e8876c` (Warm Ochre Terracotta)
- `--accent-subtle`: `#2d1e19`
- `--state-new`: `#7fb5de` (Desaturated Slate Blue)
- `--state-new-subtle`: `#182533`
- `--state-learning`: `#e2a952` (Desaturated Amber)
- `--state-learning-subtle`: `#2d2417`
- `--state-review`: `#76c292` (Desaturated Sage Green)
- `--state-review-subtle`: `#16271e`

---

## 3. OPTION B: "Crisp Modern"

### 3.1 Typography & Font Pairing

1. **Card Face (Serif)**: `Source Serif 4` (Adobe / Frank Grießhammer — SIL Open Font License).
   - *Why*: A clean, sturdy, architectural digital serif with robust proportions and disciplined vertical metrics. Maintains crisp clarity for tabular accounting journal entries and concise technical statements.
2. **UI Surfaces & Chrome (Sans)**: `Inter` (Rasmus Andersson — SIL Open Font License).
   - *Why*: The modern industry benchmark for data-dense UI, featuring tall x-height, clear numeric tabular spacing, and neutral personality that lets content take absolute priority.
3. **Numerals & Metadata (Mono)**: `JetBrains Mono` (JetBrains — SIL Open Font License).
   - *Why*: High-legibility monospaced figures for financial numbers, balance sheets, and key shortcut hints.
4. **User Selectable Override**:
   - "Brutalist Mono" remains available as an opt-in mode in user preferences.

### 3.2 Type Scale (Minor Third Scale, 4px Base)

| Token | Size | Line Height | Tracking | Weight | Target Usage |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `font-display` | 28px (1.75rem) | 36px (2.25rem) | `-0.025em` | 600 SemiBold | Deck overview heading |
| `font-title-lg` | 22px (1.375rem) | 28px (1.75rem) | `-0.02em` | 600 SemiBold | Modal & view titles |
| `font-title-md` | 18px (1.125rem) | 24px (1.5rem) | `-0.015em` | 600 SemiBold | Section headings |
| `font-card-body` | 16px (1.0rem) | 24px (1.5rem) | `0.0em` | 400 Regular | Card question and answer prose (Source Serif 4) |
| `font-card-journal`| 14px (0.875rem) | 22px (1.375rem) | `0.0em` | 500 Medium | Journal entries (Mono) |
| `font-body` | 14px (0.875rem) | 20px (1.25rem) | `0.0em` | 400 / 500 | Standard UI text (Inter) |
| `font-body-sm` | 12px (0.75rem) | 16px (1.0rem) | `0.01em` | 400 / 500 | Subtitle labels & metadata |
| `font-caption` | 10px (0.625rem) | 14px (0.875rem) | `0.05em` | 600 SemiBold | Badges, tags, shortcut keycaps |

### 3.3 Spacing Scale (4px Base)

```css
--space-0: 0px;
--space-1: 4px;
--space-2: 8px;
--space-3: 12px;
--space-4: 16px;
--space-5: 20px;
--space-6: 24px;
--space-8: 32px;
--space-10: 40px;
--space-12: 48px;
```

### 3.4 Radii Tokens

- `--radius-sm`: `4px` — chips, keycaps.
- `--radius-md`: `6px` — buttons, inputs.
- `--radius-lg`: `10px` — cards, dialogs.
- `--radius-xl`: `16px` — bottom sheets.
- `--radius-full`: `9999px` — pills.

### 3.5 Elevation & Surfaces

Flat architectural surface stacking with subtle 1px surface boundary distinction:
- `surface-base`: Viewport base (`#f4f5f7` light / `#121418` dark).
- `surface-card`: Cards (`#fcfdfe` light / `#191c22` dark) with crisp shadow:
  - Light: `0 1px 3px rgba(0, 0, 0, 0.05)`
  - Dark: `0 2px 6px rgba(0, 0, 0, 0.3)`
- `surface-elevated`: Modals (`#eaedf1` light / `#21252d` dark).
- `surface-subtle`: Recessed tracks (`#e2e6eb` light / `#292f39` dark).

### 3.6 Motion Tokens

- `--motion-flip`: `120ms` (`cubic-bezier(0.16, 1, 0.3, 1)`).
- `--motion-wheel-spring`: `stiffness: 300, damping: 30`.
- `--motion-quick`: `130ms` (`cubic-bezier(0, 0, 0.2, 1)`).
- `--motion-base`: `190ms` (`cubic-bezier(0.16, 1, 0.3, 1)`).
- `--motion-reduced`: `0.01ms` (prefers-reduced-motion fallback).

### 3.7 Full Colour Tokens (Option B)

#### Light Theme (Crisp Linen)
- `--surface-base`: `#f4f5f7`
- `--surface-card`: `#fcfdfe`
- `--surface-elevated`: `#eaedf1`
- `--surface-subtle`: `#e2e6eb`
- `--text-primary`: `#16191f`
- `--text-secondary`: `#505662`
- `--text-tertiary`: `#6c7380`
- `--border-subtle`: `#dce0e6`
- `--accent`: `#1d54c4` (Precision Cobalt)
- `--accent-subtle`: `#eaf0fb`
- `--state-new`: `#215c96`
- `--state-new-subtle`: `#e6f0fa`
- `--state-learning`: `#875104`
- `--state-learning-subtle`: `#f9ede1`
- `--state-review`: `#1f663f`
- `--state-review-subtle`: `#e6f4ed`

#### Dark Theme (Neutral Charcoal)
- `--surface-base`: `#121418`
- `--surface-card`: `#191c22`
- `--surface-elevated`: `#21252d`
- `--surface-subtle`: `#292f39`
- `--text-primary`: `#eaedf2`
- `--text-secondary`: `#9da3ae`
- `--text-tertiary`: `#797f8c`
- `--border-subtle`: `#252a34`
- `--accent`: `#6398f7` (Sky Cobalt)
- `--accent-subtle`: `#19273f`
- `--state-new`: `#79b2e6`
- `--state-new-subtle`: `#162436`
- `--state-learning`: `#e2a84e`
- `--state-learning-subtle`: `#2c2317`
- `--state-review`: `#70c290`
- `--state-review-subtle`: `#15271e`

---

## 4. WCAG Contrast Audit & Verification (`scripts/contrast.mjs`)

Every color token pair is mathematically verified using [`scripts/contrast.mjs`](file:///c:/Users/pande/Documents/antigravity/zealous-hubble/scripts/contrast.mjs) using the W3C WCAG 2.2 Relative Luminance Formula:
$$\text{Ratio} = \frac{L_1 + 0.05}{L_2 + 0.05}$$

### Contrast Thresholds Required:
- **Primary Text**: Minimum **7.0:1** (WCAG AAA standard for enhanced legibility).
- **Secondary Text**: Minimum **4.5:1** (WCAG AA standard for normal text).
- **State Colours (New, Learning, Review)**: Minimum **4.5:1** on their host surfaces and subtle badge backgrounds.
- **Accent Text**: Minimum **4.5:1** on its host surfaces.

### 4.1 Option A: "Warm Editorial" Contrast Results

#### Light Theme (`#f6f4ef` base)
| Text Token | Text Hex | Surface | Surface Hex | Contrast Ratio | WCAG Target | Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `text-primary` | `#1c1f24` | `surface-base` (Canvas) | `#f6f4ef` | **15.03:1** | $\ge 7.0:1$ | **PASS (AAA)** |
| `text-primary` | `#1c1f24` | `surface-card` (Card Face) | `#fcfbfa` | **15.99:1** | $\ge 7.0:1$ | **PASS (AAA)** |
| `text-primary` | `#1c1f24` | `surface-elevated` (Modal) | `#ede9e0` | **13.64:1** | $\ge 7.0:1$ | **PASS (AAA)** |
| `text-secondary` | `#525760` | `surface-base` (Canvas) | `#f6f4ef` | **6.61:1** | $\ge 4.5:1$ | **PASS (AA)** |
| `text-secondary` | `#525760` | `surface-card` (Card Face) | `#fcfbfa` | **7.03:1** | $\ge 4.5:1$ | **PASS (AA)** |
| `text-secondary` | `#525760` | `surface-elevated` (Modal) | `#ede9e0` | **6.00:1** | $\ge 4.5:1$ | **PASS (AA)** |
| `text-secondary` | `#525760` | `surface-subtle` (Track) | `#e7e2d7` | **5.62:1** | $\ge 4.5:1$ | **PASS (AA)** |
| `text-accent` | `#9c3f23` | `surface-base` (Canvas) | `#f6f4ef` | **6.07:1** | $\ge 4.5:1$ | **PASS (AA)** |
| `text-accent` | `#9c3f23` | `surface-card` (Card Face) | `#fcfbfa` | **6.45:1** | $\ge 4.5:1$ | **PASS (AA)** |
| `text-accent` | `#9c3f23` | `surface-elevated` (Modal) | `#ede9e0` | **5.50:1** | $\ge 4.5:1$ | **PASS (AA)** |
| `state-new` | `#245a82` | `surface-base` (Canvas) | `#f6f4ef` | **6.68:1** | $\ge 4.5:1$ | **PASS (AA)** |
| `state-new` | `#245a82` | `surface-card` (Card Face) | `#fcfbfa` | **7.10:1** | $\ge 4.5:1$ | **PASS (AA)** |
| `state-new` | `#245a82` | `surface-state-new-subtle` | `#e5eef7` | **6.26:1** | $\ge 4.5:1$ | **PASS (AA)** |
| `state-learning` | `#875104` | `surface-base` (Canvas) | `#f6f4ef` | **5.95:1** | $\ge 4.5:1$ | **PASS (AA)** |
| `state-learning` | `#875104` | `surface-card` (Card Face) | `#fcfbfa` | **6.33:1** | $\ge 4.5:1$ | **PASS (AA)** |
| `state-learning` | `#875104` | `surface-state-learning-subtle` | `#f7eee0` | **5.69:1** | $\ge 4.5:1$ | **PASS (AA)** |
| `state-review` | `#21633d` | `surface-base` (Canvas) | `#f6f4ef` | **6.55:1** | $\ge 4.5:1$ | **PASS (AA)** |
| `state-review` | `#21633d` | `surface-card` (Card Face) | `#fcfbfa` | **6.97:1** | $\ge 4.5:1$ | **PASS (AA)** |
| `state-review` | `#21633d` | `surface-state-review-subtle` | `#e6f2eb` | **6.26:1** | $\ge 4.5:1$ | **PASS (AA)** |

#### Dark Theme (`#14161b` base)
| Text Token | Text Hex | Surface | Surface Hex | Contrast Ratio | WCAG Target | Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `text-primary` | `#ede9e1` | `surface-base` (Canvas) | `#14161b` | **14.95:1** | $\ge 7.0:1$ | **PASS (AAA)** |
| `text-primary` | `#ede9e1` | `surface-card` (Card Face) | `#1b1e25` | **13.78:1** | $\ge 7.0:1$ | **PASS (AAA)** |
| `text-primary` | `#ede9e1` | `surface-elevated` (Modal) | `#232731` | **12.34:1** | $\ge 7.0:1$ | **PASS (AAA)** |
| `text-secondary` | `#a1a6b0` | `surface-base` (Canvas) | `#14161b` | **7.41:1** | $\ge 4.5:1$ | **PASS (AA)** |
| `text-secondary` | `#a1a6b0` | `surface-card` (Card Face) | `#1b1e25` | **6.83:1** | $\ge 4.5:1$ | **PASS (AA)** |
| `text-secondary` | `#a1a6b0` | `surface-elevated` (Modal) | `#232731` | **6.11:1** | $\ge 4.5:1$ | **PASS (AA)** |
| `text-secondary` | `#a1a6b0` | `surface-subtle` (Track) | `#2b303c` | **5.40:1** | $\ge 4.5:1$ | **PASS (AA)** |
| `text-accent` | `#e8876c` | `surface-base` (Canvas) | `#14161b` | **6.99:1** | $\ge 4.5:1$ | **PASS (AA)** |
| `text-accent` | `#e8876c` | `surface-card` (Card Face) | `#1b1e25` | **6.44:1** | $\ge 4.5:1$ | **PASS (AA)** |
| `text-accent` | `#e8876c` | `surface-elevated` (Modal) | `#232731` | **5.77:1** | $\ge 4.5:1$ | **PASS (AA)** |
| `state-new` | `#7fb5de` | `surface-base` (Canvas) | `#14161b` | **8.24:1** | $\ge 4.5:1$ | **PASS (AA)** |
| `state-new` | `#7fb5de` | `surface-card` (Card Face) | `#1b1e25` | **7.60:1** | $\ge 4.5:1$ | **PASS (AA)** |
| `state-new` | `#7fb5de` | `surface-state-new-subtle` | `#182533` | **7.08:1** | $\ge 4.5:1$ | **PASS (AA)** |
| `state-learning` | `#e2a952` | `surface-base` (Canvas) | `#14161b` | **8.64:1** | $\ge 4.5:1$ | **PASS (AA)** |
| `state-learning` | `#e2a952` | `surface-card` (Card Face) | `#1b1e25` | **7.97:1** | $\ge 4.5:1$ | **PASS (AA)** |
| `state-learning` | `#e2a952` | `surface-state-learning-subtle` | `#2d2417` | **7.29:1** | $\ge 4.5:1$ | **PASS (AA)** |
| `state-review` | `#76c292` | `surface-base` (Canvas) | `#14161b` | **8.53:1** | $\ge 4.5:1$ | **PASS (AA)** |
| `state-review` | `#76c292` | `surface-card` (Card Face) | `#1b1e25` | **7.86:1** | $\ge 4.5:1$ | **PASS (AA)** |
| `state-review` | `#76c292` | `surface-state-review-subtle` | `#16271e` | **7.37:1** | $\ge 4.5:1$ | **PASS (AA)** |

---

### 4.2 Option B: "Crisp Modern" Contrast Results

#### Light Theme (`#f4f5f7` base)
| Text Token | Text Hex | Surface | Surface Hex | Contrast Ratio | WCAG Target | Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `text-primary` | `#16191f` | `surface-base` (Canvas) | `#f4f5f7` | **16.14:1** | $\ge 7.0:1$ | **PASS (AAA)** |
| `text-primary` | `#16191f` | `surface-card` (Card Face) | `#fcfdfe` | **17.29:1** | $\ge 7.0:1$ | **PASS (AAA)** |
| `text-primary` | `#16191f` | `surface-elevated` (Modal) | `#eaedf1` | **14.99:1** | $\ge 7.0:1$ | **PASS (AAA)** |
| `text-secondary` | `#505662` | `surface-base` (Canvas) | `#f4f5f7` | **6.76:1** | $\ge 4.5:1$ | **PASS (AA)** |
| `text-secondary` | `#505662` | `surface-card` (Card Face) | `#fcfdfe` | **7.24:1** | $\ge 4.5:1$ | **PASS (AA)** |
| `text-secondary` | `#505662` | `surface-elevated` (Modal) | `#eaedf1` | **6.28:1** | $\ge 4.5:1$ | **PASS (AA)** |
| `text-secondary` | `#505662` | `surface-subtle` (Track) | `#e2e6eb` | **5.88:1** | $\ge 4.5:1$ | **PASS (AA)** |
| `text-accent` | `#1d54c4` | `surface-base` (Canvas) | `#f4f5f7` | **6.18:1** | $\ge 4.5:1$ | **PASS (AA)** |
| `text-accent` | `#1d54c4` | `surface-card` (Card Face) | `#fcfdfe` | **6.61:1** | $\ge 4.5:1$ | **PASS (AA)** |
| `text-accent` | `#1d54c4` | `surface-elevated` (Modal) | `#eaedf1` | **5.74:1** | $\ge 4.5:1$ | **PASS (AA)** |
| `state-new` | `#215c96` | `surface-base` (Canvas) | `#f4f5f7` | **6.34:1** | $\ge 4.5:1$ | **PASS (AA)** |
| `state-new` | `#215c96` | `surface-card` (Card Face) | `#fcfdfe` | **6.79:1** | $\ge 4.5:1$ | **PASS (AA)** |
| `state-new` | `#215c96` | `surface-state-new-subtle` | `#e6f0fa` | **6.00:1** | $\ge 4.5:1$ | **PASS (AA)** |
| `state-learning` | `#875104` | `surface-base` (Canvas) | `#f4f5f7` | **6.00:1** | $\ge 4.5:1$ | **PASS (AA)** |
| `state-learning` | `#875104` | `surface-card` (Card Face) | `#fcfdfe` | **6.43:1** | $\ge 4.5:1$ | **PASS (AA)** |
| `state-learning` | `#875104` | `surface-state-learning-subtle` | `#f9ede1` | **5.68:1** | $\ge 4.5:1$ | **PASS (AA)** |
| `state-review` | `#1f663f` | `surface-base` (Canvas) | `#f4f5f7` | **6.35:1** | $\ge 4.5:1$ | **PASS (AA)** |
| `state-review` | `#1f663f` | `surface-card` (Card Face) | `#fcfdfe` | **6.80:1** | $\ge 4.5:1$ | **PASS (AA)** |
| `state-review` | `#1f663f` | `surface-state-review-subtle` | `#e6f4ed` | **6.11:1** | $\ge 4.5:1$ | **PASS (AA)** |

#### Dark Theme (`#121418` base)
| Text Token | Text Hex | Surface | Surface Hex | Contrast Ratio | WCAG Target | Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `text-primary` | `#eaedf2` | `surface-base` (Canvas) | `#121418` | **15.71:1** | $\ge 7.0:1$ | **PASS (AAA)** |
| `text-primary` | `#eaedf2` | `surface-card` (Card Face) | `#191c22` | **14.54:1** | $\ge 7.0:1$ | **PASS (AAA)** |
| `text-primary` | `#eaedf2` | `surface-elevated` (Modal) | `#21252d` | **13.09:1** | $\ge 7.0:1$ | **PASS (AAA)** |
| `text-secondary` | `#9da3ae` | `surface-base` (Canvas) | `#121418` | **7.27:1** | $\ge 4.5:1$ | **PASS (AA)** |
| `text-secondary` | `#9da3ae` | `surface-card` (Card Face) | `#191c22` | **6.73:1** | $\ge 4.5:1$ | **PASS (AA)** |
| `text-secondary` | `#9da3ae` | `surface-elevated` (Modal) | `#21252d` | **6.06:1** | $\ge 4.5:1$ | **PASS (AA)** |
| `text-secondary` | `#9da3ae` | `surface-subtle` (Track) | `#292f39` | **5.31:1** | $\ge 4.5:1$ | **PASS (AA)** |
| `text-accent` | `#6398f7` | `surface-base` (Canvas) | `#121418` | **6.47:1** | $\ge 4.5:1$ | **PASS (AA)** |
| `text-accent` | `#6398f7` | `surface-card` (Card Face) | `#191c22` | **5.99:1** | $\ge 4.5:1$ | **PASS (AA)** |
| `text-accent` | `#6398f7` | `surface-elevated` (Modal) | `#21252d` | **5.39:1** | $\ge 4.5:1$ | **PASS (AA)** |
| `state-new` | `#79b2e6` | `surface-base` (Canvas) | `#121418` | **8.19:1** | $\ge 4.5:1$ | **PASS (AA)** |
| `state-new` | `#79b2e6` | `surface-card` (Card Face) | `#191c22` | **7.58:1** | $\ge 4.5:1$ | **PASS (AA)** |
| `state-new` | `#79b2e6` | `surface-state-new-subtle` | `#162436` | **6.96:1** | $\ge 4.5:1$ | **PASS (AA)** |
| `state-learning` | `#e2a84e` | `surface-base` (Canvas) | `#121418` | **8.73:1** | $\ge 4.5:1$ | **PASS (AA)** |
| `state-learning` | `#e2a84e` | `surface-card` (Card Face) | `#191c22` | **8.08:1** | $\ge 4.5:1$ | **PASS (AA)** |
| `state-learning` | `#e2a84e` | `surface-state-learning-subtle` | `#2c2317` | **7.31:1** | $\ge 4.5:1$ | **PASS (AA)** |
| `state-review` | `#70c290` | `surface-base` (Canvas) | `#121418` | **8.61:1** | $\ge 4.5:1$ | **PASS (AA)** |
| `state-review` | `#70c290` | `surface-card` (Card Face) | `#191c22` | **7.97:1** | $\ge 4.5:1$ | **PASS (AA)** |
| `state-review` | `#70c290` | `surface-state-review-subtle` | `#15271e` | **7.32:1** | $\ge 4.5:1$ | **PASS (AA)** |

---

## 5. Recommendation

**Strong Recommendation: OPTION A ("Warm Editorial")**.

### Rationale:
1. **Prolonged Reading Ergonomics**: Accounting content consists of complex statutory text, multi-sentence legal definitions, and intricate balance sheet entries. `Newsreader` has generous optical spacing and fluid italics that dramatically reduce cognitive fatigue compared to neutral corporate fonts.
2. **Tactile Paper Atmosphere**: The combination of `#f6f4ef` (warm paper light) and `#14161b` (soft charcoal dark) with layered ivory cards feels like handling high-quality physical revision cards on a wooden study desk. It avoids the harsh clinical sterility of modern software tools.
3. **Flawless Mechanical Continuity**: Option A preserves the exact casual mode wheel physics (`stiffness: 300, damping: 30`, `120ms` 3D flip) while enveloping the flashcard container in calm, non-distracting editorial surroundings.
4. **Exemplary Contrast**: Passes every WCAG AA & AAA check with primary text exceeding 13:1 to 16:1, secondary text exceeding 5.6:1 to 7.4:1, and state colours exceeding 5.6:1 to 8.6:1 on their surfaces.

---

## MY DECISION

<!-- Left empty for user selection in the morning -->

