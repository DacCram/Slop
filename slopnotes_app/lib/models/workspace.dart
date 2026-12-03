import 'dart:math' as math;
import 'package:flutter/foundation.dart';

enum PaperTemplate { blank, lined, grid, dotted }

enum PaperTone { ivory, warmCream, sage, obsidian }

enum PrintoutKind { pdf, pptx, docx, xlsx, image }

enum VectorShapeKind {
  rect,
  roundedRect,
  ellipse,
  triangle,
  diamond,
  line,
  arrow,
}

enum AccountingShapeKind { tAccount, spl, sofp }

enum OutlineSource { pdfBookmark, contents, titlePage, pptxSlide, manual }

@immutable
class PersistedViewport {
  const PersistedViewport({
    required this.tx,
    required this.ty,
    required this.scale,
    required this.worldY,
    required this.updatedAtMs,
    this.worldX = 0.0,
  });

  final double tx;
  final double ty;
  final double scale;
  final double worldX;
  final double worldY;
  final int updatedAtMs;

  bool get isValid =>
      tx.isFinite &&
      ty.isFinite &&
      scale.isFinite &&
      scale >= 0.35 &&
      scale <= 4.0 &&
      worldX.isFinite &&
      worldY.isFinite;

  Map<String, Object?> toJson() => <String, Object?>{
    'tx': tx,
    'ty': ty,
    'scale': scale,
    'worldX': worldX,
    'worldY': worldY,
    'updatedAtMs': updatedAtMs,
  };

  static PersistedViewport? fromJson(Object? raw) {
    if (raw is! Map) return null;
    final tx = (raw['tx'] as num?)?.toDouble();
    final ty = (raw['ty'] as num?)?.toDouble();
    final scale = (raw['scale'] as num?)?.toDouble();
    if (tx == null || ty == null || scale == null) return null;
    if (!tx.isFinite || !ty.isFinite || !scale.isFinite) return null;
    return PersistedViewport(
      tx: tx,
      ty: ty,
      scale: scale.clamp(0.35, 4.0),
      worldX: (raw['worldX'] as num?)?.toDouble() ?? 0.0,
      worldY: (raw['worldY'] as num?)?.toDouble() ?? 0.0,
      updatedAtMs: (raw['updatedAtMs'] as num?)?.toInt() ?? 0,
    );
  }
}

@immutable
class PageSizeEntry {
  const PageSizeEntry({required this.widthPt, required this.heightPt});
  final double widthPt;
  final double heightPt;

  Map<String, Object?> toJson() => <String, Object?>{
    'w': widthPt,
    'h': heightPt,
  };

  static PageSizeEntry fromJson(Object? raw) {
    if (raw is Map) {
      return PageSizeEntry(
        widthPt: ((raw['w'] as num?)?.toDouble() ?? 595.0).clamp(50.0, 4000.0),
        heightPt: ((raw['h'] as num?)?.toDouble() ?? 842.0).clamp(50.0, 4000.0),
      );
    }
    return const PageSizeEntry(widthPt: 595.0, heightPt: 842.0);
  }
}

@immutable
class PagePrintout {
  const PagePrintout({
    required this.id,
    required this.kind,
    required this.fileName,
    required this.storedPath,
    required this.sha256,
    required this.pageCount,
    required this.pageSizes,
    this.extractedText = '',
    this.blobId,
    this.canonicalPdfBlobId,
    this.storageKey,
    this.pageRange,
    this.outlineVersion,
    this.annotationExtensionPt,
    this.webMeta,
  });

  final String id;
  final PrintoutKind kind;
  final String fileName;
  final String storedPath;
  final String sha256;
  final int pageCount;
  final List<PageSizeEntry> pageSizes;
  final String extractedText;
  final String? blobId;
  final String? canonicalPdfBlobId;
  final String? storageKey;
  final List<int>? pageRange;
  final int? outlineVersion;
  final double? annotationExtensionPt;
  final Map<String, Object?>? webMeta;

  PagePrintout copyWith({
    String? storedPath,
    String? storageKey,
    String? blobId,
    String? canonicalPdfBlobId,
    int? pageCount,
    List<PageSizeEntry>? pageSizes,
    String? extractedText,
    int? outlineVersion,
    double? annotationExtensionPt,
    Map<String, Object?>? webMeta,
  }) {
    return PagePrintout(
      id: id,
      kind: kind,
      fileName: fileName,
      storedPath: storedPath ?? this.storedPath,
      sha256: sha256,
      pageCount: pageCount ?? this.pageCount,
      pageSizes: pageSizes ?? this.pageSizes,
      extractedText: extractedText ?? this.extractedText,
      blobId: blobId ?? this.blobId,
      canonicalPdfBlobId: canonicalPdfBlobId ?? this.canonicalPdfBlobId,
      storageKey: storageKey ?? this.storageKey,
      pageRange: pageRange,
      outlineVersion: outlineVersion ?? this.outlineVersion,
      annotationExtensionPt:
          annotationExtensionPt ?? this.annotationExtensionPt,
      webMeta: webMeta ?? this.webMeta,
    );
  }

  Map<String, Object?> toJson() => <String, Object?>{
    'id': id,
    'kind': kind.name,
    'fileName': fileName,
    'storedPath': storedPath,
    'sha256': sha256,
    'pageCount': pageCount,
    'pageSizes': <Object?>[for (final s in pageSizes) s.toJson()],
    if (extractedText.isNotEmpty) 'extractedText': extractedText,
    if (blobId != null) 'blobId': blobId,
    if (canonicalPdfBlobId != null) 'canonicalPdfBlobId': canonicalPdfBlobId,
    if (storageKey != null) 'storageKey': storageKey,
    if (pageRange != null) 'pageRange': pageRange,
    if (outlineVersion != null) 'outlineVersion': outlineVersion,
    if (annotationExtensionPt != null)
      'annotationExtensionPt': annotationExtensionPt,
    if (webMeta != null) 'webMeta': webMeta,
  };

