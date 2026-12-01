import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  FileUp,
  Lock,
  Maximize2,
  Minimize2,
  RefreshCw,
  RotateCcw,
  X,
} from 'lucide-react';
import { loadBlobRecord, saveBlobRecord } from '../data/idbStore';
import type {
  NotePage,
  NoteSection,
  PagePrintoutTransform,
  PrintoutPlacement,
  SourceImageSpec,
} from '../data/types';
import {
  extractLockedAnnotationLayerForPage,
  extractVectorAnnotationPdfFromOneNote,
} from '../docs/annotationDiff';
import {
  extractPdfOutline,
  mergeOutlineForPrintout,
  OUTLINE_ALGO_VERSION,
  transferOutlineByLessonPageIndex,
} from '../docs/outline';
import {
  analyzePdfPageAnnotationHints,
  detectPdfPagePrintoutRects,
  inspectPdfPageImages,
  loadPdfFromBuffer,
  type PdfPageAnnotationHint,
} from '../docs/pdfDocument';
import type { PrintoutDocument } from '../docs/types';
import {
  attachNormalizedCoordinates,
  computeExpandedCanvasMetrics,
  resolveStrokeToPageRect,
  validateSectionPageCountMatch,
  type PlacedPageRect,
} from '../ink/coordinates';
import type { InkStroke } from '../ink/types';

export interface RelinkPdfModalProps {
  open: boolean;
  page: NotePage;
  section?: NoteSection;
  sectionPages?: NotePage[];
  targetPrintoutId?: string;
  onConfirmRelink: (updatedPage: NotePage) => void;
  onClose: () => void;
}

function median(vals: number[]): number {
  if (vals.length === 0) return 0;
  const s = [...vals].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 0 ? (s[mid - 1] + s[mid]) * 0.5 : s[mid];
}

