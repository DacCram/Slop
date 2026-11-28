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
    options?: { darkPaper?: boolean; transparentBackground?: boolean },
  ): Promise<void>;
  renderTile?(
    index: number,
    targetFullW: number,
    targetFullH: number,
    clipRect?: { x: number; y: number; width: number; height: number },
    options?: { darkPaper?: boolean; transparentBackground?: boolean },
  ): Promise<{ source: ImageBitmap | HTMLCanvasElement; width: number; height: number } | null>;
  releasePage?(index: number): void;
  extractAllText?: () => Promise<string>;
  dispose?: () => void;
}
