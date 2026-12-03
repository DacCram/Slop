import 'dart:async';
import 'dart:math' as math;
import 'dart:typed_data';

import 'package:material_ui/material_ui.dart';
import 'package:pdfx/pdfx.dart' as pdfx;

import '../docs/office_renderer.dart';
import '../models/ink.dart';
import '../models/workspace.dart';
import '../services/file_reader.dart';
import '../services/pdf_exporter.dart';
import '../services/workspace_store.dart';
import '../theme/slop_theme.dart';
import 'accounting_shape_layer.dart';
import 'glass/glass.dart';
import 'ink_painter.dart';

/// Read-only phone companion page viewer (feature parity with
/// `c0ba99e:src/notes/mobile/MobileReaderView.tsx`): back, share as PDF, dark
/// paper, full reading mode, double-tap / pinch / capsule zoom, and viewport
/// persistence. Chrome is floating liquid glass; the page itself is opaque
/// paper. Never renders editing dock tools (Pen, Highlighter, Eraser, Lasso).
class MobileReaderView extends StatefulWidget {
  const MobileReaderView({
    super.key,
    required this.tokens,
    required this.page,
    required this.workspace,
    required this.onClose,
    this.notebook,
  });

  final SlopTokens tokens;
  final NotePage page;
  final NoteNotebook? notebook;
  final WorkspaceStore workspace;
  final VoidCallback onClose;

  @override
  State<MobileReaderView> createState() => _MobileReaderViewState();
}

class _MobileReaderViewState extends State<MobileReaderView> {
  static const double _minZoom = 1.0;
  static const double _maxZoom = 2.5;
  static const double _doubleTapZoom = 1.75;

  /// Floating header capsule height (orb hit targets plus capsule padding).
  static const double _headerHeight = 56;

  final ScrollController _scrollCtrl = ScrollController();
  PagePayload? _payload;
  bool _loading = true;
  late bool _darkPaper;
  bool _fullReading = false;
  double _zoom = 1.0;
  double _pinchBaseZoom = 1.0;
  double _lastScrollOffset = 0.0;
  bool _sharing = false;
  String? _shareMessage;
  Timer? _vpSaveTimer;
  Timer? _shareMsgTimer;

