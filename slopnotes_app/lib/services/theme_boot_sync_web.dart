import 'dart:js_interop';

import 'package:web/web.dart' as web;

void syncWebThemeBootImpl({
  required String topBarColorHex,
  required String appearance,
}) {
  try {
    web.window.localStorage.setItem(
      'slopnotes.theme.topBarColor',
      topBarColorHex,
    );
    web.window.localStorage.setItem('slopnotes.appearance', appearance);
  } catch (_) {
    // Ignore storage quota or private-mode restrictions.
  }
  try {
    final doc = web.document;
    final root = doc.documentElement;
    if (root != null) {
      root.setAttribute('data-appearance', appearance);
      if (root.isA<web.HTMLElement>()) {
        (root as web.HTMLElement).style.backgroundColor = topBarColorHex;
      }
    }
    doc.body?.style.backgroundColor = topBarColorHex;
    final meta = doc.querySelector('meta[name="theme-color"]');
    meta?.setAttribute('content', topBarColorHex);
  } catch (_) {
    // Ignore DOM access issues.
  }
}
