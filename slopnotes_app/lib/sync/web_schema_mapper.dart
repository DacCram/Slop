import 'dart:math' as math;
import 'dart:ui' show Color;

import '../models/ink.dart';
import '../models/workspace.dart';
import '../services/workspace_store.dart';
import '../theme/slop_theme.dart';
import 'hlc.dart';

/// Bidirectional lossless mapper between the old SlopNotes web schema
/// (`NotesDatabaseState` / `worker-notes` `dataJson`) and Flutter models.
class WebSchemaMapper {
  static const double _leftGutter = 220.0;
  static const double _rightSpace = 720.0;
  static const double _blankW = 1480.0;
  static const double _blankH = 2200.0;

  static int _millisFromHlcOrNum(Object? updatedAt, Object? fallbackMs) {
    if (fallbackMs is num) return fallbackMs.toInt();
    if (updatedAt is String) {
      final parsed = HlcTimestamp.tryParse(updatedAt);
      if (parsed != null) return parsed.millis;
    }
    if (updatedAt is num) return updatedAt.toInt();
    return DateTime.now().millisecondsSinceEpoch;
  }

  static NoteNotebook? notebookFromWebJson(Map<String, Object?> raw) {
    final id = raw['id']?.toString();
    final title = raw['title']?.toString();
    if (id == null || title == null) return null;

    final deleted = raw['deleted'] == true;
    final deletedAt = deleted
        ? ((raw['deletedAt'] as num?)?.toInt() ??
            DateTime.now().millisecondsSinceEpoch)
        : null;

    final extra = <String, Object?>{};
    if (raw['examCountdown'] != null) extra['examCountdown'] = raw['examCountdown'];
    if (raw['purged'] != null) extra['purged'] = raw['purged'];

    return NoteNotebook(
      id: id,
      title: title,
      courseCode: raw['courseCode']?.toString(),
      colorHex: raw['coverColor']?.toString() ?? '#D97757',
      folder: raw['folder']?.toString(),
      isFavourite: raw['isFavourite'] as bool? ?? false,
      order: (raw['order'] as num?)?.toInt() ?? 0,
      createdAtMs: (raw['createdAt'] as num?)?.toInt() ?? 0,
      updatedAtMs: _millisFromHlcOrNum(raw['updatedAt'], null),
      deletedAtMs: deletedAt,
      updatedAtHlc: raw['updatedAt']?.toString(),
      webExtra: extra.isEmpty ? null : extra,
    );
  }

  static Map<String, Object?> notebookToWebJson(
    NoteNotebook nb,
    String updatedAtHlc,
  ) {
    return <String, Object?>{
      'id': nb.id,
      'title': nb.title,
      if (nb.courseCode != null) 'courseCode': nb.courseCode,
      if (nb.folder != null) 'folder': nb.folder,
      'coverColor': nb.colorHex,
      if (nb.webExtra?['examCountdown'] != null)
        'examCountdown': nb.webExtra!['examCountdown'],
      'isFavourite': nb.isFavourite,
      'order': nb.order,
      'createdAt': nb.createdAtMs,
      'updatedAt': updatedAtHlc,
      if (nb.isDeleted) 'deleted': true,
      if (nb.deletedAtMs != null) 'deletedAt': nb.deletedAtMs,
    };
  }

  static NoteSection? sectionFromWebJson(Map<String, Object?> raw) {
    final id = raw['id']?.toString();
    final notebookId = raw['notebookId']?.toString();
    if (id == null || notebookId == null) return null;

    final deleted = raw['deleted'] == true;
    final deletedAt = deleted
        ? ((raw['deletedAt'] as num?)?.toInt() ??
            DateTime.now().millisecondsSinceEpoch)
        : null;

    final extra = <String, Object?>{};
    if (raw['passwordHash'] != null) extra['passwordHash'] = raw['passwordHash'];
    if (raw['linkedDeckName'] != null) extra['linkedDeckName'] = raw['linkedDeckName'];

    return NoteSection(
      id: id,
      notebookId: notebookId,
      title: raw['title']?.toString() ?? 'Section',
      colorHex: raw['color']?.toString() ?? '#D97757',
      order: (raw['order'] as num?)?.toInt() ?? 0,
      createdAtMs: (raw['createdAt'] as num?)?.toInt() ?? 0,
      updatedAtMs: _millisFromHlcOrNum(raw['updatedAt'], null),
      deletedAtMs: deletedAt,
      updatedAtHlc: raw['updatedAt']?.toString(),
      webExtra: extra.isEmpty ? null : extra,
    );
  }

