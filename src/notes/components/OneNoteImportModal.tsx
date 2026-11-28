import { useState } from 'react';
import { AlertCircle, CheckCircle2, FileUp, X } from 'lucide-react';
import { useNotes } from '../data/NotesContext';
import type { NoteNotebook } from '../data/types';
import {
  parseOnepkgBackup,
  type ParsedOneNoteExport,
  type ParsedOnepkgArchive,
} from '../import/onenoteImporter';
import { analyzeOneNotePdfInWorker } from '../docs/pdfTaskWorkerClient';

interface OneNoteImportModalProps {
  open: boolean;
  onClose: () => void;
  onOpenImportedPage: (pageId: string) => void;
}

export function OneNoteImportModal({
  open,
  onClose,
  onOpenImportedPage,
}: OneNoteImportModalProps) {
  const { importOneNoteSections } = useNotes();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [parsed, setParsed] = useState<ParsedOneNoteExport | null>(null);
  const [pdfBytes, setPdfBytes] = useState<ArrayBuffer | null>(null);
  const [pdfName, setPdfName] = useState('');
  const [trialNotebook, setTrialNotebook] = useState<NoteNotebook | null>(null);
  const [trialBlobId, setTrialBlobId] = useState<string | null>(null);
  const [importedSections, setImportedSections] = useState<string[]>([]);
  const [onepkgInfo, setOnepkgInfo] = useState<ParsedOnepkgArchive | null>(null);
  const [firstTrialPageId, setFirstTrialPageId] = useState<string | null>(null);

  if (!open) return null;

  const handleFile = async (file: File) => {
    setBusy(true);
    setError(null);
    setTrialNotebook(null);
    setTrialBlobId(null);
    setImportedSections([]);
    setFirstTrialPageId(null);
    try {
      const buf = await file.arrayBuffer();
      if (file.name.toLowerCase().endsWith('.onepkg')) {
        const pkg = await parseOnepkgBackup(buf, file.name);
        setOnepkgInfo(pkg);
        setParsed(null);
      } else if (file.name.toLowerCase().endsWith('.pdf')) {
        const res = await analyzeOneNotePdfInWorker(buf, file.name);
        setParsed(res);
        setPdfBytes(buf);
        setPdfName(file.name);
        setOnepkgInfo(null);
      } else {
        throw new Error('Select a OneNote PDF export (.pdf) or backup archive (.onepkg).');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleTrialFirstSection = async () => {
    if (!parsed || !pdfBytes || parsed.sections.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      const firstSec = parsed.sections[0].name;
      const res = await importOneNoteSections({
        parsed,
        sectionNames: [firstSec],
        pdfBytes,
        pdfFileName: pdfName,
      });
      setTrialNotebook(res.notebook);
      setTrialBlobId(res.blobId);
      setImportedSections([firstSec]);
      setFirstTrialPageId(res.pages[0]?.id ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleImportRemaining = async () => {
    if (!parsed || !pdfBytes) return;
    const remaining = parsed.sections
      .map((s) => s.name)
      .filter((name) => !importedSections.includes(name));
    if (remaining.length === 0) return;

    setBusy(true);
    setError(null);
    try {
      const res = await importOneNoteSections({
        parsed,
        sectionNames: remaining,
        pdfBytes,
        pdfFileName: pdfName,
        existingNotebook: trialNotebook ?? undefined,
        existingBlobId: trialBlobId ?? undefined,
      });
      setImportedSections([...importedSections, ...remaining]);
      if (!firstTrialPageId && res.pages[0]) {
        setFirstTrialPageId(res.pages[0].id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      data-testid="onenote-import-modal"
      data-modal-backdrop="true"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--sn-backdrop)] p-4 backdrop-blur-md"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="lg-surface-strong w-full max-w-2xl rounded-[32px] p-6 text-[var(--sn-ink)]"
      >
        <div className="flex items-center justify-between border-b border-[var(--sn-glass-border)] pb-4">
          <div>
            <h2 className="sn-serif text-2xl font-medium">Import from OneNote</h2>
            <p className="text-xs text-[var(--sn-muted)]">
              Reads OneNote PDF exports (File &gt; Export &gt; Notebook &gt; PDF) or .onepkg archives
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close import modal"
            className="lg-orb h-9 w-9 text-[var(--sn-muted)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 space-y-4">
          <label className="flex cursor-pointer flex-col items-center justify-center rounded-[24px] border border-dashed border-[var(--sn-glass-border-strong)] bg-[var(--sn-surface-soft)] px-4 py-7 text-center transition hover:border-[var(--sn-accent)]">
            <span className="lg-orb mb-2.5 h-11 w-11 text-[var(--sn-accent)]">
              <FileUp className="h-5 w-5" />
            </span>
            <span className="text-sm font-medium">
              {busy ? 'Analyzing export...' : 'Choose OneNote .pdf export or .onepkg archive'}
            </span>
            <span className="mt-1 text-xs text-[var(--sn-muted)]">
              Trial-imports 1 section first so you can verify structure and flattened ink
            </span>
            <input
              type="file"
              accept=".pdf,.onepkg"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handleFile(f);
              }}
            />
          </label>

          {error && (
            <div className="flex items-center gap-2 rounded-[20px] border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-500">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {onepkgInfo && (
            <div className="rounded-[22px] bg-[var(--sn-surface-soft)] p-4 text-xs">
              <p className="font-semibold">
                Backup Archive Verified: {onepkgInfo.fileName}
              </p>
              <p className="mt-1 text-[var(--sn-muted)]">
                {onepkgInfo.totalFiles} files inside ({onepkgInfo.oneSectionFiles.length} .one section files:{' '}
                {onepkgInfo.oneSectionFiles.join(', ') || 'none'}). Export as PDF from OneNote Desktop to reconstruct annotatable pages.
              </p>
            </div>
          )}

          {parsed && (
            <div className="space-y-3 rounded-[24px] bg-[var(--sn-surface-soft)] p-4">
              <div className="flex items-center justify-between">
                <div>
                  <div className="sn-serif text-base font-medium">{parsed.notebookTitle}</div>
                  <div className="text-xs text-[var(--sn-muted)]">
                    {parsed.sections.length} sections · {parsed.totalPdfPages} PDF pages
                  </div>
                </div>
                {importedSections.length > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-3 py-1 text-xs font-medium text-emerald-600 dark:text-emerald-300">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    {importedSections.length}/{parsed.sections.length} sections imported
                  </span>
                )}
              </div>

              <div className="max-h-40 space-y-1.5 overflow-y-auto sn-scrollbar-thin">
                {parsed.sections.map((sec) => {
                  const done = importedSections.includes(sec.name);
                  return (
                    <div
                      key={sec.name}
                      className="flex items-center justify-between rounded-full bg-[var(--sn-glass-strong)] px-4 py-2 text-xs"
                    >
                      <span className="font-medium">{sec.name}</span>
                      <span className="text-[var(--sn-muted)]">
                        {sec.pages.length} pages {done ? '· Imported' : ''}
                      </span>
                    </div>
                  );
                })}
              </div>

              <p className="rounded-[16px] bg-[var(--sn-glass-bg)] px-3.5 py-2 text-[11px] text-[var(--sn-muted)]">
                {parsed.limitationsNote}
              </p>

              <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                {importedSections.length === 0 ? (
                  <button
                    type="button"
                    data-testid="btn-trial-import"
                    disabled={busy}
                    onClick={() => void handleTrialFirstSection()}
                    className="rounded-full bg-[var(--sn-accent)] px-5 py-2 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-40"
                  >
                    Trial Import First Section
                  </button>
                ) : (
                  <>
                    {firstTrialPageId && (
                      <button
                        type="button"
                        data-testid="btn-view-trial-page"
                        onClick={() => {
                          onClose();
                          onOpenImportedPage(firstTrialPageId);
                        }}
                        className="lg-pill px-4 py-2 text-xs font-medium"
                      >
                        Inspect Trial Page
                      </button>
                    )}
                    {importedSections.length < parsed.sections.length && (
                      <button
                        type="button"
                        data-testid="btn-import-remaining"
                        disabled={busy}
                        onClick={() => void handleImportRemaining()}
                        className="rounded-full bg-[var(--sn-active-bg)] px-5 py-2 text-xs font-semibold text-[var(--sn-active-ink)] hover:opacity-90 disabled:opacity-40"
                      >
                        Import Remaining Sections
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
