import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  canShareFile,
  hasWebShare,
  preferNativeShare,
  safeFileBaseName,
  safePdfName,
  shareFileNow,
} from './sharePdf';

const UA = {
  ipadDesktopClass:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15',
  ipadLegacy:
    'Mozilla/5.0 (iPad; CPU OS 16_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Mobile/15E148 Safari/604.1',
  iphone:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
  android:
    'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  windowsChrome:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  macSafari:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15',
};

interface FakeNavOpts {
  userAgent?: string;
  platform?: string;
  maxTouchPoints?: number;
  share?: ((data: ShareData) => Promise<void>) | undefined;
  canShare?: ((data: ShareData) => boolean) | undefined;
}

function stubNavigator(opts: FakeNavOpts) {
  const nav: Record<string, unknown> = {
    userAgent: opts.userAgent ?? UA.windowsChrome,
    platform: opts.platform ?? 'Win32',
    maxTouchPoints: opts.maxTouchPoints ?? 0,
  };
  if (opts.share) nav.share = opts.share;
  if (opts.canShare) nav.canShare = opts.canShare;
  vi.stubGlobal('navigator', nav);
  return nav;
}

function pdf(name = 'Notes.pdf'): File {
  return new File([new Uint8Array([0x25, 0x50, 0x44, 0x46])], name, { type: 'application/pdf' });
}

