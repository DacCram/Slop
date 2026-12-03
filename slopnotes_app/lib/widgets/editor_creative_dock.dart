import 'dart:math' as math;
import 'dart:ui' show ImageFilter;

import 'package:material_ui/material_ui.dart';

import '../models/ink.dart';
import '../models/settings.dart';
import '../models/workspace.dart';
import '../theme/slop_theme.dart';
import 'custom_color_picker.dart' show showCustomColorPicker;
import 'glass/glass.dart';
import 'template_tray.dart';

/// Labelled swatches from `ca6c104:src/notes/ink/types.ts`.
const List<({String label, String hex})> kDockInkSwatches =
    <({String label, String hex})>[
  (label: 'Black', hex: '#000000'),
  (label: 'Cobalt', hex: '#1D4ED8'),
  (label: 'Crimson', hex: '#DC2626'),
  (label: 'Forest', hex: '#15803D'),
];

const List<({String label, String hex})> kDockHighlighterSwatches =
    <({String label, String hex})>[
  (label: 'Lemon', hex: '#FFF200'),
  (label: 'Lime', hex: '#2EFF66'),
  (label: 'Pink', hex: '#FF4DA6'),
  (label: 'Cyan', hex: '#00E5FF'),
];

/// `VECTOR_SHAPE_OPTIONS` from `ca6c104:src/notes/views/EditorView.tsx`.
const List<({VectorShapeKind kind, String label, IconData icon})>
    kDockVectorShapes = <({VectorShapeKind kind, String label, IconData icon})>[
  (kind: VectorShapeKind.rect, label: 'Rectangle', icon: Icons.crop_square),
  (
    kind: VectorShapeKind.roundedRect,
    label: 'Rounded',
    icon: Icons.check_box_outline_blank_rounded,
  ),
  (
    kind: VectorShapeKind.ellipse,
    label: 'Circle / Oval',
    icon: Icons.circle_outlined,
  ),
  (
    kind: VectorShapeKind.triangle,
    label: 'Triangle',
    icon: Icons.change_history,
  ),
  (
    kind: VectorShapeKind.diamond,
    label: 'Diamond',
    icon: Icons.diamond_outlined,
  ),
  (kind: VectorShapeKind.line, label: 'Line', icon: Icons.horizontal_rule),
  (kind: VectorShapeKind.arrow, label: 'Arrow', icon: Icons.arrow_right_alt),
];

/// Transient popovers the rail can open (one at a time).
enum _DockPopover { none, colourSize, shapes, more }

/// Pencil-first tool rail ("ink on glass").
///
/// A capsule of glass orbs (vertical by default, so it sits under the
/// non-writing hand on the screen edge; horizontal on narrow screens):
/// undo, redo | hand, pen, highlighter, eraser, lasso, text | colour + size,
/// shapes & accounting | ruler, cleanup, to-dos, minimise. The active tool is
/// marked by the sliding glass bead. Eraser / lasso options appear in a
/// small capsule beside the rail next to the active tool; colour & size open
/// as an arc of colour circles around the colour orb plus a size capsule.
///
/// The class keeps its historical name (it replaced the website's bottom
/// `editor-creative-dock`); the editor decides where it is placed.
class EditorCreativeDock extends StatefulWidget {
  const EditorCreativeDock({
    super.key,
    required this.tokens,
    required this.settings,
    required this.activeTool,
    required this.canUndo,
    required this.canRedo,
    required this.onUndo,
    required this.onRedo,
    required this.onSelectTool,
    required this.onSettingsChanged,
    required this.onColorPicked,
    required this.onInsertShape,
    required this.onPlaceAccounting,
    required this.onPromoteSelection,
    required this.rulerVisible,
    required this.onToggleRuler,
    required this.openTodoCount,
    required this.onOpenTodos,
    this.closeSignal = 0,
    this.onPopoverOpened,
    this.axis = Axis.vertical,
    this.railOnRight = false,
  });

  final SlopTokens tokens;
  final SlopSettings settings;
  final InkTool activeTool;
  final bool canUndo;
  final bool canRedo;
  final VoidCallback onUndo;
  final VoidCallback onRedo;
  final ValueChanged<InkTool> onSelectTool;
  final ValueChanged<SlopSettings> onSettingsChanged;

  /// Applies a colour to the active tool (and recolours any selection).
  final ValueChanged<String> onColorPicked;
  final ValueChanged<VectorShapeKind> onInsertShape;
  final void Function(AccountingTemplateTileKind kind, Offset? globalDropPos)
      onPlaceAccounting;
  final void Function({required bool isMath}) onPromoteSelection;
  final bool rulerVisible;
  final VoidCallback onToggleRuler;
  final int openTodoCount;
  final VoidCallback onOpenTodos;

  /// Bumped by the editor on any outside pointer-down (website
  /// `closeAllPopovers`) to close the shapes sheet and colour/size ring.
  final int closeSignal;

  /// Called when the rail opens one of its popovers (colour ring, shapes,
  /// more) so the editor can close its own: one popover at a time.
  final VoidCallback? onPopoverOpened;

  /// [Axis.vertical] = edge rail (iPad / desktop); [Axis.horizontal] = bottom
  /// bar for narrow windows. Popovers open away from the screen edge.
  final Axis axis;

  /// Vertical rail sits on the right edge (`SlopSettings.toolRailSide`):
  /// the eraser / lasso option capsule then opens to the rail's left.
  final bool railOnRight;

  @override
  State<EditorCreativeDock> createState() => _EditorCreativeDockState();
}

/// Size/density of the rail. The rail picks the roomiest one that fits.
class _RailMetrics {
  const _RailMetrics({
    required this.orb,
    required this.hit,
    required this.spacing,
    required this.dividerMargin,
    required this.padding,
    required this.foldMore,
  });

  /// Visual orb diameter.
  final double orb;

  /// Square hit box per orb (also the bead size before inset).
  final double hit;
  final double spacing;
  final double dividerMargin;
  final double padding;

  /// Fold ruler / cleanup / to-dos into a "More tools" orb.
  final bool foldMore;

