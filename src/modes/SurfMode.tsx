import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ExternalLink,
  Loader2,
  Maximize2,
  Minimize2,
  Monitor,
  RotateCw,
} from 'lucide-react';

export const SURF_EMBED_URL = 'https://surfd.net/';
export const SURF_DIRECT_URL = 'https://surfd.net/?map=utopia';
const SURF_LOAD_TIMEOUT_MS = 15000;

export type SurfLoadState = 'loading' | 'ready' | 'error';

export interface SurfModeProps {
  onExit: () => void;
}

/**
 * Returns true for phone / small touch-sized viewports where keyboard + mouse
 * pointer-lock surf cannot be played, while allowing desktop browsers and iPads
 * (768px+ wide) that may have hardware keyboards attached.
 */
export function isTouchSizedViewport(): boolean {
  if (typeof window === 'undefined') return false;
  const width = window.innerWidth;
  const height = window.innerHeight;
  if (width < 768) return true;
  const isCoarsePointer =
    typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
  return isCoarsePointer && height < 500;
}

type FullscreenDocument = Document & {
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void> | void;
};

type FullscreenElement = HTMLDivElement & {
  webkitRequestFullscreen?: () => Promise<void> | void;
};

export function SurfMode({ onExit }: SurfModeProps) {
  const [isTouchSized, setIsTouchSized] = useState<boolean>(() => isTouchSizedViewport());
  const [loadState, setLoadState] = useState<SurfLoadState>(() =>
    typeof navigator !== 'undefined' && navigator.onLine === false ? 'error' : 'loading',
  );
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [isNativeFullscreen, setIsNativeFullscreen] = useState(false);
  const [isFallbackFullscreen, setIsFallbackFullscreen] = useState(false);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const iframeLoadedRef = useRef(false);
  const probeSucceededRef = useRef(false);
  const loadStateRef = useRef<SurfLoadState>(loadState);
  loadStateRef.current = loadState;

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleResize = () => {
      setIsTouchSized(isTouchSizedViewport());
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const doc = document as FullscreenDocument;
    const syncFullscreen = () => {
      const active = Boolean(doc.fullscreenElement || doc.webkitFullscreenElement);
      setIsNativeFullscreen(active);
      if (!active) {
        setIsFallbackFullscreen(false);
      }
    };
    document.addEventListener('fullscreenchange', syncFullscreen);
    document.addEventListener('webkitfullscreenchange', syncFullscreen);
    return () => {
      document.removeEventListener('fullscreenchange', syncFullscreen);
      document.removeEventListener('webkitfullscreenchange', syncFullscreen);
      if (doc.fullscreenElement || doc.webkitFullscreenElement) {
        try {
          const ex = doc.exitFullscreen?.() ?? doc.webkitExitFullscreen?.();
          if (ex && typeof (ex as Promise<void>).catch === 'function') {
            (ex as Promise<void>).catch(() => {});
          }
        } catch {
          // ignore fullscreen cleanup errors
        }
      }
    };
  }, []);

  useEffect(() => {
    if (isTouchSized) return;

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setLoadState('error');
      return;
    }

    let cancelled = false;
    iframeLoadedRef.current = false;
    probeSucceededRef.current = false;
    setLoadState('loading');

    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;

    if (typeof fetch === 'function') {
      fetch(SURF_EMBED_URL, {
        mode: 'no-cors',
        cache: 'no-store',
        signal: controller?.signal,
      })
        .then(() => {
          if (cancelled) return;
          probeSucceededRef.current = true;
          if (iframeLoadedRef.current) {
            setLoadState('ready');
          }
        })
        .catch((err: unknown) => {
          if (cancelled) return;
          if (err && typeof err === 'object' && 'name' in err && err.name === 'AbortError') {
            return;
          }
          setLoadState('error');
        });
    } else {
      probeSucceededRef.current = true;
    }

    const handleOffline = () => {
      if (!cancelled && loadStateRef.current === 'loading') {
        setLoadState('error');
      }
    };

    const timeoutId = window.setTimeout(() => {
      if (!cancelled && loadStateRef.current === 'loading') {
        setLoadState('error');
      }
    }, SURF_LOAD_TIMEOUT_MS);

    window.addEventListener('offline', handleOffline);

    return () => {
      cancelled = true;
      window.clearTimeout(timeoutId);
      window.removeEventListener('offline', handleOffline);
      controller?.abort();
    };
  }, [isTouchSized, loadAttempt]);

  const handleIframeLoad = useCallback(() => {
    iframeLoadedRef.current = true;
    if (probeSucceededRef.current || typeof fetch !== 'function') {
      setLoadState((prev) => (prev === 'error' ? 'error' : 'ready'));
    }
  }, []);

  const handleIframeError = useCallback(() => {
    setLoadState('error');
  }, []);

  const handleRetry = useCallback(() => {
    setLoadAttempt((n) => n + 1);
  }, []);

  const handleToggleFullscreen = useCallback(() => {
    if (typeof document === 'undefined') return;
    const doc = document as FullscreenDocument;
    const nativeActive = Boolean(doc.fullscreenElement || doc.webkitFullscreenElement);

    if (nativeActive) {
      try {
        const ex = doc.exitFullscreen?.() ?? doc.webkitExitFullscreen?.();
        if (ex && typeof (ex as Promise<void>).catch === 'function') {
          (ex as Promise<void>).catch(() => {});
        }
      } catch {
        // ignore exit errors
      }
      setIsFallbackFullscreen(false);
      return;
    }

    if (isFallbackFullscreen) {
      setIsFallbackFullscreen(false);
      return;
    }

    // Installed home-screen apps on iPad ignore element fullscreen: go edge-to-edge directly.
    const standalone =
      (typeof window.matchMedia === 'function' &&
        (window.matchMedia('(display-mode: standalone)').matches ||
          window.matchMedia('(display-mode: fullscreen)').matches)) ||
      Boolean((navigator as Navigator & { standalone?: boolean }).standalone);
    const stage = stageRef.current as FullscreenElement | null;
    if (!standalone && stage && (stage.requestFullscreen || stage.webkitRequestFullscreen)) {
      // iPad Safari's webkitRequestFullscreen returns nothing and can silently refuse,
      // so confirm shortly after and fall back to CSS fullscreen if it did not take.
      const verify = () =>
        window.setTimeout(() => {
          if (!doc.fullscreenElement && !doc.webkitFullscreenElement) setIsFallbackFullscreen(true);
        }, 450);
      try {
        const req = stage.requestFullscreen?.() ?? stage.webkitRequestFullscreen?.();
        if (req && typeof (req as Promise<void>).then === 'function') {
          (req as Promise<void>).then(verify, () => setIsFallbackFullscreen(true));
        } else {
          verify();
        }
        return;
      } catch {
        setIsFallbackFullscreen(true);
        return;
      }
    }

    setIsFallbackFullscreen(true);
  }, [isFallbackFullscreen]);

  const isFullscreen = isNativeFullscreen || isFallbackFullscreen;

  return (
    <div
      data-testid="surf-mode-root"
      className="w-full h-full min-h-0 flex flex-col bg-[var(--bg-base)] text-[var(--text-primary)]"
    >
      {/* Top chrome bar */}
      <header className="shrink-0 flex items-center justify-between gap-2 px-3 sm:px-4 py-2 border-b border-[var(--border-subtle)] bg-[var(--surface-card)]">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            data-testid="surf-back-to-study"
            aria-label="Back to Study"
            onClick={onExit}
            className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--surface-elevated)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-subtle)] transition duration-150 cursor-pointer shrink-0"
          >
            <ArrowLeft className="h-3.5 w-3.5 shrink-0" />
            <span>Back to Study</span>
          </button>

          <div className="flex items-center gap-2 min-w-0">
            <span className="text-sm font-bold tracking-tight text-[var(--text-primary)] truncate">
              Surf
            </span>
            <span className="hidden sm:inline-flex items-center rounded-md border border-[var(--border-subtle)] bg-[var(--surface-subtle)] px-1.5 py-0.5 text-[10px] font-mono uppercase tracking-wider text-[var(--text-secondary)]">
              surfd.net
            </span>
          </div>
        </div>

        {!isTouchSized && (
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              data-testid="surf-reload-btn"
              onClick={handleRetry}
              aria-label="Reload Surf"
              title="Reload Surf"
              className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--surface-elevated)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-subtle)] transition duration-150 cursor-pointer"
            >
              <RotateCw className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden sm:inline">Reload</span>
            </button>

            <button
              type="button"
              data-testid="surf-fullscreen-btn"
              onClick={handleToggleFullscreen}
              aria-label={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
              title={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
              className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--surface-elevated)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-subtle)] transition duration-150 cursor-pointer"
            >
              {isFullscreen ? (
                <Minimize2 className="h-3.5 w-3.5 shrink-0" />
              ) : (
                <Maximize2 className="h-3.5 w-3.5 shrink-0" />
              )}
              <span className="hidden sm:inline">{isFullscreen ? 'Exit' : 'Fullscreen'}</span>
            </button>
          </div>
        )}
      </header>

      {/* Main game stage */}
      <div
        ref={stageRef}
        className={
          isFallbackFullscreen
            ? 'fixed inset-0 z-[100] flex-1 flex flex-col bg-[var(--bg-base)]'
            : 'relative flex-1 min-h-0 w-full flex flex-col bg-[var(--bg-base)]'
        }
      >
        {isFallbackFullscreen && (
          <button
            type="button"
            onClick={handleToggleFullscreen}
            aria-label="Exit fullscreen"
            className="absolute top-3 right-3 z-30 inline-flex items-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--surface-card)] px-2.5 py-1.5 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-elevated)] transition duration-150 cursor-pointer"
          >
            <Minimize2 className="h-3.5 w-3.5" />
            <span>Exit Fullscreen</span>
          </button>
        )}

        {isTouchSized ? (
          <div
            data-testid="surf-desktop-only"
            className="flex-1 flex items-center justify-center p-6 bg-[var(--bg-base)]"
          >
            <div className="w-full max-w-md rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-6 text-center space-y-4">
              <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--surface-subtle)] text-[var(--text-primary)]">
                <Monitor className="h-5 w-5" />
              </div>
              <div className="space-y-1.5">
                <p className="text-[11px] font-mono uppercase tracking-wider text-[var(--text-secondary)]">
                  Desktop Only
                </p>
                <h2 className="text-lg font-bold tracking-tight text-[var(--text-primary)]">
                  Keyboard &amp; Mouse Required
                </h2>
                <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                  Surf uses mouse pointer lock and keyboard controls, so it does not run on phone touch screens. Open SlopCards on a desktop browser or an iPad with a keyboard to play.
                </p>
              </div>
              <button
                type="button"
                onClick={onExit}
                className="w-full rounded-md bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-[var(--accent-foreground)] hover:opacity-90 transition duration-150 cursor-pointer"
              >
                Back to Study
              </button>
            </div>
          </div>
        ) : (
          <>
            {loadState !== 'error' && (
              <iframe
                key={loadAttempt}
                data-testid="surf-iframe"
                src={SURF_EMBED_URL}
                title="Surf"
                allow="pointer-lock; fullscreen"
                allowFullScreen
                onLoad={handleIframeLoad}
                onError={handleIframeError}
                className="w-full h-full flex-1 border-0 block"
              />
            )}

            {loadState === 'loading' && (
              <div
                data-testid="surf-loading"
                role="status"
                aria-live="polite"
                className="absolute inset-0 z-10 flex flex-col items-center justify-center p-6 bg-[var(--bg-base)]"
              >
                <div className="w-full max-w-sm rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-6 text-center space-y-3">
                  <Loader2 className="h-6 w-6 animate-spin mx-auto text-[var(--text-primary)]" />
                  <div className="space-y-1">
                    <p className="text-sm font-semibold text-[var(--text-primary)]">
                      Loading Surf...
                    </p>
                    <p className="text-xs font-mono text-[var(--text-secondary)]">
                      Connecting to surfd.net
                    </p>
                  </div>
                </div>
              </div>
            )}

            {loadState === 'error' && (
              <div
                data-testid="surf-error"
                role="alert"
                className="absolute inset-0 z-20 flex flex-col items-center justify-center p-6 bg-[var(--bg-base)]"
              >
                <div className="w-full max-w-md rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-6 text-center space-y-4">
                  <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--surface-subtle)] text-[var(--text-primary)]">
                    <AlertTriangle className="h-5 w-5" />
                  </div>
                  <div className="space-y-1.5">
                    <p className="text-[11px] font-mono uppercase tracking-wider text-[var(--text-secondary)]">
                      Connection Unavailable
                    </p>
                    <h2 className="text-lg font-bold tracking-tight text-[var(--text-primary)]">
                      Surf could not be reached
                    </h2>
                    <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                      Could not load surfd.net right now. Check your internet connection or open the game directly in a new tab.
                    </p>
                  </div>
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-2 pt-1">
                    <a
                      data-testid="surf-direct-link"
                      href={SURF_DIRECT_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center justify-center gap-1.5 rounded-md bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-[var(--accent-foreground)] hover:opacity-90 transition duration-150"
                    >
                      <span>Open surfd.net</span>
                      <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                    </a>
                    <button
                      type="button"
                      data-testid="surf-retry-btn"
                      onClick={handleRetry}
                      className="inline-flex items-center justify-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--surface-elevated)] px-4 py-2 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-subtle)] transition duration-150 cursor-pointer"
                    >
                      <RotateCw className="h-3.5 w-3.5 shrink-0" />
                      <span>Try again</span>
                    </button>
                  </div>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
