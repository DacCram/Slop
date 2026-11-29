import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:archive/archive.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:slopnotes_spike/docs/document_importer.dart';
import 'package:slopnotes_spike/models/workspace.dart';
import 'package:slopnotes_spike/services/office_conversion_service.dart';
import 'package:slopnotes_spike/services/platform_storage_memory.dart';

final Uint8List _pdfBytes = Uint8List.fromList(
  utf8.encode('%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n'),
);

Uint8List _zipOf(Map<String, String> files) {
  final archive = Archive();
  files.forEach((name, content) {
    final bytes = utf8.encode(content);
    archive.addFile(ArchiveFile(name, bytes.length, bytes));
  });
  return Uint8List.fromList(ZipEncoder().encode(archive));
}

OfficeConversionService _serverConverter(
  MemoryPlatformStorage storage,
  http.Client client,
) =>
    OfficeConversionService(
      storage: storage,
      workerOrigin: 'https://worker.example',
      authToken: 'notes-token',
      client: client,
      pdfValidator: (bytes) async => (
        2,
        const <PageSizeEntry>[
          PageSizeEntry(widthPt: 960, heightPt: 540),
          PageSizeEntry(widthPt: 960, heightPt: 540),
        ]
      ),
    );

void main() {
  test('real PPTX sample converts to canonical PDF and keeps original blob',
      () async {
    final source = File('../public-notes/samples/lw1lbs-week1.pptx');
    expect(source.existsSync(), isTrue, reason: 'real website sample fixture');
    final bytes = source.readAsBytesSync();
    expect(bytes.length, greaterThan(1000));

    final storage = MemoryPlatformStorage();
    final client = MockClient((http.Request request) async {
      expect(request.url.path, '/api/convert');
      expect(request.headers['Authorization'], 'Bearer notes-token');
      expect(
        String.fromCharCodes(request.bodyBytes.take(200)),
        contains('lw1lbs-week1.pptx'),
      );
      return http.Response.bytes(
        _pdfBytes,
        200,
        headers: <String, String>{'content-type': 'application/pdf'},
      );
    });

    final result = await DocumentImporter.importBytes(
      bytes: bytes,
      fileName: 'lw1lbs-week1.pptx',
      storage: storage,
      converter: _serverConverter(storage, client),
    );

    expect(result.printout.kind, PrintoutKind.pptx);
    expect(result.printout.blobId, isNotNull);
    expect(result.printout.canonicalPdfBlobId, isNotNull);
    expect(result.printout.storedPath, endsWith('.pdf'));
    expect(result.printout.pageCount, 2);
    expect(
      result.printout.webMeta!['conversionMode'],
      ConversionMode.serverPdf.name,
    );
    expect(result.conversion!.label, 'Converted PDF');
    expect(result.outline, isNotEmpty, reason: 'real PPTX has slide titles');
    expect(await storage.exists(result.printout.storedPath), isTrue);
    expect(
      await storage.exists(
        result.printout.webMeta!['originalOfficeBlobPath']! as String,
      ),
      isTrue,
    );
  });

  test('real-format DOCX and XLSX imports use canonical PDFs', () async {
    final storage = MemoryPlatformStorage();
    final client = MockClient((http.Request request) async {
      return http.Response.bytes(
        _pdfBytes,
        200,
        headers: <String, String>{'content-type': 'application/pdf'},
      );
    });
    final converter = _serverConverter(storage, client);

    final docx = _zipOf(<String, String>{
      'word/document.xml':
          '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Week 10 Lecture</w:t></w:r></w:p></w:body></w:document>',
    });
    final docxResult = await DocumentImporter.importBytes(
      bytes: docx,
      fileName: 'week10.docx',
      storage: storage,
      converter: converter,
    );
    expect(docxResult.printout.kind, PrintoutKind.docx);
    expect(docxResult.printout.storedPath, endsWith('.pdf'));
    expect(docxResult.printout.canonicalPdfBlobId, isNotNull);
    expect(docxResult.outline.first.title, 'Week 10 Lecture');

    final xlsx = _zipOf(<String, String>{
      'xl/workbook.xml':
          '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Trial Balance" sheetId="1" r:id="rId1"/></sheets></workbook>',
      'xl/sharedStrings.xml':
          '<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><si><t>Account</t></si></sst>',
      'xl/worksheets/sheet1.xml':
          '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c></row></sheetData></worksheet>',
    });
    final xlsxResult = await DocumentImporter.importBytes(
      bytes: xlsx,
      fileName: 'ledger.xlsx',
      storage: storage,
      converter: converter,
    );
    expect(xlsxResult.printout.kind, PrintoutKind.xlsx);
    expect(xlsxResult.printout.storedPath, endsWith('.pdf'));
    expect(xlsxResult.printout.canonicalPdfBlobId, isNotNull);
    expect(xlsxResult.outline.first.title, contains('Trial Balance'));
  });

  test('fallback Office import keeps the OOXML blob and labels preview only',
      () async {
    final storage = MemoryPlatformStorage();
    final client = MockClient((http.Request request) async {
      return http.Response(
        jsonEncode(<String, Object?>{
          'mode': 'client-fallback',
          'supported': true,
        }),
        200,
        headers: <String, String>{'content-type': 'application/json'},
      );
    });
    final bytes = _zipOf(<String, String>{
      'word/document.xml':
          '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Body</w:t></w:r></w:p></w:body></w:document>',
    });
    final result = await DocumentImporter.importBytes(
      bytes: bytes,
      fileName: 'notes.docx',
      storage: storage,
      converter: _serverConverter(storage, client),
    );
    expect(result.printout.storedPath, endsWith('.docx'));
    expect(result.printout.canonicalPdfBlobId, isNull);
    expect(result.conversion!.label, 'Fallback preview only');
    expect(result.printout.webMeta!['conversionLabel'], 'Fallback preview only');
  });
}
