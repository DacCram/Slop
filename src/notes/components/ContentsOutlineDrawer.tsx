import { useEffect, useState } from 'react';
import { BookmarkPlus, Check, ListTree, Pencil, Pin, PinOff, Trash2, X } from 'lucide-react';
import type { OutlineEntry } from '../data/types';
import { getVisibleChapters } from '../docs/outline';

export interface ContentsOutlineDrawerProps {
  open: boolean;
  pinned?: boolean;
  onTogglePin?: () => void;
  outline: OutlineEntry[];
  activeEntryId?: string | null;
  hasSlides?: boolean;
  onJumpToEntry: (entry: OutlineEntry) => void;
  onUpdateOutline: (nextOutline: OutlineEntry[]) => void;
  onAddEntryAtCurrent: () => void;
  onClose: () => void;
}

export function ContentsOutlineDrawer({
  open,
  pinned = false,
  onTogglePin,
  outline,
  activeEntryId,
  onJumpToEntry,
  onUpdateOutline,
  onAddEntryAtCurrent,
  onClose,
}: ContentsOutlineDrawerProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState('');

  const commitRename = (entryId: string) => {
    const clean = draftTitle.trim();
    if (clean) {
      onUpdateOutline(
        outline.map((item) => (item.id === entryId ? { ...item, title: clean } : item)),
      );
    }
    setEditingId(null);
  };

  const handleDelete = (entryId: string) => {
    onUpdateOutline(outline.filter((item) => item.id !== entryId));
  };

  // Single source of truth used by header count, list, and empty state
  const visibleChapters = getVisibleChapters(outline);

  useEffect(() => {
    if (!open) {
      setEditingId(null);
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !editingId) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, editingId, onClose]);

  return (
    <aside
      data-testid="contents-outline-drawer"
      data-popover-root="true"
      data-no-canvas-touch="true"
      onPointerDown={(e) => e.stopPropagation()}
      onTouchStart={(e) => e.stopPropagation()}
      aria-hidden={!open}
      style={{ touchAction: 'none', overscrollBehavior: 'none' }}
      className={`lg-surface-strong fixed bottom-24 right-3 z-30 flex w-[300px] max-w-[calc(100vw-1.5rem)] flex-col overflow-hidden rounded-[32px] sn-float-drawer p-3.5 text-xs text-[var(--sn-ink)] transition-all duration-200 ease-out ${
        open
          ? 'visible translate-x-0 opacity-100'
          : 'pointer-events-none invisible translate-x-[320px] opacity-0'
      }`}
    >
      <div className="flex items-center justify-between gap-2 border-b border-[var(--sn-glass-border)] pb-2.5">
        <div className="flex items-center gap-2">
          <span className="lg-orb h-7 w-7 text-[var(--sn-accent)]">
            <ListTree className="h-3.5 w-3.5" />
          </span>
          <div>
            <h2 className="sn-serif text-base font-medium leading-tight">Contents</h2>
            <p className="sn-tabular font-mono text-[10px] text-[var(--sn-subtle)]">
              {visibleChapters.length} {visibleChapters.length === 1 ? 'chapter' : 'chapters'}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1">
          {onTogglePin && (
            <button
              type="button"
              onClick={onTogglePin}
              title={pinned ? 'Unpin contents (auto-hide when drawing)' : 'Pin contents open'}
              aria-label={pinned ? 'Unpin contents' : 'Pin contents'}
              className={`lg-orb h-7 w-7 ${pinned ? 'lg-orb-active' : 'text-[var(--sn-muted)] hover:text-[var(--sn-ink)]'}`}
            >
              {pinned ? <Pin className="h-3.5 w-3.5" /> : <PinOff className="h-3.5 w-3.5" />}
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close contents outline"
            className="lg-orb h-7 w-7 text-[var(--sn-muted)] hover:text-[var(--sn-ink)]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div className="mt-2.5">
        <button
          type="button"
          data-testid="btn-outline-add-bookmark"
          onClick={onAddEntryAtCurrent}
          className="inline-flex w-full items-center justify-center gap-1.5 rounded-full bg-[var(--sn-accent-soft)] px-3 py-1.5 text-[11px] font-semibold text-[var(--sn-accent)] transition hover:brightness-95"
        >
          <BookmarkPlus className="h-3.5 w-3.5" /> Add Bookmark / Heading
        </button>
      </div>

      <div className="mt-2.5 flex-1 space-y-1 overflow-y-auto px-1 py-0.5 sn-scrollbar-thin">
        {visibleChapters.length === 0 ? (
          <div className="rounded-[18px] bg-[var(--sn-surface-soft)] px-3 py-6 text-center text-[11px] leading-relaxed text-[var(--sn-muted)]">
            No chapters detected. Import a PDF with chapter headings or add a manual bookmark.
          </div>
        ) : (
          visibleChapters.map((entry) => {
            const isActive = entry.id === activeEntryId;
            const isEditing = editingId === entry.id;
            const indentLevel = Math.max(0, Math.min(2, (entry.level ?? 1) - 1));
            const paddingLeft = 10 + indentLevel * 14;

            return (
              <div
                key={entry.id}
                data-testid={`outline-entry-${entry.id}`}
                style={{ paddingLeft }}
                className={`group flex items-center justify-between gap-1.5 rounded-[16px] border py-1.5 pr-1.5 transition ${
                  isActive
                    ? 'border-[var(--sn-accent)]/45 bg-[var(--sn-accent-soft)] text-[var(--sn-accent)]'
                    : 'border-transparent hover:bg-[var(--sn-surface-soft)]'
                }`}
              >
                {isEditing ? (
                  <div className="flex flex-1 items-center gap-1">
                    <input
                      value={draftTitle}
                      onChange={(e) => setDraftTitle(e.target.value)}
                      onBlur={() => commitRename(entry.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') commitRename(entry.id);
                        else if (e.key === 'Escape') setEditingId(null);
                      }}
                      autoFocus
                      className="lg-input w-full rounded-full px-2.5 py-1 text-xs"
                    />
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => commitRename(entry.id)}
                      aria-label="Save heading name"
                      className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--sn-accent)] text-white"
                    >
                      <Check className="h-3 w-3" />
                    </button>
                  </div>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => onJumpToEntry(entry)}
                      className="flex min-w-0 flex-1 items-center justify-between gap-2 text-left"
                    >
                      <span
                        className={`truncate ${
                          entry.level <= 1
                            ? 'text-xs font-semibold'
                            : entry.level === 2
                              ? 'text-[11px] font-medium'
                              : 'text-[11px] text-[var(--sn-muted)]'
                        } ${isActive ? 'text-[var(--sn-accent)]' : 'text-[var(--sn-ink)]'}`}
                      >
                        {entry.title}
                      </span>
                      <span className="sn-tabular shrink-0 font-mono text-[10px] text-[var(--sn-subtle)]">
                        p.{entry.pageNumber}
                      </span>
                    </button>
                    <div className="flex shrink-0 items-center gap-0.5 opacity-65 transition group-hover:opacity-100 focus-within:opacity-100">
                      <button
                        type="button"
                        aria-label="Rename outline entry"
                        title="Rename"
                        onClick={(e) => {
                          e.stopPropagation();
                          setEditingId(entry.id);
                          setDraftTitle(entry.title);
                        }}
                        className="lg-orb h-6 w-6 text-[var(--sn-muted)] hover:text-[var(--sn-ink)]"
                      >
                        <Pencil className="h-2.5 w-2.5" />
                      </button>
                      <button
                        type="button"
                        aria-label="Delete outline entry"
                        title="Remove"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDelete(entry.id);
                        }}
                        className="lg-orb h-6 w-6 text-[var(--sn-muted)] hover:text-rose-500"
                      >
                        <Trash2 className="h-2.5 w-2.5" />
                      </button>
                    </div>
                  </>
                )}
              </div>
            );
          })
        )}
      </div>
    </aside>
  );
}
