import { useCallback, useEffect, useState } from 'react';
import { applyTheme, getStoredTheme, type ThemeMode, type ThemePreset } from '../lib/theme';

export type Theme = ThemeMode;
export type { ThemeMode, ThemePreset };

export interface UseThemeReturn {
  mode: ThemeMode;
  preset: ThemePreset;
  setMode: (mode: ThemeMode) => void;
  setPreset: (preset: ThemePreset) => void;
  toggleMode: () => void;
  setTheme: (mode: ThemeMode, preset: ThemePreset) => void;
}

export function useTheme(): [ThemeMode, () => void, UseThemeReturn] {
  const [config, setConfig] = useState<{ mode: ThemeMode; preset: ThemePreset }>(getStoredTheme);

  useEffect(() => {
    applyTheme(config.mode, config.preset);
  }, [config.mode, config.preset]);

  const setMode = useCallback((m: ThemeMode) => {
    setConfig((c) => ({ ...c, mode: m }));
  }, []);

  const setPreset = useCallback((p: ThemePreset) => {
    setConfig((c) => ({ ...c, preset: p }));
  }, []);

  const toggleMode = useCallback(() => {
    setConfig((c) => ({ ...c, mode: c.mode === 'dark' ? 'light' : 'dark' }));
  }, []);

  const setTheme = useCallback((m: ThemeMode, p: ThemePreset) => {
    setConfig({ mode: m, preset: p });
  }, []);

  const themeReturn: UseThemeReturn = {
    mode: config.mode,
    preset: config.preset,
    setMode,
    setPreset,
    toggleMode,
    setTheme,
  };

  return [config.mode, toggleMode, themeReturn];
}
