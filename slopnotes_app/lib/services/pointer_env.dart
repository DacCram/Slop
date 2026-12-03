import 'pointer_env_stub.dart'
    if (dart.library.js_interop) 'pointer_env_web.dart' as impl;

/// Website `defaultTool()` signal: true on touch tablets/phones (coarse
/// primary pointer, iPadOS desktop-class UA with touch points).
bool isCoarsePointerDevice() => impl.isCoarsePointerDeviceImpl();
