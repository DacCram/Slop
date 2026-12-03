import 'dart:async';
import 'dart:math' as math;
import 'dart:typed_data';

import 'package:material_ui/material_ui.dart';

import '../models/ink.dart';
import '../models/workspace.dart';
import '../services/preview_store.dart';
import '../services/workspace_store.dart';
import '../theme/slop_theme.dart';

/// Reusable page thumbnail matching `ca6c104:PageThumbnail.tsx`:
/// renders cached raster PNG previews from [PreviewStore] when available, and
/// otherwise draws a paper-toned ruled vector preview with strokes, shapes,
/// printout card cues, and text snippets.
///
/// "Ink on glass": thumbnails are opaque content (paper), rounded 18 by
/// default (the glass thumbnail radius) with a hairline frame; the optional
/// printout badge is a small capsule. Pass [showTitle] false when a caption
/// next to the thumbnail already shows the page title.
class SlopPageThumbnail extends StatefulWidget {
  const SlopPageThumbnail({
    super.key,
    required this.tokens,
    required this.page,
    this.workspace,
    this.previewStore,
    this.previewBytes,
    this.borderRadius = 18.0,
    this.framed = true,
    this.showPrintoutBadge = false,
    this.onTap,
    this.showTitle = true,
  });

  final SlopTokens tokens;
  final NotePage? page;
  final WorkspaceStore? workspace;
  final PreviewStore? previewStore;
  final Uint8List? previewBytes;
  final double borderRadius;
  final bool framed;
  final bool showPrintoutBadge;
  final VoidCallback? onTap;

  /// Draw the page title inside the vector preview (off when a caption shows
  /// it, e.g. the editor's Pages drawer).
  final bool showTitle;

  @override
  State<SlopPageThumbnail> createState() => _SlopPageThumbnailState();
}

class _SlopPageThumbnailState extends State<SlopPageThumbnail> {
  String? _requestedPreviewId;
  String? _requestedPayloadId;

  @override
  void initState() {
    super.initState();
    _scheduleLazyLoads();
  }

  @override
  void didUpdateWidget(covariant SlopPageThumbnail oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.page?.id != widget.page?.id ||
        oldWidget.page?.strokeCount != widget.page?.strokeCount) {
      _scheduleLazyLoads();
    }
  }

  void _scheduleLazyLoads() {
    final page = widget.page;
    if (page == null) return;

    final pStore = widget.previewStore;
    if (pStore != null &&
        widget.previewBytes == null &&
        pStore.cachedBytes(page.id) == null &&
        _requestedPreviewId != page.id) {
      _requestedPreviewId = page.id;
      unawaited(
        pStore.loadPreview(page.id).then((bytes) {
          if (mounted && bytes != null && bytes.isNotEmpty) {
            setState(() {});
          }
        }),
      );
    }

    final ws = widget.workspace;
    if (ws != null &&
        page.strokeCount > 0 &&
        ws.peekCachedPayload(page.id) == null &&
        _requestedPayloadId != page.id) {
      _requestedPayloadId = page.id;
      unawaited(
        ws.loadPagePayload(page.id).then((_) {
          if (mounted) setState(() {});
        }),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final page = widget.page;
    final bytes = widget.previewBytes ??
        (page != null ? widget.previewStore?.cachedBytes(page.id) : null);
    final tone = paperToneInfo(page?.paperTone ?? PaperTone.warmCream);
    final payload =
        page != null ? widget.workspace?.peekCachedPayload(page.id) : null;

    Widget content;
    if (bytes != null && bytes.isNotEmpty) {
      content = Image.memory(
        bytes,
        fit: BoxFit.cover,
        width: double.infinity,
        height: double.infinity,
        gaplessPlayback: true,
      );
    } else {
      content = _VectorPageThumbnail(
        tokens: widget.tokens,
        page: page,
        payload: payload,
        tone: tone,
        showTitle: widget.showTitle,
      );
    }

    final clipped = ClipRRect(
      borderRadius: BorderRadius.circular(widget.borderRadius),
      child: Stack(
        fit: StackFit.expand,
        children: <Widget>[
          DecoratedBox(
            decoration: BoxDecoration(
              color: tone.color,
              borderRadius: BorderRadius.circular(widget.borderRadius),
              border: widget.framed
                  ? Border.all(
                      color: tone.isDark
                          ? Colors.white.withValues(alpha: 0.14)
                          : widget.tokens.glassBorder,
                    )
                  : null,
            ),
            child: content,
          ),
          if (widget.showPrintoutBadge &&
              page != null &&
              page.hasPrintouts)
            Positioned(
              left: 7,
              top: 7,
              child: Container(
                padding: const EdgeInsets.fromLTRB(5, 3, 7, 3),
                decoration: BoxDecoration(
                  color: widget.tokens.paper.withValues(alpha: 0.94),
                  borderRadius: BorderRadius.circular(999),
                  border: Border.all(color: widget.tokens.glassBorderStrong),
                  boxShadow: <BoxShadow>[
                    BoxShadow(
                      color: widget.tokens.glassShadowColor,
                      blurRadius: 6,
                      offset: const Offset(0, 1),
                    ),
                  ],
                ),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: <Widget>[
                    Container(
                      width: 6,
                      height: 6,
                      decoration: BoxDecoration(
                        color: widget.tokens.accent,
                        shape: BoxShape.circle,
                      ),
                    ),
                    const SizedBox(width: 4),
                    // File-type acronym (PDF, PPTX...), not an eyebrow label.
                    Text(
                      page.printouts.first.kind == PrintoutKind.image
                          ? 'Image'
                          : page.printouts.first.kind.name.toUpperCase(),
                      style: TextStyle(
                        color: widget.tokens.text,
                        fontSize: 9,
                        fontWeight: FontWeight.w700,
                        height: 1.1,
                      ),
                    ),
                  ],
                ),
              ),
            ),
        ],
      ),
    );

    if (widget.onTap == null) return clipped;
    return GestureDetector(
      behavior: HitTestBehavior.opaque,
      onTap: widget.onTap,
      child: clipped,
    );
  }
}

