export const NOTES_WORKER_ORIGIN = 'https://slopnotes.recall-flashcards.workers.dev';
export const SLOPCARDS_WORKER_ORIGIN = 'https://recall.recall-flashcards.workers.dev';

export function getNotesApiEndpoint(path: string): string {
  if (typeof window === 'undefined') {
    return `${NOTES_WORKER_ORIGIN}${path}`;
  }
  const envBase = (import.meta as unknown as { env?: Record<string, string> })?.env?.VITE_NOTES_API_BASE_URL;
  if (envBase) {
    return `${envBase.replace(/\/+$/, '')}${path}`;
  }
  if (
    window.location.hostname === 'localhost' ||
    window.location.hostname === '127.0.0.1' ||
    window.location.hostname.includes('workers.dev')
  ) {
    return path;
  }
  return `${NOTES_WORKER_ORIGIN}${path}`;
}

export function getSlopcardsApiEndpoint(path: string): string {
  return `${SLOPCARDS_WORKER_ORIGIN}${path}`;
}
