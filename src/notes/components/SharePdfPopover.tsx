// Status popover for the editor's share orb: Preparing -> Ready (second tap) -> Error.
// The parent positions it (className, e.g. "absolute right-0 top-12") and renders it as a
// SIBLING of the orb capsule, never inside an .lg-pill: a backdrop-filter ancestor would trap
// this surface's own blur.
import { Download, Ellipsis, FileText, RotateCw, Share, TriangleAlert, X } from 'lucide-react';
import type { SharePdfState } from '../features/useSharePdf';

export interface SharePdfPopoverProps {
  state: SharePdfState;
  /** Must call useSharePdf().shareNow() synchronously (it opens the share sheet). */
  onShareNow(): void;
  onDownload(): void;
  onCancel(): void;
  onMoreOptions?(): void;
  className?: string;
}

/** "820 KB", "4.9 MB". */
export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '';
  if (bytes < 1000) return `${bytes} B`;
  if (bytes < 1000 * 1000) return `${Math.max(1, Math.round(bytes / 1000))} KB`;
  const tenthsOfMb = Math.round(bytes / 100_000);
  return tenthsOfMb < 100 ? `${(tenthsOfMb / 10).toFixed(1)} MB` : `${Math.round(bytes / 1e6)} MB`;
}

const microLabel =
  'font-mono text-[10px] uppercase tracking-wider text-[var(--sn-subtle)]';
const secondaryBtn =
  'inline-flex min-h-[34px] items-center justify-center gap-1.5 rounded-full bg-[var(--sn-surface-soft)] px-3 py-1.5 font-medium text-[var(--sn-ink)] transition-colors duration-150 ease-out hover:bg-[var(--sn-surface-soft-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sn-accent)]';
const closeBtn =
  'inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[var(--sn-muted)] transition-colors duration-150 ease-out hover:bg-[var(--sn-surface-soft)] hover:text-[var(--sn-ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sn-accent)]';

export function SharePdfPopover({
  state,
  onShareNow,
  onDownload,
  onCancel,
  onMoreOptions,
  className,
}: SharePdfPopoverProps) {
  if (state.phase === 'idle') return null;

  const file = state.file;

  return (
    <div
      data-testid="editor-share-popover"
      data-phase={state.phase}
      data-popover-root="true"
      data-no-canvas-touch="true"
      role="dialog"
      aria-live="polite"
      aria-label="Share PDF"
      className={`lg-surface-strong z-50 w-72 rounded-[26px] p-3 text-xs text-[var(--sn-ink)] ${className ?? ''}`}
    >
      {state.phase === 'preparing' && (
        <div className="flex items-center gap-3 px-1 py-0.5">
          <span
            aria-hidden="true"
            className="h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-[var(--sn-glass-border-strong)] border-t-[var(--sn-accent)] motion-reduce:animate-none"
          />
          <div className="min-w-0 flex-1">
            <div className="text-[13px] font-medium leading-tight">Preparing PDF…</div>
            <div className="mt-0.5 text-[11px] leading-snug text-[var(--sn-muted)]">
              Vector pages, ink and bookmarks
            </div>
          </div>
          <button
            type="button"
            data-testid="btn-share-pdf-cancel"
            onClick={onCancel}
            className="shrink-0 rounded-full px-2.5 py-1.5 font-medium text-[var(--sn-muted)] transition-colors duration-150 ease-out hover:bg-[var(--sn-surface-soft)] hover:text-[var(--sn-ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sn-accent)]"
          >
            Cancel
          </button>
        </div>
      )}

      {state.phase === 'ready' && (
        <div className="space-y-2.5">
          <div className="flex items-center justify-between px-1">
            <span className={microLabel}>PDF ready</span>
            <button
              type="button"
              data-testid="btn-share-pdf-close"
              onClick={onCancel}
              aria-label="Close"
              className={closeBtn}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          {file && (
            <div className="flex items-center gap-2.5 rounded-[18px] border border-[var(--sn-glass-border)] px-2 py-2">
              <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[12px] bg-[var(--sn-accent-soft)] text-[var(--sn-accent)]">
                <FileText className="h-4 w-4" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="truncate text-[13px] font-medium leading-tight" title={file.name}>
                  {file.name}
                </div>
                <div className="sn-tabular mt-0.5 font-mono text-[10px] text-[var(--sn-subtle)]">
                  {formatFileSize(file.size)} · PDF
                </div>
              </div>
            </div>
          )}

          <button
            type="button"
            data-testid="btn-share-pdf-now"
            onClick={onShareNow}
            className="sn-btn-primary flex w-full items-center justify-center gap-1.5 py-2 text-xs"
          >
            <Share className="h-3.5 w-3.5" /> Share PDF
          </button>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              data-testid="btn-share-pdf-download"
              onClick={onDownload}
              className={`${secondaryBtn} ${onMoreOptions ? '' : 'w-full'}`}
            >
              <Download className="h-3.5 w-3.5 text-[var(--sn-muted)]" /> Download
            </button>
            {onMoreOptions && (
              <button
                type="button"
                data-testid="btn-share-pdf-more"
                onClick={onMoreOptions}
                className="ml-auto inline-flex min-h-[34px] items-center gap-1 rounded-full px-2.5 py-1.5 font-medium text-[var(--sn-muted)] transition-colors duration-150 ease-out hover:bg-[var(--sn-surface-soft)] hover:text-[var(--sn-ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sn-accent)]"
              >
                <Ellipsis className="h-3.5 w-3.5" /> More export options
              </button>
            )}
          </div>
        </div>
      )}

      {state.phase === 'error' && (
        <div className="space-y-2.5">
          <div className="flex items-start gap-2.5 px-1">
            <span className="mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-rose-500/10 text-rose-600 dark:text-rose-400">
              <TriangleAlert className="h-3.5 w-3.5" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="text-[13px] font-medium leading-tight">Couldn&rsquo;t share the PDF</div>
              {state.message && (
                <div
                  data-testid="share-pdf-error-message"
                  className="mt-0.5 line-clamp-3 break-words text-[11px] leading-snug text-[var(--sn-muted)]"
                >
                  {state.message}
                </div>
              )}
            </div>
            <button
              type="button"
              data-testid="btn-share-pdf-close"
              onClick={onCancel}
              aria-label="Close"
              className={closeBtn}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className={`grid gap-1.5 ${file ? 'grid-cols-2' : 'grid-cols-1'}`}>
            <button
              type="button"
              data-testid="btn-share-pdf-retry"
              onClick={onShareNow}
              className="sn-btn-primary flex items-center justify-center gap-1.5 py-2 text-xs"
            >
              <RotateCw className="h-3.5 w-3.5" /> Retry
            </button>
            {file && (
              <button
                type="button"
                data-testid="btn-share-pdf-download"
                onClick={onDownload}
                className={secondaryBtn}
              >
                <Download className="h-3.5 w-3.5 text-[var(--sn-muted)]" /> Download
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
