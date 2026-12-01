import { useMemo } from 'react';
import { useNotes } from '../data/NotesContext';
import type { NoteNotebook, NotePage, NoteSection } from '../data/types';
import { searchAllNotes, type SearchResultItem } from '../features/ocrAndSearch';

export interface NotesSearchPageResult {
  pageId: string;
  pageTitle: string;
  notebookTitle: string;
  sectionTitle: string;
  snippet: string;
  matchSource: SearchResultItem['matchSource'] | 'recent';
}

export interface NotesSearchResults {
  notebooks: NoteNotebook[];
  pages: NotesSearchPageResult[];
}

const MAX_NOTEBOOKS_EMPTY = 6;
const MAX_PAGES = 18;

/**
 * Notebooks and pages matching `query` across all notes. An empty query lists
 * the first notebooks and the most recently edited pages. Pure so it can be
 * tested without the notes context.
 */
export function computeNotesSearch(
  query: string,
  notebooks: readonly NoteNotebook[],
  sections: readonly NoteSection[],
  pages: readonly NotePage[],
): NotesSearchResults {
  const q = query.trim().toLowerCase();
  if (!q) {
    const nbTitle = new Map(notebooks.map((n) => [n.id, n.title]));
    const secTitle = new Map(sections.map((s) => [s.id, s.title]));
    return {
      notebooks: notebooks.slice(0, MAX_NOTEBOOKS_EMPTY),
      pages: [...pages]
        .sort((a, b) => b.updatedWallMs - a.updatedWallMs)
        .slice(0, MAX_PAGES)
        .map((p) => ({
          pageId: p.id,
          pageTitle: p.title,
          notebookTitle: nbTitle.get(p.notebookId) ?? 'Notebook',
          sectionTitle: secTitle.get(p.sectionId) ?? 'Section',
          snippet: p.ocrText?.slice(0, 72) || `${p.strokes.length} strokes`,
          matchSource: 'recent' as const,
        })),
    };
  }
  return {
    notebooks: notebooks.filter(
      (n) =>
        n.title.toLowerCase().includes(q) ||
        (n.courseCode ?? '').toLowerCase().includes(q) ||
        (n.folder ?? '').toLowerCase().includes(q),
    ),
    pages: searchAllNotes(query, notebooks, sections, pages).slice(0, MAX_PAGES),
  };
}

const EMPTY_RESULTS: NotesSearchResults = { notebooks: [], pages: [] };

/**
 * Notebooks and pages matching `query` across all notes (see computeNotesSearch).
 * With `enabled: false` it returns a stable empty result and does no work, for callers
 * that only show these results some of the time.
 */
export function useNotesSearch(query: string, opts?: { enabled?: boolean }): NotesSearchResults {
  const enabled = opts?.enabled ?? true;
  const { activeNotebooks, activeSections, activePages } = useNotes();
  return useMemo(
    () =>
      enabled ? computeNotesSearch(query, activeNotebooks, activeSections, activePages) : EMPTY_RESULTS,
    [enabled, query, activeNotebooks, activeSections, activePages],
  );
}
