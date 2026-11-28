import { useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X, Zap } from 'lucide-react';
import type { Deck } from '../types';
import { CrossyRoadMode, setRoadsterIncentiveEnabled } from '../modes/CrossyRoadMode';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';

export interface CrossyRoadBreakModalProps {
  open: boolean;
  deck: Deck;
  cardsCoveredCount: number;
  onClose: () => void;
  onFinishBreak?: (score: number) => void;
}

export function CrossyRoadBreakModal({
  open,
  deck,
  cardsCoveredCount,
  onClose,
  onFinishBreak,
}: CrossyRoadBreakModalProps) {
  useBodyScrollLock(open);

  // Esc key skips break
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <AnimatePresence>
      <div
        data-testid="crossy-road-break-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Tesla Roadster Study Break"
        className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-black/75 backdrop-blur-xl"
      >
        <motion.div
          initial={{ opacity: 0, scale: 0.96, y: 8 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.96, y: 8 }}
          transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
          className="glass-panel relative w-full max-w-2xl h-[92dvh] max-h-[820px] rounded-3xl shadow-2xl flex flex-col overflow-hidden text-[var(--text-primary)]"
        >
          {/* Top Liquid Glass Banner with Break Incentive Info + Prominent Skip Button */}
          <div className="shrink-0 flex items-center justify-between px-4 py-2.5 sm:px-5 sm:py-3 border-b border-[var(--border-subtle)]">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-xl glass-inset text-rose-500 dark:text-rose-400">
                <Zap className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <div className="text-xs sm:text-sm font-serif font-bold text-[var(--text-primary)] truncate flex items-center gap-1.5">
                  <span>{cardsCoveredCount} {cardsCoveredCount === 1 ? 'Card' : 'Cards'} Reviewed!</span>
                  <span className="text-[10px] font-mono px-1.5 py-0.5 rounded glass-inset text-[var(--text-secondary)] font-semibold uppercase tracking-wider">
                    1-Run Reward Break
                  </span>
                </div>
                <div className="text-[10px] font-mono text-[var(--text-tertiary)] truncate">
                  1 crash = break over · tap or swipe to cross the Starbase corridor (toggleable in Settings)
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0 ml-2">
              <button
                type="button"
                data-testid="dont-show-again-roadster-break"
                onClick={() => {
                  setRoadsterIncentiveEnabled(false);
                  onClose();
                }}
                className="btn-ghost !text-[var(--text-muted)] hover:!text-[var(--text-primary)] text-xs px-2 py-1.5 cursor-pointer"
                title="Disable study break popups in settings"
              >
                Don't show again
              </button>
              <button
                type="button"
                data-testid="skip-roadster-break"
                onClick={onClose}
                className="btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs shrink-0 cursor-pointer"
                title="Skip break and return to study (Esc)"
              >
                <span>Skip Break -&gt;</span>
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Embedded Standalone Roadster Mode in 1-Run Break Configuration */}
          <div className="flex-1 min-h-0 relative">
            <CrossyRoadMode
              deck={deck}
              isBreakMode={true}
              onExit={onClose}
              onFinishBreak={(finalScore) => {
                if (onFinishBreak) {
                  onFinishBreak(finalScore);
                }
                onClose();
              }}
            />
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
