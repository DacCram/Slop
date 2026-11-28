import 'dart:ui' as ui;

import 'package:material_ui/material_ui.dart';
import 'package:pdfx/pdfx.dart';

import '../models/ink.dart';
import '../theme.dart';
import 'ink_painter.dart';

/// One page of the printout plus its vector ink layer.
///
/// The raster is a real PDF render (Core Graphics via pdfx), not a web view or
/// a screenshot. The stateful raster owns its decoded `ui.Image` and disposes
/// it on unmount, which is what makes "distant pages unloaded" real.
class PdfPageView extends StatelessWidget {
  const PdfPageView({
    super.key,
    required this.document,
    required this.pageNumber,
    required this.pageIndex,
    required this.logicalWidth,
    required this.ink,
  });

  final PdfDocument document;
  final int pageNumber;
  final int pageIndex;
  final double logicalWidth;
  final InkDocument ink;

  @override
  Widget build(BuildContext context) {
    final dpr = MediaQuery.devicePixelRatioOf(context);
    final renderWidth = (logicalWidth * dpr * 1.7).clamp(1200.0, 2200.0);

    return DecoratedBox(
      decoration: const BoxDecoration(
        color: SlopColors.paper,
        boxShadow: <BoxShadow>[
          BoxShadow(
            color: SlopColors.pageShadow,
            blurRadius: 18,
            offset: Offset(0, 5),
          ),
        ],
      ),
      child: Stack(
        fit: StackFit.expand,
        children: <Widget>[
          ClipRect(
            child: Stack(
              fit: StackFit.expand,
              children: <Widget>[
                RepaintBoundary(
                  child: _PdfPageRaster(
                    document: document,
                    pageNumber: pageNumber,
                    renderWidth: renderWidth,
                  ),
                ),
                RepaintBoundary(
                  child: CustomPaint(
                    painter: CommittedInkPainter(
                      ink: ink,
                      pageIndex: pageIndex,
                      revision: ink.revision,
                    ),
                  ),
                ),
                RepaintBoundary(
                  child: CustomPaint(
                    painter: ActiveInkPainter(
                      ink: ink,
                      pageIndex: pageIndex,
                    ),
                  ),
                ),
              ],
            ),
          ),
          IgnorePointer(
            child: DecoratedBox(
              decoration: BoxDecoration(
                border: Border.all(color: SlopColors.border, width: 1),
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _PdfPageRaster extends StatefulWidget {
  const _PdfPageRaster({
    required this.document,
    required this.pageNumber,
    required this.renderWidth,
  });

  final PdfDocument document;
  final int pageNumber;
  final double renderWidth;

  @override
  State<_PdfPageRaster> createState() => _PdfPageRasterState();
}

class _PdfPageRasterState extends State<_PdfPageRaster> {
  ui.Image? _image;
  Object? _error;
  bool _loading = true;
  int _generation = 0;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void didUpdateWidget(covariant _PdfPageRaster oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.document != widget.document ||
        oldWidget.pageNumber != widget.pageNumber ||
        (oldWidget.renderWidth - widget.renderWidth).abs() > 8) {
      _load();
    }
  }

  Future<void> _load() async {
    final generation = ++_generation;
    if (mounted) {
      setState(() {
        _loading = true;
        _error = null;
      });
    }

    PdfPage? page;
    try {
      page = await widget.document.getPage(widget.pageNumber);
      final ratio = page.width <= 0 ? 1.0 : page.height / page.width;
      final image = await page.render(
        width: widget.renderWidth,
        height: widget.renderWidth * ratio,
        format: PdfPageImageFormat.jpeg,
        quality: 90,
        backgroundColor: '#FFFFFF',
      );
      final bytes = image?.bytes;
      if (bytes == null || bytes.isEmpty) {
        throw StateError('PDF renderer returned no pixels');
      }

      final codec = await ui.instantiateImageCodec(bytes);
      final frame = await codec.getNextFrame();
      codec.dispose();

      if (!mounted || generation != _generation) {
        frame.image.dispose();
        return;
      }

      final old = _image;
      setState(() {
        _image = frame.image;
        _loading = false;
      });
      old?.dispose();
    } on Object catch (error) {
      if (mounted && generation == _generation) {
        setState(() {
          _loading = false;
          _error = error;
        });
      }
    } finally {
      try {
        await page?.close();
      } on Object {
        // The page is already unusable; nothing useful to do in the spike.
      }
    }
  }

  @override
  void dispose() {
    _generation++;
    _image?.dispose();
    _image = null;
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final image = _image;
    if (image != null) {
      return RawImage(
        image: image,
        fit: BoxFit.fill,
        filterQuality: FilterQuality.medium,
      );
    }

    if (_error != null) {
      return ColoredBox(
        color: SlopColors.paper,
        child: Center(
          child: Text(
            'Page ${widget.pageNumber} could not render',
            style: SlopType.bodySmall,
            textAlign: TextAlign.center,
          ),
        ),
      );
    }

    return ColoredBox(
      color: SlopColors.paper,
      child: Center(
        child: SizedBox(
          width: 17,
          height: 17,
          child: CircularProgressIndicator(
            strokeWidth: 1.4,
            color: _loading ? SlopColors.faint : SlopColors.paper,
          ),
        ),
      ),
    );
  }
}
