import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { NOTEBOOK_COLOR_PALETTE, pickDistinctNotebookColor } from './notebookColors';
import {
  clearAllNotesStores,
  deletePagePreview,
  flushPendingPageSaves,
  getNotebookLastPageId,
  loadLocalBlobRecord,
  loadNotesDatabase,
  readLastViewedMap,
  readNotesSetting,
  recordPageViewed,
  registerRemoteBlobLoader,
  registerRemoteBlobSaver,
  saveBlobRecord,
  saveNotebookRecord,
  savePageRecord,
  saveSectionRecord,
  saveStatDay,
  saveTemplateRecord,
  setNotebookLastPageId,
  writeNotesSetting,
} from './idbStore';
import type {
  CustomPageTemplate,
  NoteNotebook,
  NotebookVisit,
  NotePage,
  NoteSection,
  NotesDatabaseState,
  PageVersionSnapshot,
} from './types';
import { getDeviceId, getDeviceLabel, shouldRecordVisit, visitTimesByPage } from './notebookVisit';
import {
  connectWithNotesSetupToken,
  disconnectNotesAccount,
  NotesSyncAdapter,
  SETTING_NOTES_AUTH_TOKEN,
  SETTING_NOTES_USER_EMAIL,
  type NotesSyncStatus,
  type RemoteChangedEntities,
} from '../sync/notesSyncAdapter';
import {
  downloadNotesBlobFromCloud,
  flushPendingNotesBlobUploads,
  resetUploadedBlobCache,
  setRemoteBlobAuthToken,
  uploadNotesBlobToCloud,
} from '../sync/blobSync';
import {
  addLocalSlopcardsLabel,
  addLocalSlopcardsSubtask,
  clearCompletedLocalSlopcardsTasks,
  createLocalSlopcardsTask,
  deleteLocalSlopcardsLabel,
  deleteLocalSlopcardsSubtask,
  hasPendingLocalSlopcardsTaskChanges,
  insertPrebuiltLocalSlopcardsTask,
  loadActiveSlopcardsLabels,
  loadActiveSlopcardsTasks,
  reorderLocalSlopcardsTasks,
  resetSlopcardsTasksSyncCursor,
  restoreLocalSlopcardsTasksSnapshot,
  softDeleteLocalSlopcardsTask,
  sortSlopcardsTasks,
  syncSlopcardsTasksWithCloud,
  toggleLocalSlopcardsSubtask,
  toggleLocalSlopcardsTask,
  updateLocalSlopcardsLabel,
  updateLocalSlopcardsSubtask,
  updateLocalSlopcardsTask,
  type SlopcardsLabelColorKey,
  type SlopcardsTaskLabel,
  type SlopcardsTaskPriority,
  type SlopcardsTaskRecurrence,
  type SlopcardsTasksSyncStatus,
  type SlopcardsTodoTask,
} from '../sync/slopcardsTasks';
import { syncGeminiSettingsWithCloud } from '../features/geminiConfig';
import {
  backUpNotesToDriveNow,
  clearCachedNotesDriveToken,
  downloadNotesDriveBackup,
  fetchNotesDriveAccessToken,
  getNotesDriveBackupStatus,
  isNotesDailyDriveBackupDue,
  listNotesDriveBackups,
  markNotesDriveConnected,
  type NotesDriveBackupMeta,
} from '../backup/driveBackup';
import { getNotesApiEndpoint } from '../sync/endpoint';
import type { ParsedOneNoteExport } from '../import/onenoteImporter';

export type SaveIndicatorState = 'saved' | 'saving' | 'offline' | 'error';

interface NotesContextValue {
  loaded: boolean;
  notebooks: NoteNotebook[];
  sections: NoteSection[];
  pages: NotePage[];
  activeNotebooks: NoteNotebook[];
  activeSections: NoteSection[];
  activePages: NotePage[];
  recentPages: NotePage[];
  deletedPages: NotePage[];
  deletedNotebooks: NoteNotebook[];
  lastViewedMap: Record<string, number>;
  markPageViewed: (pageId: string) => void;
  openTodos: number;
  slopcardsTasks: SlopcardsTodoTask[];
  slopcardsLabels: SlopcardsTaskLabel[];
  slopcardsTasksStatus: SlopcardsTasksSyncStatus;
  slopcardsTasksError: string | null;
  syncSlopcardsTasksNow: (options?: { force?: boolean }) => Promise<boolean>;
  addSlopcardsTodo: (input: {
    title: string;
    details?: string;
    space?: string;
    priority?: SlopcardsTaskPriority;
    dueDate?: string;
    dueTime?: string;
    recurrence?: SlopcardsTaskRecurrence | null;
    subtasks?: string[];
  }) => Promise<SlopcardsTodoTask>;
  updateSlopcardsTodo: (id: string, patch: Partial<SlopcardsTodoTask>) => Promise<void>;
  toggleSlopcardsTodo: (id: string) => Promise<void>;
  deleteSlopcardsTodo: (id: string) => Promise<void>;
  clearCompletedSlopcardsTodos: (spaceFilter?: string) => Promise<void>;
  reorderSlopcardsTodos: (orderedIds: string[]) => Promise<void>;
  restoreSlopcardsTodos: (snapshot: SlopcardsTodoTask[]) => Promise<void>;
  insertPrebuiltSlopcardsTodo: (task: SlopcardsTodoTask) => Promise<void>;
  addSlopcardsSubtask: (taskId: string, title: string) => Promise<void>;
  toggleSlopcardsSubtask: (taskId: string, subtaskId: string) => Promise<void>;
  updateSlopcardsSubtask: (taskId: string, subtaskId: string, title: string) => Promise<void>;
  deleteSlopcardsSubtask: (taskId: string, subtaskId: string) => Promise<void>;
  addSlopcardsLabel: (name: string, color?: SlopcardsLabelColorKey) => Promise<void>;
  updateSlopcardsLabel: (id: string, patch: Partial<SlopcardsTaskLabel>) => Promise<void>;
  deleteSlopcardsLabel: (id: string) => Promise<void>;
  syncGeminiSettingsNow: (opts?: { push?: boolean }) => Promise<{ ok: boolean; error?: string }>;
  folders: string[];
  createFolder: (name: string) => void;
  templates: CustomPageTemplate[];
  stats: Record<string, number>;
  syncStatus: NotesSyncStatus;
  saveState: SaveIndicatorState;
  authEmail: string | null;
  isAuthenticated: boolean;
  driveConnected: boolean;
  driveLastBackupAt: number | null;
  driveLastError: string | null;
  unlockedSectionIds: Set<string>;
  createNotebook: (title: string, courseCode?: string, coverColor?: string, folder?: string) => Promise<NoteNotebook>;
  createNotebookWithStarter: (
    title: string,
    opts?: { courseCode?: string; coverColor?: string; folder?: string },
  ) => Promise<{ notebook: NoteNotebook; section: NoteSection; page: NotePage }>;
  renameNotebook: (id: string, title: string) => Promise<void>;
  updateNotebook: (nb: NoteNotebook) => Promise<void>;
  /** Remember (and sync) the page and place last read in a notebook, throttled. */
  recordNotebookVisit: (notebookId: string, visit: Omit<NotebookVisit, 'deviceId' | 'deviceLabel' | 'at'>) => void;
  deleteNotebook: (id: string) => Promise<void>;
  restoreNotebook: (id: string) => Promise<void>;
  createSection: (notebookId: string, title: string, color?: string) => Promise<NoteSection>;
  renameSection: (id: string, title: string) => Promise<void>;
  updateSection: (sec: NoteSection) => Promise<void>;
  deleteSection: (id: string) => Promise<void>;
  createPage: (
    notebookId: string,
    sectionId: string,
    title?: string,
    opts?: Partial<NotePage>,
  ) => Promise<NotePage>;
  renamePage: (id: string, title: string) => Promise<void>;
  updatePage: (page: NotePage, opts?: { createVersionLabel?: string }) => Promise<void>;
  deletePage: (id: string) => Promise<void>;
  restorePage: (id: string) => Promise<void>;
  permanentlyDeletePage: (id: string) => Promise<void>;
  permanentlyDeleteNotebook: (id: string) => Promise<void>;
  emptyRecycleBin: () => Promise<void>;
  savePageAsTemplate: (page: NotePage, name: string) => Promise<CustomPageTemplate>;
  restorePageVersion: (pageId: string, version: PageVersionSnapshot) => Promise<void>;
  unlockSection: (sectionId: string, password: string) => Promise<boolean>;
  setSectionPassword: (sectionId: string, password: string | null) => Promise<void>;
  importOneNoteSections: (params: {
    parsed: ParsedOneNoteExport;
    sectionNames: string[];
    pdfBytes: ArrayBuffer;
    pdfFileName: string;
    existingNotebook?: NoteNotebook;
    existingBlobId?: string;
  }) => Promise<{ notebook: NoteNotebook; sections: NoteSection[]; pages: NotePage[]; blobId: string }>;
  restoreFullBackupState: (state: NotesDatabaseState) => Promise<void>;
  clearAllData: () => Promise<void>;
  getAllState: () => NotesDatabaseState;
  triggerSyncNow: (opts?: { forcePull?: boolean }) => Promise<boolean>;
  setAuthSession: (token: string | null, email: string | null) => void;
  connectWithSetupToken: (
    setupToken: string,
    email: string,
  ) => Promise<{ success: boolean; error?: string }>;
  disconnectCloudAccount: () => void;
  startGoogleSignIn: () => Promise<{ redirected: boolean; error?: string }>;
  backUpToDriveNow: () => Promise<{ success: boolean; error?: string }>;
  listDriveBackups: () => Promise<NotesDriveBackupMeta[]>;
  restoreFromDriveBackup: (
    fileId: string,
  ) => Promise<{ notebookCount: number; pageCount: number }>;
}

