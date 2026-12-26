import { afterEach, expect, test, vi } from "vitest";
import { MicProblem, hush, record, speak } from "./voice";

afterEach(() => vi.unstubAllGlobals());

const blocked = (name: string) => vi.stubGlobal("navigator", {
  mediaDevices: { getUserMedia: () => Promise.reject(Object.assign(new Error(), { name })) } });

test("a blocked or missing microphone says what to do instead", async () => {
  vi.stubGlobal("navigator", {});
  await expect(record()).rejects.toThrow("type");
  blocked("NotAllowedError");
  await expect(record()).rejects.toThrow(MicProblem);
  await expect(record()).rejects.toThrow("blocked");
  blocked("NotFoundError");
  await expect(record()).rejects.toThrow("No microphone");
});

test("a new sentence replaces the one being spoken, and hush stops it", () => {
  const cancel = vi.fn(), say = vi.fn();
  vi.stubGlobal("speechSynthesis", { cancel, speak: say });
  vi.stubGlobal("SpeechSynthesisUtterance", class { constructor(readonly text: string) {} });
  speak("one");
  speak("two");
  expect(cancel).toHaveBeenCalledTimes(2);
  expect(say).toHaveBeenCalledTimes(2);
  hush();
  expect(cancel).toHaveBeenCalledTimes(3);
});

test("the microphone is released when recording stops", async () => {
  const stopTrack = vi.fn();
  class Recorder extends EventTarget {
    state = "inactive"; mimeType = "audio/webm";
    static isTypeSupported = () => true;
    start() { this.state = "recording"; }
    stop() {
      this.state = "inactive";
      this.dispatchEvent(Object.assign(new Event("dataavailable"), { data: new Blob(["sound"]) }));
      this.dispatchEvent(new Event("stop"));
    }
  }
  vi.stubGlobal("MediaRecorder", Recorder);
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia: async () => ({ getTracks: () => [{ stop: stopTrack }] }) } });
  const recording = await record();
  recording.stop();
  expect((await recording.sound)!.size).toBe(5);
  expect(stopTrack).toHaveBeenCalledTimes(1);

  const dropped = await record();
  dropped.cancel();
  expect(await dropped.sound).toBeNull();
});
