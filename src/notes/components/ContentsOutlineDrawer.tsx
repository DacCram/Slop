import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  BookmarkPlus,
  Check,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  ListTree,
  Pencil,
  Pin,
  PinOff,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { OutlineEntry } from '../data/types';
import type { PlacedPageRect } from '../ink/coordinates';
import {
  buildOutlineTree,
  findOutlineAncestorIds,
  getVisibleChaptersWithDebug,
  type OutlineTreeNode,
} from '../docs/outline';

export interface ContentsOutlineDrawerProps {
  open: boolean;
  pinned?: boolean;
  onTogglePin?: () => void;
  outline: OutlineEntry[];
  activeEntryId?: string | null;
  hasSlides?: boolean;
  /**
   * Live page layout (`stage.getPlacedPages()`); when given, rows are ordered by where each
   * entry really sits, so several printouts on one note page never interleave.
   */
  getPlacedPages?: () => ReadonlyArray<PlacedPageRect>;
  onJumpToEntry: (entry: OutlineEntry) => void;
  onUpdateOutline: (nextOutline: OutlineEntry[]) => void;
  onAddEntryAtCurrent: () => void;
  onClose: () => void;
}

/** Above this many visible entries the drawer offers a filter field. */
export const OUTLINE_FILTER_THRESHOLD = 25;

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

/** Header summary, e.g. "16 chapters · 69 sections" (bookmarks are counted separately). */
export function formatOutlineCounts(chapterCount: number, sectionCount: number, bookmarkCount = 0): string {
  const parts: string[] = [];
  if (chapterCount > 0 || (sectionCount === 0 && bookmarkCount === 0)) {
    parts.push(plural(chapterCount, 'chapter', 'chapters'));
  }
  if (sectionCount > 0) parts.push(plural(sectionCount, 'section', 'sections'));
  if (bookmarkCount > 0) parts.push(plural(bookmarkCount, 'bookmark', 'bookmarks'));
  return parts.join(' · ');
}

const foldText = (s: string): string =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '');

/** Keeps nodes that match `query` or have a matching descendant (matching children only). */
function filterOutlineTree(nodes: ReadonlyArray<OutlineTreeNode>, query: string): OutlineTreeNode[] {
  const out: OutlineTreeNode[] = [];
  for (const node of nodes) {
    const children = filterOutlineTree(node.children, query);
    if (children.length > 0 || foldText(node.entry.title).includes(query)) {
      out.push({ ...node, children });
    }
  }
  return out;
}

function collectExpandableIds(nodes: ReadonlyArray<OutlineTreeNode>, into: string[] = []): string[] {
  for (const node of nodes) {
    if (node.children.length > 0) {
      into.push(node.entry.id);
      collectExpandableIds(node.children, into);
    }
  }
  return into;
}

function findNode(nodes: ReadonlyArray<OutlineTreeNode>, id: string): OutlineTreeNode | null {
  for (const node of nodes) {
    if (node.entry.id === id) return node;
    const hit = findNode(node.children, id);
    if (hit) return hit;
  }
  return null;
}

/** The chain that must be open to show `activeId`: its ancestors, plus itself when it has children. */
function activeChain(tree: ReadonlyArray<OutlineTreeNode>, activeId: string | null | undefined): string[] {
  if (!activeId) return [];
  const chain = findOutlineAncestorIds(tree, activeId);
  if (findNode(tree, activeId)?.children.length) chain.push(activeId);
  return chain;
}

