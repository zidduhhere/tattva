import { afterEach, expect, test, vi } from "vitest";
import { hush, speak } from "./voice";

afterEach(() => vi.unstubAllGlobals());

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
