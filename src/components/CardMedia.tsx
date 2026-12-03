import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Maximize2, Minus, Plus, X } from 'lucide-react';
import { cx } from '../lib/util';

export type ImageShape = 'portrait' | 'landscape' | 'square';

/** Reads an image's natural aspect ratio once it loads (null until known or on error). */
export function useImageShape(src?: string): { shape: ImageShape | null; ratio: number | null } {
  const [info, setInfo] = useState<{ shape: ImageShape | null; ratio: number | null }>({ shape: null, ratio: null });
  useEffect(() => {
    setInfo({ shape: null, ratio: null });
    if (!src || typeof Image === 'undefined') return;
    let cancelled = false;
    const probe = new Image();
    probe.onload = () => {
      if (cancelled || !probe.naturalWidth || !probe.naturalHeight) return;
      const ratio = probe.naturalWidth / probe.naturalHeight;
      setInfo({ shape: ratio < 0.85 ? 'portrait' : ratio > 1.25 ? 'landscape' : 'square', ratio });
    };
    probe.src = src;
    return () => {
      cancelled = true;
    };
  }, [src]);
  return info;
}

/** Tracks an element's content-box size. */
export function useElementSize<T extends HTMLElement>(): [React.RefObject<T>, { width: number; height: number }] {
  const ref = useRef<T>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setSize({ width: el.clientWidth, height: el.clientHeight });
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, size];
}

/**
 * Chooses how an answer image sits next to the card text.
 * - split: image beside the text (portrait/square images on wide cards, or any image on very wide cards)
 * - stack: image under the text, filling whatever height is left
 */
export function chooseImageLayout(shape: ImageShape | null, width: number, textLength: number): 'split' | 'stack' {
  if (width >= 560 && (shape === 'portrait' || shape === 'square')) return 'split';
  if (width >= 760 && shape === 'landscape' && textLength > 140) return 'split';
  return 'stack';
}

