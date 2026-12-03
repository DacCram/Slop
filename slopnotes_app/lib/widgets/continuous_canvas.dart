import 'dart:async';
import 'dart:math' as math;
import 'dart:ui' as ui;

import 'package:flutter/foundation.dart';
import 'package:flutter/gestures.dart';
import 'package:flutter/rendering.dart' show RenderRepaintBoundary;
import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';
import 'package:pdfx/pdfx.dart' as pdfx;

import '../docs/office_renderer.dart';
import '../ink/ink_engine.dart';
import '../models/ink.dart';
import '../models/settings.dart';
import '../models/viewport_transform.dart';
import '../models/workspace.dart';
import '../services/file_reader.dart';
import '../services/platform_storage.dart';
import '../theme/slop_theme.dart'
    show
        SlopTokens,
        hexToColor,
        kCuratedInkSwatches,
        paperToneInfo;
import 'accounting_shape_layer.dart';
import 'canvas_ruler.dart';
import 'glass/glass.dart';
import 'ink_painter.dart';
import 'liquid_glass.dart';
import 'rich_inserts_layer.dart';
import 'text_box_layer.dart';
import 'vector_shape_layer.dart';

const double kPrintoutLeftGutter = 220.0;
const double kPrintoutRightSpace = 720.0;
const double kPrintoutPageGap = 28.0;
const double kBlankCanvasWidth = 1480.0;
const double kBlankCanvasHeight = 2200.0;

/// Website (c0ba99e) zoom limits.
const double kMinZoom = 0.5;
const double kMaxZoom = 3.0;
const double _kZoomRubberBandResistance = 0.55;
const double _kZoomRubberBandLimit = 0.2;
const Duration _kZoomSpringBack = Duration(milliseconds: 260);

double _rubberBandStretch(double over) =>
    _kZoomRubberBandLimit *
    (1 - 1 / (1 + (_kZoomRubberBandResistance * over) / _kZoomRubberBandLimit));

/// Website `rubberBandZoomScale`: inside the limits a pinch follows the
/// fingers; past them it stretches on a rubber band that resists more the
/// further it is pulled (springs back on release).
double rubberBandZoomScale(double raw) {
  if (!raw.isFinite || raw <= 0) return kMinZoom;
  if (raw < kMinZoom) {
    return kMinZoom * math.exp(-_rubberBandStretch(math.log(kMinZoom / raw)));
  }
  if (raw > kMaxZoom) {
    return kMaxZoom * math.exp(_rubberBandStretch(math.log(raw / kMaxZoom)));
  }
  return raw;
}

const List<double> _kDarkPrintoutMatrix = <double>[
  0.482, -1.201, -0.121, 0.0, 234.6,
  -0.358, -0.361, -0.121, 0.0, 234.6,
  -0.358, -1.201, 0.719, 0.0, 234.6,
  0.0, 0.0, 0.0, 1.0, 0.0,
];

/// Local (in-memory) clipboard captured by the lasso action bar.
///
/// No OS clipboard plugin is used: strokes and text boxes are copied as plain
/// model objects and re-issued with fresh IDs when pasted.
@immutable
class LassoClipboard {
  const LassoClipboard({
    this.strokes = const <InkStroke>[],
    this.textBoxes = const <TextBoxItem>[],
    this.vectorShapes = const <VectorShapeItem>[],
    this.accountingShapes = const <AccountingShapeItem>[],
    this.pageIndex = 0,
  });

  static const LassoClipboard empty = LassoClipboard();

  final List<InkStroke> strokes;
  final List<TextBoxItem> textBoxes;
  final List<VectorShapeItem> vectorShapes;
  final List<AccountingShapeItem> accountingShapes;
  final int pageIndex;

  bool get isEmpty =>
      strokes.isEmpty &&
      textBoxes.isEmpty &&
      vectorShapes.isEmpty &&
      accountingShapes.isEmpty;

  int get itemCount =>
      strokes.length +
      textBoxes.length +
      vectorShapes.length +
      accountingShapes.length;
}

typedef LassoCloneResult = ({
  List<InkStroke> strokes,
  List<TextBoxItem> textBoxes,
  List<VectorShapeItem> vectorShapes,
  List<AccountingShapeItem> accountingShapes,
  Set<String> strokeIds,
  Set<String> textBoxIds,
  Set<String> vectorShapeIds,
  Set<String> accountingShapeIds,
});

typedef LassoPromoteResult = ({
  TextBoxItem textBox,
  VectorShapeItem? outline,
  Set<String> consumedTextBoxIds,
});

/// Pure helpers behind the lasso selection bar. Kept separate from the widget
/// so selection mutations can be tested without a real device or stylus.
class LassoSelectionActions {
  static int _idSequence = 0;

  /// Produces a collision-resistant ID without requiring a platform plugin.
  static String newId(String prefix, Set<String> used) {
    while (true) {
      _idSequence++;
      final candidate =
          '${prefix}_sel_${DateTime.now().microsecondsSinceEpoch}_$_idSequence';
      if (!used.contains(candidate)) {
        used.add(candidate);
        return candidate;
      }
    }
  }

  static LassoClipboard copy({
    required List<InkStroke> pageStrokes,
    required Set<String> selectedStrokeIds,
    required List<TextBoxItem> textBoxes,
    required Set<String> selectedTextBoxIds,
    List<VectorShapeItem> vectorShapes = const <VectorShapeItem>[],
    Set<String> selectedVectorShapeIds = const <String>{},
    List<AccountingShapeItem> accountingShapes = const <AccountingShapeItem>[],
    Set<String> selectedAccountingShapeIds = const <String>{},
    required int pageIndex,
  }) {
    return LassoClipboard(
      pageIndex: pageIndex,
      strokes: <InkStroke>[
        for (final stroke in pageStrokes)
          if (selectedStrokeIds.contains(stroke.id)) stroke,
      ],
      textBoxes: <TextBoxItem>[
        for (final box in textBoxes)
          if (selectedTextBoxIds.contains(box.id)) box,
      ],
      vectorShapes: <VectorShapeItem>[
        for (final vs in vectorShapes)
          if (selectedVectorShapeIds.contains(vs.id)) vs,
      ],
      accountingShapes: <AccountingShapeItem>[
        for (final acc in accountingShapes)
          if (selectedAccountingShapeIds.contains(acc.id)) acc,
      ],
    );
  }

  /// Clones clipboard contents with new IDs, optionally onto another page.
  /// [worldOffset] is converted to normalized stroke deltas via [pageSize].
  static LassoCloneResult clone({
    required LassoClipboard clipboard,
    required int targetPageIndex,
    required Offset worldOffset,
    required Size pageSize,
    Set<String> existingStrokeIds = const <String>{},
    Set<String> existingTextBoxIds = const <String>{},
    Set<String> existingVectorShapeIds = const <String>{},
    Set<String> existingAccountingShapeIds = const <String>{},
  }) {
    final usedStrokeIds = <String>{
      ...existingStrokeIds,
      for (final stroke in clipboard.strokes) stroke.id,
    };
    final usedTextBoxIds = <String>{
      ...existingTextBoxIds,
      for (final box in clipboard.textBoxes) box.id,
    };
    final usedVectorIds = <String>{
      ...existingVectorShapeIds,
      for (final vs in clipboard.vectorShapes) vs.id,
    };
    final usedAccIds = <String>{
      ...existingAccountingShapeIds,
      for (final acc in clipboard.accountingShapes) acc.id,
    };
    final dx = pageSize.width > 0 ? worldOffset.dx / pageSize.width : 0.0;
    final dy = pageSize.height > 0 ? worldOffset.dy / pageSize.height : 0.0;

    final strokes = <InkStroke>[];
    final strokeIds = <String>{};
    for (final stroke in clipboard.strokes) {
      final id = newId('ink', usedStrokeIds);
      strokes.add(
        stroke.copyWith(
          id: id,
          pageIndex: targetPageIndex,
          points: <InkPoint>[
            for (final point in stroke.points)
              point.copyWith(x: point.x + dx, y: point.y + dy),
          ],
        ),
      );
      strokeIds.add(id);
    }

    final textBoxes = <TextBoxItem>[];
    final textBoxIds = <String>{};
    for (final box in clipboard.textBoxes) {
      final id = newId('tb', usedTextBoxIds);
      textBoxes.add(
        TextBoxItem(
          id: id,
          x: box.x + worldOffset.dx,
          y: box.y + worldOffset.dy,
          width: box.width,
          height: box.height,
          text: box.text,
          fontSize: box.fontSize,
          bold: box.bold,
          italic: box.italic,
          underline: box.underline,
          colorHex: box.colorHex,
          fontFamily: box.fontFamily,
          styleVariant: box.styleVariant,
          isChecklist: box.isChecklist,
          checked: box.checked,
          tag: box.tag,
          customTagLabel: box.customTagLabel,
        ),
      );
      textBoxIds.add(id);
    }

    final vectorShapes = <VectorShapeItem>[];
    final vectorShapeIds = <String>{};
    for (final vs in clipboard.vectorShapes) {
      final id = newId('vs', usedVectorIds);
      vectorShapes.add(
        VectorShapeItem(
          id: id,
          kind: vs.kind,
          x: vs.x + worldOffset.dx,
          y: vs.y + worldOffset.dy,
          width: vs.width,
          height: vs.height,
          strokeColorHex: vs.strokeColorHex,
          fillColorHex: vs.fillColorHex,
          strokeWidth: vs.strokeWidth,
          rotationDeg: vs.rotationDeg,
        ),
      );
      vectorShapeIds.add(id);
    }

    final accountingShapes = <AccountingShapeItem>[];
    final accountingShapeIds = <String>{};
    for (final acc in clipboard.accountingShapes) {
      final id = newId('acc', usedAccIds);
      accountingShapes.add(
        AccountingShapeItem(
          id: id,
          kind: acc.kind,
          x: acc.x + worldOffset.dx,
          y: acc.y + worldOffset.dy,
          width: acc.width,
          height: acc.height,
          title: acc.title,
          isHandwrittenTitle: acc.isHandwrittenTitle,
          drRows: List<AccountingRow>.of(acc.drRows),
          crRows: List<AccountingRow>.of(acc.crRows),
          statementRows: List<AccountingRow>.of(acc.statementRows),
          showTitle: acc.showTitle,
          titleInputMode: acc.titleInputMode,
          currencySymbol: acc.currencySymbol,
          showDateCol: acc.showDateCol,
          showDetailsCol: acc.showDetailsCol,
          showAmountCol: acc.showAmountCol,
          showTotals: acc.showTotals,
          showBalanceLines: acc.showBalanceLines,
          balanceLabel: acc.balanceLabel,
          autoComputeTotals: acc.autoComputeTotals,
        ),
      );
      accountingShapeIds.add(id);
    }

    return (
      strokes: strokes,
      textBoxes: textBoxes,
      vectorShapes: vectorShapes,
      accountingShapes: accountingShapes,
      strokeIds: strokeIds,
      textBoxIds: textBoxIds,
      vectorShapeIds: vectorShapeIds,
      accountingShapeIds: accountingShapeIds,
    );
  }

  static List<InkStroke> recolorStrokes({
    required List<InkStroke> strokes,
    required Set<String> selectedIds,
    required int colorArgb,
  }) {
    return <InkStroke>[
      for (final stroke in strokes)
        selectedIds.contains(stroke.id)
            ? stroke.copyWith(colorArgb: colorArgb)
            : stroke,
    ];
  }

  static List<InkStroke> tidySelectedStrokes({
    required List<InkStroke> strokes,
    required Set<String> selectedIds,
    required double scale,
  }) {
    return <InkStroke>[
      for (final stroke in strokes)
        selectedIds.contains(stroke.id) && stroke.tool == InkTool.pen
            ? InkEngine.cleanupHandwritingStroke(
                stroke,
                scale: scale,
                strength: CleanupStrength.strong,
              )
            : stroke,
    ];
  }

  static List<TextBoxItem> recolorTextBoxes({
    required List<TextBoxItem> textBoxes,
    required Set<String> selectedIds,
    required String colorHex,
  }) {
    return <TextBoxItem>[
      for (final box in textBoxes)
        selectedIds.contains(box.id) ? box.copyWith(colorHex: colorHex) : box,
    ];
  }

  /// World-space bounds used to place a promoted text/math box.
  static Rect? selectionBounds({
    required List<InkStroke> strokes,
    required List<TextBoxItem> textBoxes,
    required Size pageSize,
  }) {
    Rect? bounds;
    for (final stroke in strokes) {
      final b = stroke.bounds;
      final rect = Rect.fromLTWH(
        b.left * pageSize.width,
        b.top * pageSize.height,
        math.max(1.0, b.width * pageSize.width),
        math.max(1.0, b.height * pageSize.height),
      );
      bounds = bounds == null
          ? rect
          : Rect.fromLTRB(
              math.min(bounds.left, rect.left),
              math.min(bounds.top, rect.top),
              math.max(bounds.right, rect.right),
              math.max(bounds.bottom, rect.bottom),
            );
    }
    for (final box in textBoxes) {
      final rect = Rect.fromLTWH(box.x, box.y, box.width, box.height);
      bounds = bounds == null
          ? rect
          : Rect.fromLTRB(
              math.min(bounds.left, rect.left),
              math.min(bounds.top, rect.top),
              math.max(bounds.right, rect.right),
              math.max(bounds.bottom, rect.bottom),
            );
    }
    return bounds;
  }

  /// Promotes selected content to an editable text box. Existing text is
  /// carried over; ink without text gets a manual-entry placeholder because
  /// this build has no OCR. Math mode adds a persistent outlined rectangle.
  static LassoPromoteResult promote({
    required List<TextBoxItem> selectedTextBoxes,
    required Rect bounds,
    required String fallbackColorHex,
    required bool isMath,
    required String textBoxId,
    required String outlineId,
  }) {
    final ordered = <TextBoxItem>[...selectedTextBoxes]
      ..sort((a, b) => a.y != b.y ? a.y.compareTo(b.y) : a.x.compareTo(b.x));
    final first = ordered.isEmpty ? null : ordered.first;
    final carriedText = ordered
        .map((box) => box.text.trim())
        .where((text) => text.isNotEmpty)
        .join('\n');
    final text = carriedText.isEmpty
        ? (isMath ? 'Type math here' : 'Type here')
        : carriedText;

    final box = TextBoxItem(
      id: textBoxId,
      x: bounds.left,
      y: bounds.top,
      width: math.max(bounds.width, isMath ? 220.0 : 240.0),
      height: math.max(bounds.height, isMath ? 58.0 : 44.0),
      text: text,
      fontSize: first?.fontSize ?? (isMath ? 16.0 : 15.0),
      bold: first?.bold ?? false,
      italic: first?.italic ?? false,
      underline: first?.underline ?? false,
      colorHex: first?.colorHex ?? fallbackColorHex,
    );

    final outline = !isMath
        ? null
        : VectorShapeItem(
            id: outlineId,
            kind: VectorShapeKind.roundedRect,
            x: box.x - 6,
            y: box.y - 6,
            width: box.width + 12,
            height: box.height + 12,
            strokeColorHex: box.colorHex,
            strokeWidth: 1.5,
          );

    return (
      textBox: box,
      outline: outline,
      consumedTextBoxIds: <String>{
        for (final item in ordered) item.id,
      },
    );
  }

  /// Applies strong handwriting cleanup to selected pen strokes.
  static List<InkStroke> tidyStrokes({
    required List<InkStroke> strokes,
    required Set<String> selectedIds,
    required double scale,
  }) {
    return <InkStroke>[
      for (final s in strokes)
        if (selectedIds.contains(s.id) &&
            s.tool == InkTool.pen &&
            s.points.length >= 3)
          InkEngine.cleanupHandwritingStroke(
            s,
            scale: scale,
            strength: CleanupStrength.strong,
          )
        else
          s,
    ];
  }
}

@immutable
class SearchHighlightRect {
  const SearchHighlightRect({
    required this.x,
    required this.y,
    required this.width,
    required this.height,
  });

  final double x;
  final double y;
  final double height;
  final double width;

  Rect get rect => Rect.fromLTWH(x, y, width, height);
}

@immutable
class StageVisiblePage {
  const StageVisiblePage({
    required this.pageNumber,
    required this.pageCount,
    required this.worldY,
  });

  final int pageNumber;
  final int pageCount;
  final double worldY;

  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      other is StageVisiblePage &&
          other.pageNumber == pageNumber &&
          other.pageCount == pageCount;

  @override
  int get hashCode => Object.hash(pageNumber, pageCount);
}

@immutable
class HoverCursorState {
  const HoverCursorState({
    required this.localPos,
    required this.diameter,
    required this.isRing,
    required this.color,
    required this.opacity,
  });

  final Offset localPos;
  final double diameter;
  final bool isRing;
  final Color color;
  final double opacity;
}

class PlacedPrintoutSlice {
  const PlacedPrintoutSlice({
    required this.globalPageIndex,
    required this.printout,
    required this.localPageIndex,
    required this.pageRect,
    required this.rowRect,
  });

  final int globalPageIndex;
  final PagePrintout printout;
  final int localPageIndex;
  final Rect pageRect;
  final Rect rowRect;
}

@immutable
class LassoSelectionSummary {
  const LassoSelectionSummary({
    required this.count,
    required this.strokeCount,
    required this.textBoxCount,
    this.vectorShapeCount = 0,
    this.accountingShapeCount = 0,
    this.boundsWorld,
    this.pageIndex = 0,
  });

  final int count;
  final int strokeCount;
  final int textBoxCount;
  final int vectorShapeCount;
  final int accountingShapeCount;
  final Rect? boundsWorld;
  final int pageIndex;
}

class ContinuousCanvasController {
  _ContinuousCanvasState? _state;
  final ValueNotifier<double> scaleNotifier = ValueNotifier<double>(0.78);
  final ValueNotifier<int> visiblePageNotifier = ValueNotifier<int>(1);
  final ValueNotifier<bool> inkingFadeNotifier = ValueNotifier<bool>(false);
  final ValueNotifier<StageVisiblePage?> visiblePageInfoNotifier =
      ValueNotifier<StageVisiblePage?>(null);
  final ValueNotifier<LassoSelectionSummary?> lassoSelectionNotifier =
      ValueNotifier<LassoSelectionSummary?>(null);

  void zoomIn() => _state?._stepZoomGrid(1);
  void zoomOut() => _state?._stepZoomGrid(-1);
  void resetZoom100() => _state?._zoomToScaleCentered(1.0);

  /// Fits document width while preserving the current page & vertical context.
  void fitWidthPreservingContext() => _state?._fitWidthPreservingContext();

  void scrollToPage(int oneBasedPage) => _state?._scrollToPage(oneBasedPage);
  void scrollToWorldY(double worldY) => _state?._scrollToWorldY(worldY);
  void scrollToTop() => _state?._scrollToTop();
  void setActiveToolImmediate(InkTool tool) =>
      _state?._setActiveToolImmediate(tool);

  bool get hasLassoSelection => _state?._hasSelection ?? false;
  void clearLassoSelection() => _state?._clearSelection();
  void deleteLassoSelection() => _state?._deleteSelected();
  void duplicateLassoSelection() => _state?._duplicateSelected();
  void copyLassoSelection() => _state?._copySelected();
  void pasteLassoClipboard() => _state?._pasteClipboard();
  bool get hasLassoClipboard => !(_state?._lassoClipboard.isEmpty ?? true);

  /// Website arrow-key nudge: moves the selection by [deltaWorld] (undoable).
  void nudgeLassoSelection(Offset deltaWorld) =>
      _state?._nudgeSelected(deltaWorld);
  void tidyLassoSelection() => _state?._tidySelected();
  void recolorLassoSelection(int colorArgb) {
    final r = (colorArgb >> 16) & 0xFF;
    final g = (colorArgb >> 8) & 0xFF;
    final b = colorArgb & 0xFF;
    final hex = '#${r.toRadixString(16).padLeft(2, '0')}'
        '${g.toRadixString(16).padLeft(2, '0')}'
        '${b.toRadixString(16).padLeft(2, '0')}';
    _state?._recolorSelected(hex.toUpperCase());
  }