  @override
  void initState() {
    super.initState();
    _darkPaper =
        widget.page.paperTone == PaperTone.obsidian || widget.tokens.isDark;
    final savedVp = widget.page.lastViewport;
    if (savedVp != null && savedVp.isValid) {
      _zoom = savedVp.scale.clamp(_minZoom, _maxZoom);
      if (savedVp.worldY > 0) {
        _lastScrollOffset = savedVp.worldY;
      }
    }
    _payload = widget.workspace.peekCachedPayload(widget.page.id);
    _loading = _payload == null;
    if (_loading) {
      unawaited(_loadPayload());
    } else if (savedVp != null && savedVp.isValid && savedVp.worldY > 0) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted && _scrollCtrl.hasClients) {
          final target = savedVp.worldY.clamp(
            0.0,
            _scrollCtrl.position.maxScrollExtent,
          );
          _scrollCtrl.jumpTo(target);
          _lastScrollOffset = target;
        }
      });
    }
    _scrollCtrl.addListener(_scheduleViewportSave);
  }

  Future<void> _loadPayload() async {
    final loaded = await widget.workspace.loadPagePayload(widget.page.id);
    if (!mounted) return;
    setState(() {
      _payload = loaded;
      _loading = false;
    });
    final savedVp = widget.page.lastViewport;
    if (savedVp != null && savedVp.isValid && savedVp.worldY > 0) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted && _scrollCtrl.hasClients) {
          final target = savedVp.worldY.clamp(
            0.0,
            _scrollCtrl.position.maxScrollExtent,
          );
          _scrollCtrl.jumpTo(target);
          _lastScrollOffset = target;
        }
      });
    }
  }

  @override
  void dispose() {
    if (_vpSaveTimer?.isActive ?? false) {
      _flushViewportSave();
    }
    _vpSaveTimer?.cancel();
    _shareMsgTimer?.cancel();
    _scrollCtrl.removeListener(_scheduleViewportSave);
    _scrollCtrl.dispose();
    super.dispose();
  }

  void _flushViewportSave() {
    final offset =
        _scrollCtrl.hasClients ? _scrollCtrl.offset : _lastScrollOffset;
    unawaited(
      widget.workspace.saveViewport(
        widget.page.id,
        PersistedViewport(
          tx: 0,
          ty: 0,
          scale: _zoom,
          worldY: offset,
          updatedAtMs: DateTime.now().millisecondsSinceEpoch,
        ),
      ),
    );
  }

  void _scheduleViewportSave() {
    if (_scrollCtrl.hasClients) {
      _lastScrollOffset = _scrollCtrl.offset;
    }
    _vpSaveTimer?.cancel();
    _vpSaveTimer = Timer(const Duration(milliseconds: 250), () {
      if (!mounted) return;
      _flushViewportSave();
    });
  }

  void _setZoom(double next) {
    final clamped = next.clamp(_minZoom, _maxZoom);
    if ((clamped - _zoom).abs() < 0.005) return;
    setState(() => _zoom = clamped);
    _scheduleViewportSave();
  }

  void _handleDoubleTap() {
    _setZoom(_zoom > 1.1 ? _minZoom : _doubleTapZoom);
  }

  Future<void> _sharePdf() async {
    if (_sharing) return;
    final payload = _payload ?? await widget.workspace.loadPagePayload(widget.page.id);
    if (!mounted) return;
    _shareMsgTimer?.cancel();
    setState(() {
      _sharing = true;
      _shareMessage = 'Preparing PDF…';
    });
    try {
      await PdfExporter.exportPageToPdf(
        page: widget.page,
        inkDoc: payload.inkDoc,
        textBoxes: payload.textBoxes,
        vectorShapes: payload.vectorShapes,
        accountingShapes: payload.accountingShapes,
        storage: widget.workspace.storage,
        shareAfterExport: true,
      );
      if (!mounted) return;
      setState(() => _shareMessage = 'PDF ready.');
    } catch (e) {
      if (!mounted) return;
      setState(() => _shareMessage = 'Export failed: $e');
    } finally {
      if (mounted) {
        setState(() => _sharing = false);
        // The status capsule clears itself; a tap also dismisses it.
        _shareMsgTimer = Timer(
          const Duration(seconds: 4),
          _dismissShareMessage,
        );
      }
    }
  }

  void _dismissShareMessage() {
    _shareMsgTimer?.cancel();
    if (mounted) setState(() => _shareMessage = null);
  }

  @override
  Widget build(BuildContext context) {
    final tokens = widget.tokens;
    final page = widget.page;
    final payload = _payload;
    final notebook = widget.notebook;
    final width = MediaQuery.sizeOf(context).width;
    final compact = width < 360;
    final orbSize = compact ? 34.0 : 38.0;
    final pct = (_zoom * 100).round();

    return Scaffold(
      backgroundColor: tokens.bg,
      body: SlopDeskBackground(
        tokens: tokens,
        child: SafeArea(
          child: Stack(
            children: <Widget>[
              // Page content scrolls beneath the floating glass chrome.
              Positioned.fill(
                child: _loading || payload == null
                    ? Center(
                        child: CircularProgressIndicator(color: tokens.accent),
                      )
                    : GestureDetector(
                        onDoubleTap: _handleDoubleTap,
                        onScaleStart: (_) => _pinchBaseZoom = _zoom,
                        onScaleUpdate: (details) {
                          if (details.pointerCount >= 2 ||
                              (details.scale - 1.0).abs() > 0.02) {
                            _setZoom(_pinchBaseZoom * details.scale);
                          }
                        },
                        child: LayoutBuilder(
                          builder: (context, constraints) {
                            final baseW = math.max(
                              240.0,
                              constraints.maxWidth - 24.0,
                            );
                            final contentW = baseW * _zoom;
                            return SingleChildScrollView(
                              controller: _scrollCtrl,
                              padding: EdgeInsets.fromLTRB(
                                12,
                                _fullReading ? 12 : 8 + _headerHeight + 12,
                                12,
                                92,
                              ),
                              child: SingleChildScrollView(
                                scrollDirection: Axis.horizontal,
                                physics: _zoom > 1.02
                                    ? const ClampingScrollPhysics()
                                    : const NeverScrollableScrollPhysics(),
                                child: SizedBox(
                                  width: contentW,
                                  child: _buildReaderContent(
                                    tokens,
                                    page,
                                    payload,
                                    contentW,
                                  ),
                                ),
                              ),
                            );
                          },
                        ),
                      ),
              ),
              if (!_fullReading)
                Positioned(
                  left: compact ? 8 : 12,
                  right: compact ? 8 : 12,
                  top: 8,
                  child: GlassSurface(
                    key: const ValueKey<String>('mobile-reader-header'),
                    tokens: tokens,
                    radius: GlassMetrics.capsuleRadius,
                    padding: const EdgeInsets.fromLTRB(4, 5, 6, 5),
                    child: SizedBox(
                      height: _headerHeight - 10,
                      child: Row(
                        children: <Widget>[
                          GlassOrb(
                            tokens: tokens,
                            icon: Icons.arrow_back_rounded,
                            tooltip: 'Back to Notebooks',
                            size: orbSize,
                            variant: GlassOrbVariant.plain,
                            onPressed: widget.onClose,
                          ),
                          const SizedBox(width: 4),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              mainAxisSize: MainAxisSize.min,
                              children: <Widget>[
                                Text(
                                  page.title,
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: TextStyle(
                                    color: tokens.text,
                                    fontSize: 16,
                                    height: 1.2,
                                    fontWeight: FontWeight.w600,
                                    fontFamily: tokens.serifFamily,
                                  ),
                                ),
                                const SizedBox(height: 2),
                                Row(
                                  children: <Widget>[
                                    Container(
                                      width: 7,
                                      height: 7,
                                      decoration: BoxDecoration(
                                        color: hexToColor(
                                          notebook?.colorHex ?? '#2747C9',
                                        ),
                                        shape: BoxShape.circle,
                                      ),
                                    ),
                                    const SizedBox(width: 5),
                                    Flexible(
                                      child: Text(
                                        notebook?.title ?? 'Notebook',
                                        maxLines: 1,
                                        overflow: TextOverflow.ellipsis,
                                        style: TextStyle(
                                          color: tokens.textSubtle,
                                          fontSize: 11.5,
                                        ),
                                      ),
                                    ),
                                    const SizedBox(width: 8),
                                    Tooltip(
                                      message: 'Read-only on phone',
                                      child: Icon(
                                        Icons.visibility_outlined,
                                        size: 13,
                                        color: tokens.textSubtle,
                                        semanticLabel: 'Read-only',
                                      ),
                                    ),
                                  ],
                                ),
                              ],
                            ),
                          ),
                          const SizedBox(width: 4),
                          GlassOrb(
                            tokens: tokens,
                            icon: Icons.ios_share_rounded,
                            tooltip: 'Share PDF',
                            size: orbSize,
                            variant: GlassOrbVariant.plain,
                            onPressed:
                                _sharing ? null : () => unawaited(_sharePdf()),
                          ),
                          GlassOrb(
                            tokens: tokens,
                            icon: _darkPaper
                                ? Icons.light_mode_outlined
                                : Icons.dark_mode_outlined,
                            tooltip: _darkPaper ? 'Light paper' : 'Dark paper',
                            size: orbSize,
                            variant: GlassOrbVariant.plain,
                            active: _darkPaper,
                            activeStyle: GlassOrbActiveStyle.ring,
                            onPressed: () =>
                                setState(() => _darkPaper = !_darkPaper),
                          ),
                          GlassOrb(
                            tokens: tokens,
                            icon: Icons.fullscreen_rounded,
                            tooltip: 'Full reading mode',
                            size: orbSize,
                            variant: GlassOrbVariant.plain,
                            onPressed: () =>
                                setState(() => _fullReading = true),
                          ),
                        ],
                      ),
                    ),
                  ),
                ),
              if (_fullReading)
                Positioned(
                  right: 12,
                  top: 12,
                  child: GlassOrb(
                    tokens: tokens,
                    icon: Icons.fullscreen_exit_rounded,
                    tooltip: 'Exit reading mode',
                    size: GlassMetrics.orbLarge - 4,
                    blur: true,
                    onPressed: () => setState(() => _fullReading = false),
                  ),
                ),
              if (_shareMessage != null)
                Positioned(
                  left: 16,
                  right: 16,
                  bottom: 76,
                  child: Center(
                    child: GestureDetector(
                      onTap: _sharing ? null : _dismissShareMessage,
                      child: GlassSurface(
                        tokens: tokens,
                        strong: true,
                        radius: GlassMetrics.capsuleRadius,
                        padding: const EdgeInsets.symmetric(
                          horizontal: 16,
                          vertical: 9,
                        ),
                        child: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: <Widget>[
                            if (_sharing) ...<Widget>[
                              SizedBox(
                                width: 13,
                                height: 13,
                                child: CircularProgressIndicator(
                                  strokeWidth: 2,
                                  color: tokens.accent,
                                ),
                              ),
                              const SizedBox(width: 8),
                            ],
                            Flexible(
                              child: Text(
                                _shareMessage!,
                                maxLines: 2,
                                overflow: TextOverflow.ellipsis,
                                style: TextStyle(
                                  color: tokens.text,
                                  fontSize: 12.5,
                                  fontWeight: FontWeight.w500,
                                ),
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ),
                ),
              if (!_fullReading)
                Positioned(
                  right: 12,
                  bottom: 12,
                  child: GlassSurface(
                    key: const ValueKey<String>('mobile-reader-zoom'),
                    tokens: tokens,
                    radius: GlassMetrics.capsuleRadius,
                    padding: const EdgeInsets.all(3),
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: <Widget>[
                        GlassOrb(
                          tokens: tokens,
                          icon: Icons.remove_rounded,
                          tooltip: 'Zoom out',
                          size: 36,
                          variant: GlassOrbVariant.plain,
                          onPressed: _zoom > _minZoom + 0.005
                              ? () => _setZoom(_zoom - 0.25)
                              : null,
                        ),
                        GlassPressable(
                          tooltip: 'Reset zoom to 100%',
                          onPressed: () => _setZoom(_minZoom),
                          builder: (context, state) => Container(
                            constraints: const BoxConstraints(
                              minWidth: 52,
                              minHeight: 36,
                            ),
                            alignment: Alignment.center,
                            padding: const EdgeInsets.symmetric(horizontal: 6),
                            decoration: BoxDecoration(
                              color: state.hovered
                                  ? tokens.surfaceSoftHover
                                  : null,
                              borderRadius: BorderRadius.circular(
                                GlassMetrics.capsuleRadius,
                              ),
                            ),
                            child: Text(
                              '$pct%',
                              style: TextStyle(
                                color: tokens.text,
                                fontSize: 12.5,
                                fontWeight: FontWeight.w600,
                                fontFeatures: const <FontFeature>[
                                  FontFeature.tabularFigures(),
                                ],
                              ),
                            ),
                          ),
                        ),
                        GlassOrb(
                          tokens: tokens,
                          icon: Icons.add_rounded,
                          tooltip: 'Zoom in',
                          size: 36,
                          variant: GlassOrbVariant.plain,
                          onPressed: _zoom < _maxZoom - 0.005
                              ? () => _setZoom(_zoom + 0.25)
                              : null,
                        ),
                      ],
                    ),
                  ),
                ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _buildReaderContent(
    SlopTokens tokens,
    NotePage page,
    PagePayload payload,
    double contentWidth,
  ) {
    final hasText =
        payload.textBoxes.any((t) => t.text.trim().isNotEmpty);
    final hasStrokes = payload.inkDoc.totalStrokeCount > 0;
    final hasShapes = payload.vectorShapes.isNotEmpty ||
        payload.accountingShapes.isNotEmpty;
    final hasPrintouts = page.printouts.isNotEmpty;

    if (!hasText && !hasStrokes && !hasShapes && !hasPrintouts) {
      return _ReaderPaperCard(
        tokens: tokens,
        radius: 24,
        padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 48),
        child: Center(
          child: Text(
            'This page is blank.',
            style: TextStyle(
              color: tokens.textMuted,
              fontSize: 15,
              fontFamily: tokens.serifFamily,
            ),
          ),
        ),
      );
    }

    final paperColor = _darkPaper
        ? const Color(0xFF1A1A19)
        : (page.paperTone == PaperTone.obsidian
            ? const Color(0xFFFBF6EA)
            : paperToneInfo(page.paperTone).color);

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        if (hasText) ...<Widget>[
          for (final box in payload.textBoxes)
            if (box.text.trim().isNotEmpty)
              Padding(
                padding: const EdgeInsets.only(bottom: 10),
                child: _ReaderPaperCard(
                  tokens: tokens,
                  radius: 20,
                  padding: const EdgeInsets.all(14),
                  child: Text(
                    box.text,
                    style: TextStyle(
                      color: tokens.text,
                      fontSize: 14.5,
                      height: 1.45,
                      fontWeight:
                          box.bold ? FontWeight.w700 : FontWeight.w400,
                    ),
                  ),
                ),
              ),
        ],
        if (hasPrintouts) ...<Widget>[
          for (final printout in page.printouts)
            for (var i = 0; i < printout.pageCount; i++)
              Padding(
                padding: const EdgeInsets.only(bottom: 14),
                child: _MobilePrintoutCard(
                  tokens: tokens,
                  printout: printout,
                  pageIndex: i,
                  totalPages: printout.pageCount,
                  inkDoc: payload.inkDoc,
                  darkPaper: _darkPaper,
                  width: contentWidth,
                  storage: widget.workspace.storage,
                  accountingShapes:
                      i == 0 ? payload.accountingShapes : const <AccountingShapeItem>[],
                ),
              ),
        ] else ...<Widget>[
          _MobileBlankCanvasCard(
            tokens: tokens,
            paperColor: paperColor,
            darkPaper: _darkPaper,
            ruling: page.paperTemplate,
            inkDoc: payload.inkDoc,
            vectorShapes: payload.vectorShapes,
            accountingShapes: payload.accountingShapes,
            width: contentWidth,
          ),
        ],
      ],
    );
  }
}

/// Opaque paper card for reader content (typed notes, blank-page message).
/// Glass is reserved for chrome.
class _ReaderPaperCard extends StatelessWidget {
  const _ReaderPaperCard({
    required this.tokens,
    required this.child,
    this.radius = 20,
    this.padding = const EdgeInsets.all(14),
  });

  final SlopTokens tokens;
  final Widget child;
  final double radius;
  final EdgeInsetsGeometry padding;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: padding,
      decoration: BoxDecoration(
        color: tokens.paper,
        borderRadius: BorderRadius.circular(radius),
        border: Border.all(color: tokens.glassBorder),
        boxShadow: <BoxShadow>[
          BoxShadow(
            color: tokens.glassShadowColor,
            blurRadius: 16,
            offset: const Offset(0, 5),
          ),
        ],
      ),
      child: child,
    );
  }
}

class _MobileBlankCanvasCard extends StatelessWidget {
  const _MobileBlankCanvasCard({
    required this.tokens,
    required this.paperColor,
    required this.darkPaper,
    required this.ruling,
    required this.inkDoc,
    required this.vectorShapes,
    required this.accountingShapes,
    required this.width,
  });

  final SlopTokens tokens;
  final Color paperColor;
  final bool darkPaper;
  final PaperTemplate ruling;
  final InkDocument inkDoc;
  final List<VectorShapeItem> vectorShapes;
  final List<AccountingShapeItem> accountingShapes;
  final double width;

  @override
  Widget build(BuildContext context) {
    final height = math.max(360.0, width * 1.414);
    return ClipRRect(
      borderRadius: BorderRadius.circular(22),
      child: Container(
        width: width,
        height: height,
        decoration: BoxDecoration(
          color: paperColor,
          borderRadius: BorderRadius.circular(22),
          border: Border.all(color: tokens.glassBorder),
        ),
        child: Stack(
          fit: StackFit.expand,
          children: <Widget>[
            CustomPaint(
              painter: _ReaderRulingAndShapesPainter(
                ruling: ruling,
                darkPaper: darkPaper,
                shapes: vectorShapes,
              ),
            ),
            CustomPaint(
              painter: CommittedInkPainter(
                ink: inkDoc,
                pageIndex: 0,
                revision: inkDoc.revision,
                darkPaper: darkPaper,
              ),
            ),
            if (accountingShapes.isNotEmpty)
              AccountingShapeLayer(
                tokens: tokens,
                shapes: accountingShapes,
                inkToolActive: true,
                selectedId: null,
                darkPaper: darkPaper,
                onSelect: (_) {},
                onUpdate: (_) {},
                onDelete: (_) {},
              ),
          ],
        ),
      ),
    );
  }
}

class _ReaderRulingAndShapesPainter extends CustomPainter {
  _ReaderRulingAndShapesPainter({
    required this.ruling,
    required this.darkPaper,
    required this.shapes,
  });

  final PaperTemplate ruling;
  final bool darkPaper;
  final List<VectorShapeItem> shapes;

  @override
  void paint(Canvas canvas, Size size) {
    final linePaint = Paint()
      ..color = darkPaper
          ? Colors.white.withValues(alpha: 0.08)
          : const Color(0xFF9C9386).withValues(alpha: 0.22)
      ..strokeWidth = 1.0;

    switch (ruling) {
      case PaperTemplate.blank:
        break;
      case PaperTemplate.lined:
        const step = 28.0;
        for (var y = 36.0; y < size.height; y += step) {
          canvas.drawLine(Offset(0, y), Offset(size.width, y), linePaint);
        }
      case PaperTemplate.grid:
        const step = 24.0;
        for (var x = step; x < size.width; x += step) {
          canvas.drawLine(Offset(x, 0), Offset(x, size.height), linePaint);
        }
        for (var y = step; y < size.height; y += step) {
          canvas.drawLine(Offset(0, y), Offset(size.width, y), linePaint);
        }
      case PaperTemplate.dotted:
        const step = 20.0;
        final dot = Paint()..color = linePaint.color;
        for (var y = step; y < size.height; y += step) {
          for (var x = step; x < size.width; x += step) {
            canvas.drawCircle(Offset(x, y), 1.2, dot);
          }
        }
    }

    final sx = size.width / 1000.0;
    final sy = size.height / 1414.0;
    for (final sh in shapes) {
      final color = resolveStrokeRenderColor(
        hexToColor(sh.strokeColorHex),
        isHighlighter: false,
        darkPaper: darkPaper,
      );
      final paint = Paint()
        ..color = color
        ..style = PaintingStyle.stroke
        ..strokeWidth = math.max(1.5, sh.strokeWidth * sx);
      final rect = Rect.fromLTWH(
        sh.x * sx,
        sh.y * sy,
        sh.width * sx,
        sh.height * sy,
      );
      if (sh.kind == VectorShapeKind.ellipse) {
        canvas.drawOval(rect, paint);
      } else {
        canvas.drawRect(rect, paint);
      }
    }
  }

  @override
  bool shouldRepaint(covariant _ReaderRulingAndShapesPainter oldDelegate) =>
      oldDelegate.ruling != ruling ||
      oldDelegate.darkPaper != darkPaper ||
      oldDelegate.shapes.length != shapes.length;
}

class _MobilePrintoutCard extends StatefulWidget {
  const _MobilePrintoutCard({
    required this.tokens,
    required this.printout,
    required this.pageIndex,
    required this.totalPages,
    required this.inkDoc,
    required this.darkPaper,
    required this.width,
    required this.storage,
    required this.accountingShapes,
  });

  final SlopTokens tokens;
  final PagePrintout printout;
  final int pageIndex;
  final int totalPages;
  final InkDocument inkDoc;
  final bool darkPaper;
  final double width;
  final dynamic storage;
  final List<AccountingShapeItem> accountingShapes;

  @override
  State<_MobilePrintoutCard> createState() => _MobilePrintoutCardState();
}

class _MobilePrintoutCardState extends State<_MobilePrintoutCard> {
  Uint8List? _renderedBytes;
  bool _loaded = false;

  @override
  void initState() {
    super.initState();
    unawaited(_render());
  }

  Future<void> _render() async {
    try {
      final pr = widget.printout;
      Uint8List? raw;
      if (pr.storageKey != null) {
        raw = await widget.storage.readBytes(pr.storageKey!) as Uint8List?;
      }
      if (raw == null && pr.storedPath.isNotEmpty) {
        raw = await widget.storage.readBytes(pr.storedPath) as Uint8List?;
        raw ??= await readLocalFileBytes(pr.storedPath);
      }
      if (raw == null || raw.isEmpty) {
        if (mounted) setState(() => _loaded = true);
        return;
      }

      if (pr.kind == PrintoutKind.image) {
        if (mounted) {
          setState(() {
            _renderedBytes = raw;
            _loaded = true;
          });
        }
        return;
      }

      if (pr.kind == PrintoutKind.pdf) {
        final doc = await pdfx.PdfDocument.openData(raw);
        try {
          final pg = await doc.getPage(widget.pageIndex + 1);
          try {
            final sz = widget.pageIndex < pr.pageSizes.length
                ? pr.pageSizes[widget.pageIndex]
                : const PageSizeEntry(widthPt: 595, heightPt: 842);
            final img = await pg.render(
              width: math.max(400.0, sz.widthPt * 1.5),
              height: math.max(400.0, sz.heightPt * 1.5),
              format: pdfx.PdfPageImageFormat.png,
            );
            if (mounted) {
              setState(() {
                _renderedBytes = img?.bytes;
                _loaded = true;
              });
            }
          } finally {
            await pg.close();
          }
        } finally {
          await doc.close();
        }
        return;
      }

      if (pr.kind == PrintoutKind.pptx) {
        final pptx = await OfficeDocumentCache.loadPptxBytes(pr.id, raw);
        if (widget.pageIndex < pptx.slides.length) {
          final slide = pptx.slides[widget.pageIndex];
          final imgs = await OfficeRenderer.decodeSlideImages(slide);
          final png = await OfficeRenderer.renderToPng(
            width: slide.widthPt,
            height: slide.heightPt,
            painter: (c, s) => OfficeRenderer.paintPptxSlide(
              c,
              s,
              slide,
              decodedImages: imgs,
            ),
          );
          for (final img in imgs.values) {
            img.dispose();
          }
          if (mounted) {
            setState(() {
              _renderedBytes = png;
              _loaded = true;
            });
          }
          return;
        }
      }
    } catch (_) {
      // Fallback to text/placeholder card if PDF plugin is unavailable.
    }
    if (mounted) setState(() => _loaded = true);
  }

  static const ColorFilter _invertFilter = ColorFilter.matrix(<double>[
    -0.92, 0, 0, 0, 240,
    0, -0.92, 0, 0, 240,
    0, 0, -0.92, 0, 240,
    0, 0, 0, 1, 0,
  ]);

  @override
  Widget build(BuildContext context) {
    final pr = widget.printout;
    final sz = widget.pageIndex < pr.pageSizes.length
        ? pr.pageSizes[widget.pageIndex]
        : const PageSizeEntry(widthPt: 595, heightPt: 842);
    final aspect = sz.widthPt > 0 ? sz.heightPt / sz.widthPt : 1.414;
    final height = widget.width * aspect;

    Widget bg;
    if (_renderedBytes != null && _renderedBytes!.isNotEmpty) {
      final img = Image.memory(
        _renderedBytes!,
        fit: BoxFit.cover,
        width: double.infinity,
        height: double.infinity,
      );
      bg = widget.darkPaper
          ? ColorFiltered(colorFilter: _invertFilter, child: img)
          : img;
    } else {
      bg = Container(
        color: widget.darkPaper
            ? const Color(0xFF1F1E1C)
            : const Color(0xFFFAF8F4),
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: <Widget>[
            Text(
              pr.fileName,
              style: TextStyle(
                color: widget.tokens.text,
                fontSize: 13,
                fontWeight: FontWeight.w600,
              ),
            ),
            const SizedBox(height: 8),
            Expanded(
              child: Text(
                pr.extractedText.isNotEmpty
                    ? pr.extractedText
                    : (_loaded
                        ? 'Document page ${widget.pageIndex + 1}'
                        : 'Loading page…'),
                overflow: TextOverflow.fade,
                style: TextStyle(
                  color: widget.tokens.textMuted,
                  fontSize: 12,
                  height: 1.4,
                ),
              ),
            ),
          ],
        ),
      );
    }

    return ClipRRect(
      borderRadius: BorderRadius.circular(22),
      child: Container(
        width: widget.width,
        height: height,
        decoration: BoxDecoration(
          borderRadius: BorderRadius.circular(22),
          border: Border.all(color: widget.tokens.glassBorder),
        ),
        child: Stack(
          fit: StackFit.expand,
          children: <Widget>[
            bg,
            CustomPaint(
              painter: CommittedInkPainter(
                ink: widget.inkDoc,
                pageIndex: widget.pageIndex,
                revision: widget.inkDoc.revision,
                darkPaper: widget.darkPaper,
              ),
            ),
            if (widget.accountingShapes.isNotEmpty)
              AccountingShapeLayer(
                tokens: widget.tokens,
                shapes: widget.accountingShapes,
                inkToolActive: true,
                selectedId: null,
                darkPaper: widget.darkPaper,
                onSelect: (_) {},
                onUpdate: (_) {},
                onDelete: (_) {},
              ),
            Positioned(
              right: 10,
              top: 10,
              child: Container(
                padding: const EdgeInsets.symmetric(
                  horizontal: 8,
                  vertical: 3,
                ),
                decoration: BoxDecoration(
                  color: Colors.black.withValues(alpha: 0.62),
                  borderRadius: BorderRadius.circular(999),
                ),
                child: Text(
                  '${widget.pageIndex + 1} / ${widget.totalPages}',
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
    );
  }
}
