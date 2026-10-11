import { useState, useEffect } from 'react';
import type { Deck, Folder as FolderType } from '../types';
import { Modal } from './Modal';

interface AssignFolderModalProps {
  open: boolean;
  deck: Deck | null;
  folders: FolderType[];
  onClose: () => void;
  onAssign: (deckId: string, folderId?: string) => void;
}

export function AssignFolderModal({ open, deck, folders, onClose, onAssign }: AssignFolderModalProps) {
  const [selectedFolderId, setSelectedFolderId] = useState<string>('');

  useEffect(() => {
    if (deck) {
      setSelectedFolderId(deck.folderId || '');
    }
  }, [deck, open]);

  if (!deck) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onAssign(deck.id, selectedFolderId || undefined);
    onClose();
  };

  return (
    <Modal open={open} onClose={onClose} title="Assign to Course Folder" size="sm">
      <form onSubmit={handleSubmit} className="space-y-4">
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Assign <span className="font-serif font-bold text-slate-800 dark:text-slate-200">{deck.name}</span> to a course folder to organize your study sets.
        </p>

        <div>
          <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1.5">
            Course Folder
          </label>
          <select
            className="input cursor-pointer"
            value={selectedFolderId}
            onChange={(e) => setSelectedFolderId(e.target.value)}
          >
            <option value="">No Course (Standalone)</option>
            {folders.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center justify-end gap-2 pt-4 border-t border-slate-200/60 dark:border-white/10">
          <button type="button" onClick={onClose} className="btn-secondary !py-2 !px-3 text-xs">
            Cancel
          </button>
          <button type="submit" className="btn-primary !py-2 !px-4 text-xs">
            Save Assignment
          </button>
        </div>
      </form>
    </Modal>
  );
}
