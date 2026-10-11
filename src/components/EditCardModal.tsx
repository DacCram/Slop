import { useEffect, useState } from 'react';
import { EyeOff, Layers, Pencil, Trash2 } from 'lucide-react';
import { Modal } from './Modal';
import { AutoResizeTextarea } from './AutoResizeTextarea';
import type { SRSCard } from '../types';

interface EditCardModalProps {
  open: boolean;
  card: SRSCard | null;
  onClose: () => void;
  onSave: (patch: { front: string; back: string; tags: string[]; hidden?: boolean }) => void;
  onDelete?: () => void;
  onOpenEditor?: (cardId: string) => void;
}

export const parseTags = (s: string) =>
  Array.from(new Set(s.split(/[\s,]+/).map((t) => t.trim().replace(/^#/, '')).filter(Boolean)));

export function EditCardModal({ open, card, onClose, onSave, onDelete, onOpenEditor }: EditCardModalProps) {
  const [front, setFront] = useState('');
  const [back, setBack] = useState('');
  const [tags, setTags] = useState('');
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    if (open && card) {
      setFront(card.front);
      setBack(card.back);
      setTags((card.tags ?? []).join(' '));
      setHidden(!!card.hidden);
    }
  }, [open, card]);

  const valid = front.trim().length > 0 && back.trim().length > 0;
  const save = () => {
    if (!valid) return;
    onSave({ front: front.trim(), back: back.trim(), tags: parseTags(tags), hidden });
  };

  const handleOpenFullEditor = () => {
    if (onOpenEditor && card) {
      if (valid && (front !== card.front || back !== card.back || hidden !== !!card.hidden)) {
        onSave({ front: front.trim(), back: back.trim(), tags: parseTags(tags), hidden });
      }
      onClose();
      onOpenEditor(card.id);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      icon={<Pencil className="h-5 w-5" />}
      title="Edit card"
      subtitle="Changes keep the card's review history."
      footer={
        <>
          {onDelete && (
            <button
              type="button"
              className="btn-ghost mr-auto text-rose-500 hover:text-rose-600 hover:bg-rose-500/10 dark:text-rose-400 dark:hover:text-rose-300"
              onClick={onDelete}
            >
              <Trash2 className="h-4 w-4" /> Delete
            </button>
          )}

          {onOpenEditor && card && (
            <button
              type="button"
              className="btn-secondary !h-9 !py-1 text-xs font-semibold flex items-center gap-1.5 mr-auto hover:border-[var(--accent-primary)] group transition-all"
              onClick={handleOpenFullEditor}
              title="Open this card in the full deck table editor (Alt+E or Ctrl+Shift+E)"
            >
              <Layers className="h-3.5 w-3.5 text-[var(--accent-primary)] transition-transform group-hover:scale-110" />
              <span>Full Deck Editor</span>
              <kbd className="kbd !text-[10px] !py-0 !px-1">Alt E</kbd>
            </button>
          )}

          <button type="button" className="btn-ghost text-xs" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn-primary text-xs" disabled={!valid} onClick={save}>
            Save <kbd className="kbd !border-white/30 !bg-white/10 !text-white/80 !text-[10px]">Ctrl ↵</kbd>
          </button>
        </>
      }
    >
      <div
        className="space-y-4"
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            save();
          } else if ((e.key === 'e' || e.key === 'E') && (e.altKey || (e.ctrlKey && e.shiftKey))) {
            e.preventDefault();
            handleOpenFullEditor();
          }
        }}
      >
        <label className="block">
          <span className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
            Front / Question
          </span>
          <AutoResizeTextarea
            className="input min-h-[4.5rem] font-sans text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] whitespace-pre-wrap leading-relaxed shadow-xs"
            value={front}
            onChange={(e) => setFront(e.target.value)}
            data-autofocus
          />
        </label>
        <label className="block">
          <span className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
            Back / Answer
          </span>
          <AutoResizeTextarea
            className="input min-h-[4.5rem] font-sans text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] whitespace-pre-wrap leading-relaxed shadow-xs"
            value={back}
            onChange={(e) => setBack(e.target.value)}
          />
        </label>
        <label className="block">
          <span className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
            Tags (space or comma separated)
          </span>
          <input
            className="input text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
            placeholder="e.g. chapter1 ratios"
            value={tags}
            onChange={(e) => setTags(e.target.value)}
          />
        </label>

        {/* Hide from flashcards & learn queue */}
        <label className="flex items-center justify-between p-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)] cursor-pointer transition select-none">
          <div className="flex items-center gap-2.5">
            <EyeOff className={`h-4 w-4 ${hidden ? 'text-amber-500' : 'text-[var(--text-muted)]'}`} />
            <div>
              <p className="text-xs font-semibold text-[var(--text-primary)]">
                Hide from flashcards & learn
              </p>
              <p className="text-[11px] text-[var(--text-muted)]">
                Card remains searchable but will not appear in casual study, SRS review, or match games.
              </p>
            </div>
          </div>
          <input
            type="checkbox"
            checked={hidden}
            onChange={(e) => setHidden(e.target.checked)}
            className="h-4 w-4 rounded border-[var(--border-subtle)] text-[var(--accent-primary)] focus:ring-[var(--accent-primary)] cursor-pointer"
          />
        </label>
      </div>
    </Modal>
  );
}
