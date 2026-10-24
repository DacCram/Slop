import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Brain,
  Folder,
  Layers,
  Plus,
  Search,
  Settings,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import type { Deck, Folder as FolderType } from '../types';
import { cx } from '../lib/util';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  decks: Deck[];
  courses: FolderType[];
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
}

interface PaletteAction {
  id: string;
  category: 'Actions' | 'Courses' | 'Decks' | 'Cards';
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
  onSelectDeck,
  onSelectCourse,
  onSelectCard,
  onNewDeck,
  onImport,
  onOpenWeakSpots,
  onCombineSets,
  onOpenSettings,
}: CommandPaletteProps) {
  useBodyScrollLock(open);
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const modKey = 'Ctrl';

  // Build items list - strictly content jumper: Courses, Decks, Cards
  const allItems: PaletteAction[] = useMemo(() => {
    const list: PaletteAction[] = [];    // Actions category (surfaced when user searches)
    if (query.trim().length > 0) {
      if (onNewDeck) {
        list.push({
          id: 'action-new-deck',
          category: 'Actions',
          title: 'Create New Deck',
          subtitle: 'Add a new flashcard deck',
          badge: 'Action',
          icon: <Plus className="h-4 w-4 text-emerald-400" />,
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
          icon: <Upload className="h-4 w-4 text-sky-400" />,
          onSelect: () => {
            onClose();
            onImport();
          },
        });
      }
      if (onOpenWeakSpots) {
        list.push({
          id: 'action-weak-spots',
          category: 'Actions',
          title: 'Diagnose Weak Spots & Leeches',
          subtitle: 'Review high-lapse memory failure cards',
          badge: 'Action',
          icon: <Sparkles className="h-4 w-4 text-amber-400" />,
          onSelect: () => {
            onClose();
            onOpenWeakSpots();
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
          icon: <Layers className="h-4 w-4 text-purple-400" />,
          onSelect: () => {
            onClose();
            onCombineSets();
          },
        });
      }
      if (onOpenSettings) {
        list.push({
          id: 'action-settings',
          category: 'Actions',
          title: 'Open Settings',
          subtitle: 'Configure daily goals, reminders, and shortcuts',
          badge: 'Action',
          icon: <Settings className="h-4 w-4 text-slate-400" />,
          onSelect: () => {
            onClose();
            onOpenSettings();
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
        icon: <Folder className="h-4 w-4 text-[var(--accent)]" />,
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
        icon: <Layers className="h-4 w-4 text-[var(--text-secondary)]" />,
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
      for (const d of decks) {
        for (const c of d.cards) {
          if (c.front.toLowerCase().includes(q) || c.back.toLowerCase().includes(q)) {
            list.push({
              id: `card-${c.id}`,
              category: 'Cards',
              title: c.front,
              subtitle: `in ${d.name} · ${c.back}`,
              badge: 'Card',
              icon: <Brain className="h-4 w-4 text-[var(--accent)]" />,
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
            if (matchedCount >= 8) break;
          }
        }
        if (matchedCount >= 8) break;
      }
    }

    return list;
  }, [decks, courses, query, onClose, onSelectCourse, onSelectDeck, onSelectCard]);

  // Filter items by query
  const filteredItems = useMemo(() => {
    if (!query.trim()) return allItems;
    const q = query.toLowerCase().trim();
    return allItems.filter(
      (item) => item.title.toLowerCase().includes(q) || (item.subtitle && item.subtitle.toLowerCase().includes(q)),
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

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex items-start justify-center p-4 pt-16 sm:pt-24">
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
            initial={{ opacity: 0, scale: 0.96, y: -10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: -10 }}
            transition={{ type: 'spring', stiffness: 450, damping: 35 }}
            className="relative w-full max-w-xl overflow-hidden rounded-2xl border border-[var(--border-subtle)] dark:border-white/[0.08] bg-[var(--surface-card)] dark:bg-[linear-gradient(180deg,rgba(30,34,43,0.85)_0%,rgba(19,22,28,0.92)_100%)] shadow-glass backdrop-blur-xl z-10 flex flex-col max-h-[75vh]"
          >
            {/* Liquid Glass Specular Highlight Line */}
            <div className="pointer-events-none absolute inset-x-0 top-0 h-[1px] bg-gradient-to-r from-transparent via-white/40 dark:via-white/15 to-transparent z-20" />
            {/* Search Input Bar */}
            <div className="relative flex items-center border-b border-[var(--border-subtle)] px-4 py-3">
              <Search className="h-5 w-5 text-[var(--text-tertiary)] shrink-0 mr-3" />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder="Jump to a course, deck, or card..."
                className="w-full bg-transparent text-sm text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] outline-none"
                aria-label="Command palette input"
              />
              <div className="flex items-center gap-1.5 shrink-0 ml-2">
                <span className="kbd !text-xs !px-1.5 !py-0.5 font-mono">
                  {modKey} K
                </span>
                <button
                  onClick={onClose}
                  className="rounded-lg p-1 text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-elevated)] transition focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                  aria-label="Close command palette"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* List of actions */}
            <div className="flex-1 overflow-y-auto overscroll-contain p-2 scrollbar-thin">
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
                        onClick={item.onSelect}
                        onMouseEnter={() => setSelectedIndex(index)}
                        className={cx(
                          'w-full flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl text-left text-xs transition min-h-[42px] focus-visible:ring-2 focus-visible:ring-[var(--accent)]',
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

            {/* Footer with keyboard guidance & Combine Sets shortcut */}
            <div className="border-t border-[var(--border-subtle)] px-4 py-2 bg-[var(--surface-base)] flex items-center justify-between gap-2 text-xs text-[var(--text-tertiary)]">
              <div className="flex items-center gap-3">
                <span><kbd className="kbd !text-xs">↑</kbd> <kbd className="kbd !text-xs">↓</kbd> navigate</span>
                <span><kbd className="kbd !text-xs">↵</kbd> select</span>
                <span><kbd className="kbd !text-xs">esc</kbd> close</span>
              </div>
              <div className="flex items-center gap-2">
                {onCombineSets && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onCombineSets();
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-card)] hover:bg-[var(--surface-elevated)] px-2 py-0.5 text-[11px] font-semibold text-[var(--text-primary)] transition cursor-pointer"
                  >
                    <Layers className="h-3 w-3 text-[var(--accent)]" />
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
