import 'dart:typed_data';

import 'package:archive/archive.dart';
import 'package:material_ui/material_ui.dart';
import 'package:xml/xml.dart';

import '../models/workspace.dart';
import '../theme/slop_theme.dart';

class PptxTextRun {
  const PptxTextRun({
    required this.text,
    this.fontSizePt = 16.0,
    this.bold = false,
    this.italic = false,
    this.colorHex = '#1E293B',
  });

  final String text;
  final double fontSizePt;
  final bool bold;
  final bool italic;
  final String colorHex;
}

class PptxParagraph {
  const PptxParagraph({
    required this.runs,
    this.level = 0,
    this.hasBullet = false,
    this.align = TextAlign.left,
  });

  final List<PptxTextRun> runs;
  final int level;
  final bool hasBullet;
  final TextAlign align;

  String get plainText => runs.map((r) => r.text).join();
}

sealed class PptxElement {
  const PptxElement({
    required this.xPt,
    required this.yPt,
    required this.wPt,
    required this.hPt,
  });

  final double xPt;
  final double yPt;
  final double wPt;
  final double hPt;
}

class PptxShapeElement extends PptxElement {
  const PptxShapeElement({
    required super.xPt,
    required super.yPt,
    required super.wPt,
    required super.hPt,
    required this.paragraphs,
    this.fillHex,
    this.strokeHex,
    this.strokeWidthPt = 1.0,
    this.isTitle = false,
  });

  final List<PptxParagraph> paragraphs;
  final String? fillHex;
  final String? strokeHex;
  final double strokeWidthPt;
  final bool isTitle;
}

class PptxImageElement extends PptxElement {
  const PptxImageElement({
    required super.xPt,
    required super.yPt,
    required super.wPt,
    required super.hPt,
    required this.bytes,
  });

  final Uint8List bytes;
}

class PptxTableCellData {
  const PptxTableCellData({
    required this.text,
    this.fillHex,
    this.bold = false,
  });

  final String text;
  final String? fillHex;
  final bool bold;
}

class PptxTableElement extends PptxElement {
  const PptxTableElement({
    required super.xPt,
    required super.yPt,
    required super.wPt,
    required super.hPt,
    required this.rows,
  });

  final List<List<PptxTableCellData>> rows;
}

class PptxSlide {
  const PptxSlide({
    required this.index,
    required this.title,
    required this.widthPt,
    required this.heightPt,
    required this.backgroundHex,
    required this.elements,
  });

  final int index;
  final String title;
  final double widthPt;
  final double heightPt;
  final String backgroundHex;
  final List<PptxElement> elements;

  String get plainText {
    final buf = StringBuffer();
    for (final el in elements) {
      if (el is PptxShapeElement) {
        for (final p in el.paragraphs) {
          final t = p.plainText.trim();
          if (t.isNotEmpty) buf.writeln(t);
        }
      } else if (el is PptxTableElement) {
        for (final row in el.rows) {
          buf.writeln(row.map((c) => c.text).join(' | '));
        }
      }
    }
    return buf.toString();
  }
}

class PptxDocumentData {
  const PptxDocumentData({
    required this.slides,
    required this.widthPt,
    required this.heightPt,
  });

  final List<PptxSlide> slides;
  final double widthPt;
  final double heightPt;

  List<OutlineEntry> toOutline() {
    final entries = <OutlineEntry>[];
    for (final s in slides) {
      final clean = s.title.trim();
      if (clean.isEmpty) continue;
      entries.add(
        OutlineEntry(
          id: 'pptx_s_${s.index}',
          title: '${s.index}. $clean',
          pageNumber: s.index,
          level: 1,
          source: OutlineSource.pptxSlide,
        ),
      );
    }
    return entries;
  }
}

class PptxParser {
  static const double _emuPerPt = 12700.0;

