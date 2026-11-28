import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { Calendar, Check, ChevronDown, Clock, Repeat, X } from 'lucide-react';
import {
  formatSlopcardsDueLabel,
  formatSlopcardsRecurrenceLabel,
  getTodayIsoDate,
  type SlopcardsTaskRecurrence,
} from '../../sync/slopcardsTasks';

function addDaysLocal(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  dt.setDate(dt.getDate() + days);
  return getTodayIsoDate(dt.getTime());
}

export interface TodoGlassSelectOption<T extends string> {
  value: T;
  label: string;
}

export function TodoGlassSelect<T extends string>({
  value,
  options,
  onChange,
  icon,
  ariaLabel,
  placeholder = 'Select',
  className = '',
  align = 'left',
}: {
  value: T;
  options: ReadonlyArray<TodoGlassSelectOption<T>>;
  onChange: (value: T) => void;
  icon?: ReactNode;
  ariaLabel?: string;
  placeholder?: string;
  className?: string;
  align?: 'left' | 'right';
}) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const listId = useId();
  const [pos, setPos] = useState({ top: 0, left: 0, minWidth: 160, flipUp: false });

  const selected = options.find((o) => o.value === value);

  useLayoutEffect(() => {
    if (!open || !triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const estimatedHeight = Math.min(options.length * 36 + 16, 260);
    const spaceBelow = window.innerHeight - rect.bottom;
    const flipUp = spaceBelow < estimatedHeight + 12 && rect.top > estimatedHeight + 12;
    const minWidth = Math.max(rect.width, 168);
    let left = align === 'right' ? rect.right - minWidth : rect.left;
    left = Math.max(12, Math.min(left, window.innerWidth - minWidth - 12));
    const top = flipUp ? rect.top - 6 : rect.bottom + 6;
    setPos({ top, left, minWidth, flipUp });
  }, [open, options.length, align]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node | null;
      if (t && !triggerRef.current?.contains(t) && !menuRef.current?.contains(t)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
      }
    };
    const onResize = () => setOpen(false);
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('keydown', onKey, true);
      window.removeEventListener('resize', onResize);
    };
  }, [open]);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        onClick={() => setOpen((v) => !v)}
        className={`inline-flex items-center justify-between gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition cursor-pointer select-none border-[var(--sn-glass-border)] bg-[var(--sn-surface-soft)] text-[var(--sn-ink)] hover:border-[var(--sn-glass-border-strong)] ${
          open ? 'border-[var(--sn-accent)]/50' : ''
        } ${className}`}
      >
        <span className="inline-flex items-center gap-1.5 truncate">
          {icon && <span className="shrink-0 text-[var(--sn-subtle)]">{icon}</span>}
          <span className="truncate">{selected?.label ?? placeholder}</span>
        </span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 text-[var(--sn-subtle)] transition-transform duration-150 ${
            open ? 'rotate-180' : ''
          }`}
        />
      </button>

      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {open && (
              <motion.div
                ref={menuRef}
                id={listId}
                role="listbox"
                data-popover-root="true"
                data-no-canvas-touch="true"
                data-modal-backdrop="true"
                initial={{ opacity: 0, scale: 0.96, y: pos.flipUp ? 6 : -6 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.96, y: pos.flipUp ? 6 : -6 }}
                transition={{ duration: 0.15, ease: [0.22, 1, 0.36, 1] }}
                style={{
                  position: 'fixed',
                  top: pos.top,
                  left: pos.left,
                  minWidth: pos.minWidth,
                  maxWidth: 'min(280px, calc(100vw - 24px))',
                  transform: pos.flipUp ? 'translateY(-100%)' : undefined,
                  transformOrigin: pos.flipUp ? 'bottom left' : 'top left',
                  zIndex: 9999,
                }}
                className="lg-surface-strong max-h-64 overflow-y-auto rounded-2xl p-1.5 text-[var(--sn-ink)] sn-scrollbar-thin"
              >
                {options.map((opt) => {
                  const active = opt.value === value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      role="option"
                      aria-selected={active}
                      onClick={() => {
                        onChange(opt.value);
                        setOpen(false);
                      }}
                      className={`flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-xs transition cursor-pointer ${
                        active
                          ? 'bg-[var(--sn-accent-soft)] font-semibold text-[var(--sn-accent)]'
                          : 'text-[var(--sn-ink)] hover:bg-[var(--sn-surface-soft)]'
                      }`}
                    >
                      <span className="truncate">{opt.label}</span>
                      {active && <Check className="h-3.5 w-3.5 shrink-0" />}
                    </button>
                  );
                })}
              </motion.div>
            )}
          </AnimatePresence>,
          document.body,
        )}
    </>
  );
}

export function TodoGlassDatePopover({
  dueDate,
  dueTime,
  onChange,
  ariaLabel = 'Schedule date and time',
  className = '',
}: {
  dueDate?: string;
  dueTime?: string;
  onChange: (next: { dueDate?: string; dueTime?: string }) => void;
  ariaLabel?: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState({ top: 0, left: 0, flipUp: false });

  const today = getTodayIsoDate();
  const tomorrow = addDaysLocal(today, 1);
  const nextWeek = addDaysLocal(today, 7);

  useLayoutEffect(() => {
    if (!open || !triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const width = 264;
    const estimatedHeight = 230;
    const spaceBelow = window.innerHeight - rect.bottom;
    const flipUp = spaceBelow < estimatedHeight + 12 && rect.top > estimatedHeight + 12;
    const left = Math.max(12, Math.min(rect.left, window.innerWidth - width - 12));
    const top = flipUp ? rect.top - 6 : rect.bottom + 6;
    setPos({ top, left, flipUp });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node | null;
      if (t && !triggerRef.current?.contains(t) && !panelRef.current?.contains(t)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('keydown', onKey, true);
    };
  }, [open]);

  const isOverdue = Boolean(dueDate && dueDate < today);
  const badgeLabel = formatSlopcardsDueLabel(dueDate, dueTime, today) ?? 'No date';

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-label={ariaLabel}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition cursor-pointer select-none ${
          dueDate
            ? isOverdue
              ? 'border-rose-500/35 bg-rose-500/10 text-rose-400'
              : 'border-[var(--sn-accent)]/35 bg-[var(--sn-accent-soft)] text-[var(--sn-accent)]'
            : 'border-[var(--sn-glass-border)] bg-[var(--sn-surface-soft)] text-[var(--sn-muted)] hover:border-[var(--sn-glass-border-strong)]'
        } ${className}`}
      >
        <Calendar className="h-3.5 w-3.5 shrink-0" />
        <span>{badgeLabel}</span>
      </button>

      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {open && (
              <motion.div
                ref={panelRef}
                data-popover-root="true"
                data-no-canvas-touch="true"
                data-modal-backdrop="true"
                initial={{ opacity: 0, scale: 0.96, y: pos.flipUp ? 6 : -6 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.96, y: pos.flipUp ? 6 : -6 }}
                transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                style={{
                  position: 'fixed',
                  top: pos.top,
                  left: pos.left,
                  width: 264,
                  maxWidth: 'calc(100vw - 24px)',
                  transform: pos.flipUp ? 'translateY(-100%)' : undefined,
                  transformOrigin: pos.flipUp ? 'bottom left' : 'top left',
                  zIndex: 9999,
                }}
                className="lg-surface-strong space-y-2.5 rounded-2xl p-3 text-[var(--sn-ink)]"
              >
                <div className="grid grid-cols-2 gap-1.5">
                  {[
                    { label: 'No date', value: undefined },
                    { label: 'Today', value: today },
                    { label: 'Tomorrow', value: tomorrow },
                    { label: 'Next week', value: nextWeek },
                  ].map((preset) => {
                    const active = (dueDate || undefined) === preset.value;
                    return (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => {
                          onChange({
                            dueDate: preset.value,
                            dueTime: preset.value ? dueTime : undefined,
                          });
                          if (!preset.value) setOpen(false);
                        }}
                        className={`rounded-xl border px-2.5 py-1.5 text-left text-xs font-medium transition cursor-pointer ${
                          active
                            ? 'border-[var(--sn-accent)]/35 bg-[var(--sn-accent-soft)] text-[var(--sn-accent)]'
                            : 'border-transparent bg-[var(--sn-surface-soft)] text-[var(--sn-muted)] hover:text-[var(--sn-ink)]'
                        }`}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>

                <div className="space-y-1.5 border-t border-[var(--sn-glass-border)] pt-2">
                  <label className="flex items-center justify-between gap-2 text-[11px] text-[var(--sn-subtle)]">
                    <span>Date</span>
                    <input
                      type="date"
                      value={dueDate ?? ''}
                      onChange={(e) => {
                        const nextDate = e.target.value || undefined;
                        onChange({ dueDate: nextDate, dueTime: nextDate ? dueTime : undefined });
                      }}
                      style={{ colorScheme: 'inherit' }}
                      className="lg-input rounded-xl px-2.5 py-1 text-xs"
                    />
                  </label>

                  {dueDate && (
                    <label className="flex items-center justify-between gap-2 text-[11px] text-[var(--sn-subtle)]">
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3 w-3" /> Time
                      </span>
                      <div className="flex items-center gap-1">
                        <input
                          type="time"
                          value={dueTime ?? ''}
                          onChange={(e) =>
                            onChange({ dueDate, dueTime: e.target.value || undefined })
                          }
                          style={{ colorScheme: 'inherit' }}
                          className="lg-input rounded-xl px-2.5 py-1 text-xs"
                        />
                        {dueTime && (
                          <button
                            type="button"
                            onClick={() => onChange({ dueDate, dueTime: undefined })}
                            aria-label="Clear time"
                            className="rounded-lg p-1 text-[var(--sn-subtle)] hover:text-[var(--sn-ink)] cursor-pointer"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    </label>
                  )}
                </div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body,
        )}
    </>
  );
}

const REPEAT_PRESETS: ReadonlyArray<{
  label: string;
  value: SlopcardsTaskRecurrence['frequency'] | null;
}> = [
  { label: 'Once', value: null },
  { label: 'Daily', value: 'daily' },
  { label: 'Weekdays', value: 'weekdays' },
  { label: 'Weekly', value: 'weekly' },
  { label: 'Every 2w', value: 'biweekly' },
  { label: 'Monthly', value: 'monthly' },
];

const WEEKDAYS = [
  { day: 0, short: 'S', name: 'Sunday' },
  { day: 1, short: 'M', name: 'Monday' },
  { day: 2, short: 'T', name: 'Tuesday' },
  { day: 3, short: 'W', name: 'Wednesday' },
  { day: 4, short: 'T', name: 'Thursday' },
  { day: 5, short: 'F', name: 'Friday' },
  { day: 6, short: 'S', name: 'Saturday' },
] as const;

export function TodoGlassRepeatPopover({
  value,
  onChange,
  ariaLabel = 'Repeat schedule',
  className = '',
}: {
  value: SlopcardsTaskRecurrence | null | undefined;
  onChange: (next: SlopcardsTaskRecurrence | null) => void;
  ariaLabel?: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState({ top: 0, left: 0, flipUp: false });

  useLayoutEffect(() => {
    if (!open || !triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const width = 264;
    const estimatedHeight = 220;
    const spaceBelow = window.innerHeight - rect.bottom;
    const flipUp = spaceBelow < estimatedHeight + 12 && rect.top > estimatedHeight + 12;
    const left = Math.max(12, Math.min(rect.left, window.innerWidth - width - 12));
    const top = flipUp ? rect.top - 6 : rect.bottom + 6;
    setPos({ top, left, flipUp });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node | null;
      if (t && !triggerRef.current?.contains(t) && !panelRef.current?.contains(t)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('keydown', onKey, true);
    };
  }, [open]);

  const toggleWeekday = (day: number) => {
    const current = value?.frequency === 'weekly' ? value.daysOfWeek ?? [] : [];
    const exists = current.includes(day);
    const nextDays = exists
      ? current.filter((d) => d !== day)
      : [...current, day].sort((a, b) => a - b);

    if (nextDays.length === 0) {
      onChange({ frequency: 'weekly' });
    } else {
      onChange({ frequency: 'weekly', daysOfWeek: nextDays });
    }
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-label={ariaLabel}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition cursor-pointer select-none ${
          value
            ? 'border-[var(--sn-accent)]/35 bg-[var(--sn-accent-soft)] text-[var(--sn-ink)]'
            : 'border-[var(--sn-glass-border)] bg-[var(--sn-surface-soft)] text-[var(--sn-muted)] hover:border-[var(--sn-glass-border-strong)]'
        } ${className}`}
      >
        <Repeat className="h-3.5 w-3.5 shrink-0" />
        <span>{formatSlopcardsRecurrenceLabel(value) ?? 'Once'}</span>
      </button>

      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {open && (
              <motion.div
                ref={panelRef}
                data-popover-root="true"
                data-no-canvas-touch="true"
                data-modal-backdrop="true"
                initial={{ opacity: 0, scale: 0.96, y: pos.flipUp ? 6 : -6 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.96, y: pos.flipUp ? 6 : -6 }}
                transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                style={{
                  position: 'fixed',
                  top: pos.top,
                  left: pos.left,
                  width: 264,
                  maxWidth: 'calc(100vw - 24px)',
                  transform: pos.flipUp ? 'translateY(-100%)' : undefined,
                  transformOrigin: pos.flipUp ? 'bottom left' : 'top left',
                  zIndex: 9999,
                }}
                className="lg-surface-strong space-y-2.5 rounded-2xl p-3 text-[var(--sn-ink)]"
              >
                <div className="grid grid-cols-2 gap-1.5">
                  {REPEAT_PRESETS.map((preset) => {
                    const active =
                      preset.value === null ? !value : value?.frequency === preset.value;
                    return (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => {
                          if (preset.value === null) {
                            onChange(null);
                            setOpen(false);
                          } else if (preset.value === 'weekly') {
                            onChange({
                              frequency: 'weekly',
                              daysOfWeek: value?.daysOfWeek,
                            });
                          } else {
                            onChange({ frequency: preset.value });
                            setOpen(false);
                          }
                        }}
                        className={`rounded-xl border px-2.5 py-1.5 text-left text-xs font-medium transition cursor-pointer ${
                          active
                            ? 'border-[var(--sn-accent)]/35 bg-[var(--sn-accent-soft)] text-[var(--sn-accent)]'
                            : 'border-transparent bg-[var(--sn-surface-soft)] text-[var(--sn-muted)] hover:text-[var(--sn-ink)]'
                        }`}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>

                {value?.frequency === 'weekly' && (
                  <div className="space-y-1.5 border-t border-[var(--sn-glass-border)] pt-2">
                    <div className="font-mono text-[10px] uppercase tracking-wider text-[var(--sn-subtle)]">
                      On days
                    </div>
                    <div className="flex items-center justify-between gap-1">
                      {WEEKDAYS.map((wd) => {
                        const selected = value.daysOfWeek?.includes(wd.day) ?? false;
                        return (
                          <button
                            key={wd.day}
                            type="button"
                            title={wd.name}
                            aria-label={wd.name}
                            aria-pressed={selected}
                            onClick={() => toggleWeekday(wd.day)}
                            className={`h-7 w-7 rounded-full border text-[11px] font-semibold transition cursor-pointer ${
                              selected
                                ? 'border-[var(--sn-accent)] bg-[var(--sn-accent)] text-white'
                                : 'border-[var(--sn-glass-border)] bg-[var(--sn-surface-soft)] text-[var(--sn-muted)] hover:text-[var(--sn-ink)]'
                            }`}
                          >
                            {wd.short}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </motion.div>
            )}
          </AnimatePresence>,
          document.body,
        )}
    </>
  );
}
