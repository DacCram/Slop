import { useEffect } from 'react';

/**
 * Ensures mobile virtual keyboard never covers inputs.
 * Tracks window.visualViewport height and insets, exposes CSS variables:
 * - --visual-viewport-height
 * - --keyboard-inset-bottom
 *
 * Automatically scrolls active inputs into view when the soft keyboard appears.
 */
export function useVisualViewport(): void {
  useEffect(() => {
    if (typeof window === 'undefined' || !window.visualViewport) {
      return;
    }

    const vv = window.visualViewport;

    const updateViewport = () => {
      const height = vv.height;
      const offsetTop = vv.offsetTop;
      const keyboardInset = Math.max(0, window.innerHeight - height - offsetTop);

      document.documentElement.style.setProperty('--visual-viewport-height', `${Math.round(height)}px`);
      document.documentElement.style.setProperty('--keyboard-inset-bottom', `${Math.round(keyboardInset)}px`);
    };

    const handleFocusIn = (e: FocusEvent) => {
      const target = e.target;
      if (
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        (target instanceof HTMLElement && target.isContentEditable)
      ) {
        // Allow viewport resize animation to initiate before scrolling into view
        setTimeout(() => {
          target.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }, 200);
      }
    };

    updateViewport();

    vv.addEventListener('resize', updateViewport);
    vv.addEventListener('scroll', updateViewport);
    window.addEventListener('focusin', handleFocusIn);

    return () => {
      vv.removeEventListener('resize', updateViewport);
      vv.removeEventListener('scroll', updateViewport);
      window.removeEventListener('focusin', handleFocusIn);
    };
  }, []);
}