  static PagePrintout? fromJson(Object? raw) {
    if (raw is! Map) return null;
    final id = raw['id']?.toString();
    final storedPath = raw['storedPath']?.toString() ?? raw['storageKey']?.toString() ?? '';
    if (id == null) return null;
    final rawSizes = raw['pageSizes'];
    final sizes = <PageSizeEntry>[];
    if (rawSizes is List) {
      for (final s in rawSizes) {
        sizes.add(PageSizeEntry.fromJson(s));
      }
    }
    final kindName = raw['kind']?.toString() ?? 'pdf';
    final kind = PrintoutKind.values.firstWhere(
      (k) => k.name == kindName,
      orElse: () => PrintoutKind.pdf,
    );
    List<int>? pageRange;
    if (raw['pageRange'] is List && (raw['pageRange'] as List).length >= 2) {
      final r = raw['pageRange'] as List;
      pageRange = <int>[
        (r[0] as num?)?.toInt() ?? 1,
        (r[1] as num?)?.toInt() ?? 1,
      ];
    }
    return PagePrintout(
      id: id,
      kind: kind,
      fileName: raw['fileName']?.toString() ?? 'Document',
      storedPath: storedPath,
      sha256: raw['sha256']?.toString() ?? '',
      pageCount: math.max(1, (raw['pageCount'] as num?)?.toInt() ?? sizes.length),
      pageSizes: sizes,
      extractedText: raw['extractedText']?.toString() ?? '',
      blobId: raw['blobId']?.toString(),
      canonicalPdfBlobId: raw['canonicalPdfBlobId']?.toString(),
      storageKey: raw['storageKey']?.toString(),
      pageRange: pageRange,
      outlineVersion: (raw['outlineVersion'] as num?)?.toInt(),
      annotationExtensionPt: (raw['annotationExtensionPt'] as num?)?.toDouble(),
      webMeta: raw['webMeta'] is Map
          ? Map<String, Object?>.from(raw['webMeta'] as Map)
          : null,
    );
  }
}

@immutable
class OutlineEntry {
  const OutlineEntry({
    required this.id,
    required this.title,
    required this.pageNumber,
    this.level = 1,
    this.source = OutlineSource.contents,
    this.worldY,
  });

  final String id;
  final String title;
  final int pageNumber;
  final int level;
  final OutlineSource source;
  final double? worldY;

  OutlineEntry copyWith({
    String? title,
    int? pageNumber,
    int? level,
    OutlineSource? source,
    double? worldY,
  }) {
    return OutlineEntry(
      id: id,
      title: title ?? this.title,
      pageNumber: pageNumber ?? this.pageNumber,
      level: level ?? this.level,
      source: source ?? this.source,
      worldY: worldY ?? this.worldY,
    );
  }

  Map<String, Object?> toJson() => <String, Object?>{
    'id': id,
    'title': title,
    'pageNumber': pageNumber,
    'level': level,
    'source': source.name,
    if (worldY != null) 'worldY': worldY,
  };

  static OutlineEntry? fromJson(Object? raw) {
    if (raw is! Map) return null;
    final title = raw['title']?.toString().trim() ?? '';
    if (title.isEmpty) return null;
    final srcName = raw['source']?.toString() ?? 'contents';
    final source = OutlineSource.values.firstWhere(
      (s) => s.name == srcName,
      orElse: () => OutlineSource.contents,
    );
    return OutlineEntry(
      id: raw['id']?.toString() ?? '${title.hashCode}_${raw['pageNumber']}',
      title: title,
      pageNumber: math.max(1, (raw['pageNumber'] as num?)?.toInt() ?? 1),
      level: math.max(1, (raw['level'] as num?)?.toInt() ?? 1),
      source: source,
      worldY: (raw['worldY'] as num?)?.toDouble(),
    );
  }
}

@immutable
class TextBoxItem {
  const TextBoxItem({
    required this.id,
    required this.x,
    required this.y,
    this.width = 240,
    this.height = 44,
    this.text = '',
    this.fontSize = 15.0,
    this.bold = false,
    this.italic = false,
    this.underline = false,
    this.colorHex = '#1A1A1A',
    this.fontFamily = 'sans',
    this.styleVariant,
    this.isChecklist = false,
    this.checked = false,
    this.tag,
    this.customTagLabel,
  });

  final String id;
  final double x;
  final double y;
  final double width;
  final double height;
  final String text;
  final double fontSize;
  final bool bold;
  final bool italic;
  final bool underline;
  final String colorHex;
  final String fontFamily;
  final String? styleVariant;
  final bool isChecklist;
  final bool checked;
  final String? tag;
  final String? customTagLabel;

  TextBoxItem copyWith({
    double? x,
    double? y,
    double? width,
    double? height,
    String? text,
    double? fontSize,
    bool? bold,
    bool? italic,
    bool? underline,
    String? colorHex,
    String? fontFamily,
    String? styleVariant,
    bool clearStyleVariant = false,
    bool? isChecklist,
    bool? checked,
    String? tag,
    bool clearTag = false,
    String? customTagLabel,
    bool clearCustomTagLabel = false,
  }) {
    return TextBoxItem(
      id: id,
      x: x ?? this.x,
      y: y ?? this.y,
      width: width ?? this.width,
      height: height ?? this.height,
      text: text ?? this.text,
      fontSize: fontSize ?? this.fontSize,
      bold: bold ?? this.bold,
      italic: italic ?? this.italic,
      underline: underline ?? this.underline,
      colorHex: colorHex ?? this.colorHex,
      fontFamily: fontFamily ?? this.fontFamily,
      styleVariant:
          clearStyleVariant ? null : (styleVariant ?? this.styleVariant),
      isChecklist: isChecklist ?? this.isChecklist,
      checked: checked ?? this.checked,
      tag: clearTag ? null : (tag ?? this.tag),
      customTagLabel: clearCustomTagLabel
          ? null
          : (customTagLabel ?? this.customTagLabel),
    );
  }

  Map<String, Object?> toJson() => <String, Object?>{
    'id': id,
    'x': x,
    'y': y,
    'w': width,
    'h': height,
    'text': text,
    'fontSize': fontSize,
    'bold': bold,
    'italic': italic,
    'underline': underline,
    'colorHex': colorHex,
    if (fontFamily != 'sans') 'fontFamily': fontFamily,
    if (styleVariant != null) 'styleVariant': styleVariant,
    if (isChecklist) 'isChecklist': true,
    if (checked) 'checked': true,
    if (tag != null) 'tag': tag,
    if (customTagLabel != null) 'customTagLabel': customTagLabel,
  };

