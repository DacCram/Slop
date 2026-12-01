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
import '../theme/slop_theme.dart' show SlopTokens, hexToColor, kInkSwatches;
import 'accounting_shape_layer.dart';
import 'canvas_ruler.dart';
import 'ink_painter.dart';
import 'liquid_glass.dart';
import 'text_box_layer.dart';

const double kPrintoutLeftGutter = 220.0;
const double kPrintoutRightSpace = 720.0;
const double kPrintoutPageGap = 28.0;
const double kBlankCanvasWidth = 1480.0;
const double kBlankCanvasHeight = 2200.0;

/// Local (in-memory) clipboard captured by the lasso action bar.
///
/// No OS clipboard plugin is used: strokes and text boxes are copied as plain
/// model objects and re-issued with fresh IDs when pasted.
@immutable
class LassoClipboard {
  const LassoClipboard({
    this.strokes = const <InkStroke>[],
    this.textBoxes = const <TextBoxItem>[],
    this.pageIndex = 0,
  });

  static const LassoClipboard empty = LassoClipboard();

  final List<InkStroke> strokes;
  final List<TextBoxItem> textBoxes;
  final int pageIndex;

  bool get isEmpty => strokes.isEmpty && textBoxes.isEmpty;

  int get itemCount => strokes.length + textBoxes.length;
}

