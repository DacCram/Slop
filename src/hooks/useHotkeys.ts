import { useEffect, useRef } from 'react';

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

/**
 * Global keyboard handler that ignores keystrokes while typing in form fields
 * or while any modal dialog (marked with [data-modal]) is open.
 */
export function useHotkeys(handler: (e: KeyboardEvent) => void, enabled = true): void {
  const ref = useRef(handler);
  ref.current = handler;

  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      if (isTypingTarget(e.target)) return;
      if (document.querySelector('[data-modal]')) return;
      const isSpace = e.key === ' ' || e.code === 'Space';
      if (!isSpace && e.defaultPrevented) return;

      const t = e.target;
      if (t instanceof HTMLElement && (t.tagName === 'BUTTON' || t.tagName === 'A')) {
        // Enter keeps native activation for keyboard users
        if (e.key === 'Enter') return;
        t.blur();
        if (isSpace) {
          e.preventDefault();
        }
      }
      ref.current(e);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [enabled]);
}
