import { type Page, type WebSocketRoute, chromium } from "@playwright/test";
import { RIGHT, expect, modelTakes, newGuest, noModels, pick, startRevision, step, submit, test, voice, writeLines } from "./helpers";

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

type Harness = { socket: WebSocketRoute; sounds: number[]; notes: string[]; said: string[]; closed: boolean; say: (message: object) => void };

/** A page with a pretend microphone that beeps, talking to a pretend harness. */
async function conversation(baseURL: string, use: (page: Page, harness: Harness) => Promise<void>, seconds?: number) {
  const browser = await chromium.launch({
    channel: "chrome", args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] });
  try {
    const page = await browser.newPage({ baseURL });
    const harness = { sounds: [], notes: [], said: await voice(page, seconds), closed: false } as unknown as Harness;
    await page.addInitScript((id) => {
      localStorage.setItem("tattva.learner", id);
      speechSynthesis.speak = (words) => { (window as unknown as { fallback: string }).fallback = words.text; };
    }, newGuest());
    await noModels(page);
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
    await expect.poll(() => harness.said).toEqual(["Here's a hint."]);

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
    await expect.poll(() => harness.said.join(" ")).toBe("That's all right. We'll take it slowly.");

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

test("nothing is sent while the browser's own voice is speaking, so it never hears itself", async ({ baseURL }) => {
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
    expect(harness.said).toEqual([]);
  });
});

