export type NotesSurfaceMode =
  | 'system'
  | 'sepia'
  | 'brown'
  | 'dusk'
  | 'plum'
  | 'twilight'
  | 'lagoon'
  | 'aubergine'
  | 'fuchsia'
  | 'nord'
  | 'dark'
  | 'oled';

export type NotesThemePreset =
  | 'terracotta'
  | 'editorial'
  | 'emerald'
  | 'indigo'
  | 'cyan'
  | 'apricot'
  | 'rose'
  | 'monochrome';

export type NotesFontMode = 'default' | 'sans' | 'mono' | 'brutalist-mono';

export interface NotesSurfaceShadeStop {
  hex: string;
  label: string;
}

export interface NotesSurfaceModeInfo {
  id: Exclude<NotesSurfaceMode, 'system'>;
  label: string;
  desc: string;
  defaultShadeIndex: number;
  shades: NotesSurfaceShadeStop[];
}

export interface NotesThemePresetInfo {
  id: NotesThemePreset;
  name: string;
  tagline: string;
  accentColor: string;
}

export const NOTES_SURFACE_MODES: NotesSurfaceModeInfo[] = [
  {
    id: 'sepia',
    label: 'Sepia',
    desc: 'Wheat & Parchment',
    defaultShadeIndex: 4,
    shades: [
      { hex: '#2B1810', label: 'Roasted Umber' },
      { hex: '#5A3720', label: 'Toasted Walnut' },
      { hex: '#966037', label: 'Warm Wheat' },
      { hex: '#C98E5B', label: 'Golden Harvest' },
      { hex: '#EFE8D8', label: 'Classic Parchment' },
      { hex: '#FBF5EA', label: 'Plain Latte' },
    ],
  },
  {
    id: 'brown',
    label: 'Brown',
    desc: 'Chai & Espresso',
    defaultShadeIndex: 1,
    shades: [
      { hex: '#140E0B', label: 'Deep Roast' },
      { hex: '#271E18', label: 'Espresso Brown' },
      { hex: '#5A4740', label: 'Jute Thread' },
      { hex: '#8E5B3D', label: 'Caramel Biscuit' },
      { hex: '#D7A888', label: 'Warm Chai' },
      { hex: '#F1E9E6', label: 'Cream Parchment' },
    ],
  },
  {
    id: 'dusk',
    label: 'Dusk',
    desc: 'Forest Canopy',
    defaultShadeIndex: 3,
    shades: [
      { hex: '#051F20', label: 'Abyssal Pine' },
      { hex: '#0B2B26', label: 'Midnight Moss' },
      { hex: '#163832', label: 'Deep Canopy' },
      { hex: '#235347', label: 'Dusk Sage' },
      { hex: '#8EB69B', label: 'Fern Meadow' },
      { hex: '#DAF1DE', label: 'Mint Frost' },
    ],
  },
  {
    id: 'plum',
    label: 'Plum',
    desc: 'Velvet Sunset',
    defaultShadeIndex: 2,
    shades: [
      { hex: '#1B1931', label: 'Velvet Night' },
      { hex: '#44174E', label: 'Royal Aubergine' },
      { hex: '#662249', label: 'Mulberry Dusk' },
      { hex: '#A34054', label: 'Crimson Rose' },
      { hex: '#ED9E59', label: 'Sunset Amber' },
      { hex: '#E9BCB9', label: 'Blush Silk' },
    ],
  },
  {
    id: 'twilight',
    label: 'Twilight',
    desc: 'Midnight & Rose',
    defaultShadeIndex: 2,
    shades: [
      { hex: '#0B1B32', label: 'Deep Trench' },
      { hex: '#0D1E4C', label: 'Indigo Ink' },
      { hex: '#26415E', label: 'Harbor Slate' },
      { hex: '#83A6CE', label: 'Horizon Blue' },
      { hex: '#C48CB3', label: 'Orchid Mist' },
      { hex: '#E5C9D7', label: 'Dawn Petal' },
    ],
  },
  {
    id: 'lagoon',
    label: 'Lagoon',
    desc: 'Coastal Aqua',
    defaultShadeIndex: 1,
    shades: [
      { hex: '#013330', label: 'Deep Lagoon' },
      { hex: '#0B4743', label: 'Tidal Teal' },
      { hex: '#156E6B', label: 'Reef Current' },
      { hex: '#1CB5B0', label: 'Aquatic Sea' },
      { hex: '#79D7D4', label: 'Shallow Foam' },
      { hex: '#F8FCFF', label: 'Sea Froth' },
    ],
  },
  {
    id: 'aubergine',
    label: 'Grape',
    desc: 'Moody Ceramic',
    defaultShadeIndex: 1,
    shades: [
      { hex: '#2C1D3B', label: 'Moody Aubergine' },
      { hex: '#482B61', label: 'Blackcurrant' },
      { hex: '#63356C', label: 'Pressed Grape' },
      { hex: '#A88D9C', label: 'Berry Dust' },
      { hex: '#C4AFBA', label: 'Warm Clay' },
      { hex: '#FBF7CC', label: 'Blossom Cream' },
    ],
  },
  {
    id: 'fuchsia',
    label: 'Fuchsia',
    desc: 'Rich orchid-magenta & berry velvet',
    defaultShadeIndex: 2,
    shades: [
      { hex: '#1B0A18', label: 'Velvet Obsidian' },
      { hex: '#34112E', label: 'Midnight Orchid' },
      { hex: '#57194B', label: 'Royal Fuchsia' },
      { hex: '#86256D', label: 'Electric Berry' },
      { hex: '#E8B4DA', label: 'Orchid Blush' },
      { hex: '#FDF2FA', label: 'Petal Rose' },
    ],
  },
  {
    id: 'nord',
    label: 'Nord',
    desc: 'Arctic Fjord',
    defaultShadeIndex: 1,
    shades: [
      { hex: '#0F172A', label: 'Polar Night' },
      { hex: '#1C2331', label: 'Nord Slate' },
      { hex: '#2E3B52', label: 'Fjord Steel' },
      { hex: '#4C5F7A', label: 'Glacier Mist' },
      { hex: '#A3B8CC', label: 'Frost Ice' },
      { hex: '#ECEFF4', label: 'Snow Drift' },
    ],
  },
  {
    id: 'dark',
    label: 'Dark',
    desc: 'Obsidian',
    defaultShadeIndex: 1,
    shades: [
      { hex: '#090C12', label: 'Deep Onyx' },
      { hex: '#11151E', label: 'Obsidian' },
      { hex: '#1E2433', label: 'Graphite Glass' },
      { hex: '#333C4D', label: 'Charcoal Stone' },
      { hex: '#D8DFE9', label: 'Cool Silver' },
      { hex: '#F4F6FA', label: 'Studio White' },
    ],
  },
  {
    id: 'oled',
    label: 'OLED',
    desc: 'Pitch Ink',
    defaultShadeIndex: 1,
    shades: [
      { hex: '#000000', label: 'True Void' },
      { hex: '#050608', label: 'AMOLED Ink' },
      { hex: '#101218', label: 'Carbon Matte' },
      { hex: '#1D212B', label: 'Soft Charcoal' },
      { hex: '#C9D0DB', label: 'Pewter Tint' },
      { hex: '#F1F4F8', label: 'Crisp Paper' },
    ],
  },
];

