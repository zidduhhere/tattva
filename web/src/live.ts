/** A live conversation: the microphone streams to the harness, and the words come back as they are said.
    Tattva can be interrupted: it gets quieter when it hears something, and stops when that turns out to be words. */
import { useSyncExternalStore } from "react";
import { type SpokenReply, announce, hear, onScreen } from "./commands";
import { watch } from "./look";
import { beingSaid, hush, isEcho, soften, speaking } from "./voice";

const RATE = 16_000;
const IDLE_MS = 5 * 60_000;
const ECHO_MS = 250;        // the room still carries the browser's own voice for a moment after it stops

const ENOUGH = 3;           // words that are enough to tell Tattva's own voice from the student's

const LOST = "I can't hear you any more. Tap the voice button to try again, or type instead.";
const IDLE = "I've stopped listening. Tap the voice button when you want to talk.";

export class MicProblem extends Error {}

type Live = { state: "off" | "starting" | "on"; muted: boolean; words: string };
type Message = { type: "started" } | { type: "nothing" } | { type: "words"; text: string } | { type: "said"; text: string; reply?: SpokenReply | null };
const OFF: Live = { state: "off", muted: false, words: "" };

let now = OFF;
let track: MediaStreamTrack | null = null;
let finish: (why?: string) => void = () => {};
const watching = new Set<() => void>();
const set = (change: Partial<Live>) => { now = { ...now, ...change }; watching.forEach((changed) => changed()); };
export const useLive = () => useSyncExternalStore((changed) => { watching.add(changed); return () => watching.delete(changed); }, () => now);

export async function microphone(): Promise<MediaStream> {
  if (!navigator.mediaDevices?.getUserMedia) throw new MicProblem("This browser can't listen here, so please type instead.");
  try {
    return await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, noiseSuppression: true, echoCancellation: true } });
  } catch (error) {
    throw new MicProblem((error as Error).name === "NotAllowedError"
      ? "The microphone is blocked. Allow it from the address bar, or type instead."
      : "No microphone was found, so please type instead.");
  }
}

/** Start listening. False means it could not, and the student has been told why. */
export async function start(): Promise<boolean> {
  if (now.state !== "off") return true;
  hush();
  set({ ...OFF, state: "starting" });

  let over = false;
  const undo: (() => void)[] = [];
  const later = (step: () => void) => { if (over) step(); else undo.push(step); };      // it can be ended while starting
  const mine = (why?: string) => {
    if (over) return;
    over = true;
    undo.forEach((step) => step());
    hush();
    set(OFF);
    if (why) announce(why);
  };
  finish = mine;

  try {
    const stream = await microphone();
    later(() => stream.getTracks().forEach((each) => each.stop()));
    const sound = new AudioContext({ sampleRate: RATE });
    later(() => void sound.close());
    const [, socket] = await Promise.all([sound.audioWorklet.addModule("/microphone.js"), connect(later)]);
    if (over) return true;

    track = stream.getAudioTracks()[0]!;
    track.onended = () => mine(LOST);
    socket.onclose = () => mine(LOST);

    let idle = 0;
    const awake = () => { clearTimeout(idle); idle = window.setTimeout(() => mine(IDLE), IDLE_MS); };
    later(() => clearTimeout(idle));
    awake();

    const page = watch((note) => { awake(); socket.send(JSON.stringify(note)); });
    later(page.stop);

    let interrupting = "";                    // what Tattva was saying when it heard something
    socket.onmessage = ({ data }) => {
      const message = JSON.parse(data) as Message;
      if (message.type !== "nothing") awake();
      if (message.type === "started") {
        interrupting = beingSaid();
        soften(true);
        return socket.send(onScreen());
      }
      if (interrupting && message.type !== "nothing") {
        const echo = isEcho(message.text, interrupting);
        if (echo && message.type === "words" && message.text.split(" ").length < ENOUGH) return;
        interrupting = "";
        if (echo) {
          soften(false);
          if (message.type === "words") socket.send("drop");
          return;
        }
        hush();
      }
      soften(false);
      set({ words: message.type === "words" ? message.text : "" });
      if (message.type !== "said") return;
      if (message.reply?.saw) page.answered();
      // Not queued: "stop" must not wait for a longer request to finish. A new request ends the one before it.
      if (!over) void hear(message.text, message.reply ?? null, () => over || now.words !== "");
    };

    const pieces = new AudioWorkletNode(sound, "microphone", { numberOfOutputs: 0 });
    let deafUntil = 0, sending = true;
    pieces.port.onmessage = ({ data }) => {
      if (over) return;
      if (speaking() === "browser") deafUntil = performance.now() + ECHO_MS;
      const send = !now.muted && performance.now() >= deafUntil;
      if (send) socket.send(data as ArrayBuffer);
      else if (sending) { socket.send("drop"); set({ words: "" }); }
      sending = send;
    };
    sound.createMediaStreamSource(stream).connect(pieces);
    set({ state: "on" });
    return true;
  } catch (error) {
    if (over) return true;
    mine(error instanceof MicProblem ? error.message : "I can't listen right now, so please type instead.");
    return false;
  }
}

function connect(later: (step: () => void) => void): Promise<WebSocket> {
  const socket = new WebSocket(new URL("/api/harness/listen", location.href.replace(/^http/, "ws")));
  socket.binaryType = "arraybuffer";
  later(() => { socket.onclose = null; socket.close(); });
  return new Promise((resolve, reject) => {
    socket.onopen = () => resolve(socket);
    socket.onclose = reject;
  });
}

export const end = () => finish();

export function mute(muted: boolean) {
  if (now.state !== "on" || !track) return;
  track.enabled = !muted;
  set({ muted, words: "" });
}
