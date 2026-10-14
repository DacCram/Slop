import { useEffect, useRef } from 'react';

/**
 * Robust iOS Safari scroll lock hook.
 *
 * On iOS Safari, `overflow: hidden` on body does NOT stop touch scrolling of the
 * page behind fixed overlays. Fixing the body at -scrollY prevents underlying
 * page scroll-bleed and restores exact scroll position on release.
 */
let lockCount = 0;
let preservedScrollY = 0;

export function useBodyScrollLock(locked: boolean) {
  const isLockedRef = useRef(false);

  useEffect(() => {
    if (!locked) return;

    if (lockCount === 0) {
      preservedScrollY = window.scrollY || window.pageYOffset || document.documentElement.scrollTop || 0;
      document.body.style.position = 'fixed';
      document.body.style.top = `-${preservedScrollY}px`;
      document.body.style.left = '0';
      document.body.style.right = '0';
      document.body.style.width = '100%';
      document.body.style.overflow = 'hidden';
    }
    lockCount++;
    isLockedRef.current = true;

    return () => {
      if (!isLockedRef.current) return;
      isLockedRef.current = false;
      lockCount--;
      if (lockCount <= 0) {
        lockCount = 0;
        const scrollY = preservedScrollY;
        document.body.style.position = '';
        document.body.style.top = '';
        document.body.style.left = '';
        document.body.style.right = '';
        document.body.style.width = '';
        document.body.style.overflow = '';
        if (
          typeof window.scrollTo === 'function' &&
          !(typeof navigator !== 'undefined' && navigator.userAgent?.includes('jsdom'))
        ) {
          try {
            window.scrollTo(0, scrollY);
          } catch {
            // Ignore in environments where scrollTo is not implemented
          }
        }
      }
    };
  }, [locked]);
}
