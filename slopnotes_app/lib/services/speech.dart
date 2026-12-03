import 'speech_stub.dart' if (dart.library.js_interop) 'speech_web.dart' as impl;

/// Read-aloud for the immersive reader (website `ImmersiveReaderModal`
/// uses `window.speechSynthesis`). Web uses the browser engine; iOS uses
/// `AVSpeechSynthesizer` through the `com.slopnotes/native` channel.
/// [onEnd] fires when speech finishes or fails.
Future<bool> speakText(String text, {void Function()? onEnd}) =>
    impl.speakTextImpl(text, onEnd: onEnd);

void stopSpeaking() => impl.stopSpeakingImpl();
