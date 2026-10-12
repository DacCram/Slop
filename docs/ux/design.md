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

## 5. ASCII Wireframes (Mobile-First 390px & Desktop 1440px)

Every screen is designed **mobile-first** (390px baseline for handheld PWA use) and scales cleanly to wide desktop monitors (1440px).  
Each screen adheres strictly to the rule: **One clearly designated Primary Action per screen**.

---

### 6.1 Home Screen

#### Mobile Viewport (390px)
- **Visual Hierarchy**: (1) Today's Spaced Repetition queue & streak arc; (2) **Primary Action**; (3) Courses & Deck progress; (4) Secondary navigation bar.
- **Primary Action**: `[ START DAILY REVIEW (34) ]` (Accent Terracotta solid button).

```text
+---------------------------------------+
| [=] Recall PWA                 (*) 7d |
+---------------------------------------+
| TODAY'S PROGRESS                      |
|                                       |
|     .---.     34 Due for review       |
|    /  72%\    12 New cards pending    |
|    \     /     4 In learning queue    |
|     '---'                             |
|                                       |
|  [NEW: 12]   [LEARN: 4]   [REVIEW: 34]|
|                                       |
| +-----------------------------------+ |
| | >>> START DAILY REVIEW (34) <<<   | | <- PRIMARY ACTION
| +-----------------------------------+ |
| ~18 mins estimated study time         |
+---------------------------------------+
| COURSES & DECKS                       |
|                                       |
| v Financial Accounting (FAR)          |
|   +---------------------------------+ |
|   | IAS 1: Financial Statements     | |
|   | 14 Due  *  8 New   [Study]      | |
|   +---------------------------------+ |
|   | IFRS 15: Revenue Contracts      | |
|   | 8 Due   *  0 New   [Study]      | |
|   +---------------------------------+ |
|                                       |
| > Management Accounting (MA)          |
|   12 Due  *  4 New                    |
+---------------------------------------+
| [Home]     [Study]     [Library]  [+] | <- Mobile Bottom Nav
+---------------------------------------+
```

#### Desktop Viewport (1440px)
- **Visual Hierarchy**: (1) Left Sidebar navigation + Sync status; (2) Daily Progress Overview + Streak Ring + Queue Pills; (3) Large Hero Primary Action; (4) Multi-column Course Grid with per-deck metrics.
- **Primary Action**: `[ Start Daily Review (34 cards) — Space or Enter ]`

```text
+-----------------------------------------------------------------------------------------------------------------------------------+
|  RECALL   | Search or Ctrl+K                 Sync: Backed up 2m ago                                           [Brutalist Mono: Off] (o)   |
+-----------+-----------------------------------------------------------------------------------------------------------------------+
|           |                                                                                                                       |
|  * Home   |  Good morning, Student                                                                                Mon, 12 Oct    |
|  - Study  |  Here is your accounting revision plan for today.                                                                    |
|  - Decks  |                                                                                                                       |
|  - Stats  |  +-----------------------------------------------------------------------------------------------------------------+  |
|  - Import |  |  DAILY REVISION QUEUE                                                                   7-DAY STREAK: ACTIVE    |  |
|           |  |                                                                                                                 |  |
|  COURSES  |  |    ( @ )   34 Due Cards      12 New (Cap 20)      4 Learning Queue      ~18 mins Est.      [ *** 7 Days ]       |  |
|  FAR (22) |  |   72% Fin  Muted Forest      Muted Sapphire       Muted Amber           Based on SM-2      All days completed   |  |
|  MA  (12) |  |                                                                                                                 |  |
|  TX   (0) |  |   +-------------------------------------------------------------------+                                         |  |
|           |  |   | >>> START DAILY REVIEW (34 CARDS) <<<                             | <- PRIMARY ACTION                       |  |
|           |  |   +-------------------------------------------------------------------+                                         |  |
|           |  +-----------------------------------------------------------------------------------------------------------------+  |
|           |                                                                                                                       |
|           |  ACTIVE COURSES & DECKS                                                                 [ Filter: All ]  [ + Import ] |
|           |                                                                                                                       |
|           |  +---------------------------------------------------+   +---------------------------------------------------+        |
|           |  | Financial Accounting & Reporting (FAR)            |   | Management Accounting (MA)                        |        |
|           |  | Course Progress: 68% * 142 Cards Total            |   | Course Progress: 41% * 95 Cards Total             |        |
|           |  |                                                   |   |                                                   |        |
|           |  |  * IAS 1: Presentation of Statements               |   |  * Variance Analysis & Standard Costing           |        |
|           |  |    14 Due   8 New   52 Learned    [ Casual (C) ]  |   |    8 Due    4 New   30 Learned    [ Casual (C) ]  |        |
|           |  |                                                   |   |                                                   |        |
|           |  |  * IFRS 15: Revenue from Contracts                |   |  * Marginal vs Absorption Costing                 |        |
|           |  |    8 Due    0 New   38 Learned    [ Casual (C) ]  |   |    4 Due    0 New   22 Learned    [ Casual (C) ]  |        |
|           |  +---------------------------------------------------+   +---------------------------------------------------+        |
|           |                                                                                                                       |
+-----------+-----------------------------------------------------------------------------------------------------------------------+
```