  static PptxDocumentData parse(Uint8List bytes) {
    final archive = ZipDecoder().decodeBytes(bytes);
    final files = <String, ArchiveFile>{
      for (final f in archive.files)
        if (f.isFile) f.name.replaceAll('\\', '/'): f,
    };

    var widthPt = 960.0;
    var heightPt = 540.0;
    final themeColors = _parseThemeColors(files);

    final slidePaths = <String>[];
    final presXml = _readXml(files['ppt/presentation.xml']);
    final presRels = _parseRels(files['ppt/_rels/presentation.xml.rels']);

    if (presXml != null) {
      final sldSz = presXml.findAllElements('p:sldSz').firstOrNull ??
          presXml.findAllElements('sldSz').firstOrNull;
      if (sldSz != null) {
        final cx = double.tryParse(sldSz.getAttribute('cx') ?? '');
        final cy = double.tryParse(sldSz.getAttribute('cy') ?? '');
        if (cx != null && cy != null && cx > 0 && cy > 0) {
          widthPt = cx / _emuPerPt;
          heightPt = cy / _emuPerPt;
        }
      }
      for (final sldId in presXml.findAllElements('p:sldId')) {
        final rId = sldId.getAttribute('r:id');
        if (rId != null && presRels[rId] != null) {
          slidePaths.add(_resolveTarget('ppt/presentation.xml', presRels[rId]!));
        }
      }
    }

    if (slidePaths.isEmpty) {
      final fallback = files.keys
          .where((k) => RegExp(r'^ppt/slides/slide\d+\.xml$').hasMatch(k))
          .toList()
        ..sort((a, b) => _extractSlideNum(a).compareTo(_extractSlideNum(b)));
      slidePaths.addAll(fallback);
    }

    final slides = <PptxSlide>[];
    for (var i = 0; i < slidePaths.length; i++) {
      final slidePath = slidePaths[i];
      final slideDoc = _readXml(files[slidePath]);
      if (slideDoc == null) continue;
      final relsPath = _relsPathFor(slidePath);
      final slideRels = _parseRels(files[relsPath]);

      var bgHex = '#FFFFFF';
      final bgPr = slideDoc.findAllElements('p:bgPr').firstOrNull;
      if (bgPr != null) {
        bgHex = _extractSolidColor(bgPr, themeColors) ?? bgHex;
      }

      final elements = <PptxElement>[];
      String? titleText;

      final spTree = slideDoc.findAllElements('p:spTree').firstOrNull;
      if (spTree != null) {
        for (final node in spTree.children.whereType<XmlElement>()) {
          final localName = node.name.local;
          if (localName == 'sp') {
            final sp = _parseShape(node, themeColors);
            if (sp != null) {
              elements.add(sp);
              if (titleText == null && sp.isTitle) {
                final t = sp.paragraphs.map((p) => p.plainText).join(' ').trim();
                if (t.isNotEmpty) titleText = t;
              }
            }
          } else if (localName == 'pic') {
            final pic = _parsePicture(node, slidePath, slideRels, files);
            if (pic != null) elements.add(pic);
          } else if (localName == 'graphicFrame') {
            final tbl = _parseTableFrame(node, themeColors);
            if (tbl != null) elements.add(tbl);
          }
        }
      }

      titleText ??= _fallbackSlideTitle(elements, i + 1);
      slides.add(
        PptxSlide(
          index: i + 1,
          title: titleText,
          widthPt: widthPt,
          heightPt: heightPt,
          backgroundHex: bgHex,
          elements: elements,
        ),
      );
    }

    return PptxDocumentData(
      slides: slides,
      widthPt: widthPt,
      heightPt: heightPt,
    );
  }

