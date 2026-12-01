import type { PdfRectPt } from '../data/types';

export type PrintoutKind = 'paper' | 'pdf' | 'pptx' | 'docx' | 'xlsx' | 'image';

export interface PrintoutPageInfo {
  index: number;
  width: number;
  height: number;
  label?: string;
  rawWidthPt?: number;
  rawHeightPt?: number;
  nativeImageWidth?: number;
  nativeImageHeight?: number;
  isImageOnly?: boolean;
  detectedPrintoutRectPt?: PdfRectPt;
  detectedRectMethod?: 'image-placement' | 'content-bbox' | 'full-page';
}

/**
 * Positioned text of one printout page, used for find-in-document.
 *
 * `text` is the page's text items joined in content-stream order. A line break
 * reported by pdf.js (or a jump to a new baseline) is stored as '\n' so search
 * can rejoin words hyphenated across lines. Each span covers `text[start, end)`
 * for one text item; u, v, w, h are its box normalised to 0..1 of the page
 * viewport (the same viewport renderPage draws, so rotation and crop box are
 * already applied).
 */
export interface PageTextSpan {
  start: number;
  end: number;
  u: number;
  v: number;
  w: number;
  h: number;
  /** Reading direction in viewport space when it is not left-to-right. */
  dir?: 'rtl' | 'ttb' | 'btt';
}

export interface PageTextIndex {
  text: string;
  spans: PageTextSpan[];
}

export interface PrintoutDocument {
  id: string;
  cacheKey?: string;
  name: string;
  kind: PrintoutKind;
  pageCount: number;
  getPageInfo(index: number): PrintoutPageInfo;
  renderPage(
    index: number,
    canvas: HTMLCanvasElement,
    backingScale: number,
    options?: {
      darkPaper?: boolean;
      transparentBackground?: boolean;
      /**
       * Queue behind other queued renders (the editor's page tiles), so only one or two
       * pages rasterise at a time, newest first, instead of every visible page at once.
       */
      queued?: boolean;
    },
  ): Promise<void>;
  /** Stops any render in flight for `canvas` and forgets what it last painted there. */
  cancelRender?(canvas: HTMLCanvasElement): void;
  renderTile?(
    index: number,
    targetFullW: number,
    targetFullH: number,
    clipRect?: { x: number; y: number; width: number; height: number },
    options?: { darkPaper?: boolean; transparentBackground?: boolean },
  ): Promise<{ source: ImageBitmap | HTMLCanvasElement; width: number; height: number } | null>;
  releasePage?(index: number): void;
  extractAllText?: () => Promise<string>;
  /**
   * Positioned text for page `index` (0-based within this document), or null
   * when the page has no text layer. Results are cached per document.
   */
  getPageTextIndex?(index: number): Promise<PageTextIndex | null>;
  dispose?: () => void;
}
