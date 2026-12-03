import 'dart:ui' show PointerDeviceKind;

import 'package:material_ui/material_ui.dart';

import '../models/workspace.dart';
import '../theme/slop_theme.dart';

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

  static const Set<PointerDeviceKind> _nonStylus = <PointerDeviceKind>{
    PointerDeviceKind.touch,
    PointerDeviceKind.mouse,
    PointerDeviceKind.trackpad,
  };

  @override
  Widget build(BuildContext context) {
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
              top: activeItem.y - 24 < 4 ? 4.0 : activeItem.y - 24,
              child: _TextBoxGripBar(
                item: activeItem,
                darkPaper: darkPaper,
                nonStylus: _nonStylus,
                onChanged: onChanged,
              ),
            ),
        ],
      ),
    );
  }
}

class _TextBoxGripBar extends StatelessWidget {
  const _TextBoxGripBar({
    required this.item,
    required this.darkPaper,
    required this.nonStylus,
    required this.onChanged,
  });

  final TextBoxItem item;
  final bool darkPaper;
  final Set<PointerDeviceKind> nonStylus;
  final ValueChanged<TextBoxItem> onChanged;

  @override
  Widget build(BuildContext context) {
    final textColor = resolveStrokeRenderColor(
      hexToColor(item.colorHex),
      isHighlighter: false,
      darkPaper: darkPaper,
    );
    return GestureDetector(
      supportedDevices: nonStylus,
      onPanUpdate: (d) => onChanged(
        item.copyWith(x: item.x + d.delta.dx, y: item.y + d.delta.dy),
      ),
      child: Material(
        color: Colors.transparent,
        child: Container(
          height: 20,
          padding: const EdgeInsets.symmetric(horizontal: 6),
          decoration: BoxDecoration(
            color: darkPaper ? const Color(0xE623221F) : const Color(0xF5FCFBF8),
            borderRadius: BorderRadius.circular(999),
            border: Border.all(
              color: const Color(0xFFD97757).withValues(alpha: 0.45),
            ),
          ),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: <Widget>[
              Icon(
                Icons.drag_indicator,
                size: 13,
                color: textColor.withValues(alpha: 0.72),
              ),
              const SizedBox(width: 4),
              InkWell(
                onTap: () {
                  const order = <String>['sans', 'serif', 'mono'];
                  final idx = order.indexOf(item.fontFamily);
                  final next = order[(idx + 1) % order.length];
                  onChanged(item.copyWith(fontFamily: next));
                },
                child: Text(
                  item.fontFamily.toUpperCase(),
                  style: TextStyle(
                    color: textColor,
                    fontSize: 9.5,
                    fontWeight: FontWeight.w700,
                  ),
                ),
              ),
              const SizedBox(width: 4),
              InkWell(
                onTap: () =>
                    onChanged(item.copyWith(isChecklist: !item.isChecklist)),
                child: Icon(
                  Icons.checklist,
                  size: 13,
                  color: item.isChecklist
                      ? const Color(0xFFD97757)
                      : textColor.withValues(alpha: 0.72),
                ),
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
    required this.onTap,
    required this.onChanged,
    required this.onDelete,
  });

  final TextBoxItem item;
  final bool isActive;
  final bool inkToolActive;
  final bool isLassoSelected;
  final bool darkPaper;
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

    final borderColor = widget.isLassoSelected
        ? const Color(0xFFD97757)
        : (widget.isActive
            ? const Color(0xFFD97757).withValues(alpha: 0.78)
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
              borderRadius: BorderRadius.circular(6),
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
                            ? const Color(0xFFD97757)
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
                child: Container(
                  width: 8,
                  height: 22,
                  decoration: BoxDecoration(
                    color: const Color(0xFFD97757),
                    borderRadius: BorderRadius.circular(999),
                    border: Border.all(color: Colors.white, width: 1),
                  ),
                ),
              ),
            ),
          ),
      ],
    );
  }
}
