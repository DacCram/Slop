import 'package:web/web.dart' as web;

bool isCoarsePointerDeviceImpl() {
  try {
    final nav = web.window.navigator;
    final ua = nav.userAgent;
    if (RegExp('iPad|iPhone|iPod|Android', caseSensitive: false).hasMatch(ua)) {
      return true;
    }
    if ((nav.platform == 'MacIntel' || ua.contains('Macintosh')) &&
        nav.maxTouchPoints > 1) {
      return true;
    }
    return web.window.matchMedia('(pointer: coarse)').matches;
  } catch (_) {
    return false;
  }
}