---

### 6.2 SRS Study Screen

#### Mobile Viewport (390px)
- **Visual Hierarchy**: (1) Header with exit, deck tag, progress pill; (2) Central ivory card face with serif text; (3) Floating action bar at bottom.
- **Primary Action (Question)**: `[ SHOW ANSWER ]` (Wide pill button).
- **Primary Action (Answer)**: `[ 3: GOOD (3d) ]` (Highlighted rating pill).

```text
+---------------------------------------+
| [X] IAS 1: Presentation     [14 / 34] | <- Header with Progress
+---------------------------------------+
|  QUEUE: DUE REVIEW   *   INTERVAL: 1d |
|                                       |
| +-----------------------------------+ |
| |                                   | |
| |  What are the five mandatory      | | <- Newsreader Serif
| |  components of a complete set     | |
| |  of financial statements under    | |
| |  IAS 1.10?                        | |
| |                                   | |
| |  Record any required statutory    | |
| |  disclosures.                     | |
| |                                   | |
| +-----------------------------------+ |
|                                       |
| [ Tap card or press Space to flip ]   |
|                                       |
| +-----------------------------------+ |
| | >>> SHOW ANSWER (SPACE) <<<       | | <- PRIMARY ACTION (Front)
| +-----------------------------------+ |
+---------------------------------------+

AFTER FLIP (ANSWER REVEALED):
+---------------------------------------+
| [X] IAS 1: Presentation     [14 / 34] |
+---------------------------------------+
| +-----------------------------------+ |
| | 1. Statement of financial position| |
| | 2. Statement of profit or loss and| |
| |    other comprehensive income     | |
| | 3. Statement of changes in equity | |
| | 4. Statement of cash flows (IAS 7)| |
| | 5. Notes comprising summary of    | |
| |    significant accounting policies| |
| |                                   | |
| | Journal entry reference:          | |
| | Dr Retained Earnings £1,200       | | <- JetBrains Mono
| |    Cr Dividends Payable £1,200    | |
| +-----------------------------------+ |
|                                       |
| RATINGS:                              |
| +-------+-------+-------------+-------+
| | 1     | 2     | 3 [PRIMARY] | 4     |
| | Again | Hard  | >>> GOOD << | Easy  |
| | <10m  | 1d    |    (3d)     | 7d    |
| +-------+-------+-------------+-------+
+---------------------------------------+
```

#### Desktop Viewport (1440px)
- **Visual Hierarchy**: (1) Minimalist distraction-free top bar; (2) Generous reading canvas with centered ivory card slip; (3) Bottom rating bar with clear keyboard accelerator tags (`1`, `2`, `3`, `4`, `Space`).
- **Primary Action (Question)**: `[ Show Answer (Space) ]`
- **Primary Action (Answer)**: `[ 3: Good (3d) — Press 3 ]`