/** Full-screen image viewer, portalled to <body> so 3D card transforms can't trap it. */
export function ImageLightbox({ src, onClose }: { src: string; onClose: () => void }) {
  const [zoom, setZoom] = useState(1);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        closeRef.current();
      } else if (e.key === '+' || e.key === '=') {
        setZoom((z) => Math.min(4, z + 0.5));
      } else if (e.key === '-') {
        setZoom((z) => Math.max(1, z - 0.5));
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  if (typeof document === 'undefined') return null;

  const circleBtn =
    'menu-item-interactive h-11 w-11 inline-flex items-center justify-center rounded-full border border-white/15 bg-white/10 text-white backdrop-blur-xl shadow-[inset_0_1px_0_rgba(255,255,255,0.18)] hover:bg-white/20 transition cursor-pointer';

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Image preview"
      data-modal
      className="fixed inset-0 z-[80] flex flex-col bg-black/85 backdrop-blur-md animate-in fade-in duration-150"
      onClick={(e) => {
        e.stopPropagation();
        onClose();
      }}
    >
      <div
        className="absolute right-4 z-10 flex items-center gap-2"
        style={{ top: 'calc(var(--safe-top, 0px) + 1rem)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <button type="button" className={circleBtn} aria-label="Zoom out" onClick={() => setZoom((z) => Math.max(1, z - 0.5))} disabled={zoom <= 1}>
          <Minus className="h-4 w-4" />
        </button>
        <button type="button" className={circleBtn} aria-label="Zoom in" onClick={() => setZoom((z) => Math.min(4, z + 0.5))} disabled={zoom >= 4}>
          <Plus className="h-4 w-4" />
        </button>
        <button type="button" className={circleBtn} aria-label="Close image preview" onClick={onClose}>
          <X className="h-5 w-5" />
        </button>
      </div>
      <div className="flex-1 overflow-auto overscroll-contain" onClick={(e) => e.stopPropagation()}>
        <div
          className="flex min-h-full min-w-full items-center justify-center p-4 sm:p-10"
          onClick={() => {
            if (zoom === 1) onClose();
          }}
        >
          <img
            src={src}
            alt="Full resolution visual reference"
            className={cx(
              'rounded-2xl shadow-2xl object-contain select-none transition-[max-width,max-height] duration-200',
              zoom === 1 ? 'cursor-zoom-in' : 'cursor-zoom-out',
            )}
            style={
              zoom === 1
                ? { maxWidth: '92vw', maxHeight: '86vh' }
                : { maxWidth: 'none', maxHeight: 'none', width: `${zoom * 92}vw`, height: 'auto' }
            }
            draggable={false}
            onClick={(e) => {
              e.stopPropagation();
              setZoom((z) => (z === 1 ? 2 : 1));
            }}
          />
        </div>
      </div>
    </div>,
    document.body,
  );
}

interface CardTextWithImageProps {
  text: ReactNode;
  textLength: number;
  imageUrl?: string;
  /** compact = editor preview (auto height); card = study card face (fills the face) */
  variant?: 'card' | 'compact';
}

/**
 * Lays out card text with an optional answer image. The image adapts to its own shape and to
 * the space available instead of being pinned to a fixed thumbnail size.
 */
export function CardTextWithImage({ text, textLength, imageUrl, variant = 'card' }: CardTextWithImageProps) {
  const { shape, ratio } = useImageShape(imageUrl);
  const [boxRef, box] = useElementSize<HTMLDivElement>();
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => setFailed(false), [imageUrl]);

  const hasImage = Boolean(imageUrl) && !failed;
  const layout = hasImage ? chooseImageLayout(shape, box.width, textLength) : 'stack';
  const compact = variant === 'compact';

  const image = hasImage ? (
    <img
      src={imageUrl}
      alt="Card visual reference"
      loading="lazy"
      draggable={false}
      onError={() => setFailed(true)}
      onClick={(e) => {
        e.stopPropagation();
        setLightboxOpen(true);
      }}
      className={cx(
        'cursor-zoom-in rounded-2xl object-contain select-none ring-1 ring-[var(--border-subtle)] bg-[var(--surface-inset)] shadow-[0_10px_30px_rgba(0,0,0,0.25)] transition-transform duration-200 hover:scale-[1.015]',
        compact
          ? layout === 'split'
            ? 'max-h-64 max-w-full'
            : 'max-h-56 max-w-full'
          : 'absolute inset-0 m-auto max-h-full max-w-full',
      )}
    />
  ) : null;

  const expandHint = hasImage ? (
    <button
      type="button"
      aria-label="Expand image"
      title="Expand image"
      onClick={(e) => {
        e.stopPropagation();
        setLightboxOpen(true);
      }}
      className="absolute bottom-1.5 right-1.5 z-10 h-8 w-8 inline-flex items-center justify-center rounded-full border border-white/15 bg-black/45 text-white/90 backdrop-blur-md opacity-0 group-hover/media:opacity-100 focus-visible:opacity-100 transition cursor-pointer"
    >
      <Maximize2 className="h-3.5 w-3.5" />
    </button>
  ) : null;

  return (
    <div
      ref={boxRef}
      data-image-layout={hasImage ? layout : undefined}
      data-image-shape={hasImage ? shape ?? 'unknown' : undefined}
      className={cx(
        'w-full',
        // shrink-0: an explicit min-height drops flexbox's content-size minimum, so without it a long
        // answer shrank to the viewport and its centred first lines were pushed above the scroll top
        !compact && 'min-h-full shrink-0',
        hasImage && layout === 'split'
          ? 'grid grid-cols-[minmax(0,1fr)_minmax(0,0.8fr)] items-center gap-4 sm:gap-6'
          : 'flex flex-col items-center justify-center',
      )}
    >
      <div
        className={cx(
          'min-w-0 flex flex-col items-center shrink-0',
          hasImage && layout === 'split' && 'justify-center',
          !hasImage && !compact && 'my-auto',
          hasImage && layout === 'stack' && 'shrink-0',
        )}
      >
        {text}
      </div>

      {hasImage && (
        <div
          data-testid="card-image-frame"
          className={cx(
            'group/media relative flex items-center justify-center select-none',
            compact
              ? 'mt-3 w-full'
              : layout === 'split'
                ? 'self-stretch min-h-[160px] w-full'
                : cx('mt-3 w-full', shape === 'landscape' ? 'min-h-[150px]' : 'min-h-[200px]'),
          )}
          style={
            !compact && layout === 'stack'
              ? {
                  flex: '1 1 0%',
                  // Never taller than the image needs, so text + image stay together and centred.
                  maxHeight: ratio && box.width ? Math.max(150, Math.round(box.width / ratio)) : undefined,
                }
              : undefined
          }
        >
          {image}
          {!compact && expandHint}
        </div>
      )}

      {lightboxOpen && imageUrl && <ImageLightbox src={imageUrl} onClose={() => setLightboxOpen(false)} />}
    </div>
  );
}
