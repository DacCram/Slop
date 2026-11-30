import { useEffect, useMemo, useRef, useState } from 'react';
import { openQuickTodo } from './tasks/QuickTodoPanel';
import { AnimatePresence, motion } from 'framer-motion';
import {
  BookOpen,
  Brain,
  CheckSquare,
  FileText,
  Gamepad2,
  Layers,
  Plus,
  RotateCcw,
  Search,
  Settings,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import type { Deck, Folder as FolderType } from '../types';
import type { TodoTask } from '../lib/tasks/types';
import { parseQuickTaskInput } from '../lib/tasks/quickParse';
import { cx } from '../lib/util';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';
import { AnimatedMenuIcon, AnimatedFolderIcon } from './AnimatedMenuIcon';

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  decks: Deck[];
  courses: FolderType[];
  activeDeckId?: string | null;
  onSelectDeck: (deckId: string) => void;
  onSelectCourse: (courseId: string) => void;
  onSelectCard?: (deckId: string, cardId: string) => void;
  onNewDeck?: () => void;
  onImport?: () => void;
  onToggleTheme?: () => void;
  isDarkTheme?: boolean;
  onOpenWeakSpots?: () => void;
  onCombineSets?: () => void;
  onOpenSettings?: () => void;
  onSelectMode?: (mode: string) => void;
  onOpenGamesHub?: () => void;
  onOpenTodo?: () => void;
  onQuickAddTask?: (rawInput: string) => void;
  tasks?: TodoTask[];
}

interface PaletteAction {
  id: string;
  category: 'Actions' | 'Courses' | 'Decks' | 'Cards' | 'Tasks';
  title: string;
  subtitle?: string;
  icon: React.ReactNode;
  badge?: string;
  onSelect: () => void;
}

