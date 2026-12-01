// Share-or-download flow for the editor's share orb.
//
// - iPad/iPhone/Android: opens the native share sheet with the PDF file.
// - PC and everything else: downloads the PDF.
//
// The PDF takes 0.3-5 s to build, which outlasts iOS's user-activation window, so:
// - The built File is cached (one entry) by page id + updatedAt (+ name). A second share of an
//   unchanged page is synchronous inside the click and always gets the share sheet.
// - prewarm() (from pointerdown) starts the build ~100-300 ms before the click lands.
// - When the activation has expired by the time the file is ready, phase becomes 'ready' and
//   the popover's "Share PDF" button calls shareNow() from a fresh click.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { NotePage } from '../data/types';
import { buildPdfFile, downloadFile } from './pageExportActions';
import {
  canShareFile,
  hasWebShare,
  preferNativeShare,
  shareFileNow,
  type ShareFileResult,
} from './sharePdf';

export type SharePdfPhase = 'idle' | 'preparing' | 'ready' | 'error';

export interface SharePdfState {
  phase: SharePdfPhase;
  file?: File;
  message?: string;
}

/**
 * 'auto' (default): native share sheet on iOS/iPadOS/Android, download elsewhere.
 * 'share': share sheet wherever the Web Share API exists (a desktop "Share…" menu item).
 * 'download': always download.
 */
export type SharePdfMode = 'auto' | 'share' | 'download';

export type SharePdfOutcome = 'shared' | 'cancelled' | 'downloaded';

export interface UseSharePdfOptions {
  /** Called after the share sheet closes or a download starts, e.g. for a "Saved X.pdf" banner. */
  onOutcome?(outcome: SharePdfOutcome, file: File): void;
}

export interface UseSharePdfResult {
  state: SharePdfState;
  /** Call from a click. Shares (or downloads) the pages as one PDF named `name`. */
  share(pages: NotePage[], name: string, mode?: SharePdfMode): void;
  /** Call from pointerdown on the share button: starts building so the click finds it sooner. */
  prewarm(pages: NotePage[], name: string): void;
  /** Second tap: call from a click on the popover's "Share PDF" button. Retries after an error. */
  shareNow(): void;
  /** Downloads the prepared file (or builds it and downloads when ready). */
  download(): void;
  /** Hides the popover and ignores a pending result, but keeps the cache and any build running. */
  dismiss(): void;
  /** Back to idle and releases the cached File and any pending build (page change, unmount). */
  reset(): void;
}

export function sharePdfCacheKey(pages: readonly NotePage[], name: string): string {
  return `${pages.map((p) => `${p.id}:${p.updatedAt}`).join('|')}#${name}`;
}

const IDLE: SharePdfState = { phase: 'idle' };

function describeError(err: unknown): string {
  const msg = err instanceof Error ? err.message : typeof err === 'string' ? err : '';
  return msg.trim() || 'Could not prepare the PDF.';
}

function wantsNativeShare(mode: SharePdfMode): boolean {
  if (mode === 'download') return false;
  if (mode === 'share') return hasWebShare();
  return preferNativeShare();
}

/** False only when the browser reports (navigator.userActivation) that the tap has expired. */
function activationKnownExpired(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = (navigator as Navigator & { userActivation?: { isActive?: boolean } }).userActivation;
  return Boolean(ua && ua.isActive === false);
}