const NotesContext = createContext<NotesContextValue | null>(null);

export async function hashSectionPassword(password: string): Promise<string> {
  const bytes = new TextEncoder().encode(password);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function todayDateStr(): string {
  return new Date().toISOString().slice(0, 10);
}

function buildSeedState(_hlc: () => string): NotesDatabaseState {
  return {
    notebooks: [],
    sections: [],
    pages: [],
    templates: [],
    stats: {},
  };
}

export function NotesProvider({ children }: { children: React.ReactNode }) {
  const syncRef = useRef<NotesSyncAdapter | null>(null);
  if (!syncRef.current) {
    syncRef.current = new NotesSyncAdapter();
  }

  const [loaded, setLoaded] = useState(false);
  const [state, setState] = useState<NotesDatabaseState>({
    notebooks: [],
    sections: [],
    pages: [],
    templates: [],
    stats: {},
  });
  const stateRef = useRef(state);
  stateRef.current = state;

  const [syncStatus, setSyncStatus] = useState<NotesSyncStatus>(() => syncRef.current!.getStatus());
  const [saveState, setSaveState] = useState<SaveIndicatorState>('saved');
  const [authEmail, setAuthEmail] = useState<string | null>(() =>
    readNotesSetting(SETTING_NOTES_USER_EMAIL),
  );
  const [driveConnected, setDriveConnected] = useState<boolean>(
    () => getNotesDriveBackupStatus().connected,
  );
  const [driveLastBackupAt, setDriveLastBackupAt] = useState<number | null>(
    () => getNotesDriveBackupStatus().lastBackupAt,
  );
  const [driveLastError, setDriveLastError] = useState<string | null>(
    () => getNotesDriveBackupStatus().lastError,
  );
  const [unlockedSectionIds, setUnlockedSectionIds] = useState<Set<string>>(() => new Set());
  const [lastViewedMap, setLastViewedMap] = useState<Record<string, number>>(() =>
    readLastViewedMap(),
  );
  const [slopcardsTasks, setSlopcardsTasks] = useState<SlopcardsTodoTask[]>(() =>
    loadActiveSlopcardsTasks(),
  );
  const [slopcardsLabels, setSlopcardsLabels] = useState<SlopcardsTaskLabel[]>(() =>
    loadActiveSlopcardsLabels(),
  );
  const [slopcardsTasksStatus, setSlopcardsTasksStatus] = useState<SlopcardsTasksSyncStatus>(() =>
    syncRef.current!.getAuthToken() ? 'idle' : 'unauthenticated',
  );
  const [slopcardsTasksError, setSlopcardsTasksError] = useState<string | null>(null);
  const tasksSyncTimerRef = useRef<number | null>(null);
  const tasksSyncInFlightRef = useRef<boolean>(false);
  const tasksMutationVersionRef = useRef<number>(0);
  const lastTasksSyncAtRef = useRef<number>(0);

  const syncSlopcardsTasksNow = useCallback(async (options?: { force?: boolean }): Promise<boolean> => {
    const token = syncRef.current!.getAuthToken();
    if (!token) {
      setSlopcardsTasksStatus('unauthenticated');
      setSlopcardsTasksError('Sign in with Google or Setup Token to sync SlopCards to-dos.');
      return false;
    }
    if (tasksSyncInFlightRef.current) return false;
    const now = Date.now();
    if (
      !options?.force &&
      !hasPendingLocalSlopcardsTaskChanges() &&
      now - lastTasksSyncAtRef.current < 60_000
    ) {
      return true;
    }
    tasksSyncInFlightRef.current = true;
    const versionAtStart = tasksMutationVersionRef.current;
    setSlopcardsTasksStatus('syncing');
    setSlopcardsTasksError(null);
    try {
      const res = await syncSlopcardsTasksWithCloud(token);
      if (res.ok) {
        lastTasksSyncAtRef.current = Date.now();
      }
      setSlopcardsTasks(res.tasks);
      setSlopcardsLabels(res.labels);
      setSlopcardsTasksStatus(res.status);
      setSlopcardsTasksError(res.error ?? null);
      return res.ok;
    } finally {
      tasksSyncInFlightRef.current = false;
      if (tasksMutationVersionRef.current !== versionAtStart) {
        if (tasksSyncTimerRef.current) window.clearTimeout(tasksSyncTimerRef.current);
        tasksSyncTimerRef.current = window.setTimeout(() => {
          tasksSyncTimerRef.current = null;
          void syncSlopcardsTasksNow({ force: true });
        }, 250);
      }
    }
  }, []);

  const scheduleSlopcardsTasksSync = useCallback(() => {
    tasksMutationVersionRef.current += 1;
    if (typeof window === 'undefined') return;
    if (tasksSyncTimerRef.current) window.clearTimeout(tasksSyncTimerRef.current);
    tasksSyncTimerRef.current = window.setTimeout(() => {
      tasksSyncTimerRef.current = null;
      void syncSlopcardsTasksNow({ force: true });
    }, 600);
  }, [syncSlopcardsTasksNow]);

  const addSlopcardsTodo = useCallback(
    async (input: {
      title: string;
      details?: string;
      space?: string;
      priority?: SlopcardsTaskPriority;
      dueDate?: string;
      dueTime?: string;
      recurrence?: SlopcardsTaskRecurrence | null;
      subtasks?: string[];
    }): Promise<SlopcardsTodoTask> => {
      const { task, allTasks } = createLocalSlopcardsTask(input);
      setSlopcardsTasks(sortSlopcardsTasks(allTasks.filter((t) => !t.deletedAt)));
      scheduleSlopcardsTasksSync();
      return task;
    },
    [scheduleSlopcardsTasksSync],
  );

  const updateSlopcardsTodo = useCallback(
    async (id: string, patch: Partial<SlopcardsTodoTask>) => {
      const next = updateLocalSlopcardsTask(id, patch);
      setSlopcardsTasks(sortSlopcardsTasks(next.filter((t) => !t.deletedAt)));
      scheduleSlopcardsTasksSync();
    },
    [scheduleSlopcardsTasksSync],
  );

  const toggleSlopcardsTodo = useCallback(
    async (id: string) => {
      const next = toggleLocalSlopcardsTask(id);
      setSlopcardsTasks(sortSlopcardsTasks(next.filter((t) => !t.deletedAt)));
      scheduleSlopcardsTasksSync();
    },
    [scheduleSlopcardsTasksSync],
  );

  const deleteSlopcardsTodo = useCallback(
    async (id: string) => {
      const next = softDeleteLocalSlopcardsTask(id);
      setSlopcardsTasks(sortSlopcardsTasks(next.filter((t) => !t.deletedAt)));
      scheduleSlopcardsTasksSync();
    },
    [scheduleSlopcardsTasksSync],
  );

  const clearCompletedSlopcardsTodos = useCallback(
    async (spaceFilter?: string) => {
      const next = clearCompletedLocalSlopcardsTasks(spaceFilter);
      setSlopcardsTasks(sortSlopcardsTasks(next.filter((t) => !t.deletedAt)));
      scheduleSlopcardsTasksSync();
    },
    [scheduleSlopcardsTasksSync],
  );

  const reorderSlopcardsTodos = useCallback(
    async (orderedIds: string[]) => {
      const next = reorderLocalSlopcardsTasks(orderedIds);
      setSlopcardsTasks(sortSlopcardsTasks(next.filter((t) => !t.deletedAt)));
      scheduleSlopcardsTasksSync();
    },
    [scheduleSlopcardsTasksSync],
  );

  const restoreSlopcardsTodos = useCallback(
    async (snapshot: SlopcardsTodoTask[]) => {
      const next = restoreLocalSlopcardsTasksSnapshot(snapshot);
      setSlopcardsTasks(sortSlopcardsTasks(next.filter((t) => !t.deletedAt)));
      scheduleSlopcardsTasksSync();
    },
    [scheduleSlopcardsTasksSync],
  );

  const insertPrebuiltSlopcardsTodo = useCallback(
    async (task: SlopcardsTodoTask) => {
      const next = insertPrebuiltLocalSlopcardsTask(task);
      setSlopcardsTasks(sortSlopcardsTasks(next.filter((t) => !t.deletedAt)));
      scheduleSlopcardsTasksSync();
    },
    [scheduleSlopcardsTasksSync],
  );

  const addSlopcardsSubtask = useCallback(
    async (taskId: string, title: string) => {
      const next = addLocalSlopcardsSubtask(taskId, title);
      setSlopcardsTasks(sortSlopcardsTasks(next.filter((t) => !t.deletedAt)));
      scheduleSlopcardsTasksSync();
    },
    [scheduleSlopcardsTasksSync],
  );

  const toggleSlopcardsSubtask = useCallback(
    async (taskId: string, subtaskId: string) => {
      const next = toggleLocalSlopcardsSubtask(taskId, subtaskId);
      setSlopcardsTasks(sortSlopcardsTasks(next.filter((t) => !t.deletedAt)));
      scheduleSlopcardsTasksSync();
    },
    [scheduleSlopcardsTasksSync],
  );

  const updateSlopcardsSubtask = useCallback(
    async (taskId: string, subtaskId: string, title: string) => {
      const next = updateLocalSlopcardsSubtask(taskId, subtaskId, title);
      setSlopcardsTasks(sortSlopcardsTasks(next.filter((t) => !t.deletedAt)));
      scheduleSlopcardsTasksSync();
    },
    [scheduleSlopcardsTasksSync],
  );

  const deleteSlopcardsSubtask = useCallback(
    async (taskId: string, subtaskId: string) => {
      const next = deleteLocalSlopcardsSubtask(taskId, subtaskId);
      setSlopcardsTasks(sortSlopcardsTasks(next.filter((t) => !t.deletedAt)));
      scheduleSlopcardsTasksSync();
    },
    [scheduleSlopcardsTasksSync],
  );

  const addSlopcardsLabel = useCallback(
    async (name: string, color: SlopcardsLabelColorKey = 'coral') => {
      const next = addLocalSlopcardsLabel(name, color);
      setSlopcardsLabels(
        next.filter((l) => !l.deletedAt).sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0)),
      );
      scheduleSlopcardsTasksSync();
    },
    [scheduleSlopcardsTasksSync],
  );

  const updateSlopcardsLabel = useCallback(
    async (id: string, patch: Partial<SlopcardsTaskLabel>) => {
      const next = updateLocalSlopcardsLabel(id, patch);
      setSlopcardsLabels(
        next.filter((l) => !l.deletedAt).sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0)),
      );
      scheduleSlopcardsTasksSync();
    },
    [scheduleSlopcardsTasksSync],
  );

  const deleteSlopcardsLabel = useCallback(
    async (id: string) => {
      const res = deleteLocalSlopcardsLabel(id);
      setSlopcardsLabels(
        res.labels
          .filter((l) => !l.deletedAt)
          .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0)),
      );
      setSlopcardsTasks(sortSlopcardsTasks(res.tasks.filter((t) => !t.deletedAt)));
      scheduleSlopcardsTasksSync();
    },
    [scheduleSlopcardsTasksSync],
  );

  const syncGeminiSettingsNow = useCallback(async (opts?: { push?: boolean }) => {
    const token = syncRef.current!.getAuthToken();
    const res = await syncGeminiSettingsWithCloud(token, opts);
    return { ok: res.ok, error: res.error };
  }, []);
  const markPageViewed = useCallback((pageId: string) => {
    const atMs = recordPageViewed(pageId);
    setLastViewedMap((prev) => ({ ...prev, [pageId]: atMs }));
  }, []);
  const [customFolders, setCustomFolders] = useState<string[]>(() => {
    try {
      const raw = readNotesSetting('slopnotes.folders');
      const parsed = raw ? (JSON.parse(raw) as string[]) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });
  const createFolder = useCallback((name: string) => {
    const clean = name.trim();
    if (!clean) return;
    setCustomFolders((prev) => {
      if (prev.includes(clean)) return prev;
      const next = [...prev, clean].sort();
      writeNotesSetting('slopnotes.folders', JSON.stringify(next));
      return next;
    });
  }, []);
  const channelRef = useRef<BroadcastChannel | null>(null);
  const channelPostTimerRef = useRef<number | null>(null);
  const creatingNbLockRef = useRef<boolean>(false);
  const pendingPostAuthActionRef = useRef<{ triggerBackup: boolean } | null>(null);
  const lastAutoPullAtRef = useRef<number>(0);
  const lastAutoDriveAttemptAtRef = useRef<number>(0);

  const blobsDirtyRef = useRef<boolean>(true);
  const hiddenAtRef = useRef<number | null>(null);
  const pendingChannelEntitiesRef = useRef<{
    all: boolean;
    notebooks: Set<string>;
    sections: Set<string>;
    pages: Set<string>;
    templates: Set<string>;
    stats: Set<string>;
  }>({
    all: false,
    notebooks: new Set(),
    sections: new Set(),
    pages: new Set(),
    templates: new Set(),
    stats: new Set(),
  });

  const scheduleChannelRefresh = useCallback(
    (hint?: {
      kind: 'notebooks' | 'sections' | 'pages' | 'templates' | 'stats' | 'all';
      ids?: string[];
    }) => {
      const buf = pendingChannelEntitiesRef.current;
      if (!hint || hint.kind === 'all' || !hint.ids || hint.ids.length === 0) {
        buf.all = true;
      } else {
        for (const id of hint.ids) buf[hint.kind].add(id);
      }
      const flush = () => {
        const snapshot = {
          all: buf.all,
          notebooks: Array.from(buf.notebooks),
          sections: Array.from(buf.sections),
          pages: Array.from(buf.pages),
          templates: Array.from(buf.templates),
          stats: Array.from(buf.stats),
        };
        buf.all = false;
        buf.notebooks.clear();
        buf.sections.clear();
        buf.pages.clear();
        buf.templates.clear();
        buf.stats.clear();
        if (snapshot.all) {
          channelRef.current?.postMessage({ type: 'refresh' });
        } else if (
          snapshot.notebooks.length > 0 ||
          snapshot.sections.length > 0 ||
          snapshot.pages.length > 0 ||
          snapshot.templates.length > 0 ||
          snapshot.stats.length > 0
        ) {
          channelRef.current?.postMessage({ type: 'entity', entities: snapshot });
        }
      };
      if (typeof window === 'undefined') {
        flush();
        return;
      }
      if (channelPostTimerRef.current !== null) {
        window.clearTimeout(channelPostTimerRef.current);
      }
      channelPostTimerRef.current = window.setTimeout(() => {
        channelPostTimerRef.current = null;
        flush();
      }, 350);
    },
    [],
  );

  const commitState = useCallback(
    (updater: (prev: NotesDatabaseState) => NotesDatabaseState) => {
      const prev = stateRef.current;
      const next = updater(prev);
      stateRef.current = next;
      setState(next);
      if (next.pages !== prev.pages) {
        blobsDirtyRef.current = true;
      }
      const changedPages: string[] = [];
      if (next.pages !== prev.pages) {
        const prevById = new Map(prev.pages.map((p) => [p.id, p]));
        for (const p of next.pages) {
          if (prevById.get(p.id) !== p) changedPages.push(p.id);
        }
      }
      const changedNbs: string[] = [];
      if (next.notebooks !== prev.notebooks) {
        const prevById = new Map(prev.notebooks.map((n) => [n.id, n]));
        for (const n of next.notebooks) {
          if (prevById.get(n.id) !== n) changedNbs.push(n.id);
        }
      }
      const changedSecs: string[] = [];
      if (next.sections !== prev.sections) {
        const prevById = new Map(prev.sections.map((s) => [s.id, s]));
        for (const s of next.sections) {
          if (prevById.get(s.id) !== s) changedSecs.push(s.id);
        }
      }
      if (changedPages.length > 0) scheduleChannelRefresh({ kind: 'pages', ids: changedPages });
      if (changedNbs.length > 0) scheduleChannelRefresh({ kind: 'notebooks', ids: changedNbs });
      if (changedSecs.length > 0) scheduleChannelRefresh({ kind: 'sections', ids: changedSecs });
      if (
        changedPages.length === 0 &&
        changedNbs.length === 0 &&
        changedSecs.length === 0 &&
        (next.templates !== prev.templates || next.stats !== prev.stats)
      ) {
        scheduleChannelRefresh({ kind: 'all' });
      }
      return next;
    },
    [scheduleChannelRefresh],
  );

  const refreshDriveStatusFromStore = useCallback(() => {
    const s = getNotesDriveBackupStatus();
    setDriveConnected(s.connected);
    setDriveLastBackupAt(s.lastBackupAt);
    setDriveLastError(s.lastError);
  }, []);

  const applyMergedState = useCallback(
    async (merged: NotesDatabaseState, changed?: RemoteChangedEntities) => {
      if (
        changed &&
        changed.notebooks.length === 0 &&
        changed.sections.length === 0 &&
        changed.pages.length === 0 &&
        changed.templates.length === 0 &&
        Object.keys(changed.stats).length === 0
      ) {
        return;
      }
      stateRef.current = merged;
      setState(merged);
      const nbList = changed ? changed.notebooks : merged.notebooks;
      const secList = changed ? changed.sections : merged.sections;
      const pgList = changed ? changed.pages : merged.pages;
      const tplList = changed ? changed.templates : merged.templates;
      const statEntries = changed ? Object.entries(changed.stats) : Object.entries(merged.stats);
      await Promise.all([
        ...nbList.map(saveNotebookRecord),
        ...secList.map(saveSectionRecord),
        ...pgList.map(savePageRecord),
        ...tplList.map(saveTemplateRecord),
        ...statEntries.map(([d, c]) => saveStatDay(d, c)),
      ]);
      scheduleChannelRefresh();
    },
    [scheduleChannelRefresh],
  );

  const triggerSyncNow = useCallback(
    async (opts?: { forcePull?: boolean }) => {
      const ok = await syncRef.current!.syncNow(
        () => stateRef.current,
        applyMergedState,
        opts,
      );
      if (ok && blobsDirtyRef.current) {
        blobsDirtyRef.current = false;
        const token = syncRef.current!.getAuthToken();
        void flushPendingNotesBlobUploads(stateRef.current.pages, loadLocalBlobRecord, token);
      }
      return ok;
    },
    [applyMergedState],
  );

  useEffect(() => {
    const unsub = syncRef.current!.subscribe(setSyncStatus);
    return unsub;
  }, []);

  // Register remote blob loader & saver whenever auth token changes
  useEffect(() => {
    const token = syncRef.current!.getAuthToken();
    setRemoteBlobAuthToken(token);
    if (token) {
      registerRemoteBlobLoader((id) => downloadNotesBlobFromCloud(id, token));
      registerRemoteBlobSaver((rec) => {
        void uploadNotesBlobToCloud(rec, token);
      });
    } else {
      registerRemoteBlobLoader(null);
      registerRemoteBlobSaver(null);
    }
  }, [authEmail, syncStatus.state]);

  // Handle OAuth callback query params (?auth_success=1&token=...&email=...&drive=1)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('auth_success') === '1' && params.get('token')) {
      const token = params.get('token')!;
      const email = params.get('email');
      const isDrive = params.get('drive') === '1';
      writeNotesSetting(SETTING_NOTES_AUTH_TOKEN, token);
      writeNotesSetting(SETTING_NOTES_USER_EMAIL, email);
      setAuthEmail(email);
      clearCachedNotesDriveToken();
      syncRef.current!.setAuthToken(token);
      setRemoteBlobAuthToken(token);
      if (isDrive) {
        markNotesDriveConnected();
        refreshDriveStatusFromStore();
      }
      pendingPostAuthActionRef.current = { triggerBackup: isDrive };
      window.history.replaceState({}, '', window.location.pathname);
    } else if (params.has('auth_error')) {
      window.history.replaceState({}, '', window.location.pathname);
    }
  }, [refreshDriveStatusFromStore]);

  // Load IDB on mount & run one-time clean slate reset of legacy test notebooks
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const cleanupKey = 'slopnotes.cleanup.v5_purged_test_notebooks';
      if (!readNotesSetting(cleanupKey)) {
        await clearAllNotesStores();
        writeNotesSetting('slopnotes.folders', null);
        writeNotesSetting('slopnotes.lastRoute', null);
        writeNotesSetting(cleanupKey, '1');
        if (cancelled) return;
        setCustomFolders([]);
        const cleanState = buildSeedState(() => syncRef.current!.nextHlc());
        stateRef.current = cleanState;
        setState(cleanState);
        setLoaded(true);
        return;
      }

      const dbState = await loadNotesDatabase();
      if (cancelled) return;
      for (const nb of dbState.notebooks) syncRef.current!.observeRemoteHlc(nb.updatedAt);
      for (const sec of dbState.sections) syncRef.current!.observeRemoteHlc(sec.updatedAt);
      for (const pg of dbState.pages) syncRef.current!.observeRemoteHlc(pg.updatedAt);
      for (const tpl of dbState.templates) syncRef.current!.observeRemoteHlc(tpl.updatedAt);
      if (dbState.notebooks.length === 0 && dbState.pages.length === 0) {
        const seeded = buildSeedState(() => syncRef.current!.nextHlc());
        stateRef.current = seeded;
        setState(seeded);
      } else {
        // Auto-diversify notebooks that share the old hardcoded default blue
        const seenColors = new Set<string>();
        const updatedNbs: NoteNotebook[] = [];
        let changed = false;
        const normalizedNotebooks = dbState.notebooks.map((nb, idx) => {
          if (nb.deleted) return nb;
          const lc = (nb.coverColor ?? '').toLowerCase();
          const isLegacyDefault = lc === '#1d4ed8' || lc === '#2563eb' || !lc;
          if (seenColors.has(lc) && isLegacyDefault) {
            const nextColor =
              NOTEBOOK_COLOR_PALETTE.find((sw) => !seenColors.has(sw.hex.toLowerCase()))?.hex ??
              NOTEBOOK_COLOR_PALETTE[idx % NOTEBOOK_COLOR_PALETTE.length].hex;
            seenColors.add(nextColor.toLowerCase());
            changed = true;
            const nextNb = { ...nb, coverColor: nextColor, updatedAt: syncRef.current!.nextHlc() };
            updatedNbs.push(nextNb);
            return nextNb;
          }
          seenColors.add(lc);
          return nb;
        });
        const finalState = changed ? { ...dbState, notebooks: normalizedNotebooks } : dbState;
        stateRef.current = finalState;
        setState(finalState);
        if (changed) {
          for (const nb of updatedNbs) {
            void saveNotebookRecord(nb);
          }
        }
      }
      setLoaded(true);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Cross-tab BroadcastChannel sync (incremental per-entity load; only falls back to full load on type:'refresh')
  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    const ch = new BroadcastChannel('slopnotes-idb-sync');
    channelRef.current = ch;
    ch.onmessage = async (event: MessageEvent<{
      type?: string;
      entities?: {
        notebooks?: string[];
        sections?: string[];
        pages?: string[];
        templates?: string[];
        stats?: string[];
      };
    }>) => {
      const payload = event.data;
      const cur = stateRef.current;
      let changed = false;

      if (payload?.type === 'entity' && payload.entities) {
        const { loadSingleRecord, loadStatDay } = await import('./idbStore');
        const ent = payload.entities;
        const [incNbs, incSecs, incPgs, incTpls, incStats] = await Promise.all([
          Promise.all((ent.notebooks ?? []).map((id) => loadSingleRecord<NoteNotebook>('notebooks', id))),
          Promise.all((ent.sections ?? []).map((id) => loadSingleRecord<NoteSection>('sections', id))),
          Promise.all((ent.pages ?? []).map((id) => loadSingleRecord<NotePage>('pages', id))),
          Promise.all((ent.templates ?? []).map((id) => loadSingleRecord<CustomPageTemplate>('templates', id))),
          Promise.all((ent.stats ?? []).map(async (day) => [day, await loadStatDay(day)] as const)),
        ]);

        const mergeSparse = <T extends { id: string; updatedAt: string }>(
          curList: T[],
          items: Array<T | null>,
        ): T[] => {
          const valid = items.filter((x): x is T => Boolean(x));
          if (valid.length === 0) return curList;
          const map = new Map(curList.map((item) => [item.id, item]));
          let listChanged = false;
          for (const item of valid) {
            syncRef.current!.observeRemoteHlc(item.updatedAt);
            const prev = map.get(item.id);
            if (!prev || item.updatedAt > prev.updatedAt) {
              map.set(item.id, item);
              listChanged = true;
              changed = true;
            }
          }
          return listChanged ? Array.from(map.values()) : curList;
        };

        const notebooks = mergeSparse(cur.notebooks, incNbs);
        const sections = mergeSparse(cur.sections, incSecs);
        const pages = mergeSparse(cur.pages, incPgs);
        const templates = mergeSparse(cur.templates, incTpls);
        const stats: Record<string, number> = { ...cur.stats };
        for (const [day, val] of incStats) {
          if (val !== null && val > (stats[day] ?? 0)) {
            stats[day] = val;
            changed = true;
          }
        }
        if (!changed) return;
        const merged: NotesDatabaseState = { notebooks, sections, pages, templates, stats };
        stateRef.current = merged;
        setState(merged);
        return;
      }

      const latest = await loadNotesDatabase();

      const mergeList = <T extends { id: string; updatedAt: string }>(
        curList: T[],
        incList: T[],
      ): T[] => {
        if (incList.length === 0 && curList.length === 0) return curList;
        const map = new Map(curList.map((item) => [item.id, item]));
        for (const item of incList) {
          syncRef.current!.observeRemoteHlc(item.updatedAt);
          const prev = map.get(item.id);
          if (!prev || item.updatedAt > prev.updatedAt) {
            map.set(item.id, item);
            changed = true;
          }
        }
        return changed ? Array.from(map.values()) : curList;
      };

      const notebooks = mergeList(cur.notebooks, latest.notebooks);
      const sections = mergeList(cur.sections, latest.sections);
      const pages = mergeList(cur.pages, latest.pages);
      const templates = mergeList(cur.templates, latest.templates);
      const stats: Record<string, number> = { ...cur.stats };
      for (const [day, val] of Object.entries(latest.stats)) {
        if (val > (stats[day] ?? 0)) {
          stats[day] = val;
          changed = true;
        }
      }

      if (!changed) return;
      const merged: NotesDatabaseState = { notebooks, sections, pages, templates, stats };
      stateRef.current = merged;
      setState(merged);
    };
    return () => {
      if (channelPostTimerRef.current !== null && typeof window !== 'undefined') {
        window.clearTimeout(channelPostTimerRef.current);
        channelPostTimerRef.current = null;
      }
      ch.close();
      channelRef.current = null;
    };
  }, []);

  // Flush IDB & pending cloud sync immediately on tab-out/pagehide; defer pull on tab-in for 0ms lag
  useEffect(() => {
    if (!loaded) return;
    const token = syncRef.current!.getAuthToken();

    const flushOnHide = () => {
      void flushPendingPageSaves();
      if (syncRef.current!.getAuthToken() && syncRef.current!.getPendingCount() > 0) {
        void syncRef.current!.flushPendingSync(
          () => stateRef.current,
          applyMergedState,
          { keepalive: true },
        );
      }
    };

    const onPageHide = () => {
      flushOnHide();
    };

    if (!token) {
      if (typeof window === 'undefined') return;
      const onVisNoAuth = () => {
        if (document.visibilityState === 'hidden') flushOnHide();
      };
      window.addEventListener('pagehide', onPageHide);
      document.addEventListener('visibilitychange', onVisNoAuth);
      return () => {
        window.removeEventListener('pagehide', onPageHide);
        document.removeEventListener('visibilitychange', onVisNoAuth);
      };
    }

    let driveIdleTimer: number | null = null;
    let resumePullTimer: number | null = null;

    const scheduleIdleDriveBackup = () => {
      const runBackup = () => {
        const now = Date.now();
        if (
          isNotesDailyDriveBackupDue(now) &&
          now - lastAutoDriveAttemptAtRef.current >= 15 * 60_000
        ) {
          lastAutoDriveAttemptAtRef.current = now;
          void backUpNotesToDriveNow(stateRef.current, syncRef.current!.getAuthToken()).then(() =>
            refreshDriveStatusFromStore(),
          );
        }
      };
      const ric = (
        window as Window & {
          requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
        }
      ).requestIdleCallback;
      if (typeof ric === 'function') {
        ric(runBackup, { timeout: 5000 });
      } else {
        driveIdleTimer = window.setTimeout(runBackup, 5000);
      }
    };

    const runPullAndDueBackup = async (force = false) => {
      const now = Date.now();
      if (!force && now - lastAutoPullAtRef.current < 60_000) return;
      lastAutoPullAtRef.current = now;
      await Promise.all([
        triggerSyncNow({ forcePull: true }),
        syncSlopcardsTasksNow({ force }),
        ...(force ? [syncGeminiSettingsNow()] : []),
      ]);
      scheduleIdleDriveBackup();
    };

    if (pendingPostAuthActionRef.current) {
      const action = pendingPostAuthActionRef.current;
      pendingPostAuthActionRef.current = null;
      void (async () => {
        await Promise.all([
          triggerSyncNow({ forcePull: true }),
          syncSlopcardsTasksNow({ force: true }),
          syncGeminiSettingsNow(),
        ]);
        if (action.triggerBackup && isNotesDailyDriveBackupDue()) {
          lastAutoDriveAttemptAtRef.current = Date.now();
          await backUpNotesToDriveNow(stateRef.current, syncRef.current!.getAuthToken());
          refreshDriveStatusFromStore();
        }
      })();
    } else {
      void runPullAndDueBackup(true);
    }

    if (typeof window === 'undefined') return;

    const scheduleDeferredResumePull = () => {
      if (resumePullTimer !== null) return;
      resumePullTimer = window.setTimeout(() => {
        resumePullTimer = null;
        if (document.visibilityState === 'visible') {
          void runPullAndDueBackup(false);
        }
      }, 1500);
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        hiddenAtRef.current = Date.now();
        if (resumePullTimer !== null) {
          window.clearTimeout(resumePullTimer);
          resumePullTimer = null;
        }
        flushOnHide();
      } else if (document.visibilityState === 'visible') {
        const hiddenDuration =
          hiddenAtRef.current !== null ? Date.now() - hiddenAtRef.current : 0;
        hiddenAtRef.current = null;
        // Avoid polling/pulling on quick tab switches; only pull on return after >2 min idle
        if (hiddenDuration >= 120_000) {
          scheduleDeferredResumePull();
        }
      }
    };
    const onOnline = () => {
      if (document.visibilityState === 'visible') {
        scheduleDeferredResumePull();
      }
    };
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('online', onOnline);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      if (resumePullTimer !== null) window.clearTimeout(resumePullTimer);
      if (driveIdleTimer !== null) window.clearTimeout(driveIdleTimer);
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('online', onOnline);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [loaded, authEmail, triggerSyncNow, applyMergedState, refreshDriveStatusFromStore, syncSlopcardsTasksNow, syncGeminiSettingsNow]);

  const bumpTodayStat = useCallback(async () => {
    const day = todayDateStr();
    const nextCount = (stateRef.current.stats[day] ?? 0) + 1;
    commitState((prev) => ({
      ...prev,
      stats: { ...prev.stats, [day]: nextCount },
    }));
    await saveStatDay(day, nextCount);
    syncRef.current!.markDirty('stats', day, () => void triggerSyncNow());
  }, [commitState, triggerSyncNow]);

  const createNotebook = useCallback(
    async (title: string, courseCode?: string, coverColor?: string, folder?: string) => {
      const now = Date.now();
      const resolvedColor = coverColor ?? pickDistinctNotebookColor(stateRef.current.notebooks);
      const nb: NoteNotebook = {
        id: `nb_${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        title: title.trim() || 'Untitled Notebook',
        courseCode: courseCode?.trim() || undefined,
        folder: folder?.trim() || undefined,
        coverColor: resolvedColor,
        order: stateRef.current.notebooks.length,
        createdAt: now,
        updatedAt: syncRef.current!.nextHlc(),
      };
      commitState((prev) => ({ ...prev, notebooks: [...prev.notebooks, nb] }));
      await saveNotebookRecord(nb);
      syncRef.current!.markDirty('notebooks', nb.id, () => void triggerSyncNow());
      return nb;
    },
    [commitState, triggerSyncNow],
  );

  const createNotebookWithStarter = useCallback(
    async (
      title: string,
      opts?: { courseCode?: string; coverColor?: string; folder?: string },
    ) => {
      if (creatingNbLockRef.current) {
        throw new Error('Notebook creation already in progress.');
      }
      creatingNbLockRef.current = true;
      try {
        const now = Date.now();
        const nb: NoteNotebook = {
          id: `nb_${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
          title: title.trim() || 'Untitled Notebook',
          courseCode: opts?.courseCode?.trim() || undefined,
          folder: opts?.folder?.trim() || undefined,
          coverColor: opts?.coverColor ?? pickDistinctNotebookColor(stateRef.current.notebooks),
          order: stateRef.current.notebooks.length,
          createdAt: now,
          updatedAt: syncRef.current!.nextHlc(),
        };
        const sec: NoteSection = {
          id: `sec_${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
          notebookId: nb.id,
          title: 'General',
          color: nb.coverColor,
          order: 0,
          createdAt: now,
          updatedAt: syncRef.current!.nextHlc(),
        };
        const pg: NotePage = {
          id: `pg_${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
          notebookId: nb.id,
          sectionId: sec.id,
          title: `${nb.title} Notes`,
          order: 0,
          paperTemplate: 'lined',
          paperSize: 'continuous',
          paperOrientation: 'portrait',
          strokes: [],
          textBoxes: [],
          tables: [],
          images: [],
          printouts: [],
          tags: [],
          audioClips: [],
          ocrText: '',
          versions: [],
          createdAt: now,
          updatedAt: syncRef.current!.nextHlc(),
          updatedWallMs: now,
        };
        commitState((prev) => ({
          ...prev,
          notebooks: [...prev.notebooks, nb],
          sections: [...prev.sections, sec],
          pages: [...prev.pages, pg],
        }));
        await Promise.all([saveNotebookRecord(nb), saveSectionRecord(sec), savePageRecord(pg)]);
        syncRef.current!.markDirty('notebooks', nb.id);
        syncRef.current!.markDirty('sections', sec.id);
        syncRef.current!.markDirty('pages', pg.id, () => void triggerSyncNow());
        await bumpTodayStat();
        return { notebook: nb, section: sec, page: pg };
      } finally {
        creatingNbLockRef.current = false;
      }
    },
    [commitState, triggerSyncNow, bumpTodayStat],
  );

  const recordNotebookVisit = useCallback(
    (notebookId: string, partial: Omit<NotebookVisit, 'deviceId' | 'deviceLabel' | 'at'>) => {
      const prev = stateRef.current.notebooks.find((x) => x.id === notebookId);
      if (!prev || prev.deleted || prev.purged) return;
      const visit: NotebookVisit = {
        ...partial,
        at: Date.now(),
        deviceId: getDeviceId(),
        deviceLabel: getDeviceLabel(),
      };
      if (![visit.tx, visit.ty, visit.scale, visit.worldX, visit.worldY].every(Number.isFinite)) return;
      if (!shouldRecordVisit(prev.lastVisit, visit)) return;
      const updated: NoteNotebook = {
        ...prev,
        lastVisit: visit,
        updatedAt: syncRef.current!.nextHlcAfter(prev.updatedAt),
      };
      commitState((p) => ({
        ...p,
        notebooks: p.notebooks.map((x) => (x.id === updated.id ? updated : x)),
      }));
      // Rides the normal debounced sync (3.5 s), not an immediate push.
      syncRef.current!.markDirty('notebooks', updated.id);
      void saveNotebookRecord(updated);
    },
    [commitState],
  );

  const updateNotebook = useCallback(
    async (nb: NoteNotebook) => {
      const prev = stateRef.current.notebooks.find((x) => x.id === nb.id);
      const updated = { ...nb, updatedAt: syncRef.current!.nextHlcAfter(prev?.updatedAt ?? nb.updatedAt) };
      commitState((p) => ({
        ...p,
        notebooks: p.notebooks.map((x) => (x.id === updated.id ? updated : x)),
      }));
      syncRef.current!.markDirty('notebooks', updated.id, () => void triggerSyncNow());
      await saveNotebookRecord(updated);
    },
    [commitState, triggerSyncNow],
  );

  const renameNotebook = useCallback(
    async (id: string, title: string) => {
      const clean = title.trim();
      if (!clean) return;
      const target = stateRef.current.notebooks.find((n) => n.id === id);
      if (!target) return;
      await updateNotebook({ ...target, title: clean });
    },
    [updateNotebook],
  );

  const deleteNotebook = useCallback(
    async (id: string) => {
      const target = stateRef.current.notebooks.find((n) => n.id === id);
      if (!target) return;
      await updateNotebook({ ...target, deleted: true, deletedAt: Date.now() });
    },
    [updateNotebook],
  );

  const restoreNotebook = useCallback(
    async (id: string) => {
      const target = stateRef.current.notebooks.find((n) => n.id === id);
      if (!target) return;
      await updateNotebook({ ...target, deleted: false, deletedAt: undefined });
    },
    [updateNotebook],
  );

  const createSection = useCallback(
    async (notebookId: string, title: string, color = '#3b82f6') => {
      const now = Date.now();
      const sec: NoteSection = {
        id: `sec_${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        notebookId,
        title: title.trim() || 'New Section',
        color,
        order: stateRef.current.sections.filter((s) => s.notebookId === notebookId).length,
        createdAt: now,
        updatedAt: syncRef.current!.nextHlc(),
      };
      commitState((prev) => ({ ...prev, sections: [...prev.sections, sec] }));
      await saveSectionRecord(sec);
      syncRef.current!.markDirty('sections', sec.id, () => void triggerSyncNow());
      return sec;
    },
    [commitState, triggerSyncNow],
  );

  const updateSection = useCallback(
    async (sec: NoteSection) => {
      const prev = stateRef.current.sections.find((x) => x.id === sec.id);
      const updated = { ...sec, updatedAt: syncRef.current!.nextHlcAfter(prev?.updatedAt ?? sec.updatedAt) };
      commitState((p) => ({
        ...p,
        sections: p.sections.map((x) => (x.id === updated.id ? updated : x)),
      }));
      syncRef.current!.markDirty('sections', updated.id, () => void triggerSyncNow());
      await saveSectionRecord(updated);
    },
    [commitState, triggerSyncNow],
  );

  const renameSection = useCallback(
    async (id: string, title: string) => {
      const clean = title.trim();
      if (!clean) return;
      const target = stateRef.current.sections.find((s) => s.id === id);
      if (!target) return;
      await updateSection({ ...target, title: clean });
    },
    [updateSection],
  );

  const deleteSection = useCallback(
    async (id: string) => {
      const target = stateRef.current.sections.find((s) => s.id === id);
      if (!target) return;
      await updateSection({ ...target, deleted: true, deletedAt: Date.now() });
    },
    [updateSection],
  );

  const createPage = useCallback(
    async (notebookId: string, sectionId: string, title = 'Untitled Page', opts?: Partial<NotePage>) => {
      const now = Date.now();
      const page: NotePage = {
        id: `pg_${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        notebookId,
        sectionId,
        parentPageId: opts?.parentPageId ?? null,
        title: title.trim() || 'Untitled Page',
        order: stateRef.current.pages.filter((p) => p.sectionId === sectionId).length,
        paperTemplate: opts?.paperTemplate ?? 'lined',
        paperSize: opts?.paperSize ?? 'continuous',
        paperOrientation: opts?.paperOrientation ?? 'portrait',
        paperColor: opts?.paperColor,
        lineColor: opts?.lineColor,
        strokes: opts?.strokes ?? [],
        textBoxes: opts?.textBoxes ?? [],
        tables: opts?.tables ?? [],
        images: opts?.images ?? [],
        printouts: opts?.printouts ?? [],
        tags: opts?.tags ?? [],
        audioClips: opts?.audioClips ?? [],
        ocrText: opts?.ocrText ?? '',
        versions: [],
        isFavourite: opts?.isFavourite,
        createdAt: now,
        updatedAt: syncRef.current!.nextHlc(),
        updatedWallMs: now,
      };
      commitState((prev) => ({ ...prev, pages: [...prev.pages, page] }));
      await savePageRecord(page);
      syncRef.current!.markDirty('pages', page.id, () => void triggerSyncNow());
      await bumpTodayStat();
      return page;
    },
    [commitState, triggerSyncNow, bumpTodayStat],
  );

  const updatePage = useCallback(
    async (page: NotePage, opts?: { createVersionLabel?: string }) => {
      const now = Date.now();
      let versions = page.versions ?? [];
      if (opts?.createVersionLabel) {
        const snap: PageVersionSnapshot = {
          id: `ver_${now.toString(36)}`,
          createdAt: now,
          label: opts.createVersionLabel,
          strokes: page.strokes,
          textBoxes: page.textBoxes,
          tables: page.tables,
          tags: page.tags,
        };
        versions = [snap, ...versions].slice(0, 15);
      }

      const prevPage = stateRef.current.pages.find((x) => x.id === page.id);
      const updated: NotePage = {
        ...page,
        versions,
        updatedAt: syncRef.current!.nextHlcAfter(prevPage?.updatedAt ?? page.updatedAt),
        updatedWallMs: now,
      };
      commitState((prev) => ({
        ...prev,
        pages: prev.pages.map((x) => (x.id === updated.id ? updated : x)),
      }));
      // Queue cloud sync immediately before awaiting IDB so an IDB hiccup never drops edits
      syncRef.current!.markDirty('pages', updated.id, () => void triggerSyncNow());

      let savingTimer: number | null =
        typeof window !== 'undefined'
          ? window.setTimeout(() => {
              setSaveState((cur) => (cur === 'saving' ? cur : 'saving'));
            }, 400)
          : null;
      try {
        await savePageRecord(updated);
        if (savingTimer !== null && typeof window !== 'undefined') {
          window.clearTimeout(savingTimer);
          savingTimer = null;
        }
        const targetState: SaveIndicatorState =
          typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'saved';
        setSaveState((cur) => (cur === targetState ? cur : targetState));
      } catch (err) {
        if (savingTimer !== null && typeof window !== 'undefined') {
          window.clearTimeout(savingTimer);
          savingTimer = null;
        }
        console.error('[SlopNotes] Failed to persist page to IndexedDB:', err);
        setSaveState((cur) => (cur === 'error' ? cur : 'error'));
      }
    },
    [commitState, triggerSyncNow],
  );

  const renamePage = useCallback(
    async (id: string, title: string) => {
      const clean = title.trim();
      if (!clean) return;
      const target = stateRef.current.pages.find((p) => p.id === id);
      if (!target) return;
      await updatePage({ ...target, title: clean });
    },
    [updatePage],
  );

  const deletePage = useCallback(
    async (id: string) => {
      const target = stateRef.current.pages.find((p) => p.id === id);
      if (!target) return;
      if (getNotebookLastPageId(target.notebookId) === id) {
        setNotebookLastPageId(target.notebookId, null);
      }
      await updatePage({ ...target, deleted: true, deletedAt: Date.now() });
    },
    [updatePage],
  );

  const restorePage = useCallback(
    async (id: string) => {
      const target = stateRef.current.pages.find((p) => p.id === id);
      if (!target) return;
      const parentNb = stateRef.current.notebooks.find((n) => n.id === target.notebookId);
      if (parentNb?.deleted) {
        await updateNotebook({ ...parentNb, deleted: false, deletedAt: undefined });
      }
      const parentSec = stateRef.current.sections.find((s) => s.id === target.sectionId);
      if (parentSec?.deleted) {
        await updateSection({ ...parentSec, deleted: false, deletedAt: undefined });
      }
      await updatePage({ ...target, deleted: false, deletedAt: undefined });
    },
    [updatePage, updateNotebook, updateSection],
  );

  const permanentlyDeletePage = useCallback(
    async (id: string) => {
      const target = stateRef.current.pages.find((p) => p.id === id);
      if (!target) return;
      const purged: NotePage = {
        ...target,
        deleted: true,
        purged: true,
        deletedAt: Date.now(),
        strokes: [],
        textBoxes: [],
        printouts: [],
        images: [],
        title: '[Purged]',
        updatedAt: syncRef.current!.nextHlcAfter(target.updatedAt),
      };
      commitState((prev) => ({
        ...prev,
        pages: prev.pages.filter((p) => p.id !== id),
      }));
      await savePageRecord(purged);
      await deletePagePreview(id);
      syncRef.current!.markDirty('pages', id, () => void triggerSyncNow());
    },
    [commitState, triggerSyncNow],
  );

  const permanentlyDeleteNotebook = useCallback(
    async (id: string) => {
      const targetNb = stateRef.current.notebooks.find((n) => n.id === id);
      if (!targetNb) return;
      const now = Date.now();
      const childSections = stateRef.current.sections.filter((s) => s.notebookId === id);
      const childPages = stateRef.current.pages.filter((p) => p.notebookId === id);

      const purgedNb: NoteNotebook = {
        ...targetNb,
        deleted: true,
        purged: true,
        deletedAt: now,
        title: '[Purged]',
        updatedAt: syncRef.current!.nextHlcAfter(targetNb.updatedAt),
      };
      const purgedSecs: NoteSection[] = childSections.map((s) => ({
        ...s,
        deleted: true,
        purged: true,
        deletedAt: now,
        title: '[Purged]',
        updatedAt: syncRef.current!.nextHlcAfter(s.updatedAt),
      }));
      const purgedPgs: NotePage[] = childPages.map((p) => ({
        ...p,
        deleted: true,
        purged: true,
        deletedAt: now,
        strokes: [],
        textBoxes: [],
        printouts: [],
        images: [],
        title: '[Purged]',
        updatedAt: syncRef.current!.nextHlcAfter(p.updatedAt),
      }));

      commitState((prev) => ({
        ...prev,
        notebooks: prev.notebooks.filter((n) => n.id !== id),
        sections: prev.sections.filter((s) => s.notebookId !== id),
        pages: prev.pages.filter((p) => p.notebookId !== id),
      }));

      await Promise.all([
        saveNotebookRecord(purgedNb),
        ...purgedSecs.map(saveSectionRecord),
        ...purgedPgs.map(savePageRecord),
        ...childPages.map((p) => deletePagePreview(p.id)),
      ]);
      syncRef.current!.markDirty('notebooks', id);
      for (const s of purgedSecs) syncRef.current!.markDirty('sections', s.id);
      for (const p of purgedPgs) syncRef.current!.markDirty('pages', p.id);
      void triggerSyncNow();
    },
    [commitState, triggerSyncNow],
  );

  const savePageAsTemplate = useCallback(
    async (page: NotePage, name: string) => {
      const tpl: CustomPageTemplate = {
        id: `tpl_${Date.now().toString(36)}`,
        name: name.trim() || `${page.title} Template`,
        paperTemplate: page.paperTemplate,
        paperSize: page.paperSize,
        paperOrientation: page.paperOrientation,
        paperColor: page.paperColor,
        lineColor: page.lineColor,
        strokes: page.strokes,
        textBoxes: page.textBoxes,
        tables: page.tables,
        createdAt: Date.now(),
        updatedAt: syncRef.current!.nextHlc(),
      };
      commitState((prev) => ({ ...prev, templates: [...prev.templates, tpl] }));
      await saveTemplateRecord(tpl);
      syncRef.current!.markDirty('templates', tpl.id, () => void triggerSyncNow());
      return tpl;
    },
    [commitState, triggerSyncNow],
  );

  const restorePageVersion = useCallback(
    async (pageId: string, version: PageVersionSnapshot) => {
      const target = stateRef.current.pages.find((p) => p.id === pageId);
      if (!target) return;
      await updatePage(
        {
          ...target,
          strokes: version.strokes,
          textBoxes: version.textBoxes,
          tables: version.tables,
          tags: version.tags,
        },
        { createVersionLabel: `Before restoring ${version.label}` },
      );
    },
    [updatePage],
  );

  const unlockSection = useCallback(async (sectionId: string, password: string) => {
    const sec = stateRef.current.sections.find((s) => s.id === sectionId);
    if (!sec?.passwordHash) {
      setUnlockedSectionIds((prev) => new Set(prev).add(sectionId));
      return true;
    }
    const h = await hashSectionPassword(password);
    if (h === sec.passwordHash) {
      setUnlockedSectionIds((prev) => new Set(prev).add(sectionId));
      return true;
    }
    return false;
  }, []);

  const setSectionPassword = useCallback(
    async (sectionId: string, password: string | null) => {
      const sec = stateRef.current.sections.find((s) => s.id === sectionId);
      if (!sec) return;
      const hash = password ? await hashSectionPassword(password) : null;
      await updateSection({ ...sec, passwordHash: hash });
      if (password) {
        setUnlockedSectionIds((prev) => new Set(prev).add(sectionId));
      }
    },
    [updateSection],
  );

  const importOneNoteSections = useCallback(
    async (params: {
      parsed: ParsedOneNoteExport;
      sectionNames: string[];
      pdfBytes: ArrayBuffer;
      pdfFileName: string;
      existingNotebook?: NoteNotebook;
      existingBlobId?: string;
    }) => {
      // Loaded on demand so jszip and pdfjs stay off the dashboard's startup path.
      // The import modal has already loaded this module by the time we get here.
      const { buildImportedEntitiesForSections } = await import('../import/onenoteImporter');
      const blobId =
        params.existingBlobId ??
        `blob_on_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
      if (!params.existingBlobId) {
        await saveBlobRecord({
          id: blobId,
          name: params.pdfFileName,
          mimeType: 'application/pdf',
          bytes: params.pdfBytes,
          createdAt: Date.now(),
        });
      }

      const existingSections = params.existingNotebook
        ? stateRef.current.sections.filter((s) => s.notebookId === params.existingNotebook!.id && !s.deleted)
        : [];

      const built = buildImportedEntitiesForSections({
        parsed: params.parsed,
        sectionNamesToImport: params.sectionNames,
        blobId,
        pdfFileName: params.pdfFileName,
        existingNotebook: params.existingNotebook,
        existingSections,
        coverColor: pickDistinctNotebookColor(stateRef.current.notebooks),
        hlc: () => syncRef.current!.nextHlc(),
      });

      commitState((prev) => {
        const hasNb = prev.notebooks.some((n) => n.id === built.notebook.id);
        return {
          ...prev,
          notebooks: hasNb ? prev.notebooks : [...prev.notebooks, built.notebook],
          sections: [...prev.sections, ...built.sections],
          pages: [...prev.pages, ...built.pages],
        };
      });

      await saveNotebookRecord(built.notebook);
      syncRef.current!.markDirty('notebooks', built.notebook.id);
      for (const s of built.sections) {
        await saveSectionRecord(s);
        syncRef.current!.markDirty('sections', s.id);
      }
      for (const p of built.pages) {
        await savePageRecord(p);
        syncRef.current!.markDirty('pages', p.id);
      }
      void triggerSyncNow();
      return { ...built, blobId };
    },
    [triggerSyncNow],
  );

  const restoreFullBackupState = useCallback(
    async (backupState: NotesDatabaseState) => {
      await applyMergedState(backupState);
      for (const n of backupState.notebooks) syncRef.current!.markDirty('notebooks', n.id);
      for (const s of backupState.sections) syncRef.current!.markDirty('sections', s.id);
      for (const p of backupState.pages) syncRef.current!.markDirty('pages', p.id);
      void triggerSyncNow();
    },
    [applyMergedState, triggerSyncNow],
  );

  const clearAllData = useCallback(async () => {
    await clearAllNotesStores();
    writeNotesSetting('slopnotes.folders', null);
    writeNotesSetting('slopnotes.lastRoute', null);
    setCustomFolders([]);
    const empty: NotesDatabaseState = {
      notebooks: [],
      sections: [],
      pages: [],
      templates: [],
      stats: {},
    };
    stateRef.current = empty;
    setState(empty);
    channelRef.current?.postMessage({ type: 'refresh' });
  }, []);

  const setAuthSession = useCallback((token: string | null, email: string | null) => {
    writeNotesSetting(SETTING_NOTES_USER_EMAIL, email);
    setAuthEmail(email);
    clearCachedNotesDriveToken();
    syncRef.current!.setAuthToken(token);
    setRemoteBlobAuthToken(token);
  }, []);

  const connectWithSetupToken = useCallback(
    async (setupToken: string, email: string) => {
      const res = await connectWithNotesSetupToken(setupToken, email);
      if (!res.success || !res.token) {
        return { success: false, error: res.error ?? 'Authentication failed' };
      }
      setAuthSession(res.token, res.email ?? email);
      await Promise.all([
        triggerSyncNow({ forcePull: true }),
        syncSlopcardsTasksNow(),
        syncGeminiSettingsNow(),
      ]);
      const tokenInfo = await fetchNotesDriveAccessToken(res.token);
      if (tokenInfo) {
        markNotesDriveConnected();
        refreshDriveStatusFromStore();
      }
      return { success: true };
    },
    [setAuthSession, triggerSyncNow, refreshDriveStatusFromStore],
  );

  const disconnectCloudAccount = useCallback(() => {
    disconnectNotesAccount(syncRef.current!.getAuthToken());
    resetUploadedBlobCache();
    resetSlopcardsTasksSyncCursor();
    lastTasksSyncAtRef.current = 0;
    setAuthSession(null, null);
    refreshDriveStatusFromStore();
  }, [setAuthSession, refreshDriveStatusFromStore]);

  const startGoogleSignIn = useCallback(async () => {
    if (typeof window === 'undefined') {
      return { redirected: false, error: 'Window unavailable' };
    }
    try {
      const res = await fetch(getNotesApiEndpoint('/api/auth/google/status'), {
        headers: { Accept: 'application/json' },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as { configured?: boolean };
      if (!data?.configured) {
        return {
          redirected: false,
          error:
            'Google OAuth is not configured on the Slopnotes worker yet. Use a Setup Token below or configure Google OAuth.',
        };
      }
      const returnTo = encodeURIComponent(window.location.origin);
      window.location.assign(getNotesApiEndpoint(`/api/auth/google/start?return_to=${returnTo}`));
      return { redirected: true };
    } catch {
      return {
        redirected: false,
        error: 'Could not reach the Slopnotes auth server. Check your connection and try again.',
      };
    }
  }, []);

  const backUpToDriveNow = useCallback(async () => {
    const res = await backUpNotesToDriveNow(stateRef.current, syncRef.current!.getAuthToken());
    refreshDriveStatusFromStore();
    return res;
  }, [refreshDriveStatusFromStore]);

  const listDriveBackups = useCallback(async () => {
    const token = await fetchNotesDriveAccessToken(syncRef.current!.getAuthToken());
    if (!token) return [];
    return listNotesDriveBackups(token);
  }, []);

  const restoreFromDriveBackup = useCallback(
    async (fileId: string) => {
      const token = await fetchNotesDriveAccessToken(syncRef.current!.getAuthToken());
      if (!token) {
        throw new Error('Google Drive session expired. Sign in with Google again.');
      }
      const snap = await downloadNotesDriveBackup(token, fileId);
      await restoreFullBackupState(snap.state);
      return { notebookCount: snap.notebookCount, pageCount: snap.pageCount };
    },
    [restoreFullBackupState],
  );

  const activeNotebooks = useMemo(
    () =>
      state.notebooks
        .filter((n) => !n.deleted && !n.purged && n.title !== '[Purged]')
        .sort((a, b) => a.order - b.order),
    [state.notebooks],
  );
  const activeNotebookIds = useMemo(
    () => new Set(activeNotebooks.map((n) => n.id)),
    [activeNotebooks],
  );
  const activeSections = useMemo(
    () =>
      state.sections
        .filter(
          (s) =>
            !s.deleted &&
            !s.purged &&
            s.title !== '[Purged]' &&
            activeNotebookIds.has(s.notebookId),
        )
        .sort((a, b) => a.order - b.order),
    [state.sections, activeNotebookIds],
  );
  const activeSectionIds = useMemo(
    () => new Set(activeSections.map((s) => s.id)),
    [activeSections],
  );
  const activePages = useMemo(
    () =>
      state.pages.filter(
        (p) =>
          !p.deleted &&
          !p.purged &&
          p.title !== '[Purged]' &&
          activeNotebookIds.has(p.notebookId) &&
          activeSectionIds.has(p.sectionId),
      ),
    [state.pages, activeNotebookIds, activeSectionIds],
  );
  // Visits synced from other devices count as views, so "On your desk" follows you across devices.
  const visitTimes = useMemo(() => visitTimesByPage(state.notebooks), [state.notebooks]);
  const recentPages = useMemo(
    () =>
      [...activePages]
        .sort((a, b) => {
          const ta = Math.max(a.updatedWallMs, lastViewedMap[a.id] ?? 0, visitTimes[a.id] ?? 0);
          const tb = Math.max(b.updatedWallMs, lastViewedMap[b.id] ?? 0, visitTimes[b.id] ?? 0);
          return tb - ta;
        })
        .slice(0, 8),
    [activePages, lastViewedMap, visitTimes],
  );
  const deletedPages = useMemo(
    () =>
      state.pages
        .filter(
          (p) =>
            !p.purged &&
            p.title !== '[Purged]' &&
            (Boolean(p.deleted) ||
              !activeNotebookIds.has(p.notebookId) ||
              !activeSectionIds.has(p.sectionId)),
        )
        .sort((a, b) => (b.deletedAt ?? b.updatedWallMs) - (a.deletedAt ?? a.updatedWallMs)),
    [state.pages, activeNotebookIds, activeSectionIds],
  );
  const deletedNotebooks = useMemo(
    () =>
      state.notebooks
        .filter((n) => Boolean(n.deleted) && !n.purged && n.title !== '[Purged]')
        .sort((a, b) => (b.deletedAt ?? b.createdAt) - (a.deletedAt ?? a.createdAt)),
    [state.notebooks],
  );
  const emptyRecycleBin = useCallback(async () => {
    const nbIds = deletedNotebooks.map((n) => n.id);
    for (const nbId of nbIds) {
      await permanentlyDeleteNotebook(nbId);
    }
    const remainingPages = stateRef.current.pages.filter((p) => !p.purged && Boolean(p.deleted));
    for (const pg of remainingPages) {
      await permanentlyDeletePage(pg.id);
    }
  }, [deletedNotebooks, permanentlyDeleteNotebook, permanentlyDeletePage]);
  const openTodos = useMemo(
    () => slopcardsTasks.filter((t) => !t.done && !t.deletedAt).length,
    [slopcardsTasks],
  );
  const folders = useMemo(() => {
    const set = new Set<string>(customFolders);
    for (const nb of activeNotebooks) {
      if (nb.folder?.trim()) set.add(nb.folder.trim());
    }
    return Array.from(set).sort();
  }, [activeNotebooks, customFolders]);

  const value = useMemo<NotesContextValue>(
    () => ({
      loaded,
      notebooks: state.notebooks,
      sections: state.sections,
      pages: state.pages,
      activeNotebooks,
      activeSections,
      activePages,
      recentPages,
      deletedPages,
      deletedNotebooks,
      lastViewedMap,
      markPageViewed,
      openTodos,
      slopcardsTasks,
      slopcardsLabels,
      slopcardsTasksStatus,
      slopcardsTasksError,
      syncSlopcardsTasksNow,
      addSlopcardsTodo,
      updateSlopcardsTodo,
      toggleSlopcardsTodo,
      deleteSlopcardsTodo,
      clearCompletedSlopcardsTodos,
      reorderSlopcardsTodos,
      restoreSlopcardsTodos,
      insertPrebuiltSlopcardsTodo,
      addSlopcardsSubtask,
      toggleSlopcardsSubtask,
      updateSlopcardsSubtask,
      deleteSlopcardsSubtask,
      addSlopcardsLabel,
      updateSlopcardsLabel,
      deleteSlopcardsLabel,
      syncGeminiSettingsNow,
      folders,
      createFolder,
      templates: state.templates,
      stats: state.stats,
      syncStatus,
      saveState,
      authEmail,
      isAuthenticated: Boolean(syncRef.current?.getAuthToken()),
      driveConnected,
      driveLastBackupAt,
      driveLastError,
      unlockedSectionIds,
      createNotebook,
      createNotebookWithStarter,
      renameNotebook,
      updateNotebook,
      recordNotebookVisit,
      deleteNotebook,
      restoreNotebook,
      createSection,
      renameSection,
      updateSection,
      deleteSection,
      createPage,
      renamePage,
      updatePage,
      deletePage,
      restorePage,
      permanentlyDeletePage,
      permanentlyDeleteNotebook,
      emptyRecycleBin,
      savePageAsTemplate,
      restorePageVersion,
      unlockSection,
      setSectionPassword,
      importOneNoteSections,
      restoreFullBackupState,
      clearAllData,
      getAllState: () => stateRef.current,
      triggerSyncNow,
      setAuthSession,
      connectWithSetupToken,
      disconnectCloudAccount,
      startGoogleSignIn,
      backUpToDriveNow,
      listDriveBackups,
      restoreFromDriveBackup,
    }),
    [
      loaded,
      state,
      activeNotebooks,
      activeSections,
      activePages,
      recentPages,
      deletedPages,
      deletedNotebooks,
      lastViewedMap,
      markPageViewed,
      openTodos,
      slopcardsTasks,
      slopcardsLabels,
      slopcardsTasksStatus,
      slopcardsTasksError,
      syncSlopcardsTasksNow,
      addSlopcardsTodo,
      updateSlopcardsTodo,
      toggleSlopcardsTodo,
      deleteSlopcardsTodo,
      clearCompletedSlopcardsTodos,
      reorderSlopcardsTodos,
      restoreSlopcardsTodos,
      insertPrebuiltSlopcardsTodo,
      addSlopcardsSubtask,
      toggleSlopcardsSubtask,
      updateSlopcardsSubtask,
      deleteSlopcardsSubtask,
      addSlopcardsLabel,
      updateSlopcardsLabel,
      deleteSlopcardsLabel,
      syncGeminiSettingsNow,
      folders,
      createFolder,
      syncStatus,
      saveState,
      authEmail,
      driveConnected,
      driveLastBackupAt,
      driveLastError,
      unlockedSectionIds,
      createNotebook,
      createNotebookWithStarter,
      renameNotebook,
      updateNotebook,
      recordNotebookVisit,
      deleteNotebook,
      restoreNotebook,
      createSection,
      renameSection,
      updateSection,
      deleteSection,
      createPage,
      renamePage,
      updatePage,
      deletePage,
      restorePage,
      permanentlyDeletePage,
      permanentlyDeleteNotebook,
      emptyRecycleBin,
      savePageAsTemplate,
      restorePageVersion,
      unlockSection,
      setSectionPassword,
      importOneNoteSections,
      restoreFullBackupState,
      clearAllData,
      triggerSyncNow,
      setAuthSession,
      connectWithSetupToken,
      disconnectCloudAccount,
      startGoogleSignIn,
      backUpToDriveNow,
      listDriveBackups,
      restoreFromDriveBackup,
    ],
  );

  return <NotesContext.Provider value={value}>{children}</NotesContext.Provider>;
}

export function useNotes() {
  const ctx = useContext(NotesContext);
  if (!ctx) throw new Error('useNotes must be used inside NotesProvider');
  return ctx;
}
