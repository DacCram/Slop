import 'dart:async';
import 'dart:math' as math;

import 'package:flutter/gestures.dart';
import 'package:flutter/scheduler.dart';
import 'package:flutter/widgets.dart';
import 'package:pdfx/pdfx.dart';

import '../models/ink.dart';
import '../models/page_layout.dart';
import '../models/stylus_sample.dart';
import '../models/viewport_transform.dart';
import '../theme.dart';
import 'pdf_page_view.dart';

/// A fixed-chrome PDF surface with a single document transform.
///
/// Touch input pans and pinches the document. Pencil input is the only input
/// that creates ink. The two paths are deliberately separate: palm touches are
/// touch pointers, so they can scroll but can never draw.
class DocumentViewport extends StatefulWidget {
  const DocumentViewport({
    super.key,
    required this.document,
    required this.pageSizes,
    required this.ink,
    required this.tool,
    required this.onPageChanged,
    required this.onScaleChanged,
    required this.onInkCommitted,
    required this.onLiveInput,
  });

  final PdfDocument document;
  final List<Size> pageSizes;
  final InkDocument ink;
  final InkTool tool;
  final ValueChanged<int> onPageChanged;
  final ValueChanged<double> onScaleChanged;
  final Future<void> Function() onInkCommitted;
  final ValueChanged<StylusSample?> onLiveInput;

  @override
  State<DocumentViewport> createState() => DocumentViewportState();
}