  void promoteLassoSelection({required bool isMath}) =>
      _state?._promoteSelected(isMath: isMath);
  void selectAllOnVisiblePage() => _state?._selectAllOnVisiblePage();

  /// World Y currently sitting where [scrollToWorldY] places its target
  /// (25% down the viewport), so a jump can be undone exactly.
  double get anchorWorldY => _state?._anchorWorldY() ?? 0.0;

  /// Viewport height expressed in world units at the current zoom.
  double get viewportWorldHeight => _state?._viewportWorldHeight() ?? 800.0;

  /// Selects a vector shape (e.g. right after inserting it from the dock).
  void selectVectorShape(String? id) => _state?._setSelectedVectorId(id);

  Rect? pageNormalizedToWorldRect(int pageIndex, Rect normRect) =>
      _state?._pageNormalizedToWorldRect(pageIndex, normRect);

  void scrollToPageAndWorldRect(int pageIndex, Rect normRect) {
    final r = pageNormalizedToWorldRect(pageIndex, normRect);
    if (r != null) {
      scrollToWorldY(r.top);
    }
  }

  Offset getViewportWorldCenter() =>
      _state?._getViewportWorldCenter() ?? const Offset(400, 300);

  Offset? globalToWorld(Offset globalPos) => _state?._globalToWorld(globalPos);

  StageVisiblePage? getVisiblePageInfo() => _state?._getVisiblePageInfo();

  List<PlacedPrintoutSlice> get slices =>
      _state?._slices ?? const <PlacedPrintoutSlice>[];

  int get currentVisiblePage => _state?._currentVisiblePage ?? 1;
  double get currentScale => _state?._transform.scale ?? scaleNotifier.value;

  Future<Uint8List?> capturePreviewPng() =>
      _state?._capturePreviewPng() ?? Future<Uint8List?>.value(null);

  void dispose() {
    scaleNotifier.dispose();
    visiblePageNotifier.dispose();
    inkingFadeNotifier.dispose();
    visiblePageInfoNotifier.dispose();
    lassoSelectionNotifier.dispose();
  }
}

class ContinuousCanvas extends StatefulWidget {
  const ContinuousCanvas({
    super.key,
    required this.page,
    required this.inkDoc,
    required this.textBoxes,
    required this.vectorShapes,
    required this.accountingShapes,
    required this.activeTool,
    required this.settings,
    required this.activeVectorShapeKind,
    required this.ruler,
    required this.tokens,
    required this.controller,
    required this.onRulerChange,
    required this.onViewportChanged,
    required this.onInkCommitted,
    required this.onTextBoxesChanged,
    required this.onVectorShapesChanged,
    required this.onAccountingShapesChanged,
    required this.onActiveTextBoxChanged,
    required this.activeTextBoxId,
    this.onCanvasPointerDown,
    this.storage,
    this.onRequestMissingBlob,
    this.onLoadAssetBlob,
    this.onPageExtraChanged,
    this.searchHighlights = const <SearchHighlightRect>[],
    this.activeSearchHighlightIndex = -1,
    this.onScrolledDownChanged,
    this.onShapeSnapped,
    this.selectedVectorShapeId,
    this.onSelectedVectorShapeChanged,
    this.selectedAccountingShapeId,
    this.onSelectedAccountingShapeChanged,
    this.onLassoSelectionChanged,
    this.showInlineLassoActionBar = true,
    this.showPerSlicePageBadge = false,
    this.showCanvasDotBackdrop = true,
  });

  final NotePage page;
  final InkDocument inkDoc;
  final List<TextBoxItem> textBoxes;
  final List<VectorShapeItem> vectorShapes;
  final List<AccountingShapeItem> accountingShapes;
  final InkTool activeTool;
  final SlopSettings settings;
  final VectorShapeKind activeVectorShapeKind;
  final RulerState ruler;
  final SlopTokens tokens;
  final ContinuousCanvasController controller;
  final ValueChanged<RulerState> onRulerChange;
  final ValueChanged<PersistedViewport> onViewportChanged;
  final VoidCallback onInkCommitted;
  final ValueChanged<List<TextBoxItem>> onTextBoxesChanged;
  final ValueChanged<List<VectorShapeItem>> onVectorShapesChanged;
  final ValueChanged<List<AccountingShapeItem>> onAccountingShapesChanged;
  final ValueChanged<String?> onActiveTextBoxChanged;
  final String? activeTextBoxId;
  final VoidCallback? onCanvasPointerDown;
  final PlatformStorage? storage;
  final Future<Uint8List?> Function(PagePrintout printout)? onRequestMissingBlob;

  /// Loads a picture/audio blob by website `blobId` (local cache, then sync).
  final Future<Uint8List?> Function(String blobId)? onLoadAssetBlob;

  /// Persists an edited `webExtra` list (`tables`, `tags`).
  final void Function(String key, Object? value)? onPageExtraChanged;
  final List<SearchHighlightRect> searchHighlights;
  final int activeSearchHighlightIndex;
  final ValueChanged<bool>? onScrolledDownChanged;
  final VoidCallback? onShapeSnapped;
  final String? selectedVectorShapeId;
  final ValueChanged<String?>? onSelectedVectorShapeChanged;
  final String? selectedAccountingShapeId;
  final ValueChanged<String?>? onSelectedAccountingShapeChanged;
  final ValueChanged<LassoSelectionSummary?>? onLassoSelectionChanged;
  final bool showInlineLassoActionBar;
  final bool showPerSlicePageBadge;
  final bool showCanvasDotBackdrop;

  @override
  State<ContinuousCanvas> createState() => _ContinuousCanvasState();
}

