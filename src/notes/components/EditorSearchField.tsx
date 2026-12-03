import {
  useCallback,
  useDeferredValue,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type MutableRefObject,
  type ReactNode,
  type Ref,
} from 'react';
import {
  BookOpen,
  ChevronDown,
  ChevronUp,
  Command as CommandIcon,
  FileText,
  ListTree,
  Search,
  Table2,
  Tag,
  Type,
  X,
} from 'lucide-react';
import type { NoteNotebook, NotePage, OutlineEntry } from '../data/types';
import type { PrintoutDocument } from '../docs/types';
import { findRawMatches, normalizeForSearch } from '../docs/textSearch';
import { useDocumentFind, type DocumentFindHit, type DocumentFindRect } from '../hooks/useDocumentFind';
import { useNotesSearch, type NotesSearchPageResult } from '../hooks/useNotesSearch';
import { useOsShortcuts } from '../hooks/useOsShortcuts';
import type { PlacedPageRect } from '../ink/coordinates';

/**
 * Integrated editor search: find in the open document (positioned PDF hits, typed text,
 * tables, tags), the page's contents, all notes, and editor commands, in one field.
 *
 * - variant 'inline': a glass pill for the editor header (PC and wide iPad) with an
 *   anchored dropdown. Mount it inside a container that is hidden below lg (1024px).
 * - variant 'overlay': a full-width top sheet for narrow screens, mounted by its parent
 *   (open it with flushSync inside the tap and pass autoFocus so iOS raises the keyboard).
 *
 * Ctrl/Cmd+F: the app dispatches EDITOR_SEARCH_EVENT (cancelable). The inline field claims
 * it (preventDefault, focus, select) only when the viewport is at least 1024px wide; below
 * that the parent opens the overlay (see useEditorSearchOverlayShortcut), which claims the
 * event itself while it is mounted.
 */

export const EDITOR_SEARCH_EVENT = 'slopnotes:editor-search';
export type EditorSearchScope = 'page' | 'all';
export interface EditorSearchEventDetail {
  scope: EditorSearchScope;
}

const WIDE_VIEWPORT_QUERY = '(min-width:1024px)';

/** True when the inline field is the one on screen (lg and up, like the header layout). */
export function isWideSearchViewport(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return true;
  return window.matchMedia(WIDE_VIEWPORT_QUERY).matches;
}

function prefersTouch(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(pointer: coarse)').matches;
}

function readScope(ev: Event): EditorSearchScope {
  const detail = (ev as CustomEvent<Partial<EditorSearchEventDetail> | null>).detail;
  return detail?.scope === 'all' ? 'all' : 'page';
}

/**
 * For the parent of the overlay variant: below 1024px, claims Ctrl/Cmd+F
 * (EDITOR_SEARCH_EVENT) and calls `onOpen` with the requested scope. Call onOpen's state
 * update normally; a hardware-keyboard shortcut does not need flushSync.
 */
export function useEditorSearchOverlayShortcut(
  onOpen: (scope: EditorSearchScope) => void,
  enabled = true,
): void {
  const onOpenRef = useRef(onOpen);
  onOpenRef.current = onOpen;
  useEffect(() => {
    if (!enabled) return;
    const handler = (ev: Event) => {
      if (ev.defaultPrevented || isWideSearchViewport()) return;
      ev.preventDefault();
      onOpenRef.current(readScope(ev));
    };
    window.addEventListener(EDITOR_SEARCH_EVENT, handler);
    return () => window.removeEventListener(EDITOR_SEARCH_EVENT, handler);
  }, [enabled]);
}

export interface EditorSearchCommand {
  id: string;
  label: string;
  hint?: string;
  keywords: string[];
  icon?: ReactNode;
  run(): void;
}

/** A find hit as reported to the parent; `rects` holds one box per line of the match. */
export type EditorSearchHit = DocumentFindHit;

