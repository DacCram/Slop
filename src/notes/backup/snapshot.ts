import type { NotesDatabaseState } from '../data/types';

export interface SlopnotesBackupSnapshot {
  app: 'slopnotes';
  version: 1;
  id: string;
  createdAt: number;
  notebookCount: number;
  pageCount: number;
  checksum: string;
  state: NotesDatabaseState;
}

function simpleChecksum(str: string): string {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

export function buildNotesBackupSnapshot(
  state: NotesDatabaseState,
  opts?: { createdAt?: number },
): SlopnotesBackupSnapshot {
  const createdAt = opts?.createdAt ?? Date.now();
  const normalizedState: NotesDatabaseState = {
    notebooks: Array.isArray(state.notebooks) ? state.notebooks : [],
    sections: Array.isArray(state.sections) ? state.sections : [],
    pages: Array.isArray(state.pages) ? state.pages : [],
    templates: Array.isArray(state.templates) ? state.templates : [],
    stats: state.stats && typeof state.stats === 'object' ? state.stats : {},
  };
  const serializedState = JSON.stringify(normalizedState);
  return {
    app: 'slopnotes',
    version: 1,
    id: `nb_snap_${createdAt.toString(36)}`,
    createdAt,
    notebookCount: normalizedState.notebooks.filter((n) => !n.deleted).length,
    pageCount: normalizedState.pages.filter((p) => !p.deleted).length,
    checksum: simpleChecksum(serializedState),
    state: normalizedState,
  };
}

export function verifyNotesBackupSnapshot(raw: unknown): SlopnotesBackupSnapshot | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Partial<SlopnotesBackupSnapshot> & Partial<NotesDatabaseState>;
  if (obj.app !== 'slopnotes' || obj.version !== 1) return null;

  // Support legacy worker snapshots that had top-level notebooks/sections/pages/templates/stats
  if (!obj.state && Array.isArray(obj.notebooks) && Array.isArray(obj.pages) && !obj.checksum) {
    const legacyState: NotesDatabaseState = {
      notebooks: obj.notebooks,
      sections: Array.isArray(obj.sections) ? obj.sections : [],
      pages: obj.pages,
      templates: Array.isArray(obj.templates) ? obj.templates : [],
      stats: obj.stats && typeof obj.stats === 'object' ? obj.stats : {},
    };
    const createdAt = typeof obj.createdAt === 'number' ? obj.createdAt : Date.now();
    return buildNotesBackupSnapshot(legacyState, { createdAt });
  }

  if (!obj.state || !Array.isArray(obj.state.notebooks) || !Array.isArray(obj.state.pages)) {
    return null;
  }

  const normalizedState: NotesDatabaseState = {
    notebooks: obj.state.notebooks,
    sections: Array.isArray(obj.state.sections) ? obj.state.sections : [],
    pages: obj.state.pages,
    templates: Array.isArray(obj.state.templates) ? obj.state.templates : [],
    stats: obj.state.stats && typeof obj.state.stats === 'object' ? obj.state.stats : {},
  };

  const expected = simpleChecksum(JSON.stringify(normalizedState));
  if (obj.checksum && obj.checksum !== expected) return null;

  return {
    app: 'slopnotes',
    version: 1,
    id: typeof obj.id === 'string' && obj.id ? obj.id : `nb_snap_${Date.now().toString(36)}`,
    createdAt: typeof obj.createdAt === 'number' ? obj.createdAt : Date.now(),
    notebookCount:
      typeof obj.notebookCount === 'number'
        ? obj.notebookCount
        : normalizedState.notebooks.filter((n) => !n.deleted).length,
    pageCount:
      typeof obj.pageCount === 'number'
        ? obj.pageCount
        : normalizedState.pages.filter((p) => !p.deleted).length,
    checksum: obj.checksum ?? expected,
    state: normalizedState,
  };
}
