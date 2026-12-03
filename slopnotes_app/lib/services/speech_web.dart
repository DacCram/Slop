import 'dart:js_interop';

import 'package:web/web.dart' as web;

Future<bool> speakTextImpl(String text, {void Function()? onEnd}) async {
  try {
    final synth = web.window.speechSynthesis;
    synth.cancel();
    final u = web.SpeechSynthesisUtterance(text);
    void done(web.Event _) => onEnd?.call();
    u.onend = done.toJS;
    u.onerror = done.toJS;
    synth.speak(u);
    return true;
  } catch (_) {
    onEnd?.call();
    return false;
  }
}

void stopSpeakingImpl() {
  try {
    web.window.speechSynthesis.cancel();
  } catch (_) {}
}
