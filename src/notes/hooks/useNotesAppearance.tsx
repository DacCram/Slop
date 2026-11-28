import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  applyNotesTheme,
  getStoredNotesShadeIndex,
  getStoredNotesTheme,
  resolveEffectiveDark,
  type NotesFontMode,
  type NotesSurfaceMode,
  type NotesThemePreset,
} from './notesTheme';

export type NotesAppearance = 'light' | 'dark';

export interface AppearanceContextValue {
  appearance: NotesAppearance;
  isDark: boolean;
  mode: NotesSurfaceMode;
  preset: NotesThemePreset;
  fontMode: NotesFontMode;
  shadeIndex: number;
  setAppearance: (next: NotesAppearance) => void;
  toggleAppearance: () => void;
  setMode: (mode: NotesSurfaceMode) => void;
  setPreset: (preset: NotesThemePreset) => void;
  setFontMode: (fontMode: NotesFontMode) => void;
  setShadeIndex: (shadeIndex: number) => void;
}

const AppearanceContext = createContext<AppearanceContextValue | null>(null);

export function applyAppearanceToDocument(appearance: NotesAppearance): void {
  const current = getStoredNotesTheme();
  const nextMode: NotesSurfaceMode = appearance === 'dark' ? 'dark' : 'sepia';
  const nextShade = appearance === 'dark' ? 1 : 5;
  applyNotesTheme(nextMode, current.preset, current.fontMode, nextShade);
}

export function AppearanceProvider({ children }: { children: React.ReactNode }) {
  const [config, setConfig] = useState<{
    mode: NotesSurfaceMode;
    preset: NotesThemePreset;
    fontMode: NotesFontMode;
    shadeIndex: number;
  }>(() => getStoredNotesTheme());

  useEffect(() => {
    applyNotesTheme(config.mode, config.preset, config.fontMode, config.shadeIndex);
  }, [config.mode, config.preset, config.fontMode, config.shadeIndex]);

  const isDark = resolveEffectiveDark(config.mode, config.shadeIndex);
  const appearance: NotesAppearance = isDark ? 'dark' : 'light';

  const setMode = useCallback((mode: NotesSurfaceMode) => {
    const nextShade = getStoredNotesShadeIndex(mode);
    setConfig((prev) => ({ ...prev, mode, shadeIndex: nextShade }));
  }, []);

  const setPreset = useCallback((preset: NotesThemePreset) => {
    setConfig((prev) => ({ ...prev, preset }));
  }, []);

  const setFontMode = useCallback((fontMode: NotesFontMode) => {
    setConfig((prev) => ({ ...prev, fontMode }));
  }, []);

  const setShadeIndex = useCallback((shadeIndex: number) => {
    setConfig((prev) => ({ ...prev, shadeIndex }));
  }, []);

  const setAppearance = useCallback((next: NotesAppearance) => {
    setConfig((prev) => ({
      ...prev,
      mode: next === 'dark' ? 'dark' : 'sepia',
      shadeIndex: next === 'dark' ? 1 : 4,
    }));
  }, []);

  const toggleAppearance = useCallback(() => {
    setConfig((prev) => {
      const currentlyDark = resolveEffectiveDark(prev.mode, prev.shadeIndex);
      return {
        ...prev,
        mode: currentlyDark ? 'sepia' : 'dark',
        shadeIndex: currentlyDark ? 4 : 1,
      };
    });
  }, []);

  const value = useMemo<AppearanceContextValue>(
    () => ({
      appearance,
      isDark,
      mode: config.mode,
      preset: config.preset,
      fontMode: config.fontMode,
      shadeIndex: config.shadeIndex,
      setAppearance,
      toggleAppearance,
      setMode,
      setPreset,
      setFontMode,
      setShadeIndex,
    }),
    [
      appearance,
      isDark,
      config.mode,
      config.preset,
      config.fontMode,
      config.shadeIndex,
      setAppearance,
      toggleAppearance,
      setMode,
      setPreset,
      setFontMode,
      setShadeIndex,
    ],
  );

  return <AppearanceContext.Provider value={value}>{children}</AppearanceContext.Provider>;
}

export function useNotesAppearance(): AppearanceContextValue {
  const ctx = useContext(AppearanceContext);
  if (!ctx) {
    throw new Error('useNotesAppearance must be used inside AppearanceProvider');
  }
  return ctx;
}