export const NOTES_THEME_PRESETS: NotesThemePresetInfo[] = [
  {
    id: 'terracotta',
    name: 'Coral',
    tagline: 'Studio terracotta & warm ink',
    accentColor: '#D97757',
  },
  {
    id: 'editorial',
    name: 'Glass',
    tagline: 'Pure refractive white & obsidian',
    accentColor: '#f3f4f2',
  },
  {
    id: 'emerald',
    name: 'Sage',
    tagline: 'Emerald focus & forest mint',
    accentColor: '#10b981',
  },
  {
    id: 'indigo',
    name: 'Indigo',
    tagline: 'Precision electric slate',
    accentColor: '#6366f1',
  },
  {
    id: 'cyan',
    name: 'Cyber',
    tagline: 'Vivid electric sky & noir',
    accentColor: '#0ea5e9',
  },
  {
    id: 'apricot',
    name: 'Apricot',
    tagline: 'Warm terracotta & apricot',
    accentColor: '#dec1b1',
  },
  {
    id: 'rose',
    name: 'Ruby',
    tagline: 'Bold rose & velvet',
    accentColor: '#f43f5e',
  },
  {
    id: 'monochrome',
    name: 'Mono',
    tagline: 'High-contrast stark noir',
    accentColor: '#ffffff',
  },
];

export const NOTES_THEME_MODE_KEY = 'slopnotes.theme.mode';
export const NOTES_THEME_PRESET_KEY = 'slopnotes.theme.preset';
export const NOTES_THEME_SHADE_KEY = 'slopnotes.theme.shade';
export const NOTES_FONT_MODE_KEY = 'slopnotes.theme.fontMode';
export const LEGACY_APPEARANCE_KEY = 'slopnotes.appearance';
export const NOTES_TOP_BAR_COLOR_KEY = 'slopnotes.theme.topBarColor';

