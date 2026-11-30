import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { X } from 'lucide-react';
import { haptic } from '../lib/haptics';
import { cx } from '../lib/util';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title?: ReactNode;
  subtitle?: ReactNode;
  icon?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  size?: 'sm' | 'md' | 'lg' | 'xl';
}

const SIZES = {
  sm: 'max-w-md',
  md: 'max-w-lg xl:max-w-xl',
  lg: 'max-w-2xl xl:max-w-3xl 2xl:max-w-4xl',
  xl: 'max-w-4xl xl:max-w-5xl 2xl:max-w-6xl',
};

export function Modal({ open, onClose, title, subtitle, icon, children, footer, size = 'md' }: ModalProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useBodyScrollLock(open);

  useEffect(() => {
    if (!open) return;
    const prevFocus = document.activeElement as HTMLElement | null;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        closeRef.current();
      }
    };
    window.addEventListener('keydown', onKey);
    const t = setTimeout(() => {
      const panel = panelRef.current;
      if (panel) {
        panel.scrollTop = 0;
      }
      const el = panel?.querySelector<HTMLElement>('[data-autofocus]') ?? panel;
      el?.focus({ preventScroll: true });
    }, 50);
    return () => {
      window.removeEventListener('keydown', onKey);
      clearTimeout(t);
      prevFocus?.focus?.();
    };
  }, [open]);

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          data-modal
          className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0, pointerEvents: 'none' }}
          transition={{ duration: 0.15 }}
        >
          <div className="absolute inset-0 bg-black/60 dark:bg-black/80 backdrop-blur-sm touch-none" onClick={onClose} />
          <motion.div
            ref={panelRef}
            role="dialog"
            aria-modal="true"
            tabIndex={-1}
            style={{
              maxHeight: 'min(92dvh, calc(var(--visual-viewport-height, 100dvh) - 1.5rem))',
            }}
            className={cx(
              'relative flex w-full flex-col overflow-hidden rounded-3xl border border-[var(--border-subtle)] dark:border-white/[0.08] bg-[var(--surface-card)] text-[var(--text-primary)] shadow-2xl backdrop-blur-xl outline-none sm:rounded-2xl transition-colors sm:max-h-[90vh]',
              SIZES[size],
            )}
            initial={{ y: 36, opacity: 0, scale: 0.965 }}
            animate={{ y: 0, opacity: 1, scale: 1 }}
            exit={{ y: 18, opacity: 0, scale: 0.975, transition: { duration: 0.14 } }}
            transition={{ type: 'spring', stiffness: 420, damping: 36, mass: 0.85 }}
          >
            {/* Liquid Glass Specular Highlight Line */}
            <div className="pointer-events-none absolute inset-x-0 top-0 h-[1px] bg-gradient-to-r from-transparent via-white/40 dark:via-white/15 to-transparent z-20" />
            {(title || icon) && (
              <div className="flex items-start gap-3 border-b border-[var(--border-subtle)] bg-[var(--surface-card)] px-4 py-4 sm:px-6 sm:py-5">
                {icon && (
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--surface-subtle)] dark:bg-[rgba(255,255,255,0.07)] border border-[var(--border-subtle)] dark:border-[rgba(255,255,255,0.14)] text-[var(--accent)] dark:text-white shadow-xs dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.14)] backdrop-blur-md">
                    {icon}
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <h2 className="text-base sm:text-lg font-bold tracking-tight text-[var(--text-primary)] sm:truncate">{title}</h2>
                  {subtitle && <p className="mt-0.5 text-xs sm:text-sm text-[var(--text-secondary)] line-clamp-2">{subtitle}</p>}
                </div>
                <button
                  className="icon-btn -mr-1 -mt-1 text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] shrink-0"
                  onClick={() => {
                    haptic('selection');
                    onClose();
                  }}
                  aria-label="Close"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            )}
            <div className="scrollbar-thin flex-1 overflow-y-auto overflow-x-hidden overscroll-contain px-4 py-4 sm:px-6 sm:py-5">{children}</div>
            {footer && (
              <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[var(--border-subtle)] bg-[var(--bg-surface-hover)]/40 px-4 py-3.5 sm:px-6 sm:py-4">
                {footer}
              </div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
