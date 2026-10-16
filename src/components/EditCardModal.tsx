import { useEffect, useRef, useState } from 'react';
import {
  EyeOff,
  Globe,
  Layers,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { AutoResizeTextarea } from './AutoResizeTextarea';
import type { SRSCard } from '../types';
import { cx } from '../lib/util';
import { compressImageFile } from '../lib/imageUpload';

interface EditCardModalProps {
  open: boolean;
  card: SRSCard | null;
  deckName?: string;
  onClose: () => void;
  onSave: (patch: { front: string; back: string; tags: string[]; hidden?: boolean; imageUrl?: string }) => void;
  onDelete?: () => void;
  onOpenEditor?: (cardId: string) => void;
}

export const parseTags = (s: string) =>
  Array.from(new Set(s.split(/[\s,]+/).map((t) => t.trim().replace(/^#/, '')).filter(Boolean)));

export function EditCardModal({
  open,
  card,
  deckName,
  onClose,
  onSave,
  onDelete,
  onOpenEditor,
}: EditCardModalProps) {
  const [frontTerm, setFrontTerm] = useState('');
  const [frontContext, setFrontContext] = useState('');
  const [backTerm, setBackTerm] = useState('');
  const [backContext, setBackContext] = useState('');
  const [imageUrl, setImageUrl] = useState<string>('');
  const [showUrlInput, setShowUrlInput] = useState(false);
  const [urlInput, setUrlInput] = useState('');
  const [tags, setTags] = useState('');
  const [hidden, setHidden] = useState(false);
  const [imageError, setImageError] = useState<string | null>(null);
  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open && card) {
      // Split front into main term and extra context if double-newline separated
      const frontParts = card.front.split(/\n\n+/);
      setFrontTerm(frontParts[0] || '');
      setFrontContext(frontParts.slice(1).join('\n\n') || '');

      const backParts = card.back.split(/\n\n+/);
      setBackTerm(backParts[0] || '');
      setBackContext(backParts.slice(1).join('\n\n') || '');

      setImageUrl(card.answerImageUrl || card.imageUrl || card.questionImageUrl || '');
      setTags((card.tags ?? []).join(' '));
      setHidden(!!card.hidden);
      setShowUrlInput(false);
      setUrlInput('');
      setImageError(null);
      setIsDraggingOver(false);
    } else if (open && !card) {
      setFrontTerm('');
      setFrontContext('');
      setBackTerm('');
      setBackContext('');
      setImageUrl('');
      setTags('');
      setHidden(false);
      setShowUrlInput(false);
      setUrlInput('');
      setImageError(null);
      setIsDraggingOver(false);
    }
  }, [open, card]);

  if (!open) return null;

  const fullFront = frontContext.trim()
    ? `${frontTerm.trim()}\n\n${frontContext.trim()}`
    : frontTerm.trim();
  const fullBack = backContext.trim()
    ? `${backTerm.trim()}\n\n${backContext.trim()}`
    : backTerm.trim();

  const valid = fullFront.length > 0 && fullBack.length > 0;

  const save = () => {
    if (!valid) return;
    onSave({
      front: fullFront,
      back: fullBack,
      tags: parseTags(tags),
      hidden,
      imageUrl: imageUrl.trim() || undefined,
    });
  };

  const handleOpenFullEditor = () => {
    if (onOpenEditor && card) {
      if (valid) {
        onSave({
          front: fullFront,
          back: fullBack,
          tags: parseTags(tags),
          hidden,
          imageUrl: imageUrl.trim() || undefined,
        });
      }
      onClose();
      onOpenEditor(card.id);
    }
  };

  const processImageFile = async (file: File) => {
    setImageError(null);
    try {
      const dataUrl = await compressImageFile(file);
      setImageUrl(dataUrl);
    } catch (err: unknown) {
      setImageError(err instanceof Error ? err.message : 'Failed to compress image');
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      processImageFile(file);
    }
    if (e.target) {
      e.target.value = '';
    }
  };

  const handleModalPaste = (e: React.ClipboardEvent) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest('[data-side="front"]')) {
      return;
    }
    const file = e.clipboardData?.files?.[0];
    if (file && file.type.startsWith('image/')) {
      e.preventDefault();
      processImageFile(file);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="card-editor-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
    >
      {/* Liquid Glass Backdrop Blur */}
      <div
        className="fixed inset-0 bg-black/60 backdrop-blur-md transition-opacity"
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Attachment 5 macOS Window Container */}
      <div
        className={cx(
          'relative w-full max-w-lg rounded-3xl border border-white/10 dark:border-white/10',
          'bg-[#191c24]/95 dark:bg-[#14171f]/95 text-white',
          'shadow-[0_24px_50px_-12px_rgba(0,0,0,0.7),inset_0_1px_1px_rgba(255,255,255,0.15)]',
          'backdrop-blur-2xl overflow-hidden z-10 my-auto animate-in fade-in zoom-in-95 duration-150',
        )}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            onClose();
          } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            save();
          } else if ((e.key === 'e' || e.key === 'E') && (e.altKey || (e.ctrlKey && e.shiftKey))) {
            e.preventDefault();
            handleOpenFullEditor();
          }
        }}
        onPaste={handleModalPaste}
      >
        {/* Specular top light catch */}
        <div className="pointer-events-none absolute inset-x-0 top-0 h-[1px] bg-gradient-to-r from-transparent via-white/30 to-transparent" />

        {/* Window Titlebar */}
        <div className="relative flex items-center justify-between px-5 pt-4 pb-3 border-b border-white/[0.08]">
          {/* Left-aligned Title & Deck Subtitle */}
          <div className="flex flex-col items-start text-left">
            <h3 id="card-editor-title" className="text-xs font-bold tracking-tight text-neutral-100">
              {card ? 'Edit card' : 'New card'}
            </h3>
            {deckName && (
              <span className="text-[11px] font-medium text-neutral-400 mt-0.5">
                {deckName}
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-full text-neutral-400 hover:text-white hover:bg-white/10 transition flex items-center gap-1.5 text-[11px]"
            aria-label="Close"
          >
            <span className="hidden sm:inline font-mono text-[10px] text-neutral-500">Esc</span>
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Modal Scrollable Form Body */}
        <div className="p-5 sm:p-6 space-y-4 max-h-[calc(85vh-8rem)] overflow-y-auto scrollbar-thin">
          {/* 1. Frontside Section */}
          <div className="space-y-2" data-side="front">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-neutral-400">
                Frontside
              </span>
              <span className="text-[11px] text-neutral-500 font-mono">Question / Term (Text only)</span>
            </div>

            <AutoResizeTextarea
              className="w-full rounded-2xl border border-white/10 bg-white/[0.06] px-4 py-3 text-sm font-semibold text-white placeholder:text-neutral-500 focus:border-white/30 focus:bg-white/[0.08] focus:outline-none transition shadow-inner"
              placeholder="Question or key term..."
              value={frontTerm}
              onChange={(e) => setFrontTerm(e.target.value)}
              data-autofocus
            />

            <AutoResizeTextarea
              className="w-full rounded-xl border border-white/[0.06] bg-white/[0.03] px-3.5 py-2.5 text-xs text-neutral-300 placeholder:text-neutral-500 focus:border-white/20 focus:outline-none transition"
              placeholder="Context, example sentence or journal entry note..."
              value={frontContext}
              onChange={(e) => setFrontContext(e.target.value)}
            />
          </div>

          {/* 2. Backside Section */}
          <div className="space-y-2 pt-2" data-side="back">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-neutral-400">
                Backside
              </span>
              <span className="text-[11px] text-neutral-500 font-mono">Answer / Definition</span>
            </div>

            <AutoResizeTextarea
              className="w-full rounded-2xl border border-white/10 bg-white/[0.06] px-4 py-3 text-sm font-semibold text-white placeholder:text-neutral-500 focus:border-white/30 focus:bg-white/[0.08] focus:outline-none transition shadow-inner"
              placeholder="Answer or definition..."
              value={backTerm}
              onChange={(e) => setBackTerm(e.target.value)}
            />

            <AutoResizeTextarea
              className="w-full rounded-xl border border-white/[0.06] bg-white/[0.03] px-3.5 py-2.5 text-xs text-neutral-300 placeholder:text-neutral-500 focus:border-white/20 focus:outline-none transition"
              placeholder="Explanation, calculation details or accounting guidance..."
              value={backContext}
              onChange={(e) => setBackContext(e.target.value)}
            />
          </div>

          {/* 3. Answer / Definition Image Upload Section */}
          <div
            className={cx(
              'space-y-2 pt-2 p-3 rounded-2xl border transition',
              isDraggingOver
                ? 'border-[var(--accent)] bg-[var(--accent)]/10 ring-2 ring-[var(--accent)]/20'
                : 'border-white/[0.06] bg-white/[0.02]',
            )}
            onDragOver={(e) => {
              e.preventDefault();
              setIsDraggingOver(true);
            }}
            onDragLeave={() => setIsDraggingOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDraggingOver(false);
              const file = e.dataTransfer.files?.[0];
              if (file) {
                processImageFile(file);
              }
            }}
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-neutral-400">
                Definition / Answer Image
              </span>
              {imageUrl && (
                <span className="text-[10px] text-emerald-400 font-mono font-medium">Image attached</span>
              )}
            </div>

            {imageError && (
              <p className="text-[11px] text-rose-400 font-medium">{imageError}</p>
            )}

            {imageUrl ? (
              <div className="relative group rounded-2xl border border-white/10 bg-black/40 overflow-hidden max-h-48 flex items-center justify-center p-1">
                <img
                  src={imageUrl}
                  alt="Card reference thumbnail"
                  className="w-full max-h-44 object-contain rounded-xl"
                />
                <button
                  type="button"
                  onClick={() => {
                    setImageUrl('');
                    setImageError(null);
                  }}
                  title="Remove image"
                  className="absolute top-2 right-2 p-1.5 rounded-full bg-black/70 hover:bg-rose-600 text-white transition shadow-lg cursor-pointer"
                  aria-label="Remove image"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            ) : (
              <div className="space-y-2">
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="flex items-center justify-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] hover:bg-white/[0.08] py-2.5 px-3 text-xs font-medium text-neutral-200 transition cursor-pointer"
                  >
                    <Upload className="h-3.5 w-3.5 text-neutral-400" />
                    <span>Upload image</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setShowUrlInput((v) => !v)}
                    className="flex items-center justify-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] hover:bg-white/[0.08] py-2.5 px-3 text-xs font-medium text-neutral-200 transition cursor-pointer"
                  >
                    <Globe className="h-3.5 w-3.5 text-neutral-400" />
                    <span>Add from URL</span>
                  </button>
                </div>

                {showUrlInput && (
                  <div className="flex items-center gap-2 pt-1">
                    <input
                      type="url"
                      placeholder="Paste image URL (https://...)"
                      value={urlInput}
                      onChange={(e) => setUrlInput(e.target.value)}
                      className="flex-1 rounded-xl border border-white/10 bg-white/[0.06] px-3 py-1.5 text-xs text-white placeholder:text-neutral-500 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (urlInput.trim()) {
                          setImageUrl(urlInput.trim());
                          setShowUrlInput(false);
                          setImageError(null);
                        }
                      }}
                      className="rounded-xl bg-white text-black font-semibold text-xs px-3 py-1.5 hover:bg-neutral-200 transition cursor-pointer"
                    >
                      Attach
                    </button>
                  </div>
                )}
              </div>
            )}

            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={handleFileUpload}
            />
          </div>

          {/* 4. Tags & Privacy Controls */}
          <div className="pt-2 space-y-3">
            <div>
              <span className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400 mb-1 block">
                Tags
              </span>
              <input
                className="w-full rounded-xl border border-white/10 bg-white/[0.04] px-3.5 py-2 text-xs text-neutral-200 placeholder:text-neutral-500 focus:border-white/20 focus:outline-none transition"
                placeholder="e.g. accounting balance-sheet ratios"
                value={tags}
                onChange={(e) => setTags(e.target.value)}
              />
            </div>

            <label className="flex items-center justify-between p-3 rounded-2xl border border-white/10 bg-white/[0.02] hover:bg-white/[0.05] cursor-pointer transition select-none">
              <div className="flex items-center gap-2.5">
                <EyeOff className={cx('h-4 w-4', hidden ? 'text-amber-400' : 'text-neutral-400')} />
                <div>
                  <p className="text-xs font-semibold text-neutral-200">
                    Hide from active study
                  </p>
                  <p className="text-[11px] text-neutral-400">
                    Card remains searchable but stays out of review queues.
                  </p>
                </div>
              </div>
              <input
                type="checkbox"
                checked={hidden}
                onChange={(e) => setHidden(e.target.checked)}
                className="h-4 w-4 rounded border-white/20 text-white focus:ring-0 cursor-pointer"
              />
            </label>
          </div>
        </div>

        {/* Modal Footer (Attachment 5 Style) */}
        <div className="flex items-center justify-between px-5 py-4 border-t border-white/[0.08] bg-black/20">
          <div className="flex items-center gap-2">
            {onDelete && (
              <button
                type="button"
                className="text-xs font-medium text-rose-400 hover:text-rose-300 hover:bg-rose-500/10 px-3 py-1.5 rounded-full transition flex items-center gap-1.5"
                onClick={onDelete}
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Delete</span>
              </button>
            )}

            {onOpenEditor && card && (
              <button
                type="button"
                className="text-xs font-medium text-neutral-300 hover:text-white hover:bg-white/10 px-3 py-1.5 rounded-full transition flex items-center gap-1.5"
                onClick={handleOpenFullEditor}
                title="Open card in full table editor"
              >
                <Layers className="h-3.5 w-3.5" />
                <span>Table Editor</span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 ml-auto">
            <button
              type="button"
              className="text-xs font-medium text-neutral-400 hover:text-white px-3 py-1.5 rounded-full transition"
              onClick={onClose}
            >
              Cancel
            </button>

            {/* Crisp Pure White Pill Button */}
            <button
              type="button"
              disabled={!valid}
              onClick={save}
              className={cx(
                'rounded-full px-5 py-2 text-xs font-bold transition shadow-lg flex items-center gap-1.5 cursor-pointer',
                valid
                  ? 'bg-white text-black hover:bg-neutral-200 active:scale-95'
                  : 'bg-white/20 text-white/40 cursor-not-allowed',
              )}
            >
              <span>{card ? 'Save changes' : 'Create'}</span>
              <kbd className="text-[10px] font-mono px-1 py-0.2 rounded bg-black/10 text-neutral-700">
                Ctrl + Enter
              </kbd>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
