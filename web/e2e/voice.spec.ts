import { chromium, type Page } from "@playwright/test";
import { expect, newGuest, startRevision, test } from "./helpers";

test("a missing microphone moves the student to the text box", async ({ page }) => {
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException("", "NotAllowedError"));
  });
  await startRevision(page);
  await page.getByRole("button", { name: "Talk" }).click();
  await expect(page.getByTestId("command-says")).toContainText("microphone is blocked");
  await expect(page.getByRole("textbox", { name: "Ask Tattva" })).toBeFocused();
});

async function withMicrophone(baseURL: string, use: (page: Page) => Promise<void>) {
  const browser = await chromium.launch({
    channel: "chrome", args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] });
  const page = await browser.newPage({ baseURL });
  await page.addInitScript((id) => localStorage.setItem("tattva.learner", id), newGuest());
  await use(page);
  await browser.close();
}

test("a spoken request is shown, carried out and answered aloud", async ({ baseURL }) => {
  await withMicrophone(baseURL!, async (page) => {
    await page.addInitScript(() => {
      (window as unknown as { said: string[] }).said = [];
      speechSynthesis.speak = (words) => { (window as unknown as { said: string[] }).said.push(words.text); };
    });
    let bytes = 0;
    await page.route("**/api/harness/transcribe", async (route) => {
      bytes = route.request().postDataBuffer()?.length ?? 0;
      await route.fulfill({ json: { text: "Give me a hint." } });
    });
    await startRevision(page);
    await page.getByRole("button", { name: "Talk" }).click();
    await expect(page.getByRole("button", { name: "Stop and send" })).toBeVisible();
    await page.waitForTimeout(600);
    await page.getByRole("button", { name: "Stop and send" }).click();
    await expect(page.locator(".hints li")).toHaveCount(1);
    await expect(page.getByTestId("heard")).toContainText("Give me a hint.");
    expect(bytes).toBeGreaterThan(500);
    expect(await page.evaluate(() => (window as unknown as { said: string[] }).said)).toEqual(["Here's a hint."]);
  });
});

test("escape drops the recording and nothing is sent", async ({ baseURL }) => {
  await withMicrophone(baseURL!, async (page) => {
    let sent = 0;
    await startRevision(page);
    page.on("request", (r) => { if (r.url().includes("/api/harness/")) sent += 1; });
    await page.getByRole("button", { name: "Talk" }).click();
    await expect(page.getByRole("button", { name: "Stop and send" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("button", { name: "Talk" })).toBeVisible();
    expect(sent).toBe(0);
  });
});

test("no speech asks the student to try again", async ({ baseURL }) => {
  await withMicrophone(baseURL!, async (page) => {
    await page.route("**/api/harness/transcribe", (route) => route.fulfill({ status: 422, json: { detail: "no_speech" } }));
    await startRevision(page);
    await page.getByRole("button", { name: "Talk" }).click();
    await page.getByRole("button", { name: "Stop and send" }).click();
    await expect(page.getByTestId("command-says")).toContainText("didn't hear anything");
  });
});
