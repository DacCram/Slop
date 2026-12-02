// renderPage skips repaints that would produce the bitmap the canvas already shows, and
// queued renders (the editor's page tiles) run a limited number at a time, newest first.
// Uses the AC116 sample that ships in public-notes/samples.
import fs from 'node:fs';
import path from 'node:path';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadPdfFromBuffer } from './pdfDocument';
import { setQueuedRendersPaused } from './renderPause';
import type { PrintoutDocument } from './types';

const SAMPLE_PDF = path.resolve(process.cwd(), 'public-notes/samples/ac116-seminar1.pdf');

const docs: PrintoutDocument[] = [];
async function load(name: string) {
  const bytes = new Uint8Array(fs.readFileSync(SAMPLE_PDF));
  const doc = await loadPdfFromBuffer(bytes, name, undefined, { fast: true });
  docs.push(doc);
  return doc;
}

afterEach(() => {
  setQueuedRendersPaused(false);
  while (docs.length) docs.pop()?.dispose?.();
  vi.restoreAllMocks();
});

function fakeCanvas() {
  const ctx = {
    fillStyle: '',
    save() {},
    restore() {},
    setTransform() {},
    fillRect() {},
    clearRect() {},
    drawImage() {},
  };
  return { width: 0, height: 0, getContext: () => ctx } as unknown as HTMLCanvasElement;
}

type Deferred = {
  resolve: () => void;
  canvas: unknown;
  task: { onContinue?: ((cont: () => void) => void) | null };
};

async function spyOnRender(manual = false) {
  const task = pdfjsLib.getDocument({ data: new Uint8Array(fs.readFileSync(SAMPLE_PDF)) });
  const js = await task.promise;
  const proto = Object.getPrototypeOf(await js.getPage(1)) as { render: (...args: unknown[]) => unknown };
  await task.destroy();
  const pending: Deferred[] = [];
  const spy = vi.spyOn(proto, 'render').mockImplementation(((params: { canvas: unknown }) => {
    if (!manual) return { promise: Promise.resolve(), cancel: vi.fn() };
    let resolve!: () => void;
    const promise = new Promise<void>((r) => {
      resolve = r;
    });
    const task: Deferred['task'] & { promise: Promise<void>; cancel: () => void } = {
      promise,
      cancel: vi.fn(),
    };
    pending.push({ resolve, canvas: params.canvas, task });
    return task;
  }) as unknown as typeof proto.render);
  return { spy, pending };
}

describe('renderPage repaint skipping', () => {
  it('does not re-rasterise a canvas that already shows the same page at the same size', async () => {
    const { spy } = await spyOnRender();
    const doc = await load('ac116-skip.pdf');
    const canvas = fakeCanvas();

    await doc.renderPage(2, canvas, 3);
    expect(spy).toHaveBeenCalledTimes(1);
    const { width, height } = canvas;

    // Same backing scale: identical bitmap, so no second render.
    await doc.renderPage(2, canvas, 3);
    expect(spy).toHaveBeenCalledTimes(1);
    expect([canvas.width, canvas.height]).toEqual([width, height]);

    // A different size still renders.
    await doc.renderPage(2, canvas, 4);
    expect(spy).toHaveBeenCalledTimes(2);
    expect(canvas.width).toBeGreaterThan(width);

    // A different page on the same canvas still renders.
    await doc.renderPage(3, canvas, 4);
    expect(spy).toHaveBeenCalledTimes(3);
  }, 30000);

  it('renders again after cancelRender or when the canvas was cleared', async () => {
    const { spy } = await spyOnRender();
    const doc = await load('ac116-cancel.pdf');
    const canvas = fakeCanvas();

    await doc.renderPage(1, canvas, 2);
    doc.cancelRender?.(canvas);
    await doc.renderPage(1, canvas, 2);
    expect(spy).toHaveBeenCalledTimes(2);

    canvas.width = 0;
    canvas.height = 0;
    await doc.renderPage(1, canvas, 2);
    expect(spy).toHaveBeenCalledTimes(3);
    expect(canvas.width).toBeGreaterThan(0);
  }, 30000);

  it('never skips for a second document loaded on the same canvas', async () => {
    const { spy } = await spyOnRender();
    const first = await load('ac116-a.pdf');
    const second = await load('ac116-b.pdf');
    const canvas = fakeCanvas();
    await first.renderPage(1, canvas, 2);
    await second.renderPage(1, canvas, 2);
    expect(spy).toHaveBeenCalledTimes(2);
  }, 30000);
});

