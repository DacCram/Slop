import 'dart:typed_data';

import 'package:archive/archive.dart';
import 'package:xml/xml.dart';

import '../models/workspace.dart';

class DocxParagraphBlock {
  const DocxParagraphBlock({
    required this.text,
    this.headingLevel = 0,
    this.bold = false,
    this.isBullet = false,
    this.pageBreakBefore = false,
  });

  final String text;
  final int headingLevel;
  final bool bold;
  final bool isBullet;
  final bool pageBreakBefore;
}

class DocxTableBlock {
  const DocxTableBlock({required this.rows});
  final List<List<String>> rows;
}

class DocxPage {
  const DocxPage({
    required this.index,
    required this.paragraphs,
    required this.tables,
    this.widthPt = 595.0,
    this.heightPt = 842.0,
  });

  final int index;
  final List<DocxParagraphBlock> paragraphs;
  final List<DocxTableBlock> tables;
  final double widthPt;
  final double heightPt;

  String get plainText {
    final buf = StringBuffer();
    for (final p in paragraphs) {
      if (p.text.trim().isNotEmpty) buf.writeln(p.text.trim());
    }
    for (final t in tables) {
      for (final row in t.rows) {
        buf.writeln(row.join(' | '));
      }
    }
    return buf.toString();
  }
}

class DocxDocumentData {
  const DocxDocumentData({
    required this.pages,
    required this.outline,
  });

  final List<DocxPage> pages;
  final List<OutlineEntry> outline;
}

class DocxParser {
  static DocxDocumentData parse(Uint8List bytes) {
    final archive = ZipDecoder().decodeBytes(bytes);
    final docFile = archive.files
        .where((f) => f.isFile && f.name.replaceAll('\\', '/') == 'word/document.xml')
        .firstOrNull;
    if (docFile == null) {
      return const DocxDocumentData(
        pages: <DocxPage>[
          DocxPage(index: 1, paragraphs: <DocxParagraphBlock>[], tables: <DocxTableBlock>[]),
        ],
        outline: <OutlineEntry>[],
      );
    }

    final doc = XmlDocument.parse(
      String.fromCharCodes(docFile.content as List<int>),
    );
    final body = doc.findAllElements('w:body').firstOrNull;
    if (body == null) {
      return const DocxDocumentData(
        pages: <DocxPage>[
          DocxPage(index: 1, paragraphs: <DocxParagraphBlock>[], tables: <DocxTableBlock>[]),
        ],
        outline: <OutlineEntry>[],
      );
    }

    final blocks = <_DocxRawBlock>[];
    for (final child in body.children.whereType<XmlElement>()) {
      if (child.name.local == 'p') {
        final pPr = child.findElements('w:pPr').firstOrNull;
        final pStyle = pPr
                ?.findElements('w:pStyle')
                .firstOrNull
                ?.getAttribute('w:val') ??
            '';
        var headingLevel = 0;
        if (pStyle.startsWith('Heading1') || pStyle == 'Title') {
          headingLevel = 1;
        } else if (pStyle.startsWith('Heading2')) {
          headingLevel = 2;
        } else if (pStyle.startsWith('Heading3')) {
          headingLevel = 3;
        }
        final isBullet = pPr?.findElements('w:numPr').isNotEmpty ?? false;
        final hasBreak = child
            .findAllElements('w:br')
            .any((b) => b.getAttribute('w:type') == 'page');

        final text = child.findAllElements('w:t').map((t) => t.innerText).join();
        final isBold = headingLevel > 0 ||
            child.findAllElements('w:b').isNotEmpty;

        blocks.add(
          _DocxRawBlock.paragraph(
            DocxParagraphBlock(
              text: text,
              headingLevel: headingLevel,
              bold: isBold,
              isBullet: isBullet,
              pageBreakBefore: hasBreak,
            ),
          ),
        );
      } else if (child.name.local == 'tbl') {
        final rows = <List<String>>[];
        for (final tr in child.findElements('w:tr')) {
          final cells = <String>[];
          for (final tc in tr.findElements('w:tc')) {
            final text = tc
                .findAllElements('w:t')
                .map((t) => t.innerText)
                .join(' ')
                .trim();
            cells.add(text);
          }
          if (cells.isNotEmpty) rows.add(cells);
        }
        if (rows.isNotEmpty) {
          blocks.add(_DocxRawBlock.table(DocxTableBlock(rows: rows)));
        }
      }
    }

    // Paginate cleanly onto A4 pages (595x842 pt) respecting explicit page breaks.
    final pages = <DocxPage>[];
    final outline = <OutlineEntry>[];
    var currentParagraphs = <DocxParagraphBlock>[];
    var currentTables = <DocxTableBlock>[];
    var estLines = 0;

    void flushPage() {
      pages.add(
        DocxPage(
          index: pages.length + 1,
          paragraphs: List<DocxParagraphBlock>.of(currentParagraphs),
          tables: List<DocxTableBlock>.of(currentTables),
        ),
      );
      currentParagraphs = <DocxParagraphBlock>[];
      currentTables = <DocxTableBlock>[];
      estLines = 0;
    }

    for (final b in blocks) {
      if (b.paragraph != null) {
        final p = b.paragraph!;
        if (p.pageBreakBefore &&
            (currentParagraphs.isNotEmpty || currentTables.isNotEmpty)) {
          flushPage();
        }
        final needed = 1 + (p.text.length / 72).ceil();
        if (estLines + needed > 42 &&
            (currentParagraphs.isNotEmpty || currentTables.isNotEmpty)) {
          flushPage();
        }
        currentParagraphs.add(p);
        estLines += needed;
        if (p.headingLevel == 1 && p.text.trim().isNotEmpty) {
          outline.add(
            OutlineEntry(
              id: 'docx_h_${outline.length}',
              title: p.text.trim(),
              pageNumber: pages.length + 1,
              level: 1,
              source: OutlineSource.contents,
            ),
          );
        }
      } else if (b.table != null) {
        final t = b.table!;
        final needed = t.rows.length * 2 + 2;
        if (estLines + needed > 42 &&
            (currentParagraphs.isNotEmpty || currentTables.isNotEmpty)) {
          flushPage();
        }
        currentTables.add(t);
        estLines += needed;
      }
    }

    if (currentParagraphs.isNotEmpty ||
        currentTables.isNotEmpty ||
        pages.isEmpty) {
      flushPage();
    }

    return DocxDocumentData(pages: pages, outline: outline);
  }
}

class _DocxRawBlock {
  const _DocxRawBlock._({this.paragraph, this.table});
  factory _DocxRawBlock.paragraph(DocxParagraphBlock p) =>
      _DocxRawBlock._(paragraph: p);
  factory _DocxRawBlock.table(DocxTableBlock t) => _DocxRawBlock._(table: t);

  final DocxParagraphBlock? paragraph;
  final DocxTableBlock? table;
}