  static TextBoxItem? fromJson(Object? raw) {
    if (raw is! Map) return null;
    return TextBoxItem(
      id: raw['id']?.toString() ?? 'tb_${DateTime.now().microsecondsSinceEpoch}',
      x: (raw['x'] as num?)?.toDouble() ?? 0.0,
      y: (raw['y'] as num?)?.toDouble() ?? 0.0,
      width: (raw['w'] as num?)?.toDouble() ?? 240.0,
      height: (raw['h'] as num?)?.toDouble() ?? 44.0,
      text: raw['text']?.toString() ?? '',
      fontSize: (raw['fontSize'] as num?)?.toDouble() ?? 15.0,
      bold: raw['bold'] as bool? ?? false,
      italic: raw['italic'] as bool? ?? false,
      underline: raw['underline'] as bool? ?? false,
      colorHex: raw['colorHex']?.toString() ?? '#1A1A1A',
      fontFamily: raw['fontFamily']?.toString() ?? 'sans',
      styleVariant: raw['styleVariant']?.toString(),
      isChecklist: raw['isChecklist'] as bool? ?? false,
      checked: raw['checked'] as bool? ?? false,
      tag: raw['tag']?.toString(),
      customTagLabel: raw['customTagLabel']?.toString(),
    );
  }
}

@immutable
class VectorShapeItem {
  const VectorShapeItem({
    required this.id,
    required this.kind,
    required this.x,
    required this.y,
    required this.width,
    required this.height,
    this.strokeColorHex = '#1A1A1A',
    this.fillColorHex,
    this.strokeWidth = 2.4,
    this.rotationDeg = 0.0,
  });

  final String id;
  final VectorShapeKind kind;
  final double x;
  final double y;
  final double width;
  final double height;
  final String strokeColorHex;
  final String? fillColorHex;
  final double strokeWidth;
  final double rotationDeg;

  VectorShapeItem copyWith({
    double? x,
    double? y,
    double? width,
    double? height,
    String? strokeColorHex,
    String? fillColorHex,
    bool clearFillColor = false,
    double? strokeWidth,
    double? rotationDeg,
  }) {
    return VectorShapeItem(
      id: id,
      kind: kind,
      x: x ?? this.x,
      y: y ?? this.y,
      width: width ?? this.width,
      height: height ?? this.height,
      strokeColorHex: strokeColorHex ?? this.strokeColorHex,
      fillColorHex:
          clearFillColor ? null : (fillColorHex ?? this.fillColorHex),
      strokeWidth: strokeWidth ?? this.strokeWidth,
      rotationDeg: rotationDeg ?? this.rotationDeg,
    );
  }

  Map<String, Object?> toJson() => <String, Object?>{
    'id': id,
    'kind': kind.name,
    'x': x,
    'y': y,
    'w': width,
    'h': height,
    'strokeColorHex': strokeColorHex,
    if (fillColorHex != null) 'fillColorHex': fillColorHex,
    'strokeWidth': strokeWidth,
    if (rotationDeg != 0.0) 'rotationDeg': rotationDeg,
  };

  static VectorShapeItem? fromJson(Object? raw) {
    if (raw is! Map) return null;
    final kindName = raw['kind']?.toString() ?? 'rect';
    final kind = VectorShapeKind.values.firstWhere(
      (k) => k.name == kindName,
      orElse: () => VectorShapeKind.rect,
    );
    return VectorShapeItem(
      id: raw['id']?.toString() ?? 'vs_${DateTime.now().microsecondsSinceEpoch}',
      kind: kind,
      x: (raw['x'] as num?)?.toDouble() ?? 0.0,
      y: (raw['y'] as num?)?.toDouble() ?? 0.0,
      width: (raw['w'] as num?)?.toDouble() ?? 160.0,
      height: (raw['h'] as num?)?.toDouble() ?? 100.0,
      strokeColorHex: raw['strokeColorHex']?.toString() ?? '#1A1A1A',
      fillColorHex: raw['fillColorHex']?.toString(),
      strokeWidth: (raw['strokeWidth'] as num?)?.toDouble() ?? 2.4,
      rotationDeg: (raw['rotationDeg'] as num?)?.toDouble() ?? 0.0,
    );
  }
}

@immutable
class AccountingRow {
  const AccountingRow({
    this.date = '',
    this.details = '',
    this.amount = '',
    this.isSubtotal = false,
    this.isTotal = false,
    this.isHeader = false,
  });

  final String date;
  final String details;
  final String amount;
  final bool isSubtotal;
  final bool isTotal;
  final bool isHeader;

  AccountingRow copyWith({
    String? date,
    String? details,
    String? amount,
    bool? isSubtotal,
    bool? isTotal,
    bool? isHeader,
  }) {
    return AccountingRow(
      date: date ?? this.date,
      details: details ?? this.details,
      amount: amount ?? this.amount,
      isSubtotal: isSubtotal ?? this.isSubtotal,
      isTotal: isTotal ?? this.isTotal,
      isHeader: isHeader ?? this.isHeader,
    );
  }

  Map<String, Object?> toJson() => <String, Object?>{
    'date': date,
    'details': details,
    'amount': amount,
    if (isSubtotal) 'isSubtotal': true,
    if (isTotal) 'isTotal': true,
    if (isHeader) 'isHeader': true,
  };

  static AccountingRow fromJson(Object? raw) {
    if (raw is! Map) return const AccountingRow();
    return AccountingRow(
      date: raw['date']?.toString() ?? '',
      details: raw['details']?.toString() ?? '',
      amount: raw['amount']?.toString() ?? '',
      isSubtotal: raw['isSubtotal'] as bool? ?? false,
      isTotal: raw['isTotal'] as bool? ?? false,
      isHeader: raw['isHeader'] as bool? ?? false,
    );
  }
}

/// Parses formatted currency/accounting amounts (`£1,250`, `(450.50)`, `-200`).
double? parseAccountingAmount(String raw) {
  var s = raw.trim();
  if (s.isEmpty) return null;
  var negative = false;
  if (s.startsWith('(') && s.endsWith(')')) {
    negative = true;
    s = s.substring(1, s.length - 1).trim();
  }
  s = s.replaceAll(RegExp(r'[£$€,\s]'), '');
  if (s.startsWith('(') && s.endsWith(')')) {
    negative = true;
    s = s.substring(1, s.length - 1).trim();
  }
  if (s.startsWith('-')) {
    negative = !negative;
    s = s.substring(1);
  } else if (s.startsWith('+')) {
    s = s.substring(1);
  }
  final parsed = double.tryParse(s);
  if (parsed == null || !parsed.isFinite) return null;
  final rounded = (parsed * 100).round() / 100.0;
  return negative ? -rounded : rounded;
}

