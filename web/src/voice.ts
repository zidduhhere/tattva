/** Tattva's voice: made by the harness and played by the page. If that fails, the browser's own voice is used. */
import { useSyncExternalStore } from "react";

const RATE = 24_000;
const SHORT = 20;               // as in the harness, which starts on the first sentence before it is asked
const LETTER_S = 0.065;         // about how long a letter takes to say, until the sentence has all arrived
const SOFT = 0.25;

/** The word being said now, so the subtitle can follow the voice. */
type Saying = { text: string; from: number; to: number };
const SILENT: Saying = { text: "", from: 0, to: 0 };
let saying = SILENT;
const watching = new Set<() => void>();
const say = (now: Saying) => {
  if (now.text === saying.text && now.from === saying.from) return;
  saying = now;
  watching.forEach((changed) => changed());
};
export const useSaying = () => useSyncExternalStore((changed) => { watching.add(changed); return () => watching.delete(changed); }, () => saying);

type Talk = { text: string; stop: () => void; soften: (on: boolean) => void };
let talk: Talk | null = null;
let sound: AudioContext | null = null;

const browserSpeaking = () => "speechSynthesis" in globalThis && (speechSynthesis.speaking || speechSynthesis.pending);
export const canSpeak = () => "AudioContext" in globalThis || "speechSynthesis" in globalThis;
/** Whose voice is talking. The microphone can cancel out the page's sound, but not the browser's own voice. */
export const speaking = (): "page" | "browser" | false => (talk ? "page" : browserSpeaking() ? "browser" : false);
export const beingSaid = () => talk?.text ?? "";
/** Quieter while the student may be talking. */
export const soften = (on: boolean) => talk?.soften(on);

export function sentences(text: string): string[] {
  const found: string[] = [];
  for (const [sentence] of text.trim().matchAll(/\S.*?(?:[.!?]+[”’"')]*(?=\s|$)|$)/gs)) {
    if (found.length > 0 && found.at(-1)!.length < SHORT) found[found.length - 1] += ` ${sentence}`;
    else found.push(sentence);
  }
  return found;
}

const NUMBERS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
const plain = (text: string) => ` ${text.toLowerCase().replace(/\b\d+\b/g, (n) => NUMBERS[+n] ?? n).replace(/[^a-z0-9']+/g, " ").trim()} `;
/** Whether these words are only Tattva's own voice, picked up by the microphone. */
export const isEcho = (heard: string, said: string) => plain(heard) !== "  " && plain(said).includes(plain(heard));

export function speak(text: string) {
  hush();
  // Until the student has touched the page the browser lets nothing be heard, and it must not come out later.
  if (!text.trim() || globalThis.navigator?.userActivation?.hasBeenActive === false) return;
  if (!("AudioContext" in globalThis)) return browserSpeak(text);

  const speaker = (sound ??= new AudioContext());
  const volume = speaker.createGain();
  volume.connect(speaker.destination);
  const asking = new AbortController();
  const pieces: AudioBufferSourceNode[] = [];
  const parts: { text: string; from: number; start: number; end: number; whole: boolean }[] = [];
  let all = false, following = 0;

  const mine: Talk = {
    text,
    stop() {
      if (talk === mine) talk = null;
      asking.abort();
      clearInterval(following);
      pieces.forEach((piece) => piece.stop());
      volume.disconnect();
      if (saying.text === text) say(SILENT);
    },
    soften: (on) => void volume.gain.setTargetAtTime(on ? SOFT : 1, speaker.currentTime, 0.04),
  };
  talk = mine;

  following = setInterval(() => {
    const now = speaker.currentTime;
    if (all && now >= (parts.at(-1)?.end ?? 0)) return mine.stop();
    const part = parts.findLast(({ start }) => start <= now);
    if (part) say({ text, ...wordAt(part.text, part.from, (now - part.start) / Math.max(part.end - part.start, part.whole ? 0 : part.text.length * LETTER_S)) });
  }, 50) as unknown as number;

  void (async () => {
    await speaker.resume();
    let at = 0, from = 0;
    for (const sentence of sentences(text)) {
      const reply = await fetch("/api/harness/speak", { method: "POST", signal: asking.signal,
        headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: sentence }) });
      if (!reply.ok || !reply.body) throw new Error("no voice");
      from = Math.max(text.indexOf(sentence, from), from);
      const part = { text: sentence, from, start: 0, end: 0, whole: false };
      const reader = reply.body.getReader();
      let odd = new Uint8Array(0);                              // half a sample, when a piece ends inside one
      for (;;) {
        const { done, value } = await reader.read();
        if (asking.signal.aborted) return;
        if (done) break;
        const bytes = new Uint8Array(odd.length + value.length);
        bytes.set(odd);
        bytes.set(value, odd.length);
        const even = bytes.length - (bytes.length % 2);
        odd = bytes.slice(even);
        if (even === 0) continue;
        const samples = Float32Array.from(new Int16Array(bytes.buffer, 0, even / 2), (n) => n / 32768);
        const buffer = speaker.createBuffer(1, samples.length, RATE);
        buffer.copyToChannel(samples, 0);
        const piece = speaker.createBufferSource();
        piece.buffer = buffer;
        piece.connect(volume);
        at = Math.max(at, speaker.currentTime + 0.03);
        piece.start(at);
        pieces.push(piece);
        if (part.end === 0) { part.start = at; parts.push(part); }
        at += buffer.duration;
        part.end = at;
      }
      part.whole = true;
      from += sentence.length;
    }
    all = true;
  })().catch(() => {
    if (asking.signal.aborted) return;
    if (pieces.length > 0) { all = true; return; }              // finish what has arrived
    mine.stop();
    browserSpeak(text);
  });
}

/** The word a part of the way through a sentence. It is an estimate, because the voice doesn't say where it is. */
function wordAt(sentence: string, from: number, part: number) {
  const letter = Math.min(sentence.length - 1, Math.floor(Math.max(0, part) * sentence.length));
  const start = sentence.lastIndexOf(" ", letter) + 1;
  return { from: from + start, to: from + start + (/^\S+/.exec(sentence.slice(start))?.[0].length ?? 0) };
}

function browserSpeak(text: string) {
  if (!("speechSynthesis" in globalThis)) return;
  const words = new SpeechSynthesisUtterance(text);
  words.lang = "en-GB";
  words.onboundary = ({ name, charIndex }) => {
    if (name === "word") say({ text, from: charIndex, to: charIndex + (/^\S+/.exec(text.slice(charIndex))?.[0].length ?? 0) });
  };
  words.onend = words.onerror = () => { if (saying.text === text) say(SILENT); };
  speechSynthesis.speak(words);
}

export function hush() {
  talk?.stop();
  if (saying !== SILENT) say(SILENT);
  if ("speechSynthesis" in globalThis) speechSynthesis.cancel();
}
