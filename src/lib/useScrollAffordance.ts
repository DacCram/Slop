import { useCallback, useEffect, useRef, useState, type MutableRefObject, type RefObject } from 'react';

/**
 * Tracks left/right horizontal scroll overflow state for a scrollable container
 * and optionally keeps an active descendant centered inside the scrollport.
 */
export function useScrollAffordance<T extends HTMLElement = HTMLElement>(
  activeKey?: string | null,
  externalRef?: RefObject<T> | MutableRefObject<T | null>,
) {
  const internalRef = useRef<T>(null);
  const containerRef = (externalRef ?? internalRef) as RefObject<T>;
  const activeItemRef = useRef<HTMLElement | null>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const checkScrollAffordance = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;
    const { scrollLeft, scrollWidth, clientWidth } = el;
    setCanScrollLeft(scrollLeft > 2);
    setCanScrollRight(scrollLeft + clientWidth < scrollWidth - 2);
  }, [containerRef]);

  useEffect(() => {
    if (activeItemRef.current && typeof activeItemRef.current.scrollIntoView === 'function') {
      try {
        activeItemRef.current.scrollIntoView({
          inline: 'center',
          block: 'nearest',
          behavior: 'smooth',
        });
      } catch {
        // Ignore in jsdom / unsupported environments
      }
    } else if (containerRef.current) {
      const activeBtn = containerRef.current.querySelector(
        '[aria-selected="true"], [aria-current="page"], [data-active="true"]',
      );
      if (activeBtn && typeof (activeBtn as HTMLElement).scrollIntoView === 'function') {
        try {
          (activeBtn as HTMLElement).scrollIntoView({
            inline: 'center',
            block: 'nearest',
            behavior: 'smooth',
          });
        } catch {
          // Ignore in jsdom / unsupported environments
        }
      }
    }
    checkScrollAffordance();
  }, [activeKey, checkScrollAffordance, containerRef]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    checkScrollAffordance();
    el.addEventListener('scroll', checkScrollAffordance, { passive: true });
    window.addEventListener('resize', checkScrollAffordance);

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(checkScrollAffordance);
      ro.observe(el);
    }

    return () => {
      el.removeEventListener('scroll', checkScrollAffordance);
      window.removeEventListener('resize', checkScrollAffordance);
      ro?.disconnect();
    };
  }, [checkScrollAffordance, containerRef]);

  return {
    containerRef,
    activeItemRef,
    canScrollLeft,
    canScrollRight,
    checkScrollAffordance,
  };
}
