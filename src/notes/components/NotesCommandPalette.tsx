import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpRight, BookOpen, FilePlus2, FileText, Keyboard, Search, X } from 'lucide-react';
import { useNotes } from '../data/NotesContext';
import { useNotesSearch } from '../hooks/useNotesSearch';
import { useOsShortcuts } from '../hooks/useOsShortcuts';

export type NotesCommandPaletteView = 'search' | 'shortcuts';

interface NotesCommandPaletteProps {
  open: boolean;
  /** 'shortcuts' opens straight onto the keyboard and gesture sheet. */
  initialView?: NotesCommandPaletteView;
  onClose: () => void;
  onOpenPage: (pageId: string) => void;
  onOpenNotebook: (notebookId: string) => void;
  onQuickNote: () => void;
  onOpenImport: () => void;
  onOpenLibrary: () => void;
  onOpenSettings: () => void;
}

interface ShortcutRow {
  keys: string;
  label: string;
}

interface ShortcutGroup {
  title: string;
  rows: ShortcutRow[];
}

/** Grouped keyboard, pen and touch shortcuts shown on the palette's shortcut sheet. */
export function buildShortcutGroups(
  formatShortcut: (key: string, opts?: { shift?: boolean; alt?: boolean }) => string,
): ShortcutGroup[] {
  return [
    {
      title: 'Navigate',
      rows: [
        { keys: 'PgUp / PgDn', label: 'Previous / next page' },
        { keys: 'Home / End', label: 'Start / end of the document' },
        { keys: formatShortcut('G'), label: 'Go to page' },
        { keys: formatShortcut('F'), label: 'Find in this document' },
        { keys: formatShortcut('K'), label: 'Search all notes' },
        { keys: 'Space + drag', label: 'Pan the page' },
        { keys: `${formatShortcut('+')} / - / 0`, label: 'Zoom in / out / reset' },
      ],
    },
    {
      title: 'Edit',
      rows: [
        { keys: formatShortcut('Z'), label: 'Undo' },
        { keys: `${formatShortcut('Y')} / ${formatShortcut('Z', { shift: true })}`, label: 'Redo' },
        { keys: formatShortcut('A'), label: 'Select all' },
        { keys: formatShortcut('D'), label: 'Duplicate' },
        { keys: `${formatShortcut('C')} / V`, label: 'Copy / paste' },
        { keys: 'Del / Backspace', label: 'Delete selection' },
        { keys: 'Arrows / Shift+Arrows', label: 'Nudge selection' },
        { keys: 'Esc', label: 'Deselect, close menus, clear search' },
      ],
    },
    {
      title: 'Pen and tools',
      rows: [
        { keys: 'B / H / E / L / T / V', label: 'Pen, highlighter, eraser, lasso, text, select' },
        { keys: '[ / ]', label: 'Thinner / thicker' },
        { keys: '1 2 3 4', label: 'Pick a colour' },
      ],
    },
    {
      title: 'iPad and pen',
      rows: [
        { keys: 'Two-finger tap', label: 'Undo' },
        { keys: 'Three-finger tap', label: 'Redo' },
        { keys: 'Pencil / pen button', label: 'Switch between pen and eraser' },
        { keys: 'Pinch', label: 'Zoom' },
      ],
    },
  ];
}

