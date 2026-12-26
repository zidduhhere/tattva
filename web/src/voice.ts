/** Speech output, using the browser's own voice. */

export const canSpeak = () => "speechSynthesis" in globalThis;

export function speak(text: string) {
  hush();
  const words = new SpeechSynthesisUtterance(text);
  words.lang = "en-GB";
  speechSynthesis.speak(words);
}

export function hush() {
  if (canSpeak()) speechSynthesis.cancel();
}
