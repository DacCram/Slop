/**
 * The light half of officeToPdf: result types and the import-banner note. Kept apart so the
 * editor can describe a conversion without loading the converter (pdf-lib, JSZip) up front.
 */
export type OfficeConversionMode = 'server' | 'client-fallback';

export interface OfficeConversionResult {
  bytes: Uint8Array;
  mode: OfficeConversionMode;
  /**
   * Whether /api/convert was actually called. Signed-out imports never reach
   * the server, so their fallback must not be described as a server failure.
   */
  serverAttempted: boolean;
}

/** Import-banner suffix that states exactly which converter produced the PDF. */
export function describeOfficeConversion(
  result: Pick<OfficeConversionResult, 'mode' | 'serverAttempted'> | null | undefined,
): string {
  if (!result) return '';
  if (result.mode === 'server') return ' — converted on server';
  return result.serverAttempted
    ? ' — on-device fallback (server converter unavailable)'
    : ' — on-device fallback (sign in to try server conversion)';
}