  static PptxShapeElement? _parseShape(
    XmlElement sp,
    Map<String, String> themeColors,
  ) {
    final xfrm = sp.findAllElements('a:xfrm').firstOrNull;
    final box = _parseXfrm(xfrm);
    if (box == null) return null;

    final ph = sp.findAllElements('p:ph').firstOrNull;
    final phType = ph?.getAttribute('type') ?? '';
    final isTitle = phType == 'title' || phType == 'ctrTitle';

    final spPr = sp.findAllElements('p:spPr').firstOrNull;
    String? fillHex;
    String? strokeHex;
    var strokeW = 1.0;
    if (spPr != null) {
      final solid = spPr.children
          .whereType<XmlElement>()
          .where((e) => e.name.local == 'solidFill')
          .firstOrNull;
      if (solid != null) {
        fillHex = _extractColorNode(solid, themeColors);
      }
      final ln = spPr.findAllElements('a:ln').firstOrNull;
      if (ln != null) {
        strokeHex = _extractSolidColor(ln, themeColors);
        final wEmu = double.tryParse(ln.getAttribute('w') ?? '');
        if (wEmu != null) strokeW = (wEmu / _emuPerPt).clamp(0.5, 8.0);
      }
    }

    final paragraphs = <PptxParagraph>[];
    final txBody = sp.findAllElements('p:txBody').firstOrNull;
    if (txBody != null) {
      for (final pEl in txBody.findElements('a:p')) {
        final pPr = pEl.findElements('a:pPr').firstOrNull;
        final lvl = int.tryParse(pPr?.getAttribute('lvl') ?? '0') ?? 0;
        final hasBuNone = pPr?.findElements('a:buNone').isNotEmpty ?? false;
        final hasBuChar = pPr?.findElements('a:buChar').isNotEmpty ?? false;
        final hasBuAuto = pPr?.findElements('a:buAutoNum').isNotEmpty ?? false;
        final hasBullet =
            !hasBuNone && (hasBuChar || hasBuAuto || (!isTitle && lvl > 0));
        final algn = pPr?.getAttribute('algn') ?? 'l';
        final align = switch (algn) {
          'ctr' => TextAlign.center,
          'r' => TextAlign.right,
          _ => TextAlign.left,
        };

        final runs = <PptxTextRun>[];
        for (final rEl in pEl.findElements('a:r')) {
          final text = rEl.findElements('a:t').firstOrNull?.innerText ?? '';
          if (text.isEmpty) continue;
          final rPr = rEl.findElements('a:rPr').firstOrNull;
          final sz = double.tryParse(rPr?.getAttribute('sz') ?? '');
          final fontSizePt = sz != null ? sz / 100.0 : (isTitle ? 28.0 : 16.0);
          final bold = rPr?.getAttribute('b') == '1' || isTitle;
          final italic = rPr?.getAttribute('i') == '1';
          final colorHex = (rPr != null
                  ? _extractSolidColor(rPr, themeColors)
                  : null) ??
              '#1E293B';
          runs.add(
            PptxTextRun(
              text: text,
              fontSizePt: fontSizePt,
              bold: bold,
              italic: italic,
              colorHex: colorHex,
            ),
          );
        }
        if (runs.isNotEmpty) {
          paragraphs.add(
            PptxParagraph(
              runs: runs,
              level: lvl,
              hasBullet: hasBullet,
              align: align,
            ),
          );
        }
      }
    }

    if (paragraphs.isEmpty && fillHex == null && strokeHex == null) {
      return null;
    }

    return PptxShapeElement(
      xPt: box.left,
      yPt: box.top,
      wPt: box.width,
      hPt: box.height,
      paragraphs: paragraphs,
      fillHex: fillHex,
      strokeHex: strokeHex,
      strokeWidthPt: strokeW,
      isTitle: isTitle,
    );
  }

