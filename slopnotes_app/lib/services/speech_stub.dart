import 'package:flutter/services.dart';

const MethodChannel _channel = MethodChannel('com.slopnotes/native');
void Function()? _pendingOnEnd;
bool _handlerInstalled = false;

void _ensureHandler() {
  if (_handlerInstalled) return;
  _handlerInstalled = true;
  _channel.setMethodCallHandler((call) async {
    if (call.method == 'speechFinished') {
      final cb = _pendingOnEnd;
      _pendingOnEnd = null;
      cb?.call();
    }
    return null;
  });
}

Future<bool> speakTextImpl(String text, {void Function()? onEnd}) async {
  try {
    _ensureHandler();
    _pendingOnEnd = onEnd;
    final ok = await _channel.invokeMethod<bool>(
      'speakText',
      <String, Object?>{'text': text},
    );
    if (ok != true) {
      _pendingOnEnd = null;
      onEnd?.call();
    }
    return ok ?? false;
  } on MissingPluginException {
    _pendingOnEnd = null;
    onEnd?.call();
    return false;
  } on PlatformException {
    _pendingOnEnd = null;
    onEnd?.call();
    return false;
  }
}

void stopSpeakingImpl() {
  final cb = _pendingOnEnd;
  _pendingOnEnd = null;
  cb?.call();
  _channel.invokeMethod<void>('stopSpeaking').catchError((Object _) {});
}