class _ContinuousCanvasState extends State<ContinuousCanvas>
    with TickerProviderStateMixin, WidgetsBindingObserver {
  final GlobalKey _repaintKey = GlobalKey();
  final StrokePointSmoother _smoother = StrokePointSmoother();
  final Map<int, ui.Image> _rasterCache = <int, ui.Image>{};
  final Set<int> _renderingPages = <int>{};
  final Map<String, pdfx.PdfDocument> _openPdfs = <String, pdfx.PdfDocument>{};

  late ViewportTransform _transform;
  late AnimationController _momentumCtrl;
  Offset _momentumVelocity = Offset.zero;

  List<PlacedPrintoutSlice> _slices = <PlacedPrintoutSlice>[];
  double _worldWidth = kBlankCanvasWidth;
  double _worldHeight = kBlankCanvasHeight;

  static const int _kPenGraceMs = 400;
  static const int _kPalmLeadMs = 500;
  static const int _kPenStaleMs = 5000;

  int? _activeStylusPointer;
  bool _activeInkIsStylus = false;
  int _activeInkStartMs = 0;
  int _penLastSeenMs = 0;
  int _penLiftMs = -100000;
  final Set<int> _palmTouchIds = <int>{};
  double _lastInkPressure = 0.5;
  Offset? _inkDownLocalPos;
  bool _inkingMovedPastThreshold = false;

  int? _activeStylusPageIndex;
  Offset? _lastEraserLocal;
  bool _isPinching = false;
  Timer? _pinchSettleTimer;
  Timer? _viewportSaveTimer;
  Timer? _holdSnapTimer;
  Timer? _inkingClearTimer;

  late InkTool _effectiveTool;
  final ValueNotifier<HoverCursorState?> _hoverCursorNotifier =
      ValueNotifier<HoverCursorState?>(null);
  VelocityTracker? _touchVelocityTracker;
  bool _lastScrolledDown = false;

  // Lasso state
  final GlobalKey _selectionBarKey = GlobalKey();
  final List<Offset> _lassoPoints = <Offset>[];
  Set<String> _selectedStrokeIds = <String>{};
  Set<String> _selectedTextBoxIds = <String>{};
  Set<String> _selectedVectorShapeIds = <String>{};
  Set<String> _selectedAccountingShapeIds = <String>{};
  int? _selectedPageIndex;
  LassoClipboard _lassoClipboard = LassoClipboard.empty;
  int _pasteSequence = 0;

  // Shape drawing & selection state
  Offset? _shapeStart;
  Offset? _shapeCurrent;
  String? _selectedVectorShapeId;

  late final AnimationController _springCtrl;
  double _springFrom = 1.0;
  double _springTo = 1.0;
  Offset? _springFocal;
  Offset? _lastPinchFocal;

  /// Pointer whose eraser gesture is batching into one undo step.
  int? _eraseGroupPointer;

  // Accounting selection
  String? _selectedAccountingId;

  // Ruler edge lock for active stroke
  int? _rulerLockedEdge;

  // Trackpad pan/zoom & touch gesture state
  final Map<int, Offset> _touchPointers = <int, Offset>{};
  double? _pinchStartScale;
  double? _pinchStartDistance;
  Offset? _panZoomLastFocal;
  double? _panZoomStartScale;
  Offset _lastPanVelocity = Offset.zero;
  DateTime? _lastPanSampleTime;
  int? _panningPointer;
  Offset? _lastPanPointerPos;

  bool _viewportSanitized = false;
  Size _lastViewportSize = Size.zero;
  int _currentVisiblePage = 1;

  @override
  void initState() {
    super.initState();
    _effectiveTool = widget.activeTool;
    WidgetsBinding.instance.addObserver(this);
    widget.controller._state = this;
    CanvasRulerOverlay.registerStylusTarget(
      CanvasRulerStylusTarget(
        context: context,
        onPointerEvent: _handleForwardedStylusEvent,
      ),
    );
    _springCtrl = AnimationController(vsync: this, duration: _kZoomSpringBack)
      ..addListener(_onSpringTick);
    _momentumCtrl = AnimationController.unbounded(vsync: this)
      ..addListener(_onMomentumTick);
    _restoreInitialViewport();
    _rebuildLayout();
    WidgetsBinding.instance.addPostFrameCallback((_) => _scheduleVisibleRenders());
  }

  @override
  void didUpdateWidget(covariant ContinuousCanvas oldWidget) {
    super.didUpdateWidget(oldWidget);
    widget.controller._state = this;
    if (oldWidget.page.id != widget.page.id) {
      _clearCaches();
      _selectedStrokeIds = <String>{};
      _selectedTextBoxIds = <String>{};
      _selectedVectorShapeIds = <String>{};
      _selectedAccountingShapeIds = <String>{};
      _selectedVectorShapeId = null;
      _selectedAccountingId = null;
      _selectedPageIndex = null;
      _lastEraserLocal = null;
      _restoreInitialViewport();
      _rebuildLayout();
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted) {
          _scheduleVisibleRenders();
          _notifyLassoSelection();
        }
      });
    } else if (oldWidget.page.printouts.length != widget.page.printouts.length ||
        _printoutExtensionSignature(oldWidget.page) !=
            _printoutExtensionSignature(widget.page)) {
      _rebuildLayout();
      WidgetsBinding.instance.addPostFrameCallback((_) => _scheduleVisibleRenders());
    }
    if (oldWidget.activeTool != widget.activeTool) {
      _effectiveTool = widget.activeTool;
      _lastEraserLocal = null;
      _hoverCursorNotifier.value = null;
      if (widget.activeTool != InkTool.lasso) {
        _lassoPoints.clear();
        _selectedStrokeIds = <String>{};
        _selectedTextBoxIds = <String>{};
        _selectedVectorShapeIds = <String>{};
        _selectedAccountingShapeIds = <String>{};
        _selectedPageIndex = null;
        WidgetsBinding.instance.addPostFrameCallback((_) {
          if (mounted) _notifyLassoSelection();
        });
      }
    }
  }

  double _printoutExtensionSignature(NotePage p) {
    var sum = 0.0;
    for (final pr in p.printouts) {
      sum += pr.annotationExtensionPt ?? 0.0;
    }
    return sum;
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.paused ||
        state == AppLifecycleState.hidden ||
        state == AppLifecycleState.detached) {
      // The 350ms debounce may never fire after the app is suspended.
      _viewportSaveTimer?.cancel();
      _viewportSaveTimer = null;
      if (mounted) _persistViewportNow();
    }
  }

  @override
  void dispose() {
    CanvasRulerOverlay.unregisterStylusTarget(context);
    if (widget.controller._state == this) {
      widget.controller._state = null;
    }
    _pinchSettleTimer?.cancel();
    _viewportSaveTimer?.cancel();
    _viewportSaveTimer = null;
    _inkingClearTimer?.cancel();
    _hoverCursorNotifier.dispose();
    _persistViewportNow();
    WidgetsBinding.instance.removeObserver(this);
    _holdSnapTimer?.cancel();
    _momentumCtrl.dispose();
    _springCtrl.dispose();
    _clearCaches();
    super.dispose();
  }

  void _clearCaches() {
    for (final img in _rasterCache.values) {
      img.dispose();
    }
    _rasterCache.clear();
    _renderingPages.clear();
    for (final doc in _openPdfs.values) {
      doc.close();
    }
    _openPdfs.clear();
  }

  void _restoreInitialViewport() {
    _viewportSanitized = false;
    final saved = widget.page.lastViewport;
    if (saved != null && saved.isValid) {
      _transform = ViewportTransform(
        scale: saved.scale.clamp(kMinZoom, kMaxZoom),
        offset: Offset(saved.tx, saved.ty),
      );
    } else {
      _transform = const ViewportTransform(
        scale: 0.78,
        offset: Offset(28, 76),
      );
    }
    // Runs from initState/didUpdateWidget (mid-build): publish the scale
    // after the frame so listeners (zoom pill) are not dirtied during build.
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) widget.controller.scaleNotifier.value = _transform.scale;
    });
  }

  void _ensureSanitizedViewport(Size viewportSize) {
    if (viewportSize.width <= 0 || viewportSize.height <= 0) return;
    if (_viewportSanitized && _lastViewportSize == viewportSize) return;
    _lastViewportSize = viewportSize;
    if (!_viewportSanitized) {
      _viewportSanitized = true;
      final next = sanitizeViewportTransform(
        saved: widget.page.lastViewport,
        viewportSize: viewportSize,
        worldWidth: _worldWidth,
        worldHeight: _worldHeight,
        hasPrintouts: _slices.isNotEmpty,
        firstPrintoutWidth:
            _slices.isNotEmpty ? _slices.first.pageRect.width : null,
        leftGutter: kPrintoutLeftGutter,
      );
      if (next != _transform) {
        _transform = next;
      }
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (!mounted) return;
        widget.controller.scaleNotifier.value = _transform.scale;
        _updateCurrentVisiblePage();
      });
    }
  }

  void _rebuildLayout() {
    final slices = <PlacedPrintoutSlice>[];
    if (widget.page.printouts.isEmpty) {
      _slices = slices;
      _worldWidth = kBlankCanvasWidth;
      _worldHeight = kBlankCanvasHeight;
      return;
    }

    var cursorY = 32.0;
    var maxPageW = 595.0;
    var globalIdx = 0;

    for (final pr in widget.page.printouts) {
      final count = math.max(1, pr.pageCount);
      final ext = (pr.annotationExtensionPt ?? 0.0).clamp(0.0, 480.0);
      for (var i = 0; i < count; i++) {
        final sz = i < pr.pageSizes.length
            ? pr.pageSizes[i]
            : const PageSizeEntry(widthPt: 595, heightPt: 842);
        // Normalize printout width around 595..760 logical units while keeping exact aspect ratio.
        final displayW = sz.widthPt.clamp(420.0, 820.0);
        final displayH = displayW * (sz.heightPt / math.max(1.0, sz.widthPt));
        maxPageW = math.max(maxPageW, displayW + ext);

        final pageRect = Rect.fromLTWH(
          kPrintoutLeftGutter,
          cursorY,
          displayW,
          displayH,
        );
        final rowRect = Rect.fromLTWH(
          0,
          cursorY,
          kPrintoutLeftGutter + displayW + kPrintoutRightSpace + ext,
          displayH + ext * 0.25,
        );
        slices.add(
          PlacedPrintoutSlice(
            globalPageIndex: globalIdx,
            printout: pr,
            localPageIndex: i,
            pageRect: pageRect,
            rowRect: rowRect,
          ),
        );
        globalIdx++;
        cursorY += rowRect.height + kPrintoutPageGap;
      }
    }

    _slices = slices;
    _worldWidth = kPrintoutLeftGutter + maxPageW + kPrintoutRightSpace;
    _worldHeight = math.max(kBlankCanvasHeight, cursorY + 240);
  }

  Offset _clampPanOffset(Offset next, double scale, Size viewportSize) {
    final vw = viewportSize.width > 0 ? viewportSize.width : 800.0;
    final vh = viewportSize.height > 0 ? viewportSize.height : 600.0;
    final scaledW = _worldWidth * scale;
    final scaledH = _worldHeight * scale;
    final minTx = -(math.max(scaledW, vw) - 180.0);
    const maxTx = 180.0;
    final minTy = -(math.max(scaledH, vh) - 180.0);
    const maxTy = 160.0;
    return Offset(
      next.dx.clamp(math.min(minTx, maxTx), math.max(minTx, maxTx)),
      next.dy.clamp(math.min(minTy, maxTy), math.max(minTy, maxTy)),
    );
  }

  void _onMomentumTick() {
    const dt = 0.016;
    if (_momentumVelocity.distance < 12.0) {
      _momentumCtrl.stop();
      return;
    }
    _applyTranslation(_transform.offset + _momentumVelocity * dt);
    _momentumVelocity *= math.exp(-4.0 * dt);
  }

  void _applyTranslation(Offset next) {
    final box = context.findRenderObject() as RenderBox?;
    final vp = box?.hasSize == true ? box!.size : _lastViewportSize;
    final clamped = _clampPanOffset(next, _transform.scale, vp);

    setState(() {
      _transform = _transform.copyWith(offset: clamped);
      _updateCurrentVisiblePage();
    });
    _scheduleVisibleRenders();
    _scheduleViewportPersist();
  }

  void _stepZoomGrid(int direction) {
    const step = 0.10;
    final snapped = ((_transform.scale / step).round() + direction) * step;
    _zoomToScaleCentered(snapped.clamp(kMinZoom, kMaxZoom));
  }

  void _zoomToScaleCentered(double nextScale) {
    final box = context.findRenderObject() as RenderBox?;
    final focal = box != null && box.hasSize
        ? Offset(box.size.width / 2, box.size.height / 2)
        : const Offset(400, 300);
    _zoomAroundFocal(nextScale.clamp(kMinZoom, kMaxZoom), focal);
    _schedulePinchSettle();
  }

  void _zoomAroundFocal(
    double nextScale,
    Offset focal, {
    bool rubberBand = false,
  }) {
    // Rubber band can overshoot each limit by at most e^0.2 (~22%).
    final clampedScale = rubberBand
        ? nextScale.clamp(
            kMinZoom * math.exp(-_kZoomRubberBandLimit),
            kMaxZoom * math.exp(_kZoomRubberBandLimit),
          )
        : nextScale.clamp(kMinZoom, kMaxZoom);
    final worldBefore = _transform.screenToDoc(focal);
    final rawTx = focal.dx - worldBefore.dx * clampedScale;
    final rawTy = focal.dy - worldBefore.dy * clampedScale;
    final box = context.findRenderObject() as RenderBox?;
    final vp = box?.hasSize == true ? box!.size : _lastViewportSize;
    final clamped = _clampPanOffset(Offset(rawTx, rawTy), clampedScale, vp);
    setState(() {
      _transform = ViewportTransform(
        scale: clampedScale,
        offset: clamped,
      );
      _updateCurrentVisiblePage();
    });
    widget.controller.scaleNotifier.value = _transform.scale;
    _scheduleViewportPersist();
  }

  void _fitWidthPreservingContext() {
    final box = context.findRenderObject() as RenderBox?;
    if (box == null) return;
    final vw = box.size.width;
    final targetW = _slices.isNotEmpty
        ? _slices.first.pageRect.width + 180
        : 920.0;
    final nextScale = (vw / targetW).clamp(kMinZoom, 2.2);

    // Keep the current vertical world anchor centered in the viewport!
    final centerWorldY =
        (box.size.height * 0.3 - _transform.offset.dy) / _transform.scale;
    final nextTy = box.size.height * 0.3 - centerWorldY * nextScale;
    final nextTx = _slices.isNotEmpty ? -(kPrintoutLeftGutter * 0.55) * nextScale : 24.0;
    final clamped = _clampPanOffset(Offset(nextTx, nextTy), nextScale, box.size);

    setState(() {
      _transform = ViewportTransform(
        scale: nextScale,
        offset: clamped,
      );
      _updateCurrentVisiblePage();
    });
    widget.controller.scaleNotifier.value = _transform.scale;
    _scheduleVisibleRenders();
    _scheduleViewportPersist();
  }

  void _scrollToPage(int oneBasedPage) {
    if (_slices.isEmpty) return;
    final idx = (oneBasedPage - 1).clamp(0, _slices.length - 1);
    final targetY = _slices[idx].rowRect.top;
    _applyTranslation(Offset(_transform.offset.dx, 76 - targetY * _transform.scale));
  }

  void _scrollToWorldY(double worldY) {
    final box = context.findRenderObject() as RenderBox?;
    final vh = box?.hasSize == true ? box!.size.height : 800.0;
    final targetTy = vh * 0.25 - worldY * _transform.scale;
    _applyTranslation(Offset(_transform.offset.dx, targetTy));
  }

  double _viewportHeightPx() {
    final box = context.findRenderObject() as RenderBox?;
    return box?.hasSize == true ? box!.size.height : 800.0;
  }

  double _anchorWorldY() =>
      (_viewportHeightPx() * 0.25 - _transform.offset.dy) / _transform.scale;

  double _viewportWorldHeight() => _viewportHeightPx() / _transform.scale;

  void _scrollToTop() {
    _applyTranslation(Offset(_transform.offset.dx, 76));
  }

  void _setActiveToolImmediate(InkTool tool) {
    _effectiveTool = tool;
    _lastEraserLocal = null;
    _hoverCursorNotifier.value = null;
  }

  Offset _getViewportWorldCenter() {
    final box = context.findRenderObject() as RenderBox?;
    final size = box?.hasSize == true ? box!.size : const Size(800, 600);
    return _transform.screenToDoc(Offset(size.width / 2, size.height / 2));
  }

  Offset? _globalToWorld(Offset globalPos) {
    final box = context.findRenderObject() as RenderBox?;
    if (box == null || !box.hasSize) return null;
    final local = box.globalToLocal(globalPos);
    return _transform.screenToDoc(local);
  }

  StageVisiblePage? _getVisiblePageInfo() {
    if (_slices.isEmpty) return null;
    final box = context.findRenderObject() as RenderBox?;
    final vh = box?.hasSize == true ? box!.size.height : 800.0;
    final worldY = (vh * 0.35 - _transform.offset.dy) / _transform.scale;
    return StageVisiblePage(
      pageNumber: _currentVisiblePage,
      pageCount: _slices.length,
      worldY: worldY,
    );
  }

  void _updateCurrentVisiblePage() {
    final scrolledDown = _transform.offset.dy < -60.0;
    if (scrolledDown != _lastScrolledDown) {
      _lastScrolledDown = scrolledDown;
      final notify = widget.onScrolledDownChanged;
      if (notify != null) {
        WidgetsBinding.instance.addPostFrameCallback((_) {
          if (mounted) notify(scrolledDown);
        });
      }
    }
    if (_slices.isEmpty) {
      _currentVisiblePage = 1;
      widget.controller.visiblePageNotifier.value = 1;
      widget.controller.visiblePageInfoNotifier.value = null;
      return;
    }
    final box = context.findRenderObject() as RenderBox?;
    final vh = box?.hasSize == true ? box!.size.height : 800.0;
    final centerWorldY = (vh * 0.35 - _transform.offset.dy) / _transform.scale;
    for (final s in _slices) {
      if (centerWorldY >= s.rowRect.top - 40 &&
          centerWorldY <= s.rowRect.bottom + 40) {
        _currentVisiblePage = s.globalPageIndex + 1;
        widget.controller.visiblePageNotifier.value = _currentVisiblePage;
        widget.controller.visiblePageInfoNotifier.value = StageVisiblePage(
          pageNumber: _currentVisiblePage,
          pageCount: _slices.length,
          worldY: centerWorldY,
        );
        return;
      }
    }
  }

  void _schedulePinchSettle() {
    _isPinching = true;
    _pinchSettleTimer?.cancel();
    _pinchSettleTimer = Timer(const Duration(milliseconds: 140), () {
      if (!mounted) return;
      _isPinching = false;
      _scheduleVisibleRenders(forceSharp: true);
    });
  }

  void _persistViewportNow() {
    widget.onViewportChanged(
      PersistedViewport(
        tx: _transform.offset.dx,
        ty: _transform.offset.dy,
        scale: _transform.scale,
        worldY: -_transform.offset.dy / _transform.scale,
        updatedAtMs: DateTime.now().millisecondsSinceEpoch,
      ),
    );
  }

  void _scheduleViewportPersist() {
    _viewportSaveTimer?.cancel();
    _viewportSaveTimer = Timer(const Duration(milliseconds: 350), () {
      _viewportSaveTimer = null;
      if (!mounted) return;
      _persistViewportNow();
    });
  }

  Future<void> _scheduleVisibleRenders({bool forceSharp = false}) async {
    if (_slices.isEmpty || !mounted) return;
    final box = context.findRenderObject() as RenderBox?;
    final vh = box?.size.height ?? 900;
    final topWorld = -_transform.offset.dy / _transform.scale - 400;
    final bottomWorld = (vh - _transform.offset.dy) / _transform.scale + 400;

    final visibleIndices = <int>{};
    for (final s in _slices) {
      if (s.rowRect.bottom >= topWorld && s.rowRect.top <= bottomWorld) {
        visibleIndices.add(s.globalPageIndex);
      }
    }
    // Preload 1 page before and after visible range.
    final preload = <int>{
      for (final idx in visibleIndices) ...<int>[
        if (idx - 1 >= 0) idx - 1,
        idx,
        if (idx + 1 < _slices.length) idx + 1,
      ],
    };

    // Evict distant rasters (> 2 pages away from visible range).
    final toEvict = _rasterCache.keys
        .where((k) => !preload.contains(k) && !preload.contains(k - 1) && !preload.contains(k + 1))
        .toList();
    for (final k in toEvict) {
      _rasterCache.remove(k)?.dispose();
    }

    if (_isPinching && !forceSharp) return;

    for (final idx in preload) {
      if (_renderingPages.contains(idx)) continue;
      if (_rasterCache.containsKey(idx) && !forceSharp) continue;
      _renderSlice(idx);
    }
  }

  Future<Uint8List?> _loadPrintoutBytes(PagePrintout pr) async {
    final store = widget.storage ?? createDefaultPlatformStorage();
    if (pr.storageKey != null) {
      final b = await store.readBytes(pr.storageKey!);
      if (b != null && b.isNotEmpty) return b;
    }
    if (pr.storedPath.isNotEmpty) {
      final b = await store.readBytes(pr.storedPath);
      if (b != null && b.isNotEmpty) return b;
      final local = await readLocalFileBytes(pr.storedPath);
      if (local != null && local.isNotEmpty) return local;
    }
    if (widget.onRequestMissingBlob != null) {
      final downloaded = await widget.onRequestMissingBlob!(pr);
      if (downloaded != null && downloaded.isNotEmpty) return downloaded;
    }
    return null;
  }

  Future<void> _renderSlice(int globalIdx) async {
    if (globalIdx < 0 || globalIdx >= _slices.length) return;
    final slice = _slices[globalIdx];
    _renderingPages.add(globalIdx);
    try {
      final pr = slice.printout;
      final targetScale = (_transform.scale * 1.5).clamp(1.25, 2.6);
      final w = (slice.pageRect.width * targetScale).round().clamp(120, 2400);
      final h = (slice.pageRect.height * targetScale).round().clamp(120, 3200);
      final bytes = await _loadPrintoutBytes(pr);
      if (bytes == null || bytes.isEmpty) return;

      Uint8List? pngBytes;
      if (pr.kind == PrintoutKind.pdf) {
        var doc = _openPdfs[pr.id];
        doc ??= await pdfx.PdfDocument.openData(bytes);
        _openPdfs[pr.id] = doc;
        final page = await doc.getPage(slice.localPageIndex + 1);
        final img = await page.render(
          width: w.toDouble(),
          height: h.toDouble(),
          format: pdfx.PdfPageImageFormat.png,
        );
        pngBytes = img?.bytes;
        await page.close();
      } else if (pr.kind == PrintoutKind.pptx) {
        final pptx = await OfficeDocumentCache.loadPptxBytes(pr.id, bytes);
        if (slice.localPageIndex < pptx.slides.length) {
          final slide = pptx.slides[slice.localPageIndex];
          final imgs = await OfficeRenderer.decodeSlideImages(slide);
          pngBytes = await OfficeRenderer.renderToPng(
            width: slice.pageRect.width,
            height: slice.pageRect.height,
            pixelRatio: targetScale,
            painter: (canvas, size) => OfficeRenderer.paintPptxSlide(
              canvas,
              size,
              slide,
              decodedImages: imgs,
            ),
          );
          for (final img in imgs.values) {
            img.dispose();
          }
        }
      } else if (pr.kind == PrintoutKind.docx) {
        final docx = await OfficeDocumentCache.loadDocxBytes(pr.id, bytes);
        if (slice.localPageIndex < docx.pages.length) {
          pngBytes = await OfficeRenderer.renderToPng(
            width: slice.pageRect.width,
            height: slice.pageRect.height,
            pixelRatio: targetScale,
            painter: (canvas, size) => OfficeRenderer.paintDocxPage(
              canvas,
              size,
              docx.pages[slice.localPageIndex],
            ),
          );
        }
      } else if (pr.kind == PrintoutKind.xlsx) {
        final xlsx = await OfficeDocumentCache.loadXlsxBytes(pr.id, bytes);
        if (slice.localPageIndex < xlsx.pages.length) {
          pngBytes = await OfficeRenderer.renderToPng(
            width: slice.pageRect.width,
            height: slice.pageRect.height,
            pixelRatio: targetScale,
            painter: (canvas, size) => OfficeRenderer.paintXlsxPage(
              canvas,
              size,
              xlsx.pages[slice.localPageIndex],
            ),
          );
        }
      } else if (pr.kind == PrintoutKind.image) {
        pngBytes = bytes;
      }

      if (pngBytes != null && pngBytes.isNotEmpty && mounted) {
        final codec = await ui.instantiateImageCodec(pngBytes);
        final frame = await codec.getNextFrame();
        if (mounted) {
          final old = _rasterCache[globalIdx];
          _rasterCache[globalIdx] = frame.image;
          old?.dispose();
          setState(() {});
        } else {
          frame.image.dispose();
        }
      }
    } catch (_) {
      // Ignore transient render errors.
    } finally {
      _renderingPages.remove(globalIdx);
    }
  }

  Future<Uint8List?> _capturePreviewPng() async {
    try {
      final boundary =
          _repaintKey.currentContext?.findRenderObject() as RenderRepaintBoundary?;
      if (boundary == null) return null;
      final image = await boundary.toImage(pixelRatio: 0.75);
      final bd = await image.toByteData(format: ui.ImageByteFormat.png);
      image.dispose();
      return bd?.buffer.asUint8List();
    } catch (_) {
      return null;
    }
  }

  bool _isDesktopOrWeb() {
    if (kIsWeb) return true;
    return defaultTargetPlatform == TargetPlatform.windows ||
        defaultTargetPlatform == TargetPlatform.macOS ||
        defaultTargetPlatform == TargetPlatform.linux;
  }

  bool _isInkPointer(PointerEvent e) {
    if (e.kind == PointerDeviceKind.stylus ||
        e.kind == PointerDeviceKind.invertedStylus) {
      return true;
    }
    if (widget.settings.fingerDrawingEnabled &&
        e.kind == PointerDeviceKind.touch) {
      return true;
    }
    // On PC Web / Desktop, primary mouse button draws when an ink tool is active.
    if (_isDesktopOrWeb() &&
        e.kind == PointerDeviceKind.mouse &&
        (e.buttons & kPrimaryMouseButton) != 0 &&
        (e.buttons & kMiddleMouseButton) == 0 &&
        (e.buttons & kSecondaryMouseButton) == 0) {
      return true;
    }
    return false;
  }

  bool get _hasSelection =>
      _selectedStrokeIds.isNotEmpty ||
      _selectedTextBoxIds.isNotEmpty ||
      _selectedVectorShapeIds.isNotEmpty ||
      _selectedAccountingShapeIds.isNotEmpty;

  String? get _effectiveSelectedVectorId =>
      widget.selectedVectorShapeId ?? _selectedVectorShapeId;

  String? get _effectiveSelectedAccountingId =>
      widget.selectedAccountingShapeId ?? _selectedAccountingId;

  void _setSelectedVectorId(String? id) {
    if (mounted) {
      setState(() {
        _selectedVectorShapeId = id;
        if (id != null) _selectedAccountingId = null;
      });
    }
    widget.onSelectedVectorShapeChanged?.call(id);
    if (id != null) widget.onSelectedAccountingShapeChanged?.call(null);
  }

  void _setSelectedAccountingId(String? id) {
    if (mounted) {
      setState(() {
        _selectedAccountingId = id;
        if (id != null) _selectedVectorShapeId = null;
      });
    }
    widget.onSelectedAccountingShapeChanged?.call(id);
    if (id != null) widget.onSelectedVectorShapeChanged?.call(null);
  }

  int _maxPageIndex() => _slices.isEmpty ? 0 : _slices.length - 1;

  int _targetPageIndex() {
    final fallback = _currentVisiblePage - 1;
    return (_selectedPageIndex ?? fallback).clamp(0, _maxPageIndex());
  }

  /// Fixed unextended reference size for printout stroke normalization so
  /// toggling `annotationExtensionPt` never shifts existing ink.
  Size _normRefSizeForSlice(PlacedPrintoutSlice s) => Size(
    kPrintoutLeftGutter + s.pageRect.width + kPrintoutRightSpace,
    s.pageRect.height,
  );

  Size _pageSizeFor(int pageIdx) {
    if (_slices.isEmpty) {
      return const Size(kBlankCanvasWidth, kBlankCanvasHeight);
    }
    return _normRefSizeForSlice(_slices[pageIdx.clamp(0, _slices.length - 1)]);
  }

  Rect? _selectionBoundsWorld({
    List<TextBoxItem>? textBoxesOverride,
    List<VectorShapeItem>? vectorShapesOverride,
    List<AccountingShapeItem>? accountingShapesOverride,
  }) {
    if (!_hasSelection) return null;
    final pageIdx = _targetPageIndex();
    final pageSize = _pageSizeFor(pageIdx);
    final origin = _slices.isEmpty
        ? Offset.zero
        : _slices[pageIdx.clamp(0, _slices.length - 1)].rowRect.topLeft;

    Rect? bounds;
    void expand(Rect r) {
      bounds = bounds == null ? r : bounds!.expandToInclude(r);
    }

    for (final s in widget.inkDoc.strokesForPage(pageIdx)) {
      if (!_selectedStrokeIds.contains(s.id)) continue;
      final b = s.bounds;
      expand(
        Rect.fromLTWH(
          origin.dx + b.left * pageSize.width,
          origin.dy + b.top * pageSize.height,
          math.max(2.0, b.width * pageSize.width),
          math.max(2.0, b.height * pageSize.height),
        ),
      );
    }
    for (final tb in (textBoxesOverride ?? widget.textBoxes)) {
      if (_selectedTextBoxIds.contains(tb.id)) {
        expand(Rect.fromLTWH(tb.x, tb.y, tb.width, tb.height));
      }
    }
    for (final vs in (vectorShapesOverride ?? widget.vectorShapes)) {
      if (_selectedVectorShapeIds.contains(vs.id)) {
        expand(_rotatedVectorBounds(vs));
      }
    }
    for (final acc in (accountingShapesOverride ?? widget.accountingShapes)) {
      if (_selectedAccountingShapeIds.contains(acc.id)) {
        expand(Rect.fromLTWH(acc.x, acc.y, acc.width, acc.height));
      }
    }
    if (bounds == null) return null;
    final inflated = bounds!.inflate(8.0);
    final w = math.max(28.0, inflated.width);
    final h = math.max(28.0, inflated.height);
    return Rect.fromCenter(center: inflated.center, width: w, height: h);
  }

  void _notifyLassoSelection({
    List<TextBoxItem>? textBoxesOverride,
    List<VectorShapeItem>? vectorShapesOverride,
    List<AccountingShapeItem>? accountingShapesOverride,
  }) {
    if (!_hasSelection) {
      widget.controller.lassoSelectionNotifier.value = null;
      widget.onLassoSelectionChanged?.call(null);
      return;
    }
    final summary = LassoSelectionSummary(
      count: _selectedStrokeIds.length +
          _selectedTextBoxIds.length +
          _selectedVectorShapeIds.length +
          _selectedAccountingShapeIds.length,
      strokeCount: _selectedStrokeIds.length,
      textBoxCount: _selectedTextBoxIds.length,
      vectorShapeCount: _selectedVectorShapeIds.length,
      accountingShapeCount: _selectedAccountingShapeIds.length,
      boundsWorld: _selectionBoundsWorld(
        textBoxesOverride: textBoxesOverride,
        vectorShapesOverride: vectorShapesOverride,
        accountingShapesOverride: accountingShapesOverride,
      ),
      pageIndex: _targetPageIndex(),
    );
    widget.controller.lassoSelectionNotifier.value = summary;
    widget.onLassoSelectionChanged?.call(summary);
  }

  Rect? _pageNormalizedToWorldRect(int pageIndex, Rect normRect) {
    if (_slices.isEmpty) {
      return Rect.fromLTWH(
        normRect.left * _worldWidth,
        normRect.top * _worldHeight,
        normRect.width * _worldWidth,
        normRect.height * _worldHeight,
      );
    }
    if (pageIndex < 0 || pageIndex >= _slices.length) return null;
    final pr = _slices[pageIndex].pageRect;
    return Rect.fromLTWH(
      pr.left + normRect.left * pr.width,
      pr.top + normRect.top * pr.height,
      normRect.width * pr.width,
      normRect.height * pr.height,
    );
  }

  void _selectAllOnVisiblePage() {
    final pageIdx = (_currentVisiblePage - 1).clamp(0, _maxPageIndex());
    final strokes = widget.inkDoc.strokesForPage(pageIdx);
    setState(() {
      _selectedStrokeIds = strokes.map((s) => s.id).toSet();
      _selectedTextBoxIds = widget.textBoxes.map((t) => t.id).toSet();
      _selectedVectorShapeIds = widget.vectorShapes.map((v) => v.id).toSet();
      _selectedAccountingShapeIds =
          widget.accountingShapes.map((a) => a.id).toSet();
      _selectedPageIndex = _hasSelection ? pageIdx : null;
    });
    _notifyLassoSelection();
  }

  /// Taps on the floating action bar must not also start a lasso on the canvas
  /// underneath it (both share the same Listener).
  bool _pointInSelectionBar(Offset local) {
    if (!_hasSelection) return false;
    final barBox = _selectionBarKey.currentContext?.findRenderObject() as RenderBox?;
    final hostBox = context.findRenderObject() as RenderBox?;
    if (barBox == null || hostBox == null || !barBox.hasSize) return false;
    final topLeft = barBox.localToGlobal(Offset.zero, ancestor: hostBox);
    return (topLeft & barBox.size).contains(local);
  }

  bool _pointInSelectionBox(Offset local) {
    final bbox = _selectionBoundsWorld();
    if (bbox == null) return false;
    final world = _transform.screenToDoc(local);
    // Include top rotation knob & corner handle padding
    return bbox
        .inflate(16.0)
        .expandToInclude(
          Rect.fromCenter(
            center: Offset(bbox.center.dx, bbox.top - 26),
            width: 36,
            height: 36,
          ),
        )
        .contains(world);
  }

  LassoClipboard _copySelection(int pageIdx) {
    return LassoSelectionActions.copy(
      pageStrokes: widget.inkDoc.strokesForPage(pageIdx),
      selectedStrokeIds: _selectedStrokeIds,
      textBoxes: widget.textBoxes,
      selectedTextBoxIds: _selectedTextBoxIds,
      vectorShapes: widget.vectorShapes,
      selectedVectorShapeIds: _selectedVectorShapeIds,
      accountingShapes: widget.accountingShapes,
      selectedAccountingShapeIds: _selectedAccountingShapeIds,
      pageIndex: pageIdx,
    );
  }

  void _handleForwardedStylusEvent(PointerEvent localEvent) {
    if (!mounted) return;
    if (localEvent is PointerDownEvent) {
      _onPointerDown(localEvent);
    } else if (localEvent is PointerMoveEvent) {
      _onPointerMove(localEvent);
    } else if (localEvent is PointerUpEvent ||
        localEvent is PointerCancelEvent) {
      _onPointerUpOrCancel(localEvent);
    } else if (localEvent is PointerHoverEvent) {
      _onPointerHover(localEvent);
    }
  }

  bool _hitTestRotatedVectorShape(
    VectorShapeItem s,
    Offset worldTap, {
    double inflate = 16.0,
  }) {
    final cx = s.x + s.width * 0.5;
    final cy = s.y + s.height * 0.5;
    final dx = worldTap.dx - cx;
    final dy = worldTap.dy - cy;
    final rad = s.rotationDeg * math.pi / 180.0;
    final c = math.cos(rad);
    final sn = math.sin(rad);
    final lx = dx * c + dy * sn;
    final ly = -dx * sn + dy * c;
    return lx.abs() <= s.width * 0.5 + inflate &&
        ly.abs() <= s.height * 0.5 + inflate;
  }

  Rect _rotatedVectorBounds(VectorShapeItem s) {
    final rad = s.rotationDeg * math.pi / 180.0;
    final c = math.cos(rad).abs();
    final sn = math.sin(rad).abs();
    final bw = s.width * c + s.height * sn;
    final bh = s.width * sn + s.height * c;
    final cx = s.x + s.width * 0.5;
    final cy = s.y + s.height * 0.5;
    return Rect.fromCenter(center: Offset(cx, cy), width: bw, height: bh);
  }

  bool _hitsVectorShapeOrControls(Offset worldTap) {
    for (final s in widget.vectorShapes) {
      if (_hitTestRotatedVectorShape(s, worldTap, inflate: 12.0)) {
        return true;
      }
    }
    final selId = _effectiveSelectedVectorId;
    if (selId != null) {
      for (final s in widget.vectorShapes) {
        if (s.id == selId) {
          final rb = _rotatedVectorBounds(s);
          final rotateRect = Rect.fromLTWH(
            math.max(0.0, rb.center.dx - 12) - 4,
            math.max(2.0, rb.top - 32) - 4,
            32,
            32,
          );
          final toolbarLeft = rb.left + 290.0 > _worldWidth
              ? math.max(4.0, _worldWidth - 294.0)
              : math.max(4.0, rb.left);
          final toolbarRect = Rect.fromLTWH(
            toolbarLeft - 4,
            math.max(4.0, rb.top - 68) - 4,
            300,
            40,
          );
          if (rotateRect.contains(worldTap) || toolbarRect.contains(worldTap)) {
            return true;
          }
          break;
        }
      }
    }
    return false;
  }

  bool _openPathHitsRotatedVectorShape(
    VectorShapeItem s,
    List<Offset> worldPts,
  ) {
    if (worldPts.isEmpty) return false;
    final cx = s.x + s.width * 0.5;
    final cy = s.y + s.height * 0.5;
    final hw = s.width * 0.5;
    final hh = s.height * 0.5;
    final rad = s.rotationDeg * math.pi / 180.0;
    final c = math.cos(rad);
    final sn = math.sin(rad);

    Offset toLocal(Offset p) {
      final dx = p.dx - cx;
      final dy = p.dy - cy;
      return Offset(dx * c + dy * sn, -dx * sn + dy * c);
    }

    Offset prev = toLocal(worldPts.first);
    if (prev.dx.abs() <= hw && prev.dy.abs() <= hh) {
      return true;
    }
    for (var i = 1; i < worldPts.length; i++) {
      final curr = toLocal(worldPts[i]);
      if (curr.dx.abs() <= hw && curr.dy.abs() <= hh) {
        return true;
      }
      // Liang-Barsky segment vs [-hw, hw] x [-hh, hh]
      final dx = curr.dx - prev.dx;
      final dy = curr.dy - prev.dy;
      var t0 = 0.0;
      var t1 = 1.0;
      bool clip(double p, double q) {
        if (p.abs() < 1e-12) return q >= 0;
        final r = q / p;
        if (p < 0) {
          if (r > t1) return false;
          if (r > t0) t0 = r;
        } else {
          if (r < t0) return false;
          if (r < t1) t1 = r;
        }
        return true;
      }

      if (clip(-dx, prev.dx + hw) &&
          clip(dx, hw - prev.dx) &&
          clip(-dy, prev.dy + hh) &&
          clip(dy, hh - prev.dy)) {
        return true;
      }
      prev = curr;
    }
    return false;
  }

  bool _hitsAccountingShape(Offset worldTap) {
    return widget.accountingShapes.any(
      (s) => Rect.fromLTWH(s.x, s.y, s.width, s.height)
          .inflate(12.0)
          .contains(worldTap),
    );
  }

  String _resolveTextBoxFontFamily(String key) {
    switch (key) {
      case 'serif':
        return 'Newsreader';
      case 'mono':
        return 'JetBrains Mono';
      default:
        return 'Plus Jakarta Sans';
    }
  }

  double _estimatedTextBoxHeight(TextBoxItem tb) {
    final baseStyle =
        Theme.of(context).textTheme.bodyLarge ?? const TextStyle();
    final boxStyle = baseStyle.merge(
      TextStyle(
        fontFamily: _resolveTextBoxFontFamily(tb.fontFamily),
        fontSize: tb.fontSize,
        height: 1.45,
        fontWeight: tb.bold ? FontWeight.w700 : FontWeight.w400,
        fontStyle: tb.italic ? FontStyle.italic : FontStyle.normal,
      ),
    );
    final maxWidth = math.max(
      40.0,
      tb.width - 18.0 - (tb.isChecklist ? 22.0 : 0.0),
    );
    final painter = TextPainter(
      text: TextSpan(
        text: tb.text.isEmpty ? ' ' : tb.text,
        style: boxStyle,
      ),
      strutStyle: StrutStyle.fromTextStyle(boxStyle),
      textDirection: Directionality.maybeOf(context) ?? TextDirection.ltr,
      textScaler: MediaQuery.textScalerOf(context),
    )..layout(maxWidth: maxWidth);
    return math.max(tb.height, painter.height + 14.0);
  }

  bool _hitsExistingTextBox(Offset worldTap) {
    for (final tb in widget.textBoxes) {
      final estH = _estimatedTextBoxHeight(tb);
      final boxRect = Rect.fromLTWH(tb.x - 4, tb.y - 4, tb.width + 18, estH + 8);
      if (boxRect.contains(worldTap)) {
        return true;
      }
      if (tb.id == widget.activeTextBoxId) {
        final gripRect = Rect.fromLTWH(
          math.max(4.0, tb.x) - 4,
          math.max(4.0, tb.y - 24) - 4,
          160,
          28,
        );
        if (gripRect.contains(worldTap)) {
          return true;
        }
      }
    }
    return false;
  }

  Set<String> _allStrokeIds() {
    final ids = <String>{};
    for (var i = 0; i <= _maxPageIndex(); i++) {
      ids.addAll(widget.inkDoc.strokesForPage(i).map((s) => s.id));
    }
    return ids;
  }

  ({int pageIdx, Offset norm, Offset world}) _worldAndNormForLocal(Offset local) {
    final world = _transform.screenToDoc(local);
    if (_slices.isEmpty) {
      return (
        pageIdx: 0,
        norm: Offset(
          world.dx / _worldWidth,
          world.dy / _worldHeight,
        ),
        world: world,
      );
    }

    PlacedPrintoutSlice chosen = _slices.last;
    for (final s in _slices) {
      if (world.dy <= s.rowRect.bottom + kPrintoutPageGap * 0.5) {
        chosen = s;
        break;
      }
    }
    // Normalize relative to the fixed unextended slice size so toggling
    // annotationExtensionPt never shifts or scales existing ink.
    final ref = _normRefSizeForSlice(chosen);
    return (
      pageIdx: chosen.globalPageIndex,
      norm: Offset(
        (world.dx - chosen.rowRect.left) / ref.width,
        (world.dy - chosen.rowRect.top) / ref.height,
      ),
      world: world,
    );
  }

  Offset _normForWorldOnPage(Offset worldPt, int pageIdx) {
    if (_slices.isEmpty) {
      return Offset(worldPt.dx / _worldWidth, worldPt.dy / _worldHeight);
    }
    final slice = _slices[pageIdx.clamp(0, _slices.length - 1)];
    final ref = _normRefSizeForSlice(slice);
    return Offset(
      (worldPt.dx - slice.rowRect.left) / ref.width,
      (worldPt.dy - slice.rowRect.top) / ref.height,
    );
  }

  double _normWidthDivisorForPage(int pageIdx) {
    if (_slices.isEmpty) return _worldWidth;
    final slice = _slices[pageIdx.clamp(0, _slices.length - 1)];
    return _normRefSizeForSlice(slice).width;
  }

  void _onPointerDown(PointerDownEvent e) {
    if (_pointInSelectionBar(e.localPosition) ||
        _pointInSelectionBox(e.localPosition)) {
      return;
    }
    widget.onCanvasPointerDown?.call();
    _momentumCtrl.stop();
    _hoverCursorNotifier.value = null;
    _rulerLockedEdge = null;

    final nowMs = DateTime.now().millisecondsSinceEpoch;
    final isStylus = e.kind == PointerDeviceKind.stylus ||
        e.kind == PointerDeviceKind.invertedStylus;

    if (isStylus) {
      _penLastSeenMs = nowMs;
      // Pen beats palm: if a recent touch started an accidental palm stroke or
      // touch pan within _kPalmLeadMs, discard it and hand control to the pen.
      if (_activeStylusPointer != null &&
          !_activeInkIsStylus &&
          nowMs - _activeInkStartMs < _kPalmLeadMs) {
        _palmTouchIds.add(_activeStylusPointer!);
        _touchPointers.remove(_activeStylusPointer);
        _touchVelocityTracker = null;
        widget.inkDoc.cancelActive();
        _activeStylusPointer = null;
        _activeStylusPageIndex = null;
      }
      if (_touchPointers.isNotEmpty) {
        _palmTouchIds.addAll(_touchPointers.keys);
        _touchPointers.clear();
        _touchVelocityTracker = null;
        _pinchStartScale = null;
        _pinchStartDistance = null;
      }
    } else if (e.kind == PointerDeviceKind.touch) {
      final penRecentlyActive = (_activeStylusPointer != null && _activeInkIsStylus) ||
          (nowMs - _penLiftMs < _kPenGraceMs &&
              (_penLastSeenMs == 0 || nowMs - _penLastSeenMs <= _kPenStaleMs));
      if (penRecentlyActive) {
        _palmTouchIds.add(e.pointer);
        return;
      }
    }

    final isInkInput = _isInkPointer(e);
    final tool = e.kind == PointerDeviceKind.invertedStylus
        ? InkTool.eraser
        : _effectiveTool;

    // Deselect vector/accounting shapes when tapping empty canvas background.
    if (!isInkInput || (tool != InkTool.pen && tool != InkTool.highlighter && tool != InkTool.eraser)) {
      final worldTap = _transform.screenToDoc(e.localPosition);
      final hitVec = _hitsVectorShapeOrControls(worldTap);
      final hitAcc = _hitsAccountingShape(worldTap);
      if (!hitVec && _effectiveSelectedVectorId != null) {
        _setSelectedVectorId(null);
      }
      if (!hitAcc && _effectiveSelectedAccountingId != null) {
        _setSelectedAccountingId(null);
      }
    }

    // Tables and tag pins swallow pointers (website `data-no-canvas-touch`).
    if (isInkInput &&
        (tool == InkTool.pen ||
            tool == InkTool.highlighter ||
            tool == InkTool.eraser)) {
      final worldTap = _transform.screenToDoc(e.localPosition);
      for (final rect in richInsertBlockingRects(widget.page.webExtra)) {
        if (rect.contains(worldTap)) return;
      }
    }

    if (isInkInput &&
        (tool == InkTool.pen ||
            tool == InkTool.highlighter ||
            tool == InkTool.eraser)) {
      // If a second touch lands while finger-drawing, cancel finger stroke & pinch.
      if (!isStylus && e.kind == PointerDeviceKind.touch && _activeStylusPointer != null) {
        widget.inkDoc.cancelActive();
        _activeStylusPointer = null;
        _activeStylusPageIndex = null;
        _touchPointers[e.pointer] = e.localPosition;
        if (_touchPointers.length == 2) {
          final pts = _touchPointers.values.toList();
          _pinchStartScale = _transform.scale;
          _pinchStartDistance = math.max(20.0, (pts[0] - pts[1]).distance);
        }
        return;
      }

      _activeStylusPointer = e.pointer;
      _activeInkIsStylus = isStylus;
      _activeInkStartMs = nowMs;
      _inkDownLocalPos = e.localPosition;
      _inkingMovedPastThreshold = false;
      _lastInkPressure = e.pressure > 0 ? e.pressure : 0.5;
      _inkingClearTimer?.cancel();

      final pos = _worldAndNormForLocal(e.localPosition);
      _activeStylusPageIndex = pos.pageIdx;

      if (tool == InkTool.eraser) {
        setState(() => _lastEraserLocal = e.localPosition);
        widget.inkDoc.beginUndoGroup();
        _eraseGroupPointer = e.pointer;
        final normRadius =
            widget.settings.eraserThickness / _normWidthDivisorForPage(pos.pageIdx);
        widget.inkDoc.eraseSegment(
          pageIndex: pos.pageIdx,
          from: pos.norm,
          to: pos.norm,
          radius: normRadius,
          pixelMode: widget.settings.eraserMode == EraserMode.pixel,
        );
        return;
      }

      _smoother.reset();
      _smoother.setViewScale(_transform.scale);
      var worldPt = pos.world;
      if (widget.ruler.visible) {
        final snappedScreen = InkEngine.snapPointToRuler(
          point: e.localPosition,
          rulerCenter: widget.ruler.center + const Offset(0, 6),
          angleRad: widget.ruler.angleRad,
          rulerLength: widget.ruler.length,
          lockedEdge: _rulerLockedEdge,
          onEdgeLocked: (edge) => _rulerLockedEdge = edge,
        );
        if (snappedScreen != e.localPosition) {
          worldPt = _transform.screenToDoc(snappedScreen);
        }
      }
      final normPt = _normForWorldOnPage(worldPt, pos.pageIdx);
      final smoothed = _smoother.push(
        RawInkSample(
          x: normPt.dx,
          y: normPt.dy,
          pressure: e.pressure,
          tilt: e.tilt,
          tMs: nowMs,
          isStylus: isStylus,
        ),
        forceAccept: true,
      );
      final isHl = tool == InkTool.highlighter;
      final widthNorm = (isHl
              ? widget.settings.highlighterThickness
              : widget.settings.penThickness) /
          _normWidthDivisorForPage(pos.pageIdx);
      final colorHex = isHl
          ? widget.settings.highlighterColorHex
          : widget.settings.penColorHex;
      final color = _parseArgb(colorHex);

      if (smoothed != null) {
        widget.inkDoc.beginStroke(
          pageIndex: pos.pageIdx,
          point: smoothed,
          width: widthNorm,
          tool: isHl ? InkTool.highlighter : InkTool.pen,
          colorArgb: color,
          penStyle: isHl ? PenStyle.pen : widget.settings.penStyle,
        );
      }
      if (!isStylus && e.kind == PointerDeviceKind.touch) {
        _touchPointers[e.pointer] = e.localPosition;
      }
      return;
    }

    // Non-ink tools with tap/drag
    final world = _transform.screenToDoc(e.localPosition);
    if (tool == InkTool.text && e.kind != PointerDeviceKind.touch) {
      if (_hitsExistingTextBox(world)) {
        return;
      }
      _handleTextTap(world);
      return;
    }

    if (tool == InkTool.lasso &&
        (isInkInput || e.kind == PointerDeviceKind.mouse)) {
      _activeStylusPointer = e.pointer;
      _activeInkIsStylus = isStylus;
      final pos = _worldAndNormForLocal(e.localPosition);
      _activeStylusPageIndex = pos.pageIdx;
      setState(() {
        _lassoPoints
          ..clear()
          ..add(pos.norm);
      });
      return;
    }

    if (tool == InkTool.shapes &&
        (isInkInput || e.kind == PointerDeviceKind.mouse)) {
      if (e.kind != PointerDeviceKind.stylus &&
          (_hitsVectorShapeOrControls(world) || _hitsAccountingShape(world))) {
        return;
      }
      _activeStylusPointer = e.pointer;
      _activeInkIsStylus = isStylus;
      setState(() {
        _shapeStart = world;
        _shapeCurrent = world;
      });
      return;
    }

    // Mouse middle-drag or Hand tool drag on PC/Web
    if (e.kind == PointerDeviceKind.mouse &&
        (tool == InkTool.pan || (e.buttons & kMiddleMouseButton) != 0)) {
      _panningPointer = e.pointer;
      _lastPanPointerPos = e.localPosition;
      return;
    }

    // Touch pan/pinch tracking
    if (e.kind == PointerDeviceKind.touch) {
      _touchPointers[e.pointer] = e.localPosition;
      if (_touchPointers.length == 1) {
        _touchVelocityTracker = VelocityTracker.withKind(PointerDeviceKind.touch)
          ..addPosition(e.timeStamp, e.localPosition);
      } else if (_touchPointers.length == 2) {
        _touchVelocityTracker = null;
        final pts = _touchPointers.values.toList();
        _pinchStartScale = _transform.scale;
        _pinchStartDistance = math.max(20.0, (pts[0] - pts[1]).distance);
      }
    }
  }

  void _onPointerMove(PointerMoveEvent e) {
    if (_palmTouchIds.contains(e.pointer)) return;

    if (e.pointer == _activeStylusPointer) {
      final nowMs = DateTime.now().millisecondsSinceEpoch;
      if (_activeInkIsStylus) {
        _penLastSeenMs = nowMs;
      }
      if (e.pressure > 0) {
        _lastInkPressure = e.pressure;
      }
      if (widget.settings.autoFadeChromeEnabled &&
          !_inkingMovedPastThreshold &&
          _inkDownLocalPos != null &&
          (e.localPosition - _inkDownLocalPos!).distance > 6.0) {
        _inkingMovedPastThreshold = true;
        widget.controller.inkingFadeNotifier.value = true;
      }

      final tool = e.kind == PointerDeviceKind.invertedStylus
          ? InkTool.eraser
          : _effectiveTool;
      final pos = _worldAndNormForLocal(e.localPosition);
      final targetPage = _activeStylusPageIndex ?? pos.pageIdx;

      if (tool == InkTool.eraser) {
        final prevLocal = _lastEraserLocal ?? e.localPosition;
        final prevPos = _worldAndNormForLocal(prevLocal);
        setState(() => _lastEraserLocal = e.localPosition);
        final normRadius =
            widget.settings.eraserThickness / _normWidthDivisorForPage(targetPage);
        widget.inkDoc.eraseSegment(
          pageIndex: targetPage,
          from: prevPos.norm,
          to: pos.norm,
          radius: normRadius,
          pixelMode: widget.settings.eraserMode == EraserMode.pixel,
        );
        return;
      }

      if (tool == InkTool.lasso) {
        setState(() {
          if (widget.settings.lassoMode == LassoMode.rect &&
              _lassoPoints.isNotEmpty) {
            if (_lassoPoints.length == 1) {
              _lassoPoints.add(pos.norm);
            } else {
              _lassoPoints[1] = pos.norm;
            }
          } else {
            _lassoPoints.add(pos.norm);
          }
        });
        return;
      }

      if (tool == InkTool.shapes && _shapeStart != null) {
        setState(() => _shapeCurrent = pos.world);
        return;
      }

      _smoother.setViewScale(_transform.scale);
      var worldPt = pos.world;
      if (widget.ruler.visible) {
        final snappedScreen = InkEngine.snapPointToRuler(
          point: e.localPosition,
          rulerCenter: widget.ruler.center + const Offset(0, 6),
          angleRad: widget.ruler.angleRad,
          rulerLength: widget.ruler.length,
          lockedEdge: _rulerLockedEdge,
          onEdgeLocked: (edge) => _rulerLockedEdge = edge,
        );
        if (snappedScreen != e.localPosition) {
          worldPt = _transform.screenToDoc(snappedScreen);
        }
      }
      final normPt = _normForWorldOnPage(worldPt, targetPage);
      final smoothed = _smoother.push(
        RawInkSample(
          x: normPt.dx,
          y: normPt.dy,
          pressure: e.pressure,
          tilt: e.tilt,
          tMs: nowMs,
          isStylus: _activeInkIsStylus,
        ),
      );
      if (smoothed != null) {
        widget.inkDoc.appendPoint(smoothed);
      }

      // Restart hold-to-snap timer when pen/highlighter pauses at end of stroke.
      _holdSnapTimer?.cancel();
      final canSnapPen = widget.settings.shapeSnapEnabled && tool == InkTool.pen;
      final canStraightenHl = widget.settings.highlighterStraightenEnabled &&
          tool == InkTool.highlighter;
      if (canSnapPen || canStraightenHl) {
        _holdSnapTimer = Timer(const Duration(milliseconds: 400), () {
          final active = widget.inkDoc.activeStroke;
          if (active == null) return;
          final isHlSnap = tool == InkTool.highlighter;
          final snapped = InkEngine.detectAndSnapShape(
            active,
            lineOnly: isHlSnap,
            horizontalSnapDeg: isHlSnap ? 10.0 : 6.0,
          );
          if (snapped != null && mounted) {
            widget.inkDoc.endStroke(postProcess: (_) => snapped);
            if (_activeInkIsStylus) {
              final snapMs = DateTime.now().millisecondsSinceEpoch;
              _penLiftMs = snapMs;
              _penLastSeenMs = snapMs;
            }
            _activeStylusPointer = null;
            _activeStylusPageIndex = null;
            _rulerLockedEdge = null;
            _inkingClearTimer?.cancel();
            widget.controller.inkingFadeNotifier.value = false;
            widget.onInkCommitted();
            if (!isHlSnap) {
              widget.onShapeSnapped?.call();
            }
          }
        });
      }
      return;
    }

    // Mouse pan drag
    if (e.pointer == _panningPointer && _lastPanPointerPos != null) {
      final delta = e.localPosition - _lastPanPointerPos!;
      _lastPanPointerPos = e.localPosition;
      _applyTranslation(_transform.offset + delta);
      return;
    }

    // Touch pan & two-finger pinch (never affects chrome, focal stays put)
    if (_touchPointers.containsKey(e.pointer)) {
      final prev = _touchPointers[e.pointer]!;
      _touchPointers[e.pointer] = e.localPosition;
      if (_touchPointers.length == 1 &&
          (_effectiveTool == InkTool.pan || !widget.settings.fingerDrawingEnabled)) {
        _touchVelocityTracker?.addPosition(e.timeStamp, e.localPosition);
        _applyTranslation(_transform.offset + (e.localPosition - prev));
      } else if (_touchPointers.length == 2 &&
          _pinchStartScale != null &&
          _pinchStartDistance != null) {
        final pts = _touchPointers.values.toList();
        final focal = (pts[0] + pts[1]) / 2;
        final dist = (pts[0] - pts[1]).distance.clamp(20.0, 2000.0);
        final nextScale =
            rubberBandZoomScale(_pinchStartScale! * (dist / _pinchStartDistance!));
        _lastPinchFocal = focal;
        _zoomAroundFocal(nextScale, focal, rubberBand: true);
        _schedulePinchSettle();
      }
    }
  }

  void _onPointerUpOrCancel(PointerEvent e) {
    _holdSnapTimer?.cancel();
    if (e.pointer == _eraseGroupPointer) {
      widget.inkDoc.endUndoGroup();
      _eraseGroupPointer = null;
    }
    if (_palmTouchIds.remove(e.pointer)) {
      return;
    }

    if (e.pointer == _activeStylusPointer) {
      final nowMs = DateTime.now().millisecondsSinceEpoch;
      if (_activeInkIsStylus) {
        _penLiftMs = nowMs;
        _penLastSeenMs = nowMs;
      }
      final tool = e.kind == PointerDeviceKind.invertedStylus
          ? InkTool.eraser
          : _effectiveTool;
      final pageIdx = _activeStylusPageIndex ?? 0;
      _activeStylusPointer = null;
      _activeStylusPageIndex = null;
      _touchPointers.remove(e.pointer);

      _inkingClearTimer?.cancel();
      if (widget.controller.inkingFadeNotifier.value) {
        _inkingClearTimer = Timer(const Duration(milliseconds: 650), () {
          if (mounted) {
            widget.controller.inkingFadeNotifier.value = false;
          }
        });
      }

      if (tool == InkTool.eraser) {
        setState(() => _lastEraserLocal = null);
        widget.onInkCommitted();
        return;
      }

      if (tool == InkTool.lasso) {
        final rawPts = List<Offset>.of(_lassoPoints);
        Offset toWorld(Offset np) {
          if (_slices.isEmpty) {
            return Offset(np.dx * _worldWidth, np.dy * _worldHeight);
          }
          final slice = _slices[pageIdx.clamp(0, _slices.length - 1)];
          final ref = _normRefSizeForSlice(slice);
          return Offset(
            slice.rowRect.left + np.dx * ref.width,
            slice.rowRect.top + np.dy * ref.height,
          );
        }

        final strokes = widget.inkDoc.strokesForPage(pageIdx);
        var selStrokes = <String>{};
        var selText = <String>{};
        var selVectors = <String>{};
        var selAcc = <String>{};

        final worldPts = rawPts.map(toWorld).toList();
        var maxDistFromStart = 0.0;
        if (worldPts.isNotEmpty) {
          for (final wp in worldPts) {
            final d = (wp - worldPts.first).distance;
            if (d > maxDistFromStart) maxDistFromStart = d;
          }
        }

        final isTap = worldPts.isEmpty ||
            maxDistFromStart < 8.0 ||
            (widget.settings.lassoMode != LassoMode.rect && rawPts.length < 3);
        if (isTap) {
          // Tap-to-select fallback
          final tapNorm = rawPts.isNotEmpty ? rawPts.first : Offset.zero;
          final tapWorld = worldPts.isNotEmpty ? worldPts.first : Offset.zero;
          final pageSize = _pageSizeFor(pageIdx);
          final tolNorm = 10.0 / math.max(1.0, pageSize.width);
          for (final s in strokes.reversed) {
            if (InkEngine.selectStrokesByOpenPath(
              strokes: <InkStroke>[s],
              pathNorm: <Offset>[tapNorm],
              toleranceNorm: tolNorm,
            ).isNotEmpty) {
              selStrokes = <String>{s.id};
              break;
            }
          }
          if (selStrokes.isEmpty) {
            for (final tb in widget.textBoxes.reversed) {
              if (Rect.fromLTWH(
                tb.x,
                tb.y,
                tb.width,
                _estimatedTextBoxHeight(tb),
              ).inflate(6).contains(tapWorld)) {
                selText = <String>{tb.id};
                break;
              }
            }
          }
          if (selStrokes.isEmpty && selText.isEmpty) {
            for (final vs in widget.vectorShapes.reversed) {
              if (_hitTestRotatedVectorShape(vs, tapWorld, inflate: 8.0)) {
                selVectors = <String>{vs.id};
                break;
              }
            }
          }
          if (selStrokes.isEmpty && selText.isEmpty && selVectors.isEmpty) {
            for (final acc in widget.accountingShapes.reversed) {
              if (Rect.fromLTWH(acc.x, acc.y, acc.width, acc.height)
                  .contains(tapWorld)) {
                selAcc = <String>{acc.id};
                break;
              }
            }
          }
        } else if (widget.settings.lassoMode == LassoMode.rect) {
          final normRect = Rect.fromPoints(rawPts.first, rawPts.last);
          final worldRect = Rect.fromPoints(worldPts.first, worldPts.last);
          selStrokes = InkEngine.selectStrokesInRect(
            strokes: strokes,
            rect: normRect,
          );
          selText = InkEngine.selectTextBoxesInRect(
            textBoxes: widget.textBoxes,
            rect: worldRect,
          );
          selVectors = InkEngine.selectVectorShapesInRect(
            shapes: widget.vectorShapes,
            rect: worldRect,
          );
          selAcc = InkEngine.selectAccountingShapesInRect(
            shapes: widget.accountingShapes,
            rect: worldRect,
          );
        } else {
          // Compute world polygon shoelace area to distinguish closed loop vs open path
          var area2 = 0.0;
          for (var i = 0; i < worldPts.length; i++) {
            final a = worldPts[i];
            final b = worldPts[(i + 1) % worldPts.length];
            area2 += a.dx * b.dy - b.dx * a.dy;
          }
          final area = area2.abs() * 0.5;
          if (rawPts.length >= 4 && area > 120.0) {
            selStrokes = InkEngine.selectStrokesInPolygon(
              strokes: strokes,
              polygon: rawPts,
            );
            selText = InkEngine.selectTextBoxesInPolygon(
              textBoxes: widget.textBoxes,
              polygon: worldPts,
            );
            selVectors = InkEngine.selectVectorShapesInPolygon(
              shapes: widget.vectorShapes,
              polygon: worldPts,
            );
            selAcc = InkEngine.selectAccountingShapesInPolygon(
              shapes: widget.accountingShapes,
              polygon: worldPts,
            );
          } else {
            selStrokes = InkEngine.selectStrokesByOpenPath(
              strokes: strokes,
              pathNorm: rawPts,
            );
            for (final tb in widget.textBoxes) {
              final r = Rect.fromLTWH(tb.x, tb.y, tb.width, tb.height);
              if (worldPts.any(r.contains)) selText.add(tb.id);
            }
            for (final vs in widget.vectorShapes) {
              if (_openPathHitsRotatedVectorShape(vs, worldPts)) {
                selVectors.add(vs.id);
              }
            }
            for (final acc in widget.accountingShapes) {
              final r = Rect.fromLTWH(acc.x, acc.y, acc.width, acc.height);
              if (worldPts.any(r.contains)) selAcc.add(acc.id);
            }
          }
        }

        setState(() {
          _lassoPoints.clear();
          _selectedStrokeIds = selStrokes;
          _selectedTextBoxIds = selText;
          _selectedVectorShapeIds = selVectors;
          _selectedAccountingShapeIds = selAcc;
          _selectedPageIndex = (selStrokes.isEmpty &&
                  selText.isEmpty &&
                  selVectors.isEmpty &&
                  selAcc.isEmpty)
              ? null
              : pageIdx;
        });
        _notifyLassoSelection();
        return;
      }

      if (tool == InkTool.shapes && _shapeStart != null && _shapeCurrent != null) {
        final rect = Rect.fromPoints(_shapeStart!, _shapeCurrent!);
        setState(() {
          _shapeStart = null;
          _shapeCurrent = null;
        });
        if (rect.width > 12 || rect.height > 12) {
          final item = VectorShapeItem(
            id: 'vs_${DateTime.now().microsecondsSinceEpoch}',
            kind: widget.activeVectorShapeKind,
            x: rect.left,
            y: rect.top,
            width: math.max(24, rect.width),
            height: math.max(24, rect.height),
            strokeColorHex: widget.settings.penColorHex,
            strokeWidth: widget.settings.penThickness,
          );
          widget.onVectorShapesChanged(<VectorShapeItem>[
            ...widget.vectorShapes,
            item,
          ]);
          _setSelectedVectorId(item.id);
        }
        return;
      }

      final pos = _worldAndNormForLocal(e.localPosition);
      final targetPage = pageIdx;
      var worldPt = pos.world;
      if (widget.ruler.visible) {
        final snappedScreen = InkEngine.snapPointToRuler(
          point: e.localPosition,
          rulerCenter: widget.ruler.center + const Offset(0, 6),
          angleRad: widget.ruler.angleRad,
          rulerLength: widget.ruler.length,
          lockedEdge: _rulerLockedEdge,
          onEdgeLocked: (edge) => _rulerLockedEdge = edge,
        );
        if (snappedScreen != e.localPosition) {
          worldPt = _transform.screenToDoc(snappedScreen);
        }
      }
      _rulerLockedEdge = null;
      final normPt = _normForWorldOnPage(worldPt, targetPage);
      final tail = _smoother.finish(
        RawInkSample(
          x: normPt.dx,
          y: normPt.dy,
          pressure: _lastInkPressure,
          tilt: e.tilt,
          tMs: nowMs,
          isStylus: _activeInkIsStylus,
        ),
      );
      if (tail != null) {
        widget.inkDoc.appendPoint(tail);
      }

      final committed = widget.inkDoc.endStroke(
        postProcess: (raw) {
          if (widget.settings.scribbleEraseEnabled &&
              InkEngine.detectScribbleToErase(raw)) {
            final pageStrokes = widget.inkDoc.strokesForPage(raw.pageIndex);
            final hits = InkEngine.findScribbleHitStrokeIds(
              scribble: raw,
              candidates: pageStrokes,
            );
            if (hits.isNotEmpty) {
              widget.inkDoc.replacePageStrokes(
                raw.pageIndex,
                pageStrokes.where((s) => !hits.contains(s.id)).toList(),
              );
            }
            return raw.copyWith(points: const <InkPoint>[]);
          }
          if (widget.settings.handwritingCleanupEnabled) {
            return InkEngine.cleanupHandwritingStroke(
              raw,
              scale: _transform.scale,
              strength: CleanupStrength.gentle,
            );
          }
          return raw;
        },
      );
      if (committed != null) {
        widget.onInkCommitted();
      }
      return;
    }

    if (e.pointer == _panningPointer) {
      _panningPointer = null;
      _lastPanPointerPos = null;
      return;
    }

    final wasSingleTouch = _touchPointers.length == 1 &&
        _touchPointers.containsKey(e.pointer);
    _touchPointers.remove(e.pointer);
    if (wasSingleTouch &&
        e is PointerUpEvent &&
        _touchVelocityTracker != null &&
        (_effectiveTool == InkTool.pan || !widget.settings.fingerDrawingEnabled)) {
      final vel = _touchVelocityTracker!.getVelocity().pixelsPerSecond;
      if (vel.distance > 120) {
        _momentumVelocity = vel * 0.55;
        _momentumCtrl.value = 0;
        _momentumCtrl.animateTo(1, duration: const Duration(milliseconds: 900));
      }
    }
    _touchVelocityTracker = null;
    if (_touchPointers.length < 2) {
      if (_pinchStartScale != null) _springBackZoom();
      _pinchStartScale = null;
      _pinchStartDistance = null;
    }
  }

  /// Website ZOOM_SPRING_BACK_MS: ease back inside the limits after a
  /// rubber-band pinch.
  void _springBackZoom() {
    final cur = _transform.scale;
    final target = cur.clamp(kMinZoom, kMaxZoom).toDouble();
    if ((target - cur).abs() < 1e-4) return;
    _springFrom = cur;
    _springTo = target;
    _springFocal = _lastPinchFocal ?? _viewportCenterLocal();
    _springCtrl.forward(from: 0);
  }

  void _onSpringTick() {
    final focal = _springFocal;
    if (focal == null) return;
    final t = Curves.easeOutCubic.transform(_springCtrl.value);
    final next = _springFrom + (_springTo - _springFrom) * t;
    _zoomAroundFocal(next, focal, rubberBand: true);
    if (_springCtrl.isCompleted) _schedulePinchSettle();
  }

  Offset _viewportCenterLocal() {
    final box = context.findRenderObject() as RenderBox?;
    return box != null && box.hasSize
        ? Offset(box.size.width / 2, box.size.height / 2)
        : const Offset(400, 300);
  }

  void _onPointerHover(PointerHoverEvent e) {
    if (!widget.settings.pencilHoverPreviewEnabled) {
      if (_hoverCursorNotifier.value != null) {
        _hoverCursorNotifier.value = null;
      }
      return;
    }
    if (e.kind != PointerDeviceKind.stylus &&
        e.kind != PointerDeviceKind.mouse) {
      return;
    }
    final tool = _effectiveTool;
    if (tool == InkTool.pan || tool == InkTool.text || tool == InkTool.lasso) {
      if (_hoverCursorNotifier.value != null) {
        _hoverCursorNotifier.value = null;
      }
      return;
    }
    if (tool == InkTool.eraser) {
      _hoverCursorNotifier.value = HoverCursorState(
        localPos: e.localPosition,
        diameter: (widget.settings.eraserThickness * _transform.scale).clamp(10.0, 96.0),
        isRing: true,
        color: const Color(0xFFF43F5E),
        opacity: 0.75,
      );
      return;
    }
    final isHl = tool == InkTool.highlighter;
    final thickness = isHl
        ? widget.settings.highlighterThickness
        : widget.settings.penThickness;
    final color = hexToColor(
      isHl
          ? widget.settings.highlighterColorHex
          : widget.settings.penColorHex,
    );
    _hoverCursorNotifier.value = HoverCursorState(
      localPos: e.localPosition,
      diameter: (thickness * _transform.scale).clamp(4.0, 48.0),
      isRing: false,
      color: color,
      opacity: isHl ? 0.38 : 0.78,
    );
  }

  void _onPointerSignal(PointerSignalEvent e) {
    if (e is PointerScrollEvent) {
      _momentumCtrl.stop();
      final mod = HardwareKeyboard.instance.isControlPressed ||
          HardwareKeyboard.instance.isMetaPressed;
      if (mod && e.scrollDelta.dy.abs() > 0) {
        final nextScale =
            (_transform.scale * (1.0 - e.scrollDelta.dy * 0.002)).clamp(kMinZoom, kMaxZoom);
        _zoomAroundFocal(nextScale, e.localPosition);
        _schedulePinchSettle();
        return;
      }
      // Discrete mouse wheel scrolls WITHOUT momentum.
      if (e.scrollDelta.dy.abs() > 0 || e.scrollDelta.dx.abs() > 0) {
        _applyTranslation(
          _transform.offset - Offset(e.scrollDelta.dx, e.scrollDelta.dy),
        );
      }
    }
  }

  void _onPointerPanZoomStart(PointerPanZoomStartEvent e) {
    _momentumCtrl.stop();
    _panZoomLastFocal = e.localPosition;
    _panZoomStartScale = _transform.scale;
    _lastPanVelocity = Offset.zero;
    _lastPanSampleTime = DateTime.now();
  }

  void _onPointerPanZoomUpdate(PointerPanZoomUpdateEvent e) {
    if ((e.scale - 1.0).abs() > 0.01 && _panZoomStartScale != null) {
      final nextScale = rubberBandZoomScale(_panZoomStartScale! * e.scale);
      _lastPinchFocal = e.localPosition;
      _zoomAroundFocal(nextScale, e.localPosition, rubberBand: true);
      _schedulePinchSettle();
    } else if (_panZoomLastFocal != null) {
      final now = DateTime.now();
      final dtMs = _lastPanSampleTime != null
          ? now.difference(_lastPanSampleTime!).inMilliseconds.clamp(4, 100)
          : 16;
      _lastPanVelocity = e.localPanDelta * (1000.0 / dtMs);
      _lastPanSampleTime = now;
      _applyTranslation(_transform.offset + e.localPanDelta);
    }
    _panZoomLastFocal = e.localPosition;
  }

  void _onPointerPanZoomEnd(PointerPanZoomEndEvent e) {
    _panZoomLastFocal = null;
    if (_panZoomStartScale != null) _springBackZoom();
    _panZoomStartScale = null;
    // Trackpad pan gets smooth momentum.
    if (_lastPanVelocity.distance > 60) {
      _momentumVelocity = _lastPanVelocity * 0.45;
      _momentumCtrl.value = 0;
      _momentumCtrl.animateTo(1, duration: const Duration(milliseconds: 900));
    }
    _lastPanVelocity = Offset.zero;
  }

  void _handleTextTap(Offset world) {
    // Repeated empty clicks leave ONLY the last empty text box.
    final cleaned = widget.textBoxes
        .where((tb) => tb.text.trim().isNotEmpty)
        .toList();
    final created = TextBoxItem(
      id: 'tb_${DateTime.now().microsecondsSinceEpoch}',
      x: world.dx,
      y: world.dy,
      colorHex: widget.settings.penColorHex,
    );
    widget.onTextBoxesChanged(<TextBoxItem>[...cleaned, created]);
    widget.onActiveTextBoxChanged(created.id);
  }

  Widget _selectionSwatch(String hex) {
    final color = hexToColor(hex);
    final hit = math.max(30.0, GlassMetrics.minTapTargetFor(context));
    return GlassPressable(
      tooltip: 'Recolour selection · $hex',
      semanticLabel: 'Recolour selected content $hex',
      onPressed: () => _recolorSelected(hex),
      builder: (context, state) => SizedBox(
        width: hit - 4,
        height: hit,
        child: Center(
          child: ColorSwatchCircle(
            tokens: widget.tokens,
            color: color,
            size: 24,
            focused: state.focused,
          ),
        ),
      ),
    );
  }

  Widget _selectionTextAction({
    required String label,
    required String tooltip,
    required VoidCallback onTap,
    bool emphasized = false,
  }) {
    return GlassCapsule(
      tokens: widget.tokens,
      label: label,
      tooltip: tooltip,
      variant: emphasized
          ? GlassCapsuleVariant.primary
          : GlassCapsuleVariant.ghost,
      height: 32,
      fontSize: 12.5,
      onPressed: onTap,
    );
  }

  Widget _selectionBarDivider() => Container(
        width: 1,
        height: 18,
        margin: const EdgeInsets.symmetric(horizontal: 6),
        color: widget.tokens.glassBorderStrong,
      );

  Color _paperBgColor() {
    if (widget.settings.darkPaper || widget.page.paperTone == PaperTone.obsidian) {
      return paperToneInfo(PaperTone.obsidian).color;
    }
    return paperToneInfo(widget.page.paperTone).color;
  }

  void _translateLassoSelection(Offset deltaWorld) {
    final pageIdx = _targetPageIndex();
    final pageSize = _pageSizeFor(pageIdx);
    if (_selectedStrokeIds.isNotEmpty) {
      final dxNorm = deltaWorld.dx / math.max(1.0, pageSize.width);
      final dyNorm = deltaWorld.dy / math.max(1.0, pageSize.height);
      final next = InkEngine.translateStrokes(
        widget.inkDoc.strokesForPage(pageIdx),
        _selectedStrokeIds,
        dxNorm,
        dyNorm,
      );
      widget.inkDoc.replacePageStrokes(pageIdx, next, recordUndo: false);
      widget.onInkCommitted();
    }
    List<TextBoxItem>? nextTextBoxes;
    List<VectorShapeItem>? nextVectors;
    List<AccountingShapeItem>? nextAccs;
    if (_selectedTextBoxIds.isNotEmpty) {
      nextTextBoxes = <TextBoxItem>[
        for (final tb in widget.textBoxes)
          _selectedTextBoxIds.contains(tb.id)
              ? tb.copyWith(x: tb.x + deltaWorld.dx, y: tb.y + deltaWorld.dy)
              : tb,
      ];
      widget.onTextBoxesChanged(nextTextBoxes);
    }
    if (_selectedVectorShapeIds.isNotEmpty) {
      nextVectors = <VectorShapeItem>[
        for (final vs in widget.vectorShapes)
          _selectedVectorShapeIds.contains(vs.id)
              ? vs.copyWith(x: vs.x + deltaWorld.dx, y: vs.y + deltaWorld.dy)
              : vs,
      ];
      widget.onVectorShapesChanged(nextVectors);
    }
    if (_selectedAccountingShapeIds.isNotEmpty) {
      nextAccs = <AccountingShapeItem>[
        for (final acc in widget.accountingShapes)
          _selectedAccountingShapeIds.contains(acc.id)
              ? acc.copyWith(x: acc.x + deltaWorld.dx, y: acc.y + deltaWorld.dy)
              : acc,
      ];
      widget.onAccountingShapesChanged(nextAccs);
    }
    _notifyLassoSelection(
      textBoxesOverride: nextTextBoxes,
      vectorShapesOverride: nextVectors,
      accountingShapesOverride: nextAccs,
    );
  }

  void _scaleLassoSelection(String corner, Offset deltaWorld) {
    final bbox = _selectionBoundsWorld();
    if (bbox == null) return;
    final sxRaw = corner.contains('e')
        ? (bbox.width + deltaWorld.dx * 2) / math.max(28.0, bbox.width)
        : (bbox.width - deltaWorld.dx * 2) / math.max(28.0, bbox.width);
    final syRaw = corner.contains('s')
        ? (bbox.height + deltaWorld.dy * 2) / math.max(28.0, bbox.height)
        : (bbox.height - deltaWorld.dy * 2) / math.max(28.0, bbox.height);
    final s = ((sxRaw + syRaw) * 0.5).clamp(0.5, 2.0);
    if ((s - 1.0).abs() < 0.002) return;

    final pageIdx = _targetPageIndex();
    final pageSize = _pageSizeFor(pageIdx);
    final origin = _slices.isEmpty
        ? Offset.zero
        : _slices[pageIdx.clamp(0, _slices.length - 1)].rowRect.topLeft;
    final centerWorld = bbox.center;
    final centerNorm = Offset(
      (centerWorld.dx - origin.dx) / math.max(1.0, pageSize.width),
      (centerWorld.dy - origin.dy) / math.max(1.0, pageSize.height),
    );

    if (_selectedStrokeIds.isNotEmpty) {
      final next = InkEngine.scaleStrokesAroundCenter(
        widget.inkDoc.strokesForPage(pageIdx),
        _selectedStrokeIds,
        centerNorm,
        s,
        s,
      );
      widget.inkDoc.replacePageStrokes(pageIdx, next, recordUndo: false);
      widget.onInkCommitted();
    }
    List<TextBoxItem>? nextTextBoxes;
    List<VectorShapeItem>? nextVectors;
    List<AccountingShapeItem>? nextAccs;
    if (_selectedTextBoxIds.isNotEmpty) {
      nextTextBoxes = <TextBoxItem>[
        for (final tb in widget.textBoxes)
          _selectedTextBoxIds.contains(tb.id)
              ? tb.copyWith(
                  x: centerWorld.dx + (tb.x - centerWorld.dx) * s,
                  y: centerWorld.dy + (tb.y - centerWorld.dy) * s,
                  width: math.max(100.0, tb.width * s),
                )
              : tb,
      ];
      widget.onTextBoxesChanged(nextTextBoxes);
    }
    if (_selectedVectorShapeIds.isNotEmpty) {
      nextVectors = <VectorShapeItem>[
        for (final vs in widget.vectorShapes)
          _selectedVectorShapeIds.contains(vs.id)
              ? vs.copyWith(
                  x: centerWorld.dx + (vs.x - centerWorld.dx) * s,
                  y: centerWorld.dy + (vs.y - centerWorld.dy) * s,
                  width: math.max(24.0, vs.width * s),
                  height: math.max(24.0, vs.height * s),
                )
              : vs,
      ];
      widget.onVectorShapesChanged(nextVectors);
    }
    if (_selectedAccountingShapeIds.isNotEmpty) {
      nextAccs = <AccountingShapeItem>[
        for (final acc in widget.accountingShapes)
          _selectedAccountingShapeIds.contains(acc.id)
              ? acc.copyWith(
                  x: centerWorld.dx + (acc.x - centerWorld.dx) * s,
                  y: centerWorld.dy + (acc.y - centerWorld.dy) * s,
                  width: (acc.width * s).clamp(320.0, 1080.0),
                  height: math.max(140.0, acc.height * s),
                )
              : acc,
      ];
      widget.onAccountingShapesChanged(nextAccs);
    }
    _notifyLassoSelection(
      textBoxesOverride: nextTextBoxes,
      vectorShapesOverride: nextVectors,
      accountingShapesOverride: nextAccs,
    );
  }

  void _rotateLassoSelection(double deltaRad) {
    final bbox = _selectionBoundsWorld();
    if (bbox == null || deltaRad.abs() < 1e-4) return;
    final pageIdx = _targetPageIndex();
    final pageSize = _pageSizeFor(pageIdx);
    final origin = _slices.isEmpty
        ? Offset.zero
        : _slices[pageIdx.clamp(0, _slices.length - 1)].rowRect.topLeft;
    final centerWorld = bbox.center;
    final centerLocal = centerWorld - origin;
    final c = math.cos(deltaRad);
    final sn = math.sin(deltaRad);

    if (_selectedStrokeIds.isNotEmpty) {
      final next = InkEngine.rotateStrokesAroundCenter(
        widget.inkDoc.strokesForPage(pageIdx),
        _selectedStrokeIds,
        centerLocal,
        deltaRad,
        pageSize,
      );
      widget.inkDoc.replacePageStrokes(pageIdx, next, recordUndo: false);
      widget.onInkCommitted();
    }
    List<TextBoxItem>? nextTextBoxes;
    List<VectorShapeItem>? nextVectors;
    List<AccountingShapeItem>? nextAccs;
    if (_selectedTextBoxIds.isNotEmpty) {
      nextTextBoxes = <TextBoxItem>[
        for (final tb in widget.textBoxes)
          if (_selectedTextBoxIds.contains(tb.id))
            () {
              final cx = tb.x + tb.width * 0.5 - centerWorld.dx;
              final cy = tb.y + tb.height * 0.5 - centerWorld.dy;
              final rx = centerWorld.dx + cx * c - cy * sn;
              final ry = centerWorld.dy + cx * sn + cy * c;
              return tb.copyWith(
                x: rx - tb.width * 0.5,
                y: ry - tb.height * 0.5,
              );
            }()
          else
            tb,
      ];
      widget.onTextBoxesChanged(nextTextBoxes);
    }
    if (_selectedVectorShapeIds.isNotEmpty) {
      final deltaDeg = deltaRad * 180.0 / math.pi;
      nextVectors = <VectorShapeItem>[
        for (final vs in widget.vectorShapes)
          if (_selectedVectorShapeIds.contains(vs.id))
            () {
              final cx = vs.x + vs.width * 0.5 - centerWorld.dx;
              final cy = vs.y + vs.height * 0.5 - centerWorld.dy;
              final rx = centerWorld.dx + cx * c - cy * sn;
              final ry = centerWorld.dy + cx * sn + cy * c;
              return vs.copyWith(
                x: rx - vs.width * 0.5,
                y: ry - vs.height * 0.5,
                rotationDeg: (vs.rotationDeg + deltaDeg) % 360.0,
              );
            }()
          else
            vs,
      ];
      widget.onVectorShapesChanged(nextVectors);
    }
    if (_selectedAccountingShapeIds.isNotEmpty) {
      nextAccs = <AccountingShapeItem>[
        for (final acc in widget.accountingShapes)
          if (_selectedAccountingShapeIds.contains(acc.id))
            () {
              final cx = acc.x + acc.width * 0.5 - centerWorld.dx;
              final cy = acc.y + acc.height * 0.5 - centerWorld.dy;
              final rx = centerWorld.dx + cx * c - cy * sn;
              final ry = centerWorld.dy + cx * sn + cy * c;
              return acc.copyWith(
                x: rx - acc.width * 0.5,
                y: ry - acc.height * 0.5,
              );
            }()
          else
            acc,
      ];
      widget.onAccountingShapesChanged(nextAccs);
    }
    _notifyLassoSelection(
      textBoxesOverride: nextTextBoxes,
      vectorShapesOverride: nextVectors,
      accountingShapesOverride: nextAccs,
    );
  }

  @override
  Widget build(BuildContext context) {
    final paperBg = _paperBgColor();
    final darkPaper =
        widget.settings.darkPaper || widget.page.paperTone == PaperTone.obsidian;
    final inkToolActive = widget.activeTool == InkTool.pen ||
        widget.activeTool == InkTool.highlighter ||
        widget.activeTool == InkTool.eraser;
    final showSelectionBar = _hasSelection && widget.showInlineLassoActionBar;
    final selectionBoxWorld = _selectionBoundsWorld();

    return LayoutBuilder(
      builder: (context, constraints) {
        _ensureSanitizedViewport(constraints.biggest);
        final topWorld = -_transform.offset.dy / _transform.scale - 500;
        final bottomWorld =
            (constraints.maxHeight - _transform.offset.dy) / _transform.scale +
                500;
        final mountedSlices = _slices.where((s) =>
            s.rowRect.bottom >= topWorld && s.rowRect.top <= bottomWorld);

        Widget canvasStage = SizedBox.expand(
          child: ColoredBox(
            color: widget.showCanvasDotBackdrop ? Colors.transparent : paperBg,
            child: Stack(
            clipBehavior: Clip.hardEdge,
            children: <Widget>[
              // Transformed World Canvas (OverflowBox outside Transform keeps hit-testing valid beyond viewport bounds)
              Positioned.fill(
                child: ClipRect(
                  child: OverflowBox(
                    alignment: Alignment.topLeft,
                    minWidth: _worldWidth,
                    maxWidth: _worldWidth,
                    minHeight: _worldHeight,
                    maxHeight: _worldHeight,
                    child: Transform(
                      transform: Matrix4.identity()
                        ..translateByDouble(
                            _transform.offset.dx, _transform.offset.dy, 0.0, 1.0)
                        ..scaleByDouble(
                            _transform.scale, _transform.scale, 1.0, 1.0),
                      alignment: Alignment.topLeft,
                      child: Container(
                        width: _worldWidth,
                        height: _worldHeight,
                        decoration: BoxDecoration(
                          color: paperBg,
                          boxShadow: widget.showCanvasDotBackdrop
                              ? <BoxShadow>[
                                  BoxShadow(
                                    color: Colors.black.withValues(alpha: 0.08),
                                    blurRadius: 18,
                                    offset: const Offset(0, 6),
                                  ),
                                ]
                              : null,
                        ),
                        child: Stack(
                          clipBehavior: Clip.none,
                          children: <Widget>[
                            // Seamless paper ruling across full continuous canvas
                            Positioned.fill(
                              child: CustomPaint(
                                painter: _PaperRulingPainter(
                                  template: widget.page.paperTemplate,
                                  darkPaper: darkPaper,
                                ),
                              ),
                            ),

                            // Printout slices (or single blank canvas ink layer)
                            if (_slices.isEmpty)
                              Positioned.fill(
                                child: Stack(
                                  children: <Widget>[
                                    CustomPaint(
                                      size: Size(_worldWidth, _worldHeight),
                                      painter: CommittedInkPainter(
                                        ink: widget.inkDoc,
                                        pageIndex: 0,
                                        revision: widget.inkDoc.revision,
                                        selectedStrokeIds: _selectedStrokeIds,
                                        darkPaper: darkPaper,
                                      ),
                                    ),
                                    CustomPaint(
                                      size: Size(_worldWidth, _worldHeight),
                                      painter: ActiveInkPainter(
                                        ink: widget.inkDoc,
                                        pageIndex: 0,
                                        darkPaper: darkPaper,
                                      ),
                                    ),
                                  ],
                                ),
                              )
                            else
                              for (final slice in mountedSlices) ...<Widget>[
                                // Subtle margin extension sheet & dashed divider when ext > 0
                                if ((slice.printout.annotationExtensionPt ??
                                        0.0) >
                                    0.0)
                                  Positioned(
                                    left: slice.rowRect.left,
                                    top: slice.rowRect.top,
                                    width: slice.rowRect.width,
                                    height: slice.rowRect.height,
                                    child: IgnorePointer(
                                      child: CustomPaint(
                                        painter: _PrintoutExtensionPainter(
                                          pageRect: Rect.fromLTWH(
                                            slice.pageRect.left -
                                                slice.rowRect.left,
                                            slice.pageRect.top -
                                                slice.rowRect.top,
                                            slice.pageRect.width,
                                            slice.pageRect.height,
                                          ),
                                          darkPaper: darkPaper,
                                        ),
                                      ),
                                    ),
                                  ),

                                // Printout tile (with dark-paper CSS matrix inversion)
                                Positioned(
                                  left: slice.pageRect.left,
                                  top: slice.pageRect.top,
                                  width: slice.pageRect.width,
                                  height: slice.pageRect.height,
                                  child: RepaintBoundary(
                                    child: Container(
                                      decoration: BoxDecoration(
                                        color: darkPaper
                                            ? const Color(0xFF141414)
                                            : Colors.white,
                                        boxShadow: <BoxShadow>[
                                          BoxShadow(
                                            color: Colors.black
                                                .withValues(alpha: 0.10),
                                            blurRadius: 12,
                                            offset: const Offset(0, 4),
                                          ),
                                        ],
                                      ),
                                      child: Stack(
                                        children: <Widget>[
                                          if (_rasterCache[
                                                  slice.globalPageIndex] !=
                                              null)
                                            Positioned.fill(
                                              child: darkPaper
                                                  ? ColorFiltered(
                                                      colorFilter:
                                                          const ColorFilter
                                                              .matrix(
                                                        _kDarkPrintoutMatrix,
                                                      ),
                                                      child: RawImage(
                                                        image: _rasterCache[slice
                                                            .globalPageIndex],
                                                        fit: BoxFit.fill,
                                                      ),
                                                    )
                                                  : RawImage(
                                                      image: _rasterCache[slice
                                                          .globalPageIndex],
                                                      fit: BoxFit.fill,
                                                    ),
                                            )
                                          else
                                            const Center(
                                              child: SizedBox(
                                                width: 22,
                                                height: 22,
                                                child:
                                                    CircularProgressIndicator(
                                                  strokeWidth: 2,
                                                ),
                                              ),
                                            ),
                                          if (widget.showPerSlicePageBadge)
                                            Positioned(
                                              right: 10,
                                              top: 10,
                                              child: Container(
                                                padding:
                                                    const EdgeInsets.symmetric(
                                                  horizontal: 8,
                                                  vertical: 3,
                                                ),
                                                decoration: BoxDecoration(
                                                  color:
                                                      const Color(0xCC1B0A18),
                                                  borderRadius:
                                                      BorderRadius.circular(
                                                          999),
                                                ),
                                                child: Text(
                                                  'Page ${slice.globalPageIndex + 1} / ${_slices.length}',
                                                  style: const TextStyle(
                                                    color: Colors.white,
                                                    fontSize: 10,
                                                    fontWeight: FontWeight.w600,
                                                  ),
                                                ),
                                              ),
                                            ),
                                        ],
                                      ),
                                    ),
                                  ),
                                ),

                                // Ink layer spanning printout + left/right/extended margins
                                Positioned(
                                  left: slice.rowRect.left,
                                  top: slice.rowRect.top,
                                  width: slice.rowRect.width,
                                  height: slice.rowRect.height,
                                  child: RepaintBoundary(
                                    child: Stack(
                                      children: <Widget>[
                                        CustomPaint(
                                          size: slice.rowRect.size,
                                          painter: CommittedInkPainter(
                                            ink: widget.inkDoc,
                                            pageIndex: slice.globalPageIndex,
                                            revision: widget.inkDoc.revision,
                                            selectedStrokeIds:
                                                _selectedStrokeIds,
                                            darkPaper: darkPaper,
                                            coordinateSize:
                                                _normRefSizeForSlice(slice),
                                          ),
                                        ),
                                        CustomPaint(
                                          size: slice.rowRect.size,
                                          painter: ActiveInkPainter(
                                            ink: widget.inkDoc,
                                            pageIndex: slice.globalPageIndex,
                                            darkPaper: darkPaper,
                                            coordinateSize:
                                                _normRefSizeForSlice(slice),
                                          ),
                                        ),
                                      ],
                                    ),
                                  ),
                                ),
                              ],

                            // Pictures (website z-[5], below shapes)
                            PageImagesLayer(
                              images: pageExtraList(
                                widget.page.webExtra,
                                'images',
                              ),
                              loadBlob: widget.onLoadAssetBlob,
                            ),

                            // Interactive Vector Shapes layer
                            VectorShapeLayer(
                              shapes: widget.vectorShapes,
                              selectedId: _effectiveSelectedVectorId,
                              lassoSelectedIds: _selectedVectorShapeIds,
                              inkToolActive: inkToolActive,
                              darkPaper: darkPaper,
                              tokens: widget.tokens,
                              previewRect:
                                  _shapeStart != null && _shapeCurrent != null
                                      ? Rect.fromPoints(
                                          _shapeStart!, _shapeCurrent!)
                                      : null,
                              previewKind: widget.activeVectorShapeKind,
                              previewColor:
                                  hexToColor(widget.settings.penColorHex),
                              onSelect: _setSelectedVectorId,
                              onUpdate: (updated) {
                                widget.onVectorShapesChanged(<VectorShapeItem>[
                                  for (final s in widget.vectorShapes)
                                    if (s.id == updated.id) updated else s,
                                ]);
                              },
                              onDelete: (id) {
                                _setSelectedVectorId(null);
                                widget.onVectorShapesChanged(
                                  widget.vectorShapes
                                      .where((s) => s.id != id)
                                      .toList(),
                                );
                              },
                            ),

                            // Blank Accounting Templates layer (stylus passes through to ink!)
                            AccountingShapeLayer(
                              shapes: widget.accountingShapes,
                              inkToolActive: inkToolActive,
                              selectedId: _effectiveSelectedAccountingId,
                              lassoSelectedIds: _selectedAccountingShapeIds,
                              darkPaper: darkPaper,
                              tokens: widget.tokens,
                              accentColor: widget.tokens.accent,
                              onSelect: _setSelectedAccountingId,
                              onUpdate: (updated) {
                                final next = <AccountingShapeItem>[
                                  for (final s in widget.accountingShapes)
                                    if (s.id == updated.id) updated else s,
                                ];
                                widget.onAccountingShapesChanged(next);
                              },
                              onDuplicate: (src) {
                                final dup = AccountingShapeItem(
                                  id: LassoSelectionActions.newId(
                                    'acc',
                                    widget.accountingShapes
                                        .map((s) => s.id)
                                        .toSet(),
                                  ),
                                  kind: src.kind,
                                  x: src.x + 28,
                                  y: src.y + 28,
                                  width: src.width,
                                  height: src.height,
                                  title: src.title,
                                  isHandwrittenTitle: src.isHandwrittenTitle,
                                  drRows: src.drRows,
                                  crRows: src.crRows,
                                  statementRows: src.statementRows,
                                  showTitle: src.showTitle,
                                  titleInputMode: src.titleInputMode,
                                  currencySymbol: src.currencySymbol,
                                  showDateCol: src.showDateCol,
                                  showDetailsCol: src.showDetailsCol,
                                  showAmountCol: src.showAmountCol,
                                  showTotals: src.showTotals,
                                  showBalanceLines: src.showBalanceLines,
                                  balanceLabel: src.balanceLabel,
                                  autoComputeTotals: src.autoComputeTotals,
                                );
                                widget.onAccountingShapesChanged(
                                  <AccountingShapeItem>[
                                    ...widget.accountingShapes,
                                    dup,
                                  ],
                                );
                                _setSelectedAccountingId(dup.id);
                              },
                              onDelete: (id) {
                                final next = widget.accountingShapes
                                    .where((s) => s.id != id)
                                    .toList();
                                _setSelectedAccountingId(null);
                                widget.onAccountingShapesChanged(next);
                              },
                            ),

                            // Text Boxes layer
                            TextBoxLayer(
                              tokens: widget.tokens,
                              textBoxes: widget.textBoxes,
                              activeId: widget.activeTextBoxId,
                              textModeActive:
                                  widget.activeTool == InkTool.text,
                              inkToolActive: inkToolActive,
                              selectedIds: _selectedTextBoxIds,
                              darkPaper: darkPaper,
                              onSelect: widget.onActiveTextBoxChanged,
                              onChanged: (updated) {
                                final next = <TextBoxItem>[
                                  for (final tb in widget.textBoxes)
                                    if (tb.id == updated.id) updated else tb,
                                ];
                                widget.onTextBoxesChanged(next);
                              },
                              onDelete: (id) {
                                final next = widget.textBoxes
                                    .where((tb) => tb.id != id)
                                    .toList();
                                widget.onTextBoxesChanged(next);
                              },
                            ),

                            // Editable tables + tag pins (website z-30)
                            PageTablesTagsLayer(
                              tables: pageExtraList(
                                widget.page.webExtra,
                                'tables',
                              ),
                              tags: pageExtraList(widget.page.webExtra, 'tags'),
                              darkPaper: darkPaper,
                              tokens: widget.tokens,
                              onTablesChanged: (next) =>
                                  widget.onPageExtraChanged?.call('tables', next),
                              onTagsChanged: (next) =>
                                  widget.onPageExtraChanged?.call('tags', next),
                            ),

                            // Search highlights layer
                            if (widget.searchHighlights.isNotEmpty)
                              Positioned.fill(
                                child: IgnorePointer(
                                  child: CustomPaint(
                                    painter: _SearchHighlightPainter(
                                      highlights: widget.searchHighlights,
                                      activeIndex:
                                          widget.activeSearchHighlightIndex,
                                      darkPaper: darkPaper,
                                    ),
                                  ),
                                ),
                              ),

                            // Unified accent dashed Lasso selection transform box
                            if (selectionBoxWorld != null)
                              _LassoSelectionBox(
                                tokens: widget.tokens,
                                bounds: selectionBoxWorld,
                                onTranslate: _translateLassoSelection,
                                onScaleCorner: _scaleLassoSelection,
                                onRotateDelta: _rotateLassoSelection,
                              ),

                            // Active Lasso polygon overlay
                            if (_lassoPoints.length >= 2)
                              Positioned.fill(
                                child: CustomPaint(
                                  painter: _LassoOverlayPainter(
                                    points: _lassoPoints,
                                    slices: _slices,
                                    activePageIndex:
                                        _activeStylusPageIndex ?? 0,
                                    worldWidth: _worldWidth,
                                    worldHeight: _worldHeight,
                                    normSizeForSlice: _normRefSizeForSlice,
                                    isRectMode: widget.settings.lassoMode ==
                                        LassoMode.rect,
                                    color: widget.tokens.accent,
                                  ),
                                ),
                              ),
                          ],
                        ),
                      ),
                    ),
                  ),
                ),
              ),

              // Pencil / Mouse hover cursor preview
              ValueListenableBuilder<HoverCursorState?>(
                valueListenable: _hoverCursorNotifier,
                builder: (context, cursor, _) {
                  if (cursor == null) return const SizedBox.shrink();
                  return Positioned(
                    left: cursor.localPos.dx - cursor.diameter / 2,
                    top: cursor.localPos.dy - cursor.diameter / 2,
                    width: cursor.diameter,
                    height: cursor.diameter,
                    child: IgnorePointer(
                      child: Container(
                        decoration: BoxDecoration(
                          shape: BoxShape.circle,
                          color: cursor.isRing
                              ? cursor.color.withValues(alpha: 0.14)
                              : cursor.color.withValues(alpha: cursor.opacity),
                          border: cursor.isRing
                              ? Border.all(
                                  color: cursor.color
                                      .withValues(alpha: cursor.opacity),
                                  width: 1.5,
                                )
                              : null,
                        ),
                      ),
                    ),
                  );
                },
              ),

              // Active Eraser ring (ONLY while dragging; disappears immediately on lift)
              if (_lastEraserLocal != null &&
                  widget.activeTool == InkTool.eraser)
                Positioned(
                  left: _lastEraserLocal!.dx -
                      widget.settings.eraserThickness / 2,
                  top: _lastEraserLocal!.dy -
                      widget.settings.eraserThickness / 2,
                  width: widget.settings.eraserThickness,
                  height: widget.settings.eraserThickness,
                  child: IgnorePointer(
                    child: Container(
                      decoration: BoxDecoration(
                        shape: BoxShape.circle,
                        border: Border.all(
                          color: widget.tokens.accent,
                          width: 1.5,
                        ),
                        color: widget.tokens.accent.withValues(alpha: 0.16),
                      ),
                    ),
                  ),
                ),

              // Lasso selection action bar
              if (showSelectionBar)
                Positioned(
                  top: 86,
                  left: 0,
                  right: 0,
                  child: Center(
                    child: FittedBox(
                      fit: BoxFit.scaleDown,
                      // Glass capsule with circular actions.
                      child: GlassSurface(
                        key: _selectionBarKey,
                        tokens: widget.tokens,
                        strong: true,
                        radius: GlassMetrics.capsuleRadius,
                        padding: const EdgeInsets.symmetric(
                          horizontal: 6,
                          vertical: 3,
                        ),
                        child: Material(
                          type: MaterialType.transparency,
                          child: Row(
                            mainAxisSize: MainAxisSize.min,
                            children: <Widget>[
                              Container(
                                height: 28,
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 10,
                                ),
                                alignment: Alignment.center,
                                decoration: BoxDecoration(
                                  color: widget.tokens.accentSoft,
                                  borderRadius: BorderRadius.circular(
                                    GlassMetrics.capsuleRadius,
                                  ),
                                ),
                                child: Text(
                                  '${_selectedStrokeIds.length + _selectedTextBoxIds.length + _selectedVectorShapeIds.length + _selectedAccountingShapeIds.length} selected',
                                  style: TextStyle(
                                    color: widget.tokens.accent,
                                    fontSize: 12.5,
                                    fontWeight: FontWeight.w700,
                                  ),
                                ),
                              ),
                              _selectionBarDivider(),
                              for (final hex in kCuratedInkSwatches)
                                _selectionSwatch(hex),
                              _selectionBarDivider(),
                              GlassOrb(
                                tokens: widget.tokens,
                                tooltip: 'Duplicate selection',
                                icon: Icons.add,
                                size: GlassMetrics.orbSmall,
                                variant: GlassOrbVariant.plain,
                                onPressed: _duplicateSelected,
                              ),
                              GlassOrb(
                                tokens: widget.tokens,
                                tooltip: 'Copy selection',
                                icon: Icons.content_copy,
                                size: GlassMetrics.orbSmall,
                                iconSize: 15,
                                variant: GlassOrbVariant.plain,
                                badgeCount: _lassoClipboard.itemCount,
                                onPressed: _copySelected,
                              ),
                              GlassOrb(
                                tokens: widget.tokens,
                                tooltip: _lassoClipboard.isEmpty
                                    ? 'Paste (copy something first)'
                                    : 'Paste copied content',
                                icon: Icons.content_paste,
                                size: GlassMetrics.orbSmall,
                                iconSize: 15,
                                variant: GlassOrbVariant.plain,
                                onPressed: _lassoClipboard.isEmpty
                                    ? null
                                    : _pasteClipboard,
                              ),
                              GlassOrb(
                                tokens: widget.tokens,
                                tooltip: 'Delete selected',
                                icon: Icons.delete_outline,
                                size: GlassMetrics.orbSmall,
                                variant: GlassOrbVariant.plain,
                                iconColor: widget.tokens.error,
                                onPressed: _deleteSelected,
                              ),
                              _selectionBarDivider(),
                              _selectionTextAction(
                                label: 'Tidy',
                                tooltip: 'Tidy selected handwriting',
                                onTap: _tidySelected,
                              ),
                              _selectionTextAction(
                                label: '→ Text',
                                tooltip: 'Add text box (no OCR; type manually)',
                                onTap: () => _promoteSelected(isMath: false),
                              ),
                              _selectionTextAction(
                                label: '→ Math',
                                tooltip:
                                    'Add outlined math box (no OCR; type manually)',
                                onTap: () => _promoteSelected(isMath: true),
                              ),
                              const SizedBox(width: 4),
                              _selectionTextAction(
                                label: 'Done',
                                tooltip: 'Clear selection',
                                onTap: _clearSelection,
                                emphasized: true,
                              ),
                            ],
                          ),
                        ),
                      ),
                    ),
                  ),
                ),

              // Website "Paste N item(s) here" pill: copied lasso content
              // stays pasteable after the selection is cleared.
              if (!_hasSelection &&
                  !_lassoClipboard.isEmpty &&
                  widget.showInlineLassoActionBar &&
                  widget.activeTool == InkTool.lasso)
                Positioned(
                  top: 86,
                  left: 0,
                  right: 0,
                  child: Center(
                    child: GlassCapsule(
                      key: const ValueKey<String>('lasso-paste-pill'),
                      tokens: widget.tokens,
                      label: 'Paste ${_lassoClipboard.itemCount} '
                          '${_lassoClipboard.itemCount == 1 ? 'item' : 'items'} here',
                      icon: Icons.content_paste,
                      variant: GlassCapsuleVariant.primary,
                      height: 36,
                      fontSize: 12.5,
                      onPressed: _pasteClipboard,
                    ),
                  ),
                ),

              // Thin iPhone-style vertical scrollbar indicator
              Positioned(
                right: 4,
                top: 76,
                bottom: 92,
                child: _ThinVerticalScrollbar(
                  worldHeight: _worldHeight,
                  scale: _transform.scale,
                  ty: _transform.offset.dy,
                ),
              ),
            ],
          ),
        ),
        );

        if (widget.showCanvasDotBackdrop) {
          canvasStage = SizedBox.expand(
            child: SlopCanvasBackground(
              tokens: widget.tokens,
              child: canvasStage,
            ),
          );
        }

        return MouseRegion(
          onExit: (_) => _hoverCursorNotifier.value = null,
          child: Listener(
            behavior: HitTestBehavior.opaque,
            onPointerDown: _onPointerDown,
            onPointerMove: _onPointerMove,
            onPointerUp: _onPointerUpOrCancel,
            onPointerCancel: _onPointerUpOrCancel,
            onPointerHover: _onPointerHover,
            onPointerSignal: _onPointerSignal,
            onPointerPanZoomStart: _onPointerPanZoomStart,
            onPointerPanZoomUpdate: _onPointerPanZoomUpdate,
            onPointerPanZoomEnd: _onPointerPanZoomEnd,
            child: RepaintBoundary(
              key: _repaintKey,
              child: canvasStage,
            ),
          ),
        );
      },
    );
  }

  void _tidySelected() {
    if (_selectedStrokeIds.isEmpty) return;
    final pageIdx = _targetPageIndex();
    final pageStrokes = widget.inkDoc.strokesForPage(pageIdx);
    final tidied = LassoSelectionActions.tidyStrokes(
      strokes: pageStrokes,
      selectedIds: _selectedStrokeIds,
      scale: _transform.scale,
    );
    widget.inkDoc.replacePageStrokes(pageIdx, tidied);
    widget.onInkCommitted();
  }

  void _clearSelection() {
    if (!_hasSelection && _selectedPageIndex == null) return;
    setState(() {
      _selectedStrokeIds = <String>{};
      _selectedTextBoxIds = <String>{};
      _selectedVectorShapeIds = <String>{};
      _selectedAccountingShapeIds = <String>{};
      _selectedPageIndex = null;
    });
    _notifyLassoSelection();
  }

  void _recolorSelected(String hex) {
    final pageIdx = _targetPageIndex();
    final colorArgb = _parseArgb(hex);
    final pageStrokes = widget.inkDoc.strokesForPage(pageIdx);
    if (pageStrokes.any(
      (s) => _selectedStrokeIds.contains(s.id) && s.colorArgb != colorArgb,
    )) {
      widget.inkDoc.replacePageStrokes(
        pageIdx,
        LassoSelectionActions.recolorStrokes(
          strokes: pageStrokes,
          selectedIds: _selectedStrokeIds,
          colorArgb: colorArgb,
        ),
      );
      widget.onInkCommitted();
    }

    final normalizedHex = hex.toUpperCase();
    if (widget.textBoxes.any(
      (t) =>
          _selectedTextBoxIds.contains(t.id) &&
          t.colorHex.toUpperCase() != normalizedHex,
    )) {
      widget.onTextBoxesChanged(
        LassoSelectionActions.recolorTextBoxes(
          textBoxes: widget.textBoxes,
          selectedIds: _selectedTextBoxIds,
          colorHex: normalizedHex,
        ),
      );
    }
    if (widget.vectorShapes.any(
      (v) =>
          _selectedVectorShapeIds.contains(v.id) &&
          v.strokeColorHex.toUpperCase() != normalizedHex,
    )) {
      widget.onVectorShapesChanged(<VectorShapeItem>[
        for (final vs in widget.vectorShapes)
          _selectedVectorShapeIds.contains(vs.id)
              ? vs.copyWith(strokeColorHex: normalizedHex)
              : vs,
      ]);
    }
  }

  void _applyClipboard(LassoClipboard clipboard, int pageIdx, Offset offset) {
    final result = LassoSelectionActions.clone(
      clipboard: clipboard,
      targetPageIndex: pageIdx,
      worldOffset: offset,
      pageSize: _pageSizeFor(pageIdx),
      existingStrokeIds: _allStrokeIds(),
      existingTextBoxIds: widget.textBoxes.map((t) => t.id).toSet(),
      existingVectorShapeIds: widget.vectorShapes.map((v) => v.id).toSet(),
      existingAccountingShapeIds:
          widget.accountingShapes.map((a) => a.id).toSet(),
    );

    final nextTextBoxes = result.textBoxes.isEmpty
        ? widget.textBoxes
        : <TextBoxItem>[...widget.textBoxes, ...result.textBoxes];
    final nextVectors = result.vectorShapes.isEmpty
        ? widget.vectorShapes
        : <VectorShapeItem>[...widget.vectorShapes, ...result.vectorShapes];
    final nextAccs = result.accountingShapes.isEmpty
        ? widget.accountingShapes
        : <AccountingShapeItem>[
            ...widget.accountingShapes,
            ...result.accountingShapes,
          ];

    if (result.strokes.isNotEmpty) {
      widget.inkDoc.replacePageStrokes(
        pageIdx,
        <InkStroke>[
          ...widget.inkDoc.strokesForPage(pageIdx),
          ...result.strokes,
        ],
      );
      widget.onInkCommitted();
    }
    if (result.textBoxes.isNotEmpty) {
      widget.onTextBoxesChanged(nextTextBoxes);
    }
    if (result.vectorShapes.isNotEmpty) {
      widget.onVectorShapesChanged(nextVectors);
    }
    if (result.accountingShapes.isNotEmpty) {
      widget.onAccountingShapesChanged(nextAccs);
    }
    setState(() {
      _selectedStrokeIds = result.strokeIds;
      _selectedTextBoxIds = result.textBoxIds;
      _selectedVectorShapeIds = result.vectorShapeIds;
      _selectedAccountingShapeIds = result.accountingShapeIds;
      _selectedPageIndex = _hasSelection ? pageIdx : null;
    });
    _notifyLassoSelection(
      textBoxesOverride: nextTextBoxes,
      vectorShapesOverride: nextVectors,
      accountingShapesOverride: nextAccs,
    );
  }

  void _duplicateSelected() {
    final pageIdx = _targetPageIndex();
    final snapshot = _copySelection(pageIdx);
    if (snapshot.isEmpty) return;
    _pasteSequence = 0;
    _applyClipboard(snapshot, pageIdx, const Offset(28, 28));
  }

  void _copySelected() {
    final pageIdx = _targetPageIndex();
    final snapshot = _copySelection(pageIdx);
    if (snapshot.isEmpty) return;
    setState(() {
      _lassoClipboard = snapshot;
      _pasteSequence = 0;
    });
  }

  void _pasteClipboard() {
    if (_lassoClipboard.isEmpty) return;
    _pasteSequence++;
    final step = 24.0 + (_pasteSequence % 4) * 8.0;
    _applyClipboard(_lassoClipboard, _targetPageIndex(), Offset(step, step));
  }

  void _nudgeSelected(Offset deltaWorld) {
    if (!_hasSelection) return;
    if (_selectedStrokeIds.isNotEmpty) {
      // Checkpoint first so the nudge is one undo step, as on the website.
      final pageIdx = _targetPageIndex();
      widget.inkDoc.replacePageStrokes(
        pageIdx,
        widget.inkDoc.strokesForPage(pageIdx),
      );
    }
    _translateLassoSelection(deltaWorld);
    setState(() {});
  }

  /// No native OCR is bundled in this build: ink-only selections get a manual
  /// entry placeholder, while selected text is carried into the new box.
  void _promoteSelected({required bool isMath}) {
    final pageIdx = _targetPageIndex();
    final selectedStrokes = widget.inkDoc
        .strokesForPage(pageIdx)
        .where((s) => _selectedStrokeIds.contains(s.id))
        .toList();
    final selectedTexts = widget.textBoxes
        .where((t) => _selectedTextBoxIds.contains(t.id))
        .toList();
    if (selectedStrokes.isEmpty && selectedTexts.isEmpty) return;

    final fallbackBox = context.findRenderObject() as RenderBox?;
    final centerWorld = fallbackBox == null
        ? const Offset(400, 400)
        : _transform.screenToDoc(
            Offset(fallbackBox.size.width / 2, fallbackBox.size.height / 2),
          );
    final bounds =
        LassoSelectionActions.selectionBounds(
          strokes: selectedStrokes,
          textBoxes: selectedTexts,
          pageSize: _pageSizeFor(pageIdx),
        ) ??
        Rect.fromLTWH(centerWorld.dx - 120, centerWorld.dy - 22, 240, 44);

    final usedTextIds = widget.textBoxes.map((t) => t.id).toSet();
    final usedShapeIds = widget.vectorShapes.map((s) => s.id).toSet();
    final result = LassoSelectionActions.promote(
      selectedTextBoxes: selectedTexts,
      bounds: bounds,
      fallbackColorHex: widget.settings.penColorHex,
      isMath: isMath,
      textBoxId: LassoSelectionActions.newId('tb', usedTextIds),
      outlineId: LassoSelectionActions.newId('vs', usedShapeIds),
    );

    widget.onTextBoxesChanged(
      <TextBoxItem>[
        ...widget.textBoxes.where(
          (t) => !result.consumedTextBoxIds.contains(t.id),
        ),
        result.textBox,
      ],
    );
    if (result.outline != null) {
      widget.onVectorShapesChanged(
        <VectorShapeItem>[...widget.vectorShapes, result.outline!],
      );
    }
    if (widget.activeTextBoxId != null &&
        result.consumedTextBoxIds.contains(widget.activeTextBoxId)) {
      widget.onActiveTextBoxChanged(null);
    }
    _clearSelection();
  }

  void _deleteSelected() {
    final pageIdx = _targetPageIndex();
    if (_selectedStrokeIds.isNotEmpty) {
      final remaining = widget.inkDoc
          .strokesForPage(pageIdx)
          .where((s) => !_selectedStrokeIds.contains(s.id))
          .toList();
      widget.inkDoc.replacePageStrokes(pageIdx, remaining);
      widget.onInkCommitted();
    }
    if (_selectedTextBoxIds.isNotEmpty) {
      widget.onTextBoxesChanged(
        widget.textBoxes
            .where((t) => !_selectedTextBoxIds.contains(t.id))
            .toList(),
      );
      if (widget.activeTextBoxId != null &&
          _selectedTextBoxIds.contains(widget.activeTextBoxId)) {
        widget.onActiveTextBoxChanged(null);
      }
    }
    if (_selectedVectorShapeIds.isNotEmpty) {
      widget.onVectorShapesChanged(
        widget.vectorShapes
            .where((v) => !_selectedVectorShapeIds.contains(v.id))
            .toList(),
      );
    }
    if (_selectedAccountingShapeIds.isNotEmpty) {
      widget.onAccountingShapesChanged(
        widget.accountingShapes
            .where((a) => !_selectedAccountingShapeIds.contains(a.id))
            .toList(),
      );
    }
    _clearSelection();
  }

  int _parseArgb(String hex) {
    var clean = hex.trim().replaceAll('#', '');
    if (clean.length == 6) clean = 'FF$clean';
    return int.tryParse(clean, radix: 16) ?? 0xF0141413;
  }
}

