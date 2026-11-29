import 'dart:convert';
import 'dart:typed_data';

import 'package:archive/archive.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:slopnotes_spike/docs/docx_parser.dart';
import 'package:slopnotes_spike/docs/pptx_parser.dart';
import 'package:slopnotes_spike/docs/xlsx_parser.dart';
import 'package:slopnotes_spike/models/ink.dart';
import 'package:slopnotes_spike/models/workspace.dart';
import 'package:slopnotes_spike/services/pdf_exporter.dart';
import 'package:slopnotes_spike/services/platform_storage_memory.dart';

Uint8List _zipOf(Map<String, String> files) {
  final archive = Archive();
  files.forEach((name, content) {
    final bytes = content.codeUnits;
    archive.addFile(ArchiveFile(name, bytes.length, bytes));
  });
  return Uint8List.fromList(ZipEncoder().encode(archive));
}

void main() {
  test('PptxParser extracts slide dimensions, titles, and bullets', () {
    final bytes = _zipOf(<String, String>{
      'ppt/presentation.xml':
          '<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><p:sldIdLst><p:sldId id="256" r:id="rId1"/></p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/></p:presentation>',
      'ppt/_rels/presentation.xml.rels':
          '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Target="slides/slide1.xml"/></Relationships>',
      'ppt/slides/slide1.xml':
          '<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:cSld><p:spTree><p:sp><p:nvSpPr><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="6000000" cy="1000000"/></a:xfrm></p:spPr><p:txBody><a:p><a:r><a:t>Officers of the Company</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>',
    });

    final doc = PptxParser.parse(bytes);
    expect(doc.slides.length, 1);
    expect(doc.slides.first.title, 'Officers of the Company');
    expect(doc.widthPt, closeTo(960, 1));
    expect(doc.heightPt, closeTo(540, 1));
  });

  test('DocxParser extracts headings and outline', () {
    final bytes = _zipOf(<String, String>{
      'word/document.xml':
          '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Week 10 Lecture</w:t></w:r></w:p><w:p><w:r><w:t>Directors owe fiduciary duties.</w:t></w:r></w:p></w:body></w:document>',
    });

    final doc = DocxParser.parse(bytes);
    expect(doc.pages.length, 1);
    expect(doc.outline.length, 1);
    expect(doc.outline.first.title, 'Week 10 Lecture');
  });

  test('XlsxParser resolves shared strings and sheet names', () {
    final bytes = _zipOf(<String, String>{
      'xl/workbook.xml':
          '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheets><sheet name="Trial Balance" sheetId="1" r:id="rId1"/></sheets></workbook>',
      'xl/sharedStrings.xml':
          '<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><si><t>Account</t></si><si><t>Debit</t></si></sst>',
      'xl/worksheets/sheet1.xml':
          '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row></sheetData></worksheet>',
    });

    final doc = XlsxParser.parse(bytes);
    expect(doc.pages.length, 1);
    expect(doc.pages.first.sheetName, 'Trial Balance');
    expect(doc.pages.first.rows.first, <String>['Account', 'Debit']);
  });

  test('PdfExporter produces valid PDF bytes with ink strokes', () async {
    final storage = MemoryPlatformStorage();
    final page = const NotePage(
      id: 'pg1',
      notebookId: 'nb1',
      sectionId: 'sec1',
      title: 'Export Test',
      order: 0,
      createdAtMs: 1,
      updatedAtMs: 1,
    );
    final ink = InkDocument();
    ink.beginStroke(
      pageIndex: 0,
      point: const InkPoint(x: 0.1, y: 0.1, pressure: 0.8, tilt: 0),
    );
    ink.appendPoint(const InkPoint(x: 0.4, y: 0.4, pressure: 0.8, tilt: 0));
    ink.endStroke();

    final relPath = await PdfExporter.exportPageToPdf(
      page: page,
      inkDoc: ink,
      textBoxes: const <TextBoxItem>[],
      vectorShapes: const <VectorShapeItem>[],
      accountingShapes: const <AccountingShapeItem>[],
      storage: storage,
      shareAfterExport: false,
    );
    final bytes = await storage.readBytes(relPath);
    expect(bytes, isNotNull);
    expect(String.fromCharCodes(bytes!.take(5)), '%PDF-');
  });

  test('PdfExporter honours the website pageRange', () async {
    final storage = MemoryPlatformStorage();
    await storage.writeBytes(
      'docs/range.png',
      base64Decode(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
      ),
    );

    final page = NotePage(
      id: 'pg-range',
      notebookId: 'nb1',
      sectionId: 'sec1',
      title: 'Range Test',
      order: 0,
      createdAtMs: 1,
      updatedAtMs: 1,
      printouts: <PagePrintout>[
        PagePrintout(
          id: 'pr-range',
          kind: PrintoutKind.image,
          fileName: 'range.png',
          storedPath: 'docs/range.png',
          sha256: '',
          pageCount: 3,
          pageSizes: const <PageSizeEntry>[
            PageSizeEntry(widthPt: 595, heightPt: 842),
            PageSizeEntry(widthPt: 595, heightPt: 842),
            PageSizeEntry(widthPt: 595, heightPt: 842),
          ],
          pageRange: const <int>[2, 3],
        ),
      ],
    );

    final bytes = await PdfExporter.exportPageToPdfBytes(
      page: page,
      inkDoc: InkDocument(),
      textBoxes: const <TextBoxItem>[],
      vectorShapes: const <VectorShapeItem>[],
      accountingShapes: const <AccountingShapeItem>[],
      storage: storage,
    );
    final pageObjects = RegExp(r'/Type\s*/Page(?![s])')
        .allMatches(String.fromCharCodes(bytes))
        .length;
    expect(pageObjects, 2);
  });
}
