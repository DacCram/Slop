import 'dart:math' as math;
import 'dart:typed_data';

import 'package:pdf/pdf.dart';
import 'package:pdf/widgets.dart' as pw;
import 'package:pdfx/pdfx.dart' as pdfx;

import '../docs/office_renderer.dart';
import '../models/ink.dart';
import '../models/workspace.dart';
import '../services/file_reader.dart';
import '../services/platform_storage.dart';

class PdfExporter {
  static Future<Uint8List> exportPageToPdfBytes({
    required NotePage page,
    required InkDocument inkDoc,
    required List<TextBoxItem> textBoxes,
    required List<VectorShapeItem> vectorShapes,
    required List<AccountingShapeItem> accountingShapes,
    PlatformStorage? storage,
  }) async {
    final doc = pw.Document();
    await appendPageToDocument(
      doc: doc,
      page: page,
      inkDoc: inkDoc,
      textBoxes: textBoxes,
      vectorShapes: vectorShapes,
      accountingShapes: accountingShapes,
      storage: storage,
    );
    return doc.save();
  }

  /// Appends one note page (blank sheet or every printout page, with ink,
  /// shapes and text) to [doc]. Used for single pages and whole notebooks.
  static Future<void> appendPageToDocument({
    required pw.Document doc,
    required NotePage page,
    required InkDocument inkDoc,
    required List<TextBoxItem> textBoxes,
    required List<VectorShapeItem> vectorShapes,
    required List<AccountingShapeItem> accountingShapes,
    PlatformStorage? storage,
  }) async {
    final store = storage ?? createDefaultPlatformStorage();

    if (page.printouts.isEmpty) {
      const pageW = 1190.0;
      const pageH = 1684.0;
      final strokes = inkDoc.strokesForPage(0);
      doc.addPage(
        pw.Page(
          pageFormat: const PdfPageFormat(pageW, pageH),
          build: (pw.Context ctx) {
            return pw.Stack(
              children: <pw.Widget>[
                pw.Positioned.fill(
                  child: pw.CustomPaint(
                    size: const PdfPoint(pageW, pageH),
                    painter: (PdfGraphics canvas, PdfPoint size) {
                      _drawStrokes(canvas, size, strokes, normalized: false);
                      _drawVectorShapes(canvas, size, vectorShapes);
                      _drawAccountingShapes(canvas, size, accountingShapes);
                    },
                  ),
                ),
                ..._buildTextBoxWidgets(textBoxes, pageH),
              ],
            );
          },
        ),
      );
    } else {
      for (final printout in page.printouts) {
        await _appendPrintoutPages(
          doc: doc,
          printout: printout,
          inkDoc: inkDoc,
          textBoxes: textBoxes,
          vectorShapes: vectorShapes,
          accountingShapes: accountingShapes,
          storage: store,
        );
      }
    }
  }

  static Future<String> exportPageToPdf({
    required NotePage page,
    required InkDocument inkDoc,
    required List<TextBoxItem> textBoxes,
    required List<VectorShapeItem> vectorShapes,
    required List<AccountingShapeItem> accountingShapes,
    PlatformStorage? storage,
    bool shareAfterExport = true,
  }) async {
    final store = storage ?? createDefaultPlatformStorage();
    final bytes = await exportPageToPdfBytes(
      page: page,
      inkDoc: inkDoc,
      textBoxes: textBoxes,
      vectorShapes: vectorShapes,
      accountingShapes: accountingShapes,
      storage: store,
    );

    final safeTitle = page.title
        .replaceAll(RegExp(r'[^a-zA-Z0-9_-]+'), '_')
        .replaceAll(RegExp(r'^_+|_+$'), '');
    final name = safeTitle.isEmpty ? 'SlopNotes_Export' : safeTitle;
    final fileName = '${name}_${DateTime.now().millisecondsSinceEpoch}.pdf';

    if (shareAfterExport) {
      final exported = await store.exportBytes(
        bytes: bytes,
        fileName: fileName,
        mimeType: 'application/pdf',
        subject: page.title,
      );
      return exported ?? fileName;
    }

    final relPath = 'exports/$fileName';
    await store.writeBytes(relPath, bytes);
    return relPath;
  }

  /// 300 DPI raster export used by the website's PNG option.
  static Future<Uint8List?> exportPageToPngBytes({
    required NotePage page,
    required InkDocument inkDoc,
    required List<TextBoxItem> textBoxes,
    required List<VectorShapeItem> vectorShapes,
    required List<AccountingShapeItem> accountingShapes,
    PlatformStorage? storage,
  }) async {
    final store = storage ?? createDefaultPlatformStorage();
    final pdfBytes = await exportPageToPdfBytes(
      page: page,
      inkDoc: inkDoc,
      textBoxes: textBoxes,
      vectorShapes: vectorShapes,
      accountingShapes: accountingShapes,
      storage: store,
    );
    pdfx.PdfDocument? doc;
    try {
      doc = await pdfx.PdfDocument.openData(pdfBytes);
      final pdfPage = await doc.getPage(1);
      try {
        final rendered = await pdfPage.render(
          width: 2480,
          height: 3508,
          format: pdfx.PdfPageImageFormat.png,
        );
        return rendered?.bytes;
      } finally {
        await pdfPage.close();
      }
    } finally {
      await doc?.close();
    }
  }

