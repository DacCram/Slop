import 'dart:io';
import 'dart:math' as math;
import 'dart:typed_data';

import 'package:path/path.dart' as p;
import 'package:path_provider/path_provider.dart';
import 'package:pdf/pdf.dart';
import 'package:pdf/widgets.dart' as pw;
import 'package:pdfx/pdfx.dart' as pdfx;

import '../models/ink.dart';
import '../models/workspace.dart';
import '../services/atomic_file.dart';
import '../services/native_bridge.dart';
import '../docs/office_renderer.dart';

class PdfExporter {
  static Future<File> exportPageToPdf({
    required NotePage page,
    required InkDocument inkDoc,
    required List<TextBoxItem> textBoxes,
    required List<VectorShapeItem> vectorShapes,
    required List<AccountingShapeItem> accountingShapes,
    Directory? outputDirectory,
    bool shareAfterExport = true,
  }) async {
    final doc = pw.Document();

    if (page.printouts.isEmpty) {
      // Export single continuous canvas page with ink, text, shapes & accounting.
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
        );
      }
    }

    final bytes = await doc.save();
    final dir = outputDirectory ?? await getApplicationDocumentsDirectory();
    final safeTitle = page.title
        .replaceAll(RegExp(r'[^a-zA-Z0-9_-]+'), '_')
        .replaceAll(RegExp(r'^_+|_+$'), '');
    final name = safeTitle.isEmpty ? 'SlopNotes_Export' : safeTitle;
    final outFile = File(
      p.join(
        dir.path,
        'exports',
        '${name}_${DateTime.now().millisecondsSinceEpoch}.pdf',
      ),
    );
    await writeBytesAtomic(outFile, bytes);

    if (shareAfterExport) {
      await NativeBridge.shareFile(outFile.path, subject: page.title);
    }
    return outFile;
  }

  static Future<void> _appendPrintoutPages({
    required pw.Document doc,
    required PagePrintout printout,
    required InkDocument inkDoc,
    required List<TextBoxItem> textBoxes,
    required List<VectorShapeItem> vectorShapes,
    required List<AccountingShapeItem> accountingShapes,
  }) async {
    pdfx.PdfDocument? pdfDoc;
    if (printout.kind == PrintoutKind.pdf &&
        await File(printout.storedPath).exists()) {
      pdfDoc = await pdfx.PdfDocument.openFile(printout.storedPath);
    }

    final count = math.max(1, printout.pageCount);
    for (var i = 0; i < count; i++) {
      final sz = i < printout.pageSizes.length
          ? printout.pageSizes[i]
          : const PageSizeEntry(widthPt: 595, heightPt: 842);
      final w = sz.widthPt;
      final h = sz.heightPt;

      Uint8List? bgPng;
      if (pdfDoc != null) {
        final pdfPage = await pdfDoc.getPage(i + 1);
        final rendered = await pdfPage.render(
          width: (w * 1.5).roundToDouble(),
          height: (h * 1.5).roundToDouble(),
          format: pdfx.PdfPageImageFormat.png,
        );
        bgPng = rendered?.bytes;
        await pdfPage.close();
      } else if (printout.kind == PrintoutKind.pptx &&
          await File(printout.storedPath).exists()) {
        final pptx = await OfficeDocumentCache.loadPptx(printout.storedPath);
        if (i < pptx.slides.length) {
          final slide = pptx.slides[i];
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
      } else if (printout.kind == PrintoutKind.docx &&
          await File(printout.storedPath).exists()) {
        final docx = await OfficeDocumentCache.loadDocx(printout.storedPath);
        if (i < docx.pages.length) {
          bgPng = await OfficeRenderer.renderToPng(
            width: w,
            height: h,
            painter: (canvas, size) =>
                OfficeRenderer.paintDocxPage(canvas, size, docx.pages[i]),
          );
        }
      } else if (printout.kind == PrintoutKind.xlsx &&
          await File(printout.storedPath).exists()) {
        final xlsx = await OfficeDocumentCache.loadXlsx(printout.storedPath);
        if (i < xlsx.pages.length) {
          bgPng = await OfficeRenderer.renderToPng(
            width: w,
            height: h,
            painter: (canvas, size) =>
                OfficeRenderer.paintXlsxPage(canvas, size, xlsx.pages[i]),
          );
        }
      } else if (printout.kind == PrintoutKind.image &&
          await File(printout.storedPath).exists()) {
        bgPng = await File(printout.storedPath).readAsBytes();
      }

      final strokes = inkDoc.strokesForPage(i);
      final bgImage = bgPng != null && bgPng.isNotEmpty
          ? pw.MemoryImage(bgPng)
          : null;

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

    await pdfDoc?.close();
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