export interface EditorSearchFieldProps {
  variant: 'inline' | 'overlay';
  page: NotePage;
  getPlacedPages(): PlacedPageRect[];
  getDocument(printoutId: string): PrintoutDocument | null;
  /** Contents entries to offer (the visible outline); filtered by the query. */
  outline?: OutlineEntry[];
  onJumpToOutline?(entry: OutlineEntry): void;
  commands?: EditorSearchCommand[];
  /** Every hit (world coordinates, document order) and the active one; [] / -1 when cleared. */
  onHitsChange(hits: EditorSearchHit[], activeIndex: number): void;
  /** Scroll the given world rect into view (the active hit's union box). */
  onJump(rect: DocumentFindRect): void;
  onOpenPage(pageId: string): void;
  onOpenNotebook?(notebookId: string): void;
  /** Overlay: Cancel, Esc on an empty field, or a row that leaves the document. */
  onRequestClose?(): void;
  autoFocus?: boolean;
  inputRef?: Ref<HTMLInputElement>;
  /** World Y at the top of the viewport, so the search starts on the visible page. */
  getViewportWorldY?(): number;
  /** Scope to start in (e.g. 'all' for Ctrl/Cmd+Shift+F). Default 'page'. */
  defaultScope?: EditorSearchScope;
  className?: string;
}

type Row =
  | { kind: 'hit'; key: string; hit: DocumentFindHit; hitIndex: number }
  | { kind: 'more'; key: string; label: string; scope: EditorSearchScope }
  | { kind: 'outline'; key: string; entry: OutlineEntry }
  | { kind: 'page'; key: string; result: NotesSearchPageResult }
  | { kind: 'notebook'; key: string; notebook: NoteNotebook }
  | { kind: 'command'; key: string; command: EditorSearchCommand };

interface RowGroup {
  id: string;
  label: string;
  meta?: string;
  rows: Row[];
  /** Shown instead of rows when there are none. */
  empty?: string;
}

const MAX_HIT_ROWS = 80;
const MAX_HIT_ROWS_ALL = 3;
const MAX_OUTLINE_EMPTY = 8;
const MAX_OUTLINE_MATCHES = 6;
const MAX_COMMANDS = 6;
const MAX_PAGES = 8;
const MAX_NOTEBOOKS = 5;

/** True when every word of the folded query appears in the command's label, hint or keywords. */
export function commandMatches(command: EditorSearchCommand, foldedQuery: string): boolean {
  if (!foldedQuery) return true;
  const hay = normalizeForSearch([command.label, command.hint ?? '', ...command.keywords].join(' '));
  return foldedQuery.split(' ').every((word) => hay.includes(word));
}

function rankCommands(commands: readonly EditorSearchCommand[], q: string): EditorSearchCommand[] {
  if (!q) return commands.slice(0, MAX_COMMANDS);
  const matched = commands.filter((c) => commandMatches(c, q));
  const starts = (c: EditorSearchCommand) => (normalizeForSearch(c.label).startsWith(q) ? 0 : 1);
  return matched.sort((a, b) => starts(a) - starts(b)).slice(0, MAX_COMMANDS);
}

function setRef<T>(ref: Ref<T> | undefined, value: T | null) {
  if (!ref) return;
  if (typeof ref === 'function') ref(value);
  else (ref as MutableRefObject<T | null>).current = value;
}

const MARK_CLASS = 'rounded-[3px] bg-[var(--sn-accent-soft)] text-[var(--sn-ink)] [box-decoration-break:clone]';

function Marked({ text, start, end }: { text: string; start: number; end: number }) {
  if (start < 0 || end <= start || end > text.length) return <>{text}</>;
  return (
    <>
      {text.slice(0, start)}
      <mark className={MARK_CLASS}>{text.slice(start, end)}</mark>
      {text.slice(end)}
    </>
  );
}

/** Highlights the first occurrence of an already folded query in `text`. */
function MarkQuery({ text, q }: { text: string; q: string }) {
  const [m] = q ? findRawMatches(text, q, 1) : [];
  return m ? <Marked text={text} start={m.start} end={m.end} /> : <>{text}</>;
}

function hitChip(hit: DocumentFindHit): { label: string; icon?: ReactNode } {
  switch (hit.kind) {
    case 'text':
      return { label: 'Text', icon: <Type className="h-3 w-3" aria-hidden /> };
    case 'table':
      return { label: 'Table', icon: <Table2 className="h-3 w-3" aria-hidden /> };
    case 'tag':
      return { label: 'Tag', icon: <Tag className="h-3 w-3" aria-hidden /> };
    default:
      return { label: hit.pageNumber ? `p. ${hit.pageNumber}` : 'Page' };
  }
}