/// Formats an accounting number with thousands commas and `(X)` for negatives.
String formatAccountingAmount(double value) {
  if (!value.isFinite) return '0';
  final rounded = (value * 100).round() / 100.0;
  final neg = rounded < 0;
  final absVal = rounded.abs();
  final hasDecimals = (absVal - absVal.truncateToDouble()).abs() > 1e-6;
  final fixed = hasDecimals ? absVal.toStringAsFixed(2) : absVal.toStringAsFixed(0);
  final parts = fixed.split('.');
  final intPart = parts[0];
  final buf = StringBuffer();
  for (var i = 0; i < intPart.length; i++) {
    final posFromRight = intPart.length - i;
    if (i > 0 && posFromRight % 3 == 0) {
      buf.write(',');
    }
    buf.write(intPart[i]);
  }
  if (parts.length > 1) {
    buf.write('.');
    buf.write(parts[1]);
  }
  final formatted = buf.toString();
  return neg ? '($formatted)' : formatted;
}

@immutable
class TAccountTotals {
  const TAccountTotals({
    required this.debitTotal,
    required this.creditTotal,
    required this.diff,
    required this.balancedTotal,
    required this.balanceSide,
    required this.balanceAmount,
  });

  final double debitTotal;
  final double creditTotal;
  final double diff;
  final double balancedTotal;
  /// `'debit'`, `'credit'`, or `'balanced'`.
  final String balanceSide;
  final double balanceAmount;
}

TAccountTotals computeTAccountTotals(AccountingShapeItem item) {
  var dr = 0.0;
  for (final r in item.drRows) {
    dr += parseAccountingAmount(r.amount) ?? 0.0;
  }
  var cr = 0.0;
  for (final r in item.crRows) {
    cr += parseAccountingAmount(r.amount) ?? 0.0;
  }
  dr = (dr * 100).round() / 100.0;
  cr = (cr * 100).round() / 100.0;
  final diff = ((dr - cr) * 100).round() / 100.0;
  final balanced = math.max(dr, cr);
  final side = diff.abs() < 0.005
      ? 'balanced'
      : (diff > 0 ? 'credit' : 'debit');
  return TAccountTotals(
    debitTotal: dr,
    creditTotal: cr,
    diff: diff,
    balancedTotal: balanced,
    balanceSide: side,
    balanceAmount: diff.abs(),
  );
}

List<double?> computeStatementRows(AccountingShapeItem item) {
  final out = List<double?>.filled(item.statementRows.length, null);
  if (item.kind == AccountingShapeKind.sofp) {
    var sectionRunning = 0.0;
    var grandRunning = 0.0;
    for (var i = 0; i < item.statementRows.length; i++) {
      final r = item.statementRows[i];
      if (r.isHeader) continue;
      if (r.isSubtotal) {
        final v = (sectionRunning * 100).round() / 100.0;
        out[i] = v;
        grandRunning += v;
        sectionRunning = 0.0;
      } else if (r.isTotal) {
        final v = ((grandRunning + sectionRunning) * 100).round() / 100.0;
        out[i] = v;
        sectionRunning = 0.0;
        grandRunning = 0.0;
      } else {
        final parsed = parseAccountingAmount(r.amount);
        if (parsed != null) {
          sectionRunning += parsed;
        }
        out[i] = parsed;
      }
    }
    return out;
  }

  // SPL: cumulative running total across rows.
  var running = 0.0;
  for (var i = 0; i < item.statementRows.length; i++) {
    final r = item.statementRows[i];
    if (r.isHeader) continue;
    if (r.isSubtotal || r.isTotal) {
      out[i] = (running * 100).round() / 100.0;
    } else {
      final parsed = parseAccountingAmount(r.amount);
      if (parsed != null) {
        running += parsed;
      }
      out[i] = parsed;
    }
  }
  return out;
}

/// Accounting templates (T-Account, SPL, SOFP) — completely blank by default
/// except structural headers (`Dr`, `Cr`, `Date`, `Details`).
@immutable
class AccountingShapeItem {
  const AccountingShapeItem({
    required this.id,
    required this.kind,
    required this.x,
    required this.y,
    required this.width,
    required this.height,
    this.title = '',
    this.isHandwrittenTitle = false,
    this.drRows = const <AccountingRow>[],
    this.crRows = const <AccountingRow>[],
    this.statementRows = const <AccountingRow>[],
    this.showTitle = true,
    this.titleInputMode = 'keyboard',
    this.currencySymbol = '£',
    this.showDateCol = true,
    this.showDetailsCol = true,
    this.showAmountCol = true,
    this.showTotals = true,
    this.showBalanceLines = true,
    this.balanceLabel,
    this.autoComputeTotals = true,
  });

  factory AccountingShapeItem.createBlank({
    required String id,
    required AccountingShapeKind kind,
    required double x,
    required double y,
    bool isHandwrittenTitle = false,
  }) {
    switch (kind) {
      case AccountingShapeKind.tAccount:
        return AccountingShapeItem(
          id: id,
          kind: kind,
          x: x,
          y: y,
          width: 520,
          height: 230,
          title: '',
          isHandwrittenTitle: isHandwrittenTitle,
          titleInputMode: isHandwrittenTitle ? 'stylus-blank' : 'keyboard',
          balanceLabel: 'Balance c/d',
          drRows: const <AccountingRow>[
            AccountingRow(),
            AccountingRow(),
            AccountingRow(),
            AccountingRow(),
          ],
          crRows: const <AccountingRow>[
            AccountingRow(),
            AccountingRow(),
            AccountingRow(),
            AccountingRow(),
          ],
        );
      case AccountingShapeKind.spl:
        return AccountingShapeItem(
          id: id,
          kind: kind,
          x: x,
          y: y,
          width: 520,
          height: 300,
          title: '',
          statementRows: const <AccountingRow>[
            AccountingRow(),
            AccountingRow(),
            AccountingRow(),
            AccountingRow(),
            AccountingRow(),
            AccountingRow(),
          ],
        );
      case AccountingShapeKind.sofp:
        return AccountingShapeItem(
          id: id,
          kind: kind,
          x: x,
          y: y,
          width: 520,
          height: 320,
          title: '',
          statementRows: const <AccountingRow>[
            AccountingRow(),
            AccountingRow(),
            AccountingRow(),
            AccountingRow(),
            AccountingRow(),
            AccountingRow(),
          ],
        );
    }
  }