const ALL_SURFACE_IDS = new Set<string>(NOTES_SURFACE_MODES.map((m) => m.id));

function readLocalSetting(key: string): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeLocalSetting(key: string, value: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* ignore storage quota */
  }
}

export function canonicalizeNotesSurfaceMode(mode: string | null | undefined): NotesSurfaceMode {
  if (mode === 'light') return 'sepia';
  if (mode === 'apricot') return 'brown';
  if (mode && ALL_SURFACE_IDS.has(mode)) {
    return mode as NotesSurfaceMode;
  }
  return 'system';
}

export function getNotesSurfaceModeInfo(mode: NotesSurfaceMode): NotesSurfaceModeInfo | null {
  const canonical = canonicalizeNotesSurfaceMode(mode);
  return NOTES_SURFACE_MODES.find((m) => m.id === canonical) ?? null;
}

export function getStoredNotesShadeMap(): Record<string, number> {
  const raw = readLocalSetting(NOTES_THEME_SHADE_KEY);
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') return parsed as Record<string, number>;
  } catch {
    /* ignore */
  }
  return {};
}

export function getStoredNotesShadeIndex(mode: NotesSurfaceMode): number {
  const info = getNotesSurfaceModeInfo(mode);
  if (!info) return 0;
  const map = getStoredNotesShadeMap();
  const saved = map[info.id];
  if (typeof saved === 'number' && Number.isInteger(saved) && saved >= 0 && saved < info.shades.length) {
    return saved;
  }
  return info.defaultShadeIndex;
}

export function setStoredNotesShadeIndex(mode: NotesSurfaceMode, shadeIndex: number): number {
  const info = getNotesSurfaceModeInfo(mode);
  if (!info) return 0;
  const clamped = Math.max(0, Math.min(info.shades.length - 1, Math.round(shadeIndex)));
  const map = getStoredNotesShadeMap();
  map[info.id] = clamped;
  writeLocalSetting(NOTES_THEME_SHADE_KEY, JSON.stringify(map));
  return clamped;
}

export function getStoredNotesTheme(): {
  mode: NotesSurfaceMode;
  preset: NotesThemePreset;
  fontMode: NotesFontMode;
  shadeIndex: number;
} {
  let mode: NotesSurfaceMode = 'system';
  const savedMode = readLocalSetting(NOTES_THEME_MODE_KEY);
  if (savedMode) {
    const canonical = canonicalizeNotesSurfaceMode(savedMode);
    if (canonical !== 'system' || savedMode === 'system') {
      mode = canonical;
    }
  } else {
    const legacy = readLocalSetting(LEGACY_APPEARANCE_KEY);
    if (legacy === 'dark') {
      mode = 'dark';
    }
  }

  let preset: NotesThemePreset = 'terracotta';
  const savedPreset = readLocalSetting(NOTES_THEME_PRESET_KEY) as NotesThemePreset;
  if (NOTES_THEME_PRESETS.some((p) => p.id === savedPreset)) {
    preset = savedPreset;
  }

  let fontMode: NotesFontMode = 'sans';
  const savedFont = readLocalSetting(NOTES_FONT_MODE_KEY) as NotesFontMode;
  if (
    savedFont === 'default' ||
    savedFont === 'sans' ||
    savedFont === 'mono' ||
    savedFont === 'brutalist-mono'
  ) {
    fontMode = savedFont;
  }

  const shadeIndex = getStoredNotesShadeIndex(mode);
  return { mode, preset, fontMode, shadeIndex };
}

// ============================================================================
// WCAG Contrast & Adaptive Color Palette Synthesis
// ============================================================================

export function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const clean = hex.replace('#', '').trim();
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((ch) => ch + ch)
          .join('')
      : clean.padEnd(6, '0').slice(0, 6);
  const num = parseInt(full, 16);
  return {
    r: Number.isNaN(num) ? 0 : (num >> 16) & 255,
    g: Number.isNaN(num) ? 0 : (num >> 8) & 255,
    b: Number.isNaN(num) ? 0 : num & 255,
  };
}

export function rgbToHex(r: number, g: number, b: number): string {
  const clampByte = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return (
    '#' +
    [clampByte(r), clampByte(g), clampByte(b)]
      .map((v) => v.toString(16).padStart(2, '0'))
      .join('')
  );
}

