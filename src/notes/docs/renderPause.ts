/**
 * While the editor is mid-zoom, the page tiles' queued renders hold: none start, and running
 * ones stop between pdf.js slices, so pinch frames are not shared with rasterisation.
 * A watchdog lifts a pause that is never ended.
 */
const PAUSE_MAX_MS = 4000;
let paused = false;
let watchdog: ReturnType<typeof setTimeout> | null = null;
const resumeListeners = new Set<() => void>();

export function areQueuedRendersPaused(): boolean {
  return paused;
}

/** Hold (true) or resume (false) the editor's queued page renders. */
export function setQueuedRendersPaused(next: boolean): void {
  if (watchdog !== null) {
    clearTimeout(watchdog);
    watchdog = null;
  }
  if (next) {
    paused = true;
    watchdog = setTimeout(() => {
      watchdog = null;
      setQueuedRendersPaused(false);
    }, PAUSE_MAX_MS);
    return;
  }
  if (!paused) return;
  paused = false;
  for (const listener of Array.from(resumeListeners)) listener();
}

export function onQueuedRendersResumed(listener: () => void): () => void {
  resumeListeners.add(listener);
  return () => {
    resumeListeners.delete(listener);
  };
}
