import { useEffect, useState } from 'react';
import { RotateCcw, Settings2, Trash2 } from 'lucide-react';
import { Modal } from './Modal';
import type { Deck } from '../types';
import { useStore } from '../store/StoreContext';
import { useToast } from '../store/ToastContext';

interface DeckSettingsModalProps {
  open: boolean;
  deck: Deck | undefined;
  onClose: () => void;
  onDeleted?: () => void;
}

export function DeckSettingsModal({ open, deck, onClose, onDeleted }: DeckSettingsModalProps) {
  const store = useStore();
  const toast = useToast();
  const [name, setName] = useState('');
  const [folderId, setFolderId] = useState<string>('');
  const [newPerDay, setNewPerDay] = useState(20);
  const [reviewsPerDay, setReviewsPerDay] = useState(200);
  const [confirm, setConfirm] = useState<'reset' | 'delete' | null>(null);

  useEffect(() => {
    if (open && deck) {
      setName(deck.name);
      setFolderId(deck.folderId || '');
      setNewPerDay(deck.settings.newPerDay);
      setReviewsPerDay(deck.settings.reviewsPerDay);
      setConfirm(null);
    }
  }, [open, deck]);

  if (!deck) return null;

  const save = () => {
    store.updateDeckMeta(deck.id, {
      name,
      folderId: folderId || undefined,
      settings: {
        newPerDay: Math.max(0, Math.min(9999, Math.round(newPerDay) || 0)),
        reviewsPerDay: Math.max(0, Math.min(99999, Math.round(reviewsPerDay) || 0)),
      },
    });
    toast.push('Deck settings saved');
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      icon={<Settings2 className="h-5 w-5" />}
      title="Deck settings"
      subtitle={`${deck.cards.length} cards${deck.source ? ` · from ${deck.source}` : ''}`}
      footer={
        <>
          <button className="btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button className="btn-primary" onClick={save} disabled={!name.trim()}>
            Save changes
          </button>
        </>
      }
    >
      <div className="space-y-5">
        <label className="block">
          <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-500">Deck name</span>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && save()} />
        </label>

        <label className="block">
          <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-500">Course Folder</span>
          <select className="input cursor-pointer" value={folderId} onChange={(e) => setFolderId(e.target.value)}>
            <option value="">No Course (Standalone)</option>
            {store.folders.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
        </label>

        <div className="grid grid-cols-2 gap-4">
          <label className="block">
            <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-500">New cards / day</span>
            <input type="number" min={0} className="input" value={newPerDay} onChange={(e) => setNewPerDay(Number(e.target.value))} />
          </label>
          <label className="block">
            <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-500">Max reviews / day</span>
            <input type="number" min={0} className="input" value={reviewsPerDay} onChange={(e) => setReviewsPerDay(Number(e.target.value))} />
          </label>
        </div>

        <div className="rounded-2xl border border-rose-200 bg-rose-50/50 p-4 dark:border-rose-500/20 dark:bg-rose-500/5">
          <p className="text-sm font-bold text-rose-700 dark:text-rose-300">Danger zone</p>
          {confirm === null && (
            <div className="mt-3 flex flex-wrap gap-2">
              <button className="btn-secondary !py-2 text-xs" onClick={() => setConfirm('reset')}>
                <RotateCcw className="h-4 w-4" /> Reset all progress
              </button>
              <button className="btn-secondary !py-2 text-xs text-rose-600 dark:text-rose-400" onClick={() => setConfirm('delete')}>
                <Trash2 className="h-4 w-4" /> Delete deck
              </button>
            </div>
          )}
          {confirm && (
            <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
              <span className="flex-1 text-slate-600 dark:text-slate-300">
                {confirm === 'reset'
                  ? 'All cards become New again and their history is cleared.'
                  : `Permanently delete “${deck.name}” and its ${deck.cards.length} cards?`}
              </span>
              <button className="btn-ghost !py-2 text-xs" onClick={() => setConfirm(null)}>
                Cancel
              </button>
              <button
                className="btn-danger !py-2 text-xs"
                onClick={() => {
                  if (confirm === 'reset') {
                    store.resetCards(deck.id, 'all');
                    toast.push('Progress reset - all cards are new again', { kind: 'info' });
                    setConfirm(null);
                  } else {
                    store.deleteDeck(deck.id);
                    toast.push(`Deleted “${deck.name}”`, { kind: 'info' });
                    onClose();
                    onDeleted?.();
                  }
                }}
              >
                {confirm === 'reset' ? 'Reset progress' : 'Delete deck'}
              </button>
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}
