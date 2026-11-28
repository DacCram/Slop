import 'dart:async';
import 'dart:typed_data';
import 'dart:ui' as ui;

import 'package:material_ui/material_ui.dart';

import '../services/file_reader.dart';
import 'docx_parser.dart';
import 'pptx_parser.dart';
import 'xlsx_parser.dart';

/// Renders PPTX slides (including embedded images), DOCX pages, and XLSX sheets
/// cleanly onto a Flutter [Canvas] or into offscreen PNG bytes for tile caching
/// and PDF export.
class OfficeRenderer {
  static Future<Map<int, ui.Image>> decodeSlideImages(PptxSlide slide) async {
    final decoded = <int, ui.Image>{};
    for (var i = 0; i < slide.elements.length; i++) {
      final el = slide.elements[i];
      if (el is PptxImageElement) {
        try {
          final codec = await ui.instantiateImageCodec(el.bytes);
          final frame = await codec.getNextFrame();
          decoded[i] = frame.image;
        } catch (_) {
          // Skip unreadable embedded image.
        }
      }
    }
    return decoded;
  }

  static void paintPptxSlide(
    Canvas canvas,
    Size targetSize,
    PptxSlide slide, {
    Map<int, ui.Image>? decodedImages,
  }) {
    slide.paintToCanvas(canvas, targetSize);
    if (decodedImages == null || decodedImages.isEmpty) return;

    final sx = targetSize.width / slide.widthPt;
    final sy = targetSize.height / slide.heightPt;
    final scale = sx < sy ? sx : sy;

    canvas.save();
    canvas.scale(scale, scale);
    for (var i = 0; i < slide.elements.length; i++) {
      final el = slide.elements[i];
      final img = decodedImages[i];
      if (el is PptxImageElement && img != null) {
        final dst = Rect.fromLTWH(el.xPt, el.yPt, el.wPt, el.hPt);
        final src = Rect.fromLTWH(
          0,
          0,
          img.width.toDouble(),
          img.height.toDouble(),
        );
        canvas.drawImageRect(img, src, dst, Paint()..filterQuality = FilterQuality.high);
      }
    }
    canvas.restore();
  }

  static void paintDocxPage(
    Canvas canvas,
    Size targetSize,
    DocxPage page,
  ) {
    final sx = targetSize.width / page.widthPt;
    final sy = targetSize.height / page.heightPt;
    final scale = sx < sy ? sx : sy;

    canvas.save();
    canvas.drawRect(
      Offset.zero & targetSize,
      Paint()..color = Colors.white,
    );
    canvas.scale(scale, scale);

    var cursorY = 48.0;
    const leftMargin = 48.0;
    final maxW = page.widthPt - leftMargin * 2;

    for (final p in page.paragraphs) {
      if (cursorY > page.heightPt - 48) break;
      final fontSize = switch (p.headingLevel) {
        1 => 20.0,
        2 => 16.0,
        3 => 13.5,
        _ => 11.5,
      };
      final text = p.isBullet ? '•  ${p.text}' : p.text;
      if (text.trim().isEmpty) {
        cursorY += 10;
        continue;
      }
      final tp = TextPainter(
        text: TextSpan(
          text: text,
          style: TextStyle(
            fontSize: fontSize,
            fontWeight: p.bold || p.headingLevel > 0
                ? FontWeight.w700
                : FontWeight.w400,
            color: const Color(0xFF1E293B),
            height: 1.38,
          ),
        ),
        textDirection: TextDirection.ltr,
      )..layout(maxWidth: maxW);
      tp.paint(canvas, Offset(leftMargin + (p.isBullet ? 10 : 0), cursorY));
      cursorY += tp.height + (p.headingLevel > 0 ? 10 : 6);
    }

    for (final t in page.tables) {
      if (cursorY > page.heightPt - 64) break;
      for (var r = 0; r < t.rows.length; r++) {
        final cols = t.rows[r];
        final colW = maxW / cols.length;
        var rowH = 24.0;
        final painters = <TextPainter>[];
        for (final cell in cols) {
          final tp = TextPainter(
            text: TextSpan(
              text: cell,
              style: TextStyle(
                fontSize: 10,
                fontWeight: r == 0 ? FontWeight.w700 : FontWeight.w400,
                color: const Color(0xFF1E293B),
              ),
            ),
            textDirection: TextDirection.ltr,
          )..layout(maxWidth: (colW - 10).clamp(12.0, maxW));
          if (tp.height + 10 > rowH) rowH = tp.height + 10;
          painters.add(tp);
        }
        for (var c = 0; c < cols.length; c++) {
          final rect = Rect.fromLTWH(
            leftMargin + c * colW,
            cursorY,
            colW,
            rowH,
          );
          if (r == 0) {
            canvas.drawRect(rect, Paint()..color = const Color(0xFFF1F5F9));
          }
          canvas.drawRect(
            rect,
            Paint()
              ..color = const Color(0xFFCBD5E1)
              ..style = PaintingStyle.stroke
              ..strokeWidth = 0.8,
          );
          painters[c].paint(canvas, Offset(rect.left + 5, rect.top + 5));
        }
        cursorY += rowH;
      }
      cursorY += 12;
    }

    canvas.restore();
  }