  static PptxImageElement? _parsePicture(
    XmlElement pic,
    String slidePath,
    Map<String, String> slideRels,
    Map<String, ArchiveFile> files,
  ) {
    final xfrm = pic.findAllElements('a:xfrm').firstOrNull;
    final box = _parseXfrm(xfrm);
    if (box == null) return null;
    final blip = pic.findAllElements('a:blip').firstOrNull;
    final rId = blip?.getAttribute('r:embed');
    if (rId == null || slideRels[rId] == null) return null;
    final imgPath = _resolveTarget(slidePath, slideRels[rId]!);
    final file = files[imgPath];
    if (file == null) return null;
    return PptxImageElement(
      xPt: box.left,
      yPt: box.top,
      wPt: box.width,
      hPt: box.height,
      bytes: Uint8List.fromList(file.content as List<int>),
    );
  }

  static PptxTableElement? _parseTableFrame(
    XmlElement frame,
    Map<String, String> themeColors,
  ) {
    final xfrm = frame.findAllElements('p:xfrm').firstOrNull ??
        frame.findAllElements('a:xfrm').firstOrNull;
    final box = _parseXfrm(xfrm);
    if (box == null) return null;
    final tbl = frame.findAllElements('a:tbl').firstOrNull;
    if (tbl == null) return null;

    final rows = <List<PptxTableCellData>>[];
    for (final tr in tbl.findElements('a:tr')) {
      final rowCells = <PptxTableCellData>[];
      for (final tc in tr.findElements('a:tc')) {
        final txBody = tc.findElements('a:txBody').firstOrNull ??
            tc.findAllElements('a:txBody').firstOrNull;
        final paraLines = <String>[];
        if (txBody != null) {
          for (final pEl in txBody.findElements('a:p')) {
            final pPr = pEl.findElements('a:pPr').firstOrNull;
            final hasBuNone = pPr?.findElements('a:buNone').isNotEmpty ?? false;
            final buChar =
                pPr?.findElements('a:buChar').firstOrNull?.getAttribute('char');
            final hasBuAuto =
                pPr?.findElements('a:buAutoNum').isNotEmpty ?? false;
            final lvl = int.tryParse(pPr?.getAttribute('lvl') ?? '0') ?? 0;
            final line = pEl
                .findAllElements('a:t')
                .map((t) => t.innerText)
                .join()
                .trim();
            if (line.isEmpty) continue;
            final hasBullet =
                !hasBuNone && (buChar != null || hasBuAuto || lvl > 0);
            final prefix = hasBullet ? '${buChar ?? '•'} ' : '';
            paraLines.add('$prefix$line');
          }
        }
        final text = paraLines.isNotEmpty
            ? paraLines.join('\n')
            : tc
                .findAllElements('a:t')
                .map((t) => t.innerText)
                .join(' ')
                .trim();
        final tcPr = tc.findElements('a:tcPr').firstOrNull;
        final fill =
            tcPr != null ? _extractSolidColor(tcPr, themeColors) : null;
        rowCells.add(
          PptxTableCellData(
            text: text,
            fillHex: fill,
            bold: rows.isEmpty,
          ),
        );
      }
      if (rowCells.isNotEmpty) rows.add(rowCells);
    }
    if (rows.isEmpty) return null;
    return PptxTableElement(
      xPt: box.left,
      yPt: box.top,
      wPt: box.width,
      hPt: box.height,
      rows: rows,
    );
  }

  static Rect? _parseXfrm(XmlElement? xfrm) {
    if (xfrm == null) return null;
    final off = xfrm.findElements('a:off').firstOrNull;
    final ext = xfrm.findElements('a:ext').firstOrNull;
    if (off == null || ext == null) return null;
    final x = (double.tryParse(off.getAttribute('x') ?? '') ?? 0) / _emuPerPt;
    final y = (double.tryParse(off.getAttribute('y') ?? '') ?? 0) / _emuPerPt;
    final w = (double.tryParse(ext.getAttribute('cx') ?? '') ?? 0) / _emuPerPt;
    final h = (double.tryParse(ext.getAttribute('cy') ?? '') ?? 0) / _emuPerPt;
    if (w <= 0 || h <= 0) return null;
    return Rect.fromLTWH(x, y, w, h);
  }