  final String id;
  final AccountingShapeKind kind;
  final double x;
  final double y;
  final double width;
  final double height;
  final String title;
  final bool isHandwrittenTitle;
  final List<AccountingRow> drRows;
  final List<AccountingRow> crRows;
  final List<AccountingRow> statementRows;
  final bool showTitle;
  final String titleInputMode;
  final String currencySymbol;
  final bool showDateCol;
  final bool showDetailsCol;
  final bool showAmountCol;
  final bool showTotals;
  final bool showBalanceLines;
  final String? balanceLabel;
  final bool autoComputeTotals;

  AccountingShapeItem copyWith({
    double? x,
    double? y,
    double? width,
    double? height,
    String? title,
    bool? isHandwrittenTitle,
    List<AccountingRow>? drRows,
    List<AccountingRow>? crRows,
    List<AccountingRow>? statementRows,
    bool? showTitle,
    String? titleInputMode,
    String? currencySymbol,
    bool? showDateCol,
    bool? showDetailsCol,
    bool? showAmountCol,
    bool? showTotals,
    bool? showBalanceLines,
    String? balanceLabel,
    bool? autoComputeTotals,
  }) {
    final nextMode = titleInputMode ?? this.titleInputMode;
    final nextHandwritten = isHandwrittenTitle ??
        (titleInputMode != null
            ? titleInputMode == 'stylus-blank'
            : this.isHandwrittenTitle);
    return AccountingShapeItem(
      id: id,
      kind: kind,
      x: x ?? this.x,
      y: y ?? this.y,
      width: width ?? this.width,
      height: height ?? this.height,
      title: title ?? this.title,
      isHandwrittenTitle: nextHandwritten,
      drRows: drRows ?? this.drRows,
      crRows: crRows ?? this.crRows,
      statementRows: statementRows ?? this.statementRows,
      showTitle: showTitle ?? this.showTitle,
      titleInputMode: nextMode,
      currencySymbol: currencySymbol ?? this.currencySymbol,
      showDateCol: showDateCol ?? this.showDateCol,
      showDetailsCol: showDetailsCol ?? this.showDetailsCol,
      showAmountCol: showAmountCol ?? this.showAmountCol,
      showTotals: showTotals ?? this.showTotals,
      showBalanceLines: showBalanceLines ?? this.showBalanceLines,
      balanceLabel: balanceLabel ?? this.balanceLabel,
      autoComputeTotals: autoComputeTotals ?? this.autoComputeTotals,
    );
  }

  Map<String, Object?> toJson() => <String, Object?>{
    'id': id,
    'kind': kind.name,
    'x': x,
    'y': y,
    'w': width,
    'h': height,
    'title': title,
    if (isHandwrittenTitle) 'isHandwrittenTitle': true,
    'drRows': <Object?>[for (final r in drRows) r.toJson()],
    'crRows': <Object?>[for (final r in crRows) r.toJson()],
    'statementRows': <Object?>[for (final r in statementRows) r.toJson()],
    if (!showTitle) 'showTitle': false,
    if (titleInputMode != 'keyboard') 'titleInputMode': titleInputMode,
    if (currencySymbol != '£') 'currencySymbol': currencySymbol,
    if (!showDateCol) 'showDateCol': false,
    if (!showDetailsCol) 'showDetailsCol': false,
    if (!showAmountCol) 'showAmountCol': false,
    if (!showTotals) 'showTotals': false,
    if (!showBalanceLines) 'showBalanceLines': false,
    if (balanceLabel != null) 'balanceLabel': balanceLabel,
    if (!autoComputeTotals) 'autoComputeTotals': false,
  };

  static AccountingShapeItem? fromJson(Object? raw) {
    if (raw is! Map) return null;
    final kindName = raw['kind']?.toString() ?? 'tAccount';
    final kind = AccountingShapeKind.values.firstWhere(
      (k) => k.name == kindName,
      orElse: () => AccountingShapeKind.tAccount,
    );
    final handwritten = raw['isHandwrittenTitle'] as bool? ?? false;
    final mode = raw['titleInputMode']?.toString() ??
        (handwritten ? 'stylus-blank' : 'keyboard');
    return AccountingShapeItem(
      id: raw['id']?.toString() ?? 'acc_${DateTime.now().microsecondsSinceEpoch}',
      kind: kind,
      x: (raw['x'] as num?)?.toDouble() ?? 0.0,
      y: (raw['y'] as num?)?.toDouble() ?? 0.0,
      width: (raw['w'] as num?)?.toDouble() ?? 520.0,
      height: (raw['h'] as num?)?.toDouble() ?? 230.0,
      title: raw['title']?.toString() ?? '',
      isHandwrittenTitle: handwritten || mode == 'stylus-blank',
      drRows: _parseRows(raw['drRows']),
      crRows: _parseRows(raw['crRows']),
      statementRows: _parseRows(raw['statementRows']),
      showTitle: raw['showTitle'] as bool? ?? true,
      titleInputMode: mode,
      currencySymbol: raw['currencySymbol']?.toString() ?? '£',
      showDateCol: raw['showDateCol'] as bool? ?? true,
      showDetailsCol: raw['showDetailsCol'] as bool? ?? true,
      showAmountCol: raw['showAmountCol'] as bool? ?? true,
      showTotals: raw['showTotals'] as bool? ?? true,
      showBalanceLines: raw['showBalanceLines'] as bool? ?? true,
      balanceLabel: raw['balanceLabel']?.toString(),
      autoComputeTotals: raw['autoComputeTotals'] as bool? ?? true,
    );
  }

  static List<AccountingRow> _parseRows(Object? raw) {
    if (raw is! List) return const <AccountingRow>[];
    return <AccountingRow>[for (final r in raw) AccountingRow.fromJson(r)];
  }
}