const CHIP_CLASS =
  'inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--sn-surface-soft)] px-2 py-0.5 font-mono text-[10px] text-[var(--sn-muted)] sn-tabular';

export function EditorSearchField({
  variant,
  page,
  getPlacedPages,
  getDocument,
  outline,
  onJumpToOutline,
  commands,
  onHitsChange,
  onJump,
  onOpenPage,
  onOpenNotebook,
  onRequestClose,
  autoFocus,
  inputRef,
  getViewportWorldY,
  defaultScope = 'page',
  className,
}: EditorSearchFieldProps) {
  const { formatShortcut } = useOsShortcuts();
  const find = useDocumentFind({
    page,
    getPlacedPages,
    getDocument,
    onHitsChange,
    onJump,
    getViewportWorldY,
  });
  const { query, hits, activeIndex, searching, truncated } = find;

  const [scope, setScope] = useState<EditorSearchScope>(defaultScope);
  const [listOpen, setListOpen] = useState(Boolean(autoFocus) || variant === 'overlay');
  const [focused, setFocused] = useState(false);
  const [selected, setSelected] = useState(-1);

  const rootRef = useRef<HTMLDivElement | null>(null);
  const innerInputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const pointerInsideRef = useRef(false);
  const baseId = useId();
  const listId = `${baseId}-results`;
  const rowId = (i: number) => `${baseId}-row-${i}`;

  const setInputRef = useCallback(
    (el: HTMLInputElement | null) => {
      innerInputRef.current = el;
      setRef(inputRef, el);
    },
    [inputRef],
  );

  // Typing stays responsive: the dropdown's notes, contents and command filtering follow a
  // deferred copy of the query (document find is debounced inside useDocumentFind).
  const deferredQuery = useDeferredValue(query);
  const q = useMemo(() => normalizeForSearch(deferredQuery), [deferredQuery]);
  const hasQuery = query.trim().length > 0;

  // All-notes search only runs while its results are on screen, so ink edits (which
  // change the notes context) do not rescan every notebook in the background.
  const notes = useNotesSearch(deferredQuery, { enabled: scope === 'all' && listOpen });

  const groups = useMemo<RowGroup[]>(() => {
    const out: RowGroup[] = [];
    const cmdRows = rankCommands(commands ?? [], q).map<Row>((command) => ({
      kind: 'command',
      key: `cmd:${command.id}`,
      command,
    }));
    const outlineRows = (outline ?? [])
      .filter((entry) => !q || normalizeForSearch(entry.title).includes(q))
      .slice(0, q ? MAX_OUTLINE_MATCHES : MAX_OUTLINE_EMPTY)
      .map<Row>((entry) => ({ kind: 'outline', key: `ol:${entry.id}`, entry }));

    if (q) {
      const docLimit = scope === 'page' ? MAX_HIT_ROWS : MAX_HIT_ROWS_ALL;
      const hitRows: Row[] = hits
        .slice(0, docLimit)
        .map((hit, hitIndex) => ({ kind: 'hit', key: `hit:${hit.key}`, hit, hitIndex }));
      if (scope === 'all' && hits.length > MAX_HIT_ROWS_ALL) {
        hitRows.push({
          kind: 'more',
          key: 'more:page',
          label: `Show all ${truncated ? `${hits.length}+` : hits.length} in this document`,
          scope: 'page',
        });
      }
      const countLabel = hits.length ? `${hits.length}${truncated ? '+' : ''}` : searching ? '' : '0';
      out.push({
        id: 'doc',
        label: 'In this document',
        meta: countLabel,
        rows: hitRows,
        empty: searching ? 'Searching…' : 'No matches in this document',
      });
      if (scope === 'page') {
        if (outlineRows.length) out.push({ id: 'outline', label: 'Contents', rows: outlineRows });
        out.push({
          id: 'more-all',
          label: 'All notes',
          rows: [{ kind: 'more', key: 'more:all', label: `Search all notes for “${deferredQuery.trim()}”`, scope: 'all' }],
        });
      }
    } else if (scope === 'page' && outlineRows.length) {
      out.push({ id: 'outline', label: 'Contents', rows: outlineRows });
    }

    if (scope === 'all') {
      const pageRows = notes.pages
        .filter((p) => p.pageId !== page.id || !q)
        .slice(0, MAX_PAGES)
        .map<Row>((result) => ({ kind: 'page', key: `pg:${result.pageId}`, result }));
      out.push({
        id: 'pages',
        label: q ? 'Pages' : 'Recent pages',
        rows: pageRows,
        empty: q ? 'No other pages match' : undefined,
      });
      const nbRows = notes.notebooks
        .slice(0, MAX_NOTEBOOKS)
        .map<Row>((notebook) => ({ kind: 'notebook', key: `nb:${notebook.id}`, notebook }));
      if (nbRows.length) out.push({ id: 'notebooks', label: 'Notebooks', rows: nbRows });
    }

    if (cmdRows.length) out.push({ id: 'commands', label: 'Commands', rows: cmdRows });
    return out.filter((g) => g.rows.length > 0 || g.empty);
  }, [commands, outline, q, deferredQuery, scope, hits, truncated, searching, notes, page.id]);

  const rows = useMemo(() => groups.flatMap((g) => g.rows), [groups]);
  const rowIndexByKey = useMemo(() => new Map(rows.map((r, i) => [r.key, i])), [rows]);
  const showList = listOpen && groups.length > 0;

  // A new query or scope starts with nothing selected, so Enter steps through hits.
  useEffect(() => {
    setSelected(-1);
  }, [q, scope]);

  useEffect(() => {
    if (selected >= rows.length) setSelected(rows.length ? rows.length - 1 : -1);
  }, [rows.length, selected]);

  useEffect(() => {
    if (selected < 0 || !showList) return;
    const el = listRef.current?.querySelector<HTMLElement>(`[data-row-index="${selected}"]`);
    el?.scrollIntoView?.({ block: 'nearest' });
  }, [selected, showList]);

  // Ctrl/Cmd+F (and Shift for all notes), dispatched by the app shell while in the editor.
  useEffect(() => {
    const handler = (ev: Event) => {
      if (variant === 'inline' && !isWideSearchViewport()) return;
      ev.preventDefault();
      setScope(readScope(ev));
      setListOpen(true);
      const input = innerInputRef.current;
      if (input) {
        input.focus();
        input.select();
      }
    };
    window.addEventListener(EDITOR_SEARCH_EVENT, handler);
    return () => window.removeEventListener(EDITOR_SEARCH_EVENT, handler);
  }, [variant]);

  const blurInput = useCallback(() => {
    const input = innerInputRef.current;
    if (input && typeof document !== 'undefined' && document.activeElement === input) input.blur();
  }, []);

  // A tap or click outside (the canvas, other chrome) closes the list and gives up focus,
  // so the iPad keyboard drops and tool shortcuts work again while writing.
  useEffect(() => {
    if (!listOpen && !focused) return;
    const onDown = (e: PointerEvent) => {
      const root = rootRef.current;
      if (!root || (e.target instanceof Node && root.contains(e.target))) return;
      setListOpen(false);
      setSelected(-1);
      blurInput();
    };
    document.addEventListener('pointerdown', onDown, true);
    return () => document.removeEventListener('pointerdown', onDown, true);
  }, [listOpen, focused, blurInput]);

  /** Leave the field after a row that navigates away from the current find. */
  const finish = useCallback(
    (opts: { clear?: boolean; close?: boolean }) => {
      setListOpen(false);
      setSelected(-1);
      if (opts.clear) find.clear();
      if (variant === 'overlay' && opts.close) onRequestClose?.();
      else blurInput();
    },
    [find, variant, onRequestClose, blurInput],
  );

  const activateRow = useCallback(
    (row: Row) => {
      switch (row.kind) {
        case 'hit':
          find.goTo(row.hitIndex);
          setListOpen(false);
          setSelected(-1);
          // Touch: drop the keyboard so the match is visible. Mouse/keyboard: stay in the
          // field so Enter keeps stepping.
          if (variant === 'overlay' || prefersTouch()) blurInput();
          return;
        case 'more':
          setScope(row.scope);
          setListOpen(true);
          innerInputRef.current?.focus();
          return;
        case 'outline':
          finish({ clear: true, close: true });
          onJumpToOutline?.(row.entry);
          return;
        case 'page':
          // Keep the query: on the opened page the same search runs and jumps to its first match.
          setListOpen(false);
          setSelected(-1);
          blurInput();
          onOpenPage(row.result.pageId);
          return;
        case 'notebook':
          finish({ clear: true, close: true });
          onOpenNotebook?.(row.notebook.id);
          return;
        case 'command':
          finish({ clear: true, close: true });
          row.command.run();
          return;
      }
    },
    [find, variant, blurInput, finish, onJumpToOutline, onOpenPage, onOpenNotebook],
  );

  const onKeyDown = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return;
    const consume = () => {
      e.preventDefault();
      e.stopPropagation();
    };
    switch (e.key) {
      case 'ArrowDown':
      case 'ArrowUp': {
        if (!rows.length) return;
        consume();
        setListOpen(true);
        const n = rows.length;
        if (!showList) {
          setSelected(e.key === 'ArrowDown' ? 0 : n - 1);
          return;
        }
        setSelected((cur) =>
          e.key === 'ArrowDown' ? (cur + 1 + n) % n : cur <= 0 ? n - 1 : cur - 1,
        );
        return;
      }
      case 'Enter': {
        consume();
        if (showList && selected >= 0 && rows[selected]) {
          activateRow(rows[selected]);
          return;
        }
        if (!hasQuery) return;
        if (e.shiftKey) find.prev();
        else find.next();
        setListOpen(false);
        return;
      }
      case 'Escape': {
        consume();
        if (hasQuery) {
          find.clear();
          setSelected(-1);
          return;
        }
        setListOpen(false);
        setSelected(-1);
        if (variant === 'overlay' && onRequestClose) onRequestClose();
        else innerInputRef.current?.blur();
        return;
      }
      default:
        return;
    }
  };

  const total = hits.length;
  const counter = !hasQuery
    ? ''
    : total === 0
      ? searching
        ? '…'
        : '0 of 0'
      : `${activeIndex >= 0 ? activeIndex + 1 : '–'} of ${total}${truncated ? '+' : ''}`;

  const input = (
    <input
      ref={setInputRef}
      data-testid="editor-search-input"
      type="search"
      role="combobox"
      aria-label={scope === 'all' ? 'Search all notes' : 'Find in this document'}
      aria-expanded={showList}
      aria-controls={listId}
      aria-autocomplete="list"
      aria-activedescendant={showList && selected >= 0 ? rowId(selected) : undefined}
      enterKeyHint="search"
      autoComplete="off"
      autoCorrect="off"
      autoCapitalize="none"
      spellCheck={false}
      autoFocus={autoFocus}
      value={query}
      placeholder={scope === 'all' ? 'Search all notes' : 'Search this document'}
      onChange={(e) => {
        find.setQuery(e.target.value);
        setListOpen(true);
      }}
      onFocus={() => {
        setFocused(true);
        setListOpen(true);
      }}
      onBlur={(e) => {
        setFocused(false);
        if (pointerInsideRef.current) return;
        const next = e.relatedTarget as Node | null;
        if (!next || !rootRef.current?.contains(next)) setListOpen(false);
      }}
      onKeyDown={onKeyDown}
      className="min-w-0 flex-1 appearance-none bg-transparent text-[16px] text-[var(--sn-ink)] outline-none placeholder:text-[var(--sn-subtle)] [@media(hover:hover)_and_(pointer:fine)]:text-sm [&::-webkit-search-cancel-button]:hidden [&::-webkit-search-decoration]:hidden"
    />
  );

  const stepper = hasQuery ? (
    <>
      <span
        data-testid="editor-search-count"
        aria-live="polite"
        className="shrink-0 whitespace-nowrap font-mono text-[10.5px] text-[var(--sn-subtle)] sn-tabular"
      >
        {counter}
      </span>
      <span className="flex shrink-0 items-center">
        <button
          type="button"
          data-testid="editor-search-prev"
          aria-label="Previous match"
          disabled={total === 0}
          onClick={() => find.prev()}
          className="sn-btn-ghost h-8 w-8 disabled:opacity-35 [@media(pointer:coarse)]:h-9 [@media(pointer:coarse)]:w-9"
        >
          <ChevronUp className="h-4 w-4" aria-hidden />
        </button>
        <button
          type="button"
          data-testid="editor-search-next"
          aria-label="Next match"
          disabled={total === 0}
          onClick={() => find.next()}
          className="sn-btn-ghost h-8 w-8 disabled:opacity-35 [@media(pointer:coarse)]:h-9 [@media(pointer:coarse)]:w-9"
        >
          <ChevronDown className="h-4 w-4" aria-hidden />
        </button>
      </span>
      <button
        type="button"
        data-testid="editor-search-clear"
        aria-label="Clear search"
        onClick={() => {
          find.clear();
          setSelected(-1);
          innerInputRef.current?.focus();
        }}
        className="sn-btn-ghost h-8 w-8 shrink-0 [@media(pointer:coarse)]:h-9 [@media(pointer:coarse)]:w-9"
      >
        <X className="h-3.5 w-3.5" aria-hidden />
      </button>
    </>
  ) : null;

  const scopeControl = (
    <div className="flex items-center gap-2 border-b border-[var(--sn-glass-border)] px-3 py-2">
      <div
        role="radiogroup"
        aria-label="Search scope"
        className="inline-flex rounded-full bg-[var(--sn-surface-soft)] p-0.5"
      >
        {(
          [
            ['page', 'This document'],
            ['all', 'All notes'],
          ] as const
        ).map(([value, label]) => (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={scope === value}
            data-testid={`editor-search-scope-${value}`}
            onClick={() => {
              setScope(value);
              innerInputRef.current?.focus();
            }}
            className={`rounded-full px-3 py-1 text-[11px] font-medium transition-colors duration-150 ease-out ${
              scope === value
                ? 'bg-[var(--sn-active-bg)] text-[var(--sn-active-ink)]'
                : 'text-[var(--sn-muted)] [@media(hover:hover)]:hover:text-[var(--sn-ink)]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>
      <span className="ml-auto truncate font-mono text-[10px] uppercase tracking-wider text-[var(--sn-subtle)]">
        {hasQuery && searching ? 'Searching' : hasQuery ? `${total}${truncated ? '+' : ''} in document` : 'Find'}
      </span>
    </div>
  );

  const renderRow = (row: Row) => {
    const index = rowIndexByKey.get(row.key) ?? -1;
    const isSelected = index === selected;
    const common = {
      id: rowId(index),
      'data-row-index': index,
      role: 'option' as const,
      'aria-selected': isSelected,
      onMouseEnter: () => setSelected(index),
      onClick: () => activateRow(row),
      className: `sn-menu-row flex w-full items-center gap-3 rounded-[18px] px-3 py-2 text-left text-[13px] leading-snug transition-colors duration-150 ease-out ${
        isSelected ? 'ring-1 ring-[var(--sn-glass-border-strong)]' : ''
      }`,
    };
    switch (row.kind) {
      case 'hit': {
        const chip = hitChip(row.hit);
        const isActive = row.hitIndex === activeIndex;
        return (
          <button
            key={row.key}
            type="button"
            {...common}
            data-testid="editor-search-hit"
            data-current={isActive ? 'true' : undefined}
            aria-current={isActive ? 'true' : undefined}
          >
            <span className={CHIP_CLASS}>
              {chip.icon}
              {chip.label}
            </span>
            <span className="min-w-0 flex-1 truncate text-[var(--sn-muted)]">
              <Marked text={row.hit.snippet} start={row.hit.matchStart} end={row.hit.matchEnd} />
            </span>
          </button>
        );
      }
      case 'more':
        return (
          <button key={row.key} type="button" {...common} data-testid={`editor-search-more-${row.scope}`}>
            <Search className="h-3.5 w-3.5 shrink-0 text-[var(--sn-subtle)]" aria-hidden />
            <span className="min-w-0 flex-1 truncate text-[var(--sn-ink)]">{row.label}</span>
          </button>
        );
      case 'outline':
        return (
          <button key={row.key} type="button" {...common} data-testid="editor-search-outline">
            <ListTree className="h-3.5 w-3.5 shrink-0 text-[var(--sn-subtle)]" aria-hidden />
            <span
              className={`min-w-0 flex-1 truncate ${row.entry.level <= 1 ? 'font-medium text-[var(--sn-ink)]' : 'text-[var(--sn-muted)]'}`}
              style={{ paddingLeft: `${Math.max(0, Math.min(2, row.entry.level - 1)) * 12}px` }}
            >
              <MarkQuery text={row.entry.title} q={q} />
            </span>
            <span className={CHIP_CLASS}>p. {row.entry.pageNumber}</span>
          </button>
        );
      case 'page':
        return (
          <button key={row.key} type="button" {...common} data-testid="editor-search-page">
            <FileText className="h-3.5 w-3.5 shrink-0 text-[var(--sn-subtle)]" aria-hidden />
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium text-[var(--sn-ink)]">
                <MarkQuery text={row.result.pageTitle} q={q} />
              </span>
              <span className="block truncate text-[11.5px] text-[var(--sn-muted)]">
                {row.result.notebookTitle} / {row.result.sectionTitle}
                {row.result.snippet ? ' · ' : ''}
                <MarkQuery text={row.result.snippet} q={q} />
              </span>
            </span>
            {row.result.matchSource !== 'recent' && <span className={CHIP_CLASS}>{row.result.matchSource}</span>}
          </button>
        );
      case 'notebook':
        return (
          <button key={row.key} type="button" {...common} data-testid="editor-search-notebook">
            <span
              className="sn-jewel inline-flex h-5 w-5 shrink-0 items-center justify-center text-white"
              style={{ backgroundColor: row.notebook.coverColor }}
            >
              <BookOpen className="h-3 w-3" aria-hidden />
            </span>
            <span className="min-w-0 flex-1 truncate font-medium text-[var(--sn-ink)]">
              <MarkQuery text={row.notebook.title} q={q} />
            </span>
          </button>
        );
      case 'command':
        return (
          <button key={row.key} type="button" {...common} data-testid={`editor-search-command-${row.command.id}`}>
            <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center text-[var(--sn-subtle)] [&>svg]:h-3.5 [&>svg]:w-3.5">
              {row.command.icon ?? <CommandIcon aria-hidden />}
            </span>
            <span className="min-w-0 flex-1 truncate text-[var(--sn-ink)]">
              <MarkQuery text={row.command.label} q={q} />
            </span>
            {row.command.hint && (
              <kbd className="shrink-0 rounded-md border border-[var(--sn-glass-border)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--sn-muted)]">
                {row.command.hint}
              </kbd>
            )}
          </button>
        );
    }
  };

  const list = (
    <div
      ref={listRef}
      id={listId}
      role="listbox"
      aria-label="Search results"
      className={`overflow-y-auto overscroll-contain p-2 sn-scrollbar-thin ${
        variant === 'inline'
          ? 'max-h-[min(60dvh,520px,calc(100dvh-var(--notes-keyboard-inset-bottom,0px)-9rem))]'
          : 'max-h-[calc(100dvh-var(--notes-keyboard-inset-bottom,0px)-var(--sn-float-top)-7.5rem)]'
      }`}
    >
      {groups.map((g) => (
        <div key={g.id} role="group" aria-label={g.label} data-testid={`editor-search-group-${g.id}`} className="mb-1 last:mb-0">
          <div className="flex items-baseline justify-between px-3 pb-1 pt-2 font-mono text-[10px] uppercase tracking-wider text-[var(--sn-subtle)]">
            <span>{g.label}</span>
            {g.meta ? <span className="sn-tabular">{g.meta}</span> : null}
          </div>
          {g.rows.length ? (
            g.rows.map(renderRow)
          ) : (
            <p className="px-3 py-2 text-[12.5px] text-[var(--sn-muted)]">{g.empty}</p>
          )}
          {g.id === 'doc' && scope === 'page' && hits.length > MAX_HIT_ROWS ? (
            <p className="px-3 py-1.5 text-[11.5px] text-[var(--sn-subtle)]">
              Showing the first {MAX_HIT_ROWS}. Press Enter to step through all {total}
              {truncated ? '+' : ''}.
            </p>
          ) : null}
        </div>
      ))}
    </div>
  );

  const footer = (
    <div className="hidden items-center gap-3 border-t border-[var(--sn-glass-border)] px-4 py-2 font-mono text-[10px] text-[var(--sn-subtle)] [@media(hover:hover)_and_(pointer:fine)]:flex">
      <span>↑↓ select</span>
      <span>↵ next match</span>
      <span>⇧↵ previous</span>
      <span className="ml-auto">esc {hasQuery ? 'clear' : 'close'}</span>
    </div>
  );

  // Clicks inside keep focus in the input (a blur would close the list before the click
  // lands); scroll bars and the input itself behave normally.
  const rootHandlers = {
    onMouseDown: (e: ReactMouseEvent) => {
      if (e.target !== innerInputRef.current) e.preventDefault();
    },
    onPointerDown: () => {
      pointerInsideRef.current = true;
      const release = () => {
        window.removeEventListener('pointerup', release, true);
        window.removeEventListener('pointercancel', release, true);
        setTimeout(() => {
          pointerInsideRef.current = false;
        }, 0);
      };
      window.addEventListener('pointerup', release, true);
      window.addEventListener('pointercancel', release, true);
    },
  };

  if (variant === 'overlay') {
    return (
      <div
        ref={rootRef}
        data-testid="editor-search-overlay"
        data-popover-root="true"
        data-no-canvas-touch="true"
        className={`pointer-events-auto fixed inset-x-0 z-50 px-3 sn-float-top sn-safe-x ${className ?? ''}`}
        {...rootHandlers}
      >
        <div className="lg-surface-strong mx-auto flex w-full max-w-xl flex-col overflow-hidden rounded-[26px] text-[var(--sn-ink)]">
          <div className="flex h-12 items-center gap-1.5 pl-3.5 pr-1.5">
            <Search className="h-4 w-4 shrink-0 text-[var(--sn-subtle)]" aria-hidden />
            {input}
            {stepper}
            <button
              type="button"
              data-testid="editor-search-cancel"
              onClick={() => {
                find.clear();
                setListOpen(false);
                onRequestClose?.();
              }}
              className="shrink-0 rounded-full px-2.5 py-1.5 text-[15px] font-medium text-[var(--sn-accent)] transition-opacity duration-150 ease-out active:opacity-60"
            >
              Cancel
            </button>
          </div>
          {showList ? (
            <div data-testid="editor-search-dropdown" className="border-t border-[var(--sn-glass-border)]">
              {scopeControl}
              {list}
            </div>
          ) : null}
        </div>
      </div>
    );
  }

  const expanded = focused || showList;
  // At rest with nothing typed, the field is a search orb; a tap (or Ctrl/Cmd+F) focuses the
  // input inside it, which grows it into the full field. It shrinks back once left empty.
  const collapsed = !expanded && !hasQuery;
  return (
    <div
      ref={rootRef}
      data-testid="editor-search"
      data-popover-root="true"
      data-no-canvas-touch="true"
      data-collapsed={collapsed ? 'true' : undefined}
      className={`relative flex w-full min-w-0 justify-end ${className ?? ''}`}
      {...rootHandlers}
    >
      <label
        data-expanded={expanded ? 'true' : undefined}
        title={collapsed ? `Search (${formatShortcut('F')})` : undefined}
        className={`flex min-w-0 cursor-text items-center gap-1.5 overflow-hidden transition-[max-width,width,border-color,padding] duration-200 ease-out motion-reduce:transition-none ${
          collapsed
            ? 'lg-orb h-10 w-10 max-w-[40px] cursor-pointer justify-center rounded-full px-0 text-[var(--sn-ink)]'
            : 'lg-pill h-11'
        } ${
          collapsed
            ? ''
            : expanded
              ? 'w-full max-w-[520px] border-[var(--sn-accent)] pl-3.5 pr-1.5 xl:max-w-[600px]'
              : 'w-full max-w-[360px] pl-3.5 pr-1.5 xl:max-w-[460px]'
        }`}
      >
        <Search
          className={`h-4 w-4 shrink-0 ${collapsed ? 'text-[var(--sn-ink)]' : 'text-[var(--sn-subtle)]'}`}
          aria-hidden
        />
        <span className={collapsed ? 'sn-search-collapsed-input' : 'contents'}>{input}</span>
        {stepper}
      </label>
      {showList ? (
        <div
          data-testid="editor-search-dropdown"
          className="lg-surface-strong absolute left-1/2 top-[calc(100%+8px)] z-50 flex w-[min(600px,calc(100vw-24px))] -translate-x-1/2 flex-col overflow-hidden rounded-[26px] text-left text-[var(--sn-ink)]"
        >
          {scopeControl}
          {list}
          {footer}
        </div>
      ) : null}
    </div>
  );
}