export function ContentsOutlineDrawer({
  open,
  pinned = false,
  onTogglePin,
  outline,
  activeEntryId,
  getPlacedPages,
  onJumpToEntry,
  onUpdateOutline,
  onAddEntryAtCurrent,
  onClose,
}: ContentsOutlineDrawerProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState('');
  const [query, setQuery] = useState('');
  const listRef = useRef<HTMLElement>(null);

  // Single source of truth used by header counts, list, and empty state. `open` is a dependency
  // so the live layout is re-read each time the drawer opens.
  const { visibleChapters, chapterCount, sectionCount, bookmarkCount } = useMemo(
    () => getVisibleChaptersWithDebug(outline, { placedPages: getPlacedPages?.() }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [outline, getPlacedPages, open],
  );
  const tree = useMemo(() => buildOutlineTree(visibleChapters), [visibleChapters]);
  const expandableIds = useMemo(() => collectExpandableIds(tree), [tree]);

  // Chapters start collapsed, except the one holding the active entry.
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set(activeChain(tree, activeEntryId)));
  const wasOpenRef = useRef(open);
  useLayoutEffect(() => {
    if (open && !wasOpenRef.current) {
      setExpanded(new Set(activeChain(tree, activeEntryId)));
      setQuery('');
    }
    wasOpenRef.current = open;
    // Only the open transition resets the tree; later changes keep the reader's choices.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // When the active entry moves (jump, scroll-spy), reveal it without collapsing anything.
  useLayoutEffect(() => {
    if (!open || !activeEntryId) return;
    const chain = activeChain(tree, activeEntryId);
    if (chain.length === 0) return;
    setExpanded((prev) => {
      if (chain.every((id) => prev.has(id))) return prev;
      const next = new Set(prev);
      for (const id of chain) next.add(id);
      return next;
    });
  }, [open, activeEntryId, tree]);

  // Bring the active row into view when the drawer opens or the active entry changes.
  useEffect(() => {
    if (!open || !activeEntryId) return;
    const raf = requestAnimationFrame(() => {
      const row = listRef.current?.querySelector<HTMLElement>('[data-outline-active="true"]');
      if (row && typeof row.scrollIntoView === 'function') row.scrollIntoView({ block: 'nearest' });
    });
    return () => cancelAnimationFrame(raf);
  }, [open, activeEntryId]);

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

  const commitRename = (entryId: string) => {
    const clean = draftTitle.trim();
    if (clean) {
      onUpdateOutline(outline.map((item) => (item.id === entryId ? { ...item, title: clean } : item)));
    }
    setEditingId(null);
  };

  const handleDelete = (entryId: string) => {
    onUpdateOutline(outline.filter((item) => item.id !== entryId));
  };

  const toggle = (id: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const showFilter = visibleChapters.length > OUTLINE_FILTER_THRESHOLD;
  const folded = showFilter ? foldText(query.trim()) : '';
  const filtering = folded.length > 0;
  const shownTree = useMemo(() => (filtering ? filterOutlineTree(tree, folded) : tree), [filtering, tree, folded]);
  const allExpanded = expandableIds.length > 0 && expandableIds.every((id) => expanded.has(id));

  const renderNode = (node: OutlineTreeNode): ReactNode => {
    const { entry } = node;
    const isActive = entry.id === activeEntryId;
    const isEditing = editingId === entry.id;
    const hasChildren = node.children.length > 0;
    const isExpanded = hasChildren && (filtering || expanded.has(entry.id));
    const level = Math.max(1, Math.min(3, entry.level ?? 1));

    return (
      <div key={entry.id}>
        <div
          data-testid={`outline-entry-${entry.id}`}
          data-outline-active={isActive ? 'true' : undefined}
          data-outline-level={level}
          className={`group flex min-h-8 items-center gap-0.5 rounded-[14px] border pr-1 transition-colors duration-150 ease-out [@media(pointer:coarse)]:min-h-11 ${
            isActive
              ? 'border-[var(--sn-accent)]/45 bg-[var(--sn-accent-soft)] text-[var(--sn-accent)]'
              : 'border-transparent hover:bg-[var(--sn-surface-soft)]'
          }`}
        >
          {hasChildren ? (
            <button
              type="button"
              data-testid={`outline-toggle-${entry.id}`}
              aria-expanded={isExpanded}
              aria-label={`${isExpanded ? 'Collapse' : 'Expand'} ${entry.title}`}
              disabled={filtering}
              onClick={() => toggle(entry.id)}
              className="inline-flex h-7 w-6 shrink-0 items-center justify-center rounded-full text-[var(--sn-subtle)] transition-colors duration-150 ease-out hover:text-[var(--sn-ink)] disabled:opacity-60 [@media(pointer:coarse)]:h-11 [@media(pointer:coarse)]:w-9"
            >
              <ChevronRight
                className={`h-3.5 w-3.5 transition-transform duration-150 ease-out ${isExpanded ? 'rotate-90' : ''}`}
              />
            </button>
          ) : (
            <span aria-hidden="true" className="w-6 shrink-0 [@media(pointer:coarse)]:w-9" />
          )}
          {isEditing ? (
            <div className="flex flex-1 items-center gap-1 py-1">
              <input
                value={draftTitle}
                onChange={(e) => setDraftTitle(e.target.value)}
                onBlur={() => commitRename(entry.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') commitRename(entry.id);
                  else if (e.key === 'Escape') setEditingId(null);
                }}
                autoFocus
                aria-label="Heading name"
                className="lg-input w-full rounded-full px-2.5 py-1 text-xs"
              />
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => commitRename(entry.id)}
                aria-label="Save heading name"
                className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--sn-accent)] text-white [@media(pointer:coarse)]:h-9 [@media(pointer:coarse)]:w-9"
              >
                <Check className="h-3 w-3" />
              </button>
            </div>
          ) : (
            <>
              <button
                type="button"
                onClick={() => onJumpToEntry(entry)}
                aria-current={isActive ? 'location' : undefined}
                title={entry.title}
                className="flex min-w-0 flex-1 items-center justify-between gap-2 self-stretch py-1.5 text-left"
              >
                <span
                  className={`truncate ${
                    level === 1
                      ? 'text-xs font-semibold'
                      : level === 2
                        ? 'text-[11px] font-medium'
                        : 'text-[11px] text-[var(--sn-muted)]'
                  } ${isActive ? 'text-[var(--sn-accent)]' : level === 3 ? '' : 'text-[var(--sn-ink)]'}`}
                >
                  {entry.title}
                </span>
                <span className="sn-tabular shrink-0 font-mono text-[10px] text-[var(--sn-subtle)]">
                  p.{entry.pageNumber}
                </span>
              </button>
              <div className="flex shrink-0 items-center gap-0.5 opacity-65 transition-opacity duration-150 ease-out group-hover:opacity-100 focus-within:opacity-100">
                <button
                  type="button"
                  aria-label="Rename outline entry"
                  title="Rename"
                  onClick={(e) => {
                    e.stopPropagation();
                    setEditingId(entry.id);
                    setDraftTitle(entry.title);
                  }}
                  className="lg-orb h-6 w-6 text-[var(--sn-muted)] hover:text-[var(--sn-ink)] [@media(pointer:coarse)]:h-9 [@media(pointer:coarse)]:w-9"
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
                  className="lg-orb h-6 w-6 text-[var(--sn-muted)] hover:text-rose-500 [@media(pointer:coarse)]:h-9 [@media(pointer:coarse)]:w-9"
                >
                  <Trash2 className="h-2.5 w-2.5" />
                </button>
              </div>
            </>
          )}
        </div>
        {isExpanded && (
          <div
            role="group"
            aria-label={entry.title}
            className="ml-3 mt-0.5 space-y-0.5 border-l border-[var(--sn-glass-border)] pl-1 [@media(pointer:coarse)]:ml-[18px]"
          >
            {node.children.map(renderNode)}
          </div>
        )}
      </div>
    );
  };

  return (
    <aside
      data-testid="contents-outline-drawer"
      data-popover-root="true"
      data-no-canvas-touch="true"
      onPointerDown={(e) => e.stopPropagation()}
      onTouchStart={(e) => e.stopPropagation()}
      aria-hidden={!open}
      style={{ touchAction: 'none', overscrollBehavior: 'none' }}
      data-vv-pin="true"
      className={`lg-surface-strong fixed bottom-24 right-3 z-30 flex w-[300px] max-w-[calc(100vw-1.5rem)] flex-col overflow-hidden rounded-[32px] sn-float-drawer p-3.5 text-xs text-[var(--sn-ink)] transition-all duration-200 ease-out xl:w-[340px] min-[1800px]:w-[380px] ${
        open
          ? 'visible translate-x-0 opacity-100'
          : 'pointer-events-none invisible translate-x-[calc(100%+1.5rem)] opacity-0'
      }`}
    >
      <div className="flex items-center justify-between gap-2 border-b border-[var(--sn-glass-border)] pb-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <span className="lg-orb h-7 w-7 shrink-0 text-[var(--sn-accent)]">
            <ListTree className="h-3.5 w-3.5" />
          </span>
          <div className="min-w-0">
            <h2 className="sn-serif text-base font-medium leading-tight">Contents</h2>
            <p
              data-testid="outline-counts"
              className="sn-tabular truncate font-mono text-[10px] text-[var(--sn-subtle)]"
            >
              {formatOutlineCounts(chapterCount, sectionCount, bookmarkCount)}
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {expandableIds.length > 0 && (
            <button
              type="button"
              data-testid="btn-outline-expand-all"
              onClick={() => setExpanded(allExpanded ? new Set() : new Set(expandableIds))}
              title={allExpanded ? 'Collapse all' : 'Expand all'}
              aria-label={allExpanded ? 'Collapse all sections' : 'Expand all sections'}
              className="lg-orb h-7 w-7 text-[var(--sn-muted)] hover:text-[var(--sn-ink)] [@media(pointer:coarse)]:h-9 [@media(pointer:coarse)]:w-9"
            >
              {allExpanded ? <ChevronsDownUp className="h-3.5 w-3.5" /> : <ChevronsUpDown className="h-3.5 w-3.5" />}
            </button>
          )}
          {onTogglePin && (
            <button
              type="button"
              onClick={onTogglePin}
              title={pinned ? 'Unpin contents (auto-hide when drawing)' : 'Pin contents open'}
              aria-label={pinned ? 'Unpin contents' : 'Pin contents'}
              className={`lg-orb h-7 w-7 [@media(pointer:coarse)]:h-9 [@media(pointer:coarse)]:w-9 ${pinned ? 'lg-orb-active' : 'text-[var(--sn-muted)] hover:text-[var(--sn-ink)]'}`}
            >
              {pinned ? <Pin className="h-3.5 w-3.5" /> : <PinOff className="h-3.5 w-3.5" />}
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close contents outline"
            className="lg-orb h-7 w-7 text-[var(--sn-muted)] hover:text-[var(--sn-ink)] [@media(pointer:coarse)]:h-9 [@media(pointer:coarse)]:w-9"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div className="mt-2.5 space-y-2">
        <button
          type="button"
          data-testid="btn-outline-add-bookmark"
          onClick={onAddEntryAtCurrent}
          className="inline-flex w-full items-center justify-center gap-1.5 rounded-full bg-[var(--sn-accent-soft)] px-3 py-1.5 text-[11px] font-semibold text-[var(--sn-accent)] transition duration-150 ease-out hover:brightness-95 [@media(pointer:coarse)]:min-h-11"
        >
          <BookmarkPlus className="h-3.5 w-3.5" /> Add Bookmark / Heading
        </button>
        {showFilter && (
          <label className="lg-input flex items-center gap-1.5 rounded-full px-2.5 py-1 [@media(pointer:coarse)]:min-h-11">
            <Search aria-hidden="true" className="h-3 w-3 shrink-0 text-[var(--sn-subtle)]" />
            <input
              type="search"
              data-testid="outline-filter"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape' && query) {
                  e.stopPropagation();
                  setQuery('');
                }
              }}
              placeholder="Filter contents"
              aria-label="Filter contents"
              className="min-w-0 flex-1 bg-transparent text-xs text-[var(--sn-ink)] outline-none placeholder:text-[var(--sn-subtle)] [&::-webkit-search-cancel-button]:hidden [@media(pointer:coarse)]:text-[16px]"
            />
          </label>
        )}
      </div>

      <nav
        ref={listRef}
        aria-label="Document contents"
        style={{ touchAction: 'pan-y', overscrollBehavior: 'contain' }}
        className="mt-2.5 flex-1 space-y-0.5 overflow-y-auto px-0.5 py-0.5 sn-scrollbar-thin"
      >
        {visibleChapters.length === 0 ? (
          <div className="rounded-[18px] bg-[var(--sn-surface-soft)] px-3 py-6 text-center text-[11px] leading-relaxed text-[var(--sn-muted)]">
            No chapters detected. Import a PDF with chapter headings or add a manual bookmark.
          </div>
        ) : shownTree.length === 0 ? (
          <div
            data-testid="outline-filter-empty"
            className="px-3 py-6 text-center text-[11px] leading-relaxed text-[var(--sn-muted)]"
          >
            No entries match “{query.trim()}”.
          </div>
        ) : (
          shownTree.map(renderNode)
        )}
      </nav>
    </aside>
  );
}
