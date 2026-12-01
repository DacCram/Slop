// Native share sheet for exported PDFs (iPad/iPhone/Android), with download everywhere else.
//
// iOS rules this module is built around:
// - navigator.share needs (and consumes) transient user activation, so it must be called
//   synchronously inside the click handler: no await, no lazy import, no setTimeout first.
// - Share files only. When `text` (or `title`/`url`) rides along with `files`, iOS Safari shares
//   the text and silently drops the file.
// - A rejected share with NotAllowedError means the activation had already expired (the PDF took
//   too long to build). The caller then offers a second tap, which carries fresh activation.
import { isIosOrIpadOs } from '../canvas/pinchEngine';

export type ShareFileResult = 'shared' | 'cancelled' | 'needs-tap';

type ShareCapableNavigator = Navigator & {
  share?: (data: ShareData) => Promise<void>;
  canShare?: (data: ShareData) => boolean;
};

function shareNavigator(): ShareCapableNavigator | null {
  return typeof navigator === 'undefined' ? null : (navigator as ShareCapableNavigator);
}

/**
 * True when the share button should open the system share sheet rather than download:
 * iPhone, iPad (including iPadOS's desktop-class "Macintosh" UA) and Android, and only when
 * the Web Share API exists. Windows/macOS/Linux browsers download, even where navigator.share
 * exists, because a file in Downloads is what people expect there.
 */
export function preferNativeShare(): boolean {
  const nav = shareNavigator();
  if (!nav || typeof nav.share !== 'function') return false;
  return isIosOrIpadOs() || /Android/i.test(nav.userAgent || '');
}

/**
 * True when the Web Share API exists at all (also on Windows/macOS Chrome, Edge and Safari).
 * Use it to offer an explicit "Share…" action on desktops, where the share orb downloads.
 */
export function hasWebShare(): boolean {
  const nav = shareNavigator();
  return Boolean(nav && typeof nav.share === 'function');
}

/** Whether the browser says it can share this file. Missing or throwing canShare means no. */
export function canShareFile(file: File): boolean {
  const nav = shareNavigator();
  if (!nav || typeof nav.share !== 'function' || typeof nav.canShare !== 'function') return false;
  try {
    return nav.canShare({ files: [file] }) === true;
  } catch {
    return false;
  }
}

function errorName(err: unknown): string {
  if (err && typeof err === 'object' && 'name' in err) {
    const name = (err as { name?: unknown }).name;
    if (typeof name === 'string') return name;
  }
  return '';
}

function mapShareError(err: unknown): ShareFileResult {
  const name = errorName(err);
  if (name === 'AbortError') return 'cancelled';
  if (name === 'NotAllowedError') return 'needs-tap';
  throw err;
}

/**
 * Opens the share sheet for one file. navigator.share is the FIRST statement and runs
 * synchronously (this is deliberately not an async function), so calling this straight from a
 * click handler keeps the tap's user activation.
 *
 * Resolves 'shared' when the user picked a target, 'cancelled' when they dismissed the sheet
 * (AbortError), and 'needs-tap' when the activation was missing or used up (NotAllowedError).
 * Any other error rejects.
 */
export function shareFileNow(file: File): Promise<ShareFileResult> {
  try {
    return Promise.resolve((navigator as ShareCapableNavigator).share!({ files: [file] })).then(
      () => 'shared' as const,
      (err: unknown) => mapShareError(err),
    );
  } catch (err) {
    // Some engines throw synchronously instead of rejecting (or share is missing entirely).
    try {
      return Promise.resolve(mapShareError(err));
    } catch (rethrown) {
      return Promise.reject(rethrown);
    }
  }
}

const ILLEGAL_FILENAME_CHARS = /[\\/:*?"<>|]+/g;
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u001f\u007f]+/g;
const MAX_BASENAME = 120;

/**
 * A file name that is safe on Windows, macOS, iOS Files and Android, keeping the title readable:
 * "Quick Note 20:29" -> "Quick Note 20-29.pdf". Empty titles become "SlopNotes page.pdf".
 */
export function safeFileBaseName(title: string, fallback = 'SlopNotes page'): string {
  let base = (title ?? '')
    .replace(CONTROL_CHARS, ' ')
    .replace(ILLEGAL_FILENAME_CHARS, '-')
    .replace(/\s+/g, ' ')
    .trim();
  if (base.length > MAX_BASENAME) base = base.slice(0, MAX_BASENAME).trim();
  // Trailing dots and spaces are stripped by Windows and confuse some share targets.
  base = base.replace(/[.\s]+$/g, '').replace(/^\.+/, '');
  // A title made only of separators ("***" -> "-") is no name at all.
  return /[^\s.\-]/.test(base) ? base : fallback;
}

/** safeFileBaseName + ".pdf", without doubling an existing ".pdf" suffix. */
export function safePdfName(title: string): string {
  const base = safeFileBaseName((title ?? '').replace(/\.pdf\s*$/i, ''));
  return `${base}.pdf`;
}
