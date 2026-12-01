import { useEffect, useState } from 'react';
import { CheckSquare, Copy, Download, Sparkles, X } from 'lucide-react';
import { readNotesSetting } from '../data/idbStore';
import type { NoteNotebook, NotePage, NoteSection } from '../data/types';
import { getStoredGeminiKey } from '../features/ocrAndSearch';
import { downloadFile } from '../features/pageExportActions';
import { safeFileBaseName } from '../features/sharePdf';
import {
  buildSlopcards30CardPrompt,
  buildTasksImportPayloadFromPage,
  generateDeterministicSlopcardsCsv,
  generateSlopcardsCsvWithGemini,
  pushTasksToSlopcards,
  resolveSlopcardsDeckTarget,
} from '../features/slopcardsBridge';

type SlopcardsTab = 'flashcards' | 'tasks';

interface ExportAndSlopcardsModalProps {
  open: boolean;
  /**
   * 'export' is accepted only so existing callers keep compiling; the export tab moved to the
   * editor's share orb and More menu (features/pageExportActions), so it opens 'flashcards'.
   */
  initialTab?: 'export' | SlopcardsTab;
  page: NotePage;
  notebook?: NoteNotebook | null;
  section?: NoteSection | null;
  onClose: () => void;
}

function resolveTab(tab: ExportAndSlopcardsModalProps['initialTab']): SlopcardsTab {
  return tab === 'tasks' ? 'tasks' : 'flashcards';
}

function csvFile(csv: string, deckName: string): File {
  return new File([csv], `${safeFileBaseName(deckName, 'SlopCards')}.csv`, {
    type: 'text/csv;charset=utf-8',
  });
}

