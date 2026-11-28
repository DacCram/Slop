import 'package:material_ui/material_ui.dart';

import '../models/workspace.dart';
import '../theme/slop_theme.dart';

/// Text boxes placed directly at clicked coordinates.
/// - No "Write a note" placeholder text.
/// - Repeated empty clicks leave only the last empty text box.
/// - Formatting bar appears ONLY when text mode / active text editing is on.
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

  @override
  Widget build(BuildContext context) {
    return Stack(
      clipBehavior: Clip.none,
      children: <Widget>[
        for (final item in textBoxes)
          Positioned(
            left: item.x,
            top: item.y,
            width: item.width,
            child: IgnorePointer(
              ignoring: inkToolActive,
              child: _EditableTextBox(
                key: ValueKey<String>(item.id),
                item: item,
                isActive: activeId == item.id && textModeActive,
                isLassoSelected: selectedIds.contains(item.id),
                darkPaper: darkPaper,
                onTap: () => onSelect(item.id),
                onChanged: onChanged,
                onDelete: () => onDelete(item.id),
              ),
            ),
          ),
      ],
    );
  }
}

class _EditableTextBox extends StatefulWidget {
  const _EditableTextBox({
    super.key,
    required this.item,
    required this.isActive,
    required this.isLassoSelected,
    required this.darkPaper,
    required this.onTap,
    required this.onChanged,
    required this.onDelete,
  });

  final TextBoxItem item;
  final bool isActive;
  final bool isLassoSelected;
  final bool darkPaper;
  final VoidCallback onTap;
  final ValueChanged<TextBoxItem> onChanged;
  final VoidCallback onDelete;

  @override
  State<_EditableTextBox> createState() => _EditableTextBoxState();
}

class _EditableTextBoxState extends State<_EditableTextBox> {
  late final TextEditingController _controller;

  @override
  void initState() {
    super.initState();
    _controller = TextEditingController(text: widget.item.text);
  }

  @override
  void didUpdateWidget(covariant _EditableTextBox oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.item.text != widget.item.text &&
        _controller.text != widget.item.text) {
      _controller.text = widget.item.text;
    }
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    var textColor = hexToColor(widget.item.colorHex);
    if (widget.darkPaper && widget.item.colorHex.toUpperCase() == '#1A1A1A') {
      textColor = const Color(0xFFF5F3EF);
    }

    final borderColor = widget.isLassoSelected
        ? const Color(0xFF3B82F6)
        : (widget.isActive
            ? const Color(0xFFF43F5E).withValues(alpha: 0.75)
            : Colors.transparent);

    return GestureDetector(
      onTap: widget.onTap,
      onPanUpdate: widget.isActive
          ? (d) => widget.onChanged(
                widget.item.copyWith(
                  x: widget.item.x + d.delta.dx,
                  y: widget.item.y + d.delta.dy,
                ),
              )
          : null,
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 4),
        decoration: BoxDecoration(
          border: Border.all(color: borderColor, width: 1.2),
          borderRadius: BorderRadius.circular(6),
        ),
        child: TextField(
          controller: _controller,
          autofocus: widget.isActive,
          maxLines: null,
          onTap: widget.onTap,
          onChanged: (val) => widget.onChanged(widget.item.copyWith(text: val)),
          style: TextStyle(
            color: textColor,
            fontSize: widget.item.fontSize,
            fontWeight: widget.item.bold ? FontWeight.w700 : FontWeight.w400,
            fontStyle:
                widget.item.italic ? FontStyle.italic : FontStyle.normal,
            decoration: widget.item.underline
                ? TextDecoration.underline
                : TextDecoration.none,
          ),
          // Explicitly NO "Write a note" background/placeholder text.
          decoration: const InputDecoration(
            isDense: true,
            border: InputBorder.none,
            contentPadding: EdgeInsets.zero,
          ),
        ),
      ),
    );
  }
}
