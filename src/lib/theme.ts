import { readSetting, writeSetting } from './repo';

export type ThemeMode = 'dark' | 'light';
export type ThemePreset = 'indigo' | 'cyan' | 'emerald' | 'amber' | 'rose' | 'monochrome';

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
export const LEGACY_THEME_KEY = 'recall.theme';

export function getStoredTheme(): { mode: ThemeMode; preset: ThemePreset } {
  // Check stored mode
  let mode: ThemeMode = 'dark';
  const savedMode = readSetting(THEME_MODE_KEY) || readSetting(LEGACY_THEME_KEY);
  if (savedMode === 'light' || savedMode === 'dark') {
    mode = savedMode;
  } else if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: light)').matches) {
    mode = 'light';
  }

  // Check stored preset
  let preset: ThemePreset = 'indigo';
  const savedPreset = readSetting(THEME_PRESET_KEY) as ThemePreset;
  if (THEME_PRESETS.some((p) => p.id === savedPreset)) {
    preset = savedPreset;
  }

  return { mode, preset };
}

export function applyTheme(mode: ThemeMode, preset: ThemePreset): void {
  if (typeof document === 'undefined') return;

  const root = document.documentElement;

  // Set data-mode and data-theme attributes as requested
  root.setAttribute('data-mode', mode);
  root.setAttribute('data-theme', preset);

  // Toggle standard Tailwind dark class
  root.classList.toggle('dark', mode === 'dark');

  // Persist to storage
  writeSetting(THEME_MODE_KEY, mode);
  writeSetting(THEME_PRESET_KEY, preset);
  writeSetting(LEGACY_THEME_KEY, mode); // Keep legacy key in sync
}