class _VectorPageThumbnail extends StatelessWidget {
  const _VectorPageThumbnail({
    required this.tokens,
    required this.page,
    required this.payload,
    required this.tone,
    this.showTitle = true,
  });

  final SlopTokens tokens;
  final NotePage? page;
  final PagePayload? payload;
  final SlopPaperToneInfo tone;
  final bool showTitle;

  @override
  Widget build(BuildContext context) {
    final p = page;
    final inkColor =
        tone.isDark ? const Color(0xFFF3EFEA) : const Color(0xFF2B2825);
    final mutedInk = tone.isDark
        ? const Color(0xFFA8A29E)
        : const Color(0xFF78716C);

    final textBoxes = payload?.textBoxes ?? p?.textBoxes ?? const <TextBoxItem>[];
    final snippetText = textBoxes
        .map((b) => b.text.trim())
        .where((s) => s.isNotEmpty)
        .join(' · ');
    final strokes = payload?.inkDoc.strokesForPage(0) ?? const <InkStroke>[];
    final shapes =
        payload?.vectorShapes ?? p?.vectorShapes ?? const <VectorShapeItem>[];

    return Stack(
      fit: StackFit.expand,
      children: <Widget>[
        CustomPaint(
          painter: _ThumbnailPaperPainter(
            ruling: p?.paperTemplate ?? PaperTemplate.lined,
            tone: tone,
            strokes: strokes,
            shapes: shapes,
          ),
        ),
        if (p != null)
          Padding(
            padding: const EdgeInsets.fromLTRB(14, 10, 10, 8),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: <Widget>[
                if (p.hasPrintouts)
                  Container(
                    width: double.infinity,
                    padding: const EdgeInsets.symmetric(
                      horizontal: 7,
                      vertical: 5,
                    ),
                    margin: const EdgeInsets.only(bottom: 5),
                    decoration: BoxDecoration(
                      color: tone.isDark
                          ? Colors.white.withValues(alpha: 0.08)
                          : const Color(0xFFE7E4DC).withValues(alpha: 0.85),
                      borderRadius: BorderRadius.circular(8),
                      border: Border.all(
                        color: tone.isDark
                            ? Colors.white.withValues(alpha: 0.14)
                            : const Color(0xFFD6D2C9),
                      ),
                    ),
                    child: Row(
                      children: <Widget>[
                        Icon(
                          Icons.description_outlined,
                          size: 11,
                          color: tokens.accent,
                        ),
                        const SizedBox(width: 4),
                        Expanded(
                          child: Text(
                            p.printouts.first.fileName,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: TextStyle(
                              color: inkColor,
                              fontSize: 9.5,
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                if (showTitle)
                  Text(
                    p.title,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(
                      color: mutedInk,
                      fontSize: 10.5,
                      fontStyle: FontStyle.italic,
                      fontFamily: tokens.serifFamily,
                      fontWeight: FontWeight.w500,
                    ),
                  ),
                if (snippetText.isNotEmpty) ...<Widget>[
                  const SizedBox(height: 4),
                  Flexible(
                    child: Text(
                      snippetText,
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                        color: inkColor.withValues(alpha: 0.82),
                        fontSize: 9.5,
                        height: 1.3,
                      ),
                    ),
                  ),
                ],
              ],
            ),
          ),
      ],
    );
  }
}

class _ThumbnailPaperPainter extends CustomPainter {
  _ThumbnailPaperPainter({
    required this.ruling,
    required this.tone,
    required this.strokes,
    required this.shapes,
  });

  final PaperTemplate ruling;
  final SlopPaperToneInfo tone;
  final List<InkStroke> strokes;
  final List<VectorShapeItem> shapes;

  @override
  void paint(Canvas canvas, Size size) {
    if (size.width <= 0 || size.height <= 0) return;

    final linePaint = Paint()
      ..color = tone.isDark
          ? Colors.white.withValues(alpha: 0.08)
          : const Color(0xFF9C9386).withValues(alpha: 0.22)
      ..strokeWidth = 0.8;

    switch (ruling) {
      case PaperTemplate.blank:
        break;
      case PaperTemplate.lined:
        const step = 14.0;
        for (var y = 22.0; y < size.height; y += step) {
          canvas.drawLine(Offset(0, y), Offset(size.width, y), linePaint);
        }
        final marginPaint = Paint()
          ..color = const Color(0xFFD97757).withValues(
            alpha: tone.isDark ? 0.30 : 0.26,
          )
          ..strokeWidth = 1.0;
        canvas.drawLine(
          const Offset(10, 0),
          Offset(10, size.height),
          marginPaint,
        );
      case PaperTemplate.grid:
        const step = 14.0;
        for (var x = step; x < size.width; x += step) {
          canvas.drawLine(Offset(x, 0), Offset(x, size.height), linePaint);
        }
        for (var y = step; y < size.height; y += step) {
          canvas.drawLine(Offset(0, y), Offset(size.width, y), linePaint);
        }
      case PaperTemplate.dotted:
        const step = 12.0;
        final dotPaint = Paint()
          ..color = linePaint.color
          ..style = PaintingStyle.fill;
        for (var y = step; y < size.height; y += step) {
          for (var x = step; x < size.width; x += step) {
            canvas.drawCircle(Offset(x, y), 0.9, dotPaint);
          }
        }
    }

    // Vector shapes (world coordinates scaled to thumbnail)
    if (shapes.isNotEmpty) {
      final sx = size.width / 1000.0;
      final sy = size.height / 1400.0;
      for (final sh in shapes.take(12)) {
        final color = resolveStrokeRenderColor(
          hexToColor(sh.strokeColorHex),
          isHighlighter: false,
          darkPaper: tone.isDark,
        );
        final p = Paint()
          ..color = color.withValues(alpha: 0.78)
          ..style = PaintingStyle.stroke
          ..strokeWidth = 1.1;
        final rect = Rect.fromLTWH(
          (sh.x * sx).clamp(2.0, size.width - 6),
          (sh.y * sy).clamp(2.0, size.height - 6),
          math.max(6.0, sh.width * sx),
          math.max(6.0, sh.height * sy),
        );
        if (sh.kind == VectorShapeKind.ellipse) {
          canvas.drawOval(rect, p);
        } else {
          canvas.drawRect(rect, p);
        }
      }
    }

    // Ink strokes (normalized 0..1 coordinates)
    if (strokes.isNotEmpty) {
      for (final stroke in strokes.take(40)) {
        if (stroke.points.isEmpty) continue;
        final isHi = stroke.tool == InkTool.highlighter;
        final color = resolveStrokeRenderColor(
          Color(stroke.colorArgb),
          isHighlighter: isHi,
          darkPaper: tone.isDark,
        );
        final paint = Paint()
          ..color = isHi ? color.withValues(alpha: 0.36) : color
          ..style = PaintingStyle.stroke
          ..strokeCap = StrokeCap.round
          ..strokeJoin = StrokeJoin.round
          ..strokeWidth = math.max(
            isHi ? 3.5 : 1.1,
            stroke.width * size.width * (isHi ? 1.4 : 1.0),
          );

        final path = Path();
        final first = stroke.points.first;
        path.moveTo(
          first.x.clamp(0.0, 1.0) * size.width,
          first.y.clamp(0.0, 1.0) * size.height,
        );
        if (stroke.points.length == 1) {
          canvas.drawCircle(
            Offset(
              first.x.clamp(0.0, 1.0) * size.width,
              first.y.clamp(0.0, 1.0) * size.height,
            ),
            paint.strokeWidth * 0.5,
            Paint()..color = paint.color,
          );
        } else {
          for (var i = 1; i < stroke.points.length; i++) {
            final pt = stroke.points[i];
            path.lineTo(
              pt.x.clamp(0.0, 1.0) * size.width,
              pt.y.clamp(0.0, 1.0) * size.height,
            );
          }
          canvas.drawPath(path, paint);
        }
      }
    }
  }

  @override
  bool shouldRepaint(covariant _ThumbnailPaperPainter oldDelegate) =>
      oldDelegate.ruling != ruling ||
      oldDelegate.tone.hex != tone.hex ||
      oldDelegate.strokes.length != strokes.length ||
      oldDelegate.shapes.length != shapes.length;
}
