import { afterEach, expect, test, vi } from "vitest";
import { MicProblem, microphone } from "./live";

afterEach(() => vi.unstubAllGlobals());

const blocked = (name: string) => vi.stubGlobal("navigator", {
  mediaDevices: { getUserMedia: () => Promise.reject(Object.assign(new Error(), { name })) } });

test("a blocked or missing microphone says what to do instead", async () => {
  vi.stubGlobal("navigator", {});
  await expect(microphone()).rejects.toThrow("type");
  blocked("NotAllowedError");
  await expect(microphone()).rejects.toThrow(MicProblem);
  await expect(microphone()).rejects.toThrow("blocked");
  blocked("NotFoundError");
  await expect(microphone()).rejects.toThrow("No microphone");
});