```text
+-----------------------------------------------------------------------------------------------------------------------------------+
|  [<- Back to Home]                IAS 1: Presentation of Financial Statements                        Card 14 of 34  *  Due Today  |
+-----------------------------------------------------------------------------------------------------------------------------------+
|                                                                                                                                   |
|                                                                                                                                   |
|                                +---------------------------------------------------------+                                        |
|                                |  ACCOUNTING STANDARD: IAS 1.10                          |                                        |
|                                |                                                         |                                        |
|                                |  What are the five mandatory components of a complete   | <- Newsreader Serif 18px               |
|                                |  set of financial statements under IAS 1?               |    Comfortable 65ch measure            |
|                                |                                                         |                                        |
|                                |  State also the comparative reporting requirement       |                                        |
|                                |  for figures like £1,200 prior period adjustments.      |                                        |
|                                |                                                         |                                        |
|                                |  (Click surface or press Space to reveal solution)      |                                        |
|                                +---------------------------------------------------------+                                        |
|                                                                                                                                   |
|                                                                                                                                   |
|                                         +---------------------------------------+                                                 |
|                                         | >>> SHOW ANSWER  [ Space ] <<<        | <- PRIMARY ACTION (Front)                       |
|                                         +---------------------------------------+                                                 |
|                                                                                                                                   |
+-----------------------------------------------------------------------------------------------------------------------------------+
|  [Hotkeys: Space = Flip | E = Edit | S = Star | T = TTS | Esc = Home]                           Spaced Repetition: SM-2 Engine   |
+-----------------------------------------------------------------------------------------------------------------------------------+

AFTER FLIP (ANSWER REVEALED ON DESKTOP):
+-----------------------------------------------------------------------------------------------------------------------------------+
|                                +---------------------------------------------------------+                                        |
|                                |  1. Statement of financial position as at period end    |                                        |
|                                |  2. Statement of profit or loss and other comprehensive |                                        |
|                                |     income (P&L and OCI) for the period                 |                                        |
|                                |  3. Statement of changes in equity (SOCE)               |                                        |
|                                |  4. Statement of cash flows for the period (IAS 7)      |                                        |
|                                |  5. Notes (accounting policies & explanatory info)      |                                        |
|                                |                                                         |                                        |
|                                |  Comparative Information:                               |                                        |
|                                |  Dr Retained Earnings   £1,200                          | <- JetBrains Mono Tabular Alignment    |
|                                |  Cr Deferred Tax Asset  £240                            |                                        |
|                                |  Cr Restatement Reserve £960                            |                                        |
|                                +---------------------------------------------------------+                                        |
|                                                                                                                                   |
|                        +------------------+------------------+--------------------------+------------------+                      |
|                        | [1] Again        | [2] Hard         | >>> [3] GOOD (3d) <<<    | [4] Easy         |                      |
|                        | Interval: <10m   | Interval: 1d     | Interval: 3d [PRIMARY]   | Interval: 7d     |                      |
|                        +------------------+------------------+--------------------------+------------------+                      |
+-----------------------------------------------------------------------------------------------------------------------------------+
```

---

### 6.3 Casual Mode Surroundings

> **Protection Invariant**: The wheel physics (`stiffness: 300, damping: 30`, `120ms` flip, drag threshold `90px`, angular tilt `±3deg`) reside inside the card container. The surroundings provide calm, tactile editorial framing.

#### Mobile Viewport (390px)
- **Visual Hierarchy**: (1) Subtle top bar (deck title, starred filter, shuffle, flip direction); (2) Wheel card stage (swipeable with elastic spring); (3) Track slider / discrete dots; (4) Navigation bar.
- **Primary Action**: `[ Next Card (→) ]` or interactive horizontal swipe.

