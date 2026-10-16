import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { motion } from 'framer-motion';
import { X } from 'lucide-react';
import { FormattedCardText } from './FormattedCardText';
import { cx } from '../lib/util';

export interface FlipCardProps {
  flipped: boolean;
  onFlip?: () => void;
  front: ReactNode;
  back: ReactNode;
  className?: string;
  heightClass?: string;
  ariaLabel?: string;
  onToggleHighlight?: (selectedText: string) => void;
  onHighlightSelection?: (selectedText: string) => void;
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
  heightClass = 'h-full max-h-full min-h-0 w-full',
  ariaLabel,
  onToggleHighlight,
  onHighlightSelection,
}: FlipCardProps) {
  const cardRef = useRef<HTMLDivElement>(null);
  const pointerStart = useRef<{ x: number; y: number } | null>(null);
  const [selectedText, setSelectedText] = useState<string>('');
  const [copied, setCopied] = useState<boolean>(false);

  const highlightHandler = onHighlightSelection ?? onToggleHighlight;

  const handleHighlight = useCallback(() => {
    if (!selectedText) return;
    highlightHandler?.(selectedText);
    window.getSelection()?.removeAllRanges();
    setSelectedText('');
  }, [selectedText, highlightHandler]);

  // Selection change listener scoped to selectable text within the card
  useEffect(() => {
    const handleSelectionChange = () => {
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed) {
        setSelectedText('');
        return;
      }
      const text = sel.toString().trim();
      if (text.length > 0) {
        const anchorNode = sel.anchorNode;
        const focusNode = sel.focusNode;
        const anchorEl = anchorNode instanceof HTMLElement ? anchorNode : anchorNode?.parentElement;
        const focusEl = focusNode instanceof HTMLElement ? focusNode : focusNode?.parentElement;
        const isInsideCard =
          (anchorEl && cardRef.current?.contains(anchorEl)) ||
          (focusEl && cardRef.current?.contains(focusEl)) ||
          Boolean(anchorEl?.closest('[data-selectable-text="true"]')) ||
          Boolean(focusEl?.closest('[data-selectable-text="true"]')) ||
          Boolean(anchorEl?.closest('.perspective')) ||
          Boolean(focusEl?.closest('.perspective'));

        if (isInsideCard) {
          setSelectedText(text);
          return;
        }
      }
      setSelectedText('');
    };

    document.addEventListener('selectionchange', handleSelectionChange);
    return () => {
      document.removeEventListener('selectionchange', handleSelectionChange);
    };
  }, []);

  useEffect(() => {
    if (!selectedText) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && (e.key === 'b' || e.key === 'B')) {
        e.preventDefault();
        handleHighlight();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedText, handleHighlight]);

  return (
    <div
      ref={cardRef}
      className={cx(
        'perspective relative mx-auto w-full max-w-[780px]',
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

      {/* Phase 2: Single Unified Floating Selection Pill Bar at bottom-center of card */}
      {selectedText && (
        <div
          className="absolute bottom-4 left-1/2 -translate-x-1/2 z-30 inline-flex items-center gap-1 p-1 rounded-full bg-[#161b26]/95 border border-white/20 shadow-xl backdrop-blur-md animate-in fade-in zoom-in-95 duration-150"
          onClick={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
        >
          {highlightHandler && (
            <button
              type="button"
              onClick={handleHighlight}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold text-[var(--accent)] hover:bg-[var(--accent-subtle)] transition active:scale-95 cursor-pointer"
              title="Highlight Key Term (Ctrl+B)"
            >
              <span>✨</span>
              <span>Highlight<span className="hidden sm:inline"> Key Term</span></span>
              <span className="kbd text-[9px] !px-1 !py-0 ml-0.5 hidden sm:inline">Ctrl+B</span>
            </button>
          )}
          {highlightHandler && <div className="w-px h-3.5 bg-white/15" />}
          <button
            type="button"
            onClick={() => {
              navigator.clipboard?.writeText(selectedText);
              setCopied(true);
              setTimeout(() => setCopied(false), 1200);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium text-[var(--text-secondary)] hover:text-white transition active:scale-95 cursor-pointer"
            title="Copy selected text"
          >
            <span>{copied ? '✓' : '📋'}</span>
            <span>{copied ? 'Copied' : 'Copy'}</span>
          </button>
        </div>
      )}

      <motion.div
        role="button"
        tabIndex={0}
        aria-label={ariaLabel ?? (flipped ? 'Showing answer. Click to flip.' : 'Showing question. Click to flip.')}
        aria-pressed={flipped}
        onPointerDown={(e) => {
          pointerStart.current = { x: e.clientX, y: e.clientY };
        }}
        onMouseDown={(e) => {
          pointerStart.current = { x: e.clientX, y: e.clientY };
          // Prevent browser word/paragraph auto-selection on rapid double/triple clicks
          if (e.detail > 1) {
            e.preventDefault();
          }
        }}
        onMouseUp={() => {
          setTimeout(() => {
            const sel = window.getSelection();
            const str = sel ? sel.toString().trim() : '';
            if (str.length > 0) {
              setSelectedText(str);
            }
          }, 10);
        }}
        onClick={(e) => {
          // Prevent flipping if clicked on an interactive element
          const target = e.target as HTMLElement;
          if (target.closest('button, a, input, textarea, select, [role="button"]:not([class*="preserve-3d"])')) {
            return;
          }

          let dragDistance = 0;
          if (pointerStart.current) {
            dragDistance = Math.hypot(e.clientX - pointerStart.current.x, e.clientY - pointerStart.current.y);
          }

          if (dragDistance < 12) {
            // A tap or rapid click: clear any stray selection and flip immediately every time!
            window.getSelection()?.removeAllRanges();
            setSelectedText('');
            onFlip?.();
          } else {
            // User intentionally clicked and dragged across text
            const sel = window.getSelection();
            const str = sel ? sel.toString().trim() : '';
            if (str.length > 0) {
              setSelectedText(str);
            }
          }
        }}
        onKeyDown={(e) => {
          if ((e.key === ' ' || e.code === 'Space') && e.currentTarget === e.target) {
            e.preventDefault();
          } else if (e.key === 'Enter' && e.currentTarget === e.target) {
            e.preventDefault();
            onFlip?.();
          }
        }}
        className="preserve-3d group relative h-full w-full cursor-pointer rounded-2xl outline-none transition-[box-shadow,translate] duration-150 hover:-translate-y-0.5 hover:shadow-2xl will-change-transform transform-gpu"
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
        'liquid-glass-card backface-hidden absolute inset-0 flex flex-col overflow-hidden rounded-2xl border transition-colors duration-200',
        'border-[var(--border-subtle)] bg-[var(--surface-card)] max-md:backdrop-blur-none md:backdrop-blur-md shadow-card will-change-transform transform-gpu',
        back && 'rotate-y-180',
      )}
    >
      {/* Subtle liquid glass top light catch line */}
      <div className="pointer-events-none absolute inset-x-0 top-0 h-[1px] bg-gradient-to-r from-transparent via-white/30 dark:via-white/20 to-transparent" />
      {children}
    </div>
  );
}

export function getCardDefinitionImage(
  card?: { imageUrl?: string; answerImageUrl?: string; questionImageUrl?: string } | null,
): string | undefined {
  if (!card) return undefined;
  return card.answerImageUrl || card.imageUrl || card.questionImageUrl;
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
  isAnswer,
  imageUrl,
  top,
  topRight,
  footer,
}: FaceContentProps) {
  const [lightboxOpen, setLightboxOpen] = useState(false);
  // Images on flashcards belong strictly to the Definition / Answer (Back) side.
  // When isAnswer is explicitly false (Question / Term side), suppress image rendering.
  const displayImageUrl = isAnswer === false ? undefined : imageUrl;

  useEffect(() => {
    if (!lightboxOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setLightboxOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [lightboxOpen]);

  return (
    <div className="flex h-full max-h-full min-h-0 flex-col p-4 sm:p-7 md:p-8 justify-between overflow-hidden">
      {/* Header bar: Utility icons cleanly spaced in card corners */}
      <div className="flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2">
          {label}
        </div>

        <div className="flex items-center gap-1.5">
          {topRight}
        </div>
      </div>

      {top && <div className="shrink-0 mt-1 sm:mt-2">{top}</div>}

      {/* Main card body: ALWAYS vertically and horizontally centered with internal overscroll-contain */}
      <div
        className="scrollbar-thin flex-1 min-h-0 overflow-y-auto overscroll-contain w-full px-2 sm:px-6 py-2 sm:py-4 flex flex-col"
        style={{ touchAction: 'pan-y' }}
        onMouseDown={(e) => {
          if (e.detail > 1) e.preventDefault();
        }}
        onPointerDown={(e) => {
          // If using a mouse, allow text selection inside the content area
          // instead of initiating parent card drag
          if (e.pointerType === 'mouse') {
            e.stopPropagation();
          }
        }}
      >
        <div
          data-selectable-text="true"
          onMouseDown={(e) => {
            if (e.detail > 1) e.preventDefault();
          }}
          className="my-auto w-full flex flex-col items-center justify-center text-center select-text cursor-text"
          style={{ userSelect: 'text', WebkitUserSelect: 'text' }}
        >
          <FormattedCardText text={text} isAnswer={Boolean(isAnswer)} />
          {displayImageUrl && (
            <div className="my-2 w-full flex justify-center">
              <img
                src={displayImageUrl}
                alt="Card visual reference"
                className="max-h-[220px] rounded-xl border border-[var(--border-subtle)] object-contain bg-black/20 my-2 cursor-zoom-in transition-transform duration-200 hover:scale-[1.02]"
                loading="lazy"
                onClick={(e) => {
                  e.stopPropagation();
                  setLightboxOpen(true);
                }}
              />
            </div>
          )}
        </div>
      </div>

      {footer ? (
        <div className="mt-auto shrink-0 pt-2">{footer}</div>
      ) : !isAnswer ? (
        <div className="mt-auto shrink-0 pt-2 text-center sm:hidden">
          <span className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[10px] font-mono text-[var(--text-tertiary)] bg-[var(--surface-subtle)] border border-[var(--border-subtle)]">
            Tap card to flip · Swipe left/right to rate
          </span>
        </div>
      ) : null}

      {/* Full-resolution Lightbox Modal */}
      {lightboxOpen && displayImageUrl && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Image preview"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md animate-in fade-in duration-150 cursor-zoom-out"
          onClick={(e) => {
            e.stopPropagation();
            setLightboxOpen(false);
          }}
        >
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setLightboxOpen(false);
            }}
            className="absolute top-4 right-4 p-2 rounded-full bg-white/10 hover:bg-white/20 text-white transition cursor-pointer z-10"
            aria-label="Close image preview"
          >
            <X className="h-5 w-5" />
          </button>
          <img
            src={displayImageUrl}
            alt="Full resolution visual reference"
            className="max-h-[90vh] max-w-[90vw] object-contain rounded-xl shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </div>
  );
}