class _PaperRulingPainter extends CustomPainter {
  _PaperRulingPainter({required this.template, required this.darkPaper});
  final PaperTemplate template;
  final bool darkPaper;

  @override
  void paint(Canvas canvas, Size size) {
    if (template == PaperTemplate.blank) return;
    final lineColor = darkPaper
        ? const Color.fromRGBO(245, 243, 238, 0.08)
        : const Color.fromRGBO(28, 27, 25, 0.085);
    final p = Paint()
      ..color = lineColor
      ..strokeWidth = 1.0;

    if (template == PaperTemplate.lined) {
      for (double y = 76.0; y < size.height; y += 28.0) {
        canvas.drawLine(Offset(0, y), Offset(size.width, y), p);
      }
      final marginPaint = Paint()
        ..color = darkPaper
            ? const Color.fromRGBO(224, 130, 98, 0.24)
            : const Color.fromRGBO(217, 119, 87, 0.22)
        ..strokeWidth = 1.2;
      canvas.drawLine(
        const Offset(72.5, 0),
        Offset(72.5, size.height),
        marginPaint,
      );
    } else if (template == PaperTemplate.grid) {
      for (double y = 24.0; y < size.height; y += 24.0) {
        canvas.drawLine(Offset(0, y), Offset(size.width, y), p);
      }
      for (double x = 24.0; x < size.width; x += 24.0) {
        canvas.drawLine(Offset(x, 0), Offset(x, size.height), p);
      }
    } else if (template == PaperTemplate.dotted) {
      final dotPaint = Paint()
        ..color = darkPaper
            ? const Color.fromRGBO(245, 243, 238, 0.20)
            : const Color.fromRGBO(28, 27, 25, 0.20);
      for (double y = 24.0; y < size.height; y += 24.0) {
        for (double x = 24.0; x < size.width - 16.0; x += 24.0) {
          canvas.drawCircle(Offset(x, y), 1.15, dotPaint);
        }
      }
    }
  }