```text
+---------------------------------------+
| [<-] FAR: Journal Entries     [ * ] 0 |
+---------------------------------------+
| Mode: Question 1st v        Shuffle [x]
+---------------------------------------+
|                                       |
|       .- - - - - - - - - -.           |
|      /  Previous Card     /           | <- Exiting Card Tilt (-3deg)
|     ' - - - - - - - - - -'            |
|   +-------------------------------+   |
|   | CARD 12 OF 85                 |   |
|   |                               |   |
|   | Prepare journal entry for     |   |
|   | acquisition of equipment:     |   |
|   | Cost £5,000, VAT 20% (£1,000),|   |
|   | Paid £3,000 cash, balance on  |   |
|   | credit from Supplier Z.       |   |
|   |                               |   |
|   |        [TTS]   [Edit]         |   |
|   +-------------------------------+   |
|                                       |
| <------------ [==o==============] ---> | <- Touch drag >90px triggers step
|           Card 12 / 85                |
|                                       |
| +-----------------------------------+ |
| | [<- Prev]     >>> NEXT (->) <<<   | | <- PRIMARY ACTION
| +-----------------------------------+ |
| [Space]: flip   *   [Swipe L/R]: steer|
+---------------------------------------+
```

#### Desktop Viewport (1440px)
- **Visual Hierarchy**: (1) Top editorial bar (clean sans breadcrumbs, answer-first toggle, shuffle, starred chip); (2) Generous study amphitheatre with floating wheel card container; (3) Dot navigation or range track (<60 cards dots, >60 cards slider); (4) Subtle keyboard accelerator hints.
- **Primary Action**: `[ Next (→) ]` / Keyboard Arrow Navigation.

```text
+-----------------------------------------------------------------------------------------------------------------------------------+
|  [<- Exit]  Library / Financial Accounting / Journal Entries           [Q 1st / A 1st]   [Shuffle: Off (R)]   [Starred: 0 (S)]     |
+-----------------------------------------------------------------------------------------------------------------------------------+
|                                                                                                                                   |
|                                                                                                                                   |
|                       / - - - - - - - - - - - - \                                                                                 |
|                      |  Previous Card (Offset)  |                                                                                 |
|                       \ - - - - - - - - - - - - /                                                                                 |
|                           (Tilts -3deg on exit)                                                                                   |
|                                                                                                                                   |
|                               +---------------------------------------------------------+                                         |
|                               |  CARD 12 OF 85                              [TTS] [Edit]|                                         |
|                               |                                                         |                                         |
|                               |  Prepare journal entry for acquisition of machinery:    | <- Newsreader Serif 18px                |
|                               |  Gross invoice £12,000 including 20% VAT (£2,000).      |                                         |
|                               |  Immediate bank payment £7,000; invoice due in 30 days. |                                         |
|                               |                                                         |                                         |
|                               |                                                         |                                         |
|                               |                                [ Click card to flip ]   |                                         |
|                               +---------------------------------------------------------+                                         |
|                                                                                                                                   |
|                                                                                                                                   |
|                                         ---o-------------------------------------                                                 |
|                                          [<= 60 cards: dots | >60 cards: slider]                                                  |
|                                                                                                                                   |
|                               +-----------------------+     +---------------------------+                                         |
|                               |  <- PREVIOUS (Left)   |     | >>> NEXT CARD (Right) <<< | <- PRIMARY ACTION                       |
|                               +-----------------------+     +---------------------------+                                         |
|                                                                                                                                   |
+-----------------------------------------------------------------------------------------------------------------------------------+
|  Keybindings: [Space] / [Up] / [Down] = Flip (120ms)  *  [Left] / [Right] = Wheel Traversal  *  [R] = Shuffle  *  [S] = Star       |
+-----------------------------------------------------------------------------------------------------------------------------------+
```

---

### 6.4 Library Screen

#### Mobile Viewport (390px)
- **Visual Hierarchy**: (1) Header with search input; (2) Filter chips (All / Courses / NotebookLM); (3) **Primary Action**; (4) Deck cards with metadata.
- **Primary Action**: `[ + IMPORT NOTEBOOK CSV ]`

