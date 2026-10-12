/**
 * src/lib/import/workerClient.ts
 *
 * Client interface for dispatching CSV parsing tasks to the Web Worker.
 * Provides fallback to main-thread execution in environments without Web Worker support (tests/SSR).
 */

import { parseImport } from './index';
import { verifyRoundTrip } from './roundtrip';
import type { ImportOptions, ImportResult, RoundTripResult } from './types';
import type { WorkerParseRequest, WorkerParseResponse } from './importWorker';

export interface ParseImportAsyncResult {
  result: ImportResult;
  roundTrip?: RoundTripResult;
}

let workerInstance: Worker | null = null;
let reqIdCounter = 0;
const pendingRequests = new Map<
  number,
  {
    resolve: (val: ParseImportAsyncResult) => void;
    reject: (err: any) => void;
  }
>();

function getWorker(): Worker | null {
  if (typeof window === 'undefined' || typeof Worker === 'undefined') {
    return null;
  }

  if (!workerInstance) {
    try {
      workerInstance = new Worker(new URL('./importWorker.ts', import.meta.url), {
        type: 'module',
      });

      workerInstance.onmessage = (e: MessageEvent<WorkerParseResponse>) => {
        const { id, success, result, roundTrip, error } = e.data;
        const pending = pendingRequests.get(id);
        if (!pending) return;
        pendingRequests.delete(id);

        if (success && result) {
          pending.resolve({ result, roundTrip });
        } else {
          pending.reject(new Error(error || 'Worker parse failed'));
        }
      };

      workerInstance.onerror = (err) => {
        console.error('Import Web Worker error:', err);
      };
    } catch (e) {
      console.warn('Failed to construct Import Web Worker, using main thread fallback:', e);
      workerInstance = null;
    }
  }

  return workerInstance;
}

/**
 * Parses import text asynchronously in a Web Worker to avoid freezing the UI.
 * Automatically falls back to synchronous parsing if Web Workers are unavailable.
 */
export async function parseImportAsync(
  rawInput: string,
  options?: ImportOptions,
  checkRoundTrip = true
): Promise<ParseImportAsyncResult> {
  const worker = getWorker();

  if (!worker) {
    // Main-thread fallback for Node/Vitest
    const result = parseImport(rawInput, options);
    let roundTrip: RoundTripResult | undefined;
    if (checkRoundTrip) {
      roundTrip = verifyRoundTrip(rawInput, result);
    }
    return { result, roundTrip };
  }

  return new Promise<ParseImportAsyncResult>((resolve, reject) => {
    const id = ++reqIdCounter;
    pendingRequests.set(id, { resolve, reject });

    const message: WorkerParseRequest = {
      id,
      rawInput,
      options,
      checkRoundTrip,
    };

    worker.postMessage(message);
  });
}

/**
 * Disposes the active worker instance if any.
 */
export function terminateImportWorker(): void {
  if (workerInstance) {
    workerInstance.terminate();
    workerInstance = null;
    pendingRequests.clear();
  }
}