  @override
  bool shouldRepaint(covariant _PaperRulingPainter oldDelegate) =>
      oldDelegate.template != template || oldDelegate.darkPaper != darkPaper;
}

class _PrintoutExtensionPainter extends CustomPainter {
  const _PrintoutExtensionPainter({
    required this.pageRect,
    required this.darkPaper,
  });

  final Rect pageRect;
  final bool darkPaper;

  @override
  void paint(Canvas canvas, Size size) {
    final bg = darkPaper
        ? const Color.fromRGBO(255, 255, 255, 0.03)
        : const Color.fromRGBO(20, 20, 19, 0.025);
    canvas.drawRRect(
      RRect.fromRectAndRadius(Offset.zero & size, const Radius.circular(8)),
      Paint()..color = bg,
    );
    final div = Paint()
      ..color = darkPaper
          ? const Color.fromRGBO(245, 243, 238, 0.16)
          : const Color.fromRGBO(20, 20, 19, 0.14)
      ..strokeWidth = 1.0;
    // Dashed divider along printout right & bottom edge
    for (double y = pageRect.top; y < pageRect.bottom; y += 10) {
      canvas.drawLine(
        Offset(pageRect.right, y),
        Offset(pageRect.right, math.min(pageRect.bottom, y + 5)),
        div,
      );
    }
    for (double x = pageRect.left; x < pageRect.right; x += 10) {
      canvas.drawLine(
        Offset(x, pageRect.bottom),
        Offset(math.min(pageRect.right, x + 5), pageRect.bottom),
        div,
      );
    }
  }

