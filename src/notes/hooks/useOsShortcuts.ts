import { useMemo } from 'react';

export interface ShortcutOptions {
  shift?: boolean;
  alt?: boolean;
}

export interface OsShortcutsInfo {
  isApple: boolean;
  modKey: string;
  shiftKey: string;
  altKey: string;
  formatShortcut: (key: string, opts?: ShortcutOptions) => string;
}

export function detectAppleOs(): boolean {
  if (typeof navigator === 'undefined') return false;
  const nav = navigator as Navigator & { userAgentData?: { platform?: string } };
  const platform = nav.userAgentData?.platform || navigator.platform || '';
  const ua = navigator.userAgent || '';
  if (/mac|iphone|ipad|ipod/i.test(platform)) return true;
  if (/macintosh|mac os x|iphone|ipad|ipod/i.test(ua)) return true;
  return false;
}

export function formatOsShortcut(
  isApple: boolean,
  key: string,
  opts?: ShortcutOptions,
): string {
  const normalizedKey = key.length === 1 ? key.toUpperCase() : key;
  if (isApple) {
    const alt = opts?.alt ? '⌥' : '';
    const shift = opts?.shift ? '⇧' : '';
    return `${alt}${shift}⌘${normalizedKey}`;
  }
  if (opts?.shift || opts?.alt) {
    const parts = ['Ctrl'];
    if (opts.alt) parts.push('Alt');
    if (opts.shift) parts.push('Shift');
    parts.push(normalizedKey);
    return parts.join('+');
  }
  return `Ctrl ${normalizedKey}`;
}

export function useOsShortcuts(): OsShortcutsInfo {
  return useMemo(() => {
    const isApple = detectAppleOs();
    return {
      isApple,
      modKey: isApple ? '⌘' : 'Ctrl',
      shiftKey: isApple ? '⇧' : 'Shift',
      altKey: isApple ? '⌥' : 'Alt',
      formatShortcut: (key: string, opts?: ShortcutOptions) =>
        formatOsShortcut(isApple, key, opts),
    };
  }, []);
}
