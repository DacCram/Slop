import { useEffect, useState } from 'react';
import { CheckSquare, Copy, Download, Sparkles, X } from 'lucide-react';
import { useNotes } from '../data/NotesContext';
import { readNotesSetting } from '../data/idbStore';
import type { NoteNotebook, NotePage, NoteSection } from '../data/types';
import {
  exportPageTo300DpiPngBlob,
  exportPageToSvgString,
  triggerFileDownload,
} from '../features/exportPage';
import { getStoredGeminiKey } from '../features/ocrAndSearch';
import {
  buildSlopcards30CardPrompt,
  buildTasksImportPayloadFromPage,
  generateDeterministicSlopcardsCsv,
  generateSlopcardsCsvWithGemini,
  pushTasksToSlopcards,
  resolveSlopcardsDeckTarget,
} from '../features/slopcardsBridge';

interface ExportAndSlopcardsModalProps {
  open: boolean;
  initialTab?: 'export' | 'flashcards' | 'tasks';
  page: NotePage;
  notebook?: NoteNotebook | null;
  section?: NoteSection | null;
  onClose: () => void;
}

export function ExportAndSlopcardsModal({
  open,
  initialTab = 'export',
  page,
  notebook,
  section,
  onClose,
}: ExportAndSlopcardsModalProps) {
  const { pages } = useNotes();
  const [tab, setTab] = useState<'export' | 'flashcards' | 'tasks'>(initialTab);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [csvOutput, setCsvOutput] = useState<string>('');

  useEffect(() => {
    setTab(initialTab);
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

  const handleExportPdf = async (wholeNotebook: boolean) => {
    setBusy(true);
    setStatus(null);
    try {
      const targetPages = wholeNotebook
        ? pages.filter((p) => !p.deleted && p.notebookId === page.notebookId)
        : [page];
      const { exportPdfInWorker } = await import('../docs/pdfTaskWorkerClient');
      const bytes = await exportPdfInWorker(targetPages);
      const safeBytes = new Uint8Array(bytes.byteLength);
      safeBytes.set(bytes);
      triggerFileDownload(
        new Blob([safeBytes.buffer], { type: 'application/pdf' }),
        `${(wholeNotebook ? notebook?.title || 'Notebook' : page.title).replace(/[^a-z0-9_-]+/gi, '_')}.pdf`,
      );
      setStatus(
        `Exported ${targetPages.length} page(s) as lossless vector PDF with bookmarks.`,
      );
    } catch (err) {
      setStatus(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleExportPng = async () => {
    setBusy(true);
    setStatus(null);
    try {
      const blob = await exportPageTo300DpiPngBlob(page);
      triggerFileDownload(
        blob,
        `${page.title.replace(/[^a-z0-9_-]+/gi, '_')}_300dpi.png`,
      );
      setStatus('Exported 300 DPI PNG.');
    } catch (err) {
      setStatus(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleExportSvg = () => {
    const svg = exportPageToSvgString(page);
    triggerFileDownload(
      new Blob([svg], { type: 'image/svg+xml' }),
      `${page.title.replace(/[^a-z0-9_-]+/gi, '_')}.svg`,
    );
    setStatus('Exported crisp vector SVG.');
  };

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
    triggerFileDownload(
      new Blob([csv], { type: 'text/csv;charset=utf-8' }),
      `${target.deckName.replace(/[^a-z0-9_-]+/gi, '_')}.csv`,
    );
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
        onClick={(e) => e.stopPropagation()}
        className="lg-surface-strong w-full max-w-xl rounded-[32px] p-6 text-[var(--sn-ink)]"
      >
        <div className="flex items-center justify-between border-b border-[var(--sn-glass-border)] pb-4">
          <div className="flex flex-wrap items-center gap-1.5 rounded-full bg-[var(--sn-surface-soft)] p-1">
            {(['export', 'flashcards', 'tasks'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTab(t)}
                className={`rounded-full px-3.5 py-1.5 text-xs font-medium capitalize transition ${
                  tab === t
                    ? 'bg-[var(--sn-active-bg)] text-[var(--sn-active-ink)]'
                    : 'text-[var(--sn-muted)] hover:text-[var(--sn-ink)]'
                }`}
              >
                {t === 'flashcards' ? 'Notes → SlopCards' : t === 'tasks' ? 'To-Do → Tasks' : 'Export'}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close export modal"
            className="lg-orb h-9 w-9 text-[var(--sn-muted)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 space-y-3 text-xs">
          {tab === 'export' && (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                data-testid="btn-export-page-pdf"
                disabled={busy}
                onClick={() => void handleExportPdf(false)}
                className="inline-flex items-center gap-1.5 rounded-full bg-[var(--sn-active-bg)] px-4 py-2 font-semibold text-[var(--sn-active-ink)]"
              >
                <Download className="h-3.5 w-3.5" /> Export Vector PDF (Lossless &amp; Bookmarks)
              </button>
              <button
                type="button"
                data-testid="btn-export-notebook-pdf"
                disabled={busy}
                onClick={() => void handleExportPdf(true)}
                className="lg-pill inline-flex items-center gap-1.5 px-4 py-2 hover:bg-[var(--sn-glass-bg-hover)]"
              >
                <Download className="h-3.5 w-3.5" /> Export Whole Notebook PDF
              </button>
              <button
                type="button"
                data-testid="btn-export-png-300dpi"
                disabled={busy}
                onClick={() => void handleExportPng()}
                className="lg-pill px-4 py-2 hover:bg-[var(--sn-glass-bg-hover)]"
              >
                PNG (300 DPI)
              </button>
              <button
                type="button"
                data-testid="btn-export-svg"
                onClick={handleExportSvg}
                className="lg-pill px-4 py-2 hover:bg-[var(--sn-glass-bg-hover)]"
              >
                SVG
              </button>
              <button
                type="button"
                data-testid="btn-export-slopcards-csv"
                onClick={handleExportSlopcardsCsv}
                className="inline-flex items-center gap-1.5 rounded-full bg-[var(--sn-accent-soft)] px-4 py-2 font-medium text-[var(--sn-accent)]"
              >
                <Download className="h-3.5 w-3.5" /> SlopCards CSV
              </button>
            </div>
          )}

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
                  disabled={busy}
                  onClick={() => void handleGenerateFlashcards()}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[var(--sn-accent)] px-4 py-2 font-semibold text-white"
                >
                  <Sparkles className="h-3.5 w-3.5" /> Generate 30 Cards via Gemini
                </button>
                <button
                  type="button"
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
                    onClick={() =>
                      triggerFileDownload(
                        new Blob([csvOutput], { type: 'text/csv' }),
                        `${target.deckName.replace(/[^a-z0-9_-]+/gi, '_')}.csv`,
                      )
                    }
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
                  disabled={busy || taskItems.length === 0}
                  onClick={() => void handlePushTasks()}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[var(--sn-accent)] px-4 py-2 font-semibold text-white disabled:opacity-40"
                >
                  <CheckSquare className="h-3.5 w-3.5" /> Send to SlopCards To-Do
                </button>
                <button
                  type="button"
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
            <div className="rounded-[18px] bg-[var(--sn-surface-soft)] px-3.5 py-2 text-[var(--sn-ink)]">
              {status}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