  @override
  bool shouldRepaint(covariant _PrintoutExtensionPainter oldDelegate) =>
      oldDelegate.pageRect != pageRect || oldDelegate.darkPaper != darkPaper;
}

class _LassoSelectionBox extends StatefulWidget {
  const _LassoSelectionBox({
    required this.tokens,
    required this.bounds,
    required this.onTranslate,
    required this.onScaleCorner,
    required this.onRotateDelta,
  });

  final SlopTokens tokens;
  final Rect bounds;
  final ValueChanged<Offset> onTranslate;
  final void Function(String corner, Offset deltaWorld) onScaleCorner;
  final ValueChanged<double> onRotateDelta;

  @override
  State<_LassoSelectionBox> createState() => _LassoSelectionBoxState();
}

class _LassoSelectionBoxState extends State<_LassoSelectionBox> {
  double? _lastAngle;

  @override
  Widget build(BuildContext context) {
    final b = widget.bounds;
    final tokens = widget.tokens;
    final accent = tokens.accent;
    return Positioned(
      left: b.left - 10,
      top: b.top - 34,
      width: b.width + 20,
      height: b.height + 44,
      child: Stack(
        children: <Widget>[
          Positioned(
            left: 10,
            top: 34,
            width: b.width,
            height: b.height,
            child: GestureDetector(
              onPanUpdate: (d) => widget.onTranslate(d.delta),
              child: CustomPaint(
                size: b.size,
                painter: _DashedRoundedBoxPainter(color: accent),
              ),
            ),
          ),
          // Top rotation handle
          Positioned(
            left: 10 + b.width / 2 - 12,
            top: 2,
            child: GestureDetector(
              onPanStart: (d) {
                final box = context.findRenderObject() as RenderBox?;
                if (box == null) return;
                final center = box.localToGlobal(
                  Offset(10 + b.width / 2, 34 + b.height / 2),
                );
                final v = d.globalPosition - center;
                _lastAngle = math.atan2(v.dy, v.dx);
              },
              onPanUpdate: (d) {
                final box = context.findRenderObject() as RenderBox?;
                if (box == null) return;
                final center = box.localToGlobal(
                  Offset(10 + b.width / 2, 34 + b.height / 2),
                );
                final v = d.globalPosition - center;
                final next = math.atan2(v.dy, v.dx);
                if (_lastAngle != null) {
                  widget.onRotateDelta(next - _lastAngle!);
                }
                _lastAngle = next;
              },
              onPanEnd: (_) => _lastAngle = null,
              child: Tooltip(
                message: 'Rotate selection',
                child: MouseRegion(
                  cursor: SystemMouseCursors.grab,
                  child: Container(
                    width: 24,
                    height: 24,
                    decoration: BoxDecoration(
                      color: accent,
                      shape: BoxShape.circle,
                      border: Border.all(color: tokens.paper, width: 2),
                      boxShadow: <BoxShadow>[
                        BoxShadow(
                          color: tokens.glassShadowColor,
                          blurRadius: 10,
                          spreadRadius: -1,
                          offset: const Offset(0, 3),
                        ),
                      ],
                    ),
                    child: Icon(
                      Icons.rotate_right,
                      size: 14,
                      color: tokens.accentFg,
                    ),
                  ),
                ),
              ),
            ),
          ),
          _handle('nw', 2, 26),
          _handle('ne', 10 + b.width - 8, 26),
          _handle('sw', 2, 34 + b.height - 8),
          _handle('se', 10 + b.width - 8, 34 + b.height - 8),
        ],
      ),
    );
  }

