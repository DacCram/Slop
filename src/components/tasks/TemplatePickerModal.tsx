import { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { BookOpen, CheckSquare, Layers, X } from 'lucide-react';
import type { Deck } from '../../types';
import {
  TASK_TEMPLATES,
  createTaskFromTemplate,
  type TaskTemplateId,
} from '../../lib/tasks/templates';
import type { TodoTask } from '../../lib/tasks/types';
import { cx } from '../../lib/util';
import { GlassDatePopover } from './GlassDatePopover';
import { GlassSelect } from './GlassSelect';

interface TemplatePickerModalProps {
  open: boolean;
  decks: Deck[];
  onClose: () => void;
  onCreateTask: (task: TodoTask) => void;
}

export function TemplatePickerModal({
  open,
  decks,
  onClose,
  onCreateTask,
}: TemplatePickerModalProps) {
  const [selectedId, setSelectedId] = useState<TaskTemplateId>('exam-prep');
  const [title, setTitle] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [linkedDeckId, setLinkedDeckId] = useState('');

  const selected = TASK_TEMPLATES.find((t) => t.id === selectedId) ?? TASK_TEMPLATES[0];

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const task = createTaskFromTemplate(selectedId, {
      title: title.trim() || selected.defaultTitle,
      dueDate: dueDate || undefined,
      linkedDeckId: linkedDeckId || null,
    });
    onCreateTask(task);
    setTitle('');
    setDueDate('');
    setLinkedDeckId('');
    onClose();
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
            aria-label="Task Templates"
            initial={{ opacity: 0, scale: 0.96, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            className="relative z-10 w-full max-w-lg max-h-[88dvh] overflow-y-auto rounded-3xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-6 shadow-glass glass-surface space-y-4"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Layers className="h-5 w-5 text-[var(--accent)]" />
                <h2 className="font-serif text-lg font-semibold text-[var(--text-primary)]">
                  Task Templates
                </h2>
              </div>
              <button type="button" onClick={onClose} aria-label="Close templates" className="icon-btn !h-9 !w-9">
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-2">
              {TASK_TEMPLATES.map((tpl) => (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => setSelectedId(tpl.id)}
                  className={cx(
                    'rounded-xl border p-2.5 text-left transition cursor-pointer',
                    selectedId === tpl.id
                      ? 'border-[var(--accent)] bg-[var(--accent-subtle)] text-[var(--text-primary)]'
                      : 'border-[var(--border-subtle)] bg-[var(--surface-base)]/50 text-[var(--text-secondary)] hover:border-[var(--border-strong)]',
                  )}
                >
                  <div className="text-xs font-semibold">{tpl.name}</div>
                  <div className="text-[10px] font-mono text-[var(--text-tertiary)] mt-0.5">
                    {tpl.subtasks.length} steps
                  </div>
                </button>
              ))}
            </div>

            <p className="text-xs text-[var(--text-secondary)]">{selected.description}</p>

            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-base)]/50 p-3 space-y-1">
              <div className="text-[10px] font-mono uppercase tracking-wider text-[var(--text-tertiary)] mb-1">
                Included Subtasks
              </div>
              {selected.subtasks.map((s, idx) => (
                <div key={idx} className="flex items-center gap-2 text-xs text-[var(--text-primary)]">
                  <CheckSquare className="h-3.5 w-3.5 text-[var(--accent)] shrink-0" />
                  <span>{s}</span>
                </div>
              ))}
            </div>

            <form onSubmit={handleSubmit} className="space-y-3">
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={`Title (default: ${selected.defaultTitle})`}
                className="input"
              />

              <div className="flex flex-wrap items-center gap-2">
                <GlassDatePopover
                  dueDate={dueDate || undefined}
                  onChange={(next) => setDueDate(next.dueDate ?? '')}
                  ariaLabel="Template due date"
                />
                <GlassSelect
                  value={linkedDeckId}
                  onChange={setLinkedDeckId}
                  options={[
                    { value: '', label: 'Optional: link a deck' },
                    ...decks.map((d) => ({ value: d.id, label: d.name })),
                  ]}
                  icon={<BookOpen className="h-3.5 w-3.5" />}
                  ariaLabel="Link deck"
                />
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <button type="button" onClick={onClose} className="btn-ghost text-xs">
                  Cancel
                </button>
                <button type="submit" className="btn-primary text-xs">
                  Create from Template
                </button>
              </div>
            </form>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
