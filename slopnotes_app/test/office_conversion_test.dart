import 'dart:convert';
import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:slopnotes_spike/models/workspace.dart';
import 'package:slopnotes_spike/services/office_conversion_service.dart';
import 'package:slopnotes_spike/services/platform_storage_memory.dart';

final Uint8List _officeBytes = Uint8List.fromList(
  const <int>[0x50, 0x4b, 0x03, 0x04, 1, 2, 3],
);
final Uint8List _pdfBytes = Uint8List.fromList(
  utf8.encode('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF\n'),
);

Future<(int, List<PageSizeEntry>)?> _fakeValidator(Uint8List bytes) async {
  final hasMagic = bytes.length >= 5 &&
      bytes[0] == 0x25 &&
      bytes[1] == 0x50 &&
      bytes[2] == 0x44 &&
      bytes[3] == 0x46 &&
      bytes[4] == 0x2d;
  if (!hasMagic) return null;
  return (
    2,
    <PageSizeEntry>[
      const PageSizeEntry(widthPt: 960, heightPt: 540),
      const PageSizeEntry(widthPt: 960, heightPt: 540),
    ]
  );
}

void main() {
  test('authenticated conversion stores canonical PDF and original Office blob',
      () async {
    final storage = MemoryPlatformStorage();
    http.Request? captured;
    final client = MockClient((http.Request request) async {
      captured = request;
      return http.Response.bytes(
        _pdfBytes,
        200,
        headers: <String, String>{'Content-Type': 'application/pdf'},
      );
    });
    final service = OfficeConversionService(
      storage: storage,
      workerOrigin: 'https://worker.example/',
      authToken: 'notes-token',
      client: client,
      pdfValidator: _fakeValidator,
    );

    final res = await service.convert(
      bytes: _officeBytes,
      fileName: 'lw1lbs-week1.pptx',
    );

    expect(captured!.url.path, '/api/convert');
    expect(captured!.headers['Authorization'], 'Bearer notes-token');
    expect(captured!.headers['Content-Type'], contains('multipart/form-data'));
    expect(utf8.decode(captured!.bodyBytes), contains('lw1lbs-week1.pptx'));
    expect(res.isServerPdf, isTrue);
    expect(res.pageCount, 2);
    expect(res.pageSizes.first.widthPt, 960);
    expect(res.canonicalPath, endsWith('.pdf'));
    expect(res.originalPath, endsWith('.pptx'));
    expect(await storage.exists(res.canonicalPath!), isTrue);
    expect(await storage.exists(res.originalPath!), isTrue);
    expect(res.label, 'Converted PDF');
    expect(
      res.printoutMeta['originalOfficeBlobPath'],
      res.originalPath,
    );
  });

  test('client fallback is labelled as preview only and stores no canonical PDF',
      () async {
    final storage = MemoryPlatformStorage();
    final client = MockClient((http.Request request) async {
      return http.Response(
        jsonEncode(<String, Object?>{'mode': 'client-fallback', 'supported': true}),
        200,
        headers: <String, String>{'Content-Type': 'application/json'},
      );
    });
    final service = OfficeConversionService(
      storage: storage,
      workerOrigin: 'https://worker.example',
      authToken: 'notes-token',
      client: client,
      pdfValidator: _fakeValidator,
    );

    final res = await service.convert(
      bytes: _officeBytes,
      fileName: 'report.docx',
    );
    expect(res.isFallback, isTrue);
    expect(res.canRetry, isFalse);
    expect(res.label, 'Fallback preview only');
    expect(res.canonicalPath, isNull);
    expect(await storage.exists(res.originalPath!), isTrue);
  });

  test('non-PDF bytes and invalid PDFs are rejected', () async {
    final storage = MemoryPlatformStorage();
    final client = MockClient((http.Request request) async {
      return http.Response.bytes(
        Uint8List.fromList(utf8.encode('not a pdf')),
        200,
        headers: <String, String>{'Content-Type': 'application/pdf'},
      );
    });
    final service = OfficeConversionService(
      storage: storage,
      workerOrigin: 'https://worker.example',
      authToken: 'notes-token',
      client: client,
      pdfValidator: _fakeValidator,
    );
    final res = await service.convert(
      bytes: _officeBytes,
      fileName: 'sheet.xlsx',
    );
    expect(res.mode, ConversionMode.failed);
    expect(res.canonicalPath, isNull);
    expect(res.error, isNotNull);
  });

  test('failed conversions queue and retry updates the canonical PDF', () async {
    final storage = MemoryPlatformStorage();
    var calls = 0;
    final client = MockClient((http.Request request) async {
      calls++;
      if (calls == 1) return http.Response('offline', 503);
      return http.Response.bytes(
        _pdfBytes,
        200,
        headers: <String, String>{'Content-Type': 'application/pdf'},
      );
    });
    final service = OfficeConversionService(
      storage: storage,
      workerOrigin: 'https://worker.example',
      authToken: 'notes-token',
      client: client,
      pdfValidator: _fakeValidator,
    );

    final failed = await service.convert(
      bytes: _officeBytes,
      fileName: 'slides.pptx',
    );
    expect(failed.canRetry, isTrue);
    await service.enqueue(
      ConversionJob(
        pageId: 'pg_1',
        printoutId: 'pr_1',
        originalPath: failed.originalPath!,
        fileName: 'slides.pptx',
        lastError: failed.error,
      ),
    );
    expect(await service.loadQueue(), hasLength(1));

    final retried = await service.retry(
      (await service.loadQueue()).single,
    );
    expect(retried.isServerPdf, isTrue);
    await service.remove('pg_1', 'pr_1');
    expect(await service.loadQueue(), isEmpty);
    expect(calls, 2);
  });
}