```text
+---------------------------------------+
| LIBRARY & DECKS                [ ... ]|
+---------------------------------------+
| [ Q  Search decks or tags...        ] |
+---------------------------------------+
| (All)   (Financial)   (Management)    |
+---------------------------------------+
| +-----------------------------------+ |
| | >>> + IMPORT NOTEBOOK CSV <<<     | | <- PRIMARY ACTION
| +-----------------------------------+ |
|                                       |
| COURSES (2)                           |
| v Financial Accounting (FAR)          |
|   +---------------------------------+ |
|   | IAS 1: Financial Statements     | |
|   | 34 cards * 68% retention        | |
|   | [Study SRS]    [Casual Wheel]   | |
|   +---------------------------------+ |
|   | IFRS 15: Revenue Recognition    | |
|   | 28 cards * 82% retention        | |
|   | [Study SRS]    [Casual Wheel]   | |
|   +---------------------------------+ |
|                                       |
| > Management Accounting (MA)          |
|   3 Decks * 95 Cards Total            |
+---------------------------------------+
| [Home]     [Study]    *[Library]* [+] |
+---------------------------------------+
```

#### Desktop Viewport (1440px)
- **Visual Hierarchy**: (1) Sidebar navigation; (2) Top utility bar with search and Import action; (3) Course folders with collapsible headers; (4) Deck grid with retention bars, due counts, and study mode launcher buttons.
- **Primary Action**: `[ + Import NotebookLM CSV ]`

```text
+-----------------------------------------------------------------------------------------------------------------------------------+
|  RECALL   | [ Q  Search accounting decks, standards, or tags... (Ctrl+K) ]                [+ New Deck]   [>>> + IMPORT CSV <<<]   | <- PRIMARY
+-----------+-----------------------------------------------------------------------------------------------------------------------+
|           |                                                                                                                       |
|  - Home   |  Library & Course Catalog                                                         Total Cards: 237   *   Decks: 8     |
|  - Study  |  Manage decks, daily new card limits, and NotebookLM CSV imports.                                                     |
|  * Decks  |                                                                                                                       |
|  - Stats  |  +-----------------------------------------------------------------------------------------------------------------+  |
|  - Import |  | v FINANCIAL ACCOUNTING & REPORTING (FAR)                                 Folder Cap: 20 New/Day   [Folder Settings]|  |
|           |  |-----------------------------------------------------------------------------------------------------------------|  |
|  COURSES  |  |                                                                                                                 |  |
|  FAR (2)  |  |  +-------------------------------------------+   +-------------------------------------------+                  |  |
|  MA  (3)  |  |  | IAS 1: Presentation of Statements         |   | IFRS 15: Revenue from Contracts           |                  |  |
|  TAX (1)  |  |  | 34 Cards * 14 Due * 8 New                 |   | 28 Cards * 8 Due * 0 New                  |                  |  |
|           |  |  | Retention: 74% (SM-2 Avg Ease: 2.50)      |   | Retention: 89% (SM-2 Avg Ease: 2.65)      |                  |  |
|           |  |  | [===Progress Bar: 74%============]        |   | [========Progress Bar: 89%========]       |                  |  |
|           |  |  |                                           |   |                                           |                  |  |
|           |  |  | [ Study SRS (Enter) ]   [ Casual Wheel ]  |   | [ Study SRS (Enter) ]   [ Casual Wheel ]  |                  |  |
|           |  |  +-------------------------------------------+   +-------------------------------------------+                  |  |
|           |  +-----------------------------------------------------------------------------------------------------------------+  |
|           |                                                                                                                       |
|           |  +-----------------------------------------------------------------------------------------------------------------+  |
|           |  | > MANAGEMENT ACCOUNTING (MA)                                             Folder Cap: 15 New/Day   [Folder Settings]|  |
|           |  +-----------------------------------------------------------------------------------------------------------------+  |
|           |                                                                                                                       |
+-----------+-----------------------------------------------------------------------------------------------------------------------+
```

---

## 6. Component Inventory & Interactive States

Comprehensive inventory of all core UI components in the design system, documenting their role, visual anatomy, keyboard accelerators, and full interaction states.

---

### 6.1 Buttons