  static Future<Uint8List?> _readPrintoutBytes(
    PagePrintout pr,
    PlatformStorage store,
  ) async {
    if (pr.storageKey != null) {
      final fromKey = await store.readBytes(pr.storageKey!);
      if (fromKey != null) return fromKey;
    }
    if (pr.storedPath.isNotEmpty) {
      final fromRel = await store.readBytes(pr.storedPath);
      if (fromRel != null) return fromRel;
      final fromLocal = await readLocalFileBytes(pr.storedPath);
      if (fromLocal != null) return fromLocal;
    }
    return null;
  }

  static Future<void> _appendPrintoutPages({
    required pw.Document doc,
    required PagePrintout printout,
    required InkDocument inkDoc,
    required List<TextBoxItem> textBoxes,
    required List<VectorShapeItem> vectorShapes,
    required List<AccountingShapeItem> accountingShapes,
    required PlatformStorage storage,
  }) async {
    final bytes = await _readPrintoutBytes(printout, storage);
    pdfx.PdfDocument? pdfDoc;
    try {
      if (printout.kind == PrintoutKind.pdf &&
          bytes != null &&
          bytes.isNotEmpty) {
        pdfDoc = await pdfx.PdfDocument.openData(bytes);
      }

      final available = pdfDoc?.pagesCount ?? printout.pageCount;
      final sourceIndices = _sourcePageIndices(printout.pageRange, available);
      for (var i = 0; i < sourceIndices.length; i++) {
        final sourceIndex = sourceIndices[i];
        final sz = i < printout.pageSizes.length
            ? printout.pageSizes[i]
            : const PageSizeEntry(widthPt: 595, heightPt: 842);
        final w = sz.widthPt;
        final h = sz.heightPt;

        Uint8List? bgPng;
        if (pdfDoc != null) {
          final pdfPage = await pdfDoc.getPage(sourceIndex + 1);
          final rendered = await pdfPage.render(
            width: (w * 1.5).roundToDouble(),
            height: (h * 1.5).roundToDouble(),
            format: pdfx.PdfPageImageFormat.png,
          );
          bgPng = rendered?.bytes;
          await pdfPage.close();
        } else if (printout.kind == PrintoutKind.pptx && bytes != null) {
          final pptx = await OfficeDocumentCache.loadPptxBytes(printout.id, bytes);
          if (sourceIndex < pptx.slides.length) {
            final slide = pptx.slides[sourceIndex];
            final imgs = await OfficeRenderer.decodeSlideImages(slide);
            bgPng = await OfficeRenderer.renderToPng(
              width: w,
              height: h,
              painter: (canvas, size) => OfficeRenderer.paintPptxSlide(
                canvas,
                size,
                slide,
                decodedImages: imgs,
              ),
            );
            for (final img in imgs.values) {
              img.dispose();
            }
          }
        } else if (printout.kind == PrintoutKind.docx && bytes != null) {
          final docx = await OfficeDocumentCache.loadDocxBytes(printout.id, bytes);
          if (sourceIndex < docx.pages.length) {
            bgPng = await OfficeRenderer.renderToPng(
              width: w,
              height: h,
              painter: (canvas, size) => OfficeRenderer.paintDocxPage(
                canvas,
                size,
                docx.pages[sourceIndex],
              ),
            );
          }
        } else if (printout.kind == PrintoutKind.xlsx && bytes != null) {
          final xlsx = await OfficeDocumentCache.loadXlsxBytes(printout.id, bytes);
          if (sourceIndex < xlsx.pages.length) {
            bgPng = await OfficeRenderer.renderToPng(
              width: w,
              height: h,
              painter: (canvas, size) => OfficeRenderer.paintXlsxPage(
                canvas,
                size,
                xlsx.pages[sourceIndex],
              ),
            );
          }
        } else if (printout.kind == PrintoutKind.image && bytes != null) {
          bgPng = bytes;
        }

        // Ink and overlays are stored in document-local page order, not by
        // the source PDF page number selected by `pageRange`.
        final strokes = inkDoc.strokesForPage(i);
        final bgImage =
            bgPng != null && bgPng.isNotEmpty ? pw.MemoryImage(bgPng) : null;

        doc.addPage(
          pw.Page(
            pageFormat: PdfPageFormat(w, h),
            build: (pw.Context ctx) {
              return pw.Stack(
                children: <pw.Widget>[
                  if (bgImage != null)
                    pw.Positioned.fill(
                      child: pw.Image(bgImage, fit: pw.BoxFit.contain),
                    ),
                  pw.Positioned.fill(
                    child: pw.CustomPaint(
                      size: PdfPoint(w, h),
                      painter: (PdfGraphics canvas, PdfPoint size) {
                        _drawStrokes(canvas, size, strokes, normalized: true);
                        if (i == 0) {
                          _drawVectorShapes(canvas, size, vectorShapes);
                          _drawAccountingShapes(canvas, size, accountingShapes);
                        }
                      },
                    ),
                  ),
                  if (i == 0) ..._buildTextBoxWidgets(textBoxes, h),
                ],
              );
            },
          ),
        );
      }
    } finally {
      await pdfDoc?.close();
    }
  }