@immutable
class NoteNotebook {
  const NoteNotebook({
    required this.id,
    required this.title,
    required this.colorHex,
    required this.createdAtMs,
    required this.updatedAtMs,
    this.courseCode,
    this.folder,
    this.isFavourite = false,
    this.deletedAtMs,
    this.lastPageId,
    this.order = 0,
    this.updatedAtHlc,
    this.webExtra,
  });

  final String id;
  final String title;
  final String? courseCode;
  final String colorHex;
  final String? folder;
  final bool isFavourite;
  final int createdAtMs;
  final int updatedAtMs;
  final int? deletedAtMs;
  final String? lastPageId;
  final int order;
  final String? updatedAtHlc;
  final Map<String, Object?>? webExtra;

  bool get isDeleted => deletedAtMs != null;

  String get badgeText {
    final explicit = courseCode?.trim() ?? '';
    if (explicit.isNotEmpty) {
      return explicit.substring(0, math.min(6, explicit.length)).toUpperCase();
    }
    final words = title.trim().split(RegExp(r'\s+')).where((w) => w.isNotEmpty).toList();
    if (words.isEmpty) return 'NB';
    if (RegExp(r'^[A-Za-z]{2,4}\d{2,4}[A-Za-z]?$').hasMatch(words.first)) {
      return words.first.toUpperCase();
    }
    if (words.length >= 2) {
      return '${words[0][0]}${words[1][0]}'.toUpperCase();
    }
    return words.first.substring(0, math.min(2, words.first.length)).toUpperCase();
  }

  NoteNotebook copyWith({
    String? title,
    String? courseCode,
    String? colorHex,
    String? folder,
    bool? isFavourite,
    int? updatedAtMs,
    int? deletedAtMs,
    bool clearDeletedAt = false,
    String? lastPageId,
    int? order,
    String? updatedAtHlc,
    Map<String, Object?>? webExtra,
  }) {
    return NoteNotebook(
      id: id,
      title: title ?? this.title,
      courseCode: courseCode ?? this.courseCode,
      colorHex: colorHex ?? this.colorHex,
      folder: folder ?? this.folder,
      isFavourite: isFavourite ?? this.isFavourite,
      createdAtMs: createdAtMs,
      updatedAtMs: updatedAtMs ?? this.updatedAtMs,
      deletedAtMs: clearDeletedAt ? null : (deletedAtMs ?? this.deletedAtMs),
      lastPageId: lastPageId ?? this.lastPageId,
      order: order ?? this.order,
      updatedAtHlc: updatedAtHlc ?? this.updatedAtHlc,
      webExtra: webExtra ?? this.webExtra,
    );
  }

  Map<String, Object?> toJson() => <String, Object?>{
    'id': id,
    'title': title,
    if (courseCode != null) 'courseCode': courseCode,
    'colorHex': colorHex,
    if (folder != null) 'folder': folder,
    'isFavourite': isFavourite,
    'createdAtMs': createdAtMs,
    'updatedAtMs': updatedAtMs,
    if (deletedAtMs != null) 'deletedAtMs': deletedAtMs,
    if (lastPageId != null) 'lastPageId': lastPageId,
    if (order != 0) 'order': order,
    if (updatedAtHlc != null) 'updatedAtHlc': updatedAtHlc,
    if (webExtra != null) 'webExtra': webExtra,
  };

  static NoteNotebook? fromJson(Object? raw) {
    if (raw is! Map) return null;
    final id = raw['id']?.toString();
    final title = raw['title']?.toString();
    if (id == null || title == null) return null;
    return NoteNotebook(
      id: id,
      title: title,
      courseCode: raw['courseCode']?.toString(),
      colorHex: raw['colorHex']?.toString() ?? '#D97757',
      folder: raw['folder']?.toString(),
      isFavourite: raw['isFavourite'] as bool? ?? false,
      createdAtMs: (raw['createdAtMs'] as num?)?.toInt() ?? 0,
      updatedAtMs: (raw['updatedAtMs'] as num?)?.toInt() ?? 0,
      deletedAtMs: (raw['deletedAtMs'] as num?)?.toInt(),
      lastPageId: raw['lastPageId']?.toString(),
      order: (raw['order'] as num?)?.toInt() ?? 0,
      updatedAtHlc: raw['updatedAtHlc']?.toString(),
      webExtra: raw['webExtra'] is Map
          ? Map<String, Object?>.from(raw['webExtra'] as Map)
          : null,
    );
  }
}

@immutable
class NoteSection {
  const NoteSection({
    required this.id,
    required this.notebookId,
    required this.title,
    required this.colorHex,
    required this.order,
    required this.createdAtMs,
    required this.updatedAtMs,
    this.deletedAtMs,
    this.updatedAtHlc,
    this.webExtra,
  });

  final String id;
  final String notebookId;
  final String title;
  final String colorHex;
  final int order;
  final int createdAtMs;
  final int updatedAtMs;
  final int? deletedAtMs;
  final String? updatedAtHlc;
  final Map<String, Object?>? webExtra;

  bool get isDeleted => deletedAtMs != null;

  NoteSection copyWith({
    String? title,
    String? colorHex,
    int? order,
    int? updatedAtMs,
    int? deletedAtMs,
    bool clearDeletedAt = false,
    String? updatedAtHlc,
    Map<String, Object?>? webExtra,
  }) {
    return NoteSection(
      id: id,
      notebookId: notebookId,
      title: title ?? this.title,
      colorHex: colorHex ?? this.colorHex,
      order: order ?? this.order,
      createdAtMs: createdAtMs,
      updatedAtMs: updatedAtMs ?? this.updatedAtMs,
      deletedAtMs: clearDeletedAt ? null : (deletedAtMs ?? this.deletedAtMs),
      updatedAtHlc: updatedAtHlc ?? this.updatedAtHlc,
      webExtra: webExtra ?? this.webExtra,
    );
  }

  Map<String, Object?> toJson() => <String, Object?>{
    'id': id,
    'notebookId': notebookId,
    'title': title,
    'colorHex': colorHex,
    'order': order,
    'createdAtMs': createdAtMs,
    'updatedAtMs': updatedAtMs,
    if (deletedAtMs != null) 'deletedAtMs': deletedAtMs,
    if (updatedAtHlc != null) 'updatedAtHlc': updatedAtHlc,
    if (webExtra != null) 'webExtra': webExtra,
  };

