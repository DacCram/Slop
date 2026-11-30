import { useEffect, useState } from 'react';
import { RotateCcw, Trash2 } from 'lucide-react';
import { Modal } from './Modal';
import { useStore } from '../store/StoreContext';
import { useToast } from '../store/ToastContext';
import {
  emptyRecycleBin,
  getRecycleBinDaysRemaining,
  loadRecycleBin,
  permanentlyDeleteFromRecycleBin,
  type TrashedDeck,
} from '../lib/backup/recycleBin';

interface RecycleBinModalProps {
  open: boolean;
  onClose: () => void;
}

export function RecycleBinModal({ open, onClose }: RecycleBinModalProps) {
  const store = useStore();
  const toast = useToast();
  const [items, setItems] = useState<TrashedDeck[]>([]);
  const [confirmEmpty, setConfirmEmpty] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const refresh = () => {
    setItems(loadRecycleBin());
  };

  useEffect(() => {
    if (open) {
      refresh();
      setConfirmEmpty(false);
      setConfirmDeleteId(null);
    }
  }, [open]);

  const handleRestore = (entry: TrashedDeck) => {
    const restored = store.restoreTrashedDeck(entry.deck.id);
    if (restored) {
      toast.push(`Restored “${restored.name}” (${restored.cards.length} cards)`, { kind: 'success' });
      refresh();
    }
  };

  const handlePermanentDelete = (deckId: string, name: string) => {
    permanentlyDeleteFromRecycleBin(deckId);
    setConfirmDeleteId(null);
    toast.push(`Permanently deleted “${name}”`, { kind: 'info' });
    refresh();
  };

  const handleEmptyAll = () => {
    emptyRecycleBin();
    setConfirmEmpty(false);
    toast.push('Recycle bin emptied', { kind: 'info' });
    refresh();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      icon={<Trash2 className="h-5 w-5" />}
      title="Recycle Bin"
      size="lg"
      subtitle="Deleted decks are kept for 30 days with all card progress intact."
      footer={
        <div className="flex w-full items-center justify-between gap-3">
          {items.length > 0 ? (
            confirmEmpty ? (
              <div className="flex items-center gap-2 text-xs">
                <span className="text-[var(--text-secondary)]">Permanently erase all {items.length} decks?</span>
                <button
                  type="button"
                  onClick={handleEmptyAll}
                  data-testid="recycle-bin-confirm-empty-btn"
                  className="rounded-md bg-rose-600 px-2.5 py-1.5 font-semibold text-white hover:bg-rose-500 transition duration-150 cursor-pointer"
                >
                  Erase all
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmEmpty(false)}
                  className="btn-ghost !py-1.5 text-xs"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmEmpty(true)}
                data-testid="recycle-bin-empty-btn"
                className="btn-ghost !py-1.5 text-xs text-rose-600 dark:text-rose-400"
              >
                Empty bin
              </button>
            )
          ) : (
            <span />
          )}
          <button type="button" className="btn-ghost" onClick={onClose}>
            Close
          </button>
        </div>
      }
    >
      {items.length === 0 ? (
        <div
          data-testid="recycle-bin-empty-state"
          className="py-10 text-center border-y border-stone-200 dark:border-stone-800"
        >
          <p className="text-sm font-medium text-[var(--text-primary)]">Recycle bin is empty</p>
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            When you delete a deck, it lands here for 30 days before permanent removal.
          </p>
        </div>
      ) : (
        <div className="divide-y divide-stone-200 dark:divide-stone-800 border-y border-stone-200 dark:border-stone-800">
          {items.map((entry) => {
            const daysLeft = getRecycleBinDaysRemaining(entry.expiresAt);
            const deletedDate = new Date(entry.deletedAt).toLocaleDateString(undefined, {
              month: 'short',
              day: 'numeric',
            });
            const isConfirmingDelete = confirmDeleteId === entry.deck.id;

            return (
              <div
                key={entry.deck.id}
                data-testid={`recycle-bin-item-${entry.deck.id}`}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 py-3.5"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <p className="truncate text-sm font-semibold text-[var(--text-primary)]">
                      {entry.deck.name}
                    </p>
                    {entry.originalFolderName && (
                      <span className="shrink-0 rounded-md border border-stone-200 dark:border-stone-800 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
                        {entry.originalFolderName}
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                    {entry.deck.cards.length} cards · deleted {deletedDate} · {daysLeft}d left
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {isConfirmingDelete ? (
                    <>
                      <button
                        type="button"
                        onClick={() => handlePermanentDelete(entry.deck.id, entry.deck.name)}
                        data-testid={`recycle-bin-confirm-delete-${entry.deck.id}`}
                        className="rounded-md bg-rose-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-rose-500 transition duration-150 cursor-pointer"
                      >
                        Delete forever
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="btn-ghost !py-1.5 text-xs"
                      >
                        Cancel
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => handleRestore(entry)}
                        data-testid={`recycle-bin-restore-${entry.deck.id}`}
                        className="inline-flex items-center gap-1.5 rounded-md border border-stone-300 dark:border-stone-700 bg-[var(--surface-card)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--accent)] hover:text-[var(--accent)] transition duration-150 cursor-pointer"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        Restore
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(entry.deck.id)}
                        data-testid={`recycle-bin-delete-${entry.deck.id}`}
                        className="rounded-md p-1.5 text-[var(--text-muted)] hover:text-rose-500 transition duration-150 cursor-pointer"
                        title="Delete forever"
                        aria-label={`Delete ${entry.deck.name} forever`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </Modal>
  );
}
