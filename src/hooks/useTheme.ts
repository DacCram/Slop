import { useCallback, useEffect, useState } from 'react';
import { applyTheme, getStoredTheme, type FontMode, type ThemeMode, type ThemePreset } from '../lib/theme';

export type Theme = ThemeMode;
export type { FontMode, ThemeMode, ThemePreset };

export interface UseThemeReturn {
  mode: ThemeMode;
  preset: ThemePreset;
  fontMode: FontMode;
  setMode: (mode: ThemeMode) => void;
  setPreset: (preset: ThemePreset) => void;
  setFontMode: (fontMode: FontMode) => void;
  toggleMode: () => void;
  setTheme: (mode: ThemeMode, preset: ThemePreset, fontMode?: FontMode) => void;
}

export function useTheme(): [ThemeMode, () => void, UseThemeReturn] {
  const [config, setConfig] = useState<{ mode: ThemeMode; preset: ThemePreset; fontMode: FontMode }>(getStoredTheme);

  useEffect(() => {
    applyTheme(config.mode, config.preset, config.fontMode);
  }, [config.mode, config.preset, config.fontMode]);

  const setMode = useCallback((m: ThemeMode) => {
    setConfig((c) => ({ ...c, mode: m }));
  }, []);

  const setPreset = useCallback((p: ThemePreset) => {
    setConfig((c) => ({ ...c, preset: p }));
  }, []);

  const setFontMode = useCallback((f: FontMode) => {
    setConfig((c) => ({ ...c, fontMode: f }));
  }, []);

  const toggleMode = useCallback(() => {
    setConfig((c) => {
      const next: ThemeMode = c.mode === 'dark' ? 'light' : c.mode === 'light' ? 'system' : 'dark';
      return { ...c, mode: next };
    });
  }, []);

  const setTheme = useCallback((m: ThemeMode, p: ThemePreset, f: FontMode = 'default') => {
    setConfig({ mode: m, preset: p, fontMode: f });
  }, []);

  const themeReturn: UseThemeReturn = {
    mode: config.mode,
    preset: config.preset,
    fontMode: config.fontMode,
    setMode,
    setPreset,
    setFontMode,
    toggleMode,
    setTheme,
  };

  return [config.mode, toggleMode, themeReturn];
}
