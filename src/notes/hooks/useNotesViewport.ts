import { useEffect, useState } from 'react';

export type ViewportTier = 'compact' | 'split' | 'tablet' | 'wide';

export interface NotesViewportInfo {
  width: number;
  height: number;
  tier: ViewportTier;
  keyboardInset: number;
}

export function classifyViewportTier(width: number): ViewportTier {
  if (width < 480) return 'compact';
  if (width < 768) return 'split';
  if (width < 1100) return 'tablet';
  return 'wide';
}

/**
 * Tracks live iPad Split View / Slide Over / Stage Manager window dimensions
 * and iOS software keyboard inset without clamping standalone PWA bottom clearance.
 */
export function useNotesViewport(): NotesViewportInfo {
  const [info, setInfo] = useState<NotesViewportInfo>(() => {
    const w = typeof window !== 'undefined' ? window.innerWidth : 1180;
    const h = typeof window !== 'undefined' ? window.innerHeight : 820;
    return {
      width: w,
      height: h,
      tier: classifyViewportTier(w),
      keyboardInset: 0,
    };
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const update = () => {
      const vv = window.visualViewport;
      const w = Math.round(vv?.width ?? window.innerWidth);
      const h = Math.round(vv?.height ?? window.innerHeight);
      const rawInset = vv ? Math.max(0, window.innerHeight - (vv.height + vv.offsetTop)) : 0;
      const keyboardInset = rawInset > 100 ? Math.round(rawInset) : 0;

      document.documentElement.style.setProperty(
        '--notes-keyboard-inset-bottom',
        `${keyboardInset}px`,
      );

      setInfo({
        width: w,
        height: h,
        tier: classifyViewportTier(w),
        keyboardInset,
      });
    };

    update();
    window.addEventListener('resize', update);
    window.visualViewport?.addEventListener('resize', update);
    window.visualViewport?.addEventListener('scroll', update);
    return () => {
      window.removeEventListener('resize', update);
      window.visualViewport?.removeEventListener('resize', update);
      window.visualViewport?.removeEventListener('scroll', update);
    };
  }, []);

  return info;
}
