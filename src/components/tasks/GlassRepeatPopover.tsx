import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { formatRecurrenceLabel } from '../../lib/tasks/recurrence';
import type { RecurrenceFrequency, TaskRecurrence } from '../../lib/tasks/types';
import { cx } from '../../lib/util';
import { AnimatedMenuIcon } from '../AnimatedMenuIcon';

interface GlassRepeatPopoverProps {
  value: TaskRecurrence | null | undefined;
  onChange: (next: TaskRecurrence | null) => void;
  ariaLabel?: string;
  className?: string;
}

const PRESETS: ReadonlyArray<{ label: string; value: RecurrenceFrequency | null }> = [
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

export function GlassRepeatPopover({
  value,
  onChange,
  ariaLabel = 'Repeat schedule',
  className,
}: GlassRepeatPopoverProps) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState<{ top: number; left: number; flipUp: boolean }>({
    top: 0,
    left: 0,
    flipUp: false,
  });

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
    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (
        target &&
        !triggerRef.current?.contains(target) &&
        !panelRef.current?.contains(target)
      ) {
        setOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKey);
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
        className={cx(
          'menu-item-interactive inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition cursor-pointer select-none',
          value
            ? 'border-[var(--accent)]/35 bg-[var(--accent-subtle)] text-[var(--text-primary)]'
            : 'border-[var(--border-subtle)] bg-[var(--surface-inset)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]',
          className,
        )}
      >
        <AnimatedMenuIcon type="repeat" className="h-3.5 w-3.5 shrink-0" />
        <span>{formatRecurrenceLabel(value)}</span>
      </button>

      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {open && (
              <motion.div
                ref={panelRef}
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
                className="rounded-2xl border border-[var(--border-strong)] bg-[var(--surface-elevated)] p-3 text-[var(--text-primary)] shadow-[0_16px_40px_rgba(0,0,0,0.34)] backdrop-blur-xl space-y-2.5"
              >
                <div className="grid grid-cols-2 gap-1.5">
                  {PRESETS.map((preset) => {
                    const active =
                      preset.value === null
                        ? !value
                        : value?.frequency === preset.value;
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
                        className={cx(
                          'rounded-xl px-2.5 py-1.5 text-xs font-medium transition cursor-pointer text-left',
                          active
                            ? 'bg-[var(--surface-subtle)] text-[var(--text-primary)] border border-[var(--accent)]/40 font-semibold'
                            : 'bg-[var(--surface-inset)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-transparent',
                        )}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>

                <div className="pt-2 border-t border-[var(--border-subtle)] space-y-1.5">
                  <div className="text-[10px] font-mono uppercase tracking-wider text-[var(--text-tertiary)]">
                    Repeat on specific days
                  </div>
                  <div className="grid grid-cols-7 gap-1">
                    {WEEKDAYS.map((w) => {
                      const selected =
                        value?.frequency === 'weekly' &&
                        Boolean(value.daysOfWeek?.includes(w.day));
                      return (
                        <button
                          key={w.day}
                          type="button"
                          title={w.name}
                          aria-label={w.name}
                          aria-pressed={selected}
                          onClick={() => toggleWeekday(w.day)}
                          className={cx(
                            'h-7 rounded-lg text-[11px] font-semibold transition cursor-pointer',
                            selected
                              ? 'bg-[var(--accent-primary)] text-[var(--accent-foreground)]'
                              : 'bg-[var(--surface-inset)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                          )}
                        >
                          {w.short}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body,
        )}
    </>
  );
}