  static NoteSection? fromJson(Object? raw) {
    if (raw is! Map) return null;
    final id = raw['id']?.toString();
    final notebookId = raw['notebookId']?.toString();
    if (id == null || notebookId == null) return null;
    return NoteSection(
      id: id,
      notebookId: notebookId,
      title: raw['title']?.toString() ?? 'Section',
      colorHex: raw['colorHex']?.toString() ?? '#D97757',
      order: (raw['order'] as num?)?.toInt() ?? 0,
      createdAtMs: (raw['createdAtMs'] as num?)?.toInt() ?? 0,
      updatedAtMs: (raw['updatedAtMs'] as num?)?.toInt() ?? 0,
      deletedAtMs: (raw['deletedAtMs'] as num?)?.toInt(),
      updatedAtHlc: raw['updatedAtHlc']?.toString(),
      webExtra: raw['webExtra'] is Map
          ? Map<String, Object?>.from(raw['webExtra'] as Map)
          : null,
    );
  }
}

@immutable
class NotePage {
  const NotePage({
    required this.id,
    required this.notebookId,
    required this.sectionId,
    required this.title,
    required this.order,
    required this.createdAtMs,
    required this.updatedAtMs,
    this.parentPageId,
    this.deletedAtMs,
    this.paperTemplate = PaperTemplate.blank,
    this.paperTone = PaperTone.warmCream,
    this.printouts = const <PagePrintout>[],
    this.outline = const <OutlineEntry>[],
    this.textBoxes = const <TextBoxItem>[],
    this.vectorShapes = const <VectorShapeItem>[],
    this.accountingShapes = const <AccountingShapeItem>[],
    this.lastViewport,
    this.strokeCount = 0,
    this.ocrText = '',
    this.updatedAtHlc,
    this.webExtra,
  });

  final String id;
  final String notebookId;
  final String sectionId;
  final String? parentPageId;
  final String title;
  final int order;
  final int createdAtMs;
  final int updatedAtMs;
  final int? deletedAtMs;
  final PaperTemplate paperTemplate;
  final PaperTone paperTone;
  final List<PagePrintout> printouts;
  final List<OutlineEntry> outline;
  final List<TextBoxItem> textBoxes;
  final List<VectorShapeItem> vectorShapes;
  final List<AccountingShapeItem> accountingShapes;
  final PersistedViewport? lastViewport;
  final int strokeCount;
  final String ocrText;
  final String? updatedAtHlc;
  final Map<String, Object?>? webExtra;

  bool get isDeleted => deletedAtMs != null;
  bool get hasPdf => printouts.any((p) => p.kind == PrintoutKind.pdf);
  bool get hasPrintouts => printouts.isNotEmpty;

  String get snippet {
    if (ocrText.trim().isNotEmpty) {
      return ocrText.trim();
    }
    final textContent = textBoxes
        .map((t) => t.text.trim())
        .where((t) => t.isNotEmpty)
        .join(' · ');
    if (textContent.isNotEmpty) return textContent;
    if (printouts.isNotEmpty) {
      final first = printouts.first;
      return '${first.fileName} · ${first.pageCount} pages';
    }
    return 'Blank canvas · ready for Apple Pencil & notes';
  }

  NotePage copyWith({
    String? notebookId,
    String? sectionId,
    String? parentPageId,
    bool clearParentPageId = false,
    String? title,
    int? order,
    int? updatedAtMs,
    int? deletedAtMs,
    bool clearDeletedAt = false,
    PaperTemplate? paperTemplate,
    PaperTone? paperTone,
    List<PagePrintout>? printouts,
    List<OutlineEntry>? outline,
    List<TextBoxItem>? textBoxes,
    List<VectorShapeItem>? vectorShapes,
    List<AccountingShapeItem>? accountingShapes,
    PersistedViewport? lastViewport,
    int? strokeCount,
    String? ocrText,
    String? updatedAtHlc,
    Map<String, Object?>? webExtra,
  }) {
    return NotePage(
      id: id,
      notebookId: notebookId ?? this.notebookId,
      sectionId: sectionId ?? this.sectionId,
      parentPageId:
          clearParentPageId ? null : (parentPageId ?? this.parentPageId),
      title: title ?? this.title,
      order: order ?? this.order,
      createdAtMs: createdAtMs,
      updatedAtMs: updatedAtMs ?? this.updatedAtMs,
      deletedAtMs: clearDeletedAt ? null : (deletedAtMs ?? this.deletedAtMs),
      paperTemplate: paperTemplate ?? this.paperTemplate,
      paperTone: paperTone ?? this.paperTone,
      printouts: printouts ?? this.printouts,
      outline: outline ?? this.outline,
      textBoxes: textBoxes ?? this.textBoxes,
      vectorShapes: vectorShapes ?? this.vectorShapes,
      accountingShapes: accountingShapes ?? this.accountingShapes,
      lastViewport: lastViewport ?? this.lastViewport,
      strokeCount: strokeCount ?? this.strokeCount,
      ocrText: ocrText ?? this.ocrText,
      updatedAtHlc: updatedAtHlc ?? this.updatedAtHlc,
      webExtra: webExtra ?? this.webExtra,
    );
  }

  Map<String, Object?> toIndexJson() => <String, Object?>{
    'id': id,
    'notebookId': notebookId,
    'sectionId': sectionId,
    if (parentPageId != null) 'parentPageId': parentPageId,
    'title': title,
    'order': order,
    'createdAtMs': createdAtMs,
    'updatedAtMs': updatedAtMs,
    if (deletedAtMs != null) 'deletedAtMs': deletedAtMs,
    'paperTemplate': paperTemplate.name,
    'paperTone': paperTone.name,
    'printouts': <Object?>[for (final pr in printouts) pr.toJson()],
    if (lastViewport != null) 'lastViewport': lastViewport!.toJson(),
    'strokeCount': strokeCount,
    if (ocrText.isNotEmpty) 'ocrText': ocrText,
    if (updatedAtHlc != null) 'updatedAtHlc': updatedAtHlc,
    if (webExtra != null) 'webExtra': webExtra,
  };