  static Map<String, String> _parseThemeColors(Map<String, ArchiveFile> files) {
    final map = <String, String>{
      'dk1': '#1E293B',
      'lt1': '#FFFFFF',
      'dk2': '#334155',
      'lt2': '#F1F5F9',
      'accent1': '#2563EB',
      'accent2': '#DC2626',
      'accent3': '#16A34A',
      'accent4': '#D97706',
      'accent5': '#7C3AED',
      'accent6': '#0891B2',
    };
    final themeDoc = _readXml(files['ppt/theme/theme1.xml']);
    if (themeDoc == null) return map;
    final clrScheme = themeDoc.findAllElements('a:clrScheme').firstOrNull;
    if (clrScheme == null) return map;
    for (final child in clrScheme.children.whereType<XmlElement>()) {
      final srgb = child.findAllElements('a:srgbClr').firstOrNull;
      final sys = child.findAllElements('a:sysClr').firstOrNull;
      final val = srgb?.getAttribute('val') ?? sys?.getAttribute('lastClr');
      if (val != null && val.length == 6) {
        map[child.name.local] = '#$val';
      }
    }
    return map;
  }

  static String? _extractSolidColor(
    XmlElement parent,
    Map<String, String> themeColors,
  ) {
    final solid = parent.findElements('a:solidFill').firstOrNull;
    if (solid == null) return null;
    return _extractColorNode(solid, themeColors);
  }

  static String? _extractColorNode(
    XmlElement solid,
    Map<String, String> themeColors,
  ) {
    final srgb = solid.findElements('a:srgbClr').firstOrNull;
    if (srgb != null) {
      final val = srgb.getAttribute('val');
      if (val != null && val.length == 6) return '#$val';
    }
    final scheme = solid.findElements('a:schemeClr').firstOrNull;
    if (scheme != null) {
      final val = scheme.getAttribute('val');
      if (val != null) {
        final mapped = switch (val) {
          'tx1' => themeColors['dk1'],
          'bg1' => themeColors['lt1'],
          'tx2' => themeColors['dk2'],
          'bg2' => themeColors['lt2'],
          _ => themeColors[val],
        };
        if (mapped != null) return mapped;
      }
    }
    return null;
  }