  Widget _handle(String corner, double left, double top) {
    return Positioned(
      left: left,
      top: top,
      child: GestureDetector(
        onPanUpdate: (d) => widget.onScaleCorner(corner, d.delta),
        // Circular paper knob with an ink-blue ring. Tests find these by
        // `Container` + white circle + 16px width, so keep that structure.
        child: MouseRegion(
          cursor: SystemMouseCursors.precise,
          child: Container(
            width: 16,
            height: 16,
            decoration: BoxDecoration(
              color: Colors.white,
              shape: BoxShape.circle,
              border: Border.all(color: widget.tokens.accent, width: 2),
              boxShadow: <BoxShadow>[
                BoxShadow(
                  color: widget.tokens.glassShadowColor,
                  blurRadius: 6,
                  offset: const Offset(0, 2),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _DashedRoundedBoxPainter extends CustomPainter {
  const _DashedRoundedBoxPainter({required this.color});
  final Color color;

  @override
  void paint(Canvas canvas, Size size) {
    final rr = RRect.fromRectAndRadius(
      Offset.zero & size,
      const Radius.circular(16),
    );
    canvas.drawRRect(
      rr,
      Paint()
        ..color = color.withValues(alpha: 0.10)
        ..style = PaintingStyle.fill,
    );
    final path = Path()..addRRect(rr);
    final stroke = Paint()
      ..color = color
      ..style = PaintingStyle.stroke
      ..strokeWidth = 2.0;
    for (final metric in path.computeMetrics()) {
      var d = 0.0;
      while (d < metric.length) {
        final end = math.min(metric.length, d + 7.0);
        canvas.drawPath(metric.extractPath(d, end), stroke);
        d += 12.0;
      }
    }
  }

  @override
  bool shouldRepaint(covariant _DashedRoundedBoxPainter oldDelegate) =>
      oldDelegate.color != color;
}

class _LassoOverlayPainter extends CustomPainter {
  _LassoOverlayPainter({
    required this.points,
    required this.slices,
    required this.activePageIndex,
    required this.worldWidth,
    required this.worldHeight,
    required this.normSizeForSlice,
    this.isRectMode = false,
    this.color = const Color(0xFF2747C9),
  });

  final List<Offset> points;
  final List<PlacedPrintoutSlice> slices;
  final int activePageIndex;
  final double worldWidth;
  final double worldHeight;
  final Size Function(PlacedPrintoutSlice) normSizeForSlice;
  final bool isRectMode;
  final Color color;

  @override
  void paint(Canvas canvas, Size size) {
    if (points.length < 2) return;
    Offset toWorld(Offset np) {
      if (slices.isEmpty) {
        return Offset(np.dx * worldWidth, np.dy * worldHeight);
      }
      final s = slices[activePageIndex.clamp(0, slices.length - 1)];
      final ref = normSizeForSlice(s);
      return Offset(
        s.rowRect.left + np.dx * ref.width,
        s.rowRect.top + np.dy * ref.height,
      );
    }

    final orange = color;
    if (isRectMode) {
      final rect = Rect.fromPoints(toWorld(points.first), toWorld(points.last));
      canvas.drawRect(
        rect,
        Paint()
          ..color = orange.withValues(alpha: 0.12)
          ..style = PaintingStyle.fill,
      );
      _drawDashedPath(canvas, Path()..addRect(rect), orange);
      return;
    }

    final path = Path();
    final first = toWorld(points.first);
    path.moveTo(first.dx, first.dy);
    for (final pt in points.skip(1)) {
      final w = toWorld(pt);
      path.lineTo(w.dx, w.dy);
    }
    canvas.drawPath(
      path,
      Paint()
        ..color = orange.withValues(alpha: 0.12)
        ..style = PaintingStyle.fill,
    );
    _drawDashedPath(canvas, path, orange);
  }

  void _drawDashedPath(Canvas canvas, Path path, Color color) {
    final p = Paint()
      ..color = color
      ..style = PaintingStyle.stroke
      ..strokeWidth = 2.0;
    for (final m in path.computeMetrics()) {
      var d = 0.0;
      while (d < m.length) {
        final end = math.min(m.length, d + 6.0);
        canvas.drawPath(m.extractPath(d, end), p);
        d += 10.0;
      }
    }
  }

  @override
  bool shouldRepaint(covariant _LassoOverlayPainter oldDelegate) => true;
}

class _SearchHighlightPainter extends CustomPainter {
  _SearchHighlightPainter({
    required this.highlights,
    required this.activeIndex,
    this.darkPaper = false,
  });

  final List<SearchHighlightRect> highlights;
  final int activeIndex;
  final bool darkPaper;

  @override
  void paint(Canvas canvas, Size size) {
    for (var i = 0; i < highlights.length; i++) {
      final h = highlights[i];
      final isActive = i == activeIndex;
      final rrect = RRect.fromRectAndRadius(h.rect, const Radius.circular(2));
      canvas.drawRRect(
        rrect,
        Paint()
          ..color = darkPaper
              ? const Color.fromRGBO(255, 214, 102, 0.35)
              : const Color.fromRGBO(255, 221, 87, 0.55)
          ..blendMode = darkPaper ? BlendMode.screen : BlendMode.multiply,
      );
      if (isActive) {
        canvas.drawRRect(
          rrect,
          Paint()
            ..color = const Color.fromRGBO(217, 119, 87, 0.95)
            ..style = PaintingStyle.stroke
            ..strokeWidth = 2.0,
        );
      }
    }
  }

  @override
  bool shouldRepaint(covariant _SearchHighlightPainter oldDelegate) =>
      oldDelegate.highlights != highlights ||
      oldDelegate.activeIndex != activeIndex ||
      oldDelegate.darkPaper != darkPaper;
}

class _ThinVerticalScrollbar extends StatelessWidget {
  const _ThinVerticalScrollbar({
    required this.worldHeight,
    required this.scale,
    required this.ty,
  });

  final double worldHeight;
  final double scale;
  final double ty;

  @override
  Widget build(BuildContext context) {
    return LayoutBuilder(
      builder: (context, constraints) {
        final trackH = constraints.maxHeight;
        if (!trackH.isFinite || trackH <= 0) {
          return const SizedBox(width: 4);
        }
        final contentH = math.max(1.0, worldHeight * scale);
        final thumbFraction = (trackH / contentH).clamp(0.06, 1.0);
        final thumbH = math.min(trackH, math.max(24.0, trackH * thumbFraction));
        final scrollFrac = (-ty / math.max(1.0, contentH - trackH)).clamp(0.0, 1.0);
        final top = (trackH - thumbH) * scrollFrac;

        return SizedBox(
          width: 4,
          child: Stack(
            children: <Widget>[
              Positioned(
                top: top,
                left: 0,
                right: 0,
                height: thumbH,
                child: Container(
                  decoration: BoxDecoration(
                    color: Colors.black.withValues(alpha: 0.28),
                    borderRadius: BorderRadius.circular(999),
                  ),
                ),
              ),
            ],
          ),
        );
      },
    );
  }
}