class DocumentViewportState extends State<DocumentViewport>
    with SingleTickerProviderStateMixin {
  DocumentLayout? _layout;
  Size _viewportSize = Size.zero;
  ViewportTransform _transform = ViewportTransform.identity;

  int _currentPage = 0;
  double _lastReportedScale = 1;
  bool _layoutResetScheduled = false;

  final Map<int, Offset> _touches = <int, Offset>{};
  Offset? _lastTouchPosition;
  VelocityTracker _touchVelocity = VelocityTracker.withKind(
    PointerDeviceKind.touch,
  );
  bool _pinching = false;
  double _pinchStartDistance = 1;
  double _pinchStartScale = 1;

  Ticker? _flingTicker;
  Offset _flingVelocity = Offset.zero;
  Duration _lastFlingElapsed = Duration.zero;

  int? _stylusPointer;
  int? _stylusPage;
  InkTool? _activeTool;
  bool _eraserDirty = false;

  @override
  void didUpdateWidget(covariant DocumentViewport oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.tool != widget.tool) {
      _cancelActiveInput();
    }
  }

  @override
  void dispose() {
    _stopFling();
    super.dispose();
  }

  void resetZoom() {
    final layout = _layout;
    if (layout == null || layout.pages.isEmpty) {
      return;
    }
    final page = _clampPage(_currentPage, layout.pages.length);
    final top = layout.pages[page].rect.top;
    setState(() {
      _transform = ViewportTransform(
        scale: 1,
        offset: Offset(0, -top),
      ).clamped(viewport: _viewportSize, document: layout.size);
    });
    _reportTransform();
  }

  DocumentLayout _ensureLayout(Size size) {
    final existing = _layout;
    if (existing != null && _viewportSize == size) {
      return existing;
    }

    final layout = DocumentLayout.compute(
      pageSizes: widget.pageSizes,
      viewportSize: size,
    );
    final isFirstLayout = existing == null;
    _layout = layout;
    _viewportSize = size;

    if (isFirstLayout) {
      _transform = _transform.reset(
        viewport: size,
        document: layout.size,
      );
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted) {
          _reportTransform();
        }
      });
    } else if (!_layoutResetScheduled) {
      _layoutResetScheduled = true;
      WidgetsBinding.instance.addPostFrameCallback((_) {
        _layoutResetScheduled = false;
        if (!mounted) {
          return;
        }
        final page = _clampPage(_currentPage, layout.pages.length);
        final top = layout.pages.isEmpty ? 0.0 : layout.pages[page].rect.top;
        setState(() {
          _transform = ViewportTransform(
            scale: 1,
            offset: Offset(0, -top),
          ).clamped(viewport: _viewportSize, document: layout.size);
        });
        _reportTransform();
      });
    }

    return layout;
  }

  @override
  Widget build(BuildContext context) {
    return LayoutBuilder(
      builder: (BuildContext context, BoxConstraints constraints) {
        final size = constraints.biggest;
        final layout = _ensureLayout(size);
        final visibleDocument = Rect.fromLTWH(
          -_transform.offset.dx / _transform.scale,
          -_transform.offset.dy / _transform.scale,
          size.width / _transform.scale,
          size.height / _transform.scale,
        );
        final range = layout.mountedRange(visibleDocument);

        return ClipRect(
          child: Listener(
            behavior: HitTestBehavior.opaque,
            onPointerDown: _onPointerDown,
            onPointerMove: _onPointerMove,
            onPointerUp: _onPointerUp,
            onPointerCancel: _onPointerCancel,
            onPointerHover: _onPointerHover,
            child: Stack(
              children: <Widget>[
                const Positioned.fill(
                  child: ColoredBox(color: SlopColors.canvas),
                ),
                Transform(
                  alignment: Alignment.topLeft,
                  transform: Matrix4.identity()
                    ..translateByDouble(
                      _transform.offset.dx,
                      _transform.offset.dy,
                      0,
                      1,
                    )
                    ..scaleByDouble(
                      _transform.scale,
                      _transform.scale,
                      1,
                      1,
                    ),
                  child: SizedBox(
                    width: layout.size.width,
                    height: layout.size.height,
                    child: Stack(
                      children: <Widget>[
                        for (var index = range.first; index <= range.last; index++)
                          Positioned.fromRect(
                            key: ValueKey<String>('pdf-page-$index'),
                            rect: layout.pages[index].rect,
                            child: PdfPageView(
                              document: widget.document,
                              pageNumber: index + 1,
                              pageIndex: index,
                              logicalWidth: layout.pages[index].rect.width,
                              ink: widget.ink,
                            ),
                          ),
                      ],
                    ),
                  ),
                ),
              ],
            ),
          ),
        );
      },
    );
  }

  bool _isStylus(PointerDeviceKind kind) {
    return kind == PointerDeviceKind.stylus ||
        kind == PointerDeviceKind.invertedStylus;
  }

  void _onPointerDown(PointerDownEvent event) {
    if (_isStylus(event.kind)) {
      _stylusDown(event);
    } else {
      _touchDown(event);
    }
  }

  void _onPointerMove(PointerMoveEvent event) {
    if (_isStylus(event.kind)) {
      _stylusMove(event);
    } else {
      _touchMove(event);
    }
  }

  void _onPointerUp(PointerUpEvent event) {
    if (_isStylus(event.kind)) {
      _stylusUp(event);
    } else {
      _touchUp(event);
    }
  }

  void _onPointerCancel(PointerCancelEvent event) {
    if (_isStylus(event.kind)) {
      if (event.pointer == _stylusPointer) {
        _finishStylus(cancelled: true);
      }
    } else {
      _touchCancel(event);
    }
  }

  void _onPointerHover(PointerHoverEvent event) {
    if (_isStylus(event.kind) && _stylusPointer == null) {
      widget.onLiveInput(_sampleFromEvent(event));
    }
  }

  void _stylusDown(PointerDownEvent event) {
    if (_stylusPointer != null) {
      return;
    }
    final layout = _layout;
    if (layout == null) {
      return;
    }
    final documentPoint = _transform.screenToDoc(event.localPosition);
    final page = layout.pageAt(documentPoint);
    if (page == null) {
      return;
    }

    _stopFling();
    _touches.clear();
    _pinching = false;
    _lastTouchPosition = null;

    _stylusPointer = event.pointer;
    _stylusPage = page.index;
    final tool = event.kind == PointerDeviceKind.invertedStylus
        ? InkTool.eraser
        : widget.tool;
    _activeTool = tool;
    final normalized = page.clampedNormalizedPoint(documentPoint);

    if (tool == InkTool.eraser) {
      _eraserDirty = false;
      _eraseAt(page, normalized);
    } else {
      widget.ink.beginStroke(
        pageIndex: page.index,
        point: _pointFromEvent(event, normalized),
      );
    }
    widget.onLiveInput(_sampleFromEvent(event));
  }

  void _stylusMove(PointerMoveEvent event) {
    if (event.pointer != _stylusPointer) {
      return;
    }
    final page = _pageForIndex(_stylusPage);
    if (page == null) {
      return;
    }
    final documentPoint = _transform.screenToDoc(event.localPosition);
    final normalized = page.clampedNormalizedPoint(documentPoint);

    if (_activeTool == InkTool.eraser) {
      _eraseAt(page, normalized);
    } else {
      widget.ink.appendPoint(_pointFromEvent(event, normalized));
    }
    widget.onLiveInput(_sampleFromEvent(event));
  }

  void _stylusUp(PointerUpEvent event) {
    if (event.pointer != _stylusPointer) {
      return;
    }
    _finishStylus();
  }

  void _finishStylus({bool cancelled = false}) {
    final tool = _activeTool;
    if (tool == InkTool.pen) {
      if (cancelled) {
        widget.ink.cancelActive();
      } else if (widget.ink.endStroke() != null) {
        unawaited(widget.onInkCommitted());
      }
    } else if (tool == InkTool.eraser && _eraserDirty) {
      _eraserDirty = false;
      unawaited(widget.onInkCommitted());
    }

    _stylusPointer = null;
    _stylusPage = null;
    _activeTool = null;
    widget.onLiveInput(null);
  }

  void _cancelActiveInput() {
    if (_stylusPointer == null) {
      return;
    }
    _finishStylus(cancelled: true);
  }

  PageGeometry? _pageForIndex(int? index) {
    final layout = _layout;
    if (layout == null || index == null || index < 0 || index >= layout.pages.length) {
      return null;
    }
    return layout.pages[index];
  }

  int _clampPage(int page, int pageCount) {
    if (pageCount <= 0) {
      return 0;
    }
    if (page < 0) {
      return 0;
    }
    if (page >= pageCount) {
      return pageCount - 1;
    }
    return page;
  }

  void _eraseAt(PageGeometry page, Offset normalized) {
    final removed = widget.ink.eraseAt(
      pageIndex: page.index,
      normalizedPoint: normalized,
      radius: 0.02,
    );
    if (removed > 0) {
      _eraserDirty = true;
    }
  }

  void _touchDown(PointerDownEvent event) {
    if (_stylusPointer != null) {
      return;
    }
    _stopFling();
    _touches[event.pointer] = event.localPosition;

    if (_touches.length == 1) {
      _lastTouchPosition = event.localPosition;
      _pinching = false;
      _touchVelocity = VelocityTracker.withKind(event.kind);
      _touchVelocity.addPosition(event.timeStamp, event.localPosition);
    } else if (_touches.length == 2) {
      _beginPinch();
    }
  }

  void _touchMove(PointerMoveEvent event) {
    if (_stylusPointer != null || !_touches.containsKey(event.pointer)) {
      return;
    }
    _touches[event.pointer] = event.localPosition;

    if (_touches.length >= 2) {
      _updatePinch();
      return;
    }

    final last = _lastTouchPosition ?? event.localPosition;
    final delta = event.localPosition - last;
    _lastTouchPosition = event.localPosition;
    _touchVelocity.addPosition(event.timeStamp, event.localPosition);
    _applyPan(delta);
  }

  void _touchUp(PointerUpEvent event) {
    if (!_touches.containsKey(event.pointer)) {
      return;
    }
    final wasPinching = _pinching;
    _touches.remove(event.pointer);

    if (_touches.isEmpty) {
      _lastTouchPosition = null;
      _pinching = false;
      if (!wasPinching) {
        final velocity = _touchVelocity.getVelocity().pixelsPerSecond;
        _startFling(velocity);
      }
    } else if (_touches.length == 1) {
      _pinching = false;
      _lastTouchPosition = _touches.values.first;
      _touchVelocity = VelocityTracker.withKind(event.kind);
      _touchVelocity.addPosition(
        event.timeStamp,
        _lastTouchPosition!,
      );
    }
  }

  void _touchCancel(PointerCancelEvent event) {
    _touches.remove(event.pointer);
    if (_touches.isEmpty) {
      _lastTouchPosition = null;
      _pinching = false;
    }
  }

  void _beginPinch() {
    final points = _touches.values.take(2).toList();
    if (points.length < 2) {
      return;
    }
    _pinchStartDistance = math.max(
      1,
      (points[0] - points[1]).distance,
    );
    _pinchStartScale = _transform.scale;
    _pinching = true;
    _lastTouchPosition = null;
  }

  void _updatePinch() {
    final layout = _layout;
    final points = _touches.values.take(2).toList();
    if (layout == null || points.length < 2) {
      return;
    }

    final midpoint = (points[0] + points[1]) / 2;
    final distance = (points[0] - points[1]).distance;
    final targetScale = _pinchStartScale * (distance / _pinchStartDistance);

    _setTransform(
      _transform.zoomAt(
        focal: midpoint,
        targetScale: targetScale,
        viewport: _viewportSize,
        document: layout.size,
      ),
    );
  }

  void _applyPan(Offset delta) {
    final layout = _layout;
    if (layout == null) {
      return;
    }
    _setTransform(
      _transform.panBy(
        delta,
        viewport: _viewportSize,
        document: layout.size,
      ),
    );
  }

  void _setTransform(ViewportTransform next) {
    final layout = _layout;
    if (layout == null) {
      return;
    }
    final clamped = next.clamped(
      viewport: _viewportSize,
      document: layout.size,
    );
    if (clamped == _transform) {
      return;
    }
    setState(() {
      _transform = clamped;
    });
    _reportTransform();
  }

  void _reportTransform() {
    final layout = _layout;
    if (layout == null || _viewportSize.isEmpty) {
      return;
    }
    final center = _transform.screenToDoc(
      Offset(_viewportSize.width / 2, _viewportSize.height / 2),
    );
    final page = layout.nearestPageIndex(center);
    if (page != _currentPage) {
      _currentPage = page;
      widget.onPageChanged(page);
    }
    if ((_transform.scale - _lastReportedScale).abs() > 0.001) {
      _lastReportedScale = _transform.scale;
      widget.onScaleChanged(_transform.scale);
    }
  }

  void _startFling(Offset velocity) {
    _stopFling();
    if (velocity.distance < 350) {
      return;
    }
    _flingVelocity = velocity;
    _lastFlingElapsed = Duration.zero;
    _flingTicker = createTicker(_onFlingTick)..start();
  }

  void _onFlingTick(Duration elapsed) {
    final dt = (elapsed - _lastFlingElapsed).inMicroseconds / 1000000;
    _lastFlingElapsed = elapsed;
    if (dt <= 0) {
      return;
    }
    final frameDt = math.min(dt, 0.05);
    final layout = _layout;
    if (layout == null) {
      _stopFling();
      return;
    }

    final proposed = _transform.offset + _flingVelocity * frameDt;
    final clamped = ViewportTransform.clampOffset(
      proposed,
      _transform.scale,
      viewport: _viewportSize,
      document: layout.size,
    );
    if ((clamped.dx - proposed.dx).abs() > 0.5) {
      _flingVelocity = Offset(0, _flingVelocity.dy);
    }
    if ((clamped.dy - proposed.dy).abs() > 0.5) {
      _flingVelocity = Offset(_flingVelocity.dx, 0);
    }

    _setTransform(_transform.copyWith(offset: clamped));
    _flingVelocity *= math.exp(-4 * frameDt);
    if (_flingVelocity.distance < 40) {
      _stopFling();
    }
  }

  void _stopFling() {
    _flingTicker?.dispose();
    _flingTicker = null;
    _flingVelocity = Offset.zero;
  }

  InkPoint _pointFromEvent(PointerEvent event, Offset normalized) {
    return InkPoint(
      x: normalized.dx,
      y: normalized.dy,
      pressure: _pressureFromEvent(event),
      tilt: _tiltFromEvent(event),
    );
  }

  StylusSample _sampleFromEvent(PointerEvent event) {
    return StylusSample(
      pressure: _pressureFromEvent(event),
      tiltRadians: _tiltFromEvent(event) * (math.pi / 2),
      pressureSupported: event.pressureMax - event.pressureMin > 0.0001,
    );
  }

  double _pressureFromEvent(PointerEvent event) {
    final range = event.pressureMax - event.pressureMin;
    if (range > 0.0001) {
      return ((event.pressure - event.pressureMin) / range).clamp(0.0, 1.0);
    }
    if (event.pressure > 0) {
      return event.pressure.clamp(0.0, 1.0);
    }
    return 1;
  }

  double _tiltFromEvent(PointerEvent event) {
    return (event.tilt / (math.pi / 2)).clamp(0.0, 1.0);
  }
}
