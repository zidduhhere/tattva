import { type Page, test as base } from "@playwright/test";

export const newGuest = () => `guest-${Math.random().toString(36).slice(2, 12)}`;

/** Known phrases only: these tests must not depend on a model, or use up its requests. */
export const noModels = (page: Page) =>
  page.route("**/api/harness/plan", (route) => route.continue({ url: `${route.request().url()}?models=false` }));

/** Every test gets its own fictional guest, so tests can run side by side. */
export const test = base.extend<{ guest: string }>({
  guest: [async ({ page }, use) => {
    const id = newGuest();
    await page.addInitScript((learner) => localStorage.setItem("tattva.learner", learner), id);
    await noModels(page);
    await use(id);
  }, { auto: true }],
});

export { expect } from "@playwright/test";

export const WRONG = ["x^2-5x+6=0", "(x-2)(x-3)=0", "x=-2,-3"];
export const RIGHT = ["(x-2)(x-3)=0", "x=2,3"];

export async function startRevision(page: Page) {
  await page.goto("/");
  await say(page, "Practise solving by factorising");
  await page.getByRole("textbox", { name: "Line 1" }).waitFor();
  await pick(page, "Put the text box away");
}

export async function writeLines(page: Page, lines: string[]) {
  await page.getByRole("textbox", { name: "Line 1" }).focus();
  for (const [index, line] of lines.entries()) {
    if (index > 0) await page.keyboard.press("Enter");
    await page.keyboard.type(line);
  }
}

/** Everything that can be asked for aloud is in the menu too. */
export async function pick(page: Page, name: string) {
  await page.getByRole("button", { name: "More" }).click();
  await page.locator(".menu-list").getByRole("button", { name }).click();
}

export async function submit(page: Page) {
  await pick(page, "Check my work");
}

/** The box for typed requests stays shut until it is wanted. */
export async function openBox(page: Page) {
  const box = page.getByRole("textbox", { name: "Ask Tattva" });
  if (await box.isVisible()) return box;
  await pick(page, "Type a request");
  return box;
}

export async function say(page: Page, text: string) {
  const box = await openBox(page);
  await box.fill(text);
  await box.press("Enter");
}

/** Answer one request in place of the model. Known phrases still go to the harness. */
export async function modelSays(page: Page, reply: object) {
  await page.route("**/api/harness/plan", (route) => route.fulfill({
    json: { outcome: "talk", reason: null, actions: [], says: "", helps: false, understood_by: "cloud_large", tried: [], ...reply } }), { times: 1 });
}

/** Answer one request step by step, and keep what the model was told each time. */
export async function modelTakes(page: Page, ...replies: object[]) {
  const told: { text: string; context: { done?: { tool: string; ok: boolean; result: string }[]; shown: string[] } }[] = [];
  await page.route("**/api/harness/plan", (route) => {
    told.push(route.request().postDataJSON());
    return route.fulfill({ json: { outcome: "talk", reason: null, actions: [], says: "", helps: false, understood_by: "cloud_large", tried: [], then: null, ...replies[told.length - 1] } });
  }, { times: replies.length });
  return told;
}

export const step = (tool: string, args: object, then: string | null = null) =>
  ({ outcome: "plan", actions: [{ id: "a1", tool, args }], then });

/** Stand in for the natural voice: remembers each sentence, and plays silence that lasts `seconds`. */
export async function voice(page: Page, seconds = 0.05): Promise<string[]> {
  const said: string[] = [];
  await page.route("**/api/harness/speak", (route) => {
    said.push(route.request().postDataJSON().text);
    return route.fulfill({ contentType: "audio/L16;rate=24000;channels=1", body: Buffer.alloc(Math.round(24_000 * seconds) * 2) });
  });
  return said;
}

export async function pause(page: Page) {
  await pick(page, "Pause");
}
