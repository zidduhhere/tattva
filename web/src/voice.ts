/** The browser's own voice. */
import { useSyncExternalStore } from "react";

export const canSpeak = () => "speechSynthesis" in globalThis;
export const speaking = () => canSpeak() && (speechSynthesis.speaking || speechSynthesis.pending);

/** The word being said now, so the subtitle can follow the voice. Some voices don't report it. */
type Saying = { text: string; from: number; to: number };
const SILENT: Saying = { text: "", from: 0, to: 0 };
let saying = SILENT;
const watching = new Set<() => void>();
const say = (now: Saying) => { saying = now; watching.forEach((changed) => changed()); };
export const useSaying = () => useSyncExternalStore((changed) => { watching.add(changed); return () => watching.delete(changed); }, () => saying);

export function speak(text: string) {
  hush();
  const words = new SpeechSynthesisUtterance(text);
  words.lang = "en-GB";
  words.onboundary = ({ name, charIndex }) => {
    if (name === "word") say({ text, from: charIndex, to: charIndex + (/^\S+/.exec(text.slice(charIndex))?.[0].length ?? 0) });
  };
  words.onend = words.onerror = () => { if (saying.text === text) say(SILENT); };
  speechSynthesis.speak(words);
}

export function hush() {
  if (saying !== SILENT) say(SILENT);
  if (canSpeak()) speechSynthesis.cancel();
}
