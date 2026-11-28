import { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, Copy, FileText, X } from 'lucide-react';
import { buildWeeklyReview, toWeeklyReviewMarkdown } from '../../lib/tasks/weeklyReview';
import { formatDueLabel } from '../../lib/tasks/recurrence';
import { SPACE_META, type TodoTask, type WorkShift } from '../../lib/tasks/types';
import { cx } from '../../lib/util';

interface WeeklyReviewModalProps {
  open: boolean;
  tasks: TodoTask[];
  shifts: WorkShift[];
  onClose: () => void;
}

export function WeeklyReviewModal({ open, tasks, shifts, onClose }: WeeklyReviewModalProps) {
  const [copied, setCopied] = useState(false);

  const summary = useMemo(() => buildWeeklyReview(tasks, shifts), [tasks, shifts]);
  const markdown = useMemo(() => toWeeklyReviewMarkdown(summary), [summary]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(markdown);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard restriction
    }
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
            aria-label="Weekly Review"
            initial={{ opacity: 0, scale: 0.96, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            className="relative z-10 w-full max-w-2xl max-h-[85vh] flex flex-col rounded-3xl border border-[var(--border-subtle)] bg-[var(--surface-card)] shadow-glass glass-surface overflow-hidden"
          >
            <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-6 py-4">
              <div className="flex items-center gap-2.5">
                <FileText className="h-5 w-5 text-[#D97757]" />
                <div>
                  <h2 className="font-serif text-lg font-semibold text-[var(--text-primary)]">
                    Weekly Roundup
                  </h2>
                  <p className="text-[11px] font-mono text-[var(--text-tertiary)]">
                    {summary.weekStart} to {summary.weekEnd}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleCopy}
                  className="btn-secondary !min-h-[34px] px-3 text-xs"
                >
                  {copied ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
                  {copied ? 'Copied' : 'Copy Markdown'}
                </button>
                <button type="button" onClick={onClose} aria-label="Close weekly review" className="icon-btn !h-9 !w-9">
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-6 scrollbar-thin">
              {/* Stats Row */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-base)]/60 p-3">
                  <div className="text-[10px] font-mono uppercase tracking-wider text-[var(--text-tertiary)]">Done</div>
                  <div className="font-mono text-xl font-bold text-emerald-600 dark:text-emerald-400">
                    {summary.doneTasks.length}
                  </div>
                </div>
                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-base)]/60 p-3">
                  <div className="text-[10px] font-mono uppercase tracking-wider text-[var(--text-tertiary)]">Overdue</div>
                  <div className="font-mono text-xl font-bold text-rose-600 dark:text-rose-400">
                    {summary.overdueTasks.length}
                  </div>
                </div>
                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-base)]/60 p-3">
                  <div className="text-[10px] font-mono uppercase tracking-wider text-[var(--text-tertiary)]">Upcoming 7d</div>
                  <div className="font-mono text-xl font-bold text-[var(--text-primary)]">
                    {summary.upcomingTasks.length}
                  </div>
                </div>
                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-base)]/60 p-3">
                  <div className="text-[10px] font-mono uppercase tracking-wider text-[var(--text-tertiary)]">Focus</div>
                  <div className="font-mono text-xl font-bold text-[#D97757]">
                    {summary.totalFocusedMinutes}m
                  </div>
                </div>
              </div>

              {/* Done This Week */}
              <section className="space-y-2">
                <h3 className="text-xs font-mono uppercase tracking-wider font-bold text-[var(--text-secondary)]">
                  Done This Week
                </h3>
                {summary.doneTasks.length === 0 ? (
                  <p className="text-xs text-[var(--text-tertiary)]">No completed tasks logged in the past 7 days.</p>
                ) : (
                  <ul className="space-y-1.5">
                    {summary.doneTasks.map((t) => (
                      <li key={t.id} className="flex items-center justify-between gap-2 text-sm">
                        <span className="text-[var(--text-primary)] truncate">
                          <span className="text-emerald-500 mr-1.5">✓</span>
                          {t.title}
                        </span>
                        {t.space && (
                        <span className={cx('rounded-full border px-2 py-0.5 text-[10px] font-mono shrink-0', SPACE_META[t.space]?.pillClass ?? 'border-[var(--border-subtle)] text-[var(--text-secondary)]')}>
                          {SPACE_META[t.space]?.label ?? t.space}
                        </span>
                      )}
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              <hr className="border-[var(--border-subtle)]" />

              {/* Overdue */}
              <section className="space-y-2">
                <h3 className="text-xs font-mono uppercase tracking-wider font-bold text-rose-600 dark:text-rose-400">
                  Overdue &amp; Needs Attention
                </h3>
                {summary.overdueTasks.length === 0 ? (
                  <p className="text-xs text-[var(--text-tertiary)]">Zero overdue tasks.</p>
                ) : (
                  <ul className="space-y-1.5">
                    {summary.overdueTasks.map((t) => (
                      <li key={t.id} className="flex items-center justify-between gap-2 text-sm">
                        <span className="text-[var(--text-primary)] truncate">{t.title}</span>
                        <span className="text-xs font-mono text-rose-500 shrink-0">
                          {formatDueLabel(t.dueDate, t.dueTime, summary.weekEnd)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              <hr className="border-[var(--border-subtle)]" />

              {/* Upcoming Next 7 Days */}
              <section className="space-y-2">
                <h3 className="text-xs font-mono uppercase tracking-wider font-bold text-[var(--text-secondary)]">
                  Upcoming Next 7 Days
                </h3>
                {summary.upcomingTasks.length === 0 ? (
                  <p className="text-xs text-[var(--text-tertiary)]">No upcoming dated tasks in the next 7 days.</p>
                ) : (
                  <ul className="space-y-1.5">
                    {summary.upcomingTasks.map((t) => (
                      <li key={t.id} className="flex items-center justify-between gap-2 text-sm">
                        <span className="text-[var(--text-primary)] truncate">{t.title}</span>
                        <span className="text-xs font-mono text-[var(--text-tertiary)] shrink-0">
                          {formatDueLabel(t.dueDate, t.dueTime, summary.weekEnd)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