  static Map<String, Object?> sectionToWebJson(
    NoteSection sec,
    String updatedAtHlc,
  ) {
    return <String, Object?>{
      'id': sec.id,
      'notebookId': sec.notebookId,
      'title': sec.title,
      'color': sec.colorHex,
      'order': sec.order,
      if (sec.webExtra?['passwordHash'] != null)
        'passwordHash': sec.webExtra!['passwordHash'],
      if (sec.webExtra?['linkedDeckName'] != null)
        'linkedDeckName': sec.webExtra!['linkedDeckName'],
      'createdAt': sec.createdAtMs,
      'updatedAt': updatedAtHlc,
      if (sec.isDeleted) 'deleted': true,
      if (sec.deletedAtMs != null) 'deletedAt': sec.deletedAtMs,
    };
  }

  static ({NotePage page, PagePayload payload})? pageFromWebJson(
    Map<String, Object?> raw,
  ) {
    final id = raw['id']?.toString();
    final notebookId = raw['notebookId']?.toString();
    final sectionId = raw['sectionId']?.toString();
    if (id == null || notebookId == null || sectionId == null) return null;

    final tplName = raw['paperTemplate']?.toString() ?? 'blank';
    final paperTemplate = PaperTemplate.values.firstWhere(
      (t) => t.name == tplName,
      orElse: () => PaperTemplate.blank,
    );

    final paperColor = raw['paperColor']?.toString().toUpperCase() ?? '';
    final paperTone = switch (paperColor) {
      '#161518' || '#141413' || '#1B0A18' => PaperTone.obsidian,
      '#FAF9F5' => PaperTone.ivory,
      '#F1F4EE' => PaperTone.sage,
      _ => PaperTone.warmCream,
    };

    // Printouts
    final printouts = <PagePrintout>[];
    final rawPrintouts = raw['printouts'];
    if (rawPrintouts is List) {
      for (final item in rawPrintouts) {
        if (item is! Map) continue;
        final map = Map<String, Object?>.from(item);
        final prId = map['id']?.toString() ?? 'pr_${printouts.length}';
        final blobId = map['blobId']?.toString();
        final canonicalId = map['canonicalPdfBlobId']?.toString();
        final fileName = map['fileName']?.toString() ?? 'Document.pdf';
        final kindStr = map['kind']?.toString() ?? 'pdf';
        final kind = PrintoutKind.values.firstWhere(
          (k) => k.name == kindStr,
          orElse: () => PrintoutKind.pdf,
        );
        final effectiveBlob = canonicalId ?? blobId ?? prId;
        // A converted Office document renders from its canonical PDF. The
        // original Office blob is kept separately for re-conversion/relink.
        final officeExt = switch (kind) {
          PrintoutKind.pdf => '.pdf',
          PrintoutKind.pptx => '.pptx',
          PrintoutKind.docx => '.docx',
          PrintoutKind.xlsx => '.xlsx',
          PrintoutKind.image => '.png',
        };
        final ext = canonicalId != null ? '.pdf' : officeExt;
        final relPath = 'documents/$effectiveBlob$ext';

        List<int>? pageRange;
        if (map['pageRange'] is List && (map['pageRange'] as List).length >= 2) {
          final r = map['pageRange'] as List;
          pageRange = <int>[
            (r[0] as num?)?.toInt() ?? 1,
            (r[1] as num?)?.toInt() ?? 1,
          ];
        }

        final pageSizes = <PageSizeEntry>[];
        if (map['pageTransforms'] is List) {
          for (final tf in map['pageTransforms'] as List) {
            if (tf is Map && tf['originalPageSizePt'] is Map) {
              final sz = tf['originalPageSizePt'] as Map;
              pageSizes.add(
                PageSizeEntry(
                  widthPt: ((sz['width'] as num?)?.toDouble() ?? 595.0)
                      .clamp(50.0, 4000.0),
                  heightPt: ((sz['height'] as num?)?.toDouble() ?? 842.0)
                      .clamp(50.0, 4000.0),
                ),
              );
            }
          }
        }
        if (pageSizes.isEmpty && map['sourceImageInfo'] is List) {
          for (final info in map['sourceImageInfo'] as List) {
            if (info is Map) {
              final w = (info['widthPx'] as num?)?.toDouble() ?? 595.0;
              final h = (info['heightPx'] as num?)?.toDouble() ?? 842.0;
              pageSizes.add(
                PageSizeEntry(
                  widthPt: w.clamp(50.0, 4000.0),
                  heightPt: h.clamp(50.0, 4000.0),
                ),
              );
            }
          }
        }
        final pageCount = pageRange != null
            ? math.max(1, pageRange[1] - pageRange[0] + 1)
            : math.max(1, pageSizes.length);
        while (pageSizes.length < pageCount) {
          pageSizes.add(
            pageSizes.isNotEmpty
                ? pageSizes.last
                : const PageSizeEntry(widthPt: 595.0, heightPt: 842.0),
          );
        }

        final webMeta = <String, Object?>{};
        for (final k in const <String>[
          'x',
          'y',
          'width',
          'sourceImageInfo',
          'pageTransforms',
          'originalOfficeBlobPath',
          'sourceOneNoteBlobId',
          'sourceOneNotePageRange',
          'lockedAnnotationPdfBlobId',
          'isOriginalBase',
          'sectionName',
          'pageMap',
        ]) {
          if (map.containsKey(k)) webMeta[k] = map[k];
        }
        if (canonicalId != null && blobId != null && blobId.isNotEmpty) {
          webMeta['originalOfficeBlobPath'] = 'documents/$blobId$officeExt';
        }

        printouts.add(
          PagePrintout(
            id: prId,
            kind: kind,
            fileName: fileName,
            storedPath: relPath,
            storageKey: relPath,
            blobId: blobId,
            canonicalPdfBlobId: canonicalId,
            sha256: blobId ?? '',
            pageCount: pageCount,
            pageSizes: pageSizes,
            extractedText: map['extractedText']?.toString() ?? '',
            pageRange: pageRange,
            webMeta: webMeta.isEmpty ? null : webMeta,
          ),
        );
      }
    }

    // Build slice width lookup for normalized-page -> rowRect mapping
    final sliceWidths = <double>[];
    for (final pr in printouts) {
      for (var i = 0; i < math.max(1, pr.pageCount); i++) {
        final sz = i < pr.pageSizes.length
            ? pr.pageSizes[i]
            : const PageSizeEntry(widthPt: 595.0, heightPt: 842.0);
        sliceWidths.add(sz.widthPt.clamp(420.0, 820.0));
      }
    }

    // Ink strokes
    final pageStrokes = <int, List<InkStroke>>{};
    if (raw['strokes'] is List) {
      for (final item in raw['strokes'] as List) {
        if (item is! Map) continue;
        final sMap = Map<String, Object?>.from(item);
        final strokeId = sMap['id']?.toString() ??
            'st_${DateTime.now().microsecondsSinceEpoch}';
        final toolStr = sMap['tool']?.toString() ?? 'pen';
        final tool =
            toolStr == 'highlighter' ? InkTool.highlighter : InkTool.pen;
        final colorHex = sMap['color']?.toString() ?? '#1A1A1A';
        final colorArgb = hexToColor(colorHex).toARGB32();
        final coordSpace = sMap['coordSpace']?.toString() ?? 'world';
        final pageIdx = (sMap['printoutPageIndex'] as num?)?.toInt() ?? 0;

        final points = <InkPoint>[];
        if (coordSpace == 'normalized-page' &&
            sMap['normalizedPoints'] is List) {
          final displayW = pageIdx >= 0 && pageIdx < sliceWidths.length
              ? sliceWidths[pageIdx]
              : 595.0;
          final rowW = _leftGutter + displayW + _rightSpace;
          for (final pt in sMap['normalizedPoints'] as List) {
            if (pt is! Map) continue;
            final nx = (pt['nx'] as num?)?.toDouble() ?? 0.0;
            final ny = (pt['ny'] as num?)?.toDouble() ?? 0.0;
            final p = ((pt['p'] as num?)?.toDouble() ?? 0.7).clamp(0.0, 1.0);
            final tx = (pt['tx'] as num?)?.toDouble() ?? 0.0;
            final ty = (pt['ty'] as num?)?.toDouble() ?? 0.0;
            final tilt = math.sqrt(tx * tx + ty * ty).clamp(0.0, 1.0);
            final rowX = sliceWidths.isEmpty
                ? nx
                : (_leftGutter + nx * displayW) / rowW;
            points.add(InkPoint(x: rowX, y: ny, pressure: p, tilt: tilt));
          }
          final widthPt = (sMap['widthPt'] as num?)?.toDouble() ??
              (sMap['size'] as num?)?.toDouble() ??
              3.0;
          final widthNorm = (widthPt / rowW).clamp(0.001, 0.05);
          if (points.isNotEmpty) {
            pageStrokes
                .putIfAbsent(pageIdx, () => <InkStroke>[])
                .add(
                  InkStroke(
                    id: strokeId,
                    pageIndex: pageIdx,
                    points: points,
                    width: widthNorm,
                    tool: tool,
                    colorArgb: colorArgb,
                  ),
                );
          }
        } else if (sMap['points'] is List) {
          for (final pt in sMap['points'] as List) {
            if (pt is! Map) continue;
            final wx = (pt['x'] as num?)?.toDouble() ?? 0.0;
            final wy = (pt['y'] as num?)?.toDouble() ?? 0.0;
            final p = ((pt['p'] as num?)?.toDouble() ?? 0.7).clamp(0.0, 1.0);
            final tx = (pt['tx'] as num?)?.toDouble() ?? 0.0;
            final ty = (pt['ty'] as num?)?.toDouble() ?? 0.0;
            final tilt = math.sqrt(tx * tx + ty * ty).clamp(0.0, 1.0);
            points.add(
              InkPoint(
                x: wx / _blankW,
                y: wy / _blankH,
                pressure: p,
                tilt: tilt,
              ),
            );
          }
          final size = (sMap['size'] as num?)?.toDouble() ?? 3.0;
          final widthNorm = (size / _blankW).clamp(0.001, 0.05);
          if (points.isNotEmpty) {
            pageStrokes
                .putIfAbsent(0, () => <InkStroke>[])
                .add(
                  InkStroke(
                    id: strokeId,
                    pageIndex: 0,
                    points: points,
                    width: widthNorm,
                    tool: tool,
                    colorArgb: colorArgb,
                  ),
                );
          }
        }
      }
    }

    // TextBoxes
    final textBoxes = <TextBoxItem>[];
    if (raw['textBoxes'] is List) {
      for (final item in raw['textBoxes'] as List) {
        if (item is! Map) continue;
        final m = Map<String, Object?>.from(item);
        textBoxes.add(
          TextBoxItem(
            id: m['id']?.toString() ??
                'tb_${DateTime.now().microsecondsSinceEpoch}',
            x: (m['x'] as num?)?.toDouble() ?? 0.0,
            y: (m['y'] as num?)?.toDouble() ?? 0.0,
            width: (m['width'] as num?)?.toDouble() ?? 240.0,
            height: (m['height'] as num?)?.toDouble() ?? 44.0,
            text: m['text']?.toString() ?? '',
            fontSize: (m['fontSize'] as num?)?.toDouble() ?? 15.0,
            bold: m['bold'] as bool? ?? false,
            italic: m['italic'] as bool? ?? false,
            underline: m['underline'] as bool? ?? false,
            colorHex: m['color']?.toString() ?? '#1A1A1A',
          ),
        );
      }
    }

    // Vector Shapes
    final vectorShapes = <VectorShapeItem>[];
    if (raw['shapes'] is List) {
      for (final item in raw['shapes'] as List) {
        if (item is! Map) continue;
        final m = Map<String, Object?>.from(item);
        final kStr = m['kind']?.toString() ?? 'rect';
        final kind = switch (kStr) {
          'rounded-rect' => VectorShapeKind.roundedRect,
          'ellipse' => VectorShapeKind.ellipse,
          'triangle' => VectorShapeKind.triangle,
          'diamond' => VectorShapeKind.diamond,
          'line' => VectorShapeKind.line,
          'arrow' => VectorShapeKind.arrow,
          _ => VectorShapeKind.rect,
        };
        vectorShapes.add(
          VectorShapeItem(
            id: m['id']?.toString() ??
                'vs_${DateTime.now().microsecondsSinceEpoch}',
            kind: kind,
            x: (m['x'] as num?)?.toDouble() ?? 0.0,
            y: (m['y'] as num?)?.toDouble() ?? 0.0,
            width: (m['width'] as num?)?.toDouble() ?? 120.0,
            height: (m['height'] as num?)?.toDouble() ?? 80.0,
            strokeColorHex: m['strokeColor']?.toString() ?? '#1A1A1A',
            fillColorHex: m['fillColor']?.toString(),
            strokeWidth: (m['strokeWidth'] as num?)?.toDouble() ?? 2.4,
          ),
        );
      }
    }

    // Accounting Shapes
    final accountingShapes = <AccountingShapeItem>[];
    if (raw['accountingShapes'] is List) {
      for (final item in raw['accountingShapes'] as List) {
        if (item is! Map) continue;
        final m = Map<String, Object?>.from(item);
        final kStr = m['kind']?.toString() ?? 't-account';
        final kind = switch (kStr) {
          'spl' => AccountingShapeKind.spl,
          'sofp' => AccountingShapeKind.sofp,
          _ => AccountingShapeKind.tAccount,
        };
        List<AccountingRow> parseAccRows(Object? list) {
          if (list is! List) return const <AccountingRow>[];
          return <AccountingRow>[
            for (final r in list)
              if (r is Map)
                AccountingRow(
                  date: r['date']?.toString() ?? '',
                  details:
                      (r['details'] ?? r['label'])?.toString() ?? '',
                  amount: r['amount']?.toString() ?? '',
                ),
          ];
        }

        accountingShapes.add(
          AccountingShapeItem(
            id: m['id']?.toString() ??
                'acc_${DateTime.now().microsecondsSinceEpoch}',
            kind: kind,
            x: (m['x'] as num?)?.toDouble() ?? 0.0,
            y: (m['y'] as num?)?.toDouble() ?? 0.0,
            width: (m['width'] as num?)?.toDouble() ?? 460.0,
            height: (m['height'] as num?)?.toDouble() ?? 230.0,
            title: m['title']?.toString() ?? '',
            drRows: parseAccRows(m['debitRows']),
            crRows: parseAccRows(m['creditRows']),
            statementRows: parseAccRows(m['statementRows']),
          ),
        );
      }
    }

    // Outline
    final outline = <OutlineEntry>[];
    if (raw['outline'] is List) {
      for (final item in raw['outline'] as List) {
        if (item is! Map) continue;
        final m = Map<String, Object?>.from(item);
        final srcStr = m['source']?.toString() ?? 'toc';
        final source = switch (srcStr) {
          'bookmark' => OutlineSource.pdfBookmark,
          'pptx-section' || 'slide' => OutlineSource.pptxSlide,
          'manual' => OutlineSource.manual,
          _ => OutlineSource.contents,
        };
        final title = m['title']?.toString().trim() ?? '';
        if (title.isEmpty) continue;
        outline.add(
          OutlineEntry(
            id: m['id']?.toString() ?? 'out_${outline.length}',
            title: title,
            pageNumber: math.max(1, (m['pageNumber'] as num?)?.toInt() ?? 1),
            level: math.max(1, (m['level'] as num?)?.toInt() ?? 1),
            source: source,
            worldY: (m['yOffset'] as num?)?.toDouble(),
          ),
        );
      }
    }

    // Last viewport
    PersistedViewport? lastViewport;
    if (raw['lastViewport'] is Map) {
      final vp = raw['lastViewport'] as Map;
      final tx = (vp['tx'] as num?)?.toDouble();
      final ty = (vp['ty'] as num?)?.toDouble();
      final scale = (vp['scale'] as num?)?.toDouble();
      if (tx != null &&
          ty != null &&
          scale != null &&
          tx.isFinite &&
          ty.isFinite &&
          scale.isFinite) {
        lastViewport = PersistedViewport(
          tx: tx,
          ty: ty,
          scale: scale.clamp(0.35, 4.0),
          worldX: (vp['worldX'] as num?)?.toDouble() ?? 0.0,
          worldY: (vp['worldY'] as num?)?.toDouble() ?? 0.0,
          updatedAtMs: (vp['updatedAt'] as num?)?.toInt() ?? 0,
        );
      }
    }

    final deleted = raw['deleted'] == true;
    final deletedAt = deleted
        ? ((raw['deletedAt'] as num?)?.toInt() ??
            DateTime.now().millisecondsSinceEpoch)
        : null;

    final webExtra = <String, Object?>{};
    for (final k in const <String>[
      'tables',
      'tags',
      'images',
      'audioClips',
      'versions',
      'paperSize',
      'paperOrientation',
      'isFavourite',
    ]) {
      if (raw.containsKey(k)) webExtra[k] = raw[k];
    }

    final inkDoc = InkDocument(pages: pageStrokes);
    final payload = PagePayload(
      inkDoc: inkDoc,
      textBoxes: textBoxes,
      vectorShapes: vectorShapes,
      accountingShapes: accountingShapes,
      outline: outline,
    );

    final page = NotePage(
      id: id,
      notebookId: notebookId,
      sectionId: sectionId,
      parentPageId: raw['parentPageId']?.toString(),
      title: raw['title']?.toString() ?? 'Untitled',
      order: (raw['order'] as num?)?.toInt() ?? 0,
      createdAtMs: (raw['createdAt'] as num?)?.toInt() ?? 0,
      updatedAtMs: _millisFromHlcOrNum(raw['updatedAt'], raw['updatedWallMs']),
      deletedAtMs: deletedAt,
      paperTemplate: paperTemplate,
      paperTone: paperTone,
      printouts: printouts,
      outline: outline,
      textBoxes: textBoxes,
      vectorShapes: vectorShapes,
      accountingShapes: accountingShapes,
      lastViewport: lastViewport,
      strokeCount: inkDoc.totalStrokeCount,
      ocrText: raw['ocrText']?.toString() ?? '',
      updatedAtHlc: raw['updatedAt']?.toString(),
      webExtra: webExtra.isEmpty ? null : webExtra,
    );

    return (page: page, payload: payload);
  }

