import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useDragControls } from 'framer-motion';
import { ArrowUpRight, Check, ChevronLeft, Minus, Plus, X } from 'lucide-react';
import { srsToday } from '../../lib/date';
import { cx } from '../../lib/util';
import { readSetting, writeSetting } from '../../lib/repo';
import { parseQuickTaskInput } from '../../lib/tasks/quickParse';
import { formatDueLabel, isTaskOverdue } from '../../lib/tasks/recurrence';
import { addTask, restoreTaskSnapshot, toggleTaskDone, useTasks } from '../../lib/tasks/taskStore';
import { getLabelVisual, PRIORITY_ORDER } from '../../lib/tasks/types';
import { useToast } from '../../store/ToastContext';

const POS_KEY = 'slopcards.quickTodo.position';
export const QUICK_TODO_EVENT = 'slopcards:quick-todo';

/** Opens/toggles the quick to-do panel from anywhere (command palette, buttons). */
export function openQuickTodo(mode: 'toggle' | 'open' = 'toggle') {
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(QUICK_TODO_EVENT, { detail: mode }));
}

/** True for the quick to-do shortcut: Alt/Option + Q (like iPad Quick Note's Globe + Q). */
export function isQuickTodoShortcut(e: KeyboardEvent): boolean {
  return e.altKey && !e.ctrlKey && !e.metaKey && (e.code === 'KeyQ' || e.key.toLowerCase() === 'q');
}

const circle =
  'menu-item-interactive inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--surface-card)]/80 text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition cursor-pointer';

/**
 * Floating Quick To-Do, inspired by iPadOS Quick Note: summon it over anything with Alt/Option+Q
 * or by swiping in from the bottom-right corner, jot a task in natural language, tick off today's
 * items, then stash it to the screen edge or close it. Position is remembered.
 */