export function useSharePdf(options?: UseSharePdfOptions): UseSharePdfResult {
  const [state, setStateRaw] = useState<SharePdfState>(IDLE);
  const stateRef = useRef<SharePdfState>(IDLE);
  const cacheRef = useRef<{ key: string; file: File } | null>(null);
  const prepRef = useRef<{ key: string; promise: Promise<File> } | null>(null);
  const lastRequestRef = useRef<{ pages: NotePage[]; name: string; mode: SharePdfMode } | null>(
    null,
  );
  // Bumped whenever a pending flow's result should be ignored (new request, dismiss, reset).
  const runRef = useRef(0);
  const mountedRef = useRef(true);
  const optionsRef = useRef(options);
  optionsRef.current = options;

  const setState = useCallback((next: SharePdfState) => {
    stateRef.current = next;
    if (mountedRef.current) setStateRaw(next);
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      runRef.current++;
      cacheRef.current = null;
      prepRef.current = null;
      lastRequestRef.current = null;
    };
  }, []);

  const report = useCallback((outcome: SharePdfOutcome, file: File) => {
    try {
      optionsRef.current?.onOutcome?.(outcome, file);
    } catch {
      // a status-banner callback must never break the share flow
    }
  }, []);

  /** Returns the in-flight build for `key` or starts one; a finished build fills the cache. */
  const ensureFile = useCallback((pages: NotePage[], name: string, key: string): Promise<File> => {
    const prep = prepRef.current;
    if (prep && prep.key === key) return prep.promise;
    const promise: Promise<File> = buildPdfFile(pages, name).then(
      (file) => {
        if (prepRef.current?.promise === promise) {
          prepRef.current = null;
          if (mountedRef.current) cacheRef.current = { key, file };
        }
        return file;
      },
      (err: unknown) => {
        if (prepRef.current?.promise === promise) prepRef.current = null;
        throw err;
      },
    );
    prepRef.current = { key, promise };
    return promise;
  }, []);

  /**
   * Opens the share sheet. shareFileNow runs first and synchronously, so when this is reached
   * synchronously from a click the tap's activation is still there.
   */
  const startShare = useCallback(
    (file: File, run: number) => {
      const pending = shareFileNow(file);
      pending.then(
        (result: ShareFileResult) => {
          if (run !== runRef.current || !mountedRef.current) return;
          if (result === 'needs-tap') {
            setState({ phase: 'ready', file });
            return;
          }
          setState(IDLE);
          report(result, file);
        },
        (err: unknown) => {
          if (run !== runRef.current || !mountedRef.current) return;
          setState({ phase: 'error', file, message: describeError(err) });
        },
      );
    },
    [report, setState],
  );

  const deliverDownload = useCallback(
    (file: File) => {
      runRef.current++;
      downloadFile(file);
      setState(IDLE);
      report('downloaded', file);
    },
    [report, setState],
  );

  const share = useCallback(
    (pages: NotePage[], name: string, mode: SharePdfMode = 'auto') => {
      if (!pages.length) return;
      const key = sharePdfCacheKey(pages, name);
      const native = wantsNativeShare(mode);
      const cached = cacheRef.current?.key === key ? cacheRef.current.file : null;
      lastRequestRef.current = { pages, name, mode };

      if (cached) {
        if (native && canShareFile(cached)) {
          const run = ++runRef.current;
          startShare(cached, run);
          // An open 'preparing'/'error' popover now refers to this file.
          if (stateRef.current.phase !== 'idle') setState({ phase: 'ready', file: cached });
        } else {
          deliverDownload(cached);
        }
        return;
      }

      const run = ++runRef.current;
      setState({ phase: 'preparing' });
      ensureFile(pages, name, key).then(
        (file) => {
          if (run !== runRef.current || !mountedRef.current) return;
          if (!native || !canShareFile(file)) {
            deliverDownload(file);
            return;
          }
          if (activationKnownExpired()) {
            setState({ phase: 'ready', file });
            return;
          }
          // Still (possibly) inside the activation window: try straight away. The 'ready'
          // popover sits behind the sheet and turns idle when the sheet closes; if iOS says the
          // tap expired (NotAllowedError) it stays, offering the second tap.
          startShare(file, run);
          setState({ phase: 'ready', file });
        },
        (err: unknown) => {
          if (run !== runRef.current || !mountedRef.current) return;
          setState({ phase: 'error', message: describeError(err) });
        },
      );
    },
    [deliverDownload, ensureFile, setState, startShare],
  );

  const prewarm = useCallback(
    (pages: NotePage[], name: string) => {
      if (!pages.length) return;
      const key = sharePdfCacheKey(pages, name);
      if (cacheRef.current?.key === key) return;
      // Errors surface when share() awaits the same build; nothing to report here.
      ensureFile(pages, name, key).catch(() => undefined);
    },
    [ensureFile],
  );

  const shareNow = useCallback(() => {
    const file = stateRef.current.file;
    const last = lastRequestRef.current;
    if (file) {
      const mode = last?.mode === 'download' ? 'share' : last?.mode ?? 'auto';
      if (wantsNativeShare(mode) && canShareFile(file)) {
        startShare(file, ++runRef.current);
        return;
      }
      deliverDownload(file);
      return;
    }
    if (last) share(last.pages, last.name, last.mode);
  }, [deliverDownload, share, startShare]);

  const download = useCallback(() => {
    const last = lastRequestRef.current;
    let file = stateRef.current.file;
    if (!file && last && cacheRef.current?.key === sharePdfCacheKey(last.pages, last.name)) {
      file = cacheRef.current.file;
    }
    if (file) {
      deliverDownload(file);
      return;
    }
    if (last) share(last.pages, last.name, 'download');
  }, [deliverDownload, share]);

  const dismiss = useCallback(() => {
    runRef.current++;
    setState(IDLE);
  }, [setState]);

  const reset = useCallback(() => {
    runRef.current++;
    cacheRef.current = null;
    prepRef.current = null;
    lastRequestRef.current = null;
    setState(IDLE);
  }, [setState]);

  return useMemo(
    () => ({ state, share, prewarm, shareNow, download, dismiss, reset }),
    [state, share, prewarm, shareNow, download, dismiss, reset],
  );
}