Buttons drive primary workflows, SM-2 ratings, and modal actions. They prioritize tactile feedback, clear affordance, and keyboard navigation.

| Variant | Anatomy & Purpose | Default / Rest | Hover | Active / Pressed | Focus-Visible | Disabled |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Primary Action** | Accent Terracotta (`--accent`), bold off-white text. Used strictly once per screen (e.g. `Start Daily Review`). | Solid `--accent` background, `--radius-md`, 12px vertical padding. | Subtle brightness lift (+4%), shadow `--shadow-card`. | `scale(0.98)`, instant 50ms tactile depression. | 2px solid `--accent` ring with 2px offset. | 45% opacity, cursor `not-allowed`, pointer events disabled. |
| **Secondary / Tonal** | Surface-layered button (`--surface-elevated`) with `--text-primary`. For secondary actions (`Cancel`, `Options`). | `--surface-elevated` fill, subtle `--border-subtle` stroke. | `--surface-subtle` fill, `--text-primary` crisp. | `scale(0.98)` depression. | 2px solid `--accent` ring with 2px offset. | 40% opacity, no pointer events. |
| **Ghost / Icon** | Chrome controls (TTS speaker, edit pencil, close `X`, shuffle). | Transparent background, `--text-secondary` glyph. | `--surface-subtle` circular pill fill (`--radius-full`), `--text-primary`. | `scale(0.94)`. | 2px solid `--accent` ring. | 35% opacity. |
| **SM-2 Rating Buttons (1–4)** | 4-button rating dock on answer reveal (`1 Again`, `2 Hard`, `3 Good`, `4 Easy`). | Tonal segment pills with respective state tint indicators: `1: Again` (Muted Russet), `2: Hard` (Muted Amber), `3: Good` (Muted Sage, designated primary), `4: Easy` (Muted Sapphire). | Lift +1px, subtle tint glow. Keyboard hint pill (`1`, `2`, `3`, `4`) darkens. | `scale(0.97)` instant register. | 2px offset focus ring. Key press triggers instant transition. | Disabled during card flip animation (120ms lock). |

---

### 6.2 Cards

Cards form the core tactile medium of Recall, presenting accounting questions, statutory principles, and journal entries.

| Variant | Anatomy & Purpose | Rest / Flat | Hover | Active / Dragging | Flipping (3D) | Selected / Starred |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **3D Study Flashcard** (`FlipCard.tsx`) | Dual-sided card container (`perspective: 1000px`, `transform-style: preserve-3d`). Newsreader serif prose + JetBrains Mono journal entries. | `--surface-card` ivory/dark surface, `--shadow-card`, `--radius-lg`, centered typography. | Subtle ambient lift on non-touch screens. | Dragging along X-axis: `dragElastic: 0.6`, card tilts `±3deg` proportional to drag. Release `>90px` advances. | Y-axis rotation `120ms` cubic-bezier(0.16, 1, 0.3, 1). Zero bounce. | Star icon badge in top-right corner highlighted in warm amber (`--state-learning`). |
| **Deck Overview Card** | Library & Home deck cards displaying deck title, retention bar, due/new counts. | `--surface-card` container, subtle divider, due count pill. | Tonal background transition (`--surface-elevated`), cursor pointer. | `scale(0.99)`. | N/A | Accent left border strip (`3px solid --accent`). |
| **Course Folder Card** | Collapsible accordion wrapper grouping decks under accounting curricula (FAR, MA). | `--surface-base` header with chevron, card count, and new-per-day cap badge. | Background lightens to `--surface-card`. | Chevron rotates `90deg` (`220ms` spring). | N/A | Active highlighted course folder when filtered. |

---

### 6.3 Chips & Badges

Compact informational tokens used for Spaced Repetition queue states, keyboard shortcuts, and metadata tags.

