import { useEffect } from 'react';

function findNearestScrollableParent(el: HTMLElement): HTMLElement | null {
  let curr: HTMLElement | null = el.parentElement;
  while (curr && curr !== document.body && curr !== document.documentElement) {
    const style = window.getComputedStyle(curr);
    const oy = style.overflowY;
    if ((oy === 'auto' || oy === 'scroll' || oy === 'overlay') && curr.scrollHeight > curr.clientHeight + 2) {
      return curr;
    }
    curr = curr.parentElement;
  }
  return null;
}

/**
 * Ensures mobile virtual keyboard never covers inputs or shifts fixed study layouts.
 * Tracks window.visualViewport height and insets, exposes CSS variables:
 * - --visual-viewport-height
 * - --keyboard-inset-bottom
 *
 * Scrolls only the nearest scrollable container (never the locked root document)
 * when a soft keyboard appears, and resets stray window scroll offsets on mobile.
 */
export function useVisualViewport(): void {
  useEffect(() => {
    if (typeof window === 'undefined' || !window.visualViewport) {
      return;
    }

    const vv = window.visualViewport;
    let focusTimer: ReturnType<typeof setTimeout> | null = null;
    let blurTimer: ReturnType<typeof setTimeout> | null = null;

    const resetStrayWindowScroll = () => {
      const isDocumentLocked =
        document.body.style.overflow === 'hidden' ||
        document.documentElement.style.overflow === 'hidden' ||
        Boolean(document.querySelector('[data-study-shell="true"]'));
      if (isDocumentLocked && (window.scrollY !== 0 || window.scrollX !== 0)) {
        window.scrollTo(0, 0);
      }
    };

    const updateViewport = () => {
      const height = vv.height;
      const offsetTop = vv.offsetTop;
      const keyboardInset = Math.max(0, window.innerHeight - height - offsetTop);

      if (keyboardInset > 100) {
        document.documentElement.style.setProperty('--visual-viewport-height', `${Math.round(height)}px`);
        document.documentElement.style.setProperty('--keyboard-inset-bottom', `${Math.round(keyboardInset)}px`);
        document.documentElement.dataset.keyboardOpen = 'true';
      } else {
        document.documentElement.style.removeProperty('--visual-viewport-height');
        document.documentElement.style.setProperty('--keyboard-inset-bottom', '0px');
        delete document.documentElement.dataset.keyboardOpen;
      }
      resetStrayWindowScroll();
    };

    const handleFocusIn = (e: FocusEvent) => {
      if (blurTimer) {
        clearTimeout(blurTimer);
        blurTimer = null;
      }
      const target = e.target;
      if (
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        (target instanceof HTMLElement && target.isContentEditable)
      ) {
        if (focusTimer) clearTimeout(focusTimer);
        focusTimer = setTimeout(() => {
          resetStrayWindowScroll();
          const scrollParent = findNearestScrollableParent(target);
          if (scrollParent) {
            const parentRect = scrollParent.getBoundingClientRect();
            const targetRect = target.getBoundingClientRect();
            const padding = 16;
            if (targetRect.bottom > parentRect.bottom - padding) {
              scrollParent.scrollTop += targetRect.bottom - (parentRect.bottom - padding);
            } else if (targetRect.top < parentRect.top + padding) {
              scrollParent.scrollTop -= parentRect.top + padding - targetRect.top;
            }
          }
        }, 160);
      }
    };

    const handleFocusOut = () => {
      if (blurTimer) clearTimeout(blurTimer);
      blurTimer = setTimeout(() => {
        const active = document.activeElement;
        const stillEditing =
          active instanceof HTMLInputElement ||
          active instanceof HTMLTextAreaElement ||
          (active instanceof HTMLElement && active.isContentEditable);
        if (!stillEditing) {
          resetStrayWindowScroll();
        }
      }, 120);
    };

    updateViewport();

    vv.addEventListener('resize', updateViewport);
    vv.addEventListener('scroll', updateViewport);
    window.addEventListener('focusin', handleFocusIn);
    window.addEventListener('focusout', handleFocusOut);

    return () => {
      if (focusTimer) clearTimeout(focusTimer);
      if (blurTimer) clearTimeout(blurTimer);
      vv.removeEventListener('resize', updateViewport);
      vv.removeEventListener('scroll', updateViewport);
      window.removeEventListener('focusin', handleFocusIn);
      window.removeEventListener('focusout', handleFocusOut);
    };
  }, []);
}
