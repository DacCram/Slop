/** Thin wrapper over the Web Speech API. */
export const ttsSupported = (): boolean => typeof window !== 'undefined' && 'speechSynthesis' in window;

export function speak(text: string, onEnd?: () => void): void {
  if (!ttsSupported() || !text.trim()) return;
  const synth = window.speechSynthesis;
  synth.cancel();
  const u = new SpeechSynthesisUtterance(text.replace(/\s+/g, ' '));
  const lang = (typeof navigator !== 'undefined' && navigator.language) || 'en-US';
  u.lang = lang;
  const voices = synth.getVoices();
  if (voices && voices.length > 0) {
    const voice =
      voices.find((v) => v.lang === lang && v.localService) ??
      voices.find((v) => v.lang.startsWith(lang.split('-')[0])) ??
      voices[0];
    if (voice) u.voice = voice;
  }
  u.rate = 1;
  const handleEnd = () => {
    window.dispatchEvent(new CustomEvent('slopcards:tts-state', { detail: { speaking: false } }));
    if (onEnd) onEnd();
  };
  u.onend = handleEnd;
  u.onerror = handleEnd;
  window.dispatchEvent(new CustomEvent('slopcards:tts-state', { detail: { speaking: true, text } }));
  synth.speak(u);
}

export function stopSpeaking(): void {
  if (ttsSupported()) window.speechSynthesis.cancel();
}
