import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, ChevronDown } from 'lucide-react';
import { cx } from '../../lib/util';

export interface GlassSelectOption<T extends string> {
  value: T;
  label: string;
}

interface GlassSelectProps<T extends string> {
  value: T;
  options: ReadonlyArray<GlassSelectOption<T>>;
  onChange: (value: T) => void;
  icon?: ReactNode;
  ariaLabel?: string;
  placeholder?: string;
  className?: string;
  disabled?: boolean;
  align?: 'left' | 'right';
}

export function GlassSelect<T extends string>({
  value,
  options,
  onChange,
  icon,
  ariaLabel,
  placeholder = 'Select',
  className,
  disabled = false,
  align = 'left',
}: GlassSelectProps<T>) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const listId = useId();
  const [pos, setPos] = useState<{ top: number; left: number; minWidth: number; flipUp: boolean }>({
    top: 0,
    left: 0,
    minWidth: 160,
    flipUp: false,
  });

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
    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (
        target &&
        !triggerRef.current?.contains(target) &&
        !menuRef.current?.contains(target)
      ) {
        setOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const handleResize = () => setOpen(false);

    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKey);
    window.addEventListener('resize', handleResize);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKey);
      window.removeEventListener('resize', handleResize);
    };
  }, [open]);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        onClick={() => setOpen((v) => !v)}
        className={cx(
          'menu-item-interactive inline-flex items-center justify-between gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition cursor-pointer select-none',
          'border-[var(--border-subtle)] bg-[var(--surface-inset)] text-[var(--text-primary)]',
          'hover:border-[var(--border-strong)] hover:bg-[var(--surface-subtle)]',
          open && 'border-[var(--accent)]/50 bg-[var(--surface-subtle)]',
          disabled && 'opacity-50 cursor-not-allowed',
          className,
        )}
      >
        <span className="inline-flex items-center gap-1.5 truncate">
          {icon && <span className="shrink-0 text-[var(--text-tertiary)]">{icon}</span>}
          <span className="truncate">{selected?.label ?? placeholder}</span>
        </span>
        <ChevronDown
          className={cx(
            'h-3.5 w-3.5 shrink-0 text-[var(--text-tertiary)] transition-transform duration-150',
            open && 'rotate-180',
          )}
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
                aria-label={ariaLabel}
                initial={{ opacity: 0, scale: 0.96, y: pos.flipUp ? 6 : -6 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.96, y: pos.flipUp ? 6 : -6 }}
                transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                style={{
                  position: 'fixed',
                  top: pos.top,
                  left: pos.left,
                  minWidth: pos.minWidth,
                  maxWidth: 'calc(100vw - 24px)',
                  transform: pos.flipUp ? 'translateY(-100%)' : undefined,
                  transformOrigin: pos.flipUp ? 'bottom center' : 'top center',
                  zIndex: 9999,
                }}
                className="max-h-64 overflow-y-auto rounded-2xl border border-[var(--border-strong)] bg-[var(--surface-elevated)] p-1.5 text-[var(--text-primary)] shadow-[0_16px_40px_rgba(0,0,0,0.32)] backdrop-blur-xl"
              >
                {options.map((option) => {
                  const isSelected = option.value === value;
                  return (
                    <button
                      key={option.value}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      onClick={() => {
                        onChange(option.value);
                        setOpen(false);
                      }}
                      className={cx(
                        'flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left text-xs transition cursor-pointer',
                        isSelected
                          ? 'bg-[var(--surface-subtle)] text-[var(--text-primary)] font-semibold'
                          : 'text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text-primary)]',
                      )}
                    >
                      <span className="truncate">{option.label}</span>
                      {isSelected && <Check className="h-3.5 w-3.5 shrink-0 text-[var(--text-primary)]" />}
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
