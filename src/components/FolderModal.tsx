import { useState, useEffect } from 'react';
import { FileSpreadsheet, Trash2 } from 'lucide-react';
import type { Folder, FolderSettings } from '../types';
import { Modal } from './Modal';
import { cx } from '../lib/util';

export const FOLDER_COLORS = [
  { key: 'indigo', label: 'Indigo', bg: 'bg-indigo-500', text: 'text-indigo-400', border: 'border-indigo-500/30', bgSubtle: 'bg-indigo-500/10 dark:bg-indigo-500/15' },
  { key: 'violet', label: 'Violet', bg: 'bg-violet-500', text: 'text-violet-400', border: 'border-violet-500/30', bgSubtle: 'bg-violet-500/10 dark:bg-violet-500/15' },
  { key: 'emerald', label: 'Emerald', bg: 'bg-emerald-500', text: 'text-emerald-400', border: 'border-emerald-500/30', bgSubtle: 'bg-emerald-500/10 dark:bg-emerald-500/15' },
  { key: 'amber', label: 'Amber', bg: 'bg-amber-500', text: 'text-amber-400', border: 'border-amber-500/30', bgSubtle: 'bg-amber-500/10 dark:bg-amber-500/15' },
  { key: 'rose', label: 'Rose', bg: 'bg-rose-500', text: 'text-rose-400', border: 'border-rose-500/30', bgSubtle: 'bg-rose-500/10 dark:bg-rose-500/15' },
  { key: 'cyan', label: 'Cyan', bg: 'bg-cyan-500', text: 'text-cyan-400', border: 'border-cyan-500/30', bgSubtle: 'bg-cyan-500/10 dark:bg-cyan-500/15' },
  { key: 'blue', label: 'Blue', bg: 'bg-blue-500', text: 'text-blue-400', border: 'border-blue-500/30', bgSubtle: 'bg-blue-500/10 dark:bg-blue-500/15' },
];

export function getFolderColor(colorKey?: string) {
  return FOLDER_COLORS.find((c) => c.key === colorKey) || FOLDER_COLORS[0];
}


interface FolderModalProps {
  open: boolean;
  folder?: Folder;
  onClose: () => void;
  onSave: (name: string, color: string, description?: string, settings?: FolderSettings) => void;
  onDelete?: (id: string) => void;
  onOpenAiExport?: (folder: Folder) => void;
}

