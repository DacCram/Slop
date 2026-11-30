import { readSetting, writeSetting } from './repo';

export type ThemeMode =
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
  | 'oled'
  | 'light'
  | 'apricot';

export type CanonicalSurfaceMode =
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

export type ThemePreset = 'editorial' | 'indigo' | 'cyan' | 'emerald' | 'apricot' | 'amber' | 'rose' | 'monochrome';
export type FontMode = 'default' | 'sans' | 'mono' | 'brutalist-mono' | 'apple' | 'garamond';

export interface SurfaceShadeStop {
  hex: string;
  label: string;
}

export interface SurfaceModeInfo {
  id: Exclude<CanonicalSurfaceMode, 'system'>;
  label: string;
  desc: string;
  defaultShadeIndex: number;
  shades: SurfaceShadeStop[];
}

export const SURFACE_MODES: SurfaceModeInfo[] = [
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

export interface ThemePresetInfo {
  id: ThemePreset;
  name: string;
  tagline: string;
  accentColor: string;
  swatchBgDark: string;
  swatchBgLight: string;
}

export const THEME_PRESETS: ThemePresetInfo[] = [
  {
    id: 'editorial',
    name: 'Liquid Glass',
    tagline: 'Pure refractive white & obsidian',
    accentColor: '#f3f4f2',
    swatchBgDark: '#14161b',
    swatchBgLight: '#f6f4ef',
  },
  {
    id: 'emerald',
    name: 'Botanical Sage',
    tagline: 'Emerald focus & forest mint',
    accentColor: '#10b981',
    swatchBgDark: '#060a08',
    swatchBgLight: '#f0fdf4',
  },
  {
    id: 'indigo',
    name: 'Linear Indigo',
    tagline: 'Precision electric slate',
    accentColor: '#6366f1',
    swatchBgDark: '#09090b',
    swatchBgLight: '#f8fafc',
  },
  {
    id: 'cyan',
    name: 'Raycast Cyber',
    tagline: 'Vivid electric sky & noir',
    accentColor: '#0ea5e9',
    swatchBgDark: '#06090e',
    swatchBgLight: '#f0f9ff',
  },
  {
    id: 'apricot',
    name: 'Apricot',
    tagline: 'Warm terracotta & apricot',
    accentColor: '#dec1b1',
    swatchBgDark: '#271e18',
    swatchBgLight: '#faf5f0',
  },
  {
    id: 'rose',
    name: 'Crimson Ruby',
    tagline: 'Bold rose & velvet',
    accentColor: '#f43f5e',
    swatchBgDark: '#0f090b',
    swatchBgLight: '#fff1f2',
  },
  {
    id: 'monochrome',
    name: 'Brutalist Mono',
    tagline: 'High-contrast stark noir',
    accentColor: '#ffffff',
    swatchBgDark: '#000000',
    swatchBgLight: '#ffffff',
  },
];

export const THEME_MODE_KEY = 'recall.theme.mode';
export const THEME_PRESET_KEY = 'recall.theme.preset';
export const THEME_SHADE_KEY = 'recall.theme.shade';
export const FONT_MODE_KEY = 'recall.theme.fontMode';
export const LEGACY_THEME_KEY = 'recall.theme';

const ALL_CANONICAL_SURFACE_IDS = new Set<string>(SURFACE_MODES.map((m) => m.id));

export function canonicalizeThemeMode(mode: ThemeMode | string | null | undefined): CanonicalSurfaceMode {
  if (mode === 'light') return 'sepia';
  if (mode === 'apricot') return 'brown';
  if (mode && ALL_CANONICAL_SURFACE_IDS.has(mode)) {
    return mode as CanonicalSurfaceMode;
  }
  return 'system';
}

export function getSurfaceModeInfo(mode: ThemeMode): SurfaceModeInfo | null {
  const canonical = canonicalizeThemeMode(mode);
  return SURFACE_MODES.find((m) => m.id === canonical) ?? null;
}

export function getStoredShadeMap(): Record<string, number> {
  const raw = readSetting(THEME_SHADE_KEY);
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') return parsed as Record<string, number>;
  } catch {
    const num = Number(raw);
    if (Number.isInteger(num) && num >= 0) {
      return { __legacy: num };
    }
  }
  return {};
}

