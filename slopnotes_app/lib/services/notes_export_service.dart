import 'dart:convert';
import 'dart:typed_data';

import 'package:archive/archive.dart';
import 'package:pdf/widgets.dart' as pw;

import '../models/workspace.dart';
import 'pdf_exporter.dart';
import 'platform_storage.dart';
import 'workspace_store.dart';

/// Website-compatible export formats that do not require a backend.
class NotesExportService {
  NotesExportService._();

  static String _csvCell(String value) {
    final needsQuotes = value.contains(',') ||
        value.contains('"') ||
        value.contains('\n') ||
        value.contains('\r');
    final escaped = value.replaceAll('"', '""');
    return needsQuotes ? '"$escaped"' : escaped;
  }

  /// Slopcards CSV: one question/answer row per outline chapter or text box.
  static String slopcardsCsv(NotePage page, PagePayload payload) {
    final rows = <List<String>>[
      <String>['Front', 'Back', 'Source'],
    ];
    for (final entry in payload.outline) {
      rows.add(<String>[
        '${entry.title} (p.${entry.pageNumber})',
        page.title,
        'outline',
      ]);
    }
    for (final box in payload.textBoxes) {
      final text = box.text.trim();
      if (text.isEmpty) continue;
      final split = text.indexOf('::');
      if (split > 0) {
        rows.add(<String>[
          text.substring(0, split).trim(),
          text.substring(split + 2).trim(),
          'text box',
        ]);
      } else {
        rows.add(<String>[text, '', 'text box']);
      }
    }
    return rows.map((r) => r.map(_csvCell).join(',')).join('\r\n');
  }

  /// A portable, human-readable vector export of the visible page.
  static String pageSvg(NotePage page, PagePayload payload) {
    const w = 1190.0;
    const h = 1684.0;
    final buf = StringBuffer()
      ..writeln('<svg xmlns="http://www.w3.org/2000/svg" '
          'viewBox="0 0 ${w.toStringAsFixed(0)} ${h.toStringAsFixed(0)}" '
          'width="${w.toStringAsFixed(0)}" height="${h.toStringAsFixed(0)}">')
      ..writeln('<rect width="100%" height="100%" fill="#FBF6EA"/>');
    for (final stroke in payload.inkDoc.strokesForPage(0)) {
      if (stroke.points.isEmpty) continue;
      final path = stroke.points
          .map((p) =>
              '${p.x * w >= 0 ? (p.x * w).toStringAsFixed(1) : '0'} '
              '${(p.y * h).toStringAsFixed(1)}')
          .join(' L ');
      final color = '#${(stroke.colorArgb & 0xFFFFFF).toRadixString(16).padLeft(6, '0')}';
      final sw = (stroke.width * w).clamp(0.5, 60.0);
      buf.writeln('<path d="M $path" fill="none" stroke="$color" '
          'stroke-width="${sw.toStringAsFixed(2)}" '
          'stroke-linecap="round" stroke-linejoin="round"/>');
    }
    for (final box in payload.textBoxes) {
      final text = const HtmlEscape().convert(box.text);
      final fill = const HtmlEscape().convert(box.colorHex);
      buf.writeln('<text x="${box.x.toStringAsFixed(1)}" '
          'y="${box.y.toStringAsFixed(1)}" fill="$fill" '
          'font-size="${box.fontSize.toStringAsFixed(1)}">$text</text>');
    }
    buf.writeln('<!-- ${const HtmlEscape().convert(page.title)} -->');
    buf.writeln('</svg>');
    return buf.toString();
  }

  /// Website "Whole notebook PDF": every page of the notebook, in order, in
  /// one PDF document.
  static Future<Uint8List> notebookPdf({
    required WorkspaceStore workspace,
    required String notebookId,
    required PlatformStorage storage,
  }) async {
    final doc = pw.Document();
    for (final page in workspace.pagesForNotebook(notebookId)) {
      final payload = await workspace.loadPagePayload(page.id);
      await PdfExporter.appendPageToDocument(
        doc: doc,
        page: page,
        inkDoc: payload.inkDoc,
        textBoxes: payload.textBoxes,
        vectorShapes: payload.vectorShapes,
        accountingShapes: payload.accountingShapes,
        storage: storage,
      );
    }
    return doc.save();
  }

  /// Whole-notebook export uses one PDF per page inside a ZIP so no page is
  /// silently dropped by the renderer.
  static Future<Uint8List> notebookPdfZip({
    required WorkspaceStore workspace,
    required String notebookId,
    required String notebookTitle,
    required PlatformStorage storage,
  }) async {
    final archive = Archive();
    final pages = workspace.pagesForNotebook(notebookId);
    var index = 0;
    for (final page in pages) {
      index++;
      final payload = await workspace.loadPagePayload(page.id);
      final bytes = await PdfExporter.exportPageToPdfBytes(
        page: page,
        inkDoc: payload.inkDoc,
        textBoxes: payload.textBoxes,
        vectorShapes: payload.vectorShapes,
        accountingShapes: payload.accountingShapes,
        storage: storage,
      );
      final safe = page.title
          .replaceAll(RegExp(r'[^a-zA-Z0-9_-]+'), '_')
          .replaceAll(RegExp(r'^_+|_+$'), '');
      archive.addFile(
        ArchiveFile(
          '${index.toString().padLeft(2, '0')}_${safe.isEmpty ? 'page' : safe}.pdf',
          bytes.length,
          bytes,
        ),
      );
    }
    return Uint8List.fromList(ZipEncoder().encode(archive));
  }
}