export function NotesCommandPalette({
  open,
  initialView,
  onClose,
  onOpenPage,
  onOpenNotebook,
  onQuickNote,
  onOpenImport,
  onOpenLibrary,
  onOpenSettings,
}: NotesCommandPaletteProps) {
  const { activePages } = useNotes();
  const { formatShortcut } = useOsShortcuts();
  const [query, setQuery] = useState('');
  const [showShortcuts, setShowShortcuts] = useState(initialView === 'shortcuts');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  // Reset when (re)opened. Focus runs in the layout phase, i.e. in the same commit as the
  // open, so a flushSync open from a tap keeps the gesture and iOS raises the keyboard;
  // the input's autoFocus covers the first mount the same way.
  useLayoutEffect(() => {
    if (!open) return;
    setQuery('');
    setShowShortcuts(initialView === 'shortcuts');
    setSelectedIndex(0);
    if (document.activeElement !== inputRef.current) inputRef.current?.focus();
  }, [open, initialView]);

  const { notebooks: matchingNotebooks, pages: results } = useNotesSearch(query);

  const pageCountByNotebook = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of activePages) counts.set(p.notebookId, (counts.get(p.notebookId) ?? 0) + 1);
    return counts;
  }, [activePages]);

  const shortcutGroups = useMemo(() => buildShortcutGroups(formatShortcut), [formatShortcut]);

  const totalItems = matchingNotebooks.length + results.length;

  useEffect(() => {
    setSelectedIndex(0);
  }, [query, totalItems]);

  useEffect(() => {
    if (!open || showShortcuts || totalItems === 0) return;
    const container = listRef.current;
    if (!container) return;
    if (selectedIndex === 0) {
      container.scrollTop = 0;
      return;
    }
    const el = container.querySelector(`[data-index="${selectedIndex}"]`) as HTMLElement | null;
    if (!el) return;
    const cRect = container.getBoundingClientRect();
    const eRect = el.getBoundingClientRect();
    if (eRect.top < cRect.top + 8) {
      container.scrollTop -= Math.ceil(cRect.top + 8 - eRect.top);
    } else if (eRect.bottom > cRect.bottom - 8) {
      container.scrollTop += Math.ceil(eRect.bottom - (cRect.bottom - 8));
    }
  }, [selectedIndex, open, showShortcuts, totalItems]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      if (showShortcuts || totalItems === 0) return;
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelectedIndex((idx) => (idx + 1) % totalItems);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelectedIndex((idx) => (idx - 1 + totalItems) % totalItems);
      } else if (e.key === 'PageDown') {
        e.preventDefault();
        setSelectedIndex((idx) => Math.min(totalItems - 1, idx + 5));
      } else if (e.key === 'PageUp') {
        e.preventDefault();
        setSelectedIndex((idx) => Math.max(0, idx - 5));
      } else if (e.key === 'Enter') {
        const activeEl = document.activeElement;
        if (activeEl && activeEl.tagName === 'BUTTON') return;
        e.preventDefault();
        if (selectedIndex < matchingNotebooks.length) {
          const nb = matchingNotebooks[selectedIndex];
          if (nb) {
            onClose();
            onOpenNotebook(nb.id);
          }
        } else {
          const pg = results[selectedIndex - matchingNotebooks.length];
          if (pg) {
            onClose();
            onOpenPage(pg.pageId);
          }
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    open,
    showShortcuts,
    totalItems,
    selectedIndex,
    matchingNotebooks,
    results,
    onClose,
    onOpenNotebook,
    onOpenPage,
  ]);

  if (!open) return null;

  return (
    <div
      data-testid="notes-command-palette"
      data-modal-backdrop="true"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-start justify-center bg-[var(--sn-backdrop)] p-3 pt-10 backdrop-blur-md sm:p-4 sm:pt-16"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="lg-surface-strong flex max-h-[80vh] w-full max-w-2xl flex-col overflow-hidden rounded-[32px] text-[var(--sn-ink)] supports-[height:100dvh]:max-h-[min(80dvh,calc(100dvh-var(--notes-keyboard-inset-bottom,0px)-3.5rem))]"
      >
        <div className="flex items-center gap-3 border-b border-[var(--sn-glass-border)] px-5 py-4">
          <Search className="h-5 w-5 shrink-0 text-[var(--sn-subtle)]" />
          <input
            ref={inputRef}
            data-testid="command-palette-input"
            type="search"
            enterKeyHint="search"
            autoFocus
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            aria-label="Search notebooks and pages"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to a notebook, page, handwriting, or printout…"
            className="min-w-0 flex-1 appearance-none bg-transparent text-base text-[var(--sn-ink)] outline-none placeholder:text-[var(--sn-subtle)] [&::-webkit-search-cancel-button]:hidden [&::-webkit-search-decoration]:hidden"
          />
          <span className="hidden rounded-full border border-[var(--sn-glass-border)] bg-[var(--sn-surface-soft)] px-2.5 py-0.5 font-mono text-[11px] text-[var(--sn-muted)] sm:inline-flex">
            {formatShortcut('K')}
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close search"
            className="lg-orb h-8 w-8 shrink-0 text-[var(--sn-muted)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex flex-wrap gap-1.5 border-b border-[var(--sn-glass-border)] px-5 py-2.5 text-xs">
          <button
            type="button"
            onClick={() => {
              onClose();
              onQuickNote();
            }}
            className="sn-btn-primary px-3.5 py-1 text-xs"
          >
            <FilePlus2 className="h-3.5 w-3.5" /> Quick Note
          </button>
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenImport();
            }}
            className="rounded-full bg-[var(--sn-surface-soft)] px-3 py-1 text-[var(--sn-ink)] transition hover:bg-[var(--sn-surface-soft-hover)]"
          >
            Import OneNote / PDF
          </button>
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenLibrary();
            }}
            className="rounded-full bg-[var(--sn-surface-soft)] px-3 py-1 text-[var(--sn-ink)] transition hover:bg-[var(--sn-surface-soft-hover)]"
          >
            Library
          </button>
          <button
            type="button"
            data-testid="command-palette-shortcuts-toggle"
            aria-pressed={showShortcuts}
            onClick={() => setShowShortcuts((s) => !s)}
            className={`inline-flex items-center gap-1 rounded-full px-3 py-1 transition ${
              showShortcuts
                ? 'bg-[var(--sn-accent-soft)] text-[var(--sn-accent)]'
                : 'bg-[var(--sn-surface-soft)] text-[var(--sn-muted)] hover:text-[var(--sn-ink)]'
            }`}
          >
            <Keyboard className="h-3.5 w-3.5" /> Shortcuts
          </button>
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenSettings();
            }}
            className="rounded-full bg-[var(--sn-surface-soft)] px-3 py-1 text-[var(--sn-muted)] transition hover:text-[var(--sn-ink)]"
          >
            Settings
          </button>
        </div>

        {showShortcuts ? (
          <div
            data-testid="command-palette-shortcuts"
            className="grid min-h-0 flex-1 grid-cols-1 gap-x-8 gap-y-5 overflow-y-auto overscroll-contain px-6 py-5 text-xs sn-scrollbar-thin sm:grid-cols-2"
          >
            {shortcutGroups.map((group) => (
              <section key={group.title} aria-label={group.title}>
                <h3 className="mb-1.5 border-b border-[var(--sn-glass-border)] pb-1.5 font-mono text-[10px] font-normal uppercase tracking-wider text-[var(--sn-subtle)]">
                  {group.title}
                </h3>
                <dl className="space-y-0.5">
                  {group.rows.map((row) => (
                    <div key={row.label} className="flex items-baseline justify-between gap-3 py-1">
                      <dt className="min-w-0 text-[var(--sn-muted)]">{row.label}</dt>
                      <dd className="shrink-0">
                        <kbd className="rounded-md border border-[var(--sn-glass-border)] bg-[var(--sn-surface-soft)] px-1.5 py-0.5 font-mono text-[10.5px] text-[var(--sn-ink)]">
                          {row.keys}
                        </kbd>
                      </dd>
                    </div>
                  ))}
                </dl>
              </section>
            ))}
          </div>
        ) : (
          <div
            ref={listRef}
            className="min-h-[min(340px,calc(100dvh-var(--notes-keyboard-inset-bottom,0px)-17rem))] max-h-[58vh] flex-1 overflow-y-auto overscroll-contain p-3 sn-scrollbar-thin"
          >
            {matchingNotebooks.length > 0 && (
              <div className="mb-3 space-y-1">
                <div className="px-3 py-1 font-mono text-[10px] uppercase tracking-wider text-[var(--sn-subtle)]">
                  Notebooks
                </div>
                {matchingNotebooks.map((nb, idx) => {
                  const isActive = idx === selectedIndex;
                  const nbPageCount = pageCountByNotebook.get(nb.id) ?? 0;
                  return (
                    <button
                      key={nb.id}
                      type="button"
                      data-index={idx}
                      data-testid={`palette-notebook-${nb.id}`}
                      onMouseEnter={() => setSelectedIndex(idx)}
                      onClick={() => {
                        onClose();
                        onOpenNotebook(nb.id);
                      }}
                      role="option"
                      aria-selected={isActive}
                      className={`sn-menu-row flex w-full items-center justify-between gap-3 rounded-[20px] px-4 py-3 text-left transition ${
                        isActive ? 'ring-1 ring-[var(--sn-glass-border-strong)]' : ''
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <span
                          className="sn-jewel inline-flex h-7 w-7 shrink-0 items-center justify-center text-white"
                          style={{ backgroundColor: nb.coverColor }}
                        >
                          <BookOpen className="h-3.5 w-3.5" />
                        </span>
                        <div className="min-w-0">
                          <div className="truncate text-sm font-semibold text-[var(--sn-ink)]">
                            {nb.title}
                          </div>
                          <div className="truncate text-xs text-[var(--sn-muted)]">
                            {nbPageCount} {nbPageCount === 1 ? 'page' : 'pages'} in notebook
                          </div>
                        </div>
                      </div>
                      <span className="ml-2 inline-flex shrink-0 items-center gap-1 rounded-full border border-[var(--sn-glass-border)] bg-[var(--sn-surface-soft)] px-2.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-[var(--sn-muted)]">
                        notebook
                        {isActive && <ArrowUpRight className="h-3 w-3 text-[var(--sn-accent)]" />}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            {results.length > 0 && (
              <div className="space-y-1">
                <div className="px-3 py-1 font-mono text-[10px] uppercase tracking-wider text-[var(--sn-subtle)]">
                  Pages
                </div>
                {results.map((r, idx) => {
                  const itemIndex = matchingNotebooks.length + idx;
                  const isActive = itemIndex === selectedIndex;
                  return (
                    <button
                      key={r.pageId}
                      type="button"
                      data-index={itemIndex}
                      onMouseEnter={() => setSelectedIndex(itemIndex)}
                      onClick={() => {
                        onClose();
                        onOpenPage(r.pageId);
                      }}
                      role="option"
                      aria-selected={isActive}
                      className={`sn-menu-row flex w-full items-center justify-between gap-3 rounded-[20px] px-4 py-3 text-left transition ${
                        isActive ? 'ring-1 ring-[var(--sn-glass-border-strong)]' : ''
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <FileText className="h-4 w-4 shrink-0 text-[var(--sn-muted)]" />
                        <div className="min-w-0">
                          <div className="truncate text-sm font-semibold text-[var(--sn-ink)]">
                            {r.pageTitle}
                          </div>
                          <div className="truncate text-xs text-[var(--sn-muted)]">
                            {r.notebookTitle} / {r.sectionTitle} · {r.snippet}
                          </div>
                        </div>
                      </div>
                      <span className="ml-2 inline-flex shrink-0 items-center gap-1 rounded-full border border-[var(--sn-glass-border)] bg-[var(--sn-surface-soft)] px-2.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-[var(--sn-muted)]">
                        {r.matchSource}
                        {isActive && <ArrowUpRight className="h-3 w-3 text-[var(--sn-accent)]" />}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            {matchingNotebooks.length === 0 && results.length === 0 && (
              <p className="px-3 py-12 text-center text-sm text-[var(--sn-muted)]">
                No matching notebooks or pages found.
              </p>
            )}
          </div>
        )}

        <div className="flex items-center justify-between gap-2 border-t border-[var(--sn-glass-border)] px-5 py-2.5 text-xs text-[var(--sn-subtle)]">
          <div className="hidden items-center gap-3 sm:flex">
            <span>
              <kbd className="rounded-full border border-[var(--sn-glass-border)] px-1.5 py-0.5 font-mono text-[10px]">↑</kbd>{' '}
              <kbd className="rounded-full border border-[var(--sn-glass-border)] px-1.5 py-0.5 font-mono text-[10px]">↓</kbd>{' '}
              navigate
            </span>
            <span>
              <kbd className="rounded-full border border-[var(--sn-glass-border)] px-1.5 py-0.5 font-mono text-[10px]">↵</kbd>{' '}
              select
            </span>
            <span>
              <kbd className="rounded-full border border-[var(--sn-glass-border)] px-1.5 py-0.5 font-mono text-[10px]">esc</kbd>{' '}
              close
            </span>
          </div>
          <span className="ml-auto font-mono text-[11px]">
            {showShortcuts ? 'Shortcuts' : `${totalItems} items`}
          </span>
        </div>
      </div>
    </div>
  );
}