export function QuickTodoPanel({ onOpenFullList }: { onOpenFullList: () => void }) {
  const [open, setOpen] = useState(false);
  const [stashed, setStashed] = useState(false);
  const [draft, setDraft] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const constraintsRef = useRef<HTMLDivElement>(null);
  const dragControls = useDragControls();
  const toast = useToast();
  const { tasks, labels } = useTasks();
  const today = srsToday();

  const [offset, setOffset] = useState<{ x: number; y: number }>(() => {
    try {
      const raw = readSetting(POS_KEY);
      return raw ? (JSON.parse(raw) as { x: number; y: number }) : { x: 0, y: 0 };
    } catch {
      return { x: 0, y: 0 };
    }
  });

  const show = useCallback(() => {
    setOpen(true);
    setStashed(false);
    window.setTimeout(() => inputRef.current?.focus(), 60);
  }, []);

  useEffect(() => {
    const onEvent = (e: Event) => {
      const mode = (e as CustomEvent<'toggle' | 'open'>).detail;
      setOpen((wasOpen) => {
        if (mode === 'toggle' && wasOpen && !stashed) return false;
        window.setTimeout(() => inputRef.current?.focus(), 60);
        return true;
      });
      setStashed(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (isQuickTodoShortcut(e)) {
        e.preventDefault();
        openQuickTodo('toggle');
      } else if (e.key === 'Escape' && open && !stashed && document.activeElement && panelContains(document.activeElement)) {
        setOpen(false);
      }
    };
    window.addEventListener(QUICK_TODO_EVENT, onEvent);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener(QUICK_TODO_EVENT, onEvent);
      window.removeEventListener('keydown', onKey);
    };
  }, [open, stashed]);

  // Hot corner: swipe up or left from the bottom-right corner on touch screens (as on iPad).
  useEffect(() => {
    let start: { x: number; y: number } | null = null;
    const onStart = (e: TouchEvent) => {
      const t = e.touches[0];
      if (!t || e.touches.length > 1) return;
      const w = window.innerWidth;
      const h = window.innerHeight;
      start = t.clientX > w - 36 && t.clientY > h - 36 ? { x: t.clientX, y: t.clientY } : null;
    };
    const onEnd = (e: TouchEvent) => {
      if (!start) return;
      const t = e.changedTouches[0];
      if (t && (start.x - t.clientX > 40 || start.y - t.clientY > 40)) show();
      start = null;
    };
    window.addEventListener('touchstart', onStart, { passive: true });
    window.addEventListener('touchend', onEnd, { passive: true });
    return () => {
      window.removeEventListener('touchstart', onStart);
      window.removeEventListener('touchend', onEnd);
    };
  }, [show]);

  const panelRef = useRef<HTMLDivElement>(null);
  const panelContains = (el: Element) => Boolean(panelRef.current?.contains(el));

  const todayTasks = useMemo(() => {
    const open = tasks.filter((t) => !t.done && (!t.dueDate || t.dueDate <= today || isTaskOverdue(t)));
    return open.sort((a, b) => {
      const ao = isTaskOverdue(a) ? 1 : 0;
      const bo = isTaskOverdue(b) ? 1 : 0;
      if (ao !== bo) return bo - ao;
      const ad = a.dueDate ? 0 : 1;
      const bd = b.dueDate ? 0 : 1;
      if (ad !== bd) return ad - bd;
      return PRIORITY_ORDER[b.priority] - PRIORITY_ORDER[a.priority];
    });
  }, [tasks, today]);
  const doneToday = tasks.filter((t) => t.done && t.completedDay === today).length;
  const parsedPreview = draft.trim() ? parseQuickTaskInput(draft.trim(), today, labels) : null;

  const submit = () => {
    const text = draft.trim();
    if (!text) return;
    const parsed = parseQuickTaskInput(text, today, labels);
    const created = addTask({
      title: parsed.title || text,
      space: parsed.space ?? '',
      dueDate: parsed.dueDate,
      dueTime: parsed.dueTime,
      recurrence: parsed.recurrence ?? null,
      priority: parsed.priority,
    });
    setDraft('');
    toast.push(`Added "${created.title}"`, { kind: 'success', duration: 2000 });
  };

  if (typeof document === 'undefined') return null;

  return createPortal(
    <>
      <div ref={constraintsRef} aria-hidden className="pointer-events-none fixed inset-2 z-[60]" />

      {/* Stashed tab on the right edge */}
      <AnimatePresence>
        {open && stashed && (
          <motion.button
            type="button"
            data-testid="quick-todo-stash-tab"
            initial={{ x: 40, opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: 40, opacity: 0 }}
            onClick={() => setStashed(false)}
            aria-label="Show quick to-do"
            className="fixed right-0 bottom-28 z-[61] flex h-16 w-6 items-center justify-center rounded-l-2xl border border-r-0 border-[var(--border-subtle)] bg-[var(--surface-elevated)]/90 text-[var(--text-secondary)] shadow-lg backdrop-blur-xl cursor-pointer"
          >
            <ChevronLeft className="h-4 w-4" />
          </motion.button>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {open && !stashed && (
          <motion.div
            ref={panelRef}
            role="dialog"
            aria-label="Quick to-do"
            data-testid="quick-todo-panel"
            drag
            dragListener={false}
            dragControls={dragControls}
            dragMomentum={false}
            dragConstraints={constraintsRef}
            dragElastic={0.08}
            initial={{ opacity: 0, scale: 0.92, x: offset.x, y: offset.y + 24 }}
            animate={{ opacity: 1, scale: 1, x: offset.x, y: offset.y }}
            exit={{ opacity: 0, scale: 0.94, y: offset.y + 16, transition: { duration: 0.14 } }}
            transition={{ type: 'spring', stiffness: 420, damping: 34 }}
            onDragEnd={(_, info) => {
              const next = { x: offset.x + info.offset.x, y: offset.y + info.offset.y };
              // Flinging it hard to the right edge stashes it, like Quick Note.
              if (info.point.x > window.innerWidth - 24 || info.velocity.x > 1200) {
                setStashed(true);
                return;
              }
              setOffset(next);
              writeSetting(POS_KEY, JSON.stringify(next));
            }}
            className="fixed z-[61] flex w-[min(26rem,calc(100vw-1.5rem))] flex-col overflow-hidden rounded-[30px] border border-white/10 shadow-[0_28px_70px_rgba(0,0,0,0.55),inset_0_1px_0_rgba(255,255,255,0.08)] backdrop-blur-2xl"
            style={{
              right: 'max(1rem, env(safe-area-inset-right))',
              bottom: 'calc(var(--safe-bottom, 0px) + 5.5rem)',
              maxHeight: 'min(36rem, calc(100dvh - 8rem))',
              // Near-opaque surface: the glass edge stays, but bright content behind can't wash out the text
              background: 'color-mix(in srgb, var(--surface-elevated) 97%, transparent)',
            }}
          >
            {/* Grabber + header (drag handle) */}
            <div
              className="cursor-grab active:cursor-grabbing touch-none select-none px-3 pt-2 pb-2"
              onPointerDown={(e) => dragControls.start(e)}
            >
              <div className="mx-auto mb-2 h-1 w-9 rounded-full bg-[var(--border-strong)]" />
              <div className="flex items-center gap-2">
                <button type="button" className={circle} aria-label="Close quick to-do" onClick={() => setOpen(false)}>
                  <X className="h-3.5 w-3.5" />
                </button>
                <div className="min-w-0 flex-1 text-center">
                  <div className="text-sm font-semibold text-[var(--text-primary)]">Quick To-Do</div>
                  <div className="text-[10px] font-mono text-[var(--text-tertiary)]">
                    {todayTasks.length} open · {doneToday} done today
                  </div>
                </div>
                <button type="button" className={circle} aria-label="Stash to the edge" title="Stash to the edge" onClick={() => setStashed(true)}>
                  <Minus className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  className={circle}
                  aria-label="Open full to-do list"
                  title="Open full list"
                  onClick={() => {
                    setOpen(false);
                    onOpenFullList();
                  }}
                >
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {/* Quick add */}
            <form
              className="mx-3 mt-1 flex items-center gap-2 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-card)] py-1.5 pl-4 pr-1.5"
              onSubmit={(e) => {
                e.preventDefault();
                submit();
              }}
            >
              <input
                ref={inputRef}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    e.preventDefault();
                    setOpen(false);
                  }
                }}
                placeholder="Jot a task, e.g. Essay fri 3pm"
                aria-label="New quick task"
                enterKeyHint="done"
                className="min-w-0 flex-1 bg-transparent text-base text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] outline-none"
              />
              <button
                type="submit"
                disabled={!draft.trim()}
                aria-label="Add task"
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--accent)] text-[var(--accent-foreground)] disabled:opacity-30 transition cursor-pointer"
              >
                <Plus className="h-4 w-4" />
              </button>
            </form>
            {parsedPreview && (parsedPreview.dueDate || parsedPreview.space || parsedPreview.priority) && (
              <div className="mx-4 mt-1.5 flex flex-wrap gap-1 text-[10px] font-mono text-[var(--accent)]">
                {parsedPreview.dueDate && <span>{formatDueLabel(parsedPreview.dueDate, parsedPreview.dueTime)}</span>}
                {parsedPreview.space && <span>· {getLabelVisual(parsedPreview.space, labels)?.label ?? parsedPreview.space}</span>}
                {parsedPreview.priority && <span>· {parsedPreview.priority}</span>}
              </div>
            )}

            {/* Today's list */}
            <ul className="mt-2 min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-3 scrollbar-thin">
              {todayTasks.length === 0 && (
                <li className="px-3 py-6 text-center text-xs text-[var(--text-tertiary)]">Nothing due today.</li>
              )}
              {todayTasks.map((t) => {
                const lbl = getLabelVisual(t.space, labels);
                const overdue = isTaskOverdue(t);
                return (
                  <li key={t.id} className="flex items-center gap-3 rounded-2xl px-2.5 py-2 hover:bg-[var(--surface-subtle)]">
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={false}
                      aria-label={`Complete ${t.title}`}
                      onClick={() => {
                        const res = toggleTaskDone(t.id);
                        if (res) {
                          toast.push(`Done: "${t.title}"`, {
                            kind: 'success',
                            duration: 4000,
                            action: { label: 'Undo', onClick: () => restoreTaskSnapshot(res.previousSnapshot) },
                          });
                        }
                      }}
                      className="group inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 border-[var(--border-strong)] hover:border-[var(--accent)] transition cursor-pointer"
                    >
                      <Check className="h-3 w-3 text-[var(--accent)] opacity-0 group-hover:opacity-100" />
                    </button>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[15px] text-[var(--text-primary)]">{t.title}</div>
                      {(t.dueDate || lbl) && (
                        <div className="flex items-center gap-1.5 text-[10px] font-mono text-[var(--text-tertiary)]">
                          {lbl && <span className={cx('h-1.5 w-1.5 rounded-full', lbl.dotClass)} />}
                          {lbl && <span>{lbl.label}</span>}
                          {t.dueDate && <span className={cx(overdue && 'text-rose-500')}>{formatDueLabel(t.dueDate, t.dueTime)}</span>}
                        </div>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
            <div className="border-t border-[var(--border-subtle)] bg-[var(--surface-card)] px-4 py-2 text-center text-[10px] font-mono text-[var(--text-tertiary)]">
              Alt / Option + Q to toggle · drag the bar to move
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </>,
    document.body,
  );
}