  static String _fallbackSlideTitle(List<PptxElement> elements, int slideNum) {
    for (final el in elements) {
      if (el is PptxShapeElement && el.paragraphs.isNotEmpty) {
        final first = el.paragraphs.first.plainText.trim();
        if (first.isNotEmpty) return first;
      }
    }
    return 'Slide $slideNum';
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

  static Map<String, String> _parseRels(ArchiveFile? file) {
    final doc = _readXml(file);
    if (doc == null) return const <String, String>{};
    final out = <String, String>{};
    for (final rel in doc.findAllElements('Relationship')) {
      final id = rel.getAttribute('Id');
      final target = rel.getAttribute('Target');
      if (id != null && target != null) {
        out[id] = target;
      }
    }
    return out;
  }

  static String _relsPathFor(String partPath) {
    final idx = partPath.lastIndexOf('/');
    if (idx < 0) return '_rels/$partPath.rels';
    final dir = partPath.substring(0, idx);
    final file = partPath.substring(idx + 1);
    return '$dir/_rels/$file.rels';
  }

  static String _resolveTarget(String sourcePart, String target) {
    if (target.startsWith('/')) return target.substring(1);
    final parts = sourcePart.split('/');
    parts.removeLast();
    for (final seg in target.split('/')) {
      if (seg == '.' || seg.isEmpty) continue;
      if (seg == '..') {
        if (parts.isNotEmpty) parts.removeLast();
      } else {
        parts.add(seg);
      }
    }
    return parts.join('/');
  }

  static int _extractSlideNum(String path) {
    final m = RegExp(r'slide(\d+)\.xml$').firstMatch(path);
    return int.tryParse(m?.group(1) ?? '') ?? 0;
  }
}

extension PptxSlidePainterHelper on PptxSlide {
  void paintToCanvas(Canvas canvas, Size targetSize) {
    final sx = targetSize.width / widthPt;
    final sy = targetSize.height / heightPt;
    final scale = sx < sy ? sx : sy;

    canvas.save();
    canvas.drawRect(
      Offset.zero & targetSize,
      Paint()..color = hexToColor(backgroundHex),
    );
    canvas.scale(scale, scale);

    for (final el in elements) {
      if (el is PptxShapeElement) {
        final rect = Rect.fromLTWH(el.xPt, el.yPt, el.wPt, el.hPt);
        if (el.fillHex != null) {
          canvas.drawRect(
            rect,
            Paint()..color = hexToColor(el.fillHex!),
          );
        }
        if (el.strokeHex != null) {
          canvas.drawRect(
            rect,
            Paint()
              ..color = hexToColor(el.strokeHex!)
              ..style = PaintingStyle.stroke
              ..strokeWidth = el.strokeWidthPt,
          );
        }
        var cursorY = el.yPt + 6;
        for (final para in el.paragraphs) {
          if (cursorY > el.yPt + el.hPt - 4) break;
          final indent = para.level * 18.0;
          final spans = <InlineSpan>[
            if (para.hasBullet)
              TextSpan(
                text: '• ',
                style: TextStyle(
                  fontSize: para.runs.isNotEmpty ? para.runs.first.fontSizePt : 15,
                  color: para.runs.isNotEmpty
                      ? hexToColor(para.runs.first.colorHex)
                      : const Color(0xFF1E293B),
                ),
              ),
            for (final run in para.runs)
              TextSpan(
                text: run.text,
                style: TextStyle(
                  fontSize: run.fontSizePt,
                  fontWeight: run.bold ? FontWeight.w700 : FontWeight.w400,
                  fontStyle: run.italic ? FontStyle.italic : FontStyle.normal,
                  color: hexToColor(run.colorHex),
                  height: 1.25,
                ),
              ),
          ];
          final tp = TextPainter(
            text: TextSpan(children: spans),
            textAlign: para.align,
            textDirection: TextDirection.ltr,
          )..layout(maxWidth: (el.wPt - 12 - indent).clamp(20.0, widthPt));
          tp.paint(canvas, Offset(el.xPt + 6 + indent, cursorY));
          cursorY += tp.height + 5;
        }
      } else if (el is PptxTableElement) {
        final rowCount = el.rows.length;
        final rowH = el.hPt / rowCount;
        for (var r = 0; r < rowCount; r++) {
          final cols = el.rows[r];
          final colW = el.wPt / cols.length;
          for (var c = 0; c < cols.length; c++) {
            final cellRect = Rect.fromLTWH(
              el.xPt + c * colW,
              el.yPt + r * rowH,
              colW,
              rowH,
            );
            final cell = cols[c];
            if (cell.fillHex != null) {
              canvas.drawRect(cellRect, Paint()..color = hexToColor(cell.fillHex!));
            }
            canvas.drawRect(
              cellRect,
              Paint()
                ..color = const Color(0xFFCBD5E1)
                ..style = PaintingStyle.stroke
                ..strokeWidth = 0.8,
            );
            final tp = TextPainter(
              text: TextSpan(
                text: cell.text,
                style: TextStyle(
                  fontSize: 11,
                  fontWeight: cell.bold ? FontWeight.w700 : FontWeight.w400,
                  color: const Color(0xFF1E293B),
                ),
              ),
              textDirection: TextDirection.ltr,
            )..layout(maxWidth: (colW - 8).clamp(10.0, widthPt));
            tp.paint(canvas, Offset(cellRect.left + 4, cellRect.top + 4));
          }
        }
      }
    }
    canvas.restore();
  }
}