  static Map<String, Object?> pageToWebJson(
    NotePage page,
    PagePayload payload,
    String updatedAtHlc,
  ) {
    final sliceWidths = <double>[];
    for (final pr in page.printouts) {
      for (var i = 0; i < math.max(1, pr.pageCount); i++) {
        final sz = i < pr.pageSizes.length
            ? pr.pageSizes[i]
            : const PageSizeEntry(widthPt: 595.0, heightPt: 842.0);
        sliceWidths.add(sz.widthPt.clamp(420.0, 820.0));
      }
    }

    final webStrokes = <Map<String, Object?>>[];
    final pageIndices = <int>{
      0,
      for (var i = 0; i < sliceWidths.length; i++) i,
    };
    for (final pageIdx in pageIndices) {
      final strokes = payload.inkDoc.strokesForPage(pageIdx);
      if (strokes.isEmpty) continue;
      final hasSlices = sliceWidths.isNotEmpty;
      final displayW = hasSlices
          ? sliceWidths[pageIdx.clamp(0, sliceWidths.length - 1)]
          : _blankW;
      final rowW = hasSlices ? _leftGutter + displayW + _rightSpace : _blankW;

      for (final s in strokes) {
        final hex = colorToHex(Color(s.colorArgb));
        final toolStr = s.tool == InkTool.highlighter ? 'highlighter' : 'pen';
        if (hasSlices) {
          final prId = page.printouts.first.id;
          webStrokes.add(<String, Object?>{
            'id': s.id,
            'tool': toolStr,
            'color': hex,
            'size': (s.width * rowW).clamp(1.0, 48.0),
            'opacity': s.tool == InkTool.highlighter ? 0.42 : 1.0,
            'coordSpace': 'normalized-page',
            'printoutId': prId,
            'printoutPageIndex': pageIdx,
            'widthPt': s.width * rowW,
            'points': const <Object?>[],
            'normalizedPoints': <Map<String, Object?>>[
              for (final pt in s.points)
                <String, Object?>{
                  'nx': ((pt.x * rowW) - _leftGutter) / displayW,
                  'ny': pt.y,
                  'p': pt.pressure,
                  'tx': pt.tilt,
                  'ty': 0.0,
                  't': page.updatedAtMs,
                },
            ],
            'createdAt': page.createdAtMs,
            'bbox': <String, double>{
              'minX': s.bounds.left * rowW,
              'minY': s.bounds.top * 842.0,
              'maxX': s.bounds.right * rowW,
              'maxY': s.bounds.bottom * 842.0,
            },
          });
        } else {
          webStrokes.add(<String, Object?>{
            'id': s.id,
            'tool': toolStr,
            'color': hex,
            'size': (s.width * _blankW).clamp(1.0, 48.0),
            'opacity': s.tool == InkTool.highlighter ? 0.42 : 1.0,
            'coordSpace': 'world',
            'points': <Map<String, Object?>>[
              for (final pt in s.points)
                <String, Object?>{
                  'x': pt.x * _blankW,
                  'y': pt.y * _blankH,
                  'p': pt.pressure,
                  'tx': pt.tilt,
                  'ty': 0.0,
                  't': page.updatedAtMs,
                },
            ],
            'createdAt': page.createdAtMs,
            'bbox': <String, double>{
              'minX': s.bounds.left * _blankW,
              'minY': s.bounds.top * _blankH,
              'maxX': s.bounds.right * _blankW,
              'maxY': s.bounds.bottom * _blankH,
            },
          });
        }
      }
    }

    return <String, Object?>{
      'id': page.id,
      'notebookId': page.notebookId,
      'sectionId': page.sectionId,
      if (page.parentPageId != null) 'parentPageId': page.parentPageId,
      'title': page.title,
      'order': page.order,
      'paperTemplate': page.paperTemplate.name,
      'paperSize': page.webExtra?['paperSize'] ?? 'continuous',
      'paperOrientation': page.webExtra?['paperOrientation'] ?? 'portrait',
      if (page.paperTone == PaperTone.obsidian) 'paperColor': '#161518',
      'strokes': webStrokes,
      'textBoxes': <Map<String, Object?>>[
        for (final tb in payload.textBoxes)
          <String, Object?>{
            'id': tb.id,
            'x': tb.x,
            'y': tb.y,
            'width': tb.width,
            'height': tb.height,
            'text': tb.text,
            'fontFamily': 'sans',
            'fontSize': tb.fontSize,
            'bold': tb.bold,
            'italic': tb.italic,
            'underline': tb.underline,
            'color': tb.colorHex,
          },
      ],
      'shapes': <Map<String, Object?>>[
        for (final sh in payload.vectorShapes)
          <String, Object?>{
            'id': sh.id,
            'kind': sh.kind == VectorShapeKind.roundedRect
                ? 'rounded-rect'
                : sh.kind.name,
            'x': sh.x,
            'y': sh.y,
            'width': sh.width,
            'height': sh.height,
            'strokeColor': sh.strokeColorHex,
            if (sh.fillColorHex != null) 'fillColor': sh.fillColorHex,
            'strokeWidth': sh.strokeWidth,
          },
      ],
      'accountingShapes': <Map<String, Object?>>[
        for (final acc in payload.accountingShapes)
          <String, Object?>{
            'id': acc.id,
            'kind': acc.kind == AccountingShapeKind.tAccount
                ? 't-account'
                : acc.kind.name,
            'x': acc.x,
            'y': acc.y,
            'width': acc.width,
            'height': acc.height,
            'title': acc.title,
            'showTitle': acc.title.isNotEmpty,
            'debitRows': <Map<String, Object?>>[
              for (var i = 0; i < acc.drRows.length; i++)
                <String, Object?>{
                  'id': 'dr_$i',
                  'date': acc.drRows[i].date,
                  'details': acc.drRows[i].details,
                  'amount': acc.drRows[i].amount,
                },
            ],
            'creditRows': <Map<String, Object?>>[
              for (var i = 0; i < acc.crRows.length; i++)
                <String, Object?>{
                  'id': 'cr_$i',
                  'date': acc.crRows[i].date,
                  'details': acc.crRows[i].details,
                  'amount': acc.crRows[i].amount,
                },
            ],
            'statementRows': <Map<String, Object?>>[
              for (var i = 0; i < acc.statementRows.length; i++)
                <String, Object?>{
                  'id': 'st_$i',
                  'label': acc.statementRows[i].details,
                  'amount': acc.statementRows[i].amount,
                },
            ],
          },
      ],
      'images': page.webExtra?['images'] ?? const <Object?>[],
      'tables': page.webExtra?['tables'] ?? const <Object?>[],
      'tags': page.webExtra?['tags'] ?? const <Object?>[],
      'audioClips': page.webExtra?['audioClips'] ?? const <Object?>[],
      'versions': page.webExtra?['versions'] ?? const <Object?>[],
      'printouts': <Map<String, Object?>>[
        for (final pr in page.printouts)
          <String, Object?>{
            'id': pr.id,
            'blobId': pr.blobId ?? pr.sha256,
            if (pr.canonicalPdfBlobId != null)
              'canonicalPdfBlobId': pr.canonicalPdfBlobId,
            'fileName': pr.fileName,
            'kind': pr.kind.name,
            'x': pr.webMeta?['x'] ?? _leftGutter,
            'y': pr.webMeta?['y'] ?? 32.0,
            'width': pr.webMeta?['width'] ??
                (pr.pageSizes.isNotEmpty ? pr.pageSizes.first.widthPt : 595.0),
            if (pr.pageRange != null) 'pageRange': pr.pageRange,
            if (pr.extractedText.isNotEmpty) 'extractedText': pr.extractedText,
            if (pr.webMeta?['pageTransforms'] != null)
              'pageTransforms': pr.webMeta!['pageTransforms'],
            if (pr.webMeta?['sourceImageInfo'] != null)
              'sourceImageInfo': pr.webMeta!['sourceImageInfo'],
          },
      ],
      'outline': <Map<String, Object?>>[
        for (final o in payload.outline)
          <String, Object?>{
            'id': o.id,
            'title': o.title,
            'level': o.level,
            'pageNumber': o.pageNumber,
            'yOffset': o.worldY ?? 0.0,
            'source': switch (o.source) {
              OutlineSource.pdfBookmark => 'bookmark',
              OutlineSource.pptxSlide => 'slide',
              OutlineSource.manual => 'manual',
              OutlineSource.contents || OutlineSource.titlePage => 'toc',
            },
          },
      ],
      'ocrText': page.ocrText,
      if (page.lastViewport != null)
        'lastViewport': <String, Object?>{
          'tx': page.lastViewport!.tx,
          'ty': page.lastViewport!.ty,
          'scale': page.lastViewport!.scale,
          'worldX': page.lastViewport!.worldX,
          'worldY': page.lastViewport!.worldY,
          'updatedAt': page.lastViewport!.updatedAtMs,
        },
      'createdAt': page.createdAtMs,
      'updatedAt': updatedAtHlc,
      'updatedWallMs': page.updatedAtMs,
      if (page.isDeleted) 'deleted': true,
      if (page.deletedAtMs != null) 'deletedAt': page.deletedAtMs,
    };
  }