export function RelinkPdfModal({
  open,
  page,
  section,
  sectionPages,
  targetPrintoutId,
  onConfirmRelink,
  onClose,
}: RelinkPdfModalProps) {
  const pdfPrintouts = useMemo(
    () => page.printouts.filter((pr) => pr.kind === 'pdf' || Boolean(pr.canonicalPdfBlobId)),
    [page.printouts],
  );

  const [selectedPrintoutId, setSelectedPrintoutId] = useState<string>(
    () => targetPrintoutId ?? pdfPrintouts[0]?.id ?? '',
  );
  const selectedPrintout: PrintoutPlacement | undefined = useMemo(
    () => pdfPrintouts.find((p) => p.id === selectedPrintoutId) ?? pdfPrintouts[0],
    [pdfPrintouts, selectedPrintoutId],
  );

  const [oldDoc, setOldDoc] = useState<PrintoutDocument | null>(null);
  const [oldRawBytes, setOldRawBytes] = useState<ArrayBuffer | null>(null);
  const [newDoc, setNewDoc] = useState<PrintoutDocument | null>(null);
  const [newFileMeta, setNewFileMeta] = useState<{ name: string; bytes: ArrayBuffer } | null>(null);
  const [newImageSpecs, setNewImageSpecs] = useState<SourceImageSpec[]>([]);
  const [oldImageSpecs, setOldImageSpecs] = useState<SourceImageSpec[]>([]);

  const [autoDetectedTransforms, setAutoDetectedTransforms] = useState<PagePrintoutTransform[]>([]);
  const [draftTransforms, setDraftTransforms] = useState<PagePrintoutTransform[]>([]);
  const [selectedSectionName, setSelectedSectionName] = useState<string>('');
  const [extractLockedAnnotations, setExtractLockedAnnotations] = useState<boolean>(true);
  const [extractProgress, setExtractProgress] = useState<string | null>(null);

  const [previewIdx, setPreviewIdx] = useState<number>(0);
  const [overlayOpacity, setOverlayOpacity] = useState<number>(50);
  const [stepPt, setStepPt] = useState<number>(1);
  const [busy, setBusy] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const oldCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const newCanvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setSelectedPrintoutId(targetPrintoutId ?? pdfPrintouts[0]?.id ?? '');
    setNewDoc(null);
    setNewFileMeta(null);
    setPreviewIdx(0);
    setOverlayOpacity(50);
    setExtractProgress(null);
    setError(null);
  }, [open, targetPrintoutId, pdfPrintouts]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  // Load preserved OneNote / source PDF and per-page rects (never mutates original blob)
  useEffect(() => {
    if (!open || !selectedPrintout) {
      setOldDoc(null);
      setOldRawBytes(null);
      setAutoDetectedTransforms([]);
      setDraftTransforms([]);
      return;
    }
    let cancelled = false;
    let loaded: PrintoutDocument | null = null;

    (async () => {
      const sourceBlobId =
        selectedPrintout.sourceOneNoteBlobId ??
        selectedPrintout.canonicalPdfBlobId ??
        selectedPrintout.blobId;
      const sourceRange = selectedPrintout.sourceOneNotePageRange ?? selectedPrintout.pageRange;
      const blob = await loadBlobRecord(sourceBlobId);
      if (!blob || cancelled) return;

      loaded = await loadPdfFromBuffer(blob.bytes, selectedPrintout.fileName, sourceRange);
      if (cancelled) {
        loaded.dispose?.();
        return;
      }

      const existingTransforms = selectedPrintout.pageTransforms;
      const isOneNoteSource =
        Boolean(selectedPrintout.sourceOneNoteBlobId) ||
        Boolean(selectedPrintout.hasFlattenedAnnotationsWarning) ||
        /OneNote|AC\d+/i.test(selectedPrintout.fileName);
      const needsFreshDetection =
        !existingTransforms ||
        existingTransforms.length !== loaded.pageCount ||
        (isOneNoteSource && existingTransforms.every((t) => t.detectionMethod === 'full-page'));
      const detected = !needsFreshDetection
        ? existingTransforms
        : await detectPdfPagePrintoutRects(blob.bytes, {
            pageRange: sourceRange,
            sectionName: section?.title ?? selectedPrintout.sectionName,
            printoutId: selectedPrintout.id,
            isOneNoteHint: isOneNoteSource,
          });

      const specs = selectedPrintout.sourceImageInfo ?? (await inspectPdfPageImages(blob.bytes));
      if (!cancelled) {
        setOldDoc(loaded);
        setOldRawBytes(blob.bytes);
        setOldImageSpecs(specs);
        setAutoDetectedTransforms(detected.map((t) => ({ ...t, rectPt: { ...t.rectPt } })));
        setDraftTransforms(detected.map((t) => ({ ...t, rectPt: { ...t.rectPt } })));
        const firstSec = selectedPrintout.sectionName ?? detected[0]?.section ?? section?.title ?? '';
        setSelectedSectionName(firstSec);
      } else {
        loaded.dispose?.();
      }
    })().catch((err) => {
      if (!cancelled) {
        setError(err instanceof Error ? err.message : 'Unable to inspect current printout PDF.');
      }
    });

    return () => {
      cancelled = true;
      loaded?.dispose?.();
    };
  }, [open, selectedPrintout, section?.title]);

  useEffect(() => {
    return () => {
      newDoc?.dispose?.();
    };
  }, [newDoc]);

  const sectionsSummary = useMemo(() => {
    const map = new Map<string, PagePrintoutTransform[]>();
    for (const tf of draftTransforms) {
      const list = map.get(tf.section) ?? [];
      list.push(tf);
      map.set(tf.section, list);
    }
    return Array.from(map.entries()).map(([name, transforms]) => ({
      name,
      count: transforms.length,
      transforms,
    }));
  }, [draftTransforms]);

  const activeSectionName =
    selectedSectionName || sectionsSummary[0]?.name || section?.title || 'Section';

  const activeSectionTransforms = useMemo(() => {
    if (sectionsSummary.length > 1) {
      return (
        sectionsSummary.find((s) => s.name === activeSectionName)?.transforms ??
        sectionsSummary[0]?.transforms ??
        []
      );
    }
    return draftTransforms;
  }, [sectionsSummary, activeSectionName, draftTransforms]);

  // If the section was imported as multiple NotePages (e.g. Seminar 23 pages across 12 NotePages),
  // compute total PDF pages across the entire section so mismatched relinks are strictly blocked.
  const totalSectionPageCount = useMemo(() => {
    if (sectionsSummary.length > 1) {
      return activeSectionTransforms.length;
    }
    if (sectionPages && sectionPages.length > 1) {
      const sum = sectionPages.reduce((acc, p) => {
        const pr = p.printouts[0];
        if (!pr) return acc;
        if (pr.pageTransforms?.length) return acc + pr.pageTransforms.length;
        if (pr.pageRange) return acc + Math.max(1, pr.pageRange[1] - pr.pageRange[0] + 1);
        return acc + 1;
      }, 0);
      if (sum > 0) return sum;
    }
    return activeSectionTransforms.length;
  }, [sectionsSummary.length, activeSectionTransforms.length, sectionPages]);

  const countValidation = useMemo(() => {
    if (!newDoc) return null;
    return validateSectionPageCountMatch(
      activeSectionName,
      totalSectionPageCount,
      newDoc.pageCount,
    );
  }, [newDoc, activeSectionName, totalSectionPageCount]);

  // Identify pages with non-standard rects (e.g., Page 1, 14, 29, 30, 33) for instant verification
  const nonStandardIndices = useMemo(() => {
    if (activeSectionTransforms.length < 3) return [];
    const mx = median(activeSectionTransforms.map((t) => t.rectPt.x));
    const my = median(activeSectionTransforms.map((t) => t.rectPt.y));
    const mw = median(activeSectionTransforms.map((t) => t.rectPt.width));
    const mh = median(activeSectionTransforms.map((t) => t.rectPt.height));
    const hits: number[] = [];
    activeSectionTransforms.forEach((t, idx) => {
      if (
        Math.abs(t.rectPt.x - mx) > 1.5 ||
        Math.abs(t.rectPt.y - my) > 1.5 ||
        Math.abs(t.rectPt.width - mw) > 1.5 ||
        Math.abs(t.rectPt.height - mh) > 1.5
      ) {
        hits.push(idx);
      }
    });
    return hits;
  }, [activeSectionTransforms]);

  useEffect(() => {
    if (previewIdx >= activeSectionTransforms.length && activeSectionTransforms.length > 0) {
      setPreviewIdx(0);
    }
  }, [previewIdx, activeSectionTransforms.length]);

  const activeTransform = activeSectionTransforms[previewIdx];

  const handleSelectNewPdf = async (file: File) => {
    setBusy(true);
    setError(null);
    try {
      const bytes = await file.arrayBuffer();
      const doc = await loadPdfFromBuffer(bytes, file.name);
      const specs = await inspectPdfPageImages(bytes);
      setNewDoc(doc);
      setNewFileMeta({ name: file.name, bytes });
      setNewImageSpecs(specs);
      setPreviewIdx(0);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load selected PDF.');
    } finally {
      setBusy(false);
    }
  };

  const flattenedOneNoteWarning = useMemo(() => {
    const hasOneNoteFooter = Boolean(
      selectedPrintout?.extractedText &&
        (/\b(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday),\s+\d{1,2}\s+[A-Za-z]+\s+\d{4}\b/.test(
          selectedPrintout.extractedText,
        ) ||
          /OneNote/i.test(selectedPrintout.fileName)),
    );
    const hasSubRects = draftTransforms.some((t) => t.detectionMethod === 'image-placement');
    const lowResOldScan = oldImageSpecs.some((s) => s.widthPx > 400 && s.ppiX > 0 && s.ppiX < 180);
    return Boolean(
      selectedPrintout?.hasFlattenedAnnotationsWarning ||
        hasOneNoteFooter ||
        hasSubRects ||
        lowResOldScan,
    );
  }, [selectedPrintout, draftTransforms, oldImageSpecs]);

  // Render preview canvases: old OneNote page full canvas + original PDF inside activeTransform.rectPt
  useEffect(() => {
    if (!open || !activeTransform) return;
    let cancelled = false;

    const sourceStart =
      selectedPrintout?.sourceOneNotePageRange?.[0] ?? selectedPrintout?.pageRange?.[0] ?? 1;
    const oldLocalIdx = Math.max(0, activeTransform.sourcePdfPageNum - sourceStart);

    const renderPreviews = async () => {
      if (oldDoc && oldCanvasRef.current && oldLocalIdx < oldDoc.pageCount) {
        await oldDoc.renderPage(oldLocalIdx, oldCanvasRef.current, 1.5);
      }
      if (!cancelled && newDoc && newCanvasRef.current && previewIdx < newDoc.pageCount) {
        await newDoc.renderPage(previewIdx, newCanvasRef.current, 1.5);
      }
    };
    void renderPreviews();

    return () => {
      cancelled = true;
    };
  }, [open, oldDoc, newDoc, previewIdx, activeTransform, selectedPrintout]);

  // Update per-page transform only (never overwrites other pages)
  const updateActivePageRect = (
    updater: (prev: PagePrintoutTransform) => PagePrintoutTransform,
  ) => {
    if (!activeTransform) return;
    const targetSrcPage = activeTransform.sourcePdfPageNum;
    setDraftTransforms((prev) =>
      prev.map((tf) => (tf.sourcePdfPageNum === targetSrcPage ? updater(tf) : tf)),
    );
  };

  const resetActivePageRect = () => {
    if (!activeTransform) return;
    const orig = autoDetectedTransforms.find(
      (t) => t.sourcePdfPageNum === activeTransform.sourcePdfPageNum,
    );
    if (!orig) return;
    updateActivePageRect((cur) => ({
      ...cur,
      rectPt: { ...orig.rectPt },
      detectionMethod: orig.detectionMethod,
      calibrated: false,
    }));
  };

  // Resolve any Slopnotes vector ink belonging to previewIdx through activeTransform.rectPt
  const previewOverlayStrokes = useMemo<{ width: number; height: number; strokes: InkStroke[] }>(() => {
    const srcW = activeTransform?.sourcePageSizePt.width ?? 595.44;
    const srcH = activeTransform?.sourcePageSizePt.height ?? 842.04;
    const rectPt = activeTransform?.rectPt ?? { x: 0, y: 0, width: srcW, height: srcH };
    if (!selectedPrintout) return { width: srcW, height: srcH, strokes: [] };

    const targetRect: PlacedPageRect = {
      printoutId: selectedPrintout.id,
      pageIndex: previewIdx,
      x: 0,
      y: 0,
      width: srcW,
      height: srcH,
      contentX: rectPt.x,
      contentY: rectPt.y,
      contentWidth: rectPt.width,
      contentHeight: rectPt.height,
      rawWidthPt: srcW,
      rawHeightPt: srcH,
    };

    const strokes: InkStroke[] = [];
    for (const s of page.strokes) {
      if (
        s.coordSpace === 'normalized-page' &&
        (!s.printoutId || s.printoutId === selectedPrintout.id) &&
        (s.printoutPageIndex ?? 0) === previewIdx
      ) {
        strokes.push(resolveStrokeToPageRect(s, [targetRect]));
      }
    }
    return { width: srcW, height: srcH, strokes };
  }, [activeTransform, selectedPrintout, page.strokes, previewIdx]);

  const handleConfirmRelink = async () => {
    if (!selectedPrintout || !newDoc || !newFileMeta || !oldDoc) return;
    const validation = validateSectionPageCountMatch(
      activeSectionName,
      totalSectionPageCount,
      newDoc.pageCount,
    );
    if (!validation.ok) {
      setError(validation.error ?? 'Page count mismatch.');
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const newBlobId = `blob_orig_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
      await saveBlobRecord({
        id: newBlobId,
        name: newFileMeta.name,
        mimeType: 'application/pdf',
        bytes: newFileMeta.bytes,
        createdAt: Date.now(),
      });

      const preservedSourceBlobId =
        selectedPrintout.sourceOneNoteBlobId ?? selectedPrintout.blobId;
      const sectionStartPageNum = activeSectionTransforms[0]?.sourcePdfPageNum ?? 1;
      const sectionEndPageNum =
        activeSectionTransforms[activeSectionTransforms.length - 1]?.sourcePdfPageNum ??
        sectionStartPageNum + activeSectionTransforms.length - 1;
      const oneNoteRangeStart =
        selectedPrintout.sourceOneNotePageRange?.[0] ?? selectedPrintout.pageRange?.[0] ?? 1;

      // Inspect vector ink/text annotations & separate pure-vector OneNote annotation overlay PDF
      let hintsByPdfPage: Map<number, PdfPageAnnotationHint> | null = null;
      let vectorAnnotationPdfBlobId: string | undefined;
      let vectorPageMap: Map<
        number,
        {
          pdfPageIndex: number;
          boundsUV: { uMin: number; vMin: number; uMax: number; vMax: number };
        }
      > | null = null;

      if (extractLockedAnnotations && oldRawBytes) {
        setExtractProgress('Separating vector OneNote annotations...');
        const hints = await analyzePdfPageAnnotationHints(oldRawBytes, [
          sectionStartPageNum,
          sectionEndPageNum,
        ]);
        hintsByPdfPage = new Map(hints.map((h) => [h.pdfPageNum, h]));

        const vectorResult = await extractVectorAnnotationPdfFromOneNote({
          oneNoteBytes: oldRawBytes,
          transforms: activeSectionTransforms,
          hintsByPdfPage,
        }).catch(() => null);

        if (vectorResult && vectorResult.pageMap.size > 0) {
          const vecBlobId = `blob_vec_ann_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
          const vecCopy = new Uint8Array(vectorResult.pdfBytes.byteLength);
          vecCopy.set(vectorResult.pdfBytes);
          await saveBlobRecord({
            id: vecBlobId,
            name: `${activeSectionName}_vector_annotations.pdf`,
            mimeType: 'application/pdf',
            bytes: vecCopy.buffer,
            createdAt: Date.now(),
          });
          vectorAnnotationPdfBlobId = vecBlobId;
          vectorPageMap = vectorResult.pageMap;
        }
      }

      const updatedTransforms: PagePrintoutTransform[] = [];
      let processedFallback = 0;

      for (let i = 0; i < activeSectionTransforms.length; i++) {
        const tf = activeSectionTransforms[i];
        const origInfo = newDoc.getPageInfo(i);
        const origWidthPt = origInfo.rawWidthPt ?? origInfo.width;
        const origHeightPt = origInfo.rawHeightPt ?? origInfo.height;

        let lockedAnnotationBlobId: string | undefined = tf.lockedAnnotationBlobId;
        let lockedAnnotationPdfPageIndex: number | undefined;
        let lockedAnnotationBoundsUV = tf.lockedAnnotationBoundsUV;

        const vecEntry = vectorPageMap?.get(tf.sourcePdfPageNum);
        const hint = hintsByPdfPage?.get(tf.sourcePdfPageNum);

        if (extractLockedAnnotations) {
          if (vecEntry) {
            // Pure vector annotation page replaces any legacy low-res raster diff PNG
            lockedAnnotationBlobId = undefined;
            lockedAnnotationPdfPageIndex = vecEntry.pdfPageIndex;
            lockedAnnotationBoundsUV = vecEntry.boundsUV;
          } else if (
            !lockedAnnotationBlobId &&
            (!hint || (!hint.hasVectorInk && !hint.hasNonFooterText)) &&
            activeSectionTransforms.length <= 20
          ) {
            processedFallback += 1;
            setExtractProgress(
              `Extracting raster annotation diff: page ${tf.pageOrder} / ${activeSectionTransforms.length}`,
            );
            const oldLocalIdx = tf.sourcePdfPageNum - oneNoteRangeStart;
            if (oldLocalIdx >= 0 && oldLocalIdx < oldDoc.pageCount) {
              const diff = await extractLockedAnnotationLayerForPage(
                oldDoc,
                newDoc,
                oldLocalIdx,
                i,
                tf,
                2.5,
              );
              if (diff) {
                const diffBlobId = `blob_diff_${Date.now().toString(36)}_${i}_${Math.random().toString(36).slice(2, 5)}`;
                const copy = new Uint8Array(diff.pngBytes.byteLength);
                copy.set(diff.pngBytes);
                await saveBlobRecord({
                  id: diffBlobId,
                  name: `${activeSectionName}_p${tf.pageOrder}_annotations.png`,
                  mimeType: 'image/png',
                  bytes: copy.buffer,
                  createdAt: Date.now(),
                });
                lockedAnnotationBlobId = diffBlobId;
                lockedAnnotationBoundsUV = diff.boundsUV;
              }
            }
            if (processedFallback % 4 === 0) {
              await new Promise((r) => setTimeout(r, 0));
            }
          }
        }

        updatedTransforms.push({
          ...tf,
          originalPdfPageNum: i + 1,
          originalPageSizePt: {
            width: Math.round(origWidthPt * 100) / 100,
            height: Math.round(origHeightPt * 100) / 100,
          },
          transformVersion: (tf.transformVersion || 1) + 1,
          calibrated: true,
          lockedAnnotationBlobId,
          lockedAnnotationPdfPageIndex,
          lockedAnnotationBoundsUV,
        });
      }
      setExtractProgress(null);

      // Build old PlacedPageRects (with per-page rectPt inside OneNote tile) to normalize any legacy strokes
      const oldPlacedRects: PlacedPageRect[] = [];
      let curOldY = selectedPrintout.y + (selectedPrintout.offsetY ?? 0);
      for (let i = 0; i < oldDoc.pageCount; i++) {
        const info = oldDoc.getPageInfo(i);
        const ratio = selectedPrintout.width / Math.max(1, info.width);
        const h = Math.round(info.height * ratio);
        const pdfNum = oneNoteRangeStart + i;
        const tf = draftTransforms.find((t) => t.sourcePdfPageNum === pdfNum);
        const rawW = info.rawWidthPt ?? tf?.sourcePageSizePt.width ?? info.width;
        const rawH = info.rawHeightPt ?? tf?.sourcePageSizePt.height ?? info.height;
        const rectPt = tf?.rectPt ?? info.detectedPrintoutRectPt ?? { x: 0, y: 0, width: rawW, height: rawH };
        const wPerPtX = selectedPrintout.width / Math.max(1, rawW);
        const wPerPtY = h / Math.max(1, rawH);

        oldPlacedRects.push({
          printoutId: selectedPrintout.id,
          pageIndex: Math.max(0, pdfNum - sectionStartPageNum),
          x: selectedPrintout.x + (selectedPrintout.offsetX ?? 0),
          y: curOldY,
          width: selectedPrintout.width,
          height: h,
          contentX: selectedPrintout.x + (selectedPrintout.offsetX ?? 0) + rectPt.x * wPerPtX,
          contentY: curOldY + rectPt.y * wPerPtY,
          contentWidth: rectPt.width * wPerPtX,
          contentHeight: rectPt.height * wPerPtY,
          rawWidthPt: rectPt.width,
          rawHeightPt: rectPt.height,
        });
        curOldY += h + 36;
      }

      // Build new original-base PlacedPageRects (expanded canvas sizing for margin ink)
      const newPlacedRects: PlacedPageRect[] = [];
      let curNewY = selectedPrintout.y;
      for (let i = 0; i < updatedTransforms.length; i++) {
        const tf = updatedTransforms[i];
        const info = newDoc.getPageInfo(i);
        const origW = info.rawWidthPt ?? tf.originalPageSizePt.width;
        const origH = info.rawHeightPt ?? tf.originalPageSizePt.height;
        const worldPerPt = selectedPrintout.width / Math.max(1, origW);

        const strokesForPg = page.strokes.filter(
          (s) =>
            s.coordSpace === 'normalized-page' &&
            (!s.printoutId || s.printoutId === selectedPrintout.id) &&
            (s.printoutPageIndex ?? 0) === i,
        );
        const lockedBoundsUV = tf.lockedAnnotationBoundsUV;
        const metrics = computeExpandedCanvasMetrics({
          originalWidthPt: origW,
          originalHeightPt: origH,
          rectPt: tf.rectPt,
          strokesForPage: strokesForPg,
          lockedAnnotationBoundsUV: lockedBoundsUV,
          extensionPt: selectedPrintout.annotationExtensionPt,
        });

        const tileW = Math.round(metrics.expandedWidthPt * worldPerPt);
        const tileH = Math.round(metrics.expandedHeightPt * worldPerPt);
        const tileY = curNewY - metrics.origOffsetYPt * worldPerPt;
        newPlacedRects.push({
          printoutId: selectedPrintout.id,
          pageIndex: i,
          x: selectedPrintout.x - metrics.origOffsetXPt * worldPerPt,
          y: tileY,
          width: tileW,
          height: tileH,
          contentX: selectedPrintout.x,
          contentY: curNewY,
          contentWidth: Math.round(origW * worldPerPt),
          contentHeight: Math.round(origH * worldPerPt),
          rawWidthPt: origW,
          rawHeightPt: origH,
          rectPt: tf.rectPt,
          isOriginalBase: true,
        });
        curNewY = tileY + tileH + 36;
      }

      const updatedStrokes = page.strokes.map((s) => {
        let normalized = s;
        if (s.coordSpace !== 'normalized-page') {
          normalized = attachNormalizedCoordinates(s, oldPlacedRects);
        } else if (
          (!s.printoutId || s.printoutId === selectedPrintout.id) &&
          sectionStartPageNum > 1
        ) {
          // Re-index section-local page index when extracting one section out of multi-section OneNote PDF
          normalized = {
            ...s,
            printoutPageIndex: Math.max(0, (s.printoutPageIndex ?? 0) - (sectionStartPageNum - 1)),
          };
        }
        return resolveStrokeToPageRect(normalized, newPlacedRects);
      });

      const newExtractedText = (await newDoc.extractAllText?.()) ?? selectedPrintout.extractedText;
      // Real world positions of the relinked pages (content rect = whole original page), so
      // entries land on their headings instead of a 1000-unit-per-page estimate.
      const newContentTops = newPlacedRects.map((r) => r.contentY ?? r.y);
      const newContentHeights = newPlacedRects.map((r) => r.contentHeight ?? r.height);
      const rawOrigOutline = await extractPdfOutline(newFileMeta.bytes, {
        printoutId: selectedPrintout.id,
        pageOffsets: newContentTops.length > 0 ? newContentTops : undefined,
        pageHeights: newContentHeights.length > 0 ? newContentHeights : undefined,
        baseYOffset: selectedPrintout.y,
      });
      const transferredOutline =
        updatedTransforms.length > 0
          ? transferOutlineByLessonPageIndex(
              rawOrigOutline,
              updatedTransforms,
              newContentTops,
              selectedPrintout.id,
              newContentHeights,
            )
          : rawOrigOutline;

      const updatedPrintout: PrintoutPlacement = {
        ...selectedPrintout,
        blobId: newBlobId,
        canonicalPdfBlobId: newBlobId,
        sourceOneNoteBlobId: preservedSourceBlobId,
        sourceOneNotePageRange: [sectionStartPageNum, sectionEndPageNum],
        lockedAnnotationPdfBlobId: vectorAnnotationPdfBlobId,
        isOriginalBase: true,
        fileName: newFileMeta.name,
        relinkedFromBlobId: selectedPrintout.relinkedFromBlobId ?? preservedSourceBlobId,
        sectionName: activeSectionName,
        pageRange: [1, newDoc.pageCount],
        pageMap: updatedTransforms.map((t) => t.originalPdfPageNum ?? 1),
        offsetX: 0,
        offsetY: 0,
        sourceImageInfo: newImageSpecs,
        pageTransforms: updatedTransforms,
        extractedText: newExtractedText,
        hasFlattenedAnnotationsWarning: flattenedOneNoteWarning,
        outlineVersion: OUTLINE_ALGO_VERSION,
      };

      onConfirmRelink({
        ...page,
        printouts: page.printouts.map((p) => (p.id === selectedPrintout.id ? updatedPrintout : p)),
        strokes: updatedStrokes,
        // Keeps manual bookmarks and every other printout's Contents.
        outline: mergeOutlineForPrintout(page.outline, selectedPrintout.id, transferredOutline),
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to relink PDF.');
    } finally {
      setBusy(false);
      setExtractProgress(null);
    }
  };

  if (!open) return null;

  const origW = activeTransform?.originalPageSizePt.width ?? 595.32;
  const scalePct = activeTransform
    ? Math.round((activeTransform.rectPt.width / Math.max(1, origW)) * 1000) / 10
    : 100;

  return (
    <div
      data-testid="relink-pdf-modal"
      data-modal-backdrop="true"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--sn-backdrop)] p-4 backdrop-blur-md"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="lg-surface-strong flex max-h-[94dvh] w-full max-w-5xl flex-col overflow-hidden rounded-[32px] p-6 text-[var(--sn-ink)]"
      >
        <div className="flex items-start justify-between gap-4 border-b border-[var(--sn-glass-border)] pb-3.5">
          <div>
            <p className="font-mono text-[10px] uppercase tracking-wider text-[var(--sn-subtle)]">
              Per-Page Coordinate Geometry &amp; Lossless Printout Relink
            </p>
            <h2 className="sn-serif text-2xl font-medium tracking-tight">
              Relink Original PDF / Calibration Preview
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close relink PDF modal"
            className="lg-orb h-9 w-9 shrink-0 text-[var(--sn-muted)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-3.5 flex-1 space-y-3.5 overflow-y-auto pr-1 text-xs sn-scrollbar-thin">
          {!selectedPrintout ? (
            <div className="rounded-[20px] border border-[var(--sn-glass-border)] bg-[var(--sn-surface-soft)] p-5 text-center text-[var(--sn-muted)]">
              No PDF printout on this page yet. Insert a PDF printout first.
            </div>
          ) : (
            <>
              {flattenedOneNoteWarning && (
                <div
                  data-testid="relink-flattened-warning"
                  className="flex items-start justify-between gap-3 rounded-[18px] border border-amber-500/35 bg-amber-500/10 px-3.5 py-2.5 text-[var(--sn-ink)]"
                >
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                    <div>
                      <span className="font-semibold">Flattened OneNote annotations detected:</span>{' '}
                      existing handwriting and highlights are baked into the OneNote export and do not lift automatically as editable ink.{' '}
                      <span className="font-medium">{selectedPrintout.fileName}</span> is preserved untouched as the source record.
                    </div>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {/* Source Printout & Original PDF Picker */}
                <div className="space-y-2.5 rounded-[20px] border border-[var(--sn-glass-border)] bg-[var(--sn-surface-soft)] p-3.5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-mono text-[10px] uppercase tracking-wider text-[var(--sn-subtle)]">
                        Preserved OneNote Source
                      </div>
                      <div className="mt-0.5 font-medium">{selectedPrintout.fileName}</div>
                      <div className="sn-tabular text-[11px] text-[var(--sn-muted)]">
                        {draftTransforms.length} source page(s)
                        {oldImageSpecs[0]?.ppiX ? ` · ~${oldImageSpecs[0].ppiX} PPI` : ''}
                      </div>
                    </div>
                    {sectionsSummary.length > 1 && (
                      <label className="text-right">
                        <span className="block font-mono text-[10px] uppercase tracking-wider text-[var(--sn-subtle)]">
                          Target Section
                        </span>
                        <select
                          data-testid="relink-section-select"
                          value={activeSectionName}
                          onChange={(e) => {
                            setSelectedSectionName(e.target.value);
                            setPreviewIdx(0);
                          }}
                          className="mt-0.5 rounded-xl border border-[var(--sn-glass-border)] bg-[var(--sn-glass-strong)] px-2.5 py-1 text-xs font-medium"
                        >
                          {sectionsSummary.map((s) => (
                            <option key={s.name} value={s.name}>
                              {s.name} ({s.count} pages)
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                  </div>

                  <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-[var(--sn-glass-border-strong)] bg-[var(--sn-glass-bg)] px-3 py-2.5 font-medium transition hover:border-[var(--sn-accent)]">
                    <FileUp className="h-4 w-4 text-[var(--sn-accent)]" />
                    <span className="truncate">
                      {newFileMeta ? `Selected: ${newFileMeta.name}` : 'Choose Original Vector PDF...'}
                    </span>
                    <input
                      data-testid="relink-file-input"
                      type="file"
                      accept=".pdf,application/pdf"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) void handleSelectNewPdf(f);
                      }}
                    />
                  </label>

                  <label className="flex cursor-pointer items-start gap-2 rounded-xl bg-[var(--sn-glass-bg)] px-2.5 py-2 text-[11px] text-[var(--sn-muted)]">
                    <input
                      data-testid="toggle-extract-locked-annotations"
                      type="checkbox"
                      checked={extractLockedAnnotations}
                      onChange={(e) => setExtractLockedAnnotations(e.target.checked)}
                      className="mt-0.5 h-3.5 w-3.5 accent-[var(--sn-accent)]"
                    />
                    <span>
                      <strong className="inline-flex items-center gap-1 text-[var(--sn-ink)]">
                        <Lock className="h-3 w-3 text-[var(--sn-accent)]" /> Extract locked annotation &amp; margin layer
                      </strong>{' '}
                      by diffing each OneNote page against the original rendered into its calibrated rect.
                    </span>
                  </label>
                </div>

                {/* Strict Section-Order Validation & Non-Standard Rects */}
                <div className="space-y-2 rounded-[20px] border border-[var(--sn-glass-border)] bg-[var(--sn-surface-soft)] p-3.5">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--sn-subtle)]">
                      Strict Section Page-Order Validation
                    </span>
                    <span className="sn-tabular font-mono text-[11px] text-[var(--sn-muted)]">
                      {activeSectionName}: {totalSectionPageCount} page(s)
                    </span>
                  </div>

                  {!newDoc ? (
                    <div className="rounded-xl border border-[var(--sn-glass-border)] bg-[var(--sn-glass-bg)] px-3 py-2 text-[11px] text-[var(--sn-muted)]">
                      Select the original course notes PDF to validate a strict 1:1 section order match ({activeSectionName} 1–{totalSectionPageCount}).
                    </div>
                  ) : countValidation?.ok ? (
                    <div
                      data-testid="relink-count-matched"
                      className="flex items-center gap-2 rounded-xl border border-emerald-500/35 bg-emerald-500/12 px-3 py-2 text-[11px] font-medium text-emerald-700 dark:text-emerald-300"
                    >
                      <CheckCircle2 className="h-4 w-4 shrink-0" />
                      <span>
                        Exact 1:1 match: <strong>{activeSectionName}</strong> pages 1–{totalSectionPageCount} → Original PDF pages 1–{newDoc.pageCount}
                      </span>
                    </div>
                  ) : (
                    <div
                      data-testid="relink-count-mismatch"
                      className="flex items-start gap-2 rounded-xl border border-red-500/40 bg-red-500/12 px-3 py-2 text-[11px] font-medium text-red-700 dark:text-red-300"
                    >
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                      <span>{countValidation?.error}</span>
                    </div>
                  )}

                  {nonStandardIndices.length > 0 && (
                    <div className="space-y-1">
                      <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--sn-subtle)]">
                        Non-Standard Per-Page Rects Detected ({nonStandardIndices.length})
                      </span>
                      <div className="flex flex-wrap gap-1">
                        {nonStandardIndices.slice(0, 14).map((idx) => {
                          const tf = activeSectionTransforms[idx];
                          return (
                            <button
                              key={tf.sourcePdfPageNum}
                              type="button"
                              data-testid={`relink-jump-page-${tf.pageOrder}`}
                              onClick={() => setPreviewIdx(idx)}
                              className={`sn-tabular rounded-full px-2 py-0.5 font-mono text-[10px] transition ${
                                previewIdx === idx
                                  ? 'bg-[var(--sn-accent)] text-white'
                                  : 'border border-[var(--sn-glass-border)] bg-[var(--sn-glass-bg)] text-[var(--sn-ink)] hover:border-[var(--sn-accent)]'
                              }`}
                            >
                              p.{tf.pageOrder} ({Math.round(tf.rectPt.x)},{Math.round(tf.rectPt.y)} {Math.round(tf.rectPt.width)}×{Math.round(tf.rectPt.height)})
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Per-Page Calibration Preview */}
              {activeTransform && (
                <div className="space-y-2.5 rounded-[22px] border border-[var(--sn-glass-border)] bg-[var(--sn-surface-soft)] p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--sn-subtle)]">
                        Calibration Preview
                      </span>
                      <div className="flex items-center gap-1 rounded-full bg-[var(--sn-glass-bg)] px-2 py-0.5">
                        <button
                          type="button"
                          disabled={previewIdx <= 0}
                          onClick={() => setPreviewIdx((i) => Math.max(0, i - 1))}
                          className="disabled:opacity-35"
                          aria-label="Previous preview page"
                        >
                          <ChevronLeft className="h-3.5 w-3.5" />
                        </button>
                        <input
                          data-testid="relink-page-input"
                          type="number"
                          min={1}
                          max={Math.max(1, activeSectionTransforms.length)}
                          value={previewIdx + 1}
                          onChange={(e) => {
                            const val = parseInt(e.target.value, 10);
                            if (Number.isFinite(val)) {
                              setPreviewIdx(
                                Math.max(0, Math.min(activeSectionTransforms.length - 1, val - 1)),
                              );
                            }
                          }}
                          className="sn-tabular w-12 rounded bg-transparent text-center font-mono text-[11px] outline-none"
                        />
                        <span className="sn-tabular font-mono text-[11px] text-[var(--sn-muted)]">
                          / {activeSectionTransforms.length}
                        </span>
                        <button
                          type="button"
                          disabled={previewIdx >= activeSectionTransforms.length - 1}
                          onClick={() =>
                            setPreviewIdx((i) =>
                              Math.min(activeSectionTransforms.length - 1, i + 1),
                            )
                          }
                          className="disabled:opacity-35"
                          aria-label="Next preview page"
                        >
                          <ChevronRight className="h-3.5 w-3.5" />
                        </button>
                      </div>

                      <span
                        data-testid="relink-rect-readout"
                        className="sn-tabular rounded-full bg-[var(--sn-glass-bg)] px-2.5 py-0.5 font-mono text-[10px] text-[var(--sn-muted)]"
                      >
                        rect x:{activeTransform.rectPt.x.toFixed(1)} y:{activeTransform.rectPt.y.toFixed(1)} w:{activeTransform.rectPt.width.toFixed(1)} h:{activeTransform.rectPt.height.toFixed(1)}pt · {scalePct}% · {activeTransform.detectionMethod}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2.5">
                      <label
                        title="Adjusts preview opacity only — confirmed relink always renders 100% original PDF"
                        className="flex items-center gap-1.5 text-[11px] text-[var(--sn-muted)]"
                      >
                        <span>Preview overlay {overlayOpacity}%</span>
                        <input
                          type="range"
                          min={0}
                          max={100}
                          value={overlayOpacity}
                          onChange={(e) => setOverlayOpacity(Number(e.target.value))}
                          className="w-20 accent-[var(--sn-accent)]"
                        />
                      </label>

                      <div className="flex items-center gap-1 font-mono text-[11px]">
                        <select
                          aria-label="Nudge step in points"
                          value={stepPt}
                          onChange={(e) => setStepPt(Number(e.target.value))}
                          className="rounded border border-[var(--sn-glass-border)] bg-[var(--sn-glass-bg)] px-1 py-0.5 text-[10px]"
                        >
                          <option value={0.5}>0.5pt</option>
                          <option value={1}>1pt</option>
                          <option value={3}>3pt</option>
                        </select>
                        <button
                          type="button"
                          onClick={() =>
                            updateActivePageRect((t) => ({
                              ...t,
                              detectionMethod: 'manual',
                              rectPt: { ...t.rectPt, x: Number((t.rectPt.x - stepPt).toFixed(2)) },
                            }))
                          }
                          aria-label="Nudge rect left"
                          className="rounded border border-[var(--sn-glass-border)] p-1"
                        >
                          <ArrowLeft className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            updateActivePageRect((t) => ({
                              ...t,
                              detectionMethod: 'manual',
                              rectPt: { ...t.rectPt, y: Number((t.rectPt.y - stepPt).toFixed(2)) },
                            }))
                          }
                          aria-label="Nudge rect up"
                          className="rounded border border-[var(--sn-glass-border)] p-1"
                        >
                          <ArrowUp className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            updateActivePageRect((t) => ({
                              ...t,
                              detectionMethod: 'manual',
                              rectPt: { ...t.rectPt, y: Number((t.rectPt.y + stepPt).toFixed(2)) },
                            }))
                          }
                          aria-label="Nudge rect down"
                          className="rounded border border-[var(--sn-glass-border)] p-1"
                        >
                          <ArrowDown className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            updateActivePageRect((t) => ({
                              ...t,
                              detectionMethod: 'manual',
                              rectPt: { ...t.rectPt, x: Number((t.rectPt.x + stepPt).toFixed(2)) },
                            }))
                          }
                          aria-label="Nudge rect right"
                          className="rounded border border-[var(--sn-glass-border)] p-1"
                        >
                          <ArrowRight className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            updateActivePageRect((t) => ({
                              ...t,
                              detectionMethod: 'manual',
                              rectPt: {
                                ...t.rectPt,
                                width: Number((t.rectPt.width * 0.995).toFixed(2)),
                                height: Number((t.rectPt.height * 0.995).toFixed(2)),
                              },
                            }))
                          }
                          title="Scale rect -0.5%"
                          aria-label="Scale rect smaller"
                          className="rounded border border-[var(--sn-glass-border)] p-1"
                        >
                          <Minimize2 className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            updateActivePageRect((t) => ({
                              ...t,
                              detectionMethod: 'manual',
                              rectPt: {
                                ...t.rectPt,
                                width: Number((t.rectPt.width * 1.005).toFixed(2)),
                                height: Number((t.rectPt.height * 1.005).toFixed(2)),
                              },
                            }))
                          }
                          title="Scale rect +0.5%"
                          aria-label="Scale rect larger"
                          className="rounded border border-[var(--sn-glass-border)] p-1"
                        >
                          <Maximize2 className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={resetActivePageRect}
                          title="Reset page rect to auto-detected"
                          aria-label="Reset page rect"
                          className="rounded border border-[var(--sn-glass-border)] p-1"
                        >
                          <RotateCcw className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Full A4 OneNote Frame + Original Page Positioned Strictly Inside rectPt */}
                  <div className="relative mx-auto flex max-h-[380px] justify-center overflow-auto rounded-xl border border-[var(--sn-glass-border)] bg-neutral-100 p-3">
                    <div
                      className="relative bg-white shadow-sm ring-1 ring-black/15"
                      style={{
                        width: '320px',
                        aspectRatio: `${activeTransform.sourcePageSizePt.width} / ${activeTransform.sourcePageSizePt.height}`,
                      }}
                    >
                      <canvas
                        ref={oldCanvasRef}
                        className="absolute inset-0 h-full w-full"
                      />
                      <div
                        data-testid="relink-rect-box"
                        style={{
                          left: `${(activeTransform.rectPt.x / activeTransform.sourcePageSizePt.width) * 100}%`,
                          top: `${(activeTransform.rectPt.y / activeTransform.sourcePageSizePt.height) * 100}%`,
                          width: `${(activeTransform.rectPt.width / activeTransform.sourcePageSizePt.width) * 100}%`,
                          height: `${(activeTransform.rectPt.height / activeTransform.sourcePageSizePt.height) * 100}%`,
                        }}
                        className="pointer-events-none absolute overflow-hidden ring-2 ring-emerald-500"
                      >
                        <canvas
                          ref={newCanvasRef}
                          style={{ opacity: overlayOpacity / 100 }}
                          className="h-full w-full object-fill"
                        />
                      </div>

                      <svg
                        viewBox={`0 0 ${previewOverlayStrokes.width} ${previewOverlayStrokes.height}`}
                        className="pointer-events-none absolute inset-0 h-full w-full"
                      >
                        {previewOverlayStrokes.strokes.map((s) => {
                          if (s.points.length === 0) return null;
                          const d = s.points
                            .map((pt, i) => `${i === 0 ? 'M' : 'L'}${pt.x.toFixed(1)},${pt.y.toFixed(1)}`)
                            .join(' ');
                          return (
                            <path
                              key={s.id}
                              d={d}
                              fill="none"
                              stroke={s.color}
                              strokeWidth={s.size}
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              opacity={s.tool === 'highlighter' ? 0.52 : s.opacity}
                            />
                          );
                        })}
                      </svg>
                    </div>
                  </div>
                </div>
              )}
            </>
          )}

          {extractProgress && (
            <div className="rounded-xl bg-[var(--sn-accent-soft)] px-3 py-2 text-xs font-medium text-[var(--sn-accent)]">
              {extractProgress}
            </div>
          )}

          {error && (
            <div className="rounded-xl bg-red-500/12 px-3 py-2 text-xs text-red-600 dark:text-red-400">
              {error}
            </div>
          )}
        </div>

        <div className="mt-3.5 flex items-center justify-between border-t border-[var(--sn-glass-border)] pt-3.5 text-xs">
          <span className="text-[var(--sn-muted)]">
            Preserved OneNote PDF remains intact; per-page calibrated transforms save on Confirm Relink.
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-[var(--sn-glass-border)] px-4 py-2 font-medium text-[var(--sn-muted)] hover:text-[var(--sn-ink)]"
            >
              Cancel
            </button>
            <button
              type="button"
              data-testid="confirm-relink-pdf"
              disabled={
                !newDoc ||
                !newFileMeta ||
                !selectedPrintout ||
                !countValidation?.ok ||
                busy
              }
              onClick={() => void handleConfirmRelink()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--sn-accent)] px-4 py-2 font-semibold text-white transition hover:brightness-105 disabled:opacity-45"
            >
              {busy ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
              Confirm Relink
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
