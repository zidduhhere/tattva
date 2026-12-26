import { type Page, test as base } from "@playwright/test";

export const newGuest = () => `guest-${Math.random().toString(36).slice(2, 12)}`;

/** Every test gets its own fictional guest, so tests can run side by side. */
export const test = base.extend<{ guest: string }>({
  guest: [async ({ page }, use) => {
    const id = newGuest();
    await page.addInitScript((learner) => localStorage.setItem("tattva.learner", learner), id);
    await use(id);
  }, { auto: true }],
});

export { expect } from "@playwright/test";

export const WRONG = ["x^2-5x+6=0", "(x-2)(x-3)=0", "x=-2,-3"];
export const RIGHT = ["(x-2)(x-3)=0", "x=2,3"];

export async function startRevision(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "Start factorising" }).click();
  await page.getByRole("textbox", { name: "Line 1" }).waitFor();
}

export async function writeLines(page: Page, lines: string[]) {
  await page.getByRole("textbox", { name: "Line 1" }).focus();
  for (const [index, line] of lines.entries()) {
    if (index > 0) await page.keyboard.press("Enter");
    await page.keyboard.type(line);
  }
}

export async function submit(page: Page) {
  await page.getByRole("button", { name: "Check my work" }).click();
}