export function CommandPalette({
  open,
  onClose,
  decks,
  courses,
  activeDeckId,
  onSelectDeck,
  onSelectCourse,
  onSelectCard,
  onNewDeck,
  onImport,
  onOpenWeakSpots,
  onCombineSets,
  onOpenSettings,
  onSelectMode,
  onOpenGamesHub,
  onOpenTodo,
  onQuickAddTask,
  tasks = [],
}: CommandPaletteProps) {
  useBodyScrollLock(open);
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [quickTaskMode, setQuickTaskMode] = useState(false);
  const [quickTaskDraft, setQuickTaskDraft] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const quickTaskInputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const modKey = 'Ctrl';

  // Build items list - strictly content jumper: Courses, Decks, Cards
  const allItems: PaletteAction[] = useMemo(() => {
    const list: PaletteAction[] = [];    // Actions & Study Modes category (surfaced when user searches)
    if (query.trim().length > 0) {
      // 1. Review (All Decks)
      list.push({
        id: 'mode-review',
        category: 'Actions',
        title: 'Review',
        subtitle: 'Mixed Review and spaced repetition queue (All Decks)',
        badge: 'Mode',
        icon: <AnimatedMenuIcon icon={RotateCcw} type="sync" className="h-4 w-4 text-emerald-400" />,
        onSelect: () => {
          onClose();
          if (onSelectMode) {
            onSelectMode('review');
          } else if (decks.length > 0) {
            onSelectDeck(decks[0].id);
          }
        },
      });

      // 2. Casual Flashcards
      list.push({
        id: 'mode-casual',
        category: 'Actions',
        title: 'Casual Flashcards',
        subtitle: 'Casual Study with relaxed wheel flashcards',
        badge: 'Mode',
        icon: <AnimatedMenuIcon icon={Sparkles} type="sparkles" className="h-4 w-4 text-amber-400" />,
        onSelect: () => {
          onClose();
          if (onSelectMode) {
            onSelectMode('flashcards');
          } else if (decks.length > 0) {
            onSelectDeck(decks[0].id);
          }
        },
      });

      // 3. Learn Mode
      list.push({
        id: 'mode-learn',
        category: 'Actions',
        title: 'Learn Mode',
        subtitle: 'Two-stage recall cycles with progressive steps',
        badge: 'Mode',
        icon: <AnimatedMenuIcon icon={BookOpen} type="book" className="h-4 w-4 text-blue-400" />,
        onSelect: () => {
          onClose();
          if (onSelectMode) {
            onSelectMode('learn');
          } else if (decks.length > 0) {
            onSelectDeck(decks[0].id);
          }
        },
      });

      // 4. Practice Test
      list.push({
        id: 'mode-test',
        category: 'Actions',
        title: 'Practice Test',
        subtitle: 'Timed test mode with instant evaluation and scoring',
        badge: 'Mode',
        icon: <AnimatedMenuIcon icon={FileText} type="document" className="h-4 w-4 text-purple-400" />,
        onSelect: () => {
          onClose();
          if (onSelectMode) {
            onSelectMode('test');
          } else if (decks.length > 0) {
            onSelectDeck(decks[0].id);
          }
        },
      });

      // 5. Cards (Deck Editor)
      list.push({
        id: 'mode-cards',
        category: 'Actions',
        title: 'Cards',
        subtitle: 'Card table editor and deck inspector',
        badge: 'Mode',
        icon: <AnimatedMenuIcon icon={Layers} type="layers" className="h-4 w-4 text-emerald-400" />,
        onSelect: () => {
          onClose();
          if (onSelectMode) {
            onSelectMode('browse');
          } else if (decks.length > 0) {
            onSelectDeck(decks[0].id);
          }
        },
      });

      // 6. Games Hub
      list.push({
        id: 'mode-games',
        category: 'Actions',
        title: 'Games Hub',
        subtitle: 'Arcade games: Roadster, Blocks, Match, Falling Terms, Type Rush, Bounce Match',
        badge: 'Mode',
        icon: <AnimatedMenuIcon icon={Gamepad2} type="gamepad" className="h-4 w-4 text-pink-400" />,
        onSelect: () => {
          onClose();
          if (onOpenGamesHub) {
            onOpenGamesHub();
          }
        },
      });

      if (onOpenTodo) {
        list.push({
          id: 'mode-todo',
          category: 'Actions',
          title: 'To-Do List',
          subtitle: 'Tasks, Uni/Work/Personal spaces, Shifts & Weekly Roundup',
          badge: 'Tool',
          icon: <AnimatedMenuIcon icon={CheckSquare} type="todo" className="h-4 w-4 text-[#D97757]" />,
          onSelect: () => {
            onClose();
            onOpenTodo();
          },
        });
      }

      list.push({
        id: 'quick-todo',
        category: 'Actions',
        title: 'Quick To-Do',
        subtitle: 'Floating to-do over anything (Alt / Option + Q)',
        badge: 'Alt+Q',
        icon: <AnimatedMenuIcon icon={CheckSquare} type="todo" className="h-4 w-4 text-[var(--accent)]" />,
        onSelect: () => {
          onClose();
          openQuickTodo('open');
        },
      });

      if (onQuickAddTask) {
        const parsed = parseQuickTaskInput(query);
        const previewTitle = parsed.title || query.trim();
        list.push({
          id: 'action-quick-add-task',
          category: 'Actions',
          title: `Add Task: "${previewTitle}"`,
          subtitle: [
            parsed.space ? `@${parsed.space}` : 'Uni/Today',
            parsed.dueDate || 'No date',
            parsed.effort === 'deep' ? 'Deep work' : 'Quick win',
          ].join(' · '),
          badge: 'Task',
          icon: <AnimatedMenuIcon icon={Plus} type="plus" className="h-4 w-4 text-[#D97757]" />,
          onSelect: () => {
            onQuickAddTask(query);
            onClose();
          },
        });
      }

      // 6. Weak Spots & Leeches
      list.push({
        id: 'action-weak-spots',
        category: 'Actions',
        title: 'Diagnose Weak Spots & Leeches',
        subtitle: 'Review high-lapse memory failure cards',
        badge: 'Action',
        icon: <AnimatedMenuIcon icon={Sparkles} type="sparkles" className="h-4 w-4 text-amber-400" />,
        onSelect: () => {
          onClose();
          if (onOpenWeakSpots) {
            onOpenWeakSpots();
          }
        },
      });

      // 7. Settings
      list.push({
        id: 'action-settings',
        category: 'Actions',
        title: 'Open Settings',
        subtitle: 'Configure daily goals, reminders, display density, and shortcuts',
        badge: 'Action',
        icon: <AnimatedMenuIcon icon={Settings} type="settings" className="h-4 w-4 text-slate-400" />,
        onSelect: () => {
          onClose();
          if (onOpenSettings) {
            onOpenSettings();
          } else {
            window.dispatchEvent(new CustomEvent('recall:open-settings'));
          }
        },
      });

      if (onNewDeck) {
        list.push({
          id: 'action-new-deck',
          category: 'Actions',
          title: 'Create New Deck',
          subtitle: 'Add a new flashcard deck',
          badge: 'Action',
          icon: <AnimatedMenuIcon icon={Plus} type="plus" className="h-4 w-4 text-emerald-400" />,
          onSelect: () => {
            onClose();
            onNewDeck();
          },
        });
      }
      if (onImport) {
        list.push({
          id: 'action-import',
          category: 'Actions',
          title: 'Import Cards (CSV / Anki .apkg)',
          subtitle: 'Batch create cards from CSV or Anki packages',
          badge: 'Action',
          icon: <AnimatedMenuIcon icon={Upload} type="upload" className="h-4 w-4 text-sky-400" />,
          onSelect: () => {
            onClose();
            onImport();
          },
        });
      }
      if (onCombineSets) {
        list.push({
          id: 'action-combine',
          category: 'Actions',
          title: 'Combine Sets',
          subtitle: 'Merge multiple decks into a unified set',
          badge: 'Action',
          icon: <AnimatedMenuIcon icon={Layers} type="layers" className="h-4 w-4 text-purple-400" />,
          onSelect: () => {
            onClose();
            onCombineSets();
          },
        });
      }
    }

    // Courses
    courses.forEach((c) => {
      const deckCount = decks.filter((d) => d.folderId === c.id).length;
      list.push({
        id: `course-${c.id}`,
        category: 'Courses',
        title: c.name,
        subtitle: `${deckCount} deck${deckCount === 1 ? '' : 's'} in course`,
        badge: 'Course',
        icon: <AnimatedFolderIcon className="h-4 w-4 text-[var(--accent)]" />,
        onSelect: () => {
          onClose();
          onSelectCourse(c.id);
        },
      });
    });

    // Decks
    decks.forEach((d) => {
      list.push({
        id: `deck-${d.id}`,
        category: 'Decks',
        title: d.name,
        subtitle: `${d.cards.length} cards`,
        badge: 'Deck',
        icon: <AnimatedMenuIcon icon={Layers} type="layers" className="h-4 w-4 text-[var(--text-secondary)]" />,
        onSelect: () => {
          onClose();
          onSelectDeck(d.id);
        },
      });
    });

    // Cards (if searching with at least 2 chars)
    if (query.trim().length >= 2) {
      const q = query.trim().toLowerCase();
      let matchedCount = 0;
      // Prioritize active deck cards first so user finds cards in their current set immediately
      const orderedDecks = activeDeckId
        ? [...decks.filter((d) => d.id === activeDeckId), ...decks.filter((d) => d.id !== activeDeckId)]
        : decks;

      for (const d of orderedDecks) {
        for (const c of d.cards) {
          if (c.front.toLowerCase().includes(q) || c.back.toLowerCase().includes(q)) {
            list.push({
              id: `card-${c.id}`,
              category: 'Cards',
              title: c.front,
              subtitle: `in ${d.name} · ${c.back}`,
              badge: 'Card',
              icon: <AnimatedMenuIcon icon={Brain} type="brain" className="h-4 w-4 text-[var(--accent)]" />,
              onSelect: () => {
                onClose();
                if (onSelectCard) {
                  onSelectCard(d.id, c.id);
                } else {
                  onSelectDeck(d.id);
                }
              },
            });
            matchedCount++;
            if (matchedCount >= 16) break;
          }
        }
        if (matchedCount >= 16) break;
      }
    }

    if (query.trim().length >= 2) {
      const q = query.trim().toLowerCase();
      for (const t of tasks) {
        if (t.done || t.deletedAt) continue;
        if (t.title.toLowerCase().includes(q)) {
          list.push({
            id: `task-${t.id}`,
            category: 'Tasks',
            title: t.title,
            subtitle: `${t.space.toUpperCase()}${t.dueDate ? ` · ${t.dueDate}` : ''}`,
            badge: 'Task',
            icon: <AnimatedMenuIcon icon={CheckSquare} type="todo" className="h-4 w-4 text-[#D97757]" />,
            onSelect: () => {
              onClose();
              onOpenTodo?.();
            },
          });
        }
      }
    }

    return list;
  }, [
    decks,
    courses,
    activeDeckId,
    query,
    onClose,
    onSelectCourse,
    onSelectDeck,
    onSelectCard,
    onSelectMode,
    onOpenGamesHub,
    onOpenWeakSpots,
    onOpenSettings,
    onNewDeck,
    onImport,
    onCombineSets,
    onOpenTodo,
    onQuickAddTask,
    tasks,
  ]);

  // Filter items by query
  const filteredItems = useMemo(() => {
    if (!query.trim()) return allItems;
    const q = query.toLowerCase().trim();
    return allItems.filter(
      (item) =>
        item.id === 'action-quick-add-task' ||
        item.title.toLowerCase().includes(q) ||
        (item.subtitle && item.subtitle.toLowerCase().includes(q)),
    );
  }, [allItems, query]);

  // Reset selected index when query changes
  useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  // Auto focus input on open
  useEffect(() => {
    if (open) {
      setQuery('');
      setSelectedIndex(0);
      setQuickTaskMode(false);
      setQuickTaskDraft('');
      setTimeout(() => inputRef.current?.focus(), 50);
    }
  }, [open]);

  // Keyboard navigation
  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex((prev) => (prev + 1) % Math.max(1, filteredItems.length));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex((prev) => (prev - 1 + filteredItems.length) % Math.max(1, filteredItems.length));
    } else if (e.key === 'PageDown') {
      e.preventDefault();
      setSelectedIndex((prev) => Math.min(filteredItems.length - 1, prev + 5));
    } else if (e.key === 'PageUp') {
      e.preventDefault();
      setSelectedIndex((prev) => Math.max(0, prev - 5));
    } else if (e.key === 'Home') {
      e.preventDefault();
      setSelectedIndex(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      setSelectedIndex(Math.max(0, filteredItems.length - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (filteredItems[selectedIndex]) {
        filteredItems[selectedIndex].onSelect();
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    }
  };

  // Auto-scroll selected item into view when navigating with keyboard
  useEffect(() => {
    if (!open || filteredItems.length === 0) return;
    const container = listRef.current;
    if (!container) return;

    if (selectedIndex === 0) {
      container.scrollTop = 0;
      return;
    }

    if (selectedIndex === filteredItems.length - 1) {
      container.scrollTop = container.scrollHeight;
      return;
    }

    const selectedEl = container.querySelector(`[data-index="${selectedIndex}"]`) as HTMLElement | null;
    if (!selectedEl) return;

    const containerRect = container.getBoundingClientRect();
    const elRect = selectedEl.getBoundingClientRect();
    const PADDING = 8;

    if (elRect.top < containerRect.top + PADDING) {
      container.scrollTop -= Math.ceil(containerRect.top + PADDING - elRect.top);
    } else if (elRect.bottom > containerRect.bottom - PADDING) {
      container.scrollTop += Math.ceil(elRect.bottom - (containerRect.bottom - PADDING));
    }
  }, [selectedIndex, open, filteredItems.length]);

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex items-start justify-center p-3 sm:p-4 pt-12 sm:pt-24">
          {/* Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/60 backdrop-blur-sm touch-none"
          />

          {/* Palette Dialog */}
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label="Command palette"
            initial={{ opacity: 0, scale: 0.96, y: -10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: -10 }}
            transition={{ type: 'spring', stiffness: 450, damping: 35 }}
            className="relative w-full max-w-xl overflow-hidden rounded-2xl border border-[var(--border-subtle)] dark:border-white/[0.08] bg-[var(--surface-card)] shadow-glass backdrop-blur-xl z-10 flex flex-col max-h-[75vh]"
          >
            {/* Liquid Glass Specular Highlight Line */}
            <div className="pointer-events-none absolute inset-x-0 top-0 h-[1px] bg-gradient-to-r from-transparent via-white/40 dark:via-white/15 to-transparent z-20" />
            {/* Search Input Bar */}
            <div className="menu-item-interactive relative flex items-center border-b border-[var(--border-subtle)] px-4 py-1.5 sm:py-3">
              <AnimatedMenuIcon icon={Search} type="search" className="h-5 w-5 text-[var(--text-tertiary)] shrink-0 mr-3" />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder="Jump to a course, deck, or card..."
                className="w-full min-h-[44px] sm:min-h-0 bg-transparent text-sm text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] outline-none"
                aria-label="Command palette input"
              />
              <div className="flex items-center gap-1.5 shrink-0 ml-2">
                <span className="kbd !text-xs !px-1.5 !py-0.5 font-mono hidden sm:inline-flex">
                  {modKey} K
                </span>
                <button
                  onClick={onClose}
                  className="menu-item-interactive flex min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 items-center justify-center rounded-lg p-2 sm:p-1 text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-elevated)] transition focus-visible:ring-2 focus-visible:ring-[var(--accent)] cursor-pointer"
                  aria-label="Close command palette"
                >
                  <AnimatedMenuIcon icon={X} type="default" className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* List of actions */}
            <div ref={listRef} className="flex-1 overflow-y-auto overscroll-contain p-2 scrollbar-thin">
              {filteredItems.length === 0 ? (
                <div className="py-12 text-center text-xs text-[var(--text-secondary)]">
                  No courses, decks, or cards match &ldquo;{query}&rdquo;
                </div>
              ) : (
                <div className="space-y-1">
                  {filteredItems.map((item, index) => {
                    const isSelected = index === selectedIndex;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        data-index={index}
                        data-selected={isSelected ? 'true' : undefined}
                        aria-selected={isSelected}
                        onClick={item.onSelect}
                        onMouseEnter={() => setSelectedIndex(index)}
                        className={cx(
                          'menu-item-interactive w-full flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl text-left text-xs transition min-h-[44px] sm:min-h-[42px] focus-visible:ring-2 focus-visible:ring-[var(--accent)] cursor-pointer',
                          isSelected
                            ? 'bg-[var(--surface-elevated)] text-[var(--text-primary)] ring-1 ring-[var(--border-subtle)]'
                            : 'text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)]',
                        )}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <span className="shrink-0">{item.icon}</span>
                          <div className="truncate">
                            <span className="font-semibold text-[var(--text-primary)] block truncate">
                              {item.title}
                            </span>
                            {item.subtitle && (
                              <span className="text-xs text-[var(--text-tertiary)] block truncate font-sans">
                                {item.subtitle}
                              </span>
                            )}
                          </div>
                        </div>

                        {item.badge && (
                          <span className="font-mono text-xs uppercase tracking-wider px-1.5 py-0.5 rounded-md bg-[var(--surface-subtle)] text-[var(--text-tertiary)] border border-[var(--border-subtle)] shrink-0">
                            {item.badge}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Inline Quick-Task Bar when toggled */}
            {quickTaskMode && onQuickAddTask && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!quickTaskDraft.trim()) return;
                  onQuickAddTask(quickTaskDraft);
                  setQuickTaskDraft('');
                  setQuickTaskMode(false);
                  onClose();
                }}
                className="flex items-center gap-2 border-t border-[var(--border-subtle)] bg-[var(--surface-base)]/80 px-4 py-2.5"
              >
                <CheckSquare className="h-4 w-4 text-[#D97757] shrink-0" />
                <input
                  ref={quickTaskInputRef}
                  type="text"
                  value={quickTaskDraft}
                  onChange={(e) => setQuickTaskDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      e.preventDefault();
                      setQuickTaskMode(false);
                    }
                  }}
                  placeholder="Quick add task (@uni @work, tomorrow 5pm, !high)..."
                  aria-label="Quick add task input"
                  className="flex-1 bg-transparent text-xs text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] outline-none"
                />
                <button
                  type="submit"
                  className="rounded-lg bg-[#D97757] px-3 py-1 text-xs font-semibold text-white hover:opacity-90 cursor-pointer"
                >
                  Add
                </button>
              </form>
            )}

            {/* Footer with keyboard guidance & Combine Sets shortcut */}
            <div className="border-t border-[var(--border-subtle)] px-4 py-2 bg-[var(--surface-base)] flex items-center justify-between gap-2 text-xs text-[var(--text-tertiary)]">
              <div className="hidden sm:flex items-center gap-3">
                <span><kbd className="kbd !text-xs">↑</kbd> <kbd className="kbd !text-xs">↓</kbd> navigate</span>
                <span><kbd className="kbd !text-xs">↵</kbd> select</span>
                <span><kbd className="kbd !text-xs">esc</kbd> close</span>
              </div>
              <div className="flex items-center gap-2">
                {onQuickAddTask && (
                  <button
                    type="button"
                    onClick={() => {
                      setQuickTaskMode((v) => !v);
                      setTimeout(() => quickTaskInputRef.current?.focus(), 30);
                    }}
                    className="menu-item-interactive inline-flex items-center gap-1 rounded-lg border border-[#D97757]/35 bg-[#D97757]/10 hover:bg-[#D97757]/20 min-h-[44px] sm:min-h-0 px-2.5 sm:px-2 py-1.5 sm:py-0.5 text-[11px] font-semibold text-[#D97757] transition cursor-pointer"
                  >
                    <Plus className="h-3 w-3" />
                    <span>Quick Task</span>
                  </button>
                )}
                {onCombineSets && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onCombineSets();
                    }}
                    className="menu-item-interactive inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-card)] hover:bg-[var(--surface-elevated)] min-h-[44px] sm:min-h-0 px-2.5 sm:px-2 py-1.5 sm:py-0.5 text-[11px] font-semibold text-[var(--text-primary)] transition cursor-pointer"
                  >
                    <AnimatedMenuIcon icon={Layers} type="layers" className="h-3 w-3 text-[var(--accent)]" />
                    <span>Combine Sets</span>
                  </button>
                )}
                <span className="font-mono text-xs">{filteredItems.length} items</span>
              </div>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
