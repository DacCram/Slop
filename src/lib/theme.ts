import { readSetting, writeSetting } from './repo';

export type ThemeMode = 'system' | 'dark' | 'light';
export type ThemePreset = 'editorial' | 'indigo' | 'cyan' | 'emerald' | 'amber' | 'rose' | 'monochrome';
export type FontMode = 'default' | 'brutalist-mono';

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
    name: 'Warm Editorial',
    tagline: 'Terracotta & warm paper (Recommended)',
    accentColor: '#9c3f23',
    swatchBgDark: '#14161b',
    swatchBgLight: '#f6f4ef',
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
    id: 'emerald',
    name: 'Mint Matrix',
    tagline: 'Botanical focus & emerald',
    accentColor: '#10b981',
    swatchBgDark: '#060a08',
    swatchBgLight: '#f0fdf4',
  },
  {
    id: 'amber',
    name: 'Solar Warmth',
    tagline: 'Editorial amber & terracotta',
    accentColor: '#f59e0b',
    swatchBgDark: '#0c0a08',
    swatchBgLight: '#faf8f5',
  },
  {
    id: 'rose',
    name: 'Crimson Ruby',
    tagline: 'Bold monokai rose & velvet',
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
export const FONT_MODE_KEY = 'recall.theme.fontMode';
export const LEGACY_THEME_KEY = 'recall.theme';

export function getStoredTheme(): { mode: ThemeMode; preset: ThemePreset; fontMode: FontMode } {
  let mode: ThemeMode = 'system';
  const savedMode = readSetting(THEME_MODE_KEY) || readSetting(LEGACY_THEME_KEY);
  if (savedMode === 'light' || savedMode === 'dark' || savedMode === 'system') {
    mode = savedMode as ThemeMode;
  }

  let preset: ThemePreset = 'editorial';
  const savedPreset = readSetting(THEME_PRESET_KEY) as ThemePreset;
  if (THEME_PRESETS.some((p) => p.id === savedPreset)) {
    preset = savedPreset;
  }

  let fontMode: FontMode = 'default';
  const savedFontMode = readSetting(FONT_MODE_KEY) as FontMode;
  if (savedFontMode === 'brutalist-mono' || savedFontMode === 'default') {
    fontMode = savedFontMode;
  }

  return { mode, preset, fontMode };
}

let systemMediaListener: ((e: MediaQueryListEvent) => void) | null = null;

export function resolveEffectiveDark(mode: ThemeMode): boolean {
  if (mode === 'dark') return true;
  if (mode === 'light') return false;
  if (typeof window !== 'undefined' && window.matchMedia) {
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  }
  return true;
}

export function updateThemeColorMeta(isDark: boolean): void {
  if (typeof document === 'undefined') return;
  const metas = document.querySelectorAll('meta[name="theme-color"]');
  const color = isDark ? '#11151e' : '#f6f5f0';
  if (metas.length > 0) {
    metas.forEach((m) => m.setAttribute('content', color));
  } else {
    const newMeta = document.createElement('meta');
    newMeta.name = 'theme-color';
    newMeta.content = color;
    document.head.appendChild(newMeta);
  }
}

export function applyTheme(mode: ThemeMode, preset: ThemePreset, fontMode: FontMode = 'default'): void {
  if (typeof document === 'undefined') return;

  const root = document.documentElement;
  const isDark = resolveEffectiveDark(mode);
  const bgColor = isDark ? '#11151e' : '#f6f5f0';

  // Set data-mode ('dark' or 'light' for CSS selectors and test assertions)
  root.setAttribute('data-mode', isDark ? 'dark' : 'light');
  root.setAttribute('data-theme', preset);
  root.setAttribute('data-theme-setting', mode);

  // Set color-scheme and background colors directly to kill white bars on iOS Safari
  root.style.colorScheme = isDark ? 'dark' : 'light';
  root.style.backgroundColor = bgColor;
  if (document.body) {
    document.body.style.backgroundColor = bgColor;
    document.body.style.colorScheme = isDark ? 'dark' : 'light';
  }

  // Toggle standard Tailwind dark class
  root.classList.toggle('dark', isDark);

  // Synchronize <meta name="theme-color"> for iOS status bar & PWA chrome
  updateThemeColorMeta(isDark);

  // Set dataset.standalone if running as installed standalone PWA
  if (typeof window !== 'undefined') {
    const isStandalone =
      (window.navigator && ('standalone' in window.navigator) && (window.navigator as unknown as { standalone?: boolean }).standalone === true) ||
      (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches);
    if (isStandalone) {
      root.dataset.standalone = 'true';
    }
  }

  // Font mode attribute
  if (fontMode === 'brutalist-mono') {
    root.setAttribute('data-font-mode', 'brutalist-mono');
  } else {
    root.removeAttribute('data-font-mode');
  }

  // Persist to storage
  writeSetting(THEME_MODE_KEY, mode);
  writeSetting(THEME_PRESET_KEY, preset);
  writeSetting(FONT_MODE_KEY, fontMode);
  writeSetting(LEGACY_THEME_KEY, isDark ? 'dark' : 'light');

  // React to OS changes when mode is 'system'
  if (typeof window !== 'undefined' && window.matchMedia) {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    if (systemMediaListener) {
      mq.removeEventListener('change', systemMediaListener);
      systemMediaListener = null;
    }
    if (mode === 'system') {
      systemMediaListener = (e: MediaQueryListEvent) => {
        const darkNow = e.matches;
        root.setAttribute('data-mode', darkNow ? 'dark' : 'light');
        root.classList.toggle('dark', darkNow);
        updateThemeColorMeta(darkNow);
      };
      mq.addEventListener('change', systemMediaListener);
    }
  }
}
