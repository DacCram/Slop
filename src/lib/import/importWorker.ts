/**
 * src/lib/import/importWorker.ts
 *
 * Dedicated Web Worker for off-main-thread CSV/TSV parsing.
 * Runs parseImport and verifyRoundTrip so that even a 5,000-row paste
 * on a 4x CPU throttle never freezes or blocks the React UI.
 */

import { parseImport } from './index';
import { verifyRoundTrip } from './roundtrip';
import type { ImportOptions, ImportResult, RoundTripResult } from './types';

export interface WorkerParseRequest {
  id: number;
  rawInput: string;
  options?: ImportOptions;
  checkRoundTrip?: boolean;
}

export interface WorkerParseResponse {
  id: number;
  success: boolean;
  result?: ImportResult;
  roundTrip?: RoundTripResult;
  error?: string;
}

self.onmessage = (e: MessageEvent<WorkerParseRequest>) => {
  const { id, rawInput, options, checkRoundTrip } = e.data;
  try {
    const result = parseImport(rawInput, options);
    let roundTrip: RoundTripResult | undefined;
    if (checkRoundTrip) {
      roundTrip = verifyRoundTrip(rawInput, result);
    }
    const response: WorkerParseResponse = {
      id,
      success: true,
      result,
      roundTrip,
    };
    self.postMessage(response);
  } catch (err: any) {
    const response: WorkerParseResponse = {
      id,
      success: false,
      error: err?.message || String(err),
    };
    self.postMessage(response);
  }
};
