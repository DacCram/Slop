import { type ReactNode } from 'react';
import { motion } from 'framer-motion';
import { FormattedCardText } from './FormattedCardText';
import { cx } from '../lib/util';

interface FlipCardProps {
  flipped: boolean;
  onFlip?: () => void;
  front: ReactNode;
  back: ReactNode;
  className?: string;
  heightClass?: string;
  ariaLabel?: string;
}

/**
 * Centered 3D flip card with realistic perspective,
 * subtle hover elevation, micro-border, and adaptive content layout.
 */
export function FlipCard({
  flipped,
  onFlip,
  front,
  back,
  className,
  heightClass = 'min-h-[400px] sm:min-h-[460px] h-[500px] sm:h-[540px] md:h-[580px] max-h-[calc(100vh-13.5rem)]',
  ariaLabel,
}: FlipCardProps) {
  return (
    <div
      className={cx(
        'perspective relative mx-auto w-full max-w-3xl',
        heightClass,
        className,
      )}
      style={{ perspective: '1000px' }}
    >
      {/* Soft ambient background glow */}
      <div
        className="pointer-events-none absolute -inset-2 rounded-2xl bg-[var(--accent-glow)]/15 blur-2xl opacity-70 transition-opacity duration-500 group-hover:opacity-100"
        aria-hidden
      />

      <motion.div
        role="button"
        tabIndex={0}
        aria-label={ariaLabel ?? (flipped ? 'Showing answer. Click to flip.' : 'Showing question. Click to flip.')}
        aria-pressed={flipped}
        onClick={(e) => {
          // Prevent flipping if user is selecting/highlighting text
          const selection = window.getSelection();
          if (selection && selection.toString().trim().length > 0) {
            return;
          }
          // Prevent flipping if clicked on an interactive element
          const target = e.target as HTMLElement;
          if (target.closest('button, a, input, textarea, select, [role="button"]:not([class*="preserve-3d"])')) {
            return;
          }
          onFlip?.();
        }}
        onKeyDown={(e) => {
          if ((e.key === ' ' || e.code === 'Space') && e.currentTarget === e.target) {
            e.preventDefault();
          } else if (e.key === 'Enter' && e.currentTarget === e.target) {
            e.preventDefault();
            onFlip?.();
          }
        }}
        className="preserve-3d group relative h-full w-full cursor-pointer select-none rounded-2xl outline-none transition-[box-shadow,translate] duration-150 hover:-translate-y-0.5 hover:shadow-2xl"
        initial={false}
        animate={{ rotateY: flipped ? 180 : 0 }}
        transition={{ duration: 0.12, ease: [0.16, 1, 0.3, 1] }}
      >
        <Face>{front}</Face>
        <Face back>{back}</Face>
      </motion.div>
    </div>
  );
}

function Face({ children, back = false }: { children: ReactNode; back?: boolean }) {
  return (
    <div
      className={cx(
        'backface-hidden absolute inset-0 flex flex-col overflow-hidden rounded-2xl border transition-colors duration-200',
        'border-[var(--border-subtle)] bg-[var(--surface-card)] backdrop-blur-md shadow-card',
        back && 'rotate-y-180',
      )}
    >
      {/* Subtle liquid glass top light catch line */}
      <div className="pointer-events-none absolute inset-x-0 top-0 h-[1px] bg-gradient-to-r from-transparent via-white/30 dark:via-white/10 to-transparent" />
      {children}
    </div>
  );
}

export interface FaceContentProps {
  label: ReactNode;
  text: string;
  isAnswer?: boolean;
  imageUrl?: string;
  top?: ReactNode;
  topRight?: ReactNode;
  footer?: ReactNode;
}

export function FaceContent({
  label,
  text,
  isAnswer = false,
  imageUrl,
  top,
  topRight,
  footer,
}: FaceContentProps) {
  return (
    <div className="flex h-full flex-col p-5 sm:p-7 justify-between overflow-hidden">
      {/* Header bar: Utility icons cleanly spaced in card corners */}
      <div className="flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2">
          {label}
        </div>

        <div className="flex items-center gap-1.5">
          {topRight}
        </div>
      </div>

      {top && <div className="shrink-0 mt-2">{top}</div>}

      {/* Main card body: ALWAYS vertically and horizontally centered with selectable text on mouse */}
      <div
        className="scrollbar-thin flex-1 min-h-0 overflow-y-auto w-full px-2 sm:px-6 py-4 flex flex-col select-text"
        onPointerDown={(e) => {
          // Bridge mouse drag vs text selection:
          // When clicking text with mouse, prevent parent Framer Motion drag from capturing the pointer,
          // allowing native mouse text selection/highlighting.
          const target = e.target as HTMLElement;
          if (e.pointerType === 'mouse' && target && !target.closest('img, button, [data-drag-handle]')) {
            e.stopPropagation();
          }
        }}
      >
        <div className="my-auto w-full flex flex-col items-center justify-center text-center select-text cursor-text">
          <FormattedCardText text={text} isAnswer={isAnswer} />
          {imageUrl && (
            <div className="mt-4 w-full max-w-sm sm:max-w-md overflow-hidden rounded-2xl border border-white/10 dark:border-white/10 bg-black/30 shadow-lg cursor-grab select-none">
              <img
                src={imageUrl}
                alt="Card visual reference"
                className="max-h-48 sm:max-h-56 w-full object-cover transition-transform duration-300 hover:scale-105 pointer-events-none"
                loading="lazy"
              />
            </div>
          )}
        </div>
      </div>

      {/* Subtle tactile drag grip indicator for mouse users */}
      <div
        data-drag-handle="true"
        className="flex justify-center py-1 opacity-20 hover:opacity-70 transition-opacity cursor-grab active:cursor-grabbing select-none"
        title="Drag card with mouse or swipe"
      >
        <div className="w-10 h-1 rounded-full bg-[var(--text-tertiary)]" />
      </div>

      {footer && <div className="mt-auto shrink-0 pt-1">{footer}</div>}
    </div>
  );
}