export function getStoredShadeIndex(mode: ThemeMode): number {
  const info = getSurfaceModeInfo(mode);
  if (!info) return 0;
  const map = getStoredShadeMap();
  const saved = map[info.id];
  if (typeof saved === 'number' && Number.isInteger(saved) && saved >= 0 && saved < info.shades.length) {
    return saved;
  }
  return info.defaultShadeIndex;
}

export function setStoredShadeIndex(mode: ThemeMode, shadeIndex: number): number {
  const info = getSurfaceModeInfo(mode);
  if (!info) return 0;
  const clamped = Math.max(0, Math.min(info.shades.length - 1, Math.round(shadeIndex)));
  const map = getStoredShadeMap();
  map[info.id] = clamped;
  writeSetting(THEME_SHADE_KEY, JSON.stringify(map));
  return clamped;
}

export function getStoredTheme(): {
  mode: ThemeMode;
  preset: ThemePreset;
  fontMode: FontMode;
  shadeIndex: number;
} {
  let mode: ThemeMode = 'system';
  const savedMode = readSetting(THEME_MODE_KEY) || readSetting(LEGACY_THEME_KEY);
  if (savedMode) {
    const canonical = canonicalizeThemeMode(savedMode);
    if (canonical !== 'system' || savedMode === 'system') {
      mode = canonical;
    }
  }

  let preset: ThemePreset = 'editorial';
  const savedPreset = readSetting(THEME_PRESET_KEY) as ThemePreset;
  if (savedPreset === 'amber') {
    preset = 'apricot';
  } else if (THEME_PRESETS.some((p) => p.id === savedPreset)) {
    preset = savedPreset;
  }

  let fontMode: FontMode = 'sans';
  const savedFontMode = readSetting(FONT_MODE_KEY) as FontMode;
  if (
    savedFontMode === 'brutalist-mono' ||
    savedFontMode === 'apple' ||
    savedFontMode === 'garamond' ||
    savedFontMode === 'sans' ||
    savedFontMode === 'mono' ||
    savedFontMode === 'default'
  ) {
    fontMode = savedFontMode;
  }

  const shadeIndex = getStoredShadeIndex(mode);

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

export interface ComputedSurfaceTokens {
  baseHex: string;
  isDark: boolean;
  cardHex: string;
  elevatedHex: string;
  subtleHex: string;
  insetCss: string;
  glassCss: string;
  glassBorderCss: string;
  textPrimary: string;
  textSecondary: string;
  textTertiary: string;
  borderSubtle: string;
  borderStrong: string;
  panelGradient: string;
  panelGradientHover: string;
  panelBorder: string;
  panelBorderTop: string;
  panelBorderLeft: string;
  panelShadow: string;
  panelShadowHover: string;
  stateNew: string;
  stateNewSubtle: string;
  stateLearning: string;
  stateLearningSubtle: string;
  stateReview: string;
  stateReviewSubtle: string;
}

export function computeSurfaceTokens(baseHex: string): ComputedSurfaceTokens {
  const darkAnchor = '#080b0e';
  const lightAnchor = '#ffffff';
  // Flip dark/light based on which pure ink yields superior contrast
  const whiteContrast = contrastRatio(lightAnchor, baseHex);
  const blackContrast = contrastRatio(darkAnchor, baseHex);
  const isDark = whiteContrast >= blackContrast;
  const baseLum = relativeLuminance(baseHex);

  const computeStateSubtle = (stateHex: string, cardHex: string, elevatedHex: string) => {
    const previewOnBase = mixHex(baseHex, stateHex, 0.16);
    const previewOnCard = mixHex(cardHex, stateHex, 0.16);
    if (
      contrastRatio(stateHex, previewOnBase) >= 4.5 &&
      contrastRatio(stateHex, previewOnCard) >= 4.5
    ) {
      return rgbaStr(stateHex, 0.16);
    }
    return isDark
      ? ensureMinimumContrast(mixHex(cardHex, '#000000', 0.22), '#000000', [stateHex], 4.5)
      : ensureMinimumContrast(mixHex(elevatedHex, stateHex, 0.12), '#ffffff', [stateHex], 4.5);
  };

  if (isDark) {
    // Adaptive lift steps preserve monotonic depth (base < card < elevated < subtle) without blowing past contrast budget on mid-dark stops
    const stepCard =
      baseHex.toLowerCase() === '#000000'
        ? 0.065
        : baseLum > 0.14
          ? 0.012
          : baseLum > 0.10
            ? 0.025
            : baseLum > 0.05
              ? 0.045
              : 0.075;
    const stepElev = baseLum > 0.14 ? 0.012 : baseLum > 0.10 ? 0.022 : baseLum > 0.05 ? 0.038 : 0.055;
    const stepSubtle = baseLum > 0.14 ? 0.012 : baseLum > 0.10 ? 0.022 : baseLum > 0.05 ? 0.035 : 0.045;

    const cardHex = mixHex(baseHex, '#ffffff', stepCard);
    const elevatedHex = mixHex(cardHex, '#ffffff', stepElev);
    const subtleHex = mixHex(elevatedHex, '#ffffff', stepSubtle);

    const cardTop = mixHex(cardHex, '#ffffff', 0.02);
    const cardBot = mixHex(cardHex, '#000000', 0.06);
    const hoverTop = mixHex(elevatedHex, '#ffffff', 0.03);
    // Effective top-left rendered panel color over baseHex (94% cardTop + 3.5% subtle specular wash)
    const effectivePanelTop = mixHex(mixHex(baseHex, cardTop, 0.94), '#ffffff', 0.035);

    const textPrimary = ensureMinimumContrast(
      mixHex(baseHex, '#ffffff', 0.96),
      '#ffffff',
      [baseHex, cardHex, elevatedHex, subtleHex, effectivePanelTop],
      5.2,
    );
    let textSecondary = ensureMinimumContrast(
      mixHex(baseHex, '#ffffff', 0.8),
      '#ffffff',
      [baseHex, cardHex, elevatedHex, subtleHex],
      4.75,
    );
    textSecondary = ensureMinimumContrast(textSecondary, '#ffffff', [effectivePanelTop], 4.5);

    let textTertiary = ensureMinimumContrast(
      mixHex(baseHex, '#ffffff', 0.64),
      '#ffffff',
      [baseHex, cardHex],
      4.5,
    );
    textTertiary = ensureMinimumContrast(textTertiary, '#ffffff', [elevatedHex, subtleHex], 4.35);
    textTertiary = ensureMinimumContrast(textTertiary, '#ffffff', [effectivePanelTop], 4.2);

    const stateNew = ensureMinimumContrast('#7cc4fa', '#ffffff', [baseHex, cardHex], 4.5);
    const stateLearning = ensureMinimumContrast('#f4b956', '#ffffff', [baseHex, cardHex], 4.5);
    const stateReview = ensureMinimumContrast('#6ee7b7', '#ffffff', [baseHex, cardHex], 4.5);

    return {
      baseHex,
      isDark: true,
      cardHex,
      elevatedHex,
      subtleHex,
      insetCss: rgbaStr(mixHex(baseHex, '#000000', 0.35), 0.56),
      glassCss: rgbaStr(cardHex, 0.96),
      glassBorderCss: 'rgba(255, 255, 255, 0.16)',
      textPrimary,
      textSecondary,
      textTertiary,
      borderSubtle: 'rgba(255, 255, 255, 0.15)',
      borderStrong: 'rgba(255, 255, 255, 0.25)',
      panelGradient: `linear-gradient(135deg, rgba(255, 255, 255, 0.13) 0%, rgba(255, 255, 255, 0.035) 42%, rgba(255, 255, 255, 0) 78%), linear-gradient(165deg, ${rgbaStr(cardTop, 0.64)} 0%, ${rgbaStr(cardHex, 0.72)} 55%, ${rgbaStr(cardBot, 0.82)} 100%)`,
      panelGradientHover: `linear-gradient(135deg, rgba(255, 255, 255, 0.18) 0%, rgba(255, 255, 255, 0.055) 45%, rgba(255, 255, 255, 0) 80%), linear-gradient(165deg, ${rgbaStr(hoverTop, 0.72)} 0%, ${rgbaStr(elevatedHex, 0.78)} 55%, ${rgbaStr(cardHex, 0.86)} 100%)`,
      panelBorder: 'rgba(255, 255, 255, 0.16)',
      panelBorderTop: 'rgba(255, 255, 255, 0.34)',
      panelBorderLeft: 'rgba(255, 255, 255, 0.24)',
      panelShadow: 'inset 0 1px 0 0 rgba(255, 255, 255, 0.26), inset 1px 0 0 0 rgba(255, 255, 255, 0.12), inset 0 0 28px rgba(255, 255, 255, 0.035), 0 14px 36px -8px rgba(0, 0, 0, 0.52)',
      panelShadowHover:
        'inset 0 1px 0 0 rgba(255, 255, 255, 0.36), inset 1px 0 0 0 rgba(255, 255, 255, 0.18), inset 0 0 32px rgba(255, 255, 255, 0.06), 0 18px 42px -8px rgba(0, 0, 0, 0.62)',
      stateNew,
      stateNewSubtle: computeStateSubtle(stateNew, cardHex, elevatedHex),
      stateLearning,
      stateLearningSubtle: computeStateSubtle(stateLearning, cardHex, elevatedHex),
      stateReview,
      stateReviewSubtle: computeStateSubtle(stateReview, cardHex, elevatedHex),
    };
  }

  // Light / pastel / luminous stop: lift cards clean toward white & lock dark high-contrast ink
  const cardHex = baseLum >= 0.72 ? mixHex(baseHex, '#ffffff', 0.56) : mixHex(baseHex, '#ffffff', 0.44);
  const elevatedHex = mixHex(baseHex, '#ffffff', 0.68);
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

  const stateNew = ensureMinimumContrast('#0c4a6e', '#080b0e', [baseHex, cardHex], 4.5);
  const stateLearning = ensureMinimumContrast('#7c2d12', '#080b0e', [baseHex, cardHex], 4.5);
  const stateReview = ensureMinimumContrast('#065f46', '#080b0e', [baseHex, cardHex], 4.5);

  const borderTint = rgbaStr(mixHex(baseHex, '#000000', 0.65), 0.16);
  const cardTop = mixHex(cardHex, '#ffffff', 0.35);
  const cardBot = mixHex(cardHex, baseHex, 0.2);

  return {
    baseHex,
    isDark: false,
    cardHex,
    elevatedHex,
    subtleHex,
    insetCss: rgbaStr(mixHex(baseHex, '#000000', 0.55), 0.075),
    glassCss: rgbaStr(cardHex, 0.96),
    glassBorderCss: borderTint,
    textPrimary,
    textSecondary,
    textTertiary,
    borderSubtle: borderTint,
    borderStrong: rgbaStr(mixHex(baseHex, '#000000', 0.65), 0.24),
    panelGradient: `linear-gradient(135deg, rgba(255, 255, 255, 0.65) 0%, rgba(255, 255, 255, 0.16) 48%, rgba(255, 255, 255, 0) 100%), linear-gradient(180deg, ${rgbaStr(cardTop, 0.99)} 0%, ${cardBot} 100%)`,
    panelGradientHover: `linear-gradient(135deg, rgba(255, 255, 255, 0.75) 0%, rgba(255, 255, 255, 0.22) 48%, rgba(255, 255, 255, 0) 100%), linear-gradient(180deg, #ffffff 0%, ${cardHex} 100%)`,
    panelBorder: borderTint,
    panelBorderTop: 'rgba(255, 255, 255, 0.92)',
    panelBorderLeft: 'rgba(255, 255, 255, 0.75)',
    panelShadow: 'inset 0 1px 0 0 rgba(255, 255, 255, 0.90), 0 8px 22px -6px rgba(15, 23, 42, 0.10)',
    panelShadowHover:
      'inset 0 1px 0 0 rgba(255, 255, 255, 0.96), inset 0 0 24px rgba(255, 255, 255, 0.40), 0 12px 30px -6px rgba(15, 23, 42, 0.14)',
    stateNew,
    stateNewSubtle: computeStateSubtle(stateNew, cardHex, elevatedHex),
    stateLearning,
    stateLearningSubtle: computeStateSubtle(stateLearning, cardHex, elevatedHex),
    stateReview,
    stateReviewSubtle: computeStateSubtle(stateReview, cardHex, elevatedHex),
  };
}

let systemMediaListener: ((e: MediaQueryListEvent) => void) | null = null;

export function resolveEffectiveDark(mode: ThemeMode, shadeIndex?: number): boolean {
  const canonical = canonicalizeThemeMode(mode);
  if (canonical === 'system') {
    if (typeof window !== 'undefined' && window.matchMedia) {
      return window.matchMedia('(prefers-color-scheme: dark)').matches;
    }
    return true;
  }
  const info = getSurfaceModeInfo(canonical);
  if (info) {
    const idx =
      typeof shadeIndex === 'number' && Number.isInteger(shadeIndex) && shadeIndex >= 0 && shadeIndex < info.shades.length
        ? shadeIndex
        : getStoredShadeIndex(canonical);
    const hex = info.shades[idx]?.hex ?? info.shades[info.defaultShadeIndex].hex;
    return contrastRatio('#ffffff', hex) >= contrastRatio('#080b0e', hex);
  }
  return true;
}

export function resolveSurfaceBgColor(mode: ThemeMode, isDark: boolean, shadeIndex?: number): string {
  const canonical = canonicalizeThemeMode(mode);
  if (canonical === 'system') {
    return isDark ? '#11151e' : '#efe8d8';
  }
  const info = getSurfaceModeInfo(canonical);
  if (info) {
    const idx =
      typeof shadeIndex === 'number' && Number.isInteger(shadeIndex) && shadeIndex >= 0 && shadeIndex < info.shades.length
        ? shadeIndex
        : getStoredShadeIndex(canonical);
    return info.shades[idx]?.hex ?? info.shades[info.defaultShadeIndex].hex;
  }
  return isDark ? '#11151e' : '#efe8d8';
}

export function updateThemeColorMeta(isDark: boolean, mode?: ThemeMode, shadeIndex?: number): void {
  if (typeof document === 'undefined') return;
  const metas = document.querySelectorAll('meta[name="theme-color"]');
  const color = resolveSurfaceBgColor(mode || (isDark ? 'dark' : 'light'), isDark, shadeIndex).toLowerCase();
  if (metas.length > 0) {
    metas.forEach((m) => m.setAttribute('content', color));
  } else {
    const newMeta = document.createElement('meta');
    newMeta.name = 'theme-color';
    newMeta.content = color;
    document.head.appendChild(newMeta);
  }
}

export function updateDynamicFavicon(
  bgHex: string,
  elevatedHex: string,
  accentHex: string,
  accentFgHex: string,
): void {
  if (typeof document === 'undefined' || !document.head) return;
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" width="32" height="32" fill="none">` +
    `<rect width="32" height="32" rx="7" fill="${bgHex}"/>` +
    `<rect x="0.5" y="0.5" width="31" height="31" rx="6.5" stroke="${accentHex}" stroke-opacity="0.18"/>` +
    `<g transform="rotate(-9 13 17)">` +
    `<rect x="5" y="7" width="16" height="20" rx="5" fill="${elevatedHex}"/>` +
    `<rect x="5" y="7" width="16" height="20" rx="5" fill="${accentHex}" fill-opacity="0.28" stroke="${accentHex}" stroke-opacity="0.35" stroke-width="1"/>` +
    `</g>` +
    `<g transform="rotate(7 19 15)">` +
    `<rect x="11" y="6.2" width="16" height="20" rx="5" fill="#000000" fill-opacity="0.24"/>` +
    `<rect x="11" y="5" width="16" height="20" rx="5" fill="${accentHex}"/>` +
    `<line x1="14.2" y1="9.5" x2="23.8" y2="9.5" stroke="${accentFgHex}" stroke-opacity="0.92" stroke-width="1.35" stroke-linecap="round"/>` +
    `<line x1="14.2" y1="13" x2="22.6" y2="13" stroke="${accentFgHex}" stroke-opacity="0.62" stroke-width="1.2" stroke-linecap="round"/>` +
    `<line x1="14.2" y1="16" x2="19.8" y2="16" stroke="${accentFgHex}" stroke-opacity="0.36" stroke-width="1.1" stroke-linecap="round"/>` +
    `<path d="M22.2 18.2 L22.85 19.75 L24.4 20.4 L22.85 21.05 L22.2 22.6 L21.55 21.05 L20.0 20.4 L21.55 19.75 Z" fill="${accentFgHex}" fill-opacity="0.92"/>` +
    `</g></svg>`;
  const href = `data:image/svg+xml,${encodeURIComponent(svg)}`;
  let link = document.querySelector('link[rel="icon"][type="image/svg+xml"]') as HTMLLinkElement | null;
  if (!link) {
    link = document.createElement('link');
    link.rel = 'icon';
    link.type = 'image/svg+xml';
    document.head.appendChild(link);
  }
  link.href = href;
}

export function resolveAccentVariables(
  preset: ThemePreset,
  isDark: boolean,
  mode: ThemeMode,
  baseHex?: string,
  cardHex?: string,
): {
  accent: string;
  hover: string;
  subtle: string;
  glow: string;
  fg: string;
} {
  const canonical = canonicalizeThemeMode(mode);
  const bgs = baseHex ? (cardHex ? [baseHex, cardHex] : [baseHex]) : [];
  const adaptAccent = (preferred: string, target: string, minRatio = 4.5) =>
    bgs.length > 0 ? ensureMinimumContrast(preferred, target, bgs, minRatio) : preferred;
  const pickFg = (accentHex: string, preferredDark = '#0d1117') =>
    contrastRatio('#ffffff', accentHex) >= contrastRatio(preferredDark, accentHex) ? '#ffffff' : preferredDark;

  const buildAdaptive = (preferred: string, preferredDarkFg = '#0d1117') => {
    const accent = adaptAccent(preferred, isDark ? '#ffffff' : '#0b0e14', 4.5);
    const hover = isDark ? mixHex(accent, '#ffffff', 0.14) : mixHex(accent, '#000000', 0.18);
    return {
      accent,
      hover,
      subtle: rgbaStr(accent, isDark ? 0.16 : 0.13),
      glow: rgbaStr(accent, isDark ? 0.34 : 0.28),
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
    case 'amber':
      if (isDark && canonical === 'brown') {
        return {
          accent: '#dec1b1',
          hover: '#ebd2c4',
          subtle: 'rgba(222, 193, 177, 0.18)',
          glow: 'rgba(222, 193, 177, 0.35)',
          fg: '#271e18',
        };
      }
      return buildAdaptive(isDark ? '#f59e0b' : '#9a431f');
    case 'rose':
      return buildAdaptive(isDark ? '#fb7185' : '#be123c');
    case 'monochrome':
      return buildAdaptive(isDark ? '#e4e4e7' : '#18181b', '#0a0c10');
    case 'editorial':
    default: {
      if (isDark) {
        return {
          accent: canonical === 'dusk' ? '#f3f4f2' : '#ffffff',
          hover: canonical === 'dusk' ? '#ffffff' : '#f5ece5',
          subtle: 'rgba(255, 255, 255, 0.14)',
          glow: 'rgba(255, 255, 255, 0.28)',
          fg: canonical === 'dusk' ? '#1b201e' : canonical === 'brown' ? '#271e18' : '#0a0c10',
        };
      }
      const deepAccent =
        baseHex && canonical !== 'sepia'
          ? adaptAccent(mixHex(baseHex, '#080b0e', 0.86), '#080b0e', 6.0)
          : adaptAccent('#2c2218', '#080b0e', 6.0);
      return {
        accent: deepAccent,
        hover: mixHex(deepAccent, '#000000', 0.25),
        subtle: rgbaStr(deepAccent, 0.1),
        glow: rgbaStr(deepAccent, 0.2),
        fg: pickFg(deepAccent),
      };
    }
  }
}

const SURFACE_INLINE_VARS = [
  '--surface-base',
  '--bg-base',
  '--surface-card',
  '--surface-elevated',
  '--surface-subtle',
  '--surface-inset',
  '--surface-glass',
  '--surface-glass-border',
  '--text-primary',
  '--text-secondary',
  '--text-tertiary',
  '--text-muted',
  '--border-subtle',
  '--border-strong',
  '--bg-app',
  '--bg-surface',
  '--bg-surface-hover',
  '--bg-sidebar',
  '--surface-panel-gradient',
  '--surface-panel-gradient-hover',
  '--surface-panel-border',
  '--surface-panel-border-top',
  '--surface-panel-border-left',
  '--surface-panel-shadow',
  '--surface-panel-shadow-hover',
  '--state-new',
  '--state-new-subtle',
  '--state-learning',
  '--state-learning-subtle',
  '--state-review',
  '--state-review-subtle',
];

export function applyTheme(
  mode: ThemeMode,
  preset: ThemePreset,
  fontMode: FontMode = 'sans',
  shadeIndex?: number,
): void {
  if (typeof document === 'undefined') return;

  const root = document.documentElement;
  const canonical = canonicalizeThemeMode(mode);
  const resolvedShade =
    typeof shadeIndex === 'number' && canonical !== 'system'
      ? setStoredShadeIndex(canonical, shadeIndex)
      : canonical !== 'system'
        ? getStoredShadeIndex(canonical)
        : 0;

  const isDark = resolveEffectiveDark(canonical, resolvedShade);
  const bgColor = resolveSurfaceBgColor(canonical, isDark, resolvedShade);

  // Set data-mode ('dark' or 'light' for CSS selectors and test assertions)
  root.setAttribute('data-mode', isDark ? 'dark' : 'light');
  root.setAttribute('data-theme', preset);
  root.setAttribute('data-theme-setting', canonical);

  let accentCardHex: string | undefined;
  let elevatedSurfaceHex: string;
  if (canonical !== 'system') {
    if (canonical !== 'dark') {
      root.setAttribute('data-tone', canonical);
    } else {
      root.removeAttribute('data-tone');
    }
    root.setAttribute('data-shade-index', String(resolvedShade));
    const tokens = computeSurfaceTokens(bgColor);
    accentCardHex = tokens.cardHex;
    elevatedSurfaceHex = tokens.elevatedHex;
    root.style.setProperty('--surface-base', tokens.baseHex);
    root.style.setProperty('--bg-base', tokens.baseHex);
    root.style.setProperty('--surface-card', tokens.cardHex);
    root.style.setProperty('--surface-elevated', tokens.elevatedHex);
    root.style.setProperty('--surface-subtle', tokens.subtleHex);
    root.style.setProperty('--surface-inset', tokens.insetCss);
    root.style.setProperty('--surface-glass', tokens.glassCss);
    root.style.setProperty('--surface-glass-border', tokens.glassBorderCss);
    root.style.setProperty('--text-primary', tokens.textPrimary);
    root.style.setProperty('--text-secondary', tokens.textSecondary);
    root.style.setProperty('--text-tertiary', tokens.textTertiary);
    root.style.setProperty('--text-muted', tokens.textSecondary);
    root.style.setProperty('--border-subtle', tokens.borderSubtle);
    root.style.setProperty('--border-strong', tokens.borderStrong);
    root.style.setProperty('--bg-app', tokens.baseHex);
    root.style.setProperty('--bg-surface', tokens.cardHex);
    root.style.setProperty('--bg-surface-hover', tokens.elevatedHex);
    root.style.setProperty('--bg-sidebar', tokens.baseHex);
    root.style.setProperty('--surface-panel-gradient', tokens.panelGradient);
    root.style.setProperty('--surface-panel-gradient-hover', tokens.panelGradientHover);
    root.style.setProperty('--surface-panel-border', tokens.panelBorder);
    root.style.setProperty('--surface-panel-border-top', tokens.panelBorderTop);
    root.style.setProperty('--surface-panel-border-left', tokens.panelBorderLeft);
    root.style.setProperty('--surface-panel-shadow', tokens.panelShadow);
    root.style.setProperty('--surface-panel-shadow-hover', tokens.panelShadowHover);
    root.style.setProperty('--state-new', tokens.stateNew);
    root.style.setProperty('--state-new-subtle', tokens.stateNewSubtle);
    root.style.setProperty('--state-learning', tokens.stateLearning);
    root.style.setProperty('--state-learning-subtle', tokens.stateLearningSubtle);
    root.style.setProperty('--state-review', tokens.stateReview);
    root.style.setProperty('--state-review-subtle', tokens.stateReviewSubtle);
  } else {
    root.removeAttribute('data-tone');
    root.removeAttribute('data-shade-index');
    for (const v of SURFACE_INLINE_VARS) {
      root.style.removeProperty(v);
    }
    const sysTokens = computeSurfaceTokens(bgColor);
    accentCardHex = sysTokens.cardHex;
    elevatedSurfaceHex = sysTokens.elevatedHex;
  }

  // Apply accent variables directly on root.style so they override any surface specificity
  const accentVars = resolveAccentVariables(preset, isDark, canonical, bgColor, accentCardHex);
  root.style.setProperty('--accent', accentVars.accent);
  root.style.setProperty('--accent-primary', accentVars.accent);
  root.style.setProperty('--accent-hover', accentVars.hover);
  root.style.setProperty('--accent-subtle', accentVars.subtle);
  root.style.setProperty('--accent-glow', accentVars.glow);
  root.style.setProperty('--accent-foreground', accentVars.fg);
  root.style.setProperty('--accent-fg', accentVars.fg);
  root.style.setProperty('--on-accent', accentVars.fg);

  // Set color-scheme and background colors directly to kill white bars on iOS Safari
  root.style.colorScheme = isDark ? 'dark' : 'light';
  root.style.backgroundColor = bgColor;
  if (document.body) {
    document.body.style.backgroundColor = bgColor;
    document.body.style.colorScheme = isDark ? 'dark' : 'light';
  }

  // Toggle standard Tailwind dark / sepia variants dynamically based on chosen shade luminance
  root.classList.toggle('dark', isDark);
  root.classList.toggle('theme-sepia', !isDark);

  // Synchronize <meta name="theme-color"> and live browser favicon for active theme
  updateThemeColorMeta(isDark, canonical, resolvedShade);
  updateDynamicFavicon(bgColor, elevatedSurfaceHex, accentVars.accent, accentVars.fg);

  // Set dataset.standalone if running as installed standalone PWA
  if (typeof window !== 'undefined') {
    const isStandalone =
      (window.navigator &&
        'standalone' in window.navigator &&
        (window.navigator as unknown as { standalone?: boolean }).standalone === true) ||
      (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches);
    if (isStandalone) {
      root.dataset.standalone = 'true';
    }
  }

  // Font mode attribute and direct CSS variable binding
  root.setAttribute('data-font-mode', fontMode || 'sans');
  if (fontMode === 'default') {
    root.style.setProperty('--font-card', 'var(--font-serif)');
    root.style.setProperty('--font-ui', 'var(--font-serif)');
  } else if (fontMode === 'mono') {
    root.style.setProperty('--font-card', 'var(--font-mono)');
    root.style.setProperty('--font-ui', 'var(--font-mono)');
  } else if (fontMode === 'brutalist-mono') {
    root.style.setProperty('--font-card', 'var(--font-brutalist-mono)');
    root.style.setProperty('--font-ui', 'var(--font-brutalist-mono)');
  } else if (fontMode === 'apple') {
    root.style.setProperty('--font-card', 'var(--font-apple)');
    root.style.setProperty('--font-ui', 'var(--font-apple)');
  } else if (fontMode === 'garamond') {
    root.style.setProperty('--font-card', 'var(--font-garamond)');
    root.style.setProperty('--font-ui', 'var(--font-garamond)');
  } else {
    root.style.setProperty('--font-card', 'var(--font-sans)');
    root.style.setProperty('--font-ui', 'var(--font-sans)');
  }

  // Ensure density attribute is initialized on root
  const savedDensity = readSetting('recall.density');
  if (savedDensity === 'compact' || savedDensity === 'comfortable') {
    root.setAttribute('data-density', savedDensity);
  } else if (!root.getAttribute('data-density')) {
    root.setAttribute('data-density', 'comfortable');
  }

  // Persist to storage
  writeSetting(THEME_MODE_KEY, canonical);
  writeSetting(THEME_PRESET_KEY, preset);
  writeSetting(FONT_MODE_KEY, fontMode);
  writeSetting(LEGACY_THEME_KEY, isDark ? 'dark' : 'light');

  if (typeof window !== 'undefined') {
    try {
      window.dispatchEvent(new CustomEvent('recall:theme-change'));
    } catch {}
  }

  // React to OS changes when mode is 'system'
  if (typeof window !== 'undefined' && window.matchMedia) {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    if (systemMediaListener) {
      mq.removeEventListener('change', systemMediaListener);
      systemMediaListener = null;
    }
    if (canonical === 'system') {
      systemMediaListener = (e: MediaQueryListEvent) => {
        const darkNow = e.matches;
        root.setAttribute('data-mode', darkNow ? 'dark' : 'light');
        root.classList.toggle('dark', darkNow);
        root.classList.toggle('theme-sepia', !darkNow);
        updateThemeColorMeta(darkNow);
        const sysBg = resolveSurfaceBgColor('system', darkNow);
        const sysTokens = computeSurfaceTokens(sysBg);
        const sysAccent = resolveAccentVariables(preset, darkNow, 'system', sysBg, sysTokens.cardHex);
        updateDynamicFavicon(sysBg, sysTokens.elevatedHex, sysAccent.accent, sysAccent.fg);
      };
      mq.addEventListener('change', systemMediaListener);
    }
  }
}