describe('queued renderPage calls', () => {
  it('runs at most two at a time on desktop and starts the newest waiting call first', async () => {
    const { spy, pending } = await spyOnRender(true);
    const doc = await load('ac116-queue.pdf');
    const [a, b, c, d] = [fakeCanvas(), fakeCanvas(), fakeCanvas(), fakeCanvas()];

    const calls = [
      doc.renderPage(1, a, 2, { queued: true }),
      doc.renderPage(2, b, 2, { queued: true }),
      doc.renderPage(3, c, 2, { queued: true }),
      doc.renderPage(4, d, 2, { queued: true }),
    ];
    await vi.waitFor(() => expect(spy).toHaveBeenCalledTimes(2));
    await new Promise((r) => setTimeout(r, 30));
    expect(spy).toHaveBeenCalledTimes(2);
    expect(pending.map((p) => p.canvas)).toEqual([a, b]);

    pending[0].resolve();
    await vi.waitFor(() => expect(spy).toHaveBeenCalledTimes(3));
    // Newest first: the page that most recently asked (d) goes before c.
    expect(pending[2].canvas).toBe(d);

    pending[1].resolve();
    await vi.waitFor(() => expect(spy).toHaveBeenCalledTimes(4));
    expect(pending[3].canvas).toBe(c);
    pending[2].resolve();
    pending[3].resolve();
    await Promise.all(calls);
  }, 30000);

  it('drops a waiting render whose tile was cancelled, without holding a slot', async () => {
    const { spy, pending } = await spyOnRender(true);
    const doc = await load('ac116-queue-cancel.pdf');
    const [a, b, c] = [fakeCanvas(), fakeCanvas(), fakeCanvas()];

    const calls = [
      doc.renderPage(1, a, 2, { queued: true }),
      doc.renderPage(2, b, 2, { queued: true }),
      doc.renderPage(3, c, 2, { queued: true }),
    ];
    await vi.waitFor(() => expect(spy).toHaveBeenCalledTimes(2));
    doc.cancelRender?.(c);
    pending[0].resolve();
    pending[1].resolve();
    await Promise.all(calls);
    expect(spy).toHaveBeenCalledTimes(2);

    // The queue is free again.
    const e = fakeCanvas();
    const last = doc.renderPage(4, e, 2, { queued: true });
    await vi.waitFor(() => expect(spy).toHaveBeenCalledTimes(3));
    pending[2].resolve();
    await last;
  }, 30000);

  it('holds queued renders while a zoom is in progress, but not export or thumbnails', async () => {
    const { spy, pending } = await spyOnRender(true);
    const doc = await load('ac116-pause.pdf');
    setQueuedRendersPaused(true);
    const tile = doc.renderPage(1, fakeCanvas(), 2, { queued: true });
    const exportCanvas = fakeCanvas();
    const exported = doc.renderPage(2, exportCanvas, 2);
    await vi.waitFor(() => expect(spy).toHaveBeenCalledTimes(1));
    await new Promise((r) => setTimeout(r, 30));
    expect(pending.map((p) => p.canvas)).toEqual([exportCanvas]);

    setQueuedRendersPaused(false);
    await vi.waitFor(() => expect(spy).toHaveBeenCalledTimes(2));
    pending.forEach((p) => p.resolve());
    await Promise.all([tile, exported]);
  }, 30000);

  it('pauses a running queued render between slices until the zoom ends', async () => {
    const { spy, pending } = await spyOnRender(true);
    const doc = await load('ac116-slices.pdf');
    const tile = doc.renderPage(1, fakeCanvas(), 2, { queued: true });
    await vi.waitFor(() => expect(spy).toHaveBeenCalledTimes(1));
    const onContinue = pending[0].task.onContinue;
    expect(typeof onContinue).toBe('function');

    const now = vi.fn();
    onContinue!(now);
    expect(now).toHaveBeenCalledTimes(1);

    setQueuedRendersPaused(true);
    const held = vi.fn();
    onContinue!(held);
    expect(held).not.toHaveBeenCalled();
    setQueuedRendersPaused(false);
    expect(held).toHaveBeenCalledTimes(1);

    // Unqueued renders get no hook.
    const other = doc.renderPage(2, fakeCanvas(), 2);
    await vi.waitFor(() => expect(spy).toHaveBeenCalledTimes(2));
    expect(pending[1].task.onContinue ?? null).toBeNull();
    pending.forEach((p) => p.resolve());
    await Promise.all([tile, other]);
  }, 30000);

  it('leaves unqueued callers (export, thumbnails) out of the queue', async () => {
    const { spy, pending } = await spyOnRender(true);
    const doc = await load('ac116-unqueued.pdf');
    const calls = [1, 2, 3].map((i) => doc.renderPage(i, fakeCanvas(), 2));
    await vi.waitFor(() => expect(spy).toHaveBeenCalledTimes(3));
    pending.forEach((p) => p.resolve());
    await Promise.all(calls);
  }, 30000);
});