| Variant | Anatomy & Purpose | Default / Inactive | Active / Selected | Hover | Focus-Visible |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **State Chip: "New"** | Indicates unstudied cards waiting in the daily queue (cap-aware). | Recessed pill `--surface-subtle`, text `--text-secondary`. | `--surface-state-new-subtle` background, `--state-new` text (**6.26:1 contrast**). | Subtle 5% darker tint. | 2px outline in `--state-new`. |
| **State Chip: "Learning"** | Indicates cards in learning steps (interval < 1d). | Recessed pill `--surface-subtle`. | `--surface-state-learning-subtle` background, `--state-learning` text (**5.69:1 contrast**). | Subtle 5% darker tint. | 2px outline in `--state-learning`. |
| **State Chip: "Review"** | Indicates graduated SM-2 cards due for interval reinforcement. | Recessed pill `--surface-subtle`. | `--surface-state-review-subtle` background, `--state-review` text (**6.26:1 contrast**). | Subtle 5% darker tint. | 2px outline in `--state-review`. |
| **Keyboard Keycap** | Visual hotkey prompts (`Space`, `1-4`, `← →`, `Ctrl+K`). | `--surface-subtle` square pill, monospaced font, `--text-secondary`, subtle inset shadow. | Inverts briefly on keydown (press simulation). | N/A | N/A |
| **Filter Pill** | Category filters in Library (`All`, `FAR`, `MA`, `Tax`). | `--surface-card` borderless pill. | Solid `--accent-subtle` with `--accent` text. | Cursor pointer, subtle lift. | 2px focus ring. |

---

### 6.4 Progress Arc

An Apple Fitness-inspired radial completion arc providing clear, non-punitive daily study progress.

| State | Visual Manifestation | Stroke & Animation Behavior |
| :--- | :--- | :--- |
| **Empty (0% Cleared)** | Faint ambient track in `--surface-subtle` with centered numeral `0%`. | Full track visible, stroke dashoffset = circumference. |
| **In Progress (1%–99%)** | Dual-tone SVG arc: base track in `--surface-subtle`, active segment in desaturated Forest Sage (`--state-review`) or Terracotta (`--accent`). | Smooth spring animation (`stiffness: 140, damping: 22`) updates live as cards are rated. |
| **Completed (100% Closed Loop)**| Arc fully closes into a continuous unbroken ring with a subtle celebration checkmark icon in center. | Settles with gentle spring pulse (scale 1.04 to 1.0 in 180ms). |
| **Over-Studied (Bonus Queue)** | Second concentric thin arc wraps around the primary loop, indicating voluntary practice beyond the daily cap. | Secondary stroke rendered in Muted Sapphire (`--state-new`). |

---

### 6.5 Heatmap (Habit Streak Grid)

A calm, low-glare activity matrix recording cards reviewed per calendar day. Avoids blinding high-contrast greens in favor of desaturated editorial sage steps.

| Activity Level | Daily Reviews Range | Visual Token (Light Theme) | Visual Token (Dark Theme) |
| :--- | :--- | :--- | :--- |
| **Level 0 (Zero Reviews)** | 0 cards | `--surface-subtle` (`#e7e2d7`) | `--surface-subtle` (`#2b303c`) |
| **Level 1 (Light Review)** | 1–15 cards | `#d2e5d8` (faint sage tint) | `#1a2c22` (deep subtle emerald) |
| **Level 2 (Moderate Review)**| 16–35 cards | `#a8cbaf` (medium sage) | `#254533` (forest tone) |
| **Level 3 (High Review)** | 36–65 cards | `#7eb188` (rich sage) | `#366649` (muted viridian) |
| **Level 4 (Intense Study)** | 66+ cards | `#4e8e5f` (deep forest green) | `#4d8e64` (vibrant celadon) |
| **Today Cell** | Current calendar date | Marked by a crisp 1.5px accent ring border (`--accent`). | Marked by a crisp 1.5px accent ring border (`--accent`). |
| **Cell Hover / Focus** | Cursor hover or keyboard tab | Pops up a floating `--surface-elevated` micro-tooltip: `"Mon, 12 Oct: 42 cards reviewed (16 mins)"`. |

---

### 6.6 Toast Notifications

Ephemeral, non-modal feedback notices for background jobs (CSV import parsed, deck exported, sync completed, hotkey feedback).

