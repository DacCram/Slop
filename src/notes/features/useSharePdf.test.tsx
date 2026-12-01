// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SharePdfPopover, formatFileSize } from '../components/SharePdfPopover';
import type { NotePage } from '../data/types';
import { buildPdfFile, downloadFile } from './pageExportActions';
import { useSharePdf, type SharePdfOutcome, type UseSharePdfResult } from './useSharePdf';

vi.mock('./pageExportActions', () => ({
  buildPdfFile: vi.fn(),
  downloadFile: vi.fn(),
}));

const buildMock = vi.mocked(buildPdfFile);
const downloadMock = vi.mocked(downloadFile);

const UA_IPAD =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15';
const UA_WINDOWS =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function makePage(overrides?: Partial<NotePage>): NotePage {
  return {
    id: 'pg_share',
    notebookId: 'nb_1',
    sectionId: 'sec_1',
    title: 'Quick Note 20:29',
    order: 0,
    paperTemplate: 'lined',
    paperSize: 'continuous',
    paperOrientation: 'portrait',
    strokes: [],
    textBoxes: [],
    tables: [],
    images: [],
    printouts: [],
    tags: [],
    audioClips: [],
    ocrText: '',
    versions: [],
    createdAt: 1,
    updatedAt: '0000000001000-0001-a',
    updatedWallMs: 1,
    ...overrides,
  };
}

function pdfFile(name: string, size = 2048): File {
  return new File([new Uint8Array(size)], name, { type: 'application/pdf' });
}

