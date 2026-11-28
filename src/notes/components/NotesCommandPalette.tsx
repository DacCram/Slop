import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpRight, BookOpen, FilePlus2, FileText, Keyboard, Search, X } from 'lucide-react';
import { useNotes } from '../data/NotesContext';
import { searchAllNotes } from '../features/ocrAndSearch';
import { useOsShortcuts } from '../hooks/useOsShortcuts';

interface NotesCommandPaletteProps {
  open: boolean;
  onClose: () => void;
  onOpenPage: (pageId: string) => void;
  onOpenNotebook: (notebookId: string) => void;
  onQuickNote: () => void;
  onOpenImport: () => void;
  onOpenLibrary: () => void;
  onOpenSettings: () => void;
}

export function NotesCommandPalette({
  open,
  onClose,
  onOpenPage,
  onOpenNotebook,
  onQuickNote,
  onOpenImport,
  onOpenLibrary,
  onOpenSettings,
}: NotesCommandPaletteProps) {
  const { activeNotebooks, activeSections, activePages } = useNotes();
  const { formatShortcut } = useOsShortcuts();
  const [query, setQuery] = useState('');
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setShowShortcuts(false);
      setSelectedIndex(0);
      setTimeout(() => inputRef.current?.focus(), 30);
    }
  }, [open]);

  const matchingNotebooks = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return activeNotebooks.slice(0, 6);
    return activeNotebooks.filter(
      (n) =>
        n.title.toLowerCase().includes(q) ||
        (n.courseCode ?? '').toLowerCase().includes(q) ||
        (n.folder ?? '').toLowerCase().includes(q),
    );
  }, [query, activeNotebooks]);

  const results = useMemo(() => {
    if (!query.trim()) {
      return [...activePages]
        .sort((a, b) => b.updatedWallMs - a.updatedWallMs)
        .slice(0, 18)
        .map((p) => ({
          pageId: p.id,
          pageTitle: p.title,
          notebookTitle: activeNotebooks.find((n) => n.id === p.notebookId)?.title ?? 'Notebook',
          sectionTitle: activeSections.find((s) => s.id === p.sectionId)?.title ?? 'Section',
          snippet: p.ocrText?.slice(0, 72) || `${p.strokes.length} strokes`,
          matchSource: 'recent' as const,
        }));
    }
    return searchAllNotes(query, activeNotebooks, activeSections, activePages).slice(0, 18);
  }, [query, activeNotebooks, activeSections, activePages]);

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
        className="lg-surface-strong flex max-h-[80vh] w-full max-w-2xl flex-col overflow-hidden rounded-[32px] text-[var(--sn-ink)]"
      >
        <div className="flex items-center gap-3 border-b border-[var(--sn-glass-border)] px-5 py-4">
          <Search className="h-5 w-5 shrink-0 text-[var(--sn-subtle)]" />
          <input
            ref={inputRef}
            data-testid="command-palette-input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to a notebook, page, handwriting, or printout…"
            className="flex-1 bg-transparent text-base text-[var(--sn-ink)] outline-none placeholder:text-[var(--sn-subtle)]"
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
          <div className="grid grid-cols-2 gap-x-4 gap-y-2 p-6 text-xs text-[var(--sn-muted)]">
            <div><kbd className="font-mono text-[var(--sn-ink)]">{formatShortcut('Z')}</kbd> Undo</div>
            <div><kbd className="font-mono text-[var(--sn-ink)]">{formatShortcut('Y')} / {formatShortcut('Z', { shift: true })}</kbd> Redo</div>
            <div><kbd className="font-mono text-[var(--sn-ink)]">{formatShortcut('A')}</kbd> Select all</div>
            <div><kbd className="font-mono text-[var(--sn-ink)]">{formatShortcut('D')}</kbd> Duplicate</div>
            <div><kbd className="font-mono text-[var(--sn-ink)]">{formatShortcut('C')} / V</kbd> Copy / Paste</div>
            <div><kbd className="font-mono text-[var(--sn-ink)]">Del / Backspace</kbd> Delete selection</div>
            <div><kbd className="font-mono text-[var(--sn-ink)]">Arrows / Shift+Arrows</kbd> Nudge</div>
            <div><kbd className="font-mono text-[var(--sn-ink)]">{formatShortcut('+')} / - / 0</kbd> Zoom</div>
            <div><kbd className="font-mono text-[var(--sn-ink)]">{formatShortcut('F')} / K</kbd> Search</div>
            <div><kbd className="font-mono text-[var(--sn-ink)]">B / H / E / L / T / V</kbd> Tools</div>
          </div>
        ) : (
          <div
            ref={listRef}
            className="min-h-[340px] max-h-[58vh] flex-1 overflow-y-auto overscroll-contain p-3 sn-scrollbar-thin"
          >
            {matchingNotebooks.length > 0 && (
              <div className="mb-3 space-y-1">
                <div className="px-3 py-1 font-mono text-[10px] uppercase tracking-wider text-[var(--sn-subtle)]">
                  Notebooks
                </div>
                {matchingNotebooks.map((nb, idx) => {
                  const isActive = idx === selectedIndex;
                  const nbPageCount = activePages.filter((p) => p.notebookId === nb.id).length;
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
                      className={`flex w-full items-center justify-between gap-3 rounded-[20px] px-4 py-3 text-left transition ${
                        isActive
                          ? 'bg-[var(--sn-surface-soft)] ring-1 ring-[var(--sn-glass-border-strong)]'
                          : 'hover:bg-[var(--sn-surface-soft)]'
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
                      className={`flex w-full items-center justify-between gap-3 rounded-[20px] px-4 py-3 text-left transition ${
                        isActive
                          ? 'bg-[var(--sn-surface-soft)] ring-1 ring-[var(--sn-glass-border-strong)]'
                          : 'hover:bg-[var(--sn-surface-soft)]'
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
          <span className="ml-auto font-mono text-[11px]">{totalItems} items</span>
        </div>
      </div>
    </div>
  );
}