export function ExportAndSlopcardsModal({
  open,
  initialTab = 'flashcards',
  page,
  notebook,
  section,
  onClose,
}: ExportAndSlopcardsModalProps) {
  const [tab, setTab] = useState<SlopcardsTab>(resolveTab(initialTab));
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [csvOutput, setCsvOutput] = useState<string>('');

  useEffect(() => {
    setTab(resolveTab(initialTab));
  }, [initialTab]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const target = resolveSlopcardsDeckTarget(notebook, section, page);
  const pageTextContent = [
    page.title,
    ...page.textBoxes.map((t) => t.text),
    ...page.tables.flatMap((t) => t.rows.flat()),
    page.ocrText,
    ...page.printouts.map((p) => p.extractedText || ''),
  ]
    .filter(Boolean)
    .join('\n');

  const taskItems = buildTasksImportPayloadFromPage(page, notebook);

  const handleGenerateFlashcards = async () => {
    setBusy(true);
    setStatus(null);
    try {
      const csv = await generateSlopcardsCsvWithGemini({
        target,
        pageTitle: page.title,
        contentText: pageTextContent,
        apiKey: getStoredGeminiKey(),
      });
      setCsvOutput(csv);
      setStatus(`Generated 30-card CSV for SlopCards deck "${target.deckName}".`);
    } catch (err) {
      setStatus(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handlePushTasks = async () => {
    setBusy(true);
    setStatus(null);
    try {
      const token = readNotesSetting('slopnotes.slopcards.tasks_token') ?? '';
      const res = await pushTasksToSlopcards(taskItems, token);
      setStatus(`Pushed to SlopCards Tasks: ${res.created} created, ${res.updated} updated.`);
    } catch (err) {
      setStatus(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleExportSlopcardsCsv = () => {
    const csv = generateDeterministicSlopcardsCsv(target, page);
    setCsvOutput(csv);
    downloadFile(csvFile(csv, target.deckName));
    setStatus(`Exported SlopCards CSV for "${target.deckName}" (zero SRS writes).`);
  };

  return (
    <div
      data-testid="export-slopcards-modal"
      data-modal-backdrop="true"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--sn-backdrop)] p-4 backdrop-blur-md"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="slopcards-modal-title"
        onClick={(e) => e.stopPropagation()}
        className="lg-surface-strong w-full max-w-xl rounded-[32px] p-6 text-[var(--sn-ink)]"
      >
        <div className="flex items-start justify-between gap-3 border-b border-[var(--sn-glass-border)] pb-4">
          <div className="min-w-0">
            <div className="font-mono text-[10px] uppercase tracking-wider text-[var(--sn-subtle)]">
              Study &amp; to-dos
            </div>
            <h2
              id="slopcards-modal-title"
              className="mt-0.5 text-lg font-semibold leading-tight tracking-tight"
            >
              SlopCards
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close SlopCards"
            className="lg-orb h-9 w-9 shrink-0 text-[var(--sn-muted)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div
          role="tablist"
          aria-label="SlopCards actions"
          className="mt-4 inline-flex flex-wrap items-center gap-1.5 rounded-full bg-[var(--sn-surface-soft)] p-1"
        >
          {(['flashcards', 'tasks'] as const).map((t) => (
            <button
              key={t}
              type="button"
              role="tab"
              aria-selected={tab === t}
              data-testid={`slopcards-tab-${t}`}
              onClick={() => setTab(t)}
              className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors duration-150 ease-out ${
                tab === t
                  ? 'bg-[var(--sn-active-bg)] text-[var(--sn-active-ink)]'
                  : 'text-[var(--sn-muted)] hover:text-[var(--sn-ink)]'
              }`}
            >
              {t === 'flashcards' ? 'Notes → SlopCards' : 'To-Do → Tasks'}
            </button>
          ))}
        </div>

        <div className="mt-4 space-y-3 text-xs">
          {tab === 'flashcards' && (
            <div className="space-y-3">
              <p className="text-[var(--sn-muted)]">
                Target SlopCards deck: <strong className="text-[var(--sn-ink)]">{target.deckName}</strong>{' '}
                (creates new cards only; never touches SRS state).
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  data-testid="btn-flashcards-csv-instant"
                  onClick={handleExportSlopcardsCsv}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[var(--sn-active-bg)] px-4 py-2 font-semibold text-[var(--sn-active-ink)]"
                >
                  <Download className="h-3.5 w-3.5" /> Export SlopCards CSV
                </button>
                <button
                  type="button"
                  data-testid="btn-flashcards-gemini"
                  disabled={busy}
                  onClick={() => void handleGenerateFlashcards()}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[var(--sn-accent)] px-4 py-2 font-semibold text-white disabled:opacity-40"
                >
                  <Sparkles className="h-3.5 w-3.5" /> Generate 30 Cards via Gemini
                </button>
                <button
                  type="button"
                  data-testid="btn-flashcards-copy-prompt"
                  onClick={() => {
                    const p = buildSlopcards30CardPrompt({
                      target,
                      pageTitle: page.title,
                      contentText: pageTextContent,
                    });
                    void navigator.clipboard?.writeText(p);
                    setStatus('Copied Gemini 30-card prompt to clipboard.');
                  }}
                  className="lg-pill inline-flex items-center gap-1.5 px-4 py-2 hover:bg-[var(--sn-glass-bg-hover)]"
                >
                  <Copy className="h-3.5 w-3.5" /> Copy Gemini Prompt
                </button>
              </div>
              {csvOutput && (
                <div className="space-y-2">
                  <textarea
                    readOnly
                    value={csvOutput}
                    rows={6}
                    className="lg-input w-full rounded-[20px] p-3 font-mono text-[11px]"
                  />
                  <button
                    type="button"
                    data-testid="btn-flashcards-csv-download"
                    onClick={() => downloadFile(csvFile(csvOutput, target.deckName))}
                    className="rounded-full bg-[var(--sn-active-bg)] px-4 py-1.5 font-semibold text-[var(--sn-active-ink)]"
                  >
                    Download SlopCards CSV
                  </button>
                </div>
              )}
            </div>
          )}

          {tab === 'tasks' && (
            <div className="space-y-3">
              <p className="text-[var(--sn-muted)]">
                Found {taskItems.length} open To-Do item(s) on this page.
              </p>
              {taskItems.length > 0 && (
                <div className="max-h-36 space-y-1.5 overflow-y-auto sn-scrollbar-thin">
                  {taskItems.map((t) => (
                    <div
                      key={t.sourceId}
                      className="rounded-full bg-[var(--sn-surface-soft)] px-4 py-2"
                    >
                      {t.title}
                    </div>
                  ))}
                </div>
              )}
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  data-testid="btn-tasks-push"
                  disabled={busy || taskItems.length === 0}
                  onClick={() => void handlePushTasks()}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[var(--sn-accent)] px-4 py-2 font-semibold text-white disabled:opacity-40"
                >
                  <CheckSquare className="h-3.5 w-3.5" /> Send to SlopCards To-Do
                </button>
                <button
                  type="button"
                  data-testid="btn-tasks-copy-json"
                  onClick={() => {
                    void navigator.clipboard?.writeText(JSON.stringify({ tasks: taskItems }, null, 2));
                    setStatus('Copied /api/tasks/import JSON payload.');
                  }}
                  className="lg-pill px-4 py-2 hover:bg-[var(--sn-glass-bg-hover)]"
                >
                  Copy Import JSON
                </button>
              </div>
            </div>
          )}

          {status && (
            <div
              role="status"
              className="rounded-[18px] bg-[var(--sn-surface-soft)] px-3.5 py-2 text-[var(--sn-ink)]"
            >
              {status}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
