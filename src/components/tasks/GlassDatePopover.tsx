import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { X } from 'lucide-react';
import { addDays, srsToday } from '../../lib/date';
import { cx } from '../../lib/util';
import { AnimatedMenuIcon } from '../AnimatedMenuIcon';

interface GlassDatePopoverProps {
  dueDate?: string;
  dueTime?: string;
  onChange: (next: { dueDate?: string; dueTime?: string }) => void;
  ariaLabel?: string;
  className?: string;
}

function formatDateBadge(dueDate?: string, dueTime?: string): string {
  if (!dueDate) return 'No date';
  const today = srsToday();
  const tomorrow = addDays(today, 1);
  let datePart = dueDate;
  if (dueDate === today) datePart = 'Today';
  else if (dueDate === tomorrow) datePart = 'Tomorrow';
  else {
    const [y, m, d] = dueDate.split('-').map(Number);
    if (y && m && d) {
      const dt = new Date(y, m - 1, d);
      datePart = dt.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    }
  }
  return dueTime ? `${datePart} ${dueTime}` : datePart;
}

export function GlassDatePopover({
  dueDate,
  dueTime,
  onChange,
  ariaLabel = 'Schedule date and time',
  className,
}: GlassDatePopoverProps) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState<{ top: number; left: number; flipUp: boolean }>({
    top: 0,
    left: 0,
    flipUp: false,
  });

  const today = srsToday();
  const tomorrow = addDays(today, 1);
  const nextWeek = addDays(today, 7);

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

  const isOverdue = Boolean(dueDate && dueDate < today);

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
          dueDate
            ? isOverdue
              ? 'border-rose-500/35 bg-rose-500/10 text-rose-400'
              : 'border-[var(--accent)]/35 bg-[var(--accent-subtle)] text-[var(--accent)]'
            : 'border-[var(--border-subtle)] bg-[var(--surface-inset)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]',
          className,
        )}
      >
        <AnimatedMenuIcon type="calendar" className="h-3.5 w-3.5 shrink-0" />
        <span>{formatDateBadge(dueDate, dueTime)}</span>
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
                        className={cx(
                          'rounded-xl px-2.5 py-1.5 text-xs font-medium transition cursor-pointer text-left',
                          active
                            ? 'bg-[var(--accent-subtle)] text-[var(--accent)] border border-[var(--accent)]/35'
                            : 'bg-[var(--surface-inset)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-transparent',
                        )}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>

                <div className="space-y-1.5 pt-1 border-t border-[var(--border-subtle)]">
                  <label className="flex items-center justify-between gap-2 text-[11px] text-[var(--text-tertiary)]">
                    <span>Date</span>
                    <input
                      type="date"
                      value={dueDate ?? ''}
                      onChange={(e) => {
                        const nextDate = e.target.value || undefined;
                        onChange({ dueDate: nextDate, dueTime: nextDate ? dueTime : undefined });
                      }}
                      style={{ colorScheme: 'inherit' }}
                      className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-2.5 py-1 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent)]/50"
                    />
                  </label>

                  {dueDate && (
                    <label className="flex items-center justify-between gap-2 text-[11px] text-[var(--text-tertiary)]">
                      <span className="inline-flex items-center gap-1">
                        <AnimatedMenuIcon type="clock" className="h-3 w-3" /> Time
                      </span>
                      <div className="flex items-center gap-1">
                        <input
                          type="time"
                          value={dueTime ?? ''}
                          onChange={(e) =>
                            onChange({ dueDate, dueTime: e.target.value || undefined })
                          }
                          style={{ colorScheme: 'inherit' }}
                          className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-2.5 py-1 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent)]/50"
                        />
                        {dueTime && (
                          <button
                            type="button"
                            onClick={() => onChange({ dueDate, dueTime: undefined })}
                            aria-label="Clear time"
                            className="rounded-lg p-1 text-[var(--text-tertiary)] hover:text-[var(--text-primary)] cursor-pointer"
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
