import { useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X, Zap } from 'lucide-react';
import type { Deck } from '../types';
import { CrossyRoadMode } from '../modes/CrossyRoadMode';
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
        className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-black/80 backdrop-blur-xl"
      >
        <motion.div
          initial={{ opacity: 0, scale: 0.95, y: 10 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.95, y: 10 }}
          transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
          className="relative w-full max-w-2xl h-[92dvh] max-h-[820px] rounded-3xl border border-white/20 bg-[#07090e]/95 shadow-2xl flex flex-col overflow-hidden"
        >
          {/* Top Banner with Break Incentive Info + Prominent Skip Button */}
          <div className="shrink-0 flex items-center justify-between px-4 py-2.5 sm:px-5 sm:py-3 border-b border-white/[0.1] bg-gradient-to-r from-rose-500/10 via-purple-500/10 to-transparent">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-xl bg-rose-500/20 border border-rose-500/30 text-rose-400">
                <Zap className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <div className="text-xs sm:text-sm font-bold text-white truncate flex items-center gap-1.5">
                  <span>{cardsCoveredCount} Cards Covered!</span>
                  <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-rose-500/20 text-rose-300 font-semibold uppercase">
                    1-Run Reward Break
                  </span>
                </div>
                <div className="text-[10px] text-slate-400 truncate">
                  1 crash = break over · tap or swipe to cross the cyber-grid
                </div>
              </div>
            </div>

            <button
              type="button"
              data-testid="skip-roadster-break"
              onClick={onClose}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/20 bg-white/10 hover:bg-white/20 px-3 py-1.5 text-xs font-semibold text-white transition-colors cursor-pointer shrink-0 ml-2"
              title="Skip break and return to study (Esc)"
            >
              <span>Skip Break -&gt;</span>
              <X className="h-3.5 w-3.5" />
            </button>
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