interface Deferred<T> {
  promise: Promise<T>;
  resolve(v: T): void;
  reject(e: unknown): void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function domError(name: string): Error {
  const err = new Error(name);
  err.name = name;
  return err;
}

type ShareFn = (data: ShareData) => Promise<void>;

function stubDevice(kind: 'ipad' | 'windows', share?: ShareFn, extra?: Record<string, unknown>) {
  vi.stubGlobal('navigator', {
    userAgent: kind === 'ipad' ? UA_IPAD : UA_WINDOWS,
    platform: kind === 'ipad' ? 'MacIntel' : 'Win32',
    maxTouchPoints: kind === 'ipad' ? 5 : 0,
    ...(share ? { share, canShare: () => true } : {}),
    ...extra,
  });
}

async function flush() {
  await act(async () => {
    for (let i = 0; i < 5; i++) await Promise.resolve();
  });
}

describe('useSharePdf + SharePdfPopover', () => {
  let host: HTMLDivElement;
  let root: Root;
  let api: UseSharePdfResult;
  let outcomes: Array<[SharePdfOutcome, string]>;
  let moreClicks: number;

  function Harness() {
    api = useSharePdf({ onOutcome: (o, f) => outcomes.push([o, f.name]) });
    return (
      <div>
        <span data-testid="phase">{api.state.phase}</span>
        <SharePdfPopover
          state={api.state}
          onShareNow={api.shareNow}
          onDownload={api.download}
          onCancel={api.dismiss}
          onMoreOptions={() => {
            moreClicks++;
          }}
          className="absolute right-0 top-12"
        />
      </div>
    );
  }

  const q = (testId: string) => host.querySelector(`[data-testid="${testId}"]`) as HTMLElement | null;
  const phase = () => q('phase')?.textContent;

  beforeEach(() => {
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
    buildMock.mockReset();
    downloadMock.mockReset();
    outcomes = [];
    moreClicks = 0;
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    act(() => root.render(<Harness />));
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  });

  it('iPad: shows Preparing, then shares; an expired tap falls back to a second-tap "Share PDF" button', async () => {
    const share = vi.fn<ShareFn>();
    share.mockRejectedValueOnce(domError('NotAllowedError')).mockResolvedValueOnce(undefined);
    stubDevice('ipad', share);
    const build = deferred<File>();
    buildMock.mockReturnValueOnce(build.promise);
    const page = makePage();

    act(() => api.share([page], 'Quick Note 20-29.pdf'));
    expect(phase()).toBe('preparing');
    expect(q('editor-share-popover')?.getAttribute('role')).toBe('dialog');
    expect(q('editor-share-popover')?.getAttribute('aria-live')).toBe('polite');
    expect(host.textContent).toContain('Preparing PDF…');
    expect(q('btn-share-pdf-cancel')).not.toBeNull();
    expect(buildMock).toHaveBeenCalledWith([page], 'Quick Note 20-29.pdf');

    await act(async () => build.resolve(pdfFile('Quick Note 20-29.pdf', 4_850_000)));
    await flush();
    // First attempt (no userActivation API in this browser) was rejected: iOS wants a fresh tap.
    expect(share).toHaveBeenCalledTimes(1);
    expect(phase()).toBe('ready');
    expect(host.textContent).toContain('Quick Note 20-29.pdf');
    expect(host.textContent).toContain('4.9 MB');

    // The second tap shares synchronously inside the click handler.
    act(() => {
      q('btn-share-pdf-now')!.click();
      expect(share).toHaveBeenCalledTimes(2);
    });
    expect(share.mock.calls[1][0]).toEqual({ files: [expect.any(File)] });
    await flush();
    expect(phase()).toBe('idle');
    expect(q('editor-share-popover')).toBeNull();
    expect(outcomes).toEqual([['shared', 'Quick Note 20-29.pdf']]);
    expect(downloadMock).not.toHaveBeenCalled();
  });

  it('iPad: goes straight to "ready" without calling share when userActivation says the tap expired', async () => {
    const share = vi.fn<ShareFn>().mockResolvedValue(undefined);
    stubDevice('ipad', share, { userActivation: { isActive: false, hasBeenActive: true } });
    buildMock.mockResolvedValueOnce(pdfFile('Notes.pdf'));

    act(() => api.share([makePage()], 'Notes.pdf'));
    await flush();
    expect(phase()).toBe('ready');
    expect(share).not.toHaveBeenCalled();
    expect(q('btn-share-pdf-now')).not.toBeNull();
  });

  it('iPad: when the tap is still active after building, shares immediately', async () => {
    const share = vi.fn<ShareFn>().mockResolvedValue(undefined);
    stubDevice('ipad', share, { userActivation: { isActive: true, hasBeenActive: true } });
    buildMock.mockResolvedValueOnce(pdfFile('Notes.pdf'));

    act(() => api.share([makePage()], 'Notes.pdf'));
    await flush();
    expect(share).toHaveBeenCalledTimes(1);
    expect(phase()).toBe('idle');
    expect(outcomes).toEqual([['shared', 'Notes.pdf']]);
  });

  it('caches the File by page id + updatedAt: a repeat share is synchronous and does not rebuild', async () => {
    const share = vi.fn<ShareFn>().mockResolvedValue(undefined);
    stubDevice('ipad', share, { userActivation: { isActive: true } });
    buildMock.mockResolvedValue(pdfFile('Notes.pdf'));
    const page = makePage();

    act(() => api.share([page], 'Notes.pdf'));
    await flush();
    expect(buildMock).toHaveBeenCalledTimes(1);
    expect(share).toHaveBeenCalledTimes(1);

    act(() => {
      api.share([{ ...page }], 'Notes.pdf');
      // navigator.share ran inside share() itself, with no await in between.
      expect(share).toHaveBeenCalledTimes(2);
    });
    expect(phase()).toBe('idle');
    expect(buildMock).toHaveBeenCalledTimes(1);
    await flush();
    expect(outcomes.map((o) => o[0])).toEqual(['shared', 'shared']);

    // An edit bumps updatedAt, so the next share builds a fresh PDF.
    act(() => api.share([{ ...page, updatedAt: '0000000002000-0001-a' }], 'Notes.pdf'));
    expect(phase()).toBe('preparing');
    expect(buildMock).toHaveBeenCalledTimes(2);
    await flush();
  });

  it('prewarm on pointerdown starts the build once; the click reuses it', async () => {
    const share = vi.fn<ShareFn>().mockResolvedValue(undefined);
    stubDevice('ipad', share, { userActivation: { isActive: true } });
    const build = deferred<File>();
    buildMock.mockReturnValueOnce(build.promise);
    const page = makePage();

    act(() => api.prewarm([page], 'Notes.pdf'));
    expect(buildMock).toHaveBeenCalledTimes(1);
    expect(phase()).toBe('idle');
    act(() => api.prewarm([page], 'Notes.pdf'));
    act(() => api.share([page], 'Notes.pdf'));
    expect(buildMock).toHaveBeenCalledTimes(1);
    expect(phase()).toBe('preparing');

    await act(async () => build.resolve(pdfFile('Notes.pdf')));
    await flush();
    expect(share).toHaveBeenCalledTimes(1);
    expect(phase()).toBe('idle');
  });

  it('PC: downloads instead of sharing, even where navigator.share exists', async () => {
    const share = vi.fn<ShareFn>().mockResolvedValue(undefined);
    stubDevice('windows', share);
    const file = pdfFile('Notes.pdf');
    buildMock.mockResolvedValueOnce(file);

    act(() => api.share([makePage()], 'Notes.pdf'));
    expect(phase()).toBe('preparing');
    await flush();
    expect(share).not.toHaveBeenCalled();
    expect(downloadMock).toHaveBeenCalledWith(file);
    expect(phase()).toBe('idle');
    expect(outcomes).toEqual([['downloaded', 'Notes.pdf']]);

    // Cached: the second click downloads synchronously.
    act(() => api.share([makePage()], 'Notes.pdf'));
    expect(downloadMock).toHaveBeenCalledTimes(2);
    expect(buildMock).toHaveBeenCalledTimes(1);
  });

  it("mode 'share' opens the share sheet on a desktop that has the Web Share API", async () => {
    const share = vi.fn<ShareFn>().mockResolvedValue(undefined);
    stubDevice('windows', share, { userActivation: { isActive: true } });
    buildMock.mockResolvedValueOnce(pdfFile('Notes.pdf'));
    act(() => api.share([makePage()], 'Notes.pdf', 'share'));
    await flush();
    expect(share).toHaveBeenCalledTimes(1);
    expect(downloadMock).not.toHaveBeenCalled();
  });

  it('a build failure shows the error and Retry rebuilds', async () => {
    const share = vi.fn<ShareFn>().mockResolvedValue(undefined);
    stubDevice('ipad', share, { userActivation: { isActive: false } });
    buildMock.mockRejectedValueOnce(new Error('pdfTaskWorker crashed'));

    act(() => api.share([makePage()], 'Notes.pdf'));
    await flush();
    expect(phase()).toBe('error');
    expect(q('share-pdf-error-message')?.textContent).toBe('pdfTaskWorker crashed');

    buildMock.mockResolvedValueOnce(pdfFile('Notes.pdf'));
    act(() => q('btn-share-pdf-retry')!.click());
    expect(phase()).toBe('preparing');
    expect(buildMock).toHaveBeenCalledTimes(2);
    await flush();
    expect(phase()).toBe('ready');
  });

  it('a cancelled share sheet goes back to idle and reports cancelled', async () => {
    const share = vi.fn<ShareFn>().mockRejectedValue(domError('AbortError'));
    stubDevice('ipad', share, { userActivation: { isActive: true } });
    buildMock.mockResolvedValueOnce(pdfFile('Notes.pdf'));
    act(() => api.share([makePage()], 'Notes.pdf'));
    await flush();
    expect(phase()).toBe('idle');
    expect(outcomes).toEqual([['cancelled', 'Notes.pdf']]);
  });

  it('Download and More options in the ready popover', async () => {
    stubDevice('ipad', vi.fn<ShareFn>().mockResolvedValue(undefined), {
      userActivation: { isActive: false },
    });
    const file = pdfFile('Notes.pdf');
    buildMock.mockResolvedValueOnce(file);
    act(() => api.share([makePage()], 'Notes.pdf'));
    await flush();
    act(() => q('btn-share-pdf-more')!.click());
    expect(moreClicks).toBe(1);
    act(() => q('btn-share-pdf-download')!.click());
    expect(downloadMock).toHaveBeenCalledWith(file);
    expect(phase()).toBe('idle');
  });

  it('Cancel while preparing hides the popover, ignores the result, but keeps the built file', async () => {
    const share = vi.fn<ShareFn>().mockResolvedValue(undefined);
    stubDevice('ipad', share, { userActivation: { isActive: true } });
    const build = deferred<File>();
    buildMock.mockReturnValueOnce(build.promise);
    const page = makePage();

    act(() => api.share([page], 'Notes.pdf'));
    act(() => q('btn-share-pdf-cancel')!.click());
    expect(phase()).toBe('idle');
    await act(async () => build.resolve(pdfFile('Notes.pdf')));
    await flush();
    expect(share).not.toHaveBeenCalled();
    expect(phase()).toBe('idle');

    act(() => {
      api.share([page], 'Notes.pdf');
      expect(share).toHaveBeenCalledTimes(1);
    });
    expect(buildMock).toHaveBeenCalledTimes(1);
    await flush();
  });

  it('reset() releases the cached File and drops a pending build', async () => {
    const share = vi.fn<ShareFn>().mockResolvedValue(undefined);
    stubDevice('ipad', share, { userActivation: { isActive: true } });
    buildMock.mockResolvedValue(pdfFile('Notes.pdf'));
    const page = makePage();

    act(() => api.share([page], 'Notes.pdf'));
    await flush();
    expect(buildMock).toHaveBeenCalledTimes(1);

    act(() => api.reset());
    act(() => api.share([page], 'Notes.pdf'));
    expect(phase()).toBe('preparing');
    expect(buildMock).toHaveBeenCalledTimes(2);

    act(() => api.reset());
    expect(phase()).toBe('idle');
    await flush();
    expect(phase()).toBe('idle');
    expect(share).toHaveBeenCalledTimes(1);
  });

  it('ignores a build that finishes after unmount', async () => {
    const share = vi.fn<ShareFn>().mockResolvedValue(undefined);
    stubDevice('ipad', share, { userActivation: { isActive: true } });
    const build = deferred<File>();
    buildMock.mockReturnValueOnce(build.promise);
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    act(() => api.share([makePage()], 'Notes.pdf'));
    act(() => root.unmount());
    await act(async () => build.resolve(pdfFile('Notes.pdf')));
    await flush();
    expect(share).not.toHaveBeenCalled();
    expect(errors).not.toHaveBeenCalled();
    errors.mockRestore();
    // afterEach unmounts again; give it a fresh root so that is a no-op.
    root = createRoot(host);
  });
});

describe('formatFileSize', () => {
  it('formats bytes as KB/MB', () => {
    expect(formatFileSize(512)).toBe('512 B');
    expect(formatFileSize(820_000)).toBe('820 KB');
    expect(formatFileSize(4_850_000)).toBe('4.9 MB');
    expect(formatFileSize(10_850_000)).toBe('11 MB');
  });
});
