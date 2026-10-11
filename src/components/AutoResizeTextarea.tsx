import React, {
  useEffect,
  useLayoutEffect,
  useRef,
  useCallback,
  type TextareaHTMLAttributes,
  forwardRef,
} from 'react';
import { cx } from '../lib/util';

export interface AutoResizeTextareaProps
  extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  minRows?: number;
  maxHeight?: number;
}

const useIsomorphicLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;

/**
 * High-craft auto-resizing textarea:
 * - Dynamically expands and shrinks based on text length without manual resize handles.
 * - Watches container width reflow (via ResizeObserver) to eliminate scrollbars and clipping.
 * - Perfectly aligned with Recall's dark, brutalist/minimalist design system.
 */
export const AutoResizeTextarea = forwardRef<HTMLTextAreaElement, AutoResizeTextareaProps>(
  (
    {
      value,
      minRows = 2,
      maxHeight,
      onChange,
      className,
      style,
      placeholder,
      ...props
    },
    forwardedRef,
  ) => {
    const innerRef = useRef<HTMLTextAreaElement | null>(null);

    // Merge forwarded ref and innerRef
    const setRef = useCallback(
      (node: HTMLTextAreaElement | null) => {
        innerRef.current = node;
        if (typeof forwardedRef === 'function') {
          forwardedRef(node);
        } else if (forwardedRef) {
          forwardedRef.current = node;
        }
      },
      [forwardedRef],
    );

    const adjustHeight = useCallback(() => {
      const el = innerRef.current;
      if (!el) return;

      // Reset height to 'auto' to correctly measure shrinking text or current scrollHeight
      el.style.height = 'auto';

      // 1.4em line-height + padding estimation for minRows baseline (~24px per line + ~20px padding)
      const minHeightPx = Math.max(minRows * 22 + 16, 44);
      let newHeight = Math.max(minHeightPx, el.scrollHeight);

      if (maxHeight && newHeight > maxHeight) {
        newHeight = maxHeight;
        el.style.overflowY = 'auto';
      } else {
        el.style.overflowY = 'hidden';
      }

      el.style.height = `${newHeight}px`;
    }, [minRows, maxHeight]);

    // Adjust whenever text content changes
    useIsomorphicLayoutEffect(() => {
      adjustHeight();
      const raf = requestAnimationFrame(adjustHeight);
      return () => cancelAnimationFrame(raf);
    }, [value, adjustHeight]);

    // Adjust whenever width reflows (window resize, container stretch, sidebar collapse)
    useEffect(() => {
      const el = innerRef.current;
      if (!el) return;

      let lastWidth = el.offsetWidth;
      const observer = new ResizeObserver((entries) => {
        for (const entry of entries) {
          const w = entry.contentRect.width;
          if (w > 0 && Math.abs(w - lastWidth) > 1) {
            lastWidth = w;
            adjustHeight();
          }
        }
      });

      observer.observe(el);
      return () => observer.disconnect();
    }, [adjustHeight]);

    const handleChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
      adjustHeight();
      onChange?.(e);
    };

    return (
      <textarea
        ref={setRef}
        value={value}
        onChange={handleChange}
        placeholder={placeholder}
        rows={minRows}
        className={cx(
          'w-full rounded-xl border border-[var(--border-subtle)] bg-white dark:bg-zinc-900/60 p-2.5 font-sans text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent-primary)] focus:ring-1 focus:ring-[var(--accent-primary)] caret-[var(--accent-primary)] whitespace-pre-wrap leading-relaxed shadow-xs transition-colors',
          className,
        )}
        style={{
          ...style,
          resize: 'none',
          overflow: maxHeight ? undefined : 'hidden',
        }}
        {...props}
      />
    );
  },
);

AutoResizeTextarea.displayName = 'AutoResizeTextarea';
