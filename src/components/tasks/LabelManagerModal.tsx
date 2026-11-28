import { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { X } from 'lucide-react';
import {
  LABEL_COLOR_META,
  type LabelColorKey,
  type TaskLabel,
} from '../../lib/tasks/types';
import { cx } from '../../lib/util';
import { AnimatedMenuIcon } from '../AnimatedMenuIcon';

interface LabelManagerModalProps {
  open: boolean;
  labels: TaskLabel[];
  onClose: () => void;
  onAddLabel: (input: { name: string; color: LabelColorKey }) => void;
  onUpdateLabel: (id: string, patch: Partial<Pick<TaskLabel, 'name' | 'color'>>) => void;
  onDeleteLabel: (id: string) => void;
}

const COLOR_KEYS: LabelColorKey[] = [
  'coral',
  'sky',
  'emerald',
  'amber',
  'violet',
  'rose',
  'teal',
  'slate',
];

export function LabelManagerModal({
  open,
  labels,
  onClose,
  onAddLabel,
  onUpdateLabel,
  onDeleteLabel,
}: LabelManagerModalProps) {
  const [newName, setNewName] = useState('');
  const [newColor, setNewColor] = useState<LabelColorKey>('violet');

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) return;
    onAddLabel({ name: trimmed, color: newColor });
    setNewName('');
  };

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/60 backdrop-blur-sm"
          />

          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label="Manage Labels"
            initial={{ opacity: 0, scale: 0.96, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            className="relative z-10 w-full max-w-md max-h-[85dvh] overflow-y-auto rounded-3xl border border-[var(--border-strong)] bg-[var(--surface-card)] p-5 shadow-glass glass-surface space-y-4"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <AnimatedMenuIcon type="tag" className="h-4 w-4 text-[var(--accent)]" />
                <h2 className="font-serif text-lg font-semibold text-[var(--text-primary)]">
                  Labels
                </h2>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close labels"
                className="icon-btn !h-8 !w-8"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleCreate} className="space-y-2.5">
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="New label name..."
                  aria-label="New label name"
                  className="flex-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-3 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] outline-none focus:border-[var(--accent)]/50"
                />
                <button
                  type="submit"
                  disabled={!newName.trim()}
                  className="menu-item-interactive inline-flex h-9 items-center gap-1 rounded-xl bg-[var(--accent-primary)] px-3 text-xs font-semibold text-[var(--accent-foreground)] disabled:opacity-40 cursor-pointer"
                >
                  <AnimatedMenuIcon type="plus" className="h-3.5 w-3.5" />
                  Add
                </button>
              </div>

              <div className="flex items-center gap-1.5">
                {COLOR_KEYS.map((ck) => (
                  <button
                    key={ck}
                    type="button"
                    aria-label={`Color ${ck}`}
                    onClick={() => setNewColor(ck)}
                    className={cx(
                      'h-5 w-5 rounded-full transition cursor-pointer flex items-center justify-center',
                      LABEL_COLOR_META[ck].dotClass,
                      newColor === ck && 'ring-2 ring-[var(--text-primary)] ring-offset-2 ring-offset-[var(--surface-card)]',
                    )}
                  />
                ))}
              </div>
            </form>

            <div className="space-y-2 pt-2 border-t border-[var(--border-subtle)]">
              {labels.length === 0 ? (
                <div className="py-4 text-center text-xs text-[var(--text-tertiary)]">
                  No labels yet
                </div>
              ) : (
                labels.map((lbl) => (
                  <div
                    key={lbl.id}
                    className="flex items-center gap-2 rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-3 py-2"
                  >
                    <button
                      type="button"
                      title="Cycle color"
                      aria-label={`Change color for ${lbl.name}`}
                      onClick={() => {
                        const idx = COLOR_KEYS.indexOf(lbl.color);
                        const nextColor = COLOR_KEYS[(idx + 1) % COLOR_KEYS.length];
                        onUpdateLabel(lbl.id, { color: nextColor });
                      }}
                      className={cx(
                        'h-3.5 w-3.5 rounded-full shrink-0 cursor-pointer transition-transform hover:scale-110',
                        (LABEL_COLOR_META[lbl.color] ?? LABEL_COLOR_META.slate).dotClass,
                      )}
                    />
                    <input
                      type="text"
                      defaultValue={lbl.name}
                      aria-label={`Edit label ${lbl.name}`}
                      onBlur={(e) => {
                        const nextName = e.target.value.trim();
                        if (nextName && nextName !== lbl.name) {
                          onUpdateLabel(lbl.id, { name: nextName });
                        } else {
                          e.target.value = lbl.name;
                        }
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          (e.target as HTMLInputElement).blur();
                        }
                      }}
                      className="flex-1 min-w-0 bg-transparent text-xs font-medium text-[var(--text-primary)] outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => onDeleteLabel(lbl.id)}
                      aria-label={`Delete label ${lbl.name}`}
                      className="menu-item-interactive h-7 w-7 inline-flex items-center justify-center rounded-lg text-[var(--text-tertiary)] hover:text-rose-500 hover:bg-rose-500/10 cursor-pointer shrink-0"
                    >
                      <AnimatedMenuIcon type="trash" className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
