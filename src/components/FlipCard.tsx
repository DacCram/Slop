import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { motion, useMotionValue, useTransform, type MotionValue } from 'framer-motion';
import { X } from 'lucide-react';
import { FormattedCardText } from './FormattedCardText';
import { haptic } from '../lib/haptics';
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
  const maxMoveDistance = useRef<number>(0);
  const lastDragAt = useRef<number>(0);
  const [selectedText, setSelectedText] = useState<string>('');
  const [copied, setCopied] = useState<boolean>(false);
  const rotateY = useMotionValue(flipped ? 180 : 0);
  const frontVisibility = useTransform(rotateY, (v) => (v < 90 ? 'visible' : 'hidden'));
  const backVisibility = useTransform(rotateY, (v) => (v >= 90 ? 'visible' : 'hidden'));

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
        const isSelectableText =
          Boolean(anchorEl?.closest('[data-selectable-text="true"]')) &&
          Boolean(focusEl?.closest('[data-selectable-text="true"]'));

        if (isSelectableText) {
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
        'perspective relative mx-auto w-full max-w-[780px] overflow-visible',
        heightClass,
        className,
      )}
      style={{ perspective: '1200px' }}
    >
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
          if (e.isPrimary === false) return;
          pointerStart.current = { x: e.clientX, y: e.clientY };
          maxMoveDistance.current = 0;
        }}
        onPointerMove={(e) => {
          const el = cardRef.current;
          if (el && e.isPrimary !== false) {
            const rect = el.getBoundingClientRect();
            if (rect.width > 0 && rect.height > 0) {
              const xPct = Math.max(0, Math.min(100, ((e.clientX - rect.left) / rect.width) * 100));
              const yPct = Math.max(0, Math.min(100, ((e.clientY - rect.top) / rect.height) * 100));
              el.style.setProperty('--glare-x', `${xPct.toFixed(1)}%`);
              el.style.setProperty('--glare-y', `${yPct.toFixed(1)}%`);
              el.style.setProperty('--glare-opacity', '1');
            }
          }
          if (!pointerStart.current || e.isPrimary === false) return;
          const dist = Math.hypot(e.clientX - pointerStart.current.x, e.clientY - pointerStart.current.y);
          if (dist > maxMoveDistance.current) {
            maxMoveDistance.current = dist;
          }
        }}
        onPointerUp={(e) => {
          if (e.isPrimary === false) return;
          if (maxMoveDistance.current > 18) {
            lastDragAt.current = Date.now();
          }
          pointerStart.current = null;
        }}
        onPointerCancel={() => {
          if (maxMoveDistance.current > 18) {
            lastDragAt.current = Date.now();
          }
          pointerStart.current = null;
          cardRef.current?.style.setProperty('--glare-opacity', '0');
        }}
        onPointerLeave={() => {
          cardRef.current?.style.setProperty('--glare-opacity', '0');
        }}
        onMouseDown={(e) => {
          pointerStart.current = { x: e.clientX, y: e.clientY };
          maxMoveDistance.current = 0;
          // Prevent browser word/paragraph auto-selection on rapid double/triple clicks
          if (e.detail > 1) {
            e.preventDefault();
          }
        }}
        onClick={(e) => {
          // Prevent flipping if clicked on an interactive element
          const target = e.target as HTMLElement;
          if (target.closest('button, a, input, textarea, select, [role="button"]:not([class*="preserve-3d"])')) {
            return;
          }

          let dragDistance = maxMoveDistance.current;
          if (pointerStart.current) {
            const endDist = Math.hypot(e.clientX - pointerStart.current.x, e.clientY - pointerStart.current.y);
            if (endDist > dragDistance) {
              dragDistance = endDist;
            }
          }

          const sel = window.getSelection();
          const selStr = sel && !sel.isCollapsed ? sel.toString().trim() : '';

          const didDrag = dragDistance >= 6;
          const recentlyDragged = Date.now() - lastDragAt.current < 140;

          maxMoveDistance.current = 0;
          pointerStart.current = null;

          if (didDrag || recentlyDragged) {
            if (selStr.length > 0) {
              setSelectedText(selStr);
            }
            return;
          }

          // Clean click/tap: clear any highlighted/selected text and flip immediately!
          window.getSelection()?.removeAllRanges();
          setSelectedText('');
          haptic('light');
          onFlip?.();
        }}
        onKeyDown={(e) => {
          if ((e.key === ' ' || e.code === 'Space') && e.currentTarget === e.target) {
            e.preventDefault();
            window.getSelection()?.removeAllRanges();
            setSelectedText('');
            haptic('light');
            onFlip?.();
          } else if (e.key === 'Enter' && e.currentTarget === e.target) {
            e.preventDefault();
            window.getSelection()?.removeAllRanges();
            setSelectedText('');
            haptic('light');
            onFlip?.();
          }
        }}
        className="preserve-3d group relative h-full w-full cursor-pointer rounded-2xl outline-none select-none"
        style={{
          rotateY,
          transformStyle: 'preserve-3d',
          WebkitTransformStyle: 'preserve-3d',
        }}
        initial={false}
        animate={{ rotateY: flipped ? 180 : 0 }}
        transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
      >
        <Face visibility={frontVisibility}>{front}</Face>
        <Face back visibility={backVisibility}>{back}</Face>
      </motion.div>
    </div>
  );
}