typedef LassoCloneResult = ({
  List<InkStroke> strokes,
  List<TextBoxItem> textBoxes,
  Set<String> strokeIds,
  Set<String> textBoxIds,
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
  }) {
    final usedStrokeIds = <String>{
      ...existingStrokeIds,
      for (final stroke in clipboard.strokes) stroke.id,
    };
    final usedTextBoxIds = <String>{
      ...existingTextBoxIds,
      for (final box in clipboard.textBoxes) box.id,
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
        ),
      );
      textBoxIds.add(id);
    }

    return (
      strokes: strokes,
      textBoxes: textBoxes,
      strokeIds: strokeIds,
      textBoxIds: textBoxIds,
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

class ContinuousCanvasController {
  _ContinuousCanvasState? _state;
  final ValueNotifier<double> scaleNotifier = ValueNotifier<double>(0.78);
  final ValueNotifier<int> visiblePageNotifier = ValueNotifier<int>(1);
  final ValueNotifier<bool> inkingFadeNotifier = ValueNotifier<bool>(false);
  final ValueNotifier<StageVisiblePage?> visiblePageInfoNotifier =
      ValueNotifier<StageVisiblePage?>(null);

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
    this.searchHighlights = const <SearchHighlightRect>[],
    this.activeSearchHighlightIndex = -1,
    this.onScrolledDownChanged,
    this.onShapeSnapped,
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
  final List<SearchHighlightRect> searchHighlights;
  final int activeSearchHighlightIndex;
  final ValueChanged<bool>? onScrolledDownChanged;
  final VoidCallback? onShapeSnapped;

  @override
  State<ContinuousCanvas> createState() => _ContinuousCanvasState();
}

class _ContinuousCanvasState extends State<ContinuousCanvas>
    with SingleTickerProviderStateMixin, WidgetsBindingObserver {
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
  int? _selectedPageIndex;
  LassoClipboard _lassoClipboard = LassoClipboard.empty;
  int _pasteSequence = 0;

  // Shape drawing state
  Offset? _shapeStart;
  Offset? _shapeCurrent;

  // Accounting selection
  String? _selectedAccountingId;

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
      _selectedPageIndex = null;
      _lastEraserLocal = null;
      _restoreInitialViewport();
      _rebuildLayout();
      WidgetsBinding.instance.addPostFrameCallback((_) => _scheduleVisibleRenders());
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
        _selectedPageIndex = null;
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
        scale: saved.scale.clamp(0.4, 3.5),
        offset: Offset(saved.tx, saved.ty),
      );
    } else {
      _transform = const ViewportTransform(
        scale: 0.78,
        offset: Offset(28, 76),
      );
    }
    widget.controller.scaleNotifier.value = _transform.scale;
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
        WidgetsBinding.instance.addPostFrameCallback((_) {
          if (mounted) {
            widget.controller.scaleNotifier.value = _transform.scale;
          }
        });
      }
      _updateCurrentVisiblePage();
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
    _zoomToScaleCentered(snapped.clamp(0.4, 3.5));
  }

  void _zoomToScaleCentered(double nextScale) {
    final box = context.findRenderObject() as RenderBox?;
    final focal = box != null && box.hasSize
        ? Offset(box.size.width / 2, box.size.height / 2)
        : const Offset(400, 300);
    _zoomAroundFocal(nextScale.clamp(0.4, 3.5), focal);
    _schedulePinchSettle();
  }

  void _zoomAroundFocal(double nextScale, Offset focal) {
    final clampedScale = nextScale.clamp(0.4, 3.5);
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
    final nextScale = (vw / targetW).clamp(0.45, 2.2);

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
      _selectedStrokeIds.isNotEmpty || _selectedTextBoxIds.isNotEmpty;

  int _maxPageIndex() => _slices.isEmpty ? 0 : _slices.length - 1;

  int _targetPageIndex() {
    final fallback = _currentVisiblePage - 1;
    return (_selectedPageIndex ?? fallback).clamp(0, _maxPageIndex());
  }

  Size _pageSizeFor(int pageIdx) {
    if (_slices.isEmpty) {
      return const Size(kBlankCanvasWidth, kBlankCanvasHeight);
    }
    return _slices[pageIdx.clamp(0, _slices.length - 1)].rowRect.size;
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

  LassoClipboard _copySelection(int pageIdx) {
    return LassoSelectionActions.copy(
      pageStrokes: widget.inkDoc.strokesForPage(pageIdx),
      selectedStrokeIds: _selectedStrokeIds,
      textBoxes: widget.textBoxes,
      selectedTextBoxIds: _selectedTextBoxIds,
      pageIndex: pageIdx,
    );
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
    // Normalize relative to the full rowRect so left & right writing spaces
    // map cleanly without clipping!
    return (
      pageIdx: chosen.globalPageIndex,
      norm: Offset(
        (world.dx - chosen.rowRect.left) / chosen.rowRect.width,
        (world.dy - chosen.rowRect.top) / chosen.rowRect.height,
      ),
      world: world,
    );
  }

  void _onPointerDown(PointerDownEvent e) {
    if (_pointInSelectionBar(e.localPosition)) return;
    widget.onCanvasPointerDown?.call();
    _momentumCtrl.stop();
    _hoverCursorNotifier.value = null;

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
        final normRadius = widget.settings.eraserThickness / _worldWidth;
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
        worldPt = InkEngine.snapPointToRuler(
          point: worldPt,
          rulerCenter: widget.ruler.center,
          angleRad: widget.ruler.angleRad,
        );
      }
      final normPt = _slices.isEmpty
          ? Offset(worldPt.dx / _worldWidth, worldPt.dy / _worldHeight)
          : Offset(
              (worldPt.dx - _slices[pos.pageIdx].rowRect.left) /
                  _slices[pos.pageIdx].rowRect.width,
              (worldPt.dy - _slices[pos.pageIdx].rowRect.top) /
                  _slices[pos.pageIdx].rowRect.height,
            );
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
          _worldWidth;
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
        final normRadius = widget.settings.eraserThickness / _worldWidth;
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
        worldPt = InkEngine.snapPointToRuler(
          point: worldPt,
          rulerCenter: widget.ruler.center,
          angleRad: widget.ruler.angleRad,
        );
      }
      final normPt = _slices.isEmpty
          ? Offset(worldPt.dx / _worldWidth, worldPt.dy / _worldHeight)
          : Offset(
              (worldPt.dx - _slices[targetPage].rowRect.left) /
                  _slices[targetPage].rowRect.width,
              (worldPt.dy - _slices[targetPage].rowRect.top) /
                  _slices[targetPage].rowRect.height,
            );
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
        _holdSnapTimer = Timer(const Duration(milliseconds: 420), () {
          final active = widget.inkDoc.activeStroke;
          if (active == null) return;
          final snapped = InkEngine.detectAndSnapShape(
            active,
            lineOnly: tool == InkTool.highlighter,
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
            _inkingClearTimer?.cancel();
            widget.controller.inkingFadeNotifier.value = false;
            widget.onInkCommitted();
            widget.onShapeSnapped?.call();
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
            (_pinchStartScale! * (dist / _pinchStartDistance!)).clamp(0.4, 3.5);
        _zoomAroundFocal(nextScale, focal);
        _schedulePinchSettle();
      }
    }
  }

  void _onPointerUpOrCancel(PointerEvent e) {
    _holdSnapTimer?.cancel();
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
        var polygon = List<Offset>.of(_lassoPoints);
        if (widget.settings.lassoMode == LassoMode.rect &&
            polygon.length >= 2) {
          final a = polygon.first;
          final b = polygon.last;
          polygon = <Offset>[
            Offset(a.dx, a.dy),
            Offset(b.dx, a.dy),
            Offset(b.dx, b.dy),
            Offset(a.dx, b.dy),
          ];
        }
        final strokes = widget.inkDoc.strokesForPage(pageIdx);
        final selStrokes = InkEngine.selectStrokesInPolygon(
          strokes: strokes,
          polygon: polygon,
        );
        final worldPoly = polygon.map((np) {
          if (_slices.isEmpty) {
            return Offset(np.dx * _worldWidth, np.dy * _worldHeight);
          }
          final r = _slices[pageIdx].rowRect;
          return Offset(r.left + np.dx * r.width, r.top + np.dy * r.height);
        }).toList();
        final selText = InkEngine.selectTextBoxesInPolygon(
          textBoxes: widget.textBoxes,
          polygon: worldPoly,
        );
        setState(() {
          _lassoPoints.clear();
          _selectedStrokeIds = selStrokes;
          _selectedTextBoxIds = selText;
          _selectedPageIndex =
              selStrokes.isEmpty && selText.isEmpty ? null : pageIdx;
        });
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
        }
        return;
      }

      final pos = _worldAndNormForLocal(e.localPosition);
      final targetPage = pageIdx;
      var worldPt = pos.world;
      if (widget.ruler.visible) {
        worldPt = InkEngine.snapPointToRuler(
          point: worldPt,
          rulerCenter: widget.ruler.center,
          angleRad: widget.ruler.angleRad,
        );
      }
      final normPt = _slices.isEmpty
          ? Offset(worldPt.dx / _worldWidth, worldPt.dy / _worldHeight)
          : Offset(
              (worldPt.dx - _slices[targetPage].rowRect.left) /
                  _slices[targetPage].rowRect.width,
              (worldPt.dy - _slices[targetPage].rowRect.top) /
                  _slices[targetPage].rowRect.height,
            );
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
            widget.inkDoc.eraseAt(
              pageIndex: raw.pageIndex,
              normalizedPoint: raw.bounds.center,
              radius: math.max(raw.bounds.width, raw.bounds.height) * 0.6,
            );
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
      _pinchStartScale = null;
      _pinchStartDistance = null;
    }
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
            (_transform.scale * (1.0 - e.scrollDelta.dy * 0.002)).clamp(0.4, 3.5);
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
      final nextScale = (_panZoomStartScale! * e.scale).clamp(0.4, 3.5);
      _zoomAroundFocal(nextScale, e.localPosition);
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
    return Tooltip(
      message: 'Recolour selection · $hex',
      child: Semantics(
        button: true,
        label: 'Recolour selected content $hex',
        child: InkWell(
          onTap: () => _recolorSelected(hex),
          borderRadius: BorderRadius.circular(999),
          child: Container(
            width: 17,
            height: 17,
            margin: const EdgeInsets.symmetric(horizontal: 2),
            decoration: BoxDecoration(
              color: color,
              shape: BoxShape.circle,
              border: Border.all(
                color: widget.tokens.glassBorderStrong,
                width: 1,
              ),
            ),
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
    return Tooltip(
      message: tooltip,
      child: Semantics(
        button: true,
        label: label,
        child: InkWell(
          onTap: onTap,
          borderRadius: BorderRadius.circular(999),
          child: Container(
            padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
            decoration: BoxDecoration(
              color: emphasized
                  ? widget.tokens.accentSoft
                  : widget.tokens.surfaceSoft,
              borderRadius: BorderRadius.circular(999),
              border: Border.all(color: widget.tokens.glassBorder, width: 1),
            ),
            child: Text(
              label,
              style: TextStyle(
                color: emphasized ? widget.tokens.accent : widget.tokens.text,
                fontSize: 11.5,
                fontWeight: FontWeight.w700,
              ),
            ),
          ),
        ),
      ),
    );
  }

  Color _paperBgColor() {
    if (widget.settings.darkPaper || widget.page.paperTone == PaperTone.obsidian) {
      return const Color(0xFF161518);
    }
    return switch (widget.page.paperTone) {
      PaperTone.ivory => const Color(0xFFFAF9F5),
      PaperTone.warmCream => const Color(0xFFFBF6EA),
      PaperTone.sage => const Color(0xFFF1F4EE),
      PaperTone.obsidian => const Color(0xFF161518),
    };
  }

  @override
  Widget build(BuildContext context) {
    final paperBg = _paperBgColor();
    final darkPaper =
        widget.settings.darkPaper || widget.page.paperTone == PaperTone.obsidian;
    final inkToolActive = widget.activeTool == InkTool.pen ||
        widget.activeTool == InkTool.highlighter ||
        widget.activeTool == InkTool.eraser;
    final showSelectionBar = _hasSelection;

    return LayoutBuilder(
      builder: (context, constraints) {
        _ensureSanitizedViewport(constraints.biggest);
        final topWorld = -_transform.offset.dy / _transform.scale - 500;
        final bottomWorld =
            (constraints.maxHeight - _transform.offset.dy) / _transform.scale +
                500;
        final mountedSlices = _slices.where((s) =>
            s.rowRect.bottom >= topWorld && s.rowRect.top <= bottomWorld);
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
            child: Container(
              color: paperBg,
              child: Stack(
                clipBehavior: Clip.hardEdge,
                children: <Widget>[
                  // Transformed World Canvas (OverflowBox prevents viewport clamping)
                  Positioned.fill(
                    child: ClipRect(
                      child: Transform(
                        transform: Matrix4.identity()
                          ..translateByDouble(_transform.offset.dx, _transform.offset.dy, 0.0, 1.0)
                          ..scaleByDouble(_transform.scale, _transform.scale, 1.0, 1.0),
                        alignment: Alignment.topLeft,
                        child: OverflowBox(
                          alignment: Alignment.topLeft,
                          minWidth: _worldWidth,
                          maxWidth: _worldWidth,
                          minHeight: _worldHeight,
                          maxHeight: _worldHeight,
                          child: SizedBox(
                            width: _worldWidth,
                            height: _worldHeight,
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
                          // Printout bitmap + horizontal Page N / M badge
                          Positioned(
                            left: slice.pageRect.left,
                            top: slice.pageRect.top,
                            width: slice.pageRect.width,
                            height: slice.pageRect.height,
                            child: RepaintBoundary(
                              child: Container(
                              decoration: BoxDecoration(
                                color: Colors.white,
                                boxShadow: <BoxShadow>[
                                  BoxShadow(
                                    color: Colors.black.withValues(alpha: 0.10),
                                    blurRadius: 12,
                                    offset: const Offset(0, 4),
                                  ),
                                ],
                              ),
                              child: Stack(
                                children: <Widget>[
                                  if (_rasterCache[slice.globalPageIndex] != null)
                                    Positioned.fill(
                                      child: RawImage(
                                        image: _rasterCache[slice.globalPageIndex],
                                        fit: BoxFit.fill,
                                      ),
                                    )
                                  else
                                    const Center(
                                      child: SizedBox(
                                        width: 22,
                                        height: 22,
                                        child: CircularProgressIndicator(
                                          strokeWidth: 2,
                                        ),
                                      ),
                                    ),
                                  // Horizontal Page N / M badge
                                  Positioned(
                                    right: 10,
                                    top: 10,
                                    child: Container(
                                      padding: const EdgeInsets.symmetric(
                                        horizontal: 8,
                                        vertical: 3,
                                      ),
                                      decoration: BoxDecoration(
                                        color: const Color(0xCC1B0A18),
                                        borderRadius: BorderRadius.circular(999),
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

                          // Ink layer spanning printout + left/right margins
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
                                      selectedStrokeIds: _selectedStrokeIds,
                                      darkPaper: darkPaper,
                                    ),
                                  ),
                                  CustomPaint(
                                    size: slice.rowRect.size,
                                    painter: ActiveInkPainter(
                                      ink: widget.inkDoc,
                                      pageIndex: slice.globalPageIndex,
                                      darkPaper: darkPaper,
                                    ),
                                  ),
                                ],
                              ),
                            ),
                          ),
                        ],

                      // Vector Shapes layer
                      Positioned.fill(
                        child: CustomPaint(
                          painter: _VectorShapeLayerPainter(
                            shapes: widget.vectorShapes,
                            previewRect: _shapeStart != null && _shapeCurrent != null
                                ? Rect.fromPoints(_shapeStart!, _shapeCurrent!)
                                : null,
                            previewKind: widget.activeVectorShapeKind,
                            previewColor: hexToColor(widget.settings.penColorHex),
                          ),
                        ),
                      ),

                      // Blank Accounting Templates layer (stylus passes through to ink!)
                      AccountingShapeLayer(
                        shapes: widget.accountingShapes,
                        inkToolActive: inkToolActive,
                        selectedId: _selectedAccountingId,
                        darkPaper: darkPaper,
                        onSelect: (id) =>
                            setState(() => _selectedAccountingId = id),
                        onUpdate: (updated) {
                          final next = <AccountingShapeItem>[
                            for (final s in widget.accountingShapes)
                              if (s.id == updated.id) updated else s,
                          ];
                          widget.onAccountingShapesChanged(next);
                        },
                        onDelete: (id) {
                          final next = widget.accountingShapes
                              .where((s) => s.id != id)
                              .toList();
                          setState(() => _selectedAccountingId = null);
                          widget.onAccountingShapesChanged(next);
                        },
                      ),

                      // Text Boxes layer
                      TextBoxLayer(
                        textBoxes: widget.textBoxes,
                        activeId: widget.activeTextBoxId,
                        textModeActive: widget.activeTool == InkTool.text,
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

                      // Search highlights layer
                      if (widget.searchHighlights.isNotEmpty)
                        Positioned.fill(
                          child: IgnorePointer(
                            child: CustomPaint(
                              painter: _SearchHighlightPainter(
                                highlights: widget.searchHighlights,
                                activeIndex: widget.activeSearchHighlightIndex,
                              ),
                            ),
                          ),
                        ),

                      // Active Lasso polygon overlay
                      if (_lassoPoints.length >= 2)
                        Positioned.fill(
                          child: CustomPaint(
                            painter: _LassoOverlayPainter(
                              points: _lassoPoints,
                              slices: _slices,
                              activePageIndex: _activeStylusPageIndex ?? 0,
                              worldWidth: _worldWidth,
                              worldHeight: _worldHeight,
                              isRectMode:
                                  widget.settings.lassoMode == LassoMode.rect,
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
                                  color: cursor.color.withValues(alpha: cursor.opacity),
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
                  left: _lastEraserLocal!.dx - widget.settings.eraserThickness / 2,
                  top: _lastEraserLocal!.dy - widget.settings.eraserThickness / 2,
                  width: widget.settings.eraserThickness,
                  height: widget.settings.eraserThickness,
                  child: IgnorePointer(
                    child: Container(
                      decoration: BoxDecoration(
                        shape: BoxShape.circle,
                        border: Border.all(
                          color: const Color(0xFFF43F5E),
                          width: 1.5,
                        ),
                        color: const Color(0x22F43F5E),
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
                      child: SlopGlassPill(
                        key: _selectionBarKey,
                        tokens: widget.tokens,
                        padding: const EdgeInsets.symmetric(
                          horizontal: 10,
                          vertical: 4,
                        ),
                        child: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: <Widget>[
                            Text(
                              '${_selectedStrokeIds.length + _selectedTextBoxIds.length} selected',
                              style: TextStyle(
                                color: widget.tokens.text,
                                fontSize: 12,
                                fontWeight: FontWeight.w600,
                              ),
                            ),
                            const SizedBox(width: 8),
                            Container(
                              width: 1,
                              height: 18,
                              color: widget.tokens.glassBorder,
                            ),
                            const SizedBox(width: 6),
                            for (final hex in kInkSwatches)
                              _selectionSwatch(hex),
                            const SizedBox(width: 6),
                            Container(
                              width: 1,
                              height: 18,
                              color: widget.tokens.glassBorder,
                            ),
                            const SizedBox(width: 6),
                            SlopOrbButton(
                              tokens: widget.tokens,
                              tooltip: 'Duplicate selection',
                              icon: Icons.add,
                              size: 28,
                              onTap: _duplicateSelected,
                            ),
                            SlopOrbButton(
                              tokens: widget.tokens,
                              tooltip: 'Copy selection',
                              icon: Icons.content_copy,
                              size: 28,
                              badgeCount: _lassoClipboard.itemCount,
                              onTap: _copySelected,
                            ),
                            SlopOrbButton(
                              tokens: widget.tokens,
                              tooltip: _lassoClipboard.isEmpty
                                  ? 'Paste (copy something first)'
                                  : 'Paste copied content',
                              icon: Icons.content_paste,
                              size: 28,
                              onTap: _lassoClipboard.isEmpty
                                  ? null
                                  : _pasteClipboard,
                            ),
                            SlopOrbButton(
                              tokens: widget.tokens,
                              tooltip: 'Delete selected',
                              icon: Icons.delete_outline,
                              size: 28,
                              activeColor: widget.tokens.error,
                              active: true,
                              onTap: _deleteSelected,
                            ),
                            const SizedBox(width: 6),
                            _selectionTextAction(
                              label: 'Tidy',
                              tooltip: 'Tidy selected handwriting',
                              onTap: _tidySelected,
                            ),
                            const SizedBox(width: 4),
                            _selectionTextAction(
                              label: '→ Text',
                              tooltip: 'Add text box (no OCR; type manually)',
                              onTap: () => _promoteSelected(isMath: false),
                            ),
                            const SizedBox(width: 4),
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
      _selectedPageIndex = null;
    });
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
  }

  void _applyClipboard(LassoClipboard clipboard, int pageIdx, Offset offset) {
    final result = LassoSelectionActions.clone(
      clipboard: clipboard,
      targetPageIndex: pageIdx,
      worldOffset: offset,
      pageSize: _pageSizeFor(pageIdx),
      existingStrokeIds: _allStrokeIds(),
      existingTextBoxIds: widget.textBoxes.map((t) => t.id).toSet(),
    );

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
      widget.onTextBoxesChanged(
        <TextBoxItem>[...widget.textBoxes, ...result.textBoxes],
      );
    }
    setState(() {
      _selectedStrokeIds = result.strokeIds;
      _selectedTextBoxIds = result.textBoxIds;
      _selectedPageIndex = pageIdx;
    });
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
        ? Colors.white.withValues(alpha: 0.08)
        : const Color(0xFF64748B).withValues(alpha: 0.14);
    final p = Paint()
      ..color = lineColor
      ..strokeWidth = 0.8;

    if (template == PaperTemplate.lined) {
      for (double y = 36; y < size.height; y += 32) {
        canvas.drawLine(Offset(0, y), Offset(size.width, y), p);
      }
    } else if (template == PaperTemplate.grid) {
      for (double y = 32; y < size.height; y += 32) {
        canvas.drawLine(Offset(0, y), Offset(size.width, y), p);
      }
      for (double x = 32; x < size.width; x += 32) {
        canvas.drawLine(Offset(x, 0), Offset(x, size.height), p);
      }
    } else if (template == PaperTemplate.dotted) {
      final dotPaint = Paint()..color = lineColor;
      for (double y = 32; y < size.height; y += 32) {
        for (double x = 32; x < size.width; x += 32) {
          canvas.drawCircle(Offset(x, y), 1.1, dotPaint);
        }
      }
    }
  }

  @override
  bool shouldRepaint(covariant _PaperRulingPainter oldDelegate) =>
      oldDelegate.template != template || oldDelegate.darkPaper != darkPaper;
}

class _VectorShapeLayerPainter extends CustomPainter {
  _VectorShapeLayerPainter({
    required this.shapes,
    required this.previewRect,
    required this.previewKind,
    required this.previewColor,
  });

  final List<VectorShapeItem> shapes;
  final Rect? previewRect;
  final VectorShapeKind previewKind;
  final Color previewColor;

  @override
  void paint(Canvas canvas, Size size) {
    for (final s in shapes) {
      final rect = Rect.fromLTWH(s.x, s.y, s.width, s.height);
      _drawKind(
        canvas,
        rect,
        s.kind,
        _hex(s.strokeColorHex),
        s.strokeWidth,
      );
    }
    if (previewRect != null) {
      _drawKind(canvas, previewRect!, previewKind, previewColor, 2.4);
    }
  }

  void _drawKind(
    Canvas canvas,
    Rect rect,
    VectorShapeKind kind,
    Color color,
    double width,
  ) {
    final p = Paint()
      ..color = color
      ..style = PaintingStyle.stroke
      ..strokeWidth = width
      ..strokeCap = StrokeCap.round
      ..strokeJoin = StrokeJoin.round;

    switch (kind) {
      case VectorShapeKind.rect:
        canvas.drawRect(rect, p);
      case VectorShapeKind.roundedRect:
        canvas.drawRRect(
          RRect.fromRectAndRadius(rect, const Radius.circular(12)),
          p,
        );
      case VectorShapeKind.ellipse:
        canvas.drawOval(rect, p);
      case VectorShapeKind.triangle:
        final path = Path()
          ..moveTo(rect.center.dx, rect.top)
          ..lineTo(rect.right, rect.bottom)
          ..lineTo(rect.left, rect.bottom)
          ..close();
        canvas.drawPath(path, p);
      case VectorShapeKind.diamond:
        final path = Path()
          ..moveTo(rect.center.dx, rect.top)
          ..lineTo(rect.right, rect.center.dy)
          ..lineTo(rect.center.dx, rect.bottom)
          ..lineTo(rect.left, rect.center.dy)
          ..close();
        canvas.drawPath(path, p);
      case VectorShapeKind.line:
        canvas.drawLine(rect.topLeft, rect.bottomRight, p);
      case VectorShapeKind.arrow:
        canvas.drawLine(rect.topLeft, rect.bottomRight, p);
        final angle = math.atan2(rect.height, rect.width);
        const headLen = 14.0;
        final p1 = rect.bottomRight -
            Offset(
              math.cos(angle - 0.5) * headLen,
              math.sin(angle - 0.5) * headLen,
            );
        final p2 = rect.bottomRight -
            Offset(
              math.cos(angle + 0.5) * headLen,
              math.sin(angle + 0.5) * headLen,
            );
        canvas.drawLine(rect.bottomRight, p1, p);
        canvas.drawLine(rect.bottomRight, p2, p);
    }
  }

  Color _hex(String hex) {
    var clean = hex.replaceAll('#', '');
    if (clean.length == 6) clean = 'FF$clean';
    return Color(int.tryParse(clean, radix: 16) ?? 0xFF1A1A1A);
  }

  @override
  bool shouldRepaint(covariant _VectorShapeLayerPainter oldDelegate) => true;
}

class _LassoOverlayPainter extends CustomPainter {
  _LassoOverlayPainter({
    required this.points,
    required this.slices,
    required this.activePageIndex,
    required this.worldWidth,
    required this.worldHeight,
    this.isRectMode = false,
  });

  final List<Offset> points;
  final List<PlacedPrintoutSlice> slices;
  final int activePageIndex;
  final double worldWidth;
  final double worldHeight;
  final bool isRectMode;

  @override
  void paint(Canvas canvas, Size size) {
    if (points.length < 2) return;
    Offset toWorld(Offset np) {
      if (slices.isEmpty) {
        return Offset(np.dx * worldWidth, np.dy * worldHeight);
      }
      final r = slices[activePageIndex.clamp(0, slices.length - 1)].rowRect;
      return Offset(r.left + np.dx * r.width, r.top + np.dy * r.height);
    }

    if (isRectMode) {
      final rect = Rect.fromPoints(toWorld(points.first), toWorld(points.last));
      canvas.drawRect(
        rect,
        Paint()
          ..color = const Color(0x223B82F6)
          ..style = PaintingStyle.fill,
      );
      canvas.drawRect(
        rect,
        Paint()
          ..color = const Color(0xFF3B82F6)
          ..style = PaintingStyle.stroke
          ..strokeWidth = 2.0,
      );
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
        ..color = const Color(0x223B82F6)
        ..style = PaintingStyle.fill,
    );
    canvas.drawPath(
      path,
      Paint()
        ..color = const Color(0xFF3B82F6)
        ..style = PaintingStyle.stroke
        ..strokeWidth = 2.0,
    );
  }

  @override
  bool shouldRepaint(covariant _LassoOverlayPainter oldDelegate) => true;
}

class _SearchHighlightPainter extends CustomPainter {
  _SearchHighlightPainter({
    required this.highlights,
    required this.activeIndex,
  });

  final List<SearchHighlightRect> highlights;
  final int activeIndex;

  @override
  void paint(Canvas canvas, Size size) {
    for (var i = 0; i < highlights.length; i++) {
      final h = highlights[i];
      final isActive = i == activeIndex;
      final rrect = RRect.fromRectAndRadius(h.rect, const Radius.circular(3));
      canvas.drawRRect(
        rrect,
        Paint()
          ..color = isActive
              ? const Color(0x88F59E0B)
              : const Color(0x44FDE047),
      );
      if (isActive) {
        canvas.drawRRect(
          rrect,
          Paint()
            ..color = const Color(0xFFD97706)
            ..style = PaintingStyle.stroke
            ..strokeWidth = 2.0,
        );
      }
    }
  }

  @override
  bool shouldRepaint(covariant _SearchHighlightPainter oldDelegate) =>
      oldDelegate.highlights != highlights ||
      oldDelegate.activeIndex != activeIndex;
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