export function mixHex(hexA: string, hexB: string, t: number): string {
  const a = hexToRgb(hexA);
  const b = hexToRgb(hexB);
  const k = Math.max(0, Math.min(1, t));
  return rgbToHex(a.r + (b.r - a.r) * k, a.g + (b.g - a.g) * k, a.b + (b.b - a.b) * k);
}

export function rgbaStr(hex: string, alpha: number): string {
  const { r, g, b } = hexToRgb(hex);
  const a = Math.max(0, Math.min(1, alpha));
  return `rgba(${r}, ${g}, ${b}, ${a})`;
}

export function relativeLuminance(hex: string): number {
  const { r, g, b } = hexToRgb(hex);
  const toLinear = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

export function contrastRatio(hexA: string, hexB: string): number {
  const l1 = relativeLuminance(hexA);
  const l2 = relativeLuminance(hexB);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

function ensureMinimumContrast(
  preferredInk: string,
  targetInk: string,
  bgHexes: string[],
  minRatio: number,
): string {
  const worstRatio = (ink: string) => Math.min(...bgHexes.map((bg) => contrastRatio(ink, bg)));
  if (worstRatio(preferredInk) >= minRatio) return preferredInk;
  for (let step = 1; step <= 40; step++) {
    const candidate = mixHex(preferredInk, targetInk, step / 40);
    if (worstRatio(candidate) >= minRatio) return candidate;
  }
  return targetInk;
}

export interface ComputedNotesSurfaceTokens {
  baseHex: string;
  isDark: boolean;
  cardHex: string;
  elevatedHex: string;
  subtleHex: string;
  textPrimary: string;
  textSecondary: string;
  textTertiary: string;
  borderSubtle: string;
  borderStrong: string;
  glassBg: string;
  glassBgHover: string;
  glassStrong: string;
  glassOrb: string;
  glassSpecular: string;
  glassSheen: string;
  glassShadow: string;
  glassShadowSm: string;
  surfaceSoft: string;
  surfaceSoftHover: string;
  matBg: string;
  bgCanvas: string;
  bgBloom: string;
  bgEdge: string;
  backdrop: string;
  paperDefault: string;
}

export function computeNotesSurfaceTokens(baseHex: string): ComputedNotesSurfaceTokens {
  const darkAnchor = '#080b0e';
  const lightAnchor = '#ffffff';
  const whiteContrast = contrastRatio(lightAnchor, baseHex);
  const blackContrast = contrastRatio(darkAnchor, baseHex);
  const isDark = whiteContrast >= blackContrast;
  const baseLum = relativeLuminance(baseHex);

  if (isDark) {
    const stepCard =
      baseHex.toLowerCase() === '#000000'
        ? 0.065
        : baseLum > 0.14
          ? 0.014
          : baseLum > 0.1
            ? 0.026
            : baseLum > 0.05
              ? 0.048
              : 0.075;
    const stepElev = baseLum > 0.14 ? 0.014 : baseLum > 0.1 ? 0.024 : baseLum > 0.05 ? 0.04 : 0.055;
    const stepSubtle = baseLum > 0.14 ? 0.014 : baseLum > 0.1 ? 0.024 : baseLum > 0.05 ? 0.036 : 0.048;

    const cardHex = mixHex(baseHex, '#ffffff', stepCard);
    const elevatedHex = mixHex(cardHex, '#ffffff', stepElev);
    const subtleHex = mixHex(elevatedHex, '#ffffff', stepSubtle);
    const effectivePanelTop = mixHex(mixHex(baseHex, cardHex, 0.94), '#ffffff', 0.035);

    const textPrimary = ensureMinimumContrast(
      mixHex(baseHex, '#ffffff', 0.96),
      '#ffffff',
      [baseHex, cardHex, elevatedHex, subtleHex, effectivePanelTop],
      5.2,
    );
    const textSecondary = ensureMinimumContrast(
      mixHex(baseHex, '#ffffff', 0.8),
      '#ffffff',
      [baseHex, cardHex, elevatedHex, subtleHex, effectivePanelTop],
      4.5,
    );
    const textTertiary = ensureMinimumContrast(
      mixHex(baseHex, '#ffffff', 0.64),
      '#ffffff',
      [baseHex, cardHex, elevatedHex, subtleHex],
      4.2,
    );

    return {
      baseHex,
      isDark: true,
      cardHex,
      elevatedHex,
      subtleHex,
      textPrimary,
      textSecondary,
      textTertiary,
      borderSubtle: 'rgba(255, 255, 255, 0.13)',
      borderStrong: 'rgba(255, 255, 255, 0.24)',
      glassBg: rgbaStr(cardHex, 0.88),
      glassBgHover: rgbaStr(elevatedHex, 0.95),
      glassStrong: rgbaStr(mixHex(baseHex, cardHex, 0.7), 0.96),
      glassOrb: rgbaStr(elevatedHex, 0.9),
      glassSpecular: 'rgba(255, 255, 255, 0.16)',
      glassSheen:
        'linear-gradient(180deg, rgba(255, 255, 255, 0.10) 0%, rgba(255, 255, 255, 0.02) 42%, transparent 100%)',
      glassShadow: '0 14px 32px -12px rgba(0, 0, 0, 0.52), 0 1px 3px rgba(0, 0, 0, 0.24)',
      glassShadowSm: '0 4px 12px -4px rgba(0, 0, 0, 0.38), 0 1px 2px rgba(0, 0, 0, 0.18)',
      surfaceSoft: 'rgba(255, 255, 255, 0.065)',
      surfaceSoftHover: 'rgba(255, 255, 255, 0.12)',
      matBg: mixHex(baseHex, '#000000', 0.22),
      bgCanvas: mixHex(baseHex, '#000000', 0.28),
      bgBloom: mixHex(baseHex, '#ffffff', 0.09),
      bgEdge: mixHex(baseHex, '#000000', 0.22),
      backdrop: 'rgba(0, 0, 0, 0.58)',
      paperDefault: mixHex(baseHex, '#ffffff', 0.08),
    };
  }

  const cardHex = baseLum >= 0.72 ? mixHex(baseHex, '#ffffff', 0.58) : mixHex(baseHex, '#ffffff', 0.46);
  const elevatedHex = mixHex(baseHex, '#ffffff', 0.72);
  const subtleHex = baseLum >= 0.72 ? mixHex(baseHex, darkAnchor, 0.08) : mixHex(baseHex, '#ffffff', 0.56);
  const tintedInk = mixHex(baseHex, '#080b0e', 0.91);

  const textPrimary = ensureMinimumContrast(tintedInk, '#080b0e', [baseHex, cardHex, elevatedHex, subtleHex], 6.0);
  const textSecondary = ensureMinimumContrast(
    mixHex(baseHex, '#080b0e', 0.76),
    '#080b0e',
    [baseHex, cardHex, elevatedHex, subtleHex],
    4.85,
  );
  const textTertiary = ensureMinimumContrast(
    mixHex(baseHex, '#080b0e', 0.62),
    '#080b0e',
    [baseHex, cardHex, elevatedHex, subtleHex],
    4.5,
  );
  const borderTint = rgbaStr(mixHex(baseHex, '#000000', 0.65), 0.12);
  const borderStrongTint = rgbaStr(mixHex(baseHex, '#000000', 0.65), 0.2);

  return {
    baseHex,
    isDark: false,
    cardHex,
    elevatedHex,
    subtleHex,
    textPrimary,
    textSecondary,
    textTertiary,
    borderSubtle: borderTint,
    borderStrong: borderStrongTint,
    glassBg: rgbaStr(cardHex, 0.88),
    glassBgHover: rgbaStr(elevatedHex, 0.96),
    glassStrong: rgbaStr(mixHex(cardHex, '#ffffff', 0.65), 0.98),
    glassOrb: rgbaStr(elevatedHex, 0.92),
    glassSpecular: 'rgba(255, 255, 255, 0.9)',
    glassSheen:
      'linear-gradient(180deg, rgba(255, 255, 255, 0.78) 0%, rgba(255, 255, 255, 0.18) 45%, transparent 100%)',
    glassShadow: '0 8px 24px -12px rgba(20, 20, 19, 0.12), 0 1px 2px rgba(20, 20, 19, 0.05)',
    glassShadowSm: '0 3px 10px -4px rgba(20, 20, 19, 0.09), 0 1px 2px rgba(20, 20, 19, 0.04)',
    surfaceSoft: rgbaStr(mixHex(baseHex, '#000000', 0.8), 0.05),
    surfaceSoftHover: rgbaStr(mixHex(baseHex, '#000000', 0.8), 0.095),
    matBg: mixHex(baseHex, '#000000', 0.065),
    bgCanvas: mixHex(baseHex, '#000000', 0.045),
    bgBloom: '#ffffff',
    bgEdge: mixHex(baseHex, '#000000', 0.08),
    backdrop: 'rgba(20, 20, 19, 0.28)',
    paperDefault: mixHex(baseHex, '#ffffff', 0.82),
  };
}

export function resolveNotesAccentVariables(
  preset: NotesThemePreset,
  isDark: boolean,
  mode: NotesSurfaceMode,
  baseHex?: string,
  cardHex?: string,
): {
  accent: string;
  deep: string;
  soft: string;
  fg: string;
} {
  const canonical = canonicalizeNotesSurfaceMode(mode);
  const bgs = baseHex ? (cardHex ? [baseHex, cardHex] : [baseHex]) : [];
  const adaptAccent = (preferred: string, target: string, minRatio = 4.5) =>
    bgs.length > 0 ? ensureMinimumContrast(preferred, target, bgs, minRatio) : preferred;
  const pickFg = (accentHex: string, preferredDark = '#0d1117') =>
    contrastRatio('#ffffff', accentHex) >= contrastRatio(preferredDark, accentHex) ? '#ffffff' : preferredDark;

  const buildAdaptive = (preferred: string, preferredDarkFg = '#0d1117') => {
    const accent = adaptAccent(preferred, isDark ? '#ffffff' : '#0b0e14', 4.5);
    const deep = isDark ? mixHex(accent, '#ffffff', 0.14) : mixHex(accent, '#000000', 0.16);
    return {
      accent,
      deep,
      soft: rgbaStr(accent, isDark ? 0.16 : 0.13),
      fg: pickFg(accent, preferredDarkFg),
    };
  };

  switch (preset) {
    case 'emerald':
      return buildAdaptive(isDark ? '#34d399' : '#047857');
    case 'indigo':
      return buildAdaptive(isDark ? '#818cf8' : '#4338ca');
    case 'cyan':
      return buildAdaptive(isDark ? '#38bdf8' : '#0369a1');
    case 'apricot':
      if (isDark && canonical === 'brown') {
        return {
          accent: '#dec1b1',
          deep: '#ebd2c4',
          soft: 'rgba(222, 193, 177, 0.18)',
          fg: '#271e18',
        };
      }
      return buildAdaptive(isDark ? '#f59e0b' : '#9a431f');
    case 'rose':
      return buildAdaptive(isDark ? '#fb7185' : '#be123c');
    case 'monochrome':
      return buildAdaptive(isDark ? '#e4e4e7' : '#18181b', '#0a0c10');
    case 'editorial': {
      if (isDark) {
        return {
          accent: canonical === 'dusk' ? '#f3f4f2' : '#ffffff',
          deep: canonical === 'dusk' ? '#ffffff' : '#f5ece5',
          soft: 'rgba(255, 255, 255, 0.14)',
          fg: canonical === 'dusk' ? '#1b201e' : canonical === 'brown' ? '#271e18' : '#0a0c10',
        };
      }
      const deepAccent =
        baseHex && canonical !== 'sepia'
          ? adaptAccent(mixHex(baseHex, '#080b0e', 0.86), '#080b0e', 6.0)
          : adaptAccent('#2c2218', '#080b0e', 6.0);
      return {
        accent: deepAccent,
        deep: mixHex(deepAccent, '#000000', 0.25),
        soft: rgbaStr(deepAccent, 0.11),
        fg: pickFg(deepAccent),
      };
    }
    case 'terracotta':
    default:
      return buildAdaptive(isDark ? '#E08262' : '#CC5A36');
  }
}

export function resolveEffectiveDark(mode: NotesSurfaceMode, shadeIndex?: number): boolean {
  const canonical = canonicalizeNotesSurfaceMode(mode);
  if (canonical === 'system') {
    if (typeof window !== 'undefined' && window.matchMedia) {
      return window.matchMedia('(prefers-color-scheme: dark)').matches;
    }
    return false;
  }
  const info = getNotesSurfaceModeInfo(canonical);
  if (info) {
    const idx =
      typeof shadeIndex === 'number' && Number.isInteger(shadeIndex) && shadeIndex >= 0 && shadeIndex < info.shades.length
        ? shadeIndex
        : getStoredNotesShadeIndex(canonical);
    const hex = info.shades[idx]?.hex ?? info.shades[info.defaultShadeIndex].hex;
    return contrastRatio('#ffffff', hex) >= contrastRatio('#080b0e', hex);
  }
  return false;
}

export function resolveSurfaceBgColor(mode: NotesSurfaceMode, isDark: boolean, shadeIndex?: number): string {
  const canonical = canonicalizeNotesSurfaceMode(mode);
  if (canonical === 'system') {
    return isDark ? '#141413' : '#FAF9F5';
  }
  const info = getNotesSurfaceModeInfo(canonical);
  if (info) {
    const idx =
      typeof shadeIndex === 'number' && Number.isInteger(shadeIndex) && shadeIndex >= 0 && shadeIndex < info.shades.length
        ? shadeIndex
        : getStoredNotesShadeIndex(canonical);
    return info.shades[idx]?.hex ?? info.shades[info.defaultShadeIndex].hex;
  }
  return isDark ? '#141413' : '#FAF9F5';
}

const SN_INLINE_VARS = [
  '--sn-bg',
  '--sn-bg-canvas',
  '--sn-bg-bloom',
  '--sn-bg-edge',
  '--sn-surface',
  '--sn-surface-elevated',
  '--sn-mat-bg',
  '--sn-border',
  '--sn-border-strong',
  '--sn-glass-bg',
  '--sn-glass-bg-hover',
  '--sn-glass-strong',
  '--sn-glass-orb',
  '--sn-glass-border',
  '--sn-glass-border-strong',
  '--sn-glass-specular',
  '--sn-glass-sheen',
  '--sn-glass-shadow',
  '--sn-glass-shadow-sm',
  '--sn-ink',
  '--sn-muted',
  '--sn-subtle',
  '--sn-surface-soft',
  '--sn-surface-soft-hover',
  '--sn-active-bg',
  '--sn-active-ink',
  '--sn-backdrop',
  '--sn-paper-default',
];

let systemListener: ((e: MediaQueryListEvent) => void) | null = null;

export function setDocumentTopBarColor(hexColor: string, isDarkSurface: boolean): void {
  if (typeof document === 'undefined') return;
  const normalized = hexColor.trim();
  const root = document.documentElement;
  const body = document.body;
  root.style.backgroundColor = normalized;
  // The standalone status-bar scrim (.sn-statusbar-scrim in notes.css) fades this colour
  // behind the translucent clock, so it always matches the surface under it.
  root.style.setProperty('--sn-statusbar-bg', normalized);
  if (body) {
    body.style.backgroundColor = normalized;
  }
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute('content', normalized.toLowerCase());
  }
  // iPadOS saves the status-bar style when the app is added to the Home Screen. Keep it
  // translucent so the page (and whichever surface mode is active) paints behind the clock
  // instead of a fixed white or cream bar.
  const metaStatusBar = document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]');
  if (metaStatusBar && metaStatusBar.getAttribute('content') !== 'black-translucent') {
    metaStatusBar.setAttribute('content', 'black-translucent');
  }
  root.dataset.statusBarInk = isDarkSurface ? 'light' : 'dark';
  writeLocalSetting(NOTES_TOP_BAR_COLOR_KEY, normalized);
}

