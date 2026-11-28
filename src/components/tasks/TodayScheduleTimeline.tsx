import { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Briefcase, Clock, Trash2, X } from 'lucide-react';
import { srsToday } from '../../lib/date';
import { getShiftsForDate } from '../../lib/tasks/recurrence';
import type { TodoTask, WorkShift } from '../../lib/tasks/types';
import { cx } from '../../lib/util';

const WEEKDAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

interface TodayShiftStripProps {
  tasks: TodoTask[];
  shifts: WorkShift[];
  onManageShifts: () => void;
}

export function TodayShiftStrip({ tasks, shifts, onManageShifts }: TodayShiftStripProps) {
  const todayStr = srsToday();
  const todayShifts = getShiftsForDate(shifts, todayStr);
  const timedTasks = tasks
    .filter((t) => !t.deletedAt && !t.done && t.dueDate === todayStr && Boolean(t.dueTime))
    .sort((a, b) => (a.dueTime ?? '').localeCompare(b.dueTime ?? ''));

  if (todayShifts.length === 0 && timedTasks.length === 0) {
    return null;
  }

  return (
    <div
      data-testid="today-schedule-timeline"
      className="flex flex-wrap items-center gap-1.5 shrink-0"
    >
      {todayShifts.map((s) => (
        <button
          key={s.id}
          type="button"
          onClick={onManageShifts}
          className="inline-flex h-7 items-center gap-1.5 rounded-full border border-amber-500/35 bg-amber-500/10 px-2.5 text-[11px] font-mono text-amber-800 dark:text-amber-300 hover:bg-amber-500/15 transition cursor-pointer"
        >
          <Briefcase className="h-3 w-3 shrink-0" />
          <span>{s.startTime}-{s.endTime}</span>
          <span className="font-sans font-medium">{s.title}</span>
        </button>
      ))}
      {timedTasks.map((t) => (
        <span
          key={t.id}
          className="inline-flex h-7 items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-card)] px-2.5 text-[11px] font-mono text-[var(--text-secondary)]"
        >
          <Clock className="h-3 w-3 shrink-0" />
          <span>{t.dueTime}</span>
          <span className="font-sans max-w-[120px] truncate">{t.title}</span>
        </span>
      ))}
    </div>
  );
}

interface ShiftsModalProps {
  open: boolean;
  shifts: WorkShift[];
  onClose: () => void;
  onUpsertShift: (shift: Omit<WorkShift, 'id' | 'updatedAt'> & { id?: string }) => void;
  onDeleteShift: (id: string) => void;
}

export function ShiftsModal({
  open,
  shifts,
  onClose,
  onUpsertShift,
  onDeleteShift,
}: ShiftsModalProps) {
  const [shiftTitle, setShiftTitle] = useState('Code Ninjas');
  const [shiftStart, setShiftStart] = useState('16:00');
  const [shiftEnd, setShiftEnd] = useState('19:00');
  const [shiftMode, setShiftMode] = useState<'recurring' | 'once'>('recurring');
  const [shiftDate, setShiftDate] = useState(() => srsToday());
  const [shiftDays, setShiftDays] = useState<number[]>([1, 3, 5]);

  const toggleDay = (day: number) => {
    setShiftDays((prev) =>
      prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day].sort(),
    );
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!shiftStart || !shiftEnd) return;
    onUpsertShift({
      title: shiftTitle.trim() || 'Code Ninjas',
      startTime: shiftStart,
      endTime: shiftEnd,
      date: shiftMode === 'once' ? shiftDate : undefined,
      daysOfWeek: shiftMode === 'recurring' ? shiftDays : undefined,
    });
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
            aria-label="Shifts"
            initial={{ opacity: 0, scale: 0.96, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            className="relative z-10 w-full max-w-md max-h-[88dvh] overflow-y-auto rounded-3xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-5 shadow-glass glass-surface space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="font-serif text-lg font-semibold text-[var(--text-primary)]">
                Shifts
              </h2>
              <button type="button" onClick={onClose} aria-label="Close shifts" className="icon-btn !h-8 !w-8">
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-3">
              <div className="grid grid-cols-3 gap-2">
                <input
                  type="text"
                  value={shiftTitle}
                  onChange={(e) => setShiftTitle(e.target.value)}
                  placeholder="Code Ninjas"
                  className="col-span-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-base)] px-3 py-1.5 text-xs"
                />
                <input
                  type="time"
                  value={shiftStart}
                  onChange={(e) => setShiftStart(e.target.value)}
                  aria-label="Shift start time"
                  className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-base)] px-2.5 py-1.5 text-xs font-mono"
                />
                <input
                  type="time"
                  value={shiftEnd}
                  onChange={(e) => setShiftEnd(e.target.value)}
                  aria-label="Shift end time"
                  className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-base)] px-2.5 py-1.5 text-xs font-mono"
                />
                <button type="submit" className="btn-primary !min-h-[34px] text-xs rounded-xl">
                  Add
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => setShiftMode('recurring')}
                  className={cx(
                    'rounded-full px-2.5 py-1 border text-[11px] cursor-pointer',
                    shiftMode === 'recurring'
                      ? 'border-[var(--accent)] bg-[var(--accent-subtle)] font-semibold'
                      : 'border-[var(--border-subtle)] text-[var(--text-secondary)]',
                  )}
                >
                  Weekly
                </button>
                <button
                  type="button"
                  onClick={() => setShiftMode('once')}
                  className={cx(
                    'rounded-full px-2.5 py-1 border text-[11px] cursor-pointer',
                    shiftMode === 'once'
                      ? 'border-[var(--accent)] bg-[var(--accent-subtle)] font-semibold'
                      : 'border-[var(--border-subtle)] text-[var(--text-secondary)]',
                  )}
                >
                  Date
                </button>

                {shiftMode === 'recurring' ? (
                  <div className="flex items-center gap-1">
                    {WEEKDAY_LABELS.map((lbl, idx) => (
                      <button
                        key={lbl}
                        type="button"
                        onClick={() => toggleDay(idx)}
                        className={cx(
                          'h-6 w-6 rounded-full text-[10px] font-mono border cursor-pointer',
                          shiftDays.includes(idx)
                            ? 'bg-amber-500/20 border-amber-500/50 text-amber-800 dark:text-amber-300 font-bold'
                            : 'border-[var(--border-subtle)] text-[var(--text-tertiary)]',
                        )}
                      >
                        {lbl[0]}
                      </button>
                    ))}
                  </div>
                ) : (
                  <input
                    type="date"
                    value={shiftDate}
                    onChange={(e) => setShiftDate(e.target.value)}
                    className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-base)] px-2 py-1 text-xs font-mono"
                  />
                )}
              </div>
            </form>

            {shifts.length > 0 && (
              <div className="border-t border-[var(--border-subtle)] pt-3 space-y-1.5 max-h-40 overflow-y-auto">
                {shifts.map((s) => (
                  <div key={s.id} className="flex items-center justify-between text-xs font-mono text-[var(--text-secondary)]">
                    <span>
                      {s.title} · {s.startTime}-{s.endTime} ·{' '}
                      {s.date ? s.date : (s.daysOfWeek ?? []).map((d) => WEEKDAY_LABELS[d]).join(', ')}
                    </span>
                    <button
                      type="button"
                      onClick={() => onDeleteShift(s.id)}
                      aria-label={`Delete shift ${s.title}`}
                      className="text-rose-500 hover:text-rose-400 p-1 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
