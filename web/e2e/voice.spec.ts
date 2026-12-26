import { type Page, type WebSocketRoute, chromium } from "@playwright/test";
import { RIGHT, expect, newGuest, pick, startRevision, submit, test, writeLines } from "./helpers";

test("a missing microphone moves the student to the text box", async ({ page }) => {
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException("", "NotAllowedError"));
  });
  await startRevision(page);
  await page.getByRole("button", { name: "Talk" }).click();
  await expect(page.getByTestId("command-says")).toContainText("microphone is blocked");
  await expect(page.getByRole("textbox", { name: "Ask Tattva" })).toBeFocused();
  await expect(page.getByRole("button", { name: "Mute" })).toHaveCount(0);
});

type Harness = { socket: WebSocketRoute; sounds: number[]; notes: string[]; closed: boolean; say: (message: object) => void };

/** A page with a pretend microphone that beeps, talking to a pretend harness. */
async function conversation(baseURL: string, use: (page: Page, harness: Harness) => Promise<void>) {
  const browser = await chromium.launch({
    channel: "chrome", args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] });
  try {
    const page = await browser.newPage({ baseURL });
    const harness = { sounds: [], notes: [], closed: false } as unknown as Harness;
    await page.addInitScript((id) => {
      localStorage.setItem("tattva.learner", id);
      (window as unknown as { said: string[] }).said = [];
      speechSynthesis.speak = (words) => { (window as unknown as { said: string[] }).said.push(words.text); };
    }, newGuest());
    await page.routeWebSocket("**/api/harness/listen", (socket) => {
      harness.socket = socket;
      harness.say = (message) => socket.send(JSON.stringify(message));
      socket.onMessage((message) => { if (typeof message === "string") harness.notes.push(message); else harness.sounds.push(message.length); });
      socket.onClose(() => { harness.closed = true; });
    });
    await startRevision(page);
    await page.getByRole("button", { name: "Talk" }).click();
    await expect(page.getByRole("button", { name: "Mute" })).toBeVisible();
    await use(page, harness);
  } finally {
    await browser.close();
  }
}

const spoken = (page: Page) => page.evaluate(() => (window as unknown as { said: string[] }).said);

test("one tap starts a conversation that streams, and goes on after an answer", async ({ baseURL }) => {
  await conversation(baseURL!, async (page, harness) => {
    await expect.poll(() => harness.sounds.length).toBeGreaterThan(5);      // sound flows without another tap
    expect(new Set(harness.sounds)).toEqual(new Set([2048]));              // 64 ms at a time

    harness.say({ type: "words", text: "give me" });
    await expect(page.getByTestId("hearing")).toHaveText("give me");
    harness.say({ type: "words", text: "give me a hint" });
    await expect(page.getByTestId("hearing")).toHaveText("give me a hint");
    harness.say({ type: "said", text: "Give me a hint.", by: "laptop" });
    await expect(page.locator(".hints li")).toHaveCount(1);
    await expect(page.getByTestId("hearing")).toHaveCount(0);
    await expect(page.getByTestId("heard")).toContainText("Give me a hint.");
    await expect.poll(() => spoken(page)).toEqual(["Here's a hint."]);

    const before = harness.sounds.length;
    await expect.poll(() => harness.sounds.length).toBeGreaterThan(before + 3);
    harness.say({ type: "said", text: "show the graph", by: "laptop" });
    await expect(page.getByTestId("graph")).toBeVisible();
  });
});

test("the harness is told what is on screen, and its answer is spoken without another request", async ({ baseURL }) => {
  await conversation(baseURL!, async (page, harness) => {
    let asked = 0;
    page.on("request", (request) => { if (request.url().endsWith("/api/harness/plan")) asked += 1; });
    harness.say({ type: "started" });
    await expect.poll(() => harness.notes.length).toBe(1);
    const { screen } = JSON.parse(harness.notes[0]!);
    expect(screen).toMatchObject({ unit: "root_solving", phase: "attempting", recent: [{ student: "Practise solving by factorising", talked: false }] });
    expect(screen.shown.join(" ")).toContain("x squared minus 5 x plus 6");
    const talk = { outcome: "talk", reason: null, actions: [], helps: false, understood_by: "cloud_large", tried: [], attempt_id: screen.attempt_id };
    harness.say({ type: "said", text: "I'm a bit nervous", reply: { ...talk, says: "That's all right. We'll take it slowly." } });
    await expect(page.getByTestId("command-says")).toHaveText("That's all right. We'll take it slowly.");
    await expect.poll(() => spoken(page)).toEqual(["That's all right. We'll take it slowly."]);

    harness.say({ type: "started" });
    await expect.poll(() => harness.notes.length).toBe(2);
    expect(JSON.parse(harness.notes[1]!).screen.recent.slice(1)).toEqual([{ student: "I'm a bit nervous", tattva: "That's all right. We'll take it slowly.", talked: true }]);
    harness.say({ type: "said", text: "how do I start", reply: { ...talk, says: "Find two numbers that multiply to 6.", helps: true } });
    await expect(page.getByTestId("command-says")).toContainText("multiply to 6");
    await writeLines(page, RIGHT);
    await submit(page);
    await expect(page.getByText("You had some help on this one")).toBeVisible();
    expect(asked).toBe(0);
  });
});

