// Optional read-aloud using the browser's built-in speech (Web Speech API). Whether it works
// offline depends on the device's installed voices (docs/OPEN_QUESTIONS.md). The written steps
// are always the primary output; this only adds a voice for people who want one.

export function canSpeak(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';
}

/** Read the texts in order, replacing anything already being read. Calls onEnd when finished or stopped. */
export function speak(texts: readonly string[], onEnd: () => void): void {
  const synth = window.speechSynthesis;
  synth.cancel();
  if (texts.length === 0) return onEnd();
  texts.forEach((t, i) => {
    const u = new SpeechSynthesisUtterance(t);
    u.lang = 'en';
    if (i === texts.length - 1) {
      u.onend = onEnd;
      u.onerror = onEnd;
    }
    synth.speak(u);
  });
}

export function stopSpeaking(): void {
  if (canSpeak()) window.speechSynthesis.cancel();
}