  static NotePage? fromIndexJson(Object? raw) {
    if (raw is! Map) return null;
    final id = raw['id']?.toString();
    final notebookId = raw['notebookId']?.toString();
    final sectionId = raw['sectionId']?.toString();
    if (id == null || notebookId == null || sectionId == null) return null;

    final tplName = raw['paperTemplate']?.toString() ?? 'blank';
    final tpl = PaperTemplate.values.firstWhere(
      (t) => t.name == tplName,
      orElse: () => PaperTemplate.blank,
    );
    final toneName = raw['paperTone']?.toString() ?? 'warmCream';
    final tone = PaperTone.values.firstWhere(
      (t) => t.name == toneName,
      orElse: () => PaperTone.warmCream,
    );

    final printouts = <PagePrintout>[];
    final rawPrintouts = raw['printouts'];
    if (rawPrintouts is List) {
      for (final pr in rawPrintouts) {
        final parsed = PagePrintout.fromJson(pr);
        if (parsed != null) printouts.add(parsed);
      }
    }

    return NotePage(
      id: id,
      notebookId: notebookId,
      sectionId: sectionId,
      parentPageId: raw['parentPageId']?.toString(),
      title: raw['title']?.toString() ?? 'Untitled Page',
      order: (raw['order'] as num?)?.toInt() ?? 0,
      createdAtMs: (raw['createdAtMs'] as num?)?.toInt() ?? 0,
      updatedAtMs: (raw['updatedAtMs'] as num?)?.toInt() ?? 0,
      deletedAtMs: (raw['deletedAtMs'] as num?)?.toInt(),
      paperTemplate: tpl,
      paperTone: tone,
      printouts: printouts,
      lastViewport: PersistedViewport.fromJson(raw['lastViewport']),
      strokeCount: (raw['strokeCount'] as num?)?.toInt() ?? 0,
      ocrText: raw['ocrText']?.toString() ?? '',
      updatedAtHlc: raw['updatedAtHlc']?.toString(),
      webExtra: raw['webExtra'] is Map
          ? Map<String, Object?>.from(raw['webExtra'] as Map)
          : null,
    );
  }
}

@immutable
class SlopSubtask {
  const SlopSubtask({
    required this.id,
    required this.title,
    this.completed = false,
  });

  final String id;
  final String title;
  final bool completed;

  SlopSubtask copyWith({String? title, bool? completed}) {
    return SlopSubtask(
      id: id,
      title: title ?? this.title,
      completed: completed ?? this.completed,
    );
  }

  Map<String, Object?> toJson() => <String, Object?>{
    'id': id,
    'title': title,
    'completed': completed,
  };

  static SlopSubtask? fromJson(Object? raw) {
    if (raw is! Map) return null;
    final id = raw['id']?.toString();
    final title = raw['title']?.toString();
    if (id == null || title == null) return null;
    return SlopSubtask(
      id: id,
      title: title,
      completed: raw['completed'] as bool? ?? false,
    );
  }
}

@immutable
class SlopTodoItem {
  const SlopTodoItem({
    required this.id,
    required this.title,
    required this.order,
    required this.createdAtMs,
    required this.updatedAtMs,
    this.completed = false,
    this.urgent = false,
    this.dueDateIso,
    this.notes = '',
    this.subtasks = const <SlopSubtask>[],
  });

  final String id;
  final String title;
  final int order;
  final int createdAtMs;
  final int updatedAtMs;
  final bool completed;
  final bool urgent;
  final String? dueDateIso;
  final String notes;
  final List<SlopSubtask> subtasks;

  bool get isDueOrOverdue {
    if (completed || dueDateIso == null || dueDateIso!.isEmpty) return false;
    final parsed = DateTime.tryParse(dueDateIso!);
    if (parsed == null) return false;
    final now = DateTime.now();
    final today = DateTime(now.year, now.month, now.day, 23, 59, 59);
    return !parsed.isAfter(today);
  }

  SlopTodoItem copyWith({
    String? title,
    int? order,
    int? updatedAtMs,
    bool? completed,
    bool? urgent,
    String? dueDateIso,
    bool clearDueDate = false,
    String? notes,
    List<SlopSubtask>? subtasks,
  }) {
    return SlopTodoItem(
      id: id,
      title: title ?? this.title,
      order: order ?? this.order,
      createdAtMs: createdAtMs,
      updatedAtMs: updatedAtMs ?? this.updatedAtMs,
      completed: completed ?? this.completed,
      urgent: urgent ?? this.urgent,
      dueDateIso: clearDueDate ? null : (dueDateIso ?? this.dueDateIso),
      notes: notes ?? this.notes,
      subtasks: subtasks ?? this.subtasks,
    );
  }

  Map<String, Object?> toJson() => <String, Object?>{
    'id': id,
    'title': title,
    'order': order,
    'createdAtMs': createdAtMs,
    'updatedAtMs': updatedAtMs,
    'completed': completed,
    'urgent': urgent,
    if (dueDateIso != null) 'dueDateIso': dueDateIso,
    if (notes.isNotEmpty) 'notes': notes,
    if (subtasks.isNotEmpty)
      'subtasks': <Object?>[for (final s in subtasks) s.toJson()],
  };

  static SlopTodoItem? fromJson(Object? raw) {
    if (raw is! Map) return null;
    final id = raw['id']?.toString();
    final title = raw['title']?.toString();
    if (id == null || title == null) return null;
    final subtasks = <SlopSubtask>[];
    if (raw['subtasks'] is List) {
      for (final s in raw['subtasks'] as List) {
        final parsed = SlopSubtask.fromJson(s);
        if (parsed != null) subtasks.add(parsed);
      }
    }
    return SlopTodoItem(
      id: id,
      title: title,
      order: (raw['order'] as num?)?.toInt() ?? 0,
      createdAtMs: (raw['createdAtMs'] as num?)?.toInt() ?? 0,
      updatedAtMs: (raw['updatedAtMs'] as num?)?.toInt() ?? 0,
      completed: raw['completed'] as bool? ?? false,
      urgent: raw['urgent'] as bool? ?? false,
      dueDateIso: raw['dueDateIso']?.toString(),
      notes: raw['notes']?.toString() ?? '',
      subtasks: subtasks,
    );
  }
}