function domError(name: string): Error {
  const err = new Error(name);
  err.name = name;
  return err;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('shareFileNow', () => {
  it('calls navigator.share synchronously, before any microtask, with files only', async () => {
    const order: string[] = [];
    const share = vi.fn((_data: ShareData) => {
      order.push('share');
      return Promise.resolve();
    });
    stubNavigator({ share });
    const file = pdf();

    queueMicrotask(() => order.push('microtask'));
    const pending = shareFileNow(file);
    order.push('returned');

    expect(share).toHaveBeenCalledTimes(1);
    expect(order).toEqual(['share', 'returned']);
    const data = share.mock.calls[0][0];
    expect(Object.keys(data)).toEqual(['files']);
    expect(data.files).toEqual([file]);
    expect(data).not.toHaveProperty('text');
    expect(data).not.toHaveProperty('title');
    expect(data).not.toHaveProperty('url');

    await expect(pending).resolves.toBe('shared');
    expect(order).toEqual(['share', 'returned', 'microtask']);
  });

  it('maps AbortError to cancelled and NotAllowedError to needs-tap', async () => {
    stubNavigator({ share: () => Promise.reject(domError('AbortError')) });
    await expect(shareFileNow(pdf())).resolves.toBe('cancelled');

    stubNavigator({ share: () => Promise.reject(domError('NotAllowedError')) });
    await expect(shareFileNow(pdf())).resolves.toBe('needs-tap');
  });

  it('maps real DOMExceptions by name', async () => {
    stubNavigator({
      share: () => Promise.reject(new DOMException('Share canceled', 'AbortError')),
    });
    await expect(shareFileNow(pdf())).resolves.toBe('cancelled');
    stubNavigator({
      share: () =>
        Promise.reject(new DOMException('Requires transient activation', 'NotAllowedError')),
    });
    await expect(shareFileNow(pdf())).resolves.toBe('needs-tap');
  });

  it('rethrows any other error', async () => {
    const boom = domError('DataError');
    stubNavigator({ share: () => Promise.reject(boom) });
    await expect(shareFileNow(pdf())).rejects.toBe(boom);

    const typeErr = new TypeError('bad data');
    stubNavigator({ share: () => Promise.reject(typeErr) });
    await expect(shareFileNow(pdf())).rejects.toBe(typeErr);
  });

  it('handles engines that throw synchronously, and a missing share()', async () => {
    stubNavigator({
      share: () => {
        throw domError('NotAllowedError');
      },
    });
    await expect(shareFileNow(pdf())).resolves.toBe('needs-tap');

    stubNavigator({});
    await expect(shareFileNow(pdf())).rejects.toBeInstanceOf(TypeError);
  });
});

describe('canShareFile', () => {
  it('is false when canShare is missing, throws, or returns false', () => {
    const share = () => Promise.resolve();
    stubNavigator({ share });
    expect(canShareFile(pdf())).toBe(false);

    stubNavigator({
      share,
      canShare: () => {
        throw new TypeError('files not supported');
      },
    });
    expect(canShareFile(pdf())).toBe(false);

    stubNavigator({ share, canShare: () => false });
    expect(canShareFile(pdf())).toBe(false);
  });

  it('is false without navigator.share even when canShare says yes', () => {
    stubNavigator({ canShare: () => true });
    expect(canShareFile(pdf())).toBe(false);
  });

  it('asks canShare about exactly this file', () => {
    const canShare = vi.fn((_data: ShareData) => true);
    stubNavigator({ share: () => Promise.resolve(), canShare });
    const file = pdf();
    expect(canShareFile(file)).toBe(true);
    expect(canShare).toHaveBeenCalledWith({ files: [file] });
  });
});

describe('preferNativeShare', () => {
  const share = () => Promise.resolve();

  it('is true on iPad (desktop-class Macintosh UA with touch points) with navigator.share', () => {
    stubNavigator({ userAgent: UA.ipadDesktopClass, platform: 'MacIntel', maxTouchPoints: 5, share });
    expect(preferNativeShare()).toBe(true);
  });

  it('is true on legacy iPad, iPhone and Android UAs', () => {
    stubNavigator({ userAgent: UA.ipadLegacy, platform: 'iPad', maxTouchPoints: 5, share });
    expect(preferNativeShare()).toBe(true);
    stubNavigator({ userAgent: UA.iphone, platform: 'iPhone', maxTouchPoints: 5, share });
    expect(preferNativeShare()).toBe(true);
    stubNavigator({ userAgent: UA.android, platform: 'Linux armv8l', maxTouchPoints: 5, share });
    expect(preferNativeShare()).toBe(true);
  });

  it('is false on Windows Chrome and macOS Safari even though navigator.share exists', () => {
    stubNavigator({ userAgent: UA.windowsChrome, platform: 'Win32', maxTouchPoints: 0, share });
    expect(preferNativeShare()).toBe(false);
    expect(hasWebShare()).toBe(true);
    stubNavigator({ userAgent: UA.macSafari, platform: 'MacIntel', maxTouchPoints: 0, share });
    expect(preferNativeShare()).toBe(false);
  });

  it('is false on iPad when the Web Share API is missing', () => {
    stubNavigator({ userAgent: UA.ipadDesktopClass, platform: 'MacIntel', maxTouchPoints: 5 });
    expect(preferNativeShare()).toBe(false);
    expect(hasWebShare()).toBe(false);
  });
});

describe('safePdfName', () => {
  it('replaces characters that are illegal in file names and keeps the title readable', () => {
    expect(safePdfName('Quick Note 20:29')).toBe('Quick Note 20-29.pdf');
    expect(safePdfName('AC113 / Week 3: "Ratios" <draft>?')).toBe('AC113 - Week 3- -Ratios- -draft-.pdf');
    expect(safePdfName('Café – Lecture 1')).toBe('Café – Lecture 1.pdf');
  });

  it('falls back for empty titles and does not double the extension', () => {
    expect(safePdfName('')).toBe('SlopNotes page.pdf');
    expect(safePdfName('   ')).toBe('SlopNotes page.pdf');
    expect(safePdfName('***')).toBe('SlopNotes page.pdf');
    expect(safePdfName('letter5salp.pdf')).toBe('letter5salp.pdf');
    expect(safePdfName('Report.PDF')).toBe('Report.pdf');
  });

  it('strips control characters, trailing dots and overlong titles', () => {
    expect(safePdfName('Line\none\ttab')).toBe('Line one tab.pdf');
    expect(safePdfName('Ends with dots...')).toBe('Ends with dots.pdf');
    const long = safePdfName('x'.repeat(300));
    expect(long.length).toBeLessThanOrEqual(124);
    expect(long.endsWith('.pdf')).toBe(true);
    expect(safeFileBaseName('', 'Notebook')).toBe('Notebook');
  });
});
