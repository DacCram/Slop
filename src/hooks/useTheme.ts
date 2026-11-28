import { useCallback, useEffect, useState } from 'react';
import {
  applyTheme,
  getStoredShadeIndex,
  getStoredTheme,
  type FontMode,
  type ThemeMode,
  type ThemePreset,
} from '../lib/theme';

export type Theme = ThemeMode;
export type { FontMode, ThemeMode, ThemePreset };

export interface UseThemeReturn {
  mode: ThemeMode;
  preset: ThemePreset;
  fontMode: FontMode;
  shadeIndex: number;
  setMode: (mode: ThemeMode) => void;
  setPreset: (preset: ThemePreset) => void;
  setFontMode: (fontMode: FontMode) => void;
  setShadeIndex: (shadeIndex: number) => void;
  toggleMode: () => void;
  setTheme: (mode: ThemeMode, preset: ThemePreset, fontMode?: FontMode, shadeIndex?: number) => void;
}

export function useTheme(): [ThemeMode, () => void, UseThemeReturn] {
  const [config, setConfig] = useState<{
    mode: ThemeMode;
    preset: ThemePreset;
    fontMode: FontMode;
    shadeIndex: number;
  }>(getStoredTheme);

  useEffect(() => {
    applyTheme(config.mode, config.preset, config.fontMode, config.shadeIndex);
  }, [config.mode, config.preset, config.fontMode, config.shadeIndex]);

  useEffect(() => {
    const syncFromStorage = () => {
      const stored = getStoredTheme();
      setConfig((prev) => {
        if (
          prev.mode === stored.mode &&
          prev.preset === stored.preset &&
          prev.fontMode === stored.fontMode &&
          prev.shadeIndex === stored.shadeIndex
        ) {
          return prev;
        }
        return stored;
      });
    };
    window.addEventListener('recall:theme-change', syncFromStorage);
    return () => window.removeEventListener('recall:theme-change', syncFromStorage);
  }, []);

  const setMode = useCallback((m: ThemeMode) => {
    const nextShade = getStoredShadeIndex(m);
    setConfig((c) => {
      applyTheme(m, c.preset, c.fontMode, nextShade);
      return { ...c, mode: m, shadeIndex: nextShade };
    });
  }, []);

  const setPreset = useCallback((p: ThemePreset) => {
    setConfig((c) => {
      applyTheme(c.mode, p, c.fontMode, c.shadeIndex);
      return { ...c, preset: p };
    });
  }, []);

  const setFontMode = useCallback((f: FontMode) => {
    setConfig((c) => {
      applyTheme(c.mode, c.preset, f, c.shadeIndex);
      return { ...c, fontMode: f };
    });
  }, []);

  const setShadeIndex = useCallback((shade: number) => {
    setConfig((c) => {
      applyTheme(c.mode, c.preset, c.fontMode, shade);
      return { ...c, shadeIndex: shade };
    });
  }, []);

  const toggleMode = useCallback(() => {
    setConfig((c) => {
      const cycle: ThemeMode[] = [
        'dark',
        'dusk',
        'plum',
        'twilight',
        'lagoon',
        'aubergine',
        'fuchsia',
        'nord',
        'oled',
        'sepia',
        'brown',
        'system',
      ];
      const normalized = c.mode === 'apricot' ? 'brown' : c.mode === 'light' ? 'sepia' : c.mode;
      const idx = cycle.indexOf(normalized);
      const next = cycle[(idx + 1) % cycle.length];
      const nextShade = getStoredShadeIndex(next);
      applyTheme(next, c.preset, c.fontMode, nextShade);
      return { ...c, mode: next, shadeIndex: nextShade };
    });
  }, []);

  const setTheme = useCallback(
    (m: ThemeMode, p: ThemePreset, f: FontMode = 'default', shade?: number) => {
      const resolvedShade = shade ?? getStoredShadeIndex(m);
      applyTheme(m, p, f, resolvedShade);
      setConfig({ mode: m, preset: p, fontMode: f, shadeIndex: resolvedShade });
    },
    [],
  );

  const themeReturn: UseThemeReturn = {
    mode: config.mode,
    preset: config.preset,
    fontMode: config.fontMode,
    shadeIndex: config.shadeIndex,
    setMode,
    setPreset,
    setFontMode,
    setShadeIndex,
    toggleMode,
    setTheme,
  };

  return [config.mode, toggleMode, themeReturn];
}
