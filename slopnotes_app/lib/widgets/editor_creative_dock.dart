import 'dart:math' as math;

import 'package:material_ui/material_ui.dart';

import '../models/ink.dart';
import '../models/settings.dart';
import '../models/workspace.dart';
import '../theme/slop_theme.dart';
import 'custom_color_picker.dart';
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
    icon: Icons.crop_square,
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

enum _DockSubmenu { none, eraser, lasso, shapes }

/// Bottom-centre creative dock, a port of the website's
/// `editor-creative-dock` (tool order, sub-pills above the dock, inline
/// swatches, thickness orb, shapes & accounting panel, minimise orb).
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
  /// `closeAllPopovers`) to close the shapes panel and thickness pill.
  final int closeSignal;

  @override
  State<EditorCreativeDock> createState() => _EditorCreativeDockState();
}

class _EditorCreativeDockState extends State<EditorCreativeDock> {
  _DockSubmenu _submenu = _DockSubmenu.none;
  bool _thicknessOpen = false;
  bool _collapsed = false;

  @override
  void didUpdateWidget(covariant EditorCreativeDock oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.closeSignal != widget.closeSignal) {
      _submenu = _DockSubmenu.none;
      _thicknessOpen = false;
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

  void _selectTool(InkTool tool) {
    setState(() => _submenu = _DockSubmenu.none);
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

  @override
  Widget build(BuildContext context) {
    final pills = <Widget>[
      if (!_collapsed && (_submenu == _DockSubmenu.eraser || _isEraser))
        _eraserPill(),
      if (!_collapsed && (_submenu == _DockSubmenu.lasso || _isLasso))
        _lassoPill(),
      if (!_collapsed && _submenu == _DockSubmenu.shapes) _shapesPanel(),
      if (!_collapsed && _thicknessOpen) _thicknessPill(),
    ];
    return Column(
      mainAxisSize: MainAxisSize.min,
      children: <Widget>[
        for (final pill in pills) ...<Widget>[pill, const SizedBox(height: 8)],
        if (_collapsed)
          SlopOrbButton(
            tokens: t,
            icon: Icons.palette_outlined,
            tooltip: 'Show Drawing Dock',
            size: 48,
            iconColor: t.accent,
            onTap: () => setState(() => _collapsed = false),
          )
        else
          _mainRow(context),
      ],
    );
  }

  Widget _divider() => Container(
        width: 1,
        height: 24,
        margin: const EdgeInsets.symmetric(horizontal: 2),
        color: t.glassBorder,
      );

  Widget _mainRow(BuildContext context) {
    final screenW = MediaQuery.sizeOf(context).width;
    final orb = screenW >= 640 ? 40.0 : 36.0;
    // Website: cleanup wand, Ruler and their divider are `hidden
    // min-[900px]:inline-flex`.
    final wide900 = screenW >= 900;
    const gap = SizedBox(width: 4);
    final swatches = _isHighlighter ? kDockHighlighterSwatches : kDockInkSwatches;
    final active = _activeColor.toLowerCase();
    return SlopGlassCard(
      tokens: t,
      strong: true,
      borderRadius: 999,
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 6),
      child: ConstrainedBox(
        constraints: BoxConstraints(
          maxWidth: MediaQuery.sizeOf(context).width - 24,
        ),
        child: SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: <Widget>[
              SlopOrbButton(
                tokens: t,
                icon: Icons.undo,
                tooltip: 'Undo',
                size: orb,
                disabledOpacity: 0.35,
                onTap: widget.canUndo ? widget.onUndo : null,
              ),
              gap,
              SlopOrbButton(
                tokens: t,
                icon: Icons.redo,
                tooltip: 'Redo',
                size: orb,
                disabledOpacity: 0.35,
                onTap: widget.canRedo ? widget.onRedo : null,
              ),
              _divider(),
              SlopOrbButton(
                tokens: t,
                icon: Icons.pan_tool_outlined,
                tooltip: 'Hand',
                size: orb,
                active: widget.activeTool == InkTool.pan,
                onTap: () => _selectTool(InkTool.pan),
              ),
              gap,
              SlopOrbButton(
                tokens: t,
                icon: Icons.edit_outlined,
                tooltip: 'Pen',
                size: orb,
                active: widget.activeTool == InkTool.pen,
                onTap: () => _selectTool(InkTool.pen),
                overlay: Align(
                  alignment: const Alignment(0.62, 0.62),
                  child: Container(
                    width: 8,
                    height: 8,
                    decoration: BoxDecoration(
                      color: hexToColor(s.penColorHex),
                      shape: BoxShape.circle,
                      border: Border.all(
                        color: Colors.white.withValues(alpha: 0.7),
                      ),
                    ),
                  ),
                ),
              ),
              gap,
              SlopOrbButton(
                tokens: t,
                icon: Icons.highlight,
                tooltip: 'Highlighter',
                size: orb,
                active: _isHighlighter,
                activeColor: hexToColor(s.highlighterColorHex),
                iconColor: _isHighlighter ? const Color(0xFF141413) : null,
                onTap: () => _selectTool(InkTool.highlighter),
              ),
              gap,
              SlopOrbButton(
                tokens: t,
                icon: Icons.auto_fix_normal,
                iconBuilder: (c, sz) => EraserGlyph(color: c, size: sz),
                tooltip: 'Eraser',
                size: orb,
                active: _isEraser,
                useAccentFill: true,
                onTap: () {
                  if (!_isEraser) {
                    _selectTool(InkTool.eraser);
                  } else {
                    setState(() => _submenu = _submenu == _DockSubmenu.eraser
                        ? _DockSubmenu.none
                        : _DockSubmenu.eraser);
                  }
                },
              ),
              gap,
              SlopOrbButton(
                tokens: t,
                icon: Icons.gesture,
                tooltip: 'Lasso',
                size: orb,
                active: _isLasso,
                onTap: () {
                  if (!_isLasso) {
                    _selectTool(InkTool.lasso);
                  } else {
                    setState(() => _submenu = _submenu == _DockSubmenu.lasso
                        ? _DockSubmenu.none
                        : _DockSubmenu.lasso);
                  }
                },
              ),
              gap,
              SlopOrbButton(
                tokens: t,
                icon: Icons.title,
                tooltip: 'Text',
                size: orb,
                active: widget.activeTool == InkTool.text,
                onTap: () => _selectTool(InkTool.text),
              ),
              _divider(),
              Padding(
                padding: const EdgeInsets.symmetric(horizontal: 4),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: <Widget>[
                    for (final sw in swatches) ...<Widget>[
                      _swatchDot(sw.label, sw.hex, sw.hex.toLowerCase() == active),
                      const SizedBox(width: 6),
                    ],
                    Tooltip(
                      message: 'Custom colour',
                      child: GestureDetector(
                        onTap: _pickCustomColor,
                        child: Container(
                          width: 24,
                          height: 24,
                          decoration: BoxDecoration(
                            shape: BoxShape.circle,
                            border: Border.all(color: t.glassBorder),
                            gradient: const SweepGradient(
                              colors: <Color>[
                                Color(0xFFD97757),
                                Color(0xFFEAB308),
                                Color(0xFF22C55E),
                                Color(0xFF3B82F6),
                                Color(0xFF8B5CF6),
                                Color(0xFFD97757),
                              ],
                            ),
                          ),
                        ),
                      ),
                    ),
                  ],
                ),
              ),
              gap,
              _thicknessOrb(orb),
              if (wide900) _divider() else gap,
              SlopOrbButton(
                tokens: t,
                icon: Icons.category_outlined,
                tooltip: 'Shapes & Accounting',
                size: orb,
                active: _submenu == _DockSubmenu.shapes || s.shapeSnapEnabled,
                useAccentFill: _submenu == _DockSubmenu.shapes,
                iconColor: (_submenu == _DockSubmenu.shapes || s.shapeSnapEnabled)
                    ? null
                    : t.textMuted,
                onTap: () => setState(() {
                  _thicknessOpen = false;
                  _submenu = _submenu == _DockSubmenu.shapes
                      ? _DockSubmenu.none
                      : _DockSubmenu.shapes;
                }),
              ),
              if (wide900) ...<Widget>[
              gap,
              SlopOrbButton(
                tokens: t,
                icon: Icons.auto_fix_high,
                tooltip: s.handwritingCleanupEnabled
                    ? 'Live handwriting cleanup on'
                    : 'Live handwriting cleanup off',
                size: orb,
                active: s.handwritingCleanupEnabled,
                iconColor: s.handwritingCleanupEnabled ? null : t.textMuted,
                onTap: () => widget.onSettingsChanged(
                  s.copyWith(
                    handwritingCleanupEnabled: !s.handwritingCleanupEnabled,
                  ),
                ),
              ),
              gap,
              SlopOrbButton(
                tokens: t,
                icon: Icons.straighten,
                tooltip: 'Ruler',
                size: orb,
                active: widget.rulerVisible,
                useAccentFill: true,
                iconColor: widget.rulerVisible ? null : t.textMuted,
                onTap: widget.onToggleRuler,
              ),
              ],
              gap,
              SlopOrbButton(
                tokens: t,
                icon: Icons.check_box_outlined,
                tooltip: 'To-dos',
                size: orb,
                badgeCount: widget.openTodoCount,
                onTap: widget.onOpenTodos,
              ),
              gap,
              SlopOrbButton(
                tokens: t,
                icon: Icons.expand_more,
                tooltip: 'Minimize Dock',
                size: 32,
                iconColor: t.textMuted,
                onTap: () => setState(() {
                  _thicknessOpen = false;
                  _submenu = _DockSubmenu.none;
                  _collapsed = true;
                }),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _swatchDot(String label, String hex, bool selected) {
    return Tooltip(
      message: '$label ($hex)',
      child: GestureDetector(
        onTap: () => widget.onColorPicked(hex),
        child: AnimatedScale(
          scale: selected ? 1.1 : 1.0,
          duration: const Duration(milliseconds: 140),
          child: Container(
            width: 24,
            height: 24,
            decoration: BoxDecoration(
              color: hexToColor(hex),
              shape: BoxShape.circle,
              border: Border.all(
                color: selected ? t.ink : Colors.white.withValues(alpha: 0.6),
                width: 2,
              ),
              boxShadow: selected
                  ? <BoxShadow>[
                      BoxShadow(
                        color: t.accent.withValues(alpha: 0.4),
                        spreadRadius: 2,
                      ),
                    ]
                  : null,
            ),
          ),
        ),
      ),
    );
  }

  double _dotSize(double size, {required bool preset}) {
    final factor = _isEraser
        ? (preset ? 0.55 : 0.45)
        : (_isHighlighter ? (preset ? 0.5 : 0.45) : (preset ? 1.8 : 1.5));
    return math.min(18, math.max(4, size * factor));
  }

  Widget _thicknessOrb(double orb) {
    final dot = _dotSize(_activeSize, preset: false);
    return Tooltip(
      message: 'Stroke Size',
      child: GestureDetector(
        onTap: () => setState(() => _thicknessOpen = !_thicknessOpen),
        child: Container(
          width: orb,
          height: orb,
          decoration: BoxDecoration(
            color: t.glassOrb,
            shape: BoxShape.circle,
            border: Border.all(
              color: _thicknessOpen ? t.accent : t.glassBorder,
              width: _thicknessOpen ? 2 : 1,
            ),
          ),
          alignment: Alignment.center,
          child: Container(
            width: dot,
            height: dot,
            decoration: BoxDecoration(color: t.ink, shape: BoxShape.circle),
          ),
        ),
      ),
    );
  }

  Widget _segment(String label, bool selected, VoidCallback onTap,
      {IconData? icon}) {
    return GestureDetector(
      onTap: onTap,
      child: AnimatedContainer(
        duration: const Duration(milliseconds: 160),
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
        decoration: BoxDecoration(
          color: selected ? t.activeBg : Colors.transparent,
          borderRadius: BorderRadius.circular(999),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: <Widget>[
            if (icon != null) ...<Widget>[
              Icon(icon, size: 12, color: selected ? t.activeInk : t.textMuted),
              const SizedBox(width: 4),
            ],
            Text(
              label,
              style: TextStyle(
                color: selected ? t.activeInk : t.textMuted,
                fontSize: 12,
                fontWeight: FontWeight.w500,
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _pill(List<Widget> children) => SlopGlassCard(
        tokens: t,
        strong: true,
        borderRadius: 999,
        padding: const EdgeInsets.all(4),
        child: Row(mainAxisSize: MainAxisSize.min, children: children),
      );

  Widget _eraserPill() => _pill(<Widget>[
        _segment(
          'Stroke',
          s.eraserMode == EraserMode.stroke,
          () => widget.onSettingsChanged(
            s.copyWith(eraserMode: EraserMode.stroke),
          ),
        ),
        _segment(
          'Pixel',
          s.eraserMode == EraserMode.pixel,
          () => widget.onSettingsChanged(
            s.copyWith(eraserMode: EraserMode.pixel),
          ),
        ),
      ]);

  Widget _textAction(String label, VoidCallback onTap) => GestureDetector(
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
          child: Text(
            label,
            style: TextStyle(
              color: t.ink,
              fontSize: 11,
              fontWeight: FontWeight.w500,
            ),
          ),
        ),
      );

  Widget _lassoPill() => _pill(<Widget>[
        _segment(
          'Freeform',
          s.lassoMode == LassoMode.freeform,
          () => widget.onSettingsChanged(
            s.copyWith(lassoMode: LassoMode.freeform),
          ),
        ),
        _segment(
          'Rect',
          s.lassoMode == LassoMode.rect,
          () => widget.onSettingsChanged(s.copyWith(lassoMode: LassoMode.rect)),
          icon: Icons.crop_square,
        ),
        Container(
          width: 1,
          height: 14,
          margin: const EdgeInsets.symmetric(horizontal: 2),
          color: t.glassBorder,
        ),
        _textAction('→Text', () => widget.onPromoteSelection(isMath: false)),
        _textAction('→Math', () => widget.onPromoteSelection(isMath: true)),
      ]);

  TextStyle get _monoLabel => TextStyle(
        color: t.textSubtle,
        fontSize: 10,
        letterSpacing: 0.8,
        fontFamily: t.monoFontFamily,
      );

  Widget _shapesPanel() {
    final width = math.min(MediaQuery.sizeOf(context).width * 0.94, 440.0);
    return SizedBox(
      width: width,
      child: SlopGlassCard(
        tokens: t,
        strong: true,
        borderRadius: 26,
        padding: const EdgeInsets.all(12),
        child: Material(
          type: MaterialType.transparency,
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: <Widget>[
              Padding(
                padding: const EdgeInsets.symmetric(horizontal: 4),
                child: Row(
                  children: <Widget>[
                    Expanded(
                      child: Text(
                        'VECTOR SHAPES',
                        style: _monoLabel,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                      ),
                    ),
                    GestureDetector(
                      onTap: () => widget.onSettingsChanged(
                        s.copyWith(shapeSnapEnabled: !s.shapeSnapEnabled),
                      ),
                      child: Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 10,
                          vertical: 2,
                        ),
                        decoration: BoxDecoration(
                          color: s.shapeSnapEnabled ? t.activeBg : t.surfaceSoft,
                          borderRadius: BorderRadius.circular(999),
                        ),
                        child: Text(
                          'Hold-to-Snap: ${s.shapeSnapEnabled ? 'On' : 'Off'}',
                          style: TextStyle(
                            color: s.shapeSnapEnabled ? t.activeInk : t.textMuted,
                            fontSize: 11,
                            fontWeight: FontWeight.w500,
                          ),
                        ),
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 10),
              Wrap(
                spacing: 6,
                runSpacing: 6,
                children: <Widget>[
                  for (final opt in kDockVectorShapes)
                    InkWell(
                      borderRadius: BorderRadius.circular(999),
                      onTap: () {
                        setState(() => _submenu = _DockSubmenu.none);
                        widget.onInsertShape(opt.kind);
                      },
                      child: Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 10,
                          vertical: 6,
                        ),
                        decoration: BoxDecoration(
                          color: t.surfaceSoft,
                          borderRadius: BorderRadius.circular(999),
                        ),
                        child: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: <Widget>[
                            Icon(opt.icon, size: 14, color: t.ink),
                            const SizedBox(width: 6),
                            Text(
                              opt.label,
                              style: TextStyle(
                                color: t.ink,
                                fontSize: 11,
                                fontWeight: FontWeight.w500,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                ],
              ),
              const SizedBox(height: 10),
              Container(height: 1, color: t.glassBorder),
              const SizedBox(height: 10),
              Padding(
                padding: const EdgeInsets.symmetric(horizontal: 4),
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.end,
                  children: <Widget>[
                    Flexible(
                      child: Text(
                        'ACCOUNTING TEMPLATES',
                        style: _monoLabel,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                      ),
                    ),
                    const SizedBox(width: 8),
                    Flexible(
                      child: Text(
                        'Tap or drag onto the page',
                        textAlign: TextAlign.end,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(color: t.textSubtle, fontSize: 10),
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 10),
              TemplateTray(
                tokens: t,
                onPlace: (kind, pos) {
                  setState(() => _submenu = _DockSubmenu.none);
                  widget.onPlaceAccounting(kind, pos);
                },
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _thicknessPill() {
    final presets = _isEraser
        ? const <double>[8, 16, 28]
        : (_isHighlighter ? const <double>[12, 20, 32] : const <double>[2, 4, 8]);
    final min = _isEraser ? 6.0 : (_isHighlighter ? 10.0 : 1.0);
    final max = _isEraser ? 48.0 : (_isHighlighter ? 40.0 : 16.0);
    final size = _activeSize.clamp(min, max).roundToDouble();
    return SlopGlassCard(
      tokens: t,
      strong: true,
      borderRadius: 999,
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 6),
      child: Material(
        type: MaterialType.transparency,
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: <Widget>[
            Text(
              (_isEraser ? 'Eraser' : (_isHighlighter ? 'Highlight' : 'Pen'))
                  .toUpperCase(),
              style: _monoLabel,
            ),
            const SizedBox(width: 10),
            for (final p in presets) ...<Widget>[
              Tooltip(
                message: '${p.round()}px',
                child: GestureDetector(
                  onTap: () => _setThickness(p),
                  child: Container(
                    width: 32,
                    height: 32,
                    decoration: BoxDecoration(
                      color: t.glassOrb,
                      shape: BoxShape.circle,
                      border: Border.all(
                        color: size == p ? t.accent : t.glassBorder,
                        width: size == p ? 2 : 1,
                      ),
                    ),
                    alignment: Alignment.center,
                    child: Container(
                      width: _dotSize(p, preset: true),
                      height: _dotSize(p, preset: true),
                      decoration: BoxDecoration(
                        color: t.ink,
                        shape: BoxShape.circle,
                      ),
                    ),
                  ),
                ),
              ),
              const SizedBox(width: 6),
            ],
            SizedBox(
              width: 112,
              child: SliderTheme(
                data: SliderTheme.of(context).copyWith(
                  trackHeight: 3,
                  thumbShape: const RoundSliderThumbShape(
                    enabledThumbRadius: 7,
                  ),
                  overlayShape: SliderComponentShape.noOverlay,
                ),
                child: Slider(
                  value: size,
                  min: min,
                  max: max,
                  divisions: (max - min).round(),
                  activeColor: t.accent,
                  onChanged: _setThickness,
                ),
              ),
            ),
            const SizedBox(width: 6),
            SizedBox(
              width: 36,
              child: Text(
                '${size.round()}px',
                style: TextStyle(
                  color: t.textMuted,
                  fontSize: 11,
                  fontFamily: t.monoFontFamily,
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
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
