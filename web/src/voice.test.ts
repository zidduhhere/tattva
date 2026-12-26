import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { hush, isEcho, sentences, soften, speak, speaking } from "./voice";

/** Sound that plays on a clock the test moves. */
class Sound {
  static last: Sound;
  currentTime = 0; state = "running"; destination = {};
  played: { at: number; length: number; stopped: boolean }[] = [];
  gain = { value: 1, setTargetAtTime: vi.fn() };
  constructor() { Sound.last = this; }
  resume = async () => {};
  createGain = () => ({ gain: this.gain, connect: () => {}, disconnect: () => {} });
  createBuffer = (_: number, length: number, rate: number) => ({ duration: length / rate, copyToChannel: () => {} });
  createBufferSource = () => {
    const piece = { at: 0, length: 0, stopped: false };
    const source = { buffer: null as null | { duration: number }, connect: () => {},
      start: (at: number) => { piece.at = at; piece.length = source.buffer!.duration; this.played.push(piece); }, stop: () => { piece.stopped = true; } };
    return source;
  };
}

let asked: string[], browserSaid: string[], broken: boolean;
beforeEach(() => {
  vi.useFakeTimers();
  asked = []; browserSaid = []; broken = false;
  vi.stubGlobal("AudioContext", Sound);
  vi.stubGlobal("SpeechSynthesisUtterance", class { constructor(readonly text: string) {} });
  vi.stubGlobal("speechSynthesis", { cancel: vi.fn(), speak: ({ text }: { text: string }) => browserSaid.push(text) });
  vi.stubGlobal("fetch", async (_: string, { body }: { body: string }) => {
    asked.push(JSON.parse(body).text);
    // one second of sound, in pieces that split a sample in half
    return broken ? new Response("", { status: 503 }) : new Response(new ReadableStream({
      start(out) { out.enqueue(new Uint8Array(24_001)); out.enqueue(new Uint8Array(23_999)); out.close(); } }));
  });
});
afterEach(() => { hush(); vi.useRealTimers(); vi.unstubAllGlobals(); });
const settle = () => vi.advanceTimersByTimeAsync(100);

test("a reply is said a sentence at a time, each straight after the last", async () => {
  speak("Look at the two brackets. Which numbers go in them?");
  await settle();
  expect(asked).toEqual(["Look at the two brackets.", "Which numbers go in them?"]);
  const { played } = Sound.last;
  expect(played.reduce((all, { length }) => all + length, 0)).toBeCloseTo(2, 2);
  played.slice(1).forEach((piece, i) => expect(piece.at).toBeCloseTo(played[i]!.at + played[i]!.length, 5));
  expect(speaking()).toBe("page");
  expect(browserSaid).toEqual([]);
});

test("it is over when the sound is over", async () => {
  speak("Here's a hint for you.");
  await settle();
  Sound.last.currentTime = 1.5;
  await settle();
  expect(speaking()).toBe(false);
});

test("a new reply replaces the one being said, and hush stops it", async () => {
  speak("The first thing to say.");
  await settle();
  const first = [...Sound.last.played];
  speak("The second thing to say.");
  expect(first.every(({ stopped }) => stopped)).toBe(true);
  await settle();
  hush();
  expect(Sound.last.played.every(({ stopped }) => stopped)).toBe(true);
  expect(speaking()).toBe(false);
});

test("a reply stopped before its sound arrives is never heard", async () => {
  speak("The first thing to say.");
  const before = Sound.last?.played.length ?? 0;
  hush();
  await settle();
  expect(Sound.last.played.length).toBe(before);
});

test("without the natural voice the browser's own is used", async () => {
  broken = true;
  speak("Look at the two brackets. Which numbers go in them?");
  await settle();
  expect(browserSaid).toEqual(["Look at the two brackets. Which numbers go in them?"]);
});

test("it gets quieter while the student may be talking", async () => {
  speak("The first thing to say.");
  await settle();
  soften(true);
  expect(Sound.last.gain.setTargetAtTime.mock.lastCall![0]).toBeLessThan(0.5);
  soften(false);
  expect(Sound.last.gain.setTargetAtTime.mock.lastCall![0]).toBe(1);
});

test("sentences are cut where the harness cuts them", () => {
  expect(sentences("Hi! I'm Tattva, and I can help. Shall we carry on?")).toEqual(["Hi! I'm Tattva, and I can help.", "Shall we carry on?"]);
  expect(sentences("Next: 2.5 metres")).toEqual(["Next: 2.5 metres"]);
  expect(sentences("Look at the two brackets. OK?")).toEqual(["Look at the two brackets.", "OK?"]);
});

test.each([
  ["two numbers that multiply", true], ["Numbers that multiply to six,", true], ["wait", false], ["which two", false], ["numbers", true], ["", false],
])("%o heard while Tattva is talking is its own voice: %o", (heard, echo) => {
  expect(isEcho(heard, "Look for two numbers that multiply to 6. What pair comes to mind?")).toBe(echo);
});