function Face({
  children,
  back = false,
  visibility,
}: {
  children: ReactNode;
  back?: boolean;
  visibility?: MotionValue<'visible' | 'hidden'>;
}) {
  return (
    <motion.div
      className={cx(
        'liquid-glass-card backface-hidden absolute inset-0 flex flex-col overflow-hidden rounded-2xl border outline-none select-none',
        'border-[var(--border-subtle)] bg-[var(--surface-card)] shadow-card',
      )}
      style={{
        backgroundColor: 'var(--surface-card)',
        opacity: 1,
        visibility,
        backfaceVisibility: 'hidden',
        WebkitBackfaceVisibility: 'hidden',
        transform: back ? 'rotateY(180deg)' : 'rotateY(0deg)',
      }}
    >
      {/* Interactive liquid-glass cursor spotlight & top specular refraction */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 rounded-2xl transition-opacity duration-200 z-0"
        style={{
          opacity: 'var(--glare-opacity, 0)',
          background:
            'radial-gradient(480px circle at var(--glare-x, 50%) var(--glare-y, 20%), rgba(255, 255, 255, 0.065), rgba(56, 189, 248, 0.03) 40%, transparent 72%)',
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-[1.5px] bg-gradient-to-r from-transparent via-white/25 to-transparent opacity-55 group-hover:opacity-90 transition-opacity duration-200 z-0"
      />
      <div className="relative z-10 flex h-full w-full flex-col overflow-hidden">
        {children}
      </div>
    </motion.div>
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
      <div className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-x-2 gap-y-1.5 sm:gap-3 shrink-0">
        <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 flex-wrap">
          {label}
        </div>

        <div className="flex items-center gap-1 sm:gap-1.5 shrink-0 max-w-full flex-wrap justify-end">
          {topRight}
        </div>
      </div>

      {top && <div className="shrink-0 mt-1 sm:mt-2">{top}</div>}

      {/* Main card body: vertically centered when fitting, scrollable when long without top-clipping */}
      <div
        className="scrollbar-thin flex-1 min-h-0 overflow-y-auto overscroll-contain w-full px-2 sm:px-6 py-2 sm:py-3 flex flex-col select-none cursor-pointer"
        style={{ touchAction: 'pan-y' }}
        onMouseDown={(e) => {
          if (e.detail > 1) e.preventDefault();
        }}
      >
        <div className="w-full min-h-full flex flex-col items-center my-auto text-center select-none py-1">
          <div
            data-selectable-text="true"
            className="inline-block w-fit max-w-full mx-auto select-text cursor-text text-center my-auto pt-1 pb-1.5"
            style={{ userSelect: 'text', WebkitUserSelect: 'text' }}
          >
            <FormattedCardText text={text} isAnswer={Boolean(isAnswer)} />
          </div>
          {displayImageUrl && (
            <div className="my-2 w-full flex justify-center select-none">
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
            className="absolute top-4 right-4 min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 flex items-center justify-center p-2.5 sm:p-2 rounded-full bg-white/10 hover:bg-white/20 text-white transition cursor-pointer z-10"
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
