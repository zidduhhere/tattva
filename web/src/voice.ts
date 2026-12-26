/** The microphone, and the browser's own voice. */
import { useSyncExternalStore } from "react";

const MAX_MS = 60_000;

export class MicProblem extends Error {}

export type Recording = { stop: () => void; cancel: () => void; sound: Promise<Blob | null> };

/** Start recording. `sound` resolves when it stops, or with null if it was dropped. */
export async function record(): Promise<Recording> {
  hush();
  if (!navigator.mediaDevices?.getUserMedia) throw new MicProblem("This browser can't record here, so please type instead.");
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, noiseSuppression: true, echoCancellation: true } });
  } catch (error) {
    throw new MicProblem((error as Error).name === "NotAllowedError"
      ? "The microphone is blocked. Allow it from the address bar, or type instead."
      : "No microphone was found, so please type instead.");
  }
  const type = ["audio/webm;codecs=opus", "audio/mp4"].find((name) => MediaRecorder.isTypeSupported(name));
  const recorder = new MediaRecorder(stream, { mimeType: type });
  const parts: Blob[] = [];
  let keep = true;
  const sound = new Promise<Blob | null>((resolve) => {
    recorder.addEventListener("dataavailable", (event) => parts.push((event as BlobEvent).data));
    recorder.addEventListener("stop", () => {
      clearTimeout(limit);
      stream.getTracks().forEach((track) => track.stop());
      resolve(keep ? new Blob(parts, { type: recorder.mimeType }) : null);
    });
  });
  const stop = () => { if (recorder.state !== "inactive") recorder.stop(); };
  const limit = setTimeout(stop, MAX_MS);
  recorder.start();
  return { stop, cancel: () => { keep = false; stop(); }, sound };
}

export const canSpeak = () => "speechSynthesis" in globalThis;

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