function applyResolvedVariables(
  mode: NotesSurfaceMode,
  preset: NotesThemePreset,
  fontMode: NotesFontMode,
  shadeIndex: number,
): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const body = document.body;

  const isDark = resolveEffectiveDark(mode, shadeIndex);
  const bgColor = resolveSurfaceBgColor(mode, isDark, shadeIndex);
  const tokens = computeNotesSurfaceTokens(bgColor);
  const accentVars = resolveNotesAccentVariables(preset, isDark, mode, bgColor, tokens.cardHex);

  root.setAttribute('data-appearance', isDark ? 'dark' : 'light');
  root.setAttribute('data-mode', isDark ? 'dark' : 'light');
  root.setAttribute('data-theme', preset);
  root.setAttribute('data-surface-mode', mode);
  root.setAttribute('data-font-mode', fontMode || 'sans');

  if (mode !== 'system') {
    root.setAttribute('data-shade-index', String(shadeIndex));
    root.style.setProperty('--sn-bg', tokens.baseHex);
    root.style.setProperty('--sn-bg-canvas', tokens.bgCanvas);
    root.style.setProperty('--sn-bg-bloom', tokens.bgBloom);
    root.style.setProperty('--sn-bg-edge', tokens.bgEdge);
    root.style.setProperty('--sn-surface', tokens.cardHex);
    root.style.setProperty('--sn-surface-elevated', tokens.elevatedHex);
    root.style.setProperty('--sn-mat-bg', tokens.matBg);
    root.style.setProperty('--sn-border', tokens.borderSubtle);
    root.style.setProperty('--sn-border-strong', tokens.borderStrong);
    root.style.setProperty('--sn-glass-bg', tokens.glassBg);
    root.style.setProperty('--sn-glass-bg-hover', tokens.glassBgHover);
    root.style.setProperty('--sn-glass-strong', tokens.glassStrong);
    root.style.setProperty('--sn-glass-orb', tokens.glassOrb);
    root.style.setProperty('--sn-glass-border', tokens.borderSubtle);
    root.style.setProperty('--sn-glass-border-strong', tokens.borderStrong);
    root.style.setProperty('--sn-glass-specular', tokens.glassSpecular);
    root.style.setProperty('--sn-glass-sheen', tokens.glassSheen);
    root.style.setProperty('--sn-glass-shadow', tokens.glassShadow);
    root.style.setProperty('--sn-glass-shadow-sm', tokens.glassShadowSm);
    root.style.setProperty('--sn-ink', tokens.textPrimary);
    root.style.setProperty('--sn-muted', tokens.textSecondary);
    root.style.setProperty('--sn-subtle', tokens.textTertiary);
    root.style.setProperty('--sn-surface-soft', tokens.surfaceSoft);
    root.style.setProperty('--sn-surface-soft-hover', tokens.surfaceSoftHover);
    root.style.setProperty('--sn-active-bg', tokens.textPrimary);
    const activeInk =
      contrastRatio('#ffffff', tokens.textPrimary) >= contrastRatio(tokens.baseHex, tokens.textPrimary)
        ? '#ffffff'
        : tokens.baseHex;
    root.style.setProperty('--sn-active-ink', activeInk);
    root.style.setProperty('--sn-backdrop', tokens.backdrop);
    root.style.setProperty('--sn-paper-default', tokens.paperDefault);
  } else {
    root.removeAttribute('data-shade-index');
    for (const v of SN_INLINE_VARS) {
      root.style.removeProperty(v);
    }
  }

  root.style.setProperty('--sn-accent', accentVars.accent);
  root.style.setProperty('--sn-accent-deep', accentVars.deep);
  root.style.setProperty('--sn-accent-soft', accentVars.soft);
  root.style.setProperty('--sn-accent-fg', accentVars.fg);

  if (fontMode === 'default') {
    root.style.setProperty('--font-ui', 'var(--font-serif)');
    root.style.setProperty('--font-card', 'var(--font-serif)');
  } else if (fontMode === 'mono') {
    root.style.setProperty('--font-ui', 'var(--font-mono)');
    root.style.setProperty('--font-card', 'var(--font-mono)');
  } else if (fontMode === 'brutalist-mono') {
    root.style.setProperty('--font-ui', 'var(--font-brutalist-mono)');
    root.style.setProperty('--font-card', 'var(--font-brutalist-mono)');
  } else {
    root.style.setProperty('--font-ui', 'var(--font-sans)');
    root.style.setProperty('--font-card', 'var(--font-serif)');
  }

  root.classList.toggle('dark', isDark);
  body?.classList.toggle('dark', isDark);
  root.style.colorScheme = isDark ? 'dark' : 'light';
  if (body) {
    body.style.colorScheme = isDark ? 'dark' : 'light';
  }
  setDocumentTopBarColor(bgColor.toLowerCase(), isDark);
}

