/** Thin wrapper over the Web Speech API. */
export const ttsSupported = (): boolean => typeof window !== 'undefined' && 'speechSynthesis' in window;

export function speak(text: string, onEnd?: () => void): void {
  if (!ttsSupported() || !text.trim()) return;
  const synth = window.speechSynthesis;
  synth.cancel();
  const u = new SpeechSynthesisUtterance(text.replace(/\s+/g, ' '));
  const lang = navigator.language || 'en-US';
  u.lang = lang;
  const voice =
    synth.getVoices().find((v) => v.lang === lang && v.localService) ??
    synth.getVoices().find((v) => v.lang.startsWith(lang.split('-')[0]));
  if (voice) u.voice = voice;
  u.rate = 1;
  if (onEnd) {
    u.onend = onEnd;
    u.onerror = onEnd;
  }
  synth.speak(u);
}

export function stopSpeaking(): void {
  if (ttsSupported()) window.speechSynthesis.cancel();
}
