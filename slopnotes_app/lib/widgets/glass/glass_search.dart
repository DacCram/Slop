import 'package:material_ui/material_ui.dart';

import '../../theme/slop_theme.dart';
import 'glass_surface.dart';

/// Glass search capsule: leading search glyph, borderless text field,
/// optional clear orb, shortcut hint capsule and trailing widget.
///
/// For a tap-to-open search (e.g. top bar opening the command palette) pass
/// `readOnly: true` and [onTap].
class GlassSearchCapsule extends StatelessWidget {
  const GlassSearchCapsule({
    super.key,
    required this.tokens,
    this.controller,
    this.focusNode,
    this.hintText = 'Search',
    this.onChanged,
    this.onSubmitted,
    this.onTap,
    this.onClear,
    this.readOnly = false,
    this.autofocus = false,
    this.shortcutHint,
    this.trailing,
    this.height = 40,
    this.width,
    this.blur = true,
    this.textFieldKey,
  });

  final SlopTokens tokens;
  final TextEditingController? controller;
  final FocusNode? focusNode;
  final String hintText;
  final ValueChanged<String>? onChanged;
  final ValueChanged<String>? onSubmitted;
  final VoidCallback? onTap;

  /// Shows a small clear orb while [controller] has text.
  final VoidCallback? onClear;
  final bool readOnly;
  final bool autofocus;

  /// Keyboard hint shown at the trailing edge, e.g. 'Ctrl K'.
  final String? shortcutHint;
  final Widget? trailing;
  final double height;
  final double? width;
  final bool blur;

  /// Key placed on the inner [TextField].
  final Key? textFieldKey;

  /// Borderless decoration matching the capsule, for screens that build
  /// their own [TextField] inside a glass capsule.
  static InputDecoration decoration(SlopTokens tokens, {String? hintText}) {
    return InputDecoration(
      isDense: true,
      border: InputBorder.none,
      enabledBorder: InputBorder.none,
      focusedBorder: InputBorder.none,
      filled: false,
      counterText: '',
      contentPadding: const EdgeInsets.symmetric(vertical: 10),
      hintText: hintText,
      hintStyle: TextStyle(color: tokens.textSubtle, fontSize: 14),
    );
  }

  /// Text style for text typed into a glass search capsule.
  static TextStyle textStyle(SlopTokens tokens) =>
      TextStyle(color: tokens.text, fontSize: 14, fontWeight: FontWeight.w500);

  @override
  Widget build(BuildContext context) {
    final field = TextField(
      key: textFieldKey,
      controller: controller,
      focusNode: focusNode,
      autofocus: autofocus,
      readOnly: readOnly,
      onTap: onTap,
      onChanged: onChanged,
      onSubmitted: onSubmitted,
      cursorColor: tokens.accent,
      style: textStyle(tokens),
      textInputAction: TextInputAction.search,
      decoration: decoration(tokens, hintText: hintText),
    );

    Widget? clear;
    if (onClear != null && controller != null) {
      clear = ValueListenableBuilder<TextEditingValue>(
        valueListenable: controller!,
        builder: (context, value, _) => value.text.isEmpty
            ? const SizedBox.shrink()
            : Semantics(
                button: true,
                label: 'Clear search',
                child: GestureDetector(
                  behavior: HitTestBehavior.opaque,
                  onTap: onClear,
                  child: Padding(
                    padding: const EdgeInsets.all(4),
                    child: Container(
                      width: 20,
                      height: 20,
                      decoration: BoxDecoration(
                        color: tokens.surfaceSoftHover,
                        shape: BoxShape.circle,
                      ),
                      child: Icon(
                        Icons.close_rounded,
                        size: 13,
                        color: tokens.textMuted,
                      ),
                    ),
                  ),
                ),
              ),
      );
    }

    return GlassSurface(
      tokens: tokens,
      radius: 999,
      blur: blur,
      width: width,
      height: height,
      padding: const EdgeInsets.only(left: 14, right: 8),
      child: Row(
        children: <Widget>[
          Icon(Icons.search_rounded, size: 18, color: tokens.textMuted),
          const SizedBox(width: 8),
          Expanded(child: field),
          ?clear,
          if (shortcutHint != null)
            Container(
              margin: const EdgeInsets.only(left: 6),
              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
              decoration: BoxDecoration(
                color: tokens.surfaceSoft,
                borderRadius: BorderRadius.circular(999),
                border: Border.all(color: tokens.glassBorder),
              ),
              child: Text(
                shortcutHint!,
                style: TextStyle(
                  color: tokens.textSubtle,
                  fontSize: 11,
                  fontWeight: FontWeight.w600,
                ),
              ),
            ),
          if (trailing != null) ...<Widget>[
            const SizedBox(width: 6),
            trailing!,
          ],
        ],
      ),
    );
  }
}