export function applyNotesTheme(
  mode: NotesSurfaceMode,
  preset: NotesThemePreset,
  fontMode: NotesFontMode = 'sans',
  shadeIndex?: number,
): void {
  const canonical = canonicalizeNotesSurfaceMode(mode);
  const resolvedShade =
    typeof shadeIndex === 'number' && canonical !== 'system'
      ? setStoredNotesShadeIndex(canonical, shadeIndex)
      : canonical !== 'system'
        ? getStoredNotesShadeIndex(canonical)
        : 0;

  applyResolvedVariables(canonical, preset, fontMode, resolvedShade);

  const isDark = resolveEffectiveDark(canonical, resolvedShade);
  writeLocalSetting(NOTES_THEME_MODE_KEY, canonical);
  writeLocalSetting(NOTES_THEME_PRESET_KEY, preset);
  writeLocalSetting(NOTES_FONT_MODE_KEY, fontMode);
  writeLocalSetting(LEGACY_APPEARANCE_KEY, isDark ? 'dark' : 'light');

  if (typeof window !== 'undefined' && window.matchMedia) {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    if (systemListener) {
      mq.removeEventListener('change', systemListener);
      systemListener = null;
    }
    if (canonical === 'system') {
      systemListener = () => {
        applyResolvedVariables('system', preset, fontMode, 0);
      };
      mq.addEventListener('change', systemListener);
    }
  }
}

export function applyStoredNotesTheme(): void {
  const { mode, preset, fontMode, shadeIndex } = getStoredNotesTheme();
  applyNotesTheme(mode, preset, fontMode, shadeIndex);
}
