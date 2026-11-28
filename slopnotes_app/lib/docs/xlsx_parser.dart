import 'dart:math' as math;
import 'dart:typed_data';

import 'package:archive/archive.dart';
import 'package:xml/xml.dart';

import '../models/workspace.dart';

class XlsxSheetPage {
  const XlsxSheetPage({
    required this.index,
    required this.sheetName,
    required this.rows,
    this.widthPt = 842.0,
    this.heightPt = 595.0,
  });

  final int index;
  final String sheetName;
  final List<List<String>> rows;
  final double widthPt;
  final double heightPt;

  String get plainText => rows.map((r) => r.join(' | ')).join('\n');
}

class XlsxDocumentData {
  const XlsxDocumentData({
    required this.pages,
    required this.outline,
  });

  final List<XlsxSheetPage> pages;
  final List<OutlineEntry> outline;
}

class XlsxParser {
  static XlsxDocumentData parse(Uint8List bytes) {
    final archive = ZipDecoder().decodeBytes(bytes);
    final files = <String, ArchiveFile>{
      for (final f in archive.files)
        if (f.isFile) f.name.replaceAll('\\', '/'): f,
    };

    final sharedStrings = _parseSharedStrings(files['xl/sharedStrings.xml']);
    final sheetNames = _parseSheetNames(files['xl/workbook.xml']);

    final sheetPaths = files.keys
        .where((k) => RegExp(r'^xl/worksheets/sheet\d+\.xml$').hasMatch(k))
        .toList()
      ..sort((a, b) => _sheetNum(a).compareTo(_sheetNum(b)));

    final pages = <XlsxSheetPage>[];
    final outline = <OutlineEntry>[];

    for (var sIdx = 0; sIdx < sheetPaths.length; sIdx++) {
      final path = sheetPaths[sIdx];
      final doc = _readXml(files[path]);
      if (doc == null) continue;
      final name =
          sIdx < sheetNames.length ? sheetNames[sIdx] : 'Sheet ${sIdx + 1}';

      final grid = <int, Map<int, String>>{};
      var maxCol = 0;
      var maxRow = 0;

      for (final c in doc.findAllElements('c')) {
        final ref = c.getAttribute('r');
        if (ref == null) continue;
        final pos = _parseCellRef(ref);
        if (pos == null) continue;

        final type = c.getAttribute('t') ?? '';
        String val;
        if (type == 'inlineStr') {
          val = c.findAllElements('t').map((t) => t.innerText).join();
        } else {
          final vText = c.findElements('v').firstOrNull?.innerText ?? '';
          if (type == 's') {
            final idx = int.tryParse(vText);
            val = (idx != null && idx >= 0 && idx < sharedStrings.length)
                ? sharedStrings[idx]
                : vText;
          } else {
            val = vText;
          }
        }

        grid.putIfAbsent(pos.row, () => <int, String>{})[pos.col] = val;
        maxRow = math.max(maxRow, pos.row);
        maxCol = math.max(maxCol, pos.col);
      }

      final colCount = math.min(12, math.max(1, maxCol + 1));
      final allRows = <List<String>>[];
      for (var r = 0; r <= maxRow; r++) {
        final rowMap = grid[r];
        if (rowMap == null && allRows.isEmpty) continue;
        allRows.add(
          List<String>.generate(colCount, (c) => rowMap?[c] ?? ''),
        );
      }

      const rowsPerPage = 26;
      final startPage = pages.length + 1;
      outline.add(
        OutlineEntry(
          id: 'xlsx_s_$sIdx',
          title: name,
          pageNumber: startPage,
          level: 1,
          source: OutlineSource.contents,
        ),
      );

      if (allRows.isEmpty) {
        pages.add(
          XlsxSheetPage(
            index: pages.length + 1,
            sheetName: name,
            rows: const <List<String>>[],
          ),
        );
      } else {
        for (var offset = 0; offset < allRows.length; offset += rowsPerPage) {
          final slice = allRows.sublist(
            offset,
            math.min(allRows.length, offset + rowsPerPage),
          );
          pages.add(
            XlsxSheetPage(
              index: pages.length + 1,
              sheetName: name,
              rows: slice,
            ),
          );
        }
      }
    }

    if (pages.isEmpty) {
      pages.add(
        const XlsxSheetPage(
          index: 1,
          sheetName: 'Sheet 1',
          rows: <List<String>>[],
        ),
      );
    }

    return XlsxDocumentData(pages: pages, outline: outline);
  }

  static List<String> _parseSharedStrings(ArchiveFile? file) {
    final doc = _readXml(file);
    if (doc == null) return const <String>[];
    return <String>[
      for (final si in doc.findAllElements('si'))
        si.findAllElements('t').map((t) => t.innerText).join(),
    ];
  }

  static List<String> _parseSheetNames(ArchiveFile? file) {
    final doc = _readXml(file);
    if (doc == null) return const <String>[];
    return <String>[
      for (final sheet in doc.findAllElements('sheet'))
        sheet.getAttribute('name') ?? 'Sheet',
    ];
  }

  static ({int row, int col})? _parseCellRef(String ref) {
    final m = RegExp(r'^([A-Z]+)(\d+)$').firstMatch(ref.toUpperCase());
    if (m == null) return null;
    final colStr = m.group(1)!;
    final rowNum = int.tryParse(m.group(2)!);
    if (rowNum == null || rowNum < 1) return null;
    var col = 0;
    for (var i = 0; i < colStr.length; i++) {
      col = col * 26 + (colStr.codeUnitAt(i) - 64);
    }
    return (row: rowNum - 1, col: col - 1);
  }

  static XmlDocument? _readXml(ArchiveFile? file) {
    if (file == null) return null;
    try {
      return XmlDocument.parse(
        String.fromCharCodes(file.content as List<int>),
      );
    } catch (_) {
      return null;
    }
  }

  static int _sheetNum(String path) {
    final m = RegExp(r'sheet(\d+)\.xml$').firstMatch(path);
    return int.tryParse(m?.group(1) ?? '') ?? 0;
  }
}
