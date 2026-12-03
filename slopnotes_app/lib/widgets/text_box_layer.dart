import 'dart:ui' show PointerDeviceKind;

import 'package:material_ui/material_ui.dart';

import '../models/workspace.dart';
import '../theme/slop_theme.dart';
import 'glass/glass.dart';

/// Ink-preset tokens used for on-canvas chrome when the host does not pass
/// its own [SlopTokens] (resolved once per paper brightness).
SlopTokens _canvasChromeTokens(bool darkPaper) => darkPaper
    ? (_darkChromeTokens ??= _resolveChromeTokens(Brightness.dark))
    : (_lightChromeTokens ??= _resolveChromeTokens(Brightness.light));
SlopTokens? _lightChromeTokens;
SlopTokens? _darkChromeTokens;
SlopTokens _resolveChromeTokens(Brightness b) => SlopTokens.resolve(
      surfaceMode: SlopSurfaceMode.system,
      shadeIndex: 0,
      themePreset: SlopThemePreset.ink,
      fontMode: SlopFontMode.sans,
      platformBrightness: b,
    );

/// Text boxes placed directly at clicked coordinates.
/// - No "Write a note" placeholder text.
/// - Repeated empty clicks leave only the last empty text box.
/// - Drag grip bar & width resize handle appear when active.
/// - Supports `fontFamily` (`sans`/`serif`/`mono`), checklist checkbox,
///   dark-paper contrast inversion, and empty-on-blur cleanup.
class TextBoxLayer extends StatelessWidget {
  const TextBoxLayer({
    super.key,
    required this.textBoxes,
    required this.activeId,
    required this.textModeActive,
    required this.inkToolActive,
    required this.selectedIds,
    required this.darkPaper,
    required this.onSelect,
    required this.onChanged,
    required this.onDelete,
    this.tokens,
  });

  final List<TextBoxItem> textBoxes;
  final String? activeId;
  final bool textModeActive;
  final bool inkToolActive;
  final Set<String> selectedIds;
  final bool darkPaper;
  final ValueChanged<String?> onSelect;
  final ValueChanged<TextBoxItem> onChanged;
  final ValueChanged<String> onDelete;

  /// Theme tokens for the selection accent and the glass format bar. Falls
  /// back to the ink preset (light or dark by [darkPaper]).
  final SlopTokens? tokens;

  static const Set<PointerDeviceKind> _nonStylus = <PointerDeviceKind>{
    PointerDeviceKind.touch,
    PointerDeviceKind.mouse,
    PointerDeviceKind.trackpad,
  };

  @override
  Widget build(BuildContext context) {
    final chrome = tokens ?? _canvasChromeTokens(darkPaper);
    TextBoxItem? activeItem;
    if (!inkToolActive && textModeActive && activeId != null) {
      for (final item in textBoxes) {
        if (item.id == activeId) {
          activeItem = item;
          break;
        }
      }
    }

    return IgnorePointer(
      ignoring: inkToolActive,
      child: Stack(
        clipBehavior: Clip.none,
        children: <Widget>[
          for (final item in textBoxes)
            Positioned(
              left: item.x,
              top: item.y,
              width: item.width + 6,
              child: _EditableTextBox(
                key: ValueKey<String>(item.id),
                item: item,
                isActive: activeId == item.id && textModeActive,
                inkToolActive: inkToolActive,
                isLassoSelected: selectedIds.contains(item.id),
                darkPaper: darkPaper,
                tokens: chrome,
                onTap: () {
                  if (!inkToolActive) onSelect(item.id);
                },
                onChanged: onChanged,
                onDelete: () => onDelete(item.id),
              ),
            ),
          if (activeItem != null)
            Positioned(
              left: activeItem.x < 4 ? 4.0 : activeItem.x,
              top: activeItem.y - 34 < 4 ? 4.0 : activeItem.y - 34,
              child: _TextBoxGripBar(
                item: activeItem,
                tokens: chrome,
                nonStylus: _nonStylus,
                onChanged: onChanged,
              ),
            ),
        ],
      ),
    );
  }
}

/// Floating glass format capsule above the active text box: a circular drag
/// knob, a font capsule that cycles sans / serif / mono, and a circular
/// checklist toggle.
class _TextBoxGripBar extends StatelessWidget {
  const _TextBoxGripBar({
    required this.item,
    required this.tokens,
    required this.nonStylus,
    required this.onChanged,
  });

  final TextBoxItem item;
  final SlopTokens tokens;
  final Set<PointerDeviceKind> nonStylus;
  final ValueChanged<TextBoxItem> onChanged;

  static const List<String> _fontOrder = <String>['sans', 'serif', 'mono'];