  double get dividerExtent => 1 + 2 * dividerMargin;

  static const comfortable = _RailMetrics(
    orb: 40,
    hit: 44,
    spacing: 2,
    dividerMargin: 6,
    padding: 5,
    foldMore: false,
  );
  static const compact = _RailMetrics(
    orb: 38,
    hit: 40,
    spacing: 0,
    dividerMargin: 4,
    padding: 4,
    foldMore: false,
  );
  static const tight = _RailMetrics(
    orb: 38,
    hit: 40,
    spacing: 0,
    dividerMargin: 4,
    padding: 4,
    foldMore: true,
  );
}

class _RailItem {
  const _RailItem(this.widget, this.extent, [this.id]);
  final Widget widget;
  final double extent;
  final String? id;
}

/// Height of the eraser / lasso option capsule slot beside the rail.
const double _kCtxSlot = 48;

class _EditorCreativeDockState extends State<EditorCreativeDock> {
  _DockPopover _popover = _DockPopover.none;
  bool _collapsed = false;

  @override
  void didUpdateWidget(covariant EditorCreativeDock oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.closeSignal != widget.closeSignal) {
      _popover = _DockPopover.none;
    }
  }

  SlopTokens get t => widget.tokens;
  SlopSettings get s => widget.settings;
  bool get _isEraser => widget.activeTool == InkTool.eraser;
  bool get _isLasso => widget.activeTool == InkTool.lasso;
  bool get _isHighlighter => widget.activeTool == InkTool.highlighter;

  double get _activeSize => _isEraser
      ? s.eraserThickness
      : (_isHighlighter ? s.highlighterThickness : s.penThickness);

  String get _activeColor => _isHighlighter ? s.highlighterColorHex : s.penColorHex;

  /// Website `inkOrHighlighterSwatches`: the ink set is offered for every
  /// tool except the highlighter (with the eraser it sets the pen colour).
  List<({String label, String hex})> get _swatches =>
      _isHighlighter ? kDockHighlighterSwatches : kDockInkSwatches;

  void _toggle(_DockPopover p) {
    final opening = _popover != p;
    setState(() => _popover = opening ? p : _DockPopover.none);
    if (opening) widget.onPopoverOpened?.call();
  }

  void _close() {
    if (_popover != _DockPopover.none) {
      setState(() => _popover = _DockPopover.none);
    }
  }

  void _selectTool(InkTool tool) {
    if (_popover == _DockPopover.shapes || _popover == _DockPopover.more) {
      setState(() => _popover = _DockPopover.none);
    }
    widget.onSelectTool(tool);
  }

  void _setThickness(double v) {
    final rounded = v.roundToDouble();
    if (_isEraser) {
      widget.onSettingsChanged(s.copyWith(eraserThickness: rounded));
    } else if (_isHighlighter) {
      widget.onSettingsChanged(s.copyWith(highlighterThickness: rounded));
    } else {
      widget.onSettingsChanged(s.copyWith(penThickness: rounded));
    }
  }

  Future<void> _pickCustomColor() async {
    final hex = await showCustomColorPicker(
      context: context,
      tokens: t,
      initialHex: _activeColor,
    );
    if (hex != null) widget.onColorPicked(hex);
  }

  // ---------------------------------------------------------------- build

  @override
  Widget build(BuildContext context) {
    if (_collapsed) {
      return GlassOrb(
        tokens: t,
        icon: Icons.palette_outlined,
        tooltip: 'Show Drawing Dock',
        size: GlassMetrics.orbLarge,
        blur: true,
        iconColor: t.accent,
        onPressed: () => setState(() => _collapsed = false),
      );
    }
    return Semantics(
      container: true,
      label: 'Drawing tools',
      child: LayoutBuilder(
        builder: (context, constraints) {
          final vertical = widget.axis == Axis.vertical;
          final avail = vertical ? constraints.maxHeight : constraints.maxWidth;
          return _buildRail(avail);
        },
      ),
    );
  }

  Widget _buildRail(double avail) {
    final vertical = widget.axis == Axis.vertical;
    var m = _RailMetrics.tight;
    var items = _railItems(m);
    var extent = _extentOf(items, m);
    for (final candidate in const <_RailMetrics>[
      _RailMetrics.comfortable,
      _RailMetrics.compact,
    ]) {
      final candItems = _railItems(candidate);
      final candExtent = _extentOf(candItems, candidate);
      if (!avail.isFinite || candExtent <= avail) {
        m = candidate;
        items = candItems;
        extent = candExtent;
        break;
      }
    }

    final tool = widget.activeTool;
    final toolInRail = tool != InkTool.shapes;
    Widget rail = GlassRail(
      tokens: t,
      axis: widget.axis,
      padding: EdgeInsets.all(m.padding),
      spacing: m.spacing,
      activeKey: toolInRail ? _toolKey(tool) : null,
      beadInset: EdgeInsets.all((m.hit - m.orb) / 2),
      children: <Widget>[for (final i in items) i.widget],
    );

    final scrolls = avail.isFinite && extent > avail;
    final shown = scrolls ? avail : extent;
    if (scrolls) {
      rail = ConstrainedBox(
        constraints: vertical
            ? BoxConstraints(maxHeight: avail)
            : BoxConstraints(maxWidth: avail),
        child: SingleChildScrollView(
          scrollDirection: widget.axis,
          child: rail,
        ),
      );
    }

    final ctx = _contextCapsule();
    if (ctx == null) return rail;

    if (!vertical) {
      return Column(
        mainAxisSize: MainAxisSize.min,
        children: <Widget>[
          SizedBox(height: _kCtxSlot, child: Center(widthFactor: 1, child: ctx)),
          const SizedBox(height: 6),
          rail,
        ],
      );
    }

    // Line the capsule up with the active tool's orb.
    final id = _isEraser ? 'eraser' : 'lasso';
    var offset = m.padding;
    var centre = shown / 2;
    for (final item in items) {
      if (item.id == id) {
        centre = offset + item.extent / 2;
        break;
      }
      offset += item.extent + m.spacing;
    }
    final top = (centre - _kCtxSlot / 2)
        .clamp(0.0, math.max(0.0, shown - _kCtxSlot))
        .toDouble();
    final ctxSlot = Padding(
      padding: EdgeInsets.only(top: top),
      child: SizedBox(
        height: _kCtxSlot,
        child: Center(widthFactor: 1, child: ctx),
      ),
    );
    const gap = SizedBox(width: 10);
    return Row(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.start,
      children: widget.railOnRight
          ? <Widget>[ctxSlot, gap, rail]
          : <Widget>[rail, gap, ctxSlot],
    );
  }

  double _extentOf(List<_RailItem> items, _RailMetrics m) {
    var total = 2 * m.padding;
    for (final i in items) {
      total += i.extent;
    }
    if (items.length > 1) total += (items.length - 1) * m.spacing;
    return total;
  }

  Key _toolKey(InkTool tool) => ValueKey<String>('dock-tool-${tool.name}');

  List<_RailItem> _railItems(_RailMetrics m) {
    final items = <_RailItem>[];
    void orb(Widget w, [String? id]) => items.add(_RailItem(w, m.hit, id));
    void divider() => items.add(
          _RailItem(
            GlassRailDivider(length: 20, margin: m.dividerMargin),
            m.dividerExtent,
          ),
        );

    GlassOrb plain({
      Key? key,
      IconData? icon,
      Widget Function(Color, double)? iconBuilder,
      Widget? child,
      required String tooltip,
      String? semanticLabel,
      required VoidCallback? onPressed,
      bool active = false,
      GlassOrbActiveStyle activeStyle = GlassOrbActiveStyle.tint,
      Widget? overlay,
      int badgeCount = 0,
      double? size,
      Color? iconColor,
    }) =>
        GlassOrb(
          key: key,
          tokens: t,
          icon: icon,
          iconBuilder: iconBuilder,
          size: size ?? m.orb,
          minTapTarget: m.hit,
          variant: GlassOrbVariant.plain,
          tooltip: tooltip,
          semanticLabel: semanticLabel,
          onPressed: onPressed,
          active: active,
          activeStyle: activeStyle,
          overlay: overlay,
          badgeCount: badgeCount,
          iconColor: iconColor,
          child: child,
        );

    Widget toolOrb(
      InkTool tool, {
      IconData? icon,
      Widget Function(Color, double)? iconBuilder,
      required String tooltip,
      Widget? overlay,
    }) =>
        plain(
          key: _toolKey(tool),
          icon: icon,
          iconBuilder: iconBuilder,
          tooltip: tooltip,
          active: widget.activeTool == tool,
          overlay: overlay,
          onPressed: () => _selectTool(tool),
        );

    // History.
    orb(plain(
      icon: Icons.undo_rounded,
      tooltip: 'Undo',
      onPressed: widget.canUndo ? widget.onUndo : null,
    ));
    orb(plain(
      icon: Icons.redo_rounded,
      tooltip: 'Redo',
      onPressed: widget.canRedo ? widget.onRedo : null,
    ));
    divider();

    // Tools (bead group).
    orb(toolOrb(InkTool.pan, icon: Icons.pan_tool_outlined, tooltip: 'Hand'));
    orb(toolOrb(
      InkTool.pen,
      icon: Icons.edit_outlined,
      tooltip: 'Pen',
      overlay: _colourDot(s.penColorHex),
    ));
    orb(toolOrb(
      InkTool.highlighter,
      icon: Icons.border_color_outlined,
      tooltip: 'Highlighter',
      overlay: _colourDot(s.highlighterColorHex),
    ));
    orb(
      toolOrb(
        InkTool.eraser,
        iconBuilder: (c, sz) => EraserGlyph(color: c, size: sz),
        tooltip: 'Eraser',
      ),
      'eraser',
    );
    orb(
      toolOrb(InkTool.lasso, icon: Icons.gesture, tooltip: 'Lasso'),
      'lasso',
    );
    orb(toolOrb(InkTool.text, icon: Icons.title, tooltip: 'Text'));
    divider();

    // Colour & size, shapes & accounting.
    final sizeOpen = _popover == _DockPopover.colourSize;
    orb(_AnchoredOverlay(
      open: sizeOpen,
      builder: _colourSizeOverlay,
      child: plain(
        tooltip: 'Stroke Size',
        semanticLabel: 'Colour and size',
        active: sizeOpen,
        activeStyle: GlassOrbActiveStyle.ring,
        onPressed: () => _toggle(_DockPopover.colourSize),
        child: CustomPaint(
          size: Size.square(m.orb * 0.62),
          painter: _ColourSizeGlyphPainter(
            color: _isEraser ? null : hexToColor(_activeColor),
            dot: _dotSize(_activeSize, preset: false),
            outline: t.text,
            hairline: !_isEraser && _lowContrast(hexToColor(_activeColor))
                ? t.textMuted
                : t.glassBorderStrong,
          ),
        ),
      ),
    ));
    final shapesOpen = _popover == _DockPopover.shapes;
    orb(_AnchoredOverlay(
      open: shapesOpen,
      builder: _shapesOverlay,
      child: plain(
        icon: Icons.category_outlined,
        tooltip: 'Shapes & Accounting',
        active: shapesOpen,
        activeStyle: GlassOrbActiveStyle.ring,
        onPressed: () => _toggle(_DockPopover.shapes),
        overlay: s.shapeSnapEnabled ? _accentPip() : null,
      ),
    ));
    divider();

    // More tools.
    if (m.foldMore) {
      final moreOpen = _popover == _DockPopover.more;
      orb(_AnchoredOverlay(
        open: moreOpen,
        builder: _moreOverlay,
        child: plain(
          icon: widget.axis == Axis.vertical
              ? Icons.more_vert_rounded
              : Icons.more_horiz_rounded,
          tooltip: 'More tools',
          active: moreOpen || widget.rulerVisible,
          activeStyle: GlassOrbActiveStyle.ring,
          badgeCount: widget.openTodoCount,
          onPressed: () => _toggle(_DockPopover.more),
        ),
      ));
    } else {
      orb(plain(
        icon: Icons.straighten,
        tooltip: 'Ruler',
        active: widget.rulerVisible,
        activeStyle: GlassOrbActiveStyle.ring,
        onPressed: widget.onToggleRuler,
      ));
      orb(plain(
        icon: Icons.auto_fix_high_outlined,
        tooltip: _cleanupTooltip,
        active: s.handwritingCleanupEnabled,
        activeStyle: GlassOrbActiveStyle.ring,
        onPressed: _toggleCleanup,
      ));
      orb(plain(
        icon: Icons.check_circle_outline_rounded,
        tooltip: 'To-dos',
        badgeCount: widget.openTodoCount,
        onPressed: widget.onOpenTodos,
      ));
    }
    orb(plain(
      icon: widget.axis == Axis.horizontal
          ? Icons.keyboard_double_arrow_down_rounded
          : (widget.railOnRight
              ? Icons.keyboard_double_arrow_right_rounded
              : Icons.keyboard_double_arrow_left_rounded),
      tooltip: 'Minimize Dock',
      size: GlassMetrics.orbSmall,
      iconColor: t.textMuted,
      onPressed: () => setState(() {
        _popover = _DockPopover.none;
        _collapsed = true;
      }),
    ));
    return items;
  }

  String get _cleanupTooltip => s.handwritingCleanupEnabled
      ? 'Live handwriting cleanup on'
      : 'Live handwriting cleanup off';

  void _toggleCleanup() => widget.onSettingsChanged(
        s.copyWith(handwritingCleanupEnabled: !s.handwritingCleanupEnabled),
      );

  /// True when [c] would vanish against the rail glass (black ink on the
  /// dark theme, white or pale ink on the light one).
  bool _lowContrast(Color c) =>
      (c.computeLuminance() - t.paper.computeLuminance()).abs() < 0.18;

  Widget _colourDot(String hex) {
    final c = hexToColor(hex);
    return Align(
      alignment: const Alignment(0.66, 0.66),
      child: Container(
        width: 9,
        height: 9,
        decoration: BoxDecoration(
          color: c,
          shape: BoxShape.circle,
          border: Border.all(
            color: _lowContrast(c) ? t.textMuted : t.paper,
            width: 1.5,
          ),
        ),
      ),
    );
  }

  Widget _accentPip() => Align(
        alignment: const Alignment(0.7, -0.7),
        child: Container(
          width: 7,
          height: 7,
          decoration: BoxDecoration(
            color: t.accent,
            shape: BoxShape.circle,
            border: Border.all(color: t.paper, width: 1),
          ),
        ),
      );

  // ------------------------------------------------- context option capsule

  Widget? _contextCapsule() {
    if (_isEraser) {
      return _ctxShell(<Widget>[
        BeadSelector<EraserMode>(
          tokens: t,
          trackStyle: BeadTrackStyle.none,
          thickness: 36,
          padding: EdgeInsets.zero,
          fontSize: 12.5,
          selected: s.eraserMode,
          onSelected: (v) =>
              widget.onSettingsChanged(s.copyWith(eraserMode: v)),
          options: const <BeadOption<EraserMode>>[
            BeadOption<EraserMode>(value: EraserMode.stroke, label: 'Stroke'),
            BeadOption<EraserMode>(value: EraserMode.pixel, label: 'Pixel'),
          ],
        ),
      ]);
    }
    if (_isLasso) {
      return _ctxShell(<Widget>[
        BeadSelector<LassoMode>(
          tokens: t,
          trackStyle: BeadTrackStyle.none,
          thickness: 36,
          padding: EdgeInsets.zero,
          fontSize: 12.5,
          iconSize: 15,
          selected: s.lassoMode,
          onSelected: (v) => widget.onSettingsChanged(s.copyWith(lassoMode: v)),
          options: const <BeadOption<LassoMode>>[
            BeadOption<LassoMode>(value: LassoMode.freeform, label: 'Freeform'),
            BeadOption<LassoMode>(
              value: LassoMode.rect,
              label: 'Rect',
              icon: Icons.crop_square,
            ),
          ],
        ),
        GlassRailDivider(
          tokens: t,
          axis: Axis.horizontal,
          length: 18,
          margin: 4,
        ),
        GlassCapsule(
          tokens: t,
          label: '→Text',
          variant: GlassCapsuleVariant.ghost,
          height: 36,
          fontSize: 12.5,
          minTapTarget: 0,
          semanticLabel: 'Turn selection into text',
          onPressed: () => widget.onPromoteSelection(isMath: false),
        ),
        GlassCapsule(
          tokens: t,
          label: '→Math',
          variant: GlassCapsuleVariant.ghost,
          height: 36,
          fontSize: 12.5,
          minTapTarget: 0,
          semanticLabel: 'Turn selection into math',
          onPressed: () => widget.onPromoteSelection(isMath: true),
        ),
      ]);
    }
    return null;
  }

  Widget _ctxShell(List<Widget> children) => GlassSurface(
        tokens: t,
        strong: true,
        radius: GlassMetrics.capsuleRadius,
        padding: const EdgeInsets.all(4),
        // Scrolls sideways only when a narrow window can't fit the lasso
        // options (phones in the horizontal layout).
        child: SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          child: Row(mainAxisSize: MainAxisSize.min, children: children),
        ),
      );

  // ------------------------------------------------------ overlay geometry

  /// Direction away from the screen edge the rail is docked to.
  AxisDirection _outward(Rect anchor, Size overlay) {
    if (widget.axis == Axis.vertical) {
      return anchor.center.dx <= overlay.width / 2
          ? AxisDirection.right
          : AxisDirection.left;
    }
    return anchor.center.dy >= overlay.height / 2
        ? AxisDirection.up
        : AxisDirection.down;
  }

  static Offset _unit(AxisDirection d) => switch (d) {
        AxisDirection.right => const Offset(1, 0),
        AxisDirection.left => const Offset(-1, 0),
        AxisDirection.up => const Offset(0, -1),
        AxisDirection.down => const Offset(0, 1),
      };

  static double _angle(AxisDirection d) => switch (d) {
        AxisDirection.right => 0,
        AxisDirection.left => math.pi,
        AxisDirection.up => -math.pi / 2,
        AxisDirection.down => math.pi / 2,
      };

  /// Distance from the orb centre to just past the rail's outer edge.
  static double _clearRail(Rect anchor, AxisDirection d) =>
      (axisDirectionToAxis(d) == Axis.horizontal ? anchor.width : anchor.height) /
          2 +
      16;

  Widget _placed(Offset point, AxisDirection dir, Widget child) =>
      Positioned.fill(
        child: CustomSingleChildLayout(
          delegate: _PlaceBesideDelegate(point: point, direction: dir),
          child: child,
        ),
      );

  // ------------------------------------------------------ colour and size

  Widget _colourSizeOverlay(BuildContext context, Rect anchor, Size overlay) {
    final dir = _outward(anchor, overlay);
    final c = anchor.center;
    final children = <Widget>[];
    final swatches = _swatches;
    const radius = 84.0;
    const band = 48.0;
    const hit = 44.0;
    final count = swatches.length + 1;
    final sweep = 0.18 * math.pi * (count - 1);
    final start = _angle(dir) - sweep / 2;
    final offsets = ColorRing.slotOffsets(
      count: count,
      radius: radius,
      startAngle: start,
      sweepAngle: sweep,
    );
    final active = _activeColor.toLowerCase();
    final isCustom = !swatches.any((sw) => sw.hex.toLowerCase() == active);

    children.add(
      Positioned.fill(
        child: IgnorePointer(
          child: _ArcTrack(
            tokens: t,
            center: c,
            radius: radius,
            band: band,
            start: start,
            sweep: sweep,
          ),
        ),
      ),
    );
    for (var i = 0; i < swatches.length; i++) {
      final sw = swatches[i];
      children.add(
        Positioned(
          left: c.dx + offsets[i].dx - hit / 2,
          top: c.dy + offsets[i].dy - hit / 2,
          width: hit,
          height: hit,
          child: _DockSwatch(
            key: ValueKey<String>('dock-swatch-$i'),
            tokens: t,
            label: sw.label,
            hex: sw.hex,
            selected: sw.hex.toLowerCase() == active,
            onTap: () => widget.onColorPicked(sw.hex),
          ),
        ),
      );
    }
    children.add(
      Positioned(
        left: c.dx + offsets.last.dx - hit / 2,
        top: c.dy + offsets.last.dy - hit / 2,
        width: hit,
        height: hit,
        child: Center(
          child: CustomColorSwatch(
            key: const ValueKey<String>('dock-swatch-custom'),
            tokens: t,
            size: 32,
            color: isCustom ? hexToColor(_activeColor) : null,
            selected: isCustom,
            onPressed: _pickCustomColor,
          ),
        ),
      ),
    );
    const reach = radius + band / 2 + 10;

    children.add(_placed(c + _unit(dir) * reach, dir, _sizeCapsule()));
    return _PopIn(child: Stack(children: children));
  }

  double _dotSize(double size, {required bool preset}) {
    final factor = _isEraser
        ? (preset ? 0.55 : 0.45)
        : (_isHighlighter ? (preset ? 0.5 : 0.45) : (preset ? 1.8 : 1.5));
    return math.min(18, math.max(4, size * factor));
  }

  Widget _sizeCapsule() {
    final presets = _isEraser
        ? const <double>[8, 16, 28]
        : (_isHighlighter ? const <double>[12, 20, 32] : const <double>[2, 4, 8]);
    final min = _isEraser ? 6.0 : (_isHighlighter ? 10.0 : 1.0);
    final max = _isEraser ? 48.0 : (_isHighlighter ? 40.0 : 16.0);
    final size = _activeSize.clamp(min, max).roundToDouble();
    final label = _isEraser
        ? 'Eraser size'
        : (_isHighlighter ? 'Highlighter size' : 'Pen size');
    final dotColor = _isEraser ? null : hexToColor(_activeColor);

    return LayoutBuilder(
      builder: (context, box) {
        // Full capsule needs ~440px; on narrow screens drop the label and
        // shorten the slider so it never overflows.
        final roomy = !box.maxWidth.isFinite || box.maxWidth >= 440;
        final sliderW = roomy
            ? 136.0
            : (box.maxWidth - 30 - 3 * 38 - 4 - 8 - 38).clamp(72.0, 136.0);
        return GlassSurface(
          tokens: t,
          strong: true,
          radius: GlassMetrics.capsuleRadius,
          padding: EdgeInsets.fromLTRB(roomy ? 16 : 8, 4, 14, 4),
          height: 48,
          child: Material(
            type: MaterialType.transparency,
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: <Widget>[
                if (roomy) ...<Widget>[
                  Text(
                    label,
                    style: TextStyle(
                      color: t.textMuted,
                      fontSize: 12.5,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                  const SizedBox(width: 8),
                ],
                for (final p in presets)
                  _SizePreset(
                    tokens: t,
                    tooltip: '${p.round()}px',
                    selected: size == p,
                    dot: _dotSize(p, preset: true),
                    color: dotColor,
                    onTap: () => _setThickness(p),
                  ),
                const SizedBox(width: 4),
                SizedBox(
                  width: sliderW,
                  height: 36,
                  child: SliderTheme(
                    data: SliderTheme.of(context).copyWith(
                      trackHeight: 4,
                      activeTrackColor: t.accent,
                      inactiveTrackColor: t.glassBorderStrong,
                      thumbColor: t.accent,
                      trackShape: const RoundedRectSliderTrackShape(),
                      thumbShape: const RoundSliderThumbShape(
                        enabledThumbRadius: 9,
                        elevation: 1,
                        pressedElevation: 2,
                      ),
                      overlayShape: SliderComponentShape.noOverlay,
                      showValueIndicator: ShowValueIndicator.never,
                    ),
                    child: Slider(
                      value: size,
                      min: min,
                      max: max,
                      divisions: (max - min).round(),
                      semanticFormatterCallback: (v) => '${v.round()} pixels',
                      onChanged: _setThickness,
                    ),
                  ),
                ),
                const SizedBox(width: 8),
                SizedBox(
                  width: 38,
                  child: Text(
                    '${size.round()}px',
                    textAlign: TextAlign.end,
                    style: TextStyle(
                      color: t.text,
                      fontSize: 12.5,
                      fontWeight: FontWeight.w600,
                      fontFeatures: const <FontFeature>[
                        FontFeature.tabularFigures(),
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

  // ------------------------------------------------- shapes and accounting

  Widget _shapesOverlay(BuildContext context, Rect anchor, Size overlay) {
    final dir = _outward(anchor, overlay);
    final point = anchor.center + _unit(dir) * _clearRail(anchor, dir);
    return _PopIn(
      child: Stack(
        children: <Widget>[
          _placed(
            point,
            dir,
            _shapesSheet(maxHeight: math.max(160, overlay.height - 24)),
          ),
        ],
      ),
    );
  }

  TextStyle get _sheetHeading => TextStyle(
        color: t.text,
        fontSize: 13.5,
        fontWeight: FontWeight.w600,
      );

  Widget _shapesSheet({required double maxHeight}) {
    final snap = s.shapeSnapEnabled;
    return GlassSheet(
      tokens: t,
      radius: GlassMetrics.popoverRadius,
      padding: const EdgeInsets.fromLTRB(14, 12, 14, 14),
      width: 300,
      child: ConstrainedBox(
        constraints: BoxConstraints(maxHeight: maxHeight - 26),
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: <Widget>[
              Row(
                children: <Widget>[
                  Expanded(
                    child: Text(
                      'Vector shapes',
                      style: _sheetHeading,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                    ),
                  ),
                  GlassCapsule(
                    tokens: t,
                    label: 'Hold-to-snap',
                    icon: snap
                        ? Icons.check_circle_rounded
                        : Icons.radio_button_unchecked_rounded,
                    selected: snap,
                    height: 32,
                    fontSize: 12,
                    tooltip: 'Hold-to-Snap: ${snap ? 'On' : 'Off'}',
                    semanticLabel: 'Hold to snap ${snap ? 'on' : 'off'}',
                    onPressed: () => widget.onSettingsChanged(
                      s.copyWith(shapeSnapEnabled: !snap),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 10),
              Wrap(
                spacing: 6,
                runSpacing: 6,
                children: <Widget>[
                  for (final opt in kDockVectorShapes)
                    GlassCapsule(
                      tokens: t,
                      label: opt.label,
                      icon: opt.icon,
                      height: 34,
                      fontSize: 12.5,
                      onPressed: () {
                        _close();
                        widget.onInsertShape(opt.kind);
                      },
                    ),
                ],
              ),
              const SizedBox(height: 14),
              Container(height: 1, color: t.glassBorder),
              const SizedBox(height: 12),
              // Heading and hint stack: side by side both were ellipsised
              // at the sheet's width.
              Text(
                'Accounting templates',
                style: _sheetHeading,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
              ),
              const SizedBox(height: 2),
              Text(
                'Tap or drag onto the page',
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: TextStyle(color: t.textSubtle, fontSize: 11.5),
              ),
              const SizedBox(height: 10),
              Center(
                child: TemplateTray(
                  tokens: t,
                  onPlace: (kind, pos) {
                    _close();
                    widget.onPlaceAccounting(kind, pos);
                  },
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  // ------------------------------------------------- more tools (folded)

  Widget _moreOverlay(BuildContext context, Rect anchor, Size overlay) {
    final dir = _outward(anchor, overlay);
    final point = anchor.center + _unit(dir) * _clearRail(anchor, dir);
    final count = widget.openTodoCount;
    return _PopIn(
      child: Stack(
        children: <Widget>[
          _placed(
            point,
            dir,
            GlassSheet(
              tokens: t,
              radius: GlassMetrics.popoverRadius,
              padding: const EdgeInsets.all(8),
              width: 236,
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: <Widget>[
                  GlassCapsule(
                    tokens: t,
                    label: 'Ruler',
                    icon: Icons.straighten,
                    tooltip: 'Ruler',
                    variant: GlassCapsuleVariant.ghost,
                    selected: widget.rulerVisible,
                    expand: true,
                    onPressed: widget.onToggleRuler,
                  ),
                  const SizedBox(height: 4),
                  GlassCapsule(
                    tokens: t,
                    label: 'Handwriting cleanup',
                    icon: Icons.auto_fix_high_outlined,
                    tooltip: _cleanupTooltip,
                    variant: GlassCapsuleVariant.ghost,
                    selected: s.handwritingCleanupEnabled,
                    expand: true,
                    onPressed: _toggleCleanup,
                  ),
                  const SizedBox(height: 4),
                  GlassCapsule(
                    tokens: t,
                    label: 'To-dos',
                    icon: Icons.check_circle_outline_rounded,
                    tooltip: 'To-dos',
                    variant: GlassCapsuleVariant.ghost,
                    expand: true,
                    trailing:
                        count > 0 ? GlassBadge(tokens: t, count: count) : null,
                    onPressed: () {
                      _close();
                      widget.onOpenTodos();
                    },
                  ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}

// ======================================================================
// Overlay plumbing
// ======================================================================

/// Shows [builder]'s content in the nearest [Overlay] while [open], with the
/// global rect of [child] (the anchor orb) resolved during layout so the
/// popover tracks the orb exactly. Hit-testing only reaches the popover
/// content, so canvas touches elsewhere fall through (and close it via the
/// editor's `closeSignal`).
class _AnchoredOverlay extends StatefulWidget {
  const _AnchoredOverlay({
    required this.open,
    required this.builder,
    required this.child,
  });

  final bool open;
  final Widget Function(BuildContext context, Rect anchor, Size overlay)
      builder;
  final Widget child;

  @override
  State<_AnchoredOverlay> createState() => _AnchoredOverlayState();
}

class _AnchoredOverlayState extends State<_AnchoredOverlay> {
  // Shown for the widget's whole life: OverlayPortalController.show/hide
  // may not be called during build (closeSignal arrives in didUpdateWidget),
  // so a closed popover simply builds nothing.
  final OverlayPortalController _controller = OverlayPortalController();

  @override
  void initState() {
    super.initState();
    _controller.show();
  }

  @override
  Widget build(BuildContext context) {
    return OverlayPortal.overlayChildLayoutBuilder(
      controller: _controller,
      overlayChildBuilder: (context, info) {
        if (!widget.open) return const SizedBox.shrink();
        final anchor = MatrixUtils.transformRect(
          info.childPaintTransform,
          Offset.zero & info.childSize,
        );
        return widget.builder(context, anchor, info.overlaySize);
      },
      child: widget.child,
    );
  }
}

/// Places its child beside [point] on the [direction] side (centred on the
/// cross axis), clamped [margin] inside the overlay.
class _PlaceBesideDelegate extends SingleChildLayoutDelegate {
  const _PlaceBesideDelegate({
    required this.point,
    required this.direction,
  });

  final Offset point;
  final AxisDirection direction;
  static const double margin = 12;

  @override
  BoxConstraints getConstraintsForChild(BoxConstraints constraints) =>
      BoxConstraints.loose(
        Size(
          math.max(0, constraints.maxWidth - margin * 2),
          math.max(0, constraints.maxHeight - margin * 2),
        ),
      );

  @override
  Offset getPositionForChild(Size size, Size child) {
    final (double x, double y) = switch (direction) {
      AxisDirection.right => (point.dx, point.dy - child.height / 2),
      AxisDirection.left => (point.dx - child.width, point.dy - child.height / 2),
      AxisDirection.up => (point.dx - child.width / 2, point.dy - child.height),
      AxisDirection.down => (point.dx - child.width / 2, point.dy),
    };
    return Offset(
      x.clamp(margin, math.max(margin, size.width - margin - child.width)),
      y.clamp(margin, math.max(margin, size.height - margin - child.height)),
    );
  }

  @override
  bool shouldRelayout(covariant _PlaceBesideDelegate old) =>
      old.point != point || old.direction != direction;
}

/// Fade-in for popovers (instant under reduced motion).
class _PopIn extends StatelessWidget {
  const _PopIn({required this.child});

  final Widget child;

  @override
  Widget build(BuildContext context) {
    final duration = GlassMetrics.motion(context, GlassMetrics.popover);
    if (duration == Duration.zero) return child;
    return TweenAnimationBuilder<double>(
      tween: Tween<double>(begin: 0, end: 1),
      duration: duration,
      curve: Curves.easeOutCubic,
      builder: (context, v, child) => Opacity(opacity: v, child: child),
      child: child,
    );
  }
}

// ======================================================================
// Pieces
// ======================================================================

/// One colour circle in the arc (keeps the website's `Label (#HEX)` tooltip).
class _DockSwatch extends StatelessWidget {
  const _DockSwatch({
    super.key,
    required this.tokens,
    required this.label,
    required this.hex,
    required this.selected,
    required this.onTap,
  });

  final SlopTokens tokens;
  final String label;
  final String hex;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return GlassPressable(
      onPressed: onTap,
      tooltip: '$label ($hex)',
      selected: selected,
      builder: (context, state) => SizedBox.expand(
        child: Center(
          child: ColorSwatchCircle(
            tokens: tokens,
            color: hexToColor(hex),
            size: 32,
            selected: selected,
            focused: state.focused,
          ),
        ),
      ),
    );
  }
}

/// Stroke-size preset: a small glass circle holding a dot of that size.
class _SizePreset extends StatelessWidget {
  const _SizePreset({
    required this.tokens,
    required this.tooltip,
    required this.selected,
    required this.dot,
    required this.color,
    required this.onTap,
  });

  final SlopTokens tokens;
  final String tooltip;
  final bool selected;
  final double dot;

  /// Dot colour; null draws a hollow dot (eraser).
  final Color? color;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final t = tokens;
    return GlassPressable(
      onPressed: onTap,
      tooltip: tooltip,
      selected: selected,
      builder: (context, state) => SizedBox.square(
        dimension: 38,
        child: Center(
          child: Container(
            width: 32,
            height: 32,
            decoration: BoxDecoration(
              shape: BoxShape.circle,
              color: state.hovered || selected ? t.surfaceRaised : t.glassOrb,
              border: Border.all(
                color: selected || state.focused ? t.accent : t.glassBorder,
                width: selected || state.focused ? 2 : 1,
              ),
            ),
            alignment: Alignment.center,
            child: Container(
              width: dot,
              height: dot,
              decoration: BoxDecoration(
                shape: BoxShape.circle,
                color: color,
                border: Border.all(
                  color: color == null ? t.text : t.glassBorderStrong,
                  width: color == null ? 1.5 : 0.5,
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// Glyph of the colour + size orb: a ring in the current colour around a
/// dot sized like the stroke. Hollow outline for the eraser.
class _ColourSizeGlyphPainter extends CustomPainter {
  const _ColourSizeGlyphPainter({
    required this.color,
    required this.dot,
    required this.outline,
    required this.hairline,
  });

  final Color? color;
  final double dot;
  final Color outline;
  final Color hairline;

  @override
  void paint(Canvas canvas, Size size) {
    final c = size.center(Offset.zero);
    final r = size.shortestSide / 2;
    final ink = color ?? outline;
    canvas.drawCircle(
      c,
      r - 1.25,
      Paint()
        ..style = PaintingStyle.stroke
        ..strokeWidth = 2.5
        ..color = ink,
    );
    canvas.drawCircle(
      c,
      r + 0.5,
      Paint()
        ..style = PaintingStyle.stroke
        ..strokeWidth = 1
        ..color = hairline,
    );
    final d = math.min(dot, (r - 4) * 2) / 2;
    if (color == null) {
      canvas.drawCircle(
        c,
        d,
        Paint()
          ..style = PaintingStyle.stroke
          ..strokeWidth = 1.5
          ..color = outline,
      );
    } else {
      canvas.drawCircle(c, d, Paint()..color = ink);
      canvas.drawCircle(
        c,
        d,
        Paint()
          ..style = PaintingStyle.stroke
          ..strokeWidth = 1
          ..color = hairline,
      );
    }
  }

  @override
  bool shouldRepaint(covariant _ColourSizeGlyphPainter old) =>
      old.color != color ||
      old.dot != dot ||
      old.outline != outline ||
      old.hairline != hairline;
}

/// Liquid-glass band behind the colour arc (blurred, translucent, hairline).
class _ArcTrack extends StatelessWidget {
  const _ArcTrack({
    required this.tokens,
    required this.center,
    required this.radius,
    required this.band,
    required this.start,
    required this.sweep,
  });

  final SlopTokens tokens;
  final Offset center;
  final double radius;
  final double band;
  final double start;
  final double sweep;

  Path _path() => _arcBandPath(center, radius, band, start, sweep);

  @override
  Widget build(BuildContext context) {
    final sigma = GlassMetrics.clampBlur(tokens.blurSigmaStrong);
    return Stack(
      children: <Widget>[
        Positioned.fill(
          child: CustomPaint(
            painter: _ArcShadowPainter(_path(), tokens.glassShadowColor),
          ),
        ),
        Positioned.fill(
          child: ClipPath(
            clipper: _PathClipper(_path()),
            child: BackdropFilter(
              filter: ImageFilter.blur(sigmaX: sigma, sigmaY: sigma),
              child: CustomPaint(
                painter: _ArcFillPainter(
                  path: _path(),
                  fill: tokens.glassStrong,
                  border: tokens.glassBorderStrong,
                ),
              ),
            ),
          ),
        ),
      ],
    );
  }
}

/// Annular sector with round end caps, centred on [radius] with width [band].
Path _arcBandPath(
  Offset c,
  double radius,
  double band,
  double start,
  double sweep,
) {
  final half = band / 2;
  final ro = radius + half;
  final ri = radius - half;
  final a1 = start;
  final a2 = start + sweep;
  Offset at(double r, double a) => c + Offset(r * math.cos(a), r * math.sin(a));
  return Path()
    ..moveTo(at(ro, a1).dx, at(ro, a1).dy)
    ..arcTo(Rect.fromCircle(center: c, radius: ro), a1, sweep, false)
    ..arcTo(
      Rect.fromCircle(center: at(radius, a2), radius: half),
      a2,
      math.pi,
      false,
    )
    ..arcTo(Rect.fromCircle(center: c, radius: ri), a2, -sweep, false)
    ..arcTo(
      Rect.fromCircle(center: at(radius, a1), radius: half),
      a1 + math.pi,
      math.pi,
      false,
    )
    ..close();
}

class _PathClipper extends CustomClipper<Path> {
  const _PathClipper(this.path);
  final Path path;

  @override
  Path getClip(Size size) => path;

  @override
  bool shouldReclip(covariant _PathClipper old) => old.path != path;
}

class _ArcFillPainter extends CustomPainter {
  const _ArcFillPainter({
    required this.path,
    required this.fill,
    required this.border,
  });

  final Path path;
  final Color fill;
  final Color border;

  @override
  void paint(Canvas canvas, Size size) {
    canvas.drawPath(path, Paint()..color = fill);
    canvas.drawPath(
      path,
      Paint()
        ..style = PaintingStyle.stroke
        ..strokeWidth = 1
        ..color = border,
    );
  }

  @override
  bool shouldRepaint(covariant _ArcFillPainter old) =>
      old.path != path || old.fill != fill || old.border != border;
}

class _ArcShadowPainter extends CustomPainter {
  const _ArcShadowPainter(this.path, this.color);
  final Path path;
  final Color color;

  @override
  void paint(Canvas canvas, Size size) {
    canvas.drawPath(
      path.shift(const Offset(0, 6)),
      Paint()
        ..color = color
        ..maskFilter = const MaskFilter.blur(BlurStyle.normal, 12),
    );
  }

  @override
  bool shouldRepaint(covariant _ArcShadowPainter old) =>
      old.path != path || old.color != color;
}

/// Lucide `Eraser` glyph (24x24 viewBox, 2px round strokes).
class EraserGlyph extends StatelessWidget {
  const EraserGlyph({super.key, required this.color, required this.size});

  final Color color;
  final double size;

  @override
  Widget build(BuildContext context) => CustomPaint(
        size: Size.square(size),
        painter: _EraserGlyphPainter(color),
      );
}

class _EraserGlyphPainter extends CustomPainter {
  _EraserGlyphPainter(this.color);

  final Color color;

  @override
  void paint(Canvas canvas, Size size) {
    final k = size.width / 24.0;
    canvas.scale(k);
    final paint = Paint()
      ..color = color
      ..style = PaintingStyle.stroke
      ..strokeWidth = 2
      ..strokeCap = StrokeCap.round
      ..strokeJoin = StrokeJoin.round;
    // m7 21-4.3-4.3c-1-1-1-2.5 0-3.4l9.6-9.6c1-1 2.5-1 3.4 0l5.6 5.6c1 1 1 2.5 0 3.4L13 21
    final body = Path()
      ..moveTo(7, 21)
      ..lineTo(2.7, 16.7)
      ..cubicTo(1.7, 15.7, 1.7, 14.2, 2.7, 13.3)
      ..lineTo(12.3, 3.7)
      ..cubicTo(13.3, 2.7, 14.8, 2.7, 15.7, 3.7)
      ..lineTo(21.3, 9.3)
      ..cubicTo(22.3, 10.3, 22.3, 11.8, 21.3, 12.7)
      ..lineTo(13, 21);
    canvas.drawPath(body, paint);
    canvas.drawLine(const Offset(22, 21), const Offset(7, 21), paint);
    canvas.drawLine(const Offset(5, 11), const Offset(14, 20), paint);
  }

  @override
  bool shouldRepaint(covariant _EraserGlyphPainter old) => old.color != color;
}