test("thinking aloud gets no spoken interruption", async ({ baseURL }) => {
  await conversation(baseURL!, async (page, harness) => {
    await page.route("**/api/harness/plan", (route) => route.fulfill({
      json: { outcome: "unsupported", reason: "not_understood", actions: [], understood_by: "phrase", tried: [] } }));
    harness.say({ type: "said", text: "hmm so six is two times three", by: "whisper" });
    await expect(page.getByTestId("heard")).toContainText("two times three");
    await expect(page.getByTestId("command-says")).toBeVisible();
    expect(harness.said).toEqual([]);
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

const TALK = { outcome: "talk", reason: null, actions: [], helps: false, understood_by: "cloud_large", tried: [] };
const attempt = async (harness: Harness) => {
  harness.say({ type: "started" });
  await expect.poll(() => harness.notes.some((note) => note.includes("attempt_id"))).toBe(true);
  return JSON.parse(harness.notes.findLast((note) => note.includes("attempt_id"))!).screen.attempt_id as string;
};
const playing = (page: Page) => page.locator(".subtitle mark");

test("the student can talk over Tattva, and it stops", async ({ baseURL }) => {
  await conversation(baseURL!, async (page, harness) => {
    const attempt_id = await attempt(harness);
    harness.say({ type: "said", text: "how do I start", reply: { ...TALK, attempt_id, says: "Look for two numbers that multiply to 6. What pair comes to mind?" } });
    await expect(playing(page)).toHaveCount(1);
    const sent = harness.sounds.length;
    await expect.poll(() => harness.sounds.length).toBeGreaterThan(sent + 3);        // it is still listening
    harness.say({ type: "started" });
    harness.say({ type: "nothing" });                                              // a cough
    await page.waitForTimeout(200);
    await expect(playing(page)).toHaveCount(1);
    harness.say({ type: "started" });
    harness.say({ type: "words", text: "wait" });
    await expect(page.getByTestId("hearing")).toHaveText("wait");
    harness.say({ type: "nothing" });
    await page.waitForTimeout(200);
    await expect(playing(page)).toHaveCount(0);
  }, 6);
});

test("Tattva doesn't answer its own voice", async ({ baseURL }) => {
  await conversation(baseURL!, async (page, harness) => {
    const attempt_id = await attempt(harness);
    harness.say({ type: "said", text: "how do I start", reply: { ...TALK, attempt_id, says: "Look for two numbers that multiply to 6. What pair comes to mind?" } });
    await expect(playing(page)).toHaveCount(1);
    harness.say({ type: "started" });
    harness.say({ type: "words", text: "two numbers that multiply" });
    await expect.poll(() => harness.notes.at(-1)).toBe("drop");
    harness.say({ type: "started" });
    harness.say({ type: "said", text: "What pair", reply: { ...TALK, attempt_id, says: "Never said." } });
    await page.waitForTimeout(200);
    await expect(playing(page)).toHaveCount(1);
    await expect(page.getByTestId("command-says")).toContainText("Look for two numbers");
  }, 6);
});

test("without the natural voice the browser's own is used", async ({ baseURL }) => {
  await conversation(baseURL!, async (page, harness) => {
    await page.route("**/api/harness/speak", (route) => route.fulfill({ status: 503, json: { detail: "voice_unavailable" } }));
    harness.say({ type: "said", text: "Give me a hint." });
    await expect.poll(() => page.evaluate(() => (window as unknown as { fallback: string }).fallback)).toBe("Here's a hint.");
  });
});

type Shared = { did: string[]; now: string[]; picture: string | null };
const shared = (harness: Harness) => harness.notes.filter((note) => note.includes('"canvas"')).map((note) => JSON.parse(note).canvas as Shared);
async function draw(page: Page, at = { x: 300, y: 520 }) {
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  for (let i = 1; i <= 12; i += 1) await page.mouse.move(at.x + i * 8, at.y + (i % 2) * 22);
}

test("the page is shared only when the student does something on it", async ({ baseURL }) => {
  await conversation(baseURL!, async (page, harness) => {
    const eye = page.getByRole("img", { name: "Tattva can see what you just did" });
    const attempt_id = await attempt(harness);
    await page.waitForTimeout(500);
    expect(shared(harness)).toEqual([]);
    await expect(eye).toHaveCount(0);

    await draw(page);
    await expect.poll(() => harness.notes.at(-1)).toBe('{"pen":"down"}');
    expect(shared(harness)).toEqual([]);
    await page.mouse.up();
    await expect.poll(() => shared(harness).length).toBe(1);
    const [first] = shared(harness);
    expect(first!.did).toEqual(["drew"]);
    expect(first!.picture).toMatch(/^data:image\/png;base64,/);
    await expect(eye).toBeVisible();

    harness.say({ type: "said", text: "what is this", reply: { ...TALK, attempt_id, says: "Tell me about it.", saw: true } });
    await expect(eye).toHaveCount(0);
    await writeLines(page, ["(x-2)(x-3)=0"]);
    await expect.poll(() => shared(harness).length).toBe(2);
    expect(shared(harness)[1]).toEqual({ did: ["typed"], now: ["Line 1: (x-2)(x-3)=0"], picture: null });      // what was drawn before is not sent again
  });
});

test("the picture shows the words, the graph and the new ink in blue", async ({ baseURL }) => {
  await conversation(baseURL!, async (page, harness) => {
    harness.say({ type: "said", text: "show the graph" });
    await expect(page.getByTestId("graph")).toBeVisible();
    await draw(page);
    await page.mouse.up();
    await expect.poll(() => shared(harness).length).toBe(1);
    const { picture, now } = shared(harness)[0]!;
    expect(now.join()).toContain("Graph: ");
    expect(picture!.length).toBeLessThan(300_000);
    const found = await page.evaluate(async (source) => {
      const image = new Image();
      image.src = source;
      await image.decode();
      const paper = new OffscreenCanvas(image.width, image.height).getContext("2d")!;
      paper.drawImage(image, 0, 0);
      const { data } = paper.getImageData(0, 0, image.width, image.height);
      let blue = 0, black = 0;
      for (let i = 0; i < data.length; i += 4) {
        if (data[i]! < 60 && data[i + 1]! < 70 && data[i + 2]! > 180) blue += 1;
        if (data[i]! < 60 && data[i + 1]! < 60 && data[i + 2]! < 60) black += 1;
      }
      return { blue, black };
    }, picture!);
    expect(found.blue).toBeGreaterThan(100);
    expect(found.black).toBeGreaterThan(500);
  });
});

test("nothing is shared once the conversation has ended", async ({ baseURL }) => {
  await conversation(baseURL!, async (page, harness) => {
    await page.getByRole("button", { name: "End the conversation" }).click();
    await draw(page);
    await page.mouse.up();
    await page.waitForTimeout(500);
    expect(harness.notes).toEqual([]);
  });
});

test("a spoken request goes on step by step, and only its answer is spoken", async ({ baseURL }) => {
  await conversation(baseURL!, async (page, harness) => {
    harness.say({ type: "started" });
    await expect.poll(() => harness.notes.length).toBe(1);
    const { attempt_id } = JSON.parse(harness.notes[0]!).screen;
    const told = await modelTakes(page, { says: "I've put the steps beside the question." });
    harness.say({ type: "said", text: "explain this skill and tell me when it's there", reply: { reason: null, says: "", helps: false, understood_by: "cloud_large", tried: [],
      attempt_id, ...step("explain_unit", { unit: "root_solving" }, "tell them") } });
    await expect(page.getByTestId("command-says")).toContainText("I've put the steps beside the question.");
    expect(told[0]!.context.done).toMatchObject([{ tool: "explain_unit", ok: true }]);
    await expect.poll(() => harness.said[0]).toBe("I've put the steps beside the question.");
  });
});

test("saying pause ends a longer request at once", async ({ baseURL }) => {
  await conversation(baseURL!, async (page, harness) => {
    harness.say({ type: "started" });
    await expect.poll(() => harness.notes.length).toBe(1);
    const { attempt_id } = JSON.parse(harness.notes[0]!).screen;
    let asked = false;
    await page.route("**/api/harness/plan", async (route) => { asked = true; await new Promise((resolve) => setTimeout(resolve, 8000)); await route.abort().catch(() => {}); });
    const reply = { reason: null, says: "", helps: false, tried: [], attempt_id };
    harness.say({ type: "said", text: "explain this and then help me", reply: { ...reply, understood_by: "cloud_large", ...step("explain_unit", { unit: "root_solving" }, "help") } });
    await expect.poll(() => asked).toBe(true);
    harness.say({ type: "said", text: "pause", reply: { ...reply, understood_by: "phrase", ...step("pause_session", {}) } });
    await expect(page.getByRole("heading", { name: /paused/i })).toBeVisible({ timeout: 2000 });
  });
});