  String _previewFamily(String key) {
    switch (key) {
      case 'serif':
        return 'Newsreader';
      case 'mono':
        return 'JetBrains Mono';
      default:
        return 'Plus Jakarta Sans';
    }
  }

  @override
  Widget build(BuildContext context) {
    return GestureDetector(
      supportedDevices: nonStylus,
      onPanUpdate: (d) => onChanged(
        item.copyWith(x: item.x + d.delta.dx, y: item.y + d.delta.dy),
      ),
      child: GlassSurface(
        tokens: tokens,
        strong: true,
        radius: GlassMetrics.capsuleRadius,
        padding: const EdgeInsets.all(2),
        child: Material(
          type: MaterialType.transparency,
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: <Widget>[
              Tooltip(
                message: 'Drag text box',
                child: MouseRegion(
                  cursor: SystemMouseCursors.grab,
                  child: Container(
                    width: 24,
                    height: 24,
                    decoration: BoxDecoration(
                      color: tokens.surfaceSoft,
                      shape: BoxShape.circle,
                    ),
                    child: Icon(
                      Icons.drag_indicator,
                      size: 14,
                      color: tokens.textMuted,
                    ),
                  ),
                ),
              ),
              const SizedBox(width: 2),
              GlassPressable(
                tooltip: 'Change font',
                onPressed: () {
                  final idx = _fontOrder.indexOf(item.fontFamily);
                  final next = _fontOrder[(idx + 1) % _fontOrder.length];
                  onChanged(item.copyWith(fontFamily: next));
                },
                builder: (context, state) => Container(
                  height: 24,
                  padding: const EdgeInsets.symmetric(horizontal: 9),
                  alignment: Alignment.center,
                  decoration: BoxDecoration(
                    color: state.hovered || state.pressed
                        ? tokens.surfaceSoftHover
                        : Colors.transparent,
                    borderRadius:
                        BorderRadius.circular(GlassMetrics.capsuleRadius),
                    border: state.focused
                        ? Border.all(color: tokens.accent, width: 2)
                        : null,
                  ),
                  child: Text(
                    item.fontFamily.toUpperCase(),
                    style: TextStyle(
                      color: tokens.text,
                      fontFamily: _previewFamily(item.fontFamily),
                      fontSize: 10.5,
                      fontWeight: FontWeight.w700,
                      letterSpacing: 0.2,
                    ),
                  ),
                ),
              ),
              GlassOrb(
                tokens: tokens,
                tooltip: item.isChecklist ? 'Turn off checklist' : 'Make checklist',
                icon: Icons.checklist,
                size: 24,
                iconSize: 14,
                minTapTarget: 0,
                variant: GlassOrbVariant.plain,
                active: item.isChecklist,
                activeStyle: GlassOrbActiveStyle.accent,
                onPressed: () =>
                    onChanged(item.copyWith(isChecklist: !item.isChecklist)),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _EditableTextBox extends StatefulWidget {
  const _EditableTextBox({
    super.key,
    required this.item,
    required this.isActive,
    required this.inkToolActive,
    required this.isLassoSelected,
    required this.darkPaper,
    required this.tokens,
    required this.onTap,
    required this.onChanged,
    required this.onDelete,
  });

  final TextBoxItem item;
  final bool isActive;
  final bool inkToolActive;
  final bool isLassoSelected;
  final bool darkPaper;
  final SlopTokens tokens;
  final VoidCallback onTap;
  final ValueChanged<TextBoxItem> onChanged;
  final VoidCallback onDelete;

  @override
  State<_EditableTextBox> createState() => _EditableTextBoxState();
}

class _EditableTextBoxState extends State<_EditableTextBox> {
  static const Set<PointerDeviceKind> _nonStylus = <PointerDeviceKind>{
    PointerDeviceKind.touch,
    PointerDeviceKind.mouse,
    PointerDeviceKind.trackpad,
  };

  late final TextEditingController _controller;
  late final FocusNode _focusNode;
  bool _wasEdited = false;

  @override
  void initState() {
    super.initState();
    _controller = TextEditingController(text: widget.item.text);
    _focusNode = FocusNode(canRequestFocus: !widget.inkToolActive)
      ..addListener(_handleFocusChange);
    if (widget.item.text.trim().isNotEmpty) {
      _wasEdited = true;
    }
  }

  void _handleFocusChange() {
    if (!_focusNode.hasFocus &&
        _wasEdited &&
        _controller.text.trim().isEmpty) {
      widget.onDelete();
    }
  }

  @override
  void didUpdateWidget(covariant _EditableTextBox oldWidget) {
    super.didUpdateWidget(oldWidget);
    _focusNode.canRequestFocus = !widget.inkToolActive;
    if (widget.inkToolActive && _focusNode.hasFocus) {
      _focusNode.unfocus();
    }
    if (oldWidget.item.text != widget.item.text &&
        _controller.text != widget.item.text) {
      _controller.text = widget.item.text;
    }
  }

  @override
  void dispose() {
    _focusNode
      ..removeListener(_handleFocusChange)
      ..dispose();
    _controller.dispose();
    super.dispose();
  }

  String _resolveFontFamily(String key) {
    switch (key) {
      case 'serif':
        return 'Newsreader';
      case 'mono':
        return 'JetBrains Mono';
      default:
        return 'Plus Jakarta Sans';
    }
  }

  @override
  Widget build(BuildContext context) {
    final textColor = resolveStrokeRenderColor(
      hexToColor(widget.item.colorHex),
      isHighlighter: false,
      darkPaper: widget.darkPaper,
    );

    final accent = widget.tokens.accent;
    final borderColor = widget.isLassoSelected
        ? accent
        : (widget.isActive
            ? accent.withValues(alpha: 0.6)
            : Colors.transparent);

    final decoration = TextDecoration.combine(<TextDecoration>[
      if (widget.item.underline) TextDecoration.underline,
      if (widget.item.isChecklist && widget.item.checked)
        TextDecoration.lineThrough,
    ]);

    return Stack(
      children: <Widget>[
        Padding(
          padding: const EdgeInsets.only(right: 6),
          child: Container(
            padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 4),
            decoration: BoxDecoration(
              border: Border.all(color: borderColor, width: 1.2),
              borderRadius: BorderRadius.circular(10),
            ),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: <Widget>[
                if (widget.item.isChecklist)
                  GestureDetector(
                    supportedDevices: _nonStylus,
                    onTap: widget.inkToolActive
                        ? null
                        : () => widget.onChanged(
                              widget.item.copyWith(checked: !widget.item.checked),
                            ),
                    child: Padding(
                      padding: const EdgeInsets.only(right: 6, top: 2),
                      child: Icon(
                        widget.item.checked
                            ? Icons.check_box
                            : Icons.check_box_outline_blank,
                        size: 16,
                        color: widget.item.checked
                            ? accent
                            : textColor.withValues(alpha: 0.72),
                      ),
                    ),
                  ),
                Expanded(
                  child: TextField(
                    controller: _controller,
                    focusNode: _focusNode,
                    readOnly: widget.inkToolActive,
                    autofocus: widget.isActive && !widget.inkToolActive,
                    maxLines: null,
                    onTap: widget.inkToolActive ? null : widget.onTap,
                    onChanged: (val) {
                      _wasEdited = true;
                      widget.onChanged(widget.item.copyWith(text: val));
                    },
                    style: TextStyle(
                      color: (widget.item.isChecklist && widget.item.checked)
                          ? textColor.withValues(alpha: 0.55)
                          : textColor,
                      fontFamily: _resolveFontFamily(widget.item.fontFamily),
                      fontSize: widget.item.fontSize,
                      height: 1.45,
                      fontWeight:
                          widget.item.bold ? FontWeight.w700 : FontWeight.w400,
                      fontStyle: widget.item.italic
                          ? FontStyle.italic
                          : FontStyle.normal,
                      decoration: decoration,
                    ),
                    // Explicitly NO "Write a note" background/placeholder text.
                    decoration: const InputDecoration(
                      isDense: true,
                      border: InputBorder.none,
                      contentPadding: EdgeInsets.zero,
                    ),
                  ),
                ),
              ],
            ),
          ),
        ),
        if (widget.isActive && !widget.inkToolActive)
          Positioned(
            right: 0,
            top: 4,
            bottom: 4,
            child: Center(
              child: GestureDetector(
                supportedDevices: _nonStylus,
                onPanUpdate: (d) {
                  final nextW = (widget.item.width + d.delta.dx).clamp(140.0, 960.0);
                  widget.onChanged(widget.item.copyWith(width: nextW));
                },
                child: MouseRegion(
                  cursor: SystemMouseCursors.resizeLeftRight,
                  child: Container(
                    width: 8,
                    height: 22,
                    decoration: BoxDecoration(
                      color: accent,
                      borderRadius:
                          BorderRadius.circular(GlassMetrics.capsuleRadius),
                      border: Border.all(color: widget.tokens.paper, width: 1),
                      boxShadow: <BoxShadow>[
                        BoxShadow(
                          color: widget.tokens.glassShadowColor,
                          blurRadius: 5,
                          offset: const Offset(0, 2),
                        ),
                      ],
                    ),
                  ),
                ),
              ),
            ),
          ),
      ],
    );
  }
}
