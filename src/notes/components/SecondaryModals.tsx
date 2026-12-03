import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Calendar,
  Check,
  CheckCircle2,
  Cloud,
  HardDrive,
  Key,
  Lock,
  LogOut,
  Plus,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import { useNotes } from '../data/NotesContext';
import { readNotesSetting, saveBlobRecord, writeNotesSetting } from '../data/idbStore';
import type { NotePage, NoteSection } from '../data/types';
import {
  NOTES_GEMINI_MODELS,
  getStoredGeminiModel,
  setStoredGeminiModel,
  touchGeminiSettingsUpdatedAt,
} from '../features/geminiConfig';
import { getStoredGeminiKey, setStoredGeminiKey } from '../features/ocrAndSearch';
import { NotesThemePanel } from './NotesThemePicker';
import { useOsShortcuts } from '../hooks/useOsShortcuts';
import { getNotesApiEndpoint } from '../sync/endpoint';
import { SLOPCARDS_LABEL_COLOR_HEX } from '../sync/slopcardsTasks';
import { SLOPNOTES_APP_VERSION } from '../version';

export function SettingsAndSyncModal({
  open,
  onClose,
  onOpenBackup,
}: {
  open: boolean;
  onClose: () => void;
  onOpenBackup?: () => void;
}) {
  const {
    syncStatus,
    isAuthenticated,
    authEmail,
    driveConnected,
    driveLastBackupAt,
    driveLastError,
    triggerSyncNow,
    syncGeminiSettingsNow,
    startGoogleSignIn,
    connectWithSetupToken,
    disconnectCloudAccount,
    backUpToDriveNow,
  } = useNotes();
  const { isApple, formatShortcut } = useOsShortcuts();
  const [geminiKey, setGeminiKey] = useState(() => getStoredGeminiKey());
  const [geminiModel, setGeminiModel] = useState(() => getStoredGeminiModel());
  const [tasksToken, setTasksToken] = useState(
    () => readNotesSetting('slopnotes.slopcards.tasks_token') ?? '',
  );
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [workerVersion, setWorkerVersion] = useState<string>('checking...');
  const [syncBusy, setSyncBusy] = useState(false);
  const [driveBusy, setDriveBusy] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [cloudMsg, setCloudMsg] = useState<string | null>(null);
  const [cloudErr, setCloudErr] = useState<string | null>(null);
  const [showSetupTokenForm, setShowSetupTokenForm] = useState(false);
  const [setupEmail, setSetupEmail] = useState('');
  const [setupToken, setSetupToken] = useState('');

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const prevOpenRef = useRef(false);

  useEffect(() => {
    const wasOpen = prevOpenRef.current;
    prevOpenRef.current = open;
    if (!open || wasOpen) return;
    setCloudErr(null);
    setCloudMsg(null);
    setSavedMsg(null);
    setGeminiKey(getStoredGeminiKey());
    setGeminiModel(getStoredGeminiModel());
    if (isAuthenticated) {
      void syncGeminiSettingsNow().then(() => {
        setGeminiKey(getStoredGeminiKey());
        setGeminiModel(getStoredGeminiModel());
      });
    }
    fetch(getNotesApiEndpoint('/api/version'))
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { version?: string } | null) =>
        setWorkerVersion(d?.version ? d.version.slice(0, 12) : 'offline'),
      )
      .catch(() => setWorkerVersion('offline'));
  }, [open, isAuthenticated, syncGeminiSettingsNow]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  if (!open) return null;

  const handleGoogleSignIn = async () => {
    setAuthBusy(true);
    setCloudErr(null);
    const res = await startGoogleSignIn();
    if (!res.redirected && res.error) {
      setCloudErr(res.error);
      setAuthBusy(false);
    }
  };

  const handleSetupTokenSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!setupEmail.trim() || !setupToken.trim()) return;
    setAuthBusy(true);
    setCloudErr(null);
    const res = await connectWithSetupToken(setupToken.trim(), setupEmail.trim());
    setAuthBusy(false);
    if (res.success) {
      setSetupToken('');
      setShowSetupTokenForm(false);
      setCloudMsg('Connected and synced.');
    } else {
      setCloudErr(res.error ?? 'Connection failed.');
    }
  };

  const handleSyncNow = async () => {
    setSyncBusy(true);
    setCloudErr(null);
    setCloudMsg(null);
    const ok = await triggerSyncNow({ forcePull: true });
    setSyncBusy(false);
    if (ok) setCloudMsg('Synced across devices.');
    else setCloudErr(syncStatus.errorMessage ?? 'Sync failed.');
  };

  const handleDriveBackupNow = async () => {
    setDriveBusy(true);
    setCloudErr(null);
    setCloudMsg(null);
    const res = await backUpToDriveNow();
    setDriveBusy(false);
    if (res.success) {
      setCloudMsg('Saved backup to Google Drive ("Slopnotes Backups").');
    } else {
      setCloudErr(res.error ?? 'Drive backup failed.');
    }
  };

  return (
    <div
      data-testid="notes-settings-modal"
      data-modal-backdrop="true"
      onClick={onClose}
      className="sn-sheet-host fixed inset-0 z-50 flex items-center justify-center bg-[var(--sn-backdrop)] p-4 backdrop-blur-md"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="sn-sheet lg-surface-strong max-h-[88dvh] w-full max-w-3xl overflow-y-auto rounded-[32px] p-6 text-[var(--sn-ink)] sn-scrollbar-thin"
      >
        <div className="flex items-center justify-between border-b border-[var(--sn-glass-border)] pb-4">
          <h2 className="sn-serif text-2xl font-medium">Settings &amp; Studio</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="lg-orb h-9 w-9 text-[var(--sn-muted)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-5 grid grid-cols-1 gap-5 text-xs md:grid-cols-2">
          {/* Left Column: Sync, Storage, AI & Shortcuts */}
          <div className="space-y-4">
            {/* Cloud Sync & Google Drive Backups */}
            <div className="space-y-3 rounded-[22px] border border-[var(--sn-glass-border)] bg-[var(--sn-surface-soft)] p-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Cloud className="h-4 w-4 text-[var(--sn-accent)]" />
                <span className="font-semibold text-[var(--sn-ink)]">
                  Cloud Sync &amp; Google Drive Backups
                </span>
              </div>
              {isAuthenticated && (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                  <CheckCircle2 className="h-3 w-3" />
                  Connected
                </span>
              )}
            </div>

            <p className="leading-relaxed text-[var(--sn-muted)]">
              Syncs notebooks, strokes, and PDFs across PC, iPad, and phone, and saves automatic daily
              backups to <strong className="text-[var(--sn-ink)]">Slopnotes Backups</strong> on Google
              Drive with a 10-day rolling loop.
            </p>

            {(cloudErr || driveLastError) && (
              <div className="flex items-start gap-2 rounded-[16px] bg-rose-500/10 px-3 py-2 text-rose-600 dark:text-rose-300">
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>{cloudErr ?? driveLastError}</span>
              </div>
            )}
            {cloudMsg && (
              <div className="rounded-[16px] bg-emerald-500/10 px-3 py-2 text-emerald-700 dark:text-emerald-300">
                {cloudMsg}
              </div>
            )}

            {isAuthenticated ? (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2 rounded-[16px] bg-[var(--sn-glass-strong)] px-3 py-2">
                  <div className="min-w-0">
                    <div className="truncate font-semibold">{authEmail || 'Connected Account'}</div>
                    <div className="text-[11px] text-[var(--sn-muted)]">
                      Sync: <span className="capitalize">{syncStatus.state}</span> · Pending:{' '}
                      {syncStatus.pendingCount}
                    </div>
                    <div className="text-[11px] text-[var(--sn-muted)]">
                      Drive:{' '}
                      {driveConnected
                        ? driveLastBackupAt
                          ? `Backed up ${new Date(driveLastBackupAt).toLocaleString()}`
                          : 'Connected (daily 10-day rolling)'
                        : 'Reconnect with Google to enable Drive'}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      if (
                        confirm(
                          'Disconnect cloud sync on this device? Your local notes remain safe.',
                        )
                      ) {
                        disconnectCloudAccount();
                      }
                    }}
                    title="Disconnect"
                    className="inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1.5 text-[11px] font-medium text-rose-500 hover:bg-rose-500/10"
                  >
                    <LogOut className="h-3 w-3" /> Disconnect
                  </button>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    data-testid="btn-notes-sync-now"
                    disabled={syncBusy}
                    onClick={() => void handleSyncNow()}
                    className="inline-flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded-full bg-[var(--sn-active-bg)] px-3.5 py-2 font-semibold text-[var(--sn-active-ink)] disabled:opacity-50"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${syncBusy ? 'animate-spin' : ''}`} />
                    {syncBusy ? 'Syncing...' : 'Sync Now'}
                  </button>
                  <button
                    type="button"
                    data-testid="btn-notes-drive-backup-now"
                    disabled={driveBusy}
                    onClick={() => void handleDriveBackupNow()}
                    className="lg-pill inline-flex min-h-[38px] flex-1 items-center justify-center gap-1.5 px-3.5 py-2 font-medium text-[var(--sn-ink)] disabled:opacity-50"
                  >
                    <HardDrive className="h-3.5 w-3.5" />
                    {driveBusy ? 'Backing up...' : 'Drive Backup'}
                  </button>
                </div>

                <div className="flex items-center justify-between pt-0.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => void handleGoogleSignIn()}
                    className="font-medium text-[var(--sn-accent)] hover:underline"
                  >
                    Reconnect Google Drive
                  </button>
                  {onOpenBackup && (
                    <button
                      type="button"
                      onClick={onOpenBackup}
                      className="font-medium text-[var(--sn-muted)] hover:text-[var(--sn-ink)] hover:underline"
                    >
                      Manage Drive Backups →
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <div className="space-y-2.5">
                <button
                  type="button"
                  data-testid="btn-notes-google-signin"
                  disabled={authBusy}
                  onClick={() => void handleGoogleSignIn()}
                  className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-full bg-[var(--sn-active-bg)] px-4 py-2.5 font-semibold text-[var(--sn-active-ink)] transition disabled:opacity-50"
                >
                  <Cloud className="h-4 w-4" />
                  {authBusy ? 'Redirecting to Google...' : 'Sign in with Google'}
                </button>

                <button
                  type="button"
                  onClick={() => setShowSetupTokenForm((v) => !v)}
                  className="flex w-full items-center justify-center gap-1.5 py-1 text-[11px] font-medium text-[var(--sn-muted)] hover:text-[var(--sn-ink)]"
                >
                  <Key className="h-3 w-3" />
                  {showSetupTokenForm
                    ? 'Hide PWA Setup Token'
                    : 'Using iPhone / iPad PWA? Connect with Setup Token'}
                </button>

                {showSetupTokenForm && (
                  <form onSubmit={(e) => void handleSetupTokenSubmit(e)} className="space-y-2 pt-1">
                    <input
                      type="email"
                      required
                      value={setupEmail}
                      onChange={(e) => setSetupEmail(e.target.value)}
                      placeholder="Your Google email"
                      className="lg-input w-full rounded-full px-3.5 py-2"
                    />
                    <input
                      type="password"
                      required
                      value={setupToken}
                      onChange={(e) => setSetupToken(e.target.value)}
                      placeholder="Personal Setup Token"
                      className="lg-input w-full rounded-full px-3.5 py-2 font-mono"
                    />
                    <button
                      type="submit"
                      disabled={authBusy}
                      className="lg-pill w-full py-2 font-semibold text-[var(--sn-ink)] disabled:opacity-50"
                    >
                      {authBusy ? 'Connecting...' : 'Connect Setup Token'}
                    </button>
                  </form>
                )}
              </div>
            )}
          </div>

          <div className="space-y-1.5 rounded-[22px] bg-[var(--sn-surface-soft)] p-3.5">
            <div className="flex items-center justify-between">
              <span className="font-semibold">Storage Mode</span>
              <span className="font-mono text-[var(--sn-muted)]">Local-First ({syncStatus.state})</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[var(--sn-muted)]">App Version</span>
              <span data-testid="settings-app-version" className="font-mono">
                v{SLOPNOTES_APP_VERSION}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[var(--sn-muted)]">Worker Version</span>
              <span data-testid="settings-worker-version" className="font-mono text-[var(--sn-muted)]">
                {workerVersion}
              </span>
            </div>
          </div>

          <div className="space-y-3 rounded-[22px] border border-[var(--sn-glass-border)] bg-[var(--sn-surface-soft)] p-4">
            <div className="flex flex-col items-start gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
              <span className="font-semibold text-[var(--sn-ink)]">Gemini Model</span>
              <select
                data-testid="settings-gemini-model-select"
                aria-label="Gemini Model"
                value={geminiModel}
                onChange={(e) => {
                  const next = e.target.value;
                  setGeminiModel(next);
                  setStoredGeminiModel(next);
                }}
                className="lg-pill w-full min-w-0 cursor-pointer px-3.5 py-2 text-xs font-medium text-[var(--sn-ink)] outline-none sm:w-auto sm:max-w-[320px]"
              >
                {NOTES_GEMINI_MODELS.map((m) => (
                  <option key={m.id} value={m.id} title={`${m.label} — ${m.description}`}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>

            <label className="block space-y-1.5">
              <span className="text-[var(--sn-muted)]">
                Google Gemini API Key (Handwriting OCR, Ink-to-Math, Flashcards)
              </span>
              <input
                type="password"
                value={geminiKey}
                onChange={(e) => setGeminiKey(e.target.value)}
                placeholder="AIza..."
                className="lg-input w-full rounded-full px-4 py-2.5"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-[var(--sn-muted)]">SlopCards Tasks Import Token (optional)</span>
              <input
                type="password"
                value={tasksToken}
                onChange={(e) => setTasksToken(e.target.value)}
                placeholder="TASKS_IMPORT_TOKEN"
                className="lg-input w-full rounded-full px-4 py-2.5"
              />
            </label>

            <button
              type="button"
              onClick={async () => {
                setStoredGeminiKey(geminiKey);
                setStoredGeminiModel(geminiModel);
                touchGeminiSettingsUpdatedAt();
                writeNotesSetting('slopnotes.slopcards.tasks_token', tasksToken.trim() || null);
                if (isAuthenticated) {
                  const res = await syncGeminiSettingsNow({ push: true });
                  setSavedMsg(
                    res.ok
                      ? 'Saved & synced across devices.'
                      : 'Saved settings locally (cloud sync pending).',
                  );
                } else {
                  setSavedMsg('Saved settings locally.');
                }
              }}
              className="w-full rounded-full bg-[var(--sn-active-bg)] py-2.5 font-semibold text-[var(--sn-active-ink)]"
            >
              Save Settings
            </button>

            {savedMsg && <p className="text-center text-emerald-600 dark:text-emerald-300">{savedMsg}</p>}
          </div>

          <div
            data-testid="settings-shortcuts-list"
            className="space-y-1.5 rounded-[22px] bg-[var(--sn-surface-soft)] p-3.5 text-[11px] text-[var(--sn-muted)]"
          >
            <div className="font-mono text-[10px] uppercase tracking-wider text-[var(--sn-ink)]">
              Keyboard Shortcuts ({isApple ? 'Mac & iPad' : 'Windows & Linux'})
            </div>
            <div className="grid grid-cols-2 gap-x-3 gap-y-1">
              <span>{formatShortcut('Z')}: Undo</span>
              <span>{formatShortcut('Y')} / {formatShortcut('Z', { shift: true })}: Redo</span>
              <span>{formatShortcut('A')}: Select all</span>
              <span>{formatShortcut('D')}: Duplicate</span>
              <span>{formatShortcut('C')} / V: Copy / Paste</span>
              <span>Del / Backspace: Delete</span>
              <span>Arrows / Shift: Nudge</span>
              <span>{formatShortcut('F')} / K: Search</span>
              <span>{formatShortcut('+')} / - / 0: Zoom</span>
              <span>B / H / E / L / T / V: Pen / Highlight / Eraser / Lasso / Text / Pan</span>
            </div>
          </div>
          </div>

          {/* Right Column: Surface Mode, Shades, Theme Colour & Typography */}
          <div className="h-fit rounded-[24px] border border-[var(--sn-glass-border)] bg-[var(--sn-surface-soft)] p-4">
            <NotesThemePanel />
          </div>
        </div>
      </div>
    </div>
  );
}

export function ImmersiveReaderModal({
  open,
  page,
  onClose,
}: {
  open: boolean;
  page: NotePage;
  onClose: () => void;
}) {
  const [speaking, setSpeaking] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const bodyParts = [
    ...page.textBoxes.map((t) => t.text.trim()),
    ...page.printouts.map((p) => (p.extractedText || '').trim()),
  ];
  const ocrClean = (page.ocrText || '').trim();
  if (ocrClean && !bodyParts.some((part) => part === ocrClean)) {
    bodyParts.push(ocrClean);
  }
  const bodyText = bodyParts.filter(Boolean).join('\n\n');

  const toggleSpeak = () => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    if (speaking) {
      window.speechSynthesis.cancel();
      setSpeaking(false);
      return;
    }
    const u = new SpeechSynthesisUtterance(`${page.title}. ${bodyText}`);
    u.onend = () => setSpeaking(false);
    setSpeaking(true);
    window.speechSynthesis.speak(u);
  };

  // Non-modal full-page reading sanctuary (zero modal backdrop)
  return (
    <div
      data-testid="immersive-reader-view"
      className="lg-desk-bg flex h-[100dvh] w-full flex-col text-[var(--sn-ink)] sn-safe-top sn-safe-bottom"
    >
      <header className="mx-auto flex w-full max-w-4xl items-center justify-between px-4 pt-4">
        <div className="lg-pill flex w-full items-center justify-between px-3 py-2">
          <button
            type="button"
            data-testid="reader-back-btn"
            onClick={onClose}
            className="inline-flex items-center gap-1.5 rounded-full bg-[var(--sn-surface-soft)] px-3.5 py-1.5 text-xs font-medium text-[var(--sn-ink)] hover:bg-[var(--sn-surface-soft-hover)]"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Back to Page
          </button>
          <button
            type="button"
            onClick={toggleSpeak}
            className="rounded-full bg-[var(--sn-active-bg)] px-4 py-1.5 text-xs font-semibold text-[var(--sn-active-ink)]"
          >
            {speaking ? 'Stop Reading' : 'Read Aloud'}
          </button>
        </div>
      </header>
      <div className="mx-auto w-full max-w-3xl flex-1 overflow-y-auto px-6 py-10 sn-scrollbar-thin">
        <h2 className="sn-serif mb-6 text-4xl font-medium tracking-tight">{page.title}</h2>
        <div className="whitespace-pre-wrap font-serif text-xl leading-relaxed text-[var(--sn-ink)]/90">
          {bodyText || 'No typed, OCR, or printout text on this page yet.'}
        </div>
      </div>
    </div>
  );
}

export function FindTagsModal({
  open,
  initialTab = 'todos',
  onClose,
  onOpenPage,
  onOpenSettings,
}: {
  open: boolean;
  initialTab?: 'todos' | 'tags';
  onClose: () => void;
  onOpenPage: (pageId: string) => void;
  onOpenSettings?: () => void;
}) {
  const {
    pages,
    notebooks,
    isAuthenticated,
    slopcardsTasks,
    slopcardsLabels,
    slopcardsTasksStatus,
    slopcardsTasksError,
    syncSlopcardsTasksNow,
    addSlopcardsTodo,
    toggleSlopcardsTodo,
    deleteSlopcardsTodo,
  } = useNotes();

  const [activeTab, setActiveTab] = useState<'todos' | 'tags'>(initialTab);
  const [filter, setFilter] = useState<string>('all');
  const [todoFilter, setTodoFilter] = useState<'open' | 'today' | 'done' | string>('open');
  const [newTodoTitle, setNewTodoTitle] = useState('');
  const [newTodoSpace, setNewTodoSpace] = useState<string>('uni');
  const [newTodoDueDate, setNewTodoDueDate] = useState('');

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const prevOpenRef = useRef(false);

  useEffect(() => {
    const wasOpen = prevOpenRef.current;
    prevOpenRef.current = open;
    if (!open || wasOpen) return;
    setActiveTab(initialTab);
    if (isAuthenticated && initialTab === 'todos') {
      void syncSlopcardsTasksNow();
    }
  }, [open, initialTab, isAuthenticated, syncSlopcardsTasksNow]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  if (!open) return null;

  const todayStr = new Date().toISOString().slice(0, 10);
  const openCount = slopcardsTasks.filter((t) => !t.done).length;

  const filteredTodos = slopcardsTasks.filter((t) => {
    if (todoFilter === 'open') return !t.done;
    if (todoFilter === 'today') return !t.done && Boolean(t.dueDate && t.dueDate <= todayStr);
    if (todoFilter === 'done') return t.done;
    return !t.done && t.space === todoFilter;
  });

  const handleAddTodo = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newTodoTitle.trim();
    if (!clean) return;
    setNewTodoTitle('');
    await addSlopcardsTodo({
      title: clean,
      space: newTodoSpace,
      dueDate: newTodoDueDate || undefined,
    });
  };

  const items = pages
    .filter((p) => !p.deleted)
    .flatMap((p) => [
      ...p.tags.map((t) => ({
        id: `${p.id}_${t.id}`,
        pageId: p.id,
        pageTitle: p.title,
        notebook: notebooks.find((n) => n.id === p.notebookId)?.title ?? '',
        kind: t.kind,
        label: t.label,
      })),
      ...p.textBoxes
        .filter((tb) => tb.tag || tb.isChecklist)
        .map((tb) => ({
          id: `${p.id}_${tb.id}`,
          pageId: p.id,
          pageTitle: p.title,
          notebook: notebooks.find((n) => n.id === p.notebookId)?.title ?? '',
          kind: tb.tag ?? 'todo',
          label: tb.text.slice(0, 80),
        })),
    ])
    .filter((it) => filter === 'all' || it.kind === filter);

  return (
    <div
      data-testid="todos-and-tags-modal"
      data-modal-backdrop="true"
      onClick={onClose}
      className="sn-sheet-host fixed inset-0 z-50 flex items-center justify-center bg-[var(--sn-backdrop)] p-4 backdrop-blur-md"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="sn-sheet lg-surface-strong flex max-h-[86dvh] w-full max-w-xl flex-col rounded-[32px] p-6 text-[var(--sn-ink)]"
      >
        <div className="flex items-center justify-between gap-3 border-b border-[var(--sn-glass-border)] pb-4">
          <div className="flex items-center gap-2">
            <h2 className="sn-serif text-2xl font-medium">
              {activeTab === 'todos' ? 'To-dos' : 'Note Tags'}
            </h2>
            {activeTab === 'todos' && (
              <span className="sn-tabular rounded-full bg-[var(--sn-accent-soft)] px-2.5 py-0.5 font-mono text-[10px] font-semibold text-[var(--sn-accent)]">
                {openCount} open
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            {activeTab === 'todos' && (
              <button
                type="button"
                data-testid="btn-sync-slopcards-todos"
                onClick={() => void syncSlopcardsTasksNow()}
                title="Sync to-dos with SlopCards"
                aria-label="Sync to-dos with SlopCards"
                className="lg-orb h-9 w-9 text-[var(--sn-muted)] hover:text-[var(--sn-ink)]"
              >
                <RefreshCw
                  className={`h-4 w-4 ${slopcardsTasksStatus === 'syncing' ? 'animate-spin text-[var(--sn-accent)]' : ''}`}
                />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="lg-orb h-9 w-9 text-[var(--sn-muted)]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Segmented Tabs: SlopCards To-dos | Note Tags */}
        <div className="mt-3 flex items-center justify-between gap-2">
          <div className="lg-pill inline-flex gap-1 p-1 text-xs">
            <button
              type="button"
              data-testid="tab-slopcards-todos"
              onClick={() => setActiveTab('todos')}
              className={`rounded-full px-3.5 py-1.5 transition ${
                activeTab === 'todos'
                  ? 'bg-[var(--sn-active-bg)] font-semibold text-[var(--sn-active-ink)]'
                  : 'text-[var(--sn-muted)] hover:text-[var(--sn-ink)]'
              }`}
            >
              SlopCards To-dos
            </button>
            <button
              type="button"
              data-testid="tab-note-tags"
              onClick={() => setActiveTab('tags')}
              className={`rounded-full px-3.5 py-1.5 transition ${
                activeTab === 'tags'
                  ? 'bg-[var(--sn-active-bg)] font-semibold text-[var(--sn-active-ink)]'
                  : 'text-[var(--sn-muted)] hover:text-[var(--sn-ink)]'
              }`}
            >
              Note Tags
            </button>
          </div>

          {activeTab === 'todos' && (
            <span className="font-mono text-[10px] capitalize text-[var(--sn-subtle)]">
              {slopcardsTasksStatus === 'synced'
                ? 'Synced with SlopCards'
                : slopcardsTasksStatus === 'syncing'
                  ? 'Syncing…'
                  : slopcardsTasksStatus}
            </span>
          )}
        </div>

        {activeTab === 'todos' ? (
          <div className="mt-3 flex min-h-0 flex-1 flex-col gap-3">
            {!isAuthenticated && slopcardsTasks.length === 0 && (
              <div className="flex items-center justify-between gap-3 rounded-[20px] border border-[var(--sn-glass-border)] bg-[var(--sn-surface-soft)] px-4 py-3 text-xs">
                <span className="text-[var(--sn-muted)]">
                  Sign in with Google or your Setup Token to pull your SlopCards to-do list.
                </span>
                {onOpenSettings && (
                  <button
                    type="button"
                    onClick={onOpenSettings}
                    className="sn-btn-primary shrink-0 px-3.5 py-1.5 text-[11px]"
                  >
                    Sign in
                  </button>
                )}
              </div>
            )}

            {slopcardsTasksError && isAuthenticated && (
              <div className="flex items-center gap-2 rounded-[16px] bg-rose-500/10 px-3 py-2 text-xs text-rose-500">
                <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                <span>{slopcardsTasksError}</span>
              </div>
            )}

            {/* Quick Add To-do Form */}
            <form onSubmit={(e) => void handleAddTodo(e)} className="flex flex-wrap items-center gap-2 text-xs">
              <input
                data-testid="input-new-slopcards-todo"
                value={newTodoTitle}
                onChange={(e) => setNewTodoTitle(e.target.value)}
                placeholder="Add a to-do (syncs to SlopCards)…"
                className="lg-input min-w-[180px] flex-1 rounded-full px-4 py-2 text-xs"
              />
              <select
                aria-label="Task space"
                value={newTodoSpace}
                onChange={(e) => setNewTodoSpace(e.target.value)}
                className="lg-pill px-3 py-2 text-xs text-[var(--sn-ink)] outline-none"
              >
                {slopcardsLabels.map((lbl) => (
                  <option key={lbl.id} value={lbl.id}>
                    {lbl.name}
                  </option>
                ))}
              </select>
              <input
                type="date"
                aria-label="Due date"
                value={newTodoDueDate}
                onChange={(e) => setNewTodoDueDate(e.target.value)}
                className="lg-input rounded-full px-3 py-1.5 text-xs"
              />
              <button
                type="submit"
                data-testid="btn-add-slopcards-todo"
                disabled={!newTodoTitle.trim()}
                aria-label="Add to-do"
                className="lg-orb lg-orb-accent h-9 w-9 shrink-0 disabled:opacity-45"
              >
                <Plus className="h-4 w-4" />
              </button>
            </form>

            {/* Filter Pills */}
            <div className="flex flex-wrap gap-1.5 text-xs">
              {(
                [
                  { id: 'open', label: 'Open' },
                  { id: 'today', label: 'Due Today' },
                  { id: 'done', label: 'Completed' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setTodoFilter(f.id)}
                  className={`rounded-full px-3 py-1 transition ${
                    todoFilter === f.id
                      ? 'bg-[var(--sn-active-bg)] font-semibold text-[var(--sn-active-ink)]'
                      : 'bg-[var(--sn-surface-soft)] text-[var(--sn-muted)] hover:text-[var(--sn-ink)]'
                  }`}
                >
                  {f.label}
                </button>
              ))}
              {slopcardsLabels.map((lbl) => (
                <button
                  key={lbl.id}
                  type="button"
                  onClick={() => setTodoFilter(lbl.id)}
                  className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 transition ${
                    todoFilter === lbl.id
                      ? 'bg-[var(--sn-active-bg)] font-semibold text-[var(--sn-active-ink)]'
                      : 'bg-[var(--sn-surface-soft)] text-[var(--sn-muted)] hover:text-[var(--sn-ink)]'
                  }`}
                >
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: SLOPCARDS_LABEL_COLOR_HEX[lbl.color] ?? '#64748B' }}
                  />
                  {lbl.name}
                </button>
              ))}
            </div>

            {/* Tasks List */}
            <div className="sn-scrollbar-thin min-h-0 flex-1 space-y-2 overflow-y-auto pr-1">
              {filteredTodos.length === 0 ? (
                <p className="py-10 text-center text-xs text-[var(--sn-muted)]">
                  {todoFilter === 'done'
                    ? 'No completed to-dos yet.'
                    : 'No matching to-dos. Add one above or sync with SlopCards.'}
                </p>
              ) : (
                filteredTodos.map((task) => {
                  const lbl = slopcardsLabels.find((l) => l.id === task.space);
                  const dotColor = lbl ? SLOPCARDS_LABEL_COLOR_HEX[lbl.color] : '#64748B';
                  const isOverdue = Boolean(!task.done && task.dueDate && task.dueDate < todayStr);
                  return (
                    <div
                      key={task.id}
                      data-testid={`slopcards-todo-item-${task.id}`}
                      className="group flex items-start justify-between gap-3 rounded-[22px] border border-[var(--sn-glass-border)] bg-[var(--sn-surface-soft)] px-3.5 py-2.5 text-xs transition hover:bg-[var(--sn-surface-soft-hover)]"
                    >
                      <div className="flex min-w-0 flex-1 items-start gap-2.5">
                        <button
                          type="button"
                          data-testid={`toggle-todo-${task.id}`}
                          onClick={() => void toggleSlopcardsTodo(task.id)}
                          aria-label={task.done ? 'Mark incomplete' : 'Mark complete'}
                          className={`mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition ${
                            task.done
                              ? 'border-[var(--sn-accent)] bg-[var(--sn-accent)] text-[var(--sn-accent-fg,#fff)]'
                              : 'border-[var(--sn-glass-border-strong)] hover:border-[var(--sn-accent)]'
                          }`}
                        >
                          {task.done && <Check className="h-3 w-3" />}
                        </button>

                        <div className="min-w-0 flex-1">
                          <div
                            className={`text-sm font-medium leading-snug ${
                              task.done ? 'text-[var(--sn-subtle)] line-through' : 'text-[var(--sn-ink)]'
                            }`}
                          >
                            {task.title}
                          </div>
                          {task.details && (
                            <p className="mt-0.5 line-clamp-2 text-[11px] text-[var(--sn-muted)]">
                              {task.details}
                            </p>
                          )}
                          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                            {lbl && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-[var(--sn-glass-strong)] px-2 py-0.5 text-[10px] text-[var(--sn-muted)]">
                                <span
                                  className="h-1.5 w-1.5 rounded-full"
                                  style={{ backgroundColor: dotColor }}
                                />
                                {lbl.name}
                              </span>
                            )}
                            {(task.priority === 'urgent' || task.priority === 'high') && (
                              <span
                                className={`rounded-full px-2 py-0.5 font-mono text-[10px] uppercase ${
                                  task.priority === 'urgent'
                                    ? 'bg-rose-500/15 text-rose-500'
                                    : 'bg-amber-500/15 text-amber-600 dark:text-amber-300'
                                }`}
                              >
                                {task.priority}
                              </span>
                            )}
                            {task.dueDate && (
                              <span
                                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-mono text-[10px] ${
                                  isOverdue
                                    ? 'bg-rose-500/15 text-rose-500'
                                    : 'bg-[var(--sn-glass-strong)] text-[var(--sn-muted)]'
                                }`}
                              >
                                <Calendar className="h-2.5 w-2.5" />
                                {task.dueDate}
                                {task.dueTime ? ` · ${task.dueTime}` : ''}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <button
                        type="button"
                        data-testid={`delete-todo-${task.id}`}
                        onClick={() => void deleteSlopcardsTodo(task.id)}
                        aria-label="Delete to-do"
                        title="Delete to-do"
                        className="lg-orb sn-touch-visible h-7 w-7 shrink-0 text-[var(--sn-subtle)] opacity-60 transition group-hover:opacity-100 hover:text-rose-500"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        ) : (
          <div className="mt-3 flex min-h-0 flex-1 flex-col gap-3">
            <div className="flex flex-wrap gap-1.5 text-xs">
              {['all', 'todo', 'important', 'question', 'definition'].map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setFilter(k)}
                  className={`rounded-full px-3.5 py-1 capitalize transition ${
                    filter === k
                      ? 'bg-[var(--sn-active-bg)] text-[var(--sn-active-ink)]'
                      : 'bg-[var(--sn-surface-soft)] text-[var(--sn-muted)]'
                  }`}
                >
                  {k}
                </button>
              ))}
            </div>

            <div className="sn-scrollbar-thin min-h-0 flex-1 space-y-1.5 overflow-y-auto">
              {items.length === 0 ? (
                <p className="py-8 text-center text-xs text-[var(--sn-muted)]">
                  No matching tags found.
                </p>
              ) : (
                items.map((it) => (
                  <button
                    key={it.id}
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenPage(it.pageId);
                    }}
                    className="flex w-full items-center justify-between rounded-[20px] bg-[var(--sn-surface-soft)] px-4 py-2.5 text-left text-xs transition hover:bg-[var(--sn-surface-soft-hover)]"
                  >
                    <div className="min-w-0">
                      <div className="truncate font-medium">{it.label}</div>
                      <div className="text-[var(--sn-muted)]">
                        {it.notebook} / {it.pageTitle}
                      </div>
                    </div>
                    <span className="ml-2 rounded-full bg-[var(--sn-accent-soft)] px-2.5 py-0.5 font-mono text-[10px] uppercase text-[var(--sn-accent)]">
                      {it.kind}
                    </span>
                  </button>
                ))
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export function WebClipperModal({
  open,
  notebookId,
  sectionId,
  onClose,
  onCreatedPage,
}: {
  open: boolean;
  notebookId?: string;
  sectionId?: string;
  onClose: () => void;
  onCreatedPage: (pageId: string) => void;
}) {
  const { activeNotebooks, activeSections, createNotebookWithStarter, createSection, createPage } =
    useNotes();
  const [selectedNbId, setSelectedNbId] = useState(notebookId ?? '');
  const [title, setTitle] = useState('');
  const [url, setUrl] = useState('');
  const [content, setContent] = useState('');
  const [busy, setBusy] = useState(false);
  const [fetchBusy, setFetchBusy] = useState(false);
  const [clipErr, setClipErr] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setSelectedNbId(notebookId || activeNotebooks[0]?.id || '');
      setClipErr(null);
    }
  }, [open, notebookId, activeNotebooks]);

  if (!open) return null;

  const fetchClipUrl = async (): Promise<{ title?: string; text?: string; url?: string } | null> => {
    const cleanUrl = url.trim();
    if (!cleanUrl) return null;
    setFetchBusy(true);
    setClipErr(null);
    try {
      const res = await fetch(getNotesApiEndpoint('/api/clip'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: cleanUrl }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        title?: string;
        text?: string;
        url?: string;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setClipErr(data.error || `Failed to fetch URL (${res.status})`);
        return null;
      }
      if (!title.trim() && data.title) setTitle(data.title);
      if (data.text) setContent(data.text);
      return data;
    } catch (err) {
      setClipErr(err instanceof Error ? err.message : 'Network error fetching URL.');
      return null;
    } finally {
      setFetchBusy(false);
    }
  };

  const handleClip = async () => {
    if (busy) return;
    setBusy(true);
    setClipErr(null);
    try {
      let clipTitle = title.trim();
      let clipUrl = url.trim();
      let clipText = content.trim();

      if (clipUrl && !clipText) {
        const fetched = await fetchClipUrl();
        if (fetched) {
          clipTitle = clipTitle || fetched.title || clipUrl;
          clipUrl = fetched.url || clipUrl;
          clipText = (fetched.text ?? '').trim();
        }
      }

      if (!clipText && !clipUrl) {
        setClipErr('Enter a web URL or paste article text to print as an annotatable page.');
        return;
      }

      const finalTitle = clipTitle || clipUrl || 'Web Clip';
      const { buildWebClipPdfBytes } = await import('../docs/webClipToPdf');
      const pdfBytes = await buildWebClipPdfBytes({
        title: finalTitle,
        url: clipUrl || undefined,
        text: clipText || `Clipped from ${clipUrl}`,
      });
      const safeBytes = new Uint8Array(pdfBytes.byteLength);
      safeBytes.set(pdfBytes);
      const blobId = `blob_clip_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
      await saveBlobRecord({
        id: blobId,
        name: `${finalTitle.slice(0, 48)}.pdf`,
        mimeType: 'application/pdf',
        bytes: safeBytes.buffer,
        createdAt: Date.now(),
      });

      let targetNbId = selectedNbId || notebookId || activeNotebooks[0]?.id;
      let targetSecId = sectionId;
      if (!targetNbId) {
        const starter = await createNotebookWithStarter('Web Clips');
        targetNbId = starter.notebook.id;
        targetSecId = starter.section.id;
      } else if (!targetSecId || !activeSections.some((s) => s.id === targetSecId && s.notebookId === targetNbId)) {
        const existingSec = activeSections.find((s) => s.notebookId === targetNbId);
        if (existingSec) {
          targetSecId = existingSec.id;
        } else {
          const createdSec = await createSection(targetNbId, 'Web Clips');
          targetSecId = createdSec.id;
        }
      }

      const pg = await createPage(targetNbId, targetSecId, finalTitle, {
        paperTemplate: 'blank',
        printouts: [
          {
            id: `pr_clip_${Date.now().toString(36)}`,
            blobId,
            fileName: `${finalTitle.slice(0, 48)}.pdf`,
            kind: 'pdf',
            x: 32,
            y: 48,
            width: 760,
            extractedText: `${clipUrl ? `Source: ${clipUrl}\n\n` : ''}${clipText}`,
          },
        ],
      });

      setTitle('');
      setUrl('');
      setContent('');
      onClose();
      onCreatedPage(pg.id);
    } catch (err) {
      setClipErr(err instanceof Error ? err.message : 'Failed to create annotatable page.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      data-testid="web-clipper-modal"
      data-modal-backdrop="true"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--sn-backdrop)] p-4 backdrop-blur-md"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="lg-surface-strong w-full max-w-lg rounded-[32px] p-6 text-[var(--sn-ink)]"
      >
        <div className="flex items-center justify-between border-b border-[var(--sn-glass-border)] pb-4">
          <h2 className="sn-serif text-2xl font-medium">Web Clipper</h2>
          <button type="button" onClick={onClose} className="lg-orb h-9 w-9 text-[var(--sn-muted)]">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="mt-4 space-y-3 text-xs">
          {activeNotebooks.length > 0 && (
            <div className="flex items-center justify-between gap-2">
              <span className="text-[var(--sn-muted)]">Save to Notebook</span>
              <select
                aria-label="Target notebook"
                value={selectedNbId}
                onChange={(e) => setSelectedNbId(e.target.value)}
                className="lg-pill max-w-[240px] px-3 py-1.5 text-xs text-[var(--sn-ink)] outline-none"
              >
                {activeNotebooks.map((nb) => (
                  <option key={nb.id} value={nb.id}>
                    {nb.title}
                  </option>
                ))}
              </select>
            </div>
          )}
          <input
            data-testid="clipper-title-input"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Clip title"
            className="lg-input w-full rounded-full px-4 py-2.5"
          />
          <div className="flex items-center gap-2">
            <input
              data-testid="clipper-url-input"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://..."
              className="lg-input min-w-0 flex-1 rounded-full px-4 py-2.5"
            />
            <button
              type="button"
              data-testid="clipper-fetch-btn"
              disabled={!url.trim() || fetchBusy}
              onClick={() => void fetchClipUrl()}
              className="lg-pill shrink-0 px-3.5 py-2.5 font-semibold text-[var(--sn-ink)] disabled:opacity-45"
            >
              {fetchBusy ? 'Fetching…' : 'Fetch Page'}
            </button>
          </div>
          <textarea
            data-testid="clipper-content-input"
            value={content}
            onChange={(e) => setContent(e.target.value)}
            rows={6}
            placeholder="Paste article text or click Fetch Page above to extract readable text..."
            className="lg-input w-full rounded-[22px] p-4"
          />
          {clipErr && (
            <div className="flex items-start gap-2 rounded-[16px] bg-rose-500/10 px-3 py-2 text-rose-500">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{clipErr}</span>
            </div>
          )}
          <button
            type="button"
            data-testid="clipper-save-btn"
            disabled={busy || fetchBusy}
            onClick={() => void handleClip()}
            className="w-full rounded-full bg-[var(--sn-active-bg)] py-2.5 font-semibold text-[var(--sn-active-ink)] disabled:opacity-50"
          >
            {busy ? 'Printing Annotatable Page…' : 'Save as Annotatable Page'}
          </button>
        </div>
      </div>
    </div>
  );
}

export function PasswordLockModal({
  open,
  section,
  isLocked,
  onClose,
}: {
  open: boolean;
  section: NoteSection | null;
  isLocked: boolean;
  onClose: () => void;
}) {
  const { unlockSection, setSectionPassword } = useNotes();
  const [pw, setPw] = useState('');
  const [err, setErr] = useState<string | null>(null);

  if (!open || !section) return null;

  const submit = async () => {
    setErr(null);
    if (isLocked) {
      const ok = await unlockSection(section.id, pw);
      if (!ok) {
        setErr('Incorrect password.');
        return;
      }
      setPw('');
      onClose();
    } else {
      await setSectionPassword(section.id, pw.trim() || null);
      setPw('');
      onClose();
    }
  };

  return (
    <div
      data-modal-backdrop="true"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--sn-backdrop)] p-4 backdrop-blur-md"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="lg-surface-strong w-full max-w-sm rounded-[32px] p-6 text-[var(--sn-ink)]"
      >
        <div className="flex items-center justify-between border-b border-[var(--sn-glass-border)] pb-4">
          <div className="flex items-center gap-2">
            <span className="lg-orb h-8 w-8 text-[var(--sn-accent)]">
              <Lock className="h-4 w-4" />
            </span>
            <h2 className="sn-serif text-xl font-medium">
              {isLocked ? `Unlock "${section.title}"` : `Protect "${section.title}"`}
            </h2>
          </div>
          <button type="button" onClick={onClose} className="lg-orb h-8 w-8 text-[var(--sn-muted)]">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
        <div className="mt-4 space-y-3 text-xs">
          <input
            type="password"
            value={pw}
            onChange={(e) => setPw(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && void submit()}
            placeholder={isLocked ? 'Enter section password' : 'New password (blank removes lock)'}
            className="lg-input w-full rounded-full px-4 py-2.5"
          />
          {err && <p className="text-rose-500">{err}</p>}
          <button
            type="button"
            onClick={() => void submit()}
            className="w-full rounded-full bg-[var(--sn-active-bg)] py-2.5 font-semibold text-[var(--sn-active-ink)]"
          >
            {isLocked ? 'Unlock' : 'Save Password'}
          </button>
        </div>
      </div>
    </div>
  );
}

export function VersionHistoryModal({
  open,
  page,
  onClose,
}: {
  open: boolean;
  page: NotePage;
  onClose: () => void;
}) {
  const { updatePage, restorePageVersion } = useNotes();
  if (!open) return null;

  return (
    <div
      data-modal-backdrop="true"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--sn-backdrop)] p-4 backdrop-blur-md"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="lg-surface-strong w-full max-w-md rounded-[32px] p-6 text-[var(--sn-ink)]"
      >
        <div className="flex items-center justify-between border-b border-[var(--sn-glass-border)] pb-4">
          <h2 className="sn-serif text-2xl font-medium">Version History</h2>
          <button type="button" onClick={onClose} className="lg-orb h-9 w-9 text-[var(--sn-muted)]">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="mt-4 space-y-3 text-xs">
          <button
            type="button"
            onClick={() =>
              void updatePage(page, {
                createVersionLabel: `Snapshot ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`,
              })
            }
            className="w-full rounded-full bg-[var(--sn-accent)] py-2.5 font-semibold text-white"
          >
            Save Snapshot Now
          </button>

          <div className="max-h-60 space-y-2 overflow-y-auto sn-scrollbar-thin">
            {(page.versions ?? []).length === 0 ? (
              <p className="py-6 text-center text-[var(--sn-muted)]">No snapshots yet.</p>
            ) : (
              page.versions.map((v) => (
                <div
                  key={v.id}
                  className="flex items-center justify-between rounded-[20px] bg-[var(--sn-surface-soft)] px-4 py-2.5"
                >
                  <div>
                    <div className="font-medium">{v.label}</div>
                    <div className="text-[11px] text-[var(--sn-muted)]">
                      {new Date(v.createdAt).toLocaleString()} · {v.strokes.length} strokes
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      void restorePageVersion(page.id, v);
                      onClose();
                    }}
                    className="lg-pill px-3 py-1 font-medium hover:bg-[var(--sn-glass-bg-hover)]"
                  >
                    Restore
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export async function storeFileAsBlob(file: File): Promise<{ blobId: string; bytes: ArrayBuffer }> {
  const bytes = await file.arrayBuffer();
  const blobId = `blob_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  await saveBlobRecord({
    id: blobId,
    name: file.name,
    mimeType: file.type || 'application/octet-stream',
    bytes,
    createdAt: Date.now(),
  });
  return { blobId, bytes };
}