| State | Timing & Motion | Visual Presentation |
| :--- | :--- | :--- |
| **Entering** | `220ms` spring slide from top/bottom. | Emerges with slight scale (`0.95` to `1.0`) and opacity fade. |
| **Visible / Resting** | Floats for `4000ms` (standard) or persistent if actionable. | `--surface-elevated` pill with `--shadow-elevated`, status icon, message prose, and optional `[Undo]` button. |
| **Hover / Focused** | Auto-dismiss countdown pauses indefinitely while pointer hovers. | Glows slightly, indicating frozen timer. |
| **Exiting** | `150ms` cubic-bezier(0.2, 0, 0, 1) slide away. | Smoothly collapses height to prevent jarring content jump. |
| **Stacked** | Maximum 3 concurrent toasts. | Older toasts tuck behind newer ones with 4px vertical offset and slight scale down (`0.96`). |

---

### 6.7 Command Palette (`Ctrl+K` / `⌘K`)

A high-speed keyboard control center enabling students to jump across decks, toggle modes, trigger CSV import, and inspect accounting standards in under 100ms.

| Sub-Component | State | Visual & Functional Behavior |
| :--- | :--- | :--- |
| **Backdrop** | Opening (`160ms`) | Translucent overlay (`rgba(20, 22, 27, 0.45)` with `backdrop-filter: blur(4px)`). |
| **Search Input** | Active Focus | Large autofocus input with clean sans-serif text, blinking caret, and ESC escape hint. |
| **Result Items** | Resting | Grouped into sections: `Recently Studied`, `Courses & Decks`, `Actions`. |
| **Result Item** | Selected (via Arrow Keys) | Highlighted with `--surface-subtle` background and `--accent` left indicator notch. Enter triggers navigation. |
| **Empty Query** | No Matches Found | Friendly editorial prompt: `"No accounting cards matching '...'. Press Enter to create new card."` |

---

### 6.8 Sync Status

An unobtrusive, always-present indicator communicating cloud backup health and local-first offline safety.

| Sync State | Icon & Glyph | Label Text | Semantic Tone |
| :--- | :--- | :--- | :--- |
| **Synced / Idle** | Minimal checkmark or cloud dot | `"Backed up 2m ago"` | `--text-secondary` (calm, recedes into chrome). |
| **Syncing in Progress**| Micro spinning arrows (`1.2s` rotation) | `"Syncing cards..."` | `--text-primary` with gentle animation. |
| **Offline Mode** | Cloud with subtle strike | `"Offline (Saved locally)"` | `--state-learning` (informative, reassuring, non-alarming). |
| **Sync Conflict / Attention** | Warning triangle badge | `"Sync issue — click to resolve"` | `--accent` (calls for review without modal blocking). |

---

## 7. Recommendation

**Strong Recommendation: OPTION A ("Warm Editorial")**.

### Rationale:
1. **Prolonged Reading Ergonomics**: Accounting content consists of complex statutory text, multi-sentence legal definitions, and intricate balance sheet entries. `Newsreader` has generous optical spacing and fluid italics that dramatically reduce cognitive fatigue compared to neutral corporate fonts.
2. **Tactile Paper Atmosphere**: The combination of `#f6f4ef` (warm paper light) and `#14161b` (soft charcoal dark) with layered ivory cards feels like handling high-quality physical revision cards on a wooden study desk. It avoids the harsh clinical sterility of modern software tools.
3. **Flawless Mechanical Continuity**: Option A preserves the exact casual mode wheel physics (`stiffness: 300, damping: 30`, `120ms` 3D flip) while enveloping the flashcard container in calm, non-distracting editorial surroundings.
4. **Exemplary Contrast**: Passes every WCAG AA & AAA check with primary text exceeding 13:1 to 16:1, secondary text exceeding 5.6:1 to 7.4:1, and state colours exceeding 5.6:1 to 8.6:1 on their surfaces.

---

## MY DECISION

<!-- Left empty for user selection in the morning -->


