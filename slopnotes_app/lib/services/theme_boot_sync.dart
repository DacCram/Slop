import 'dart:ui' show Color;

import 'theme_boot_sync_stub.dart'
    if (dart.library.js_interop) 'theme_boot_sync_web.dart' as impl;

String formatThemeBootHex(Color color) {
  final argb = color.toARGB32();
  final rgb = (argb & 0x00FFFFFF).toRadixString(16).padLeft(6, '0');
  return '#$rgb';
}

void syncWebThemeBoot({
  required Color bgColor,
  required bool isDark,
}) {
  impl.syncWebThemeBootImpl(
    topBarColorHex: formatThemeBootHex(bgColor),
    appearance: isDark ? 'dark' : 'light',
  );
}
