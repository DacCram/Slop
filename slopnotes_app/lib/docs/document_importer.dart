import 'dart:math' as math;
import 'dart:typed_data';
import 'dart:ui' as ui;

import 'package:crypto/crypto.dart';
import 'package:path/path.dart' as p;
import 'package:pdfx/pdfx.dart' as pdfx;

import '../models/workspace.dart';
import '../services/file_reader.dart';
import '../services/native_bridge.dart';
import '../services/platform_storage.dart';
import 'docx_parser.dart';
import 'outline_extractor.dart';
import '../services/office_conversion_service.dart';
import 'pptx_parser.dart';
import 'xlsx_parser.dart';

class ImportedPrintoutResult {
  const ImportedPrintoutResult({
    required this.printout,
    required this.outline,
    this.conversion,
  });

  final PagePrintout printout;
  final List<OutlineEntry> outline;

  /// Present for Office imports: canonical PDF, client fallback or failed.
  final ConversionResult? conversion;
}

class DocumentImporter {
  static Future<ImportedPrintoutResult> importFile(
    String sourcePath, {
    PlatformStorage? storage,
  }) async {
    final bytes = await readLocalFileBytes(sourcePath);
    if (bytes == null) {
      throw StateError('Unable to read file at $sourcePath');
    }
    return importBytes(
      bytes: bytes,
      fileName: p.basename(sourcePath),
      storage: storage,
      nativeSourcePath: sourcePath,
    );
  }

  static Future<ImportedPrintoutResult> importBytes({
    required Uint8List bytes,
    required String fileName,
    PlatformStorage? storage,
    String? nativeSourcePath,
    OfficeConversionService? converter,
  }) async {
    final digest = sha256.convert(bytes).toString();
    final ext = p.extension(fileName).toLowerCase();
    final store = storage ?? createDefaultPlatformStorage();
    final relPath = 'documents/$digest$ext';

    if (!await store.exists(relPath)) {
      await store.writeBytes(relPath, bytes);
    }

    ConversionResult? conversion;
    if (converter != null && OfficeConversionService.isConvertible(fileName)) {
      conversion = await converter.convert(bytes: bytes, fileName: fileName);
    }

    final printoutId = 'pr_${DateTime.now().microsecondsSinceEpoch}';

    PagePrintout buildOfficePrintout({
      required PrintoutKind kind,
      required int pageCount,
      required List<PageSizeEntry> sizes,
      required String text,
    }) {
      final canonical = conversion;
      final useCanonical = canonical != null &&
          canonical.isServerPdf &&
          canonical.canonicalPath != null &&
          canonical.canonicalBlobId != null;
      return PagePrintout(
        id: printoutId,
        kind: kind,
        fileName: fileName,
        storedPath: useCanonical ? canonical.canonicalPath! : relPath,
        storageKey: useCanonical ? canonical.canonicalPath! : relPath,
        blobId: digest,
        canonicalPdfBlobId: useCanonical ? canonical.canonicalBlobId : null,
        sha256: digest,
        pageCount: useCanonical ? canonical.pageCount : pageCount,
        pageSizes: useCanonical ? canonical.pageSizes : sizes,
        extractedText: text,
        webMeta: conversion?.printoutMeta,
      );
    }

    if (ext == '.pdf') {
      final doc = await pdfx.PdfDocument.openData(bytes);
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
      if (nativeSourcePath != null) {
        final nativeExtract = await NativeBridge.extractPdfOutlineAndText(
          nativeSourcePath,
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
      }

      return ImportedPrintoutResult(
        printout: PagePrintout(
          id: printoutId,
          kind: PrintoutKind.pdf,
          fileName: fileName,
          storedPath: relPath,
          storageKey: relPath,
          blobId: digest,
          sha256: digest,
          pageCount: count,
          pageSizes: sizes,
          extractedText: extractedText,
        ),
        outline: outline,
        conversion: null,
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
        printout: buildOfficePrintout(
          kind: PrintoutKind.pptx,
          pageCount: math.max(1, parsed.slides.length),
          sizes: sizes.isEmpty
              ? const <PageSizeEntry>[PageSizeEntry(widthPt: 960, heightPt: 540)]
              : sizes,
          text: text,
        ),
        outline: parsed.toOutline(),
        conversion: conversion,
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
        printout: buildOfficePrintout(
          kind: PrintoutKind.docx,
          pageCount: math.max(1, parsed.pages.length),
          sizes: sizes,
          text: text,
        ),
        outline: parsed.outline,
        conversion: conversion,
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
        printout: buildOfficePrintout(
          kind: PrintoutKind.xlsx,
          pageCount: math.max(1, parsed.pages.length),
          sizes: sizes,
          text: text,
        ),
        outline: parsed.outline,
        conversion: conversion,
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
        storedPath: relPath,
        storageKey: relPath,
        blobId: digest,
        sha256: digest,
        pageCount: 1,
        pageSizes: <PageSizeEntry>[PageSizeEntry(widthPt: imgW, heightPt: imgH)],
      ),
      outline: const <OutlineEntry>[],
      conversion: null,
    );
  }
}