  /// `pageRange` is a 1-based inclusive source-page range preserved from the
  /// website snapshot. Returns clamped 0-based source page indices.
  static List<int> _sourcePageIndices(List<int>? range, int available) {
    final total = math.max(1, available);
    if (range == null || range.length < 2) {
      return List<int>.generate(total, (i) => i);
    }
    var start = range[0] - 1;
    var end = range[1] - 1;
    if (start > end) {
      final swap = start;
      start = end;
      end = swap;
    }
    start = start.clamp(0, total - 1);
    end = end.clamp(start, total - 1);
    return List<int>.generate(end - start + 1, (i) => start + i);
  }

  static void _drawStrokes(
    PdfGraphics canvas,
    PdfPoint size,
    List<InkStroke> strokes, {
    required bool normalized,
  }) {
    for (final s in strokes) {
      if (s.points.isEmpty) continue;
      final r = ((s.colorArgb >> 16) & 0xFF) / 255.0;
      final g = ((s.colorArgb >> 8) & 0xFF) / 255.0;
      final b = (s.colorArgb & 0xFF) / 255.0;
      final a = s.tool == InkTool.highlighter
          ? 0.36
          : ((s.colorArgb >> 24) & 0xFF) / 255.0;

      canvas.saveContext();
      canvas.setStrokeColor(PdfColor(r, g, b, a));
      canvas.setLineCap(PdfLineCap.round);
      canvas.setLineJoin(PdfLineJoin.round);

      final baseW = normalized ? s.width * size.x : s.width * 1000.0;
      canvas.setLineWidth(baseW.clamp(0.8, 36.0));

      final first = s.points.first;
      final startX = normalized ? first.x * size.x : first.x * 1000.0;
      final startY =
          size.y - (normalized ? first.y * size.y : first.y * 1000.0);
      canvas.moveTo(startX, startY);
      for (final pt in s.points.skip(1)) {
        final px = normalized ? pt.x * size.x : pt.x * 1000.0;
        final py = size.y - (normalized ? pt.y * size.y : pt.y * 1000.0);
        canvas.lineTo(px, py);
      }
      canvas.strokePath();
      canvas.restoreContext();
    }
  }

  static void _drawVectorShapes(
    PdfGraphics canvas,
    PdfPoint size,
    List<VectorShapeItem> shapes,
  ) {
    for (final sh in shapes) {
      canvas.saveContext();
      canvas.setStrokeColor(const PdfColor(0.1, 0.1, 0.1));
      canvas.setLineWidth(sh.strokeWidth);
      final yBottom = size.y - (sh.y + sh.height);
      if (sh.kind == VectorShapeKind.ellipse) {
        canvas.drawEllipse(
          sh.x + sh.width / 2,
          yBottom + sh.height / 2,
          sh.width / 2,
          sh.height / 2,
        );
      } else {
        canvas.drawRect(sh.x, yBottom, sh.width, sh.height);
      }
      canvas.strokePath();
      canvas.restoreContext();
    }
  }

  static void _drawAccountingShapes(
    PdfGraphics canvas,
    PdfPoint size,
    List<AccountingShapeItem> shapes,
  ) {
    for (final acc in shapes) {
      canvas.saveContext();
      canvas.setStrokeColor(const PdfColor(0.2, 0.2, 0.25));
      canvas.setLineWidth(1.2);
      final topY = size.y - acc.y;
      final bottomY = size.y - (acc.y + acc.height);
      canvas.drawRect(acc.x, bottomY, acc.width, acc.height);
      canvas.strokePath();
      if (acc.kind == AccountingShapeKind.tAccount) {
        canvas.moveTo(acc.x, topY - 34);
        canvas.lineTo(acc.x + acc.width, topY - 34);
        canvas.moveTo(acc.x + acc.width / 2, topY - 34);
        canvas.lineTo(acc.x + acc.width / 2, bottomY);
        canvas.strokePath();
      }
      canvas.restoreContext();
    }
  }

  static List<pw.Widget> _buildTextBoxWidgets(
    List<TextBoxItem> textBoxes,
    double pageH,
  ) {
    return <pw.Widget>[
      for (final tb in textBoxes)
        if (tb.text.trim().isNotEmpty)
          pw.Positioned(
            left: tb.x,
            top: tb.y.clamp(0.0, math.max(0.0, pageH - 24)),
            child: pw.Text(
              tb.text,
              style: pw.TextStyle(
                fontSize: tb.fontSize,
                fontWeight: tb.bold ? pw.FontWeight.bold : pw.FontWeight.normal,
              ),
            ),
          ),
    ];
  }
}
