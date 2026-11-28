import 'dart:io';
import 'dart:math' as math;
import 'dart:ui' as ui;

import 'package:crypto/crypto.dart';
import 'package:path/path.dart' as p;
import 'package:path_provider/path_provider.dart';
import 'package:pdfx/pdfx.dart' as pdfx;

import '../models/workspace.dart';
import '../services/atomic_file.dart';
import '../services/native_bridge.dart';
import 'docx_parser.dart';
import 'outline_extractor.dart';
import 'pptx_parser.dart';
import 'xlsx_parser.dart';

class ImportedPrintoutResult {
  const ImportedPrintoutResult({
    required this.printout,
    required this.outline,
  });

  final PagePrintout printout;
  final List<OutlineEntry> outline;
}

class DocumentImporter {
  static Future<ImportedPrintoutResult> importFile(
    String sourcePath, {
    Directory? rootDirectory,
  }) async {
    final sourceFile = File(sourcePath);
    final bytes = await sourceFile.readAsBytes();
    final digest = sha256.convert(bytes).toString();
    final ext = p.extension(sourcePath).toLowerCase();
    final fileName = p.basename(sourcePath);

    final root = rootDirectory ?? await getApplicationDocumentsDirectory();
    final destFile = File(p.join(root.path, 'documents', '$digest$ext'));
    if (!await destFile.exists()) {
      await writeBytesAtomic(destFile, bytes);
    }

    final printoutId = 'pr_${DateTime.now().microsecondsSinceEpoch}';

    if (ext == '.pdf') {
      final doc = await pdfx.PdfDocument.openFile(destFile.path);
      final count = math.max(1, doc.pagesCount);
      final sizes = <PageSizeEntry>[];
      final sampleLimit = math.min(count, 200);
      for (var i = 1; i <= sampleLimit; i++) {
        final page = await doc.getPage(i);
        sizes.add(PageSizeEntry(widthPt: page.width, heightPt: page.height));
        await page.close();
      }
      while (sizes.length < count) {
        sizes.add(sizes.last);
      }
      await doc.close();

      var outline = <OutlineEntry>[];
      var extractedText = '';
      final nativeExtract = await NativeBridge.extractPdfOutlineAndText(
        destFile.path,
        maxPages: math.min(count, 250),
      );
      if (nativeExtract != null) {
        outline = OutlineExtractor.extractFromNativeResult(nativeExtract);
        final buf = StringBuffer();
        for (final pg in nativeExtract.pages.take(20)) {
          for (final line in pg.lines) {
            buf.write('${line.text} ');
          }
        }
        extractedText = buf.toString().trim();
      }

      return ImportedPrintoutResult(
        printout: PagePrintout(
          id: printoutId,
          kind: PrintoutKind.pdf,
          fileName: fileName,
          storedPath: destFile.path,
          sha256: digest,
          pageCount: count,
          pageSizes: sizes,
          extractedText: extractedText,
        ),
        outline: outline,
      );
    }

    if (ext == '.pptx') {
      final parsed = PptxParser.parse(bytes);
      final sizes = <PageSizeEntry>[
        for (final s in parsed.slides)
          PageSizeEntry(widthPt: s.widthPt, heightPt: s.heightPt),
      ];
      final text = parsed.slides.map((s) => s.plainText).join('\n');
      return ImportedPrintoutResult(
        printout: PagePrintout(
          id: printoutId,
          kind: PrintoutKind.pptx,
          fileName: fileName,
          storedPath: destFile.path,
          sha256: digest,
          pageCount: math.max(1, parsed.slides.length),
          pageSizes: sizes.isEmpty
              ? const <PageSizeEntry>[PageSizeEntry(widthPt: 960, heightPt: 540)]
              : sizes,
          extractedText: text,
        ),
        outline: parsed.toOutline(),
      );
    }

    if (ext == '.docx') {
      final parsed = DocxParser.parse(bytes);
      final sizes = <PageSizeEntry>[
        for (final pg in parsed.pages)
          PageSizeEntry(widthPt: pg.widthPt, heightPt: pg.heightPt),
      ];
      final text = parsed.pages.map((pg) => pg.plainText).join('\n');
      return ImportedPrintoutResult(
        printout: PagePrintout(
          id: printoutId,
          kind: PrintoutKind.docx,
          fileName: fileName,
          storedPath: destFile.path,
          sha256: digest,
          pageCount: math.max(1, parsed.pages.length),
          pageSizes: sizes,
          extractedText: text,
        ),
        outline: parsed.outline,
      );
    }

    if (ext == '.xlsx') {
      final parsed = XlsxParser.parse(bytes);
      final sizes = <PageSizeEntry>[
        for (final pg in parsed.pages)
          PageSizeEntry(widthPt: pg.widthPt, heightPt: pg.heightPt),
      ];
      final text = parsed.pages.map((pg) => pg.plainText).join('\n');
      return ImportedPrintoutResult(
        printout: PagePrintout(
          id: printoutId,
          kind: PrintoutKind.xlsx,
          fileName: fileName,
          storedPath: destFile.path,
          sha256: digest,
          pageCount: math.max(1, parsed.pages.length),
          pageSizes: sizes,
          extractedText: text,
        ),
        outline: parsed.outline,
      );
    }

    // Image printout (png/jpg/webp)
    var imgW = 595.0;
    var imgH = 842.0;
    try {
      final codec = await ui.instantiateImageCodec(bytes);
      final frame = await codec.getNextFrame();
      imgW = frame.image.width.toDouble();
      imgH = frame.image.height.toDouble();
      frame.image.dispose();
    } catch (_) {
      // Fallback to A4 proportions if codec fails in headless test.
    }

    return ImportedPrintoutResult(
      printout: PagePrintout(
        id: printoutId,
        kind: PrintoutKind.image,
        fileName: fileName,
        storedPath: destFile.path,
        sha256: digest,
        pageCount: 1,
        pageSizes: <PageSizeEntry>[PageSizeEntry(widthPt: imgW, heightPt: imgH)],
      ),
      outline: const <OutlineEntry>[],
    );
  }
}