export function FolderModal({ open, folder, onClose, onSave, onDelete, onOpenAiExport }: FolderModalProps) {
  const [name, setName] = useState('');
  const [color, setColor] = useState('indigo');
  const [description, setDescription] = useState('');
  const [newPerDay, setNewPerDay] = useState(20);
  const [examDate, setExamDate] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    setConfirmDelete(false);
    if (folder) {
      setName(folder.name);
      setColor(folder.color || 'indigo');
      setDescription(folder.description || '');
      setNewPerDay(folder.settings?.newPerDay ?? 20);
      setExamDate(folder.settings?.examDate || '');
    } else {
      setName('');
      setColor('indigo');
      setDescription('');
      setNewPerDay(20);
      setExamDate('');
    }
  }, [folder, open]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    onSave(name.trim(), color, description.trim() || undefined, {
      newPerDay: Math.max(0, Math.min(9999, Math.round(newPerDay) || 0)),
      examDate: examDate ? examDate : undefined,
    });
    onClose();
  };

  return (
    <Modal open={open} onClose={onClose} title={folder ? 'Edit Course' : 'New Course'} size="sm">
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1.5">
            Course Name
          </label>
          <input
            type="text"
            className="input"
            placeholder="e.g. Financial Accounting, Commercial Law..."
            value={name}
            onChange={(e) => setName(e.target.value)}
            autoFocus
            required
          />
        </div>

        <div>
          <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1.5">
            Description (Optional)
          </label>
          <textarea
            className="input min-h-[70px] resize-none"
            placeholder="e.g. Core principles, balance sheet equations, and exam prep..."
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={2}
          />
        </div>

        <div>
          <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1.5">
            Daily New Cards Limit
          </label>
          <input
            type="number"
            min={0}
            max={9999}
            className="input"
            value={newPerDay}
            onChange={(e) => setNewPerDay(Math.max(0, Number(e.target.value) || 0))}
          />
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            Daily new cards cap across all decks in this course (default: 20).
          </p>
        </div>

        <div>
          <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1.5">
            Target Exam Date (Optional) <span className="normal-case text-[var(--text-muted)] font-normal">(YYYY-MM-DD)</span>
          </label>
          <input
            type="date"
            placeholder="YYYY-MM-DD"
            className="input"
            value={examDate}
            onChange={(e) => setExamDate(e.target.value)}
          />
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            Setting an exam date calculates your required daily new card pace and mastery retention readiness.
          </p>
        </div>

        <div>
          <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2">
            Badge Accent Color
          </label>
          <div className="flex flex-wrap items-center gap-2">
            {FOLDER_COLORS.map((c) => (
              <button
                key={c.key}
                type="button"
                onClick={() => setColor(c.key)}
                className={cx(
                  'h-11 w-11 sm:h-7 sm:w-7 rounded-full transition-transform',
                  c.bg,
                  color === c.key ? 'scale-110 ring-2 ring-white ring-offset-2 ring-offset-[#121215]' : 'opacity-70 hover:opacity-100',
                )}
                title={c.label}
              />
            ))}
          </div>
        </div>

        {folder && onOpenAiExport && (
          <div className="pt-2 border-t border-stone-200/60 dark:border-stone-800/80">
            <div className="rounded-lg border border-stone-200 dark:border-stone-800 bg-[var(--surface-base)] p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="space-y-0.5 text-xs">
                <p className="font-semibold text-[var(--text-primary)]">AI Folder CSV Export &amp; Sync</p>
                <p className="text-[11px] text-[var(--text-secondary)]">
                  Export all cards (including hidden) to CSV for an AI assistant and re-import edits without altering SRS progress.
                </p>
              </div>
              <button
                type="button"
                data-testid="folder-modal-export-csv-btn"
                onClick={() => {
                  onClose();
                  onOpenAiExport(folder);
                }}
                className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-md border border-stone-300 dark:border-stone-700 bg-[var(--surface-card)] px-3 py-2 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--accent)] transition duration-150 cursor-pointer"
              >
                <FileSpreadsheet className="h-3.5 w-3.5 text-[var(--accent)]" />
                <span>Export CSV</span>
              </button>
            </div>
          </div>
        )}

        {confirmDelete && folder && onDelete ? (
          <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 space-y-2">
            <p className="text-xs text-rose-300 font-medium">
              Delete course &ldquo;{folder.name}&rdquo;? This will permanently delete this course and all associated decks and cards.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  onDelete(folder.id);
                  onClose();
                }}
                className="btn-danger min-h-[44px] sm:min-h-0 !py-1.5 !px-3 text-xs"
              >
                Confirm Delete
              </button>
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                className="btn-secondary min-h-[44px] sm:min-h-0 !py-1.5 !px-3 text-xs"
              >
                Cancel
              </button>
            </div>
          </div>
        ) : null}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-4 border-t border-slate-200/60 dark:border-white/10">
          {folder && onDelete && !confirmDelete ? (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              className="btn-ghost !text-rose-400 hover:!bg-rose-500/10 min-h-[44px] sm:min-h-0 text-xs flex items-center gap-1.5"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Delete Course
            </button>
          ) : (
            <span />
          )}

          <div className="flex items-center gap-2">
            <button type="button" onClick={onClose} className="btn-secondary min-h-[44px] sm:min-h-0 !py-2 !px-3 text-xs">
              Cancel
            </button>
            <button type="submit" disabled={!name.trim()} className="btn-primary min-h-[44px] sm:min-h-0 !py-2 !px-4 text-xs">
              {folder ? 'Save Changes' : 'Create Course'}
            </button>
          </div>
        </div>
      </form>
    </Modal>
  );
}