  static void paintXlsxPage(
    Canvas canvas,
    Size targetSize,
    XlsxSheetPage page,
  ) {
    final sx = targetSize.width / page.widthPt;
    final sy = targetSize.height / page.heightPt;
    final scale = sx < sy ? sx : sy;

    canvas.save();
    canvas.drawRect(
      Offset.zero & targetSize,
      Paint()..color = Colors.white,
    );
    canvas.scale(scale, scale);

    const margin = 32.0;
    final headerTp = TextPainter(
      text: TextSpan(
        text: page.sheetName,
        style: const TextStyle(
          fontSize: 14,
          fontWeight: FontWeight.w700,
          color: Color(0xFF0F172A),
        ),
      ),
      textDirection: TextDirection.ltr,
    )..layout(maxWidth: page.widthPt - margin * 2);
    headerTp.paint(canvas, const Offset(margin, 20));

    if (page.rows.isNotEmpty) {
      final colCount = page.rows.first.length.clamp(1, 12);
      final tableW = page.widthPt - margin * 2;
      final colW = tableW / colCount;
      const rowH = 20.0;
      var y = 46.0;

      for (var r = 0; r < page.rows.length; r++) {
        final row = page.rows[r];
        for (var c = 0; c < colCount; c++) {
          final rect = Rect.fromLTWH(margin + c * colW, y, colW, rowH);
          if (r == 0) {
            canvas.drawRect(rect, Paint()..color = const Color(0xFFE2E8F0));
          }
          canvas.drawRect(
            rect,
            Paint()
              ..color = const Color(0xFFCBD5E1)
              ..style = PaintingStyle.stroke
              ..strokeWidth = 0.6,
          );
          final val = c < row.length ? row[c] : '';
          final tp = TextPainter(
            text: TextSpan(
              text: val,
              style: TextStyle(
                fontSize: 9.5,
                fontWeight: r == 0 ? FontWeight.w700 : FontWeight.w400,
                color: const Color(0xFF1E293B),
              ),
            ),
            maxLines: 1,
            ellipsis: '…',
            textDirection: TextDirection.ltr,
          )..layout(maxWidth: (colW - 6).clamp(8.0, tableW));
          tp.paint(canvas, Offset(rect.left + 3, rect.top + 4));
        }
        y += rowH;
      }
    }

    canvas.restore();
  }

  static Future<Uint8List> renderToPng({
    required double width,
    required double height,
    required void Function(Canvas canvas, Size size) painter,
    double pixelRatio = 1.5,
  }) async {
    final w = (width * pixelRatio).round().clamp(16, 4096);
    final h = (height * pixelRatio).round().clamp(16, 4096);
    final recorder = ui.PictureRecorder();
    final canvas = Canvas(recorder);
    canvas.scale(pixelRatio, pixelRatio);
    painter(canvas, Size(width, height));
    final picture = recorder.endRecording();
    final image = await picture.toImage(w, h);
    final bd = await image.toByteData(format: ui.ImageByteFormat.png);
    image.dispose();
    return bd?.buffer.asUint8List() ?? Uint8List(0);
  }
}

class OfficeDocumentCache {
  static final Map<String, PptxDocumentData> _pptx = <String, PptxDocumentData>{};
  static final Map<String, DocxDocumentData> _docx = <String, DocxDocumentData>{};
  static final Map<String, XlsxDocumentData> _xlsx = <String, XlsxDocumentData>{};

  static Future<PptxDocumentData> loadPptxBytes(
    String key,
    Uint8List bytes,
  ) async {
    final cached = _pptx[key];
    if (cached != null) return cached;
    final parsed = PptxParser.parse(bytes);
    _pptx[key] = parsed;
    return parsed;
  }

  static Future<DocxDocumentData> loadDocxBytes(
    String key,
    Uint8List bytes,
  ) async {
    final cached = _docx[key];
    if (cached != null) return cached;
    final parsed = DocxParser.parse(bytes);
    _docx[key] = parsed;
    return parsed;
  }

  static Future<XlsxDocumentData> loadXlsxBytes(
    String key,
    Uint8List bytes,
  ) async {
    final cached = _xlsx[key];
    if (cached != null) return cached;
    final parsed = XlsxParser.parse(bytes);
    _xlsx[key] = parsed;
    return parsed;
  }

  static Future<PptxDocumentData> loadPptx(String path) async {
    final cached = _pptx[path];
    if (cached != null) return cached;
    final bytes = await readLocalFileBytes(path);
    if (bytes == null) throw StateError('Missing PPTX file: $path');
    return loadPptxBytes(path, bytes);
  }

  static Future<DocxDocumentData> loadDocx(String path) async {
    final cached = _docx[path];
    if (cached != null) return cached;
    final bytes = await readLocalFileBytes(path);
    if (bytes == null) throw StateError('Missing DOCX file: $path');
    return loadDocxBytes(path, bytes);
  }

  static Future<XlsxDocumentData> loadXlsx(String path) async {
    final cached = _xlsx[path];
    if (cached != null) return cached;
    final bytes = await readLocalFileBytes(path);
    if (bytes == null) throw StateError('Missing XLSX file: $path');
    return loadXlsxBytes(path, bytes);
  }
}