test("the mute button comes out to the right of the voice button and stops the sound", async ({ baseURL }) => {
  await conversation(baseURL!, async (page, harness) => {
    const mute = page.getByRole("button", { name: "Mute" });
    await page.waitForTimeout(500);
    const voice = (await page.getByRole("button", { name: "End the conversation" }).boundingBox())!;
    const box = (await mute.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(voice.x + voice.width);
    expect(Math.abs(box.y + box.height / 2 - voice.y - voice.height / 2)).toBeLessThan(2);

    harness.say({ type: "words", text: "I think" });
    await expect(page.getByTestId("hearing")).toBeVisible();
    await mute.click();
    await expect(page.getByTestId("hearing")).toHaveCount(0);
    await expect.poll(() => harness.notes).toEqual(["drop"]);
    const sent = harness.sounds.length;
    await page.waitForTimeout(400);
    expect(harness.sounds.length).toBe(sent);
    expect(harness.closed).toBe(false);

    await page.getByRole("button", { name: "Unmute" }).click();
    await expect.poll(() => harness.sounds.length).toBeGreaterThan(sent + 3);
  });
});

test("nothing is sent while Tattva is speaking, so it never hears itself", async ({ baseURL }) => {
  await conversation(baseURL!, async (page, harness) => {
    await page.evaluate(() => Object.defineProperty(speechSynthesis, "speaking", { value: true, configurable: true }));
    await expect.poll(() => harness.notes).toEqual(["drop"]);
    const sent = harness.sounds.length;
    await page.waitForTimeout(400);
    expect(harness.sounds.length).toBe(sent);
    await page.evaluate(() => Object.defineProperty(speechSynthesis, "speaking", { value: false, configurable: true }));
    await expect.poll(() => harness.sounds.length).toBeGreaterThan(sent);
  });
});

test("Tattva doesn't talk over a student who has started again", async ({ baseURL }) => {
  await conversation(baseURL!, async (page, harness) => {
    harness.say({ type: "said", text: "Give me a hint.", by: "laptop" });
    harness.say({ type: "words", text: "no wait" });
    await expect(page.locator(".hints li")).toHaveCount(1);
    await page.waitForTimeout(300);
    expect(await spoken(page)).toEqual([]);
  });
});

test("thinking aloud gets no spoken interruption", async ({ baseURL }) => {
  await conversation(baseURL!, async (page, harness) => {
    await page.route("**/api/harness/plan", (route) => route.fulfill({
      json: { outcome: "unsupported", reason: "not_understood", actions: [], understood_by: "phrase", tried: [] } }));
    harness.say({ type: "said", text: "hmm so six is two times three", by: "whisper" });
    await expect(page.getByTestId("heard")).toContainText("two times three");
    await expect(page.getByTestId("command-says")).toBeVisible();
    expect(await spoken(page)).toEqual([]);
  });
});

test("the conversation lasts across pages and ends with a second tap", async ({ baseURL }) => {
  await conversation(baseURL!, async (page, harness) => {
    await pick(page, "Pause");
    await expect(page.getByRole("heading", { name: "Lesson paused" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Mute" })).toBeVisible();
    await page.getByRole("button", { name: "End the conversation" }).click();
    await expect(page.getByRole("button", { name: "Talk" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Mute" })).toHaveCount(0);
    await expect.poll(() => harness.closed).toBe(true);
  });
});

test("a lost connection says so and lets go of the microphone", async ({ baseURL }) => {
  await conversation(baseURL!, async (page, harness) => {
    await harness.socket.close({ code: 1011 });
    await expect(page.getByTestId("command-says")).toContainText("I can't hear you any more");
    await expect(page.getByRole("button", { name: "Talk" })).toBeVisible();
  });
});