  static SlopTodoItem? todoFromWebJson(Map<String, Object?> raw) {
    final id = raw['id']?.toString();
    final title = raw['title']?.toString();
    if (id == null || title == null) return null;
    if (raw['deletedAt'] != null) return null;

    final subtasks = <SlopSubtask>[];
    if (raw['subtasks'] is List) {
      for (final st in raw['subtasks'] as List) {
        if (st is! Map) continue;
        final stId = st['id']?.toString() ?? 'st_${subtasks.length}';
        final stTitle = st['title']?.toString() ?? '';
        if (stTitle.isEmpty) continue;
        subtasks.add(
          SlopSubtask(
            id: stId,
            title: stTitle,
            completed: st['done'] as bool? ?? false,
          ),
        );
      }
    }

    return SlopTodoItem(
      id: id,
      title: title,
      order: (raw['sortOrder'] as num?)?.toInt() ?? 0,
      createdAtMs: (raw['createdAt'] as num?)?.toInt() ?? 0,
      updatedAtMs: (raw['updatedAt'] as num?)?.toInt() ?? 0,
      completed: raw['done'] as bool? ?? false,
      urgent: raw['priority']?.toString() == 'urgent',
      dueDateIso: raw['dueDate']?.toString(),
      notes: raw['details']?.toString() ?? '',
      subtasks: subtasks,
    );
  }
}
