import type { Page } from "@playwright/test";
import { RIGHT, expect, say, startRevision, submit, test, writeLines } from "./helpers";

const title = (page: Page, name: string) => expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
const started = (page: Page) => expect(page.getByRole("textbox", { name: "Line 1" })).toBeVisible();

test("a topic, a time and an exam said together start the lesson", async ({ page }) => {
  await page.goto("/quadratics");
  await title(page, "What would you like to work on?");
  await say(page, "My exam is tomorrow, factorising for 20 minutes");
  await started(page);
  await expect(page.getByText("20 min left")).toBeVisible();
});

test("said in parts, each part is remembered and only the missing one is asked for", async ({ page }) => {
  await page.goto("/");
  await say(page, "I have an exam tomorrow");
  await title(page, "What should we practise?");
  await expect(page.getByText("Your exam is tomorrow.")).toBeVisible();
  await page.getByRole("button", { name: "Solving by factorising" }).click();
  await title(page, "How long do you have?");
  await page.getByRole("button", { name: "Half an hour" }).click();
  await started(page);
  await expect(page.getByText("30 min left")).toBeVisible();
});

test("without an exam, a topic is enough and there is no clock", async ({ page }) => {
  await page.goto("/quadratics");
  await page.getByRole("button", { name: "Practise solving by factorising" }).click();
  await started(page);
  await expect(page.getByText(/min left/)).toHaveCount(0);
});

test("what was said before is forgotten once home", async ({ page }) => {
  await page.goto("/quadratics");
  await say(page, "I have an exam tomorrow");
  await title(page, "What should we practise?");
  await page.getByRole("link", { name: "tattva" }).click();
  await page.getByRole("button", { name: "Quadratic equations", exact: true }).click();
  await title(page, "What would you like to work on?");
});

test("the time left can be changed in a lesson", async ({ page }) => {
  await startRevision(page);
  await say(page, "I only have 5 minutes left");
  await expect(page.getByText("5 min left")).toBeVisible();
  await say(page, "no limit");
  await expect(page.getByText(/min left/)).toHaveCount(0);
});

test("a why question opens exploring with an answer", async ({ page }) => {
  // As if no model could answer: the reviewed text comes back with a note.
  await page.route("**/api/composer/segments", async (route) => {
    const body = route.request().postDataJSON();
    if (body.request === null) return route.continue();
    const reply = await (await route.fetch({ postData: JSON.stringify({ ...body, request: null, scene: null, recent: [] }) })).json();
    await route.fulfill({ json: { ...reply, note: "A new explanation wasn't available, so here is the reviewed one." } });
  });
  await page.goto("/quadratics");
  await page.getByRole("button", { name: "Why do some curves never touch the x-axis?" }).click();
  await expect(page).toHaveURL(/\/explore\/root_nature$/);
  await expect(page.getByTestId("command-says")).toContainText("A new explanation wasn't available");
  await expect(page.getByTestId("graph")).toBeVisible();
  await expect(page.getByRole("article")).toHaveCount(1);           // the same text is not written twice
});

test("work is checked when the student asks for it", async ({ page }) => {
  await startRevision(page);
  await say(page, "check my work");
  await expect(page.getByTestId("command-says")).toHaveText("Write at least one line first.");
  await writeLines(page, RIGHT);
  await say(page, "I'm done");
  await expect(page.getByRole("heading", { name: "All correct" })).toBeVisible();
});

test("the curve beside the question can be dragged", async ({ page }) => {
  await page.goto("/quadratics");
  await expect(page.getByTestId("note")).toBeVisible();
  await page.getByRole("slider", { name: /^Curve/ }).focus();
  for (let i = 0; i < 5; i += 1) await page.keyboard.press("ArrowUp");
  await expect(page.getByTestId("graph-says")).toHaveText("The curve does not meet the x-axis.");
});

test("nothing on the canvas looks like a button", async ({ page }) => {
  const pills = () => page.locator(".sheet button, .plain-page button:not(.topic)").evaluateAll((all) => all
    .filter((button) => { const style = getComputedStyle(button); return style.borderTopWidth !== "0px" || style.backgroundColor !== "rgba(0, 0, 0, 0)"; })
    .map((button) => button.textContent));
  await page.goto("/quadratics");
  await title(page, "What would you like to work on?");
  expect(await pills()).toEqual([]);
  await startRevision(page);
  expect(await pills()).toEqual([]);
  await writeLines(page, RIGHT);
  await submit(page);
  await expect(page.getByRole("button", { name: "Next question" })).toBeVisible();
  expect(await pills()).toEqual([]);
  await page.goto("/explore/root_nature");
  await expect(page.getByRole("article")).toHaveCount(1);
  expect(await pills()).toEqual([]);
});

test("what was understood clears away by itself", async ({ page }) => {
  await page.clock.install();
  await page.goto("/quadratics");
  await say(page, "I have an exam tomorrow");
  await expect(page.getByTestId("understood")).toBeVisible();       // the request has finished
  await page.clock.fastForward(9000);
  await expect(page.getByTestId("heard")).toHaveCount(0);
});

test("a question is one line, and nothing around it asks to be pressed", async ({ page }) => {
  await startRevision(page);
  const title = page.getByRole("heading", { level: 1 });
  expect((await title.boundingBox())!.height).toBeLessThan(60);
  await expect(page.locator(".sheet button")).toHaveCount(0);
  await expect(page.getByRole("textbox", { name: "Line 1" })).not.toHaveAttribute("placeholder", /./);
});

test("tapping the empty space below the question starts typing", async ({ page }) => {
  await startRevision(page);
  const line = (await page.getByRole("textbox", { name: "Line 1" }).boundingBox())!;
  await page.mouse.click(line.x + 80, line.y + 130);
  await page.keyboard.type("(x-2)(x-3)=0");
  await expect(page.getByRole("textbox", { name: "Line 1" })).toHaveValue("(x-2)(x-3)=0");
});

test("opening the graph early says what it costs", async ({ page }) => {
  await startRevision(page);
  await say(page, "show the graph");
  await expect(page.getByTestId("command-says")).toContainText("This question now counts as done with help.");
});
