import type { Page } from "@playwright/test";
import { RIGHT, expect, pause, pick, say, newGuest, noModels, startRevision, submit, test, writeLines } from "./helpers";

async function openGraph(page: Page) {
  await startRevision(page);
  await writeLines(page, RIGHT);
  await submit(page);
  await pick(page, "Show the graph");
  await expect(page.getByTestId("graph-says")).toHaveText("The curve crosses the x-axis at 2 and 3.");
}

/** Where a handle's dot is on the page, and how far one graph unit is. */
async function grip(page: Page, name: RegExp) {
  const dot = page.getByRole("slider", { name }).locator(".handle-dot");
  await dot.scrollIntoViewIfNeeded();
  const box = (await dot.boundingBox())!;
  const unit = await page.getByTestId("graph").evaluate((svg) => {
    const matrix = (svg as unknown as SVGSVGElement).getScreenCTM()!;
    return { x: matrix.a * Number((svg as HTMLElement).dataset.unitX), y: matrix.d * Number((svg as HTMLElement).dataset.unitY) };
  });
  return { x: box.x + box.width / 2, y: box.y + box.height / 2, unit };
}

/** Drag a handle by a number of graph units. */
async function drag(page: Page, name: RegExp, dx: number, dy: number, release = true) {
  const { x, y, unit } = await grip(page, name);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx * unit.x, y - dy * unit.y, { steps: 8 });
  if (release) await page.mouse.up();
}

test("dragging the curve changes equation and graph together, without the server", async ({ page }) => {
  await openGraph(page);
  const calls: string[] = [];
  page.on("request", (r) => { if (!r.url().endsWith("/workspace")) calls.push(r.url()); });
  await drag(page, /^Curve/, 0, -2);
  await expect(page.getByTestId("exploring")).toHaveAttribute("aria-label", "x^2 - 5x + 4 = 0");
  await expect(page.getByTestId("graph-says")).toHaveText("The curve crosses the x-axis at 1 and 4.");
  await expect(page.locator(".question-equation")).toContainText("6");
  expect(calls).toEqual([]);

  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByTestId("graph-says")).toHaveText("The curve crosses the x-axis at 2 and 3.");
  await expect(page.getByRole("textbox", { name: "Line 2" })).toHaveValue("x=2,3");
});

test("dragging a root changes both numbers", async ({ page }) => {
  await openGraph(page);
  await drag(page, /^Root at 3/, 2, 0);
  await expect(page.getByTestId("exploring")).toHaveAttribute("aria-label", "x^2 - 7x + 10 = 0");
});

test("escape during a drag puts the curve back", async ({ page }) => {
  await openGraph(page);
  await drag(page, /^Curve/, 0, 3, false);
  await expect(page.getByTestId("graph-says")).toHaveText("The curve does not meet the x-axis.");
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("graph-says")).toHaveText("The curve crosses the x-axis at 2 and 3.");
  await page.mouse.up();
  await expect(page.getByTestId("graph-says")).toHaveText("The curve crosses the x-axis at 2 and 3.");
});

test("everything moves from the keyboard", async ({ page }) => {
  await openGraph(page);
  await page.getByRole("slider", { name: /^Curve/ }).focus();
  await page.keyboard.press("ArrowUp");
  await expect(page.getByTestId("exploring")).toHaveAttribute("aria-label", "x^2 - 5x + 7 = 0");
  await page.keyboard.press("ArrowDown");
  await page.getByRole("slider", { name: /^Root at 2/ }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByTestId("graph-says")).toHaveText("The curve touches the x-axis once, at 3.");
});

test("a number in the equation can be changed", async ({ page }) => {
  await openGraph(page);
  await page.getByRole("button", { name: "Change c, now 6" }).click();
  await page.getByRole("button", { name: "Decrease c" }).click();
  await expect(page.getByTestId("exploring")).toHaveAttribute("aria-label", "x^2 - 5x + 5 = 0");
});

test("the graph comes back after reopening the lesson", async ({ page }) => {
  await openGraph(page);
  await page.getByRole("slider", { name: /^Curve/ }).focus();
  await page.keyboard.press("ArrowUp");
  await pause(page);
  await expect(page.getByRole("heading", { name: "Lesson paused" })).toBeVisible();
  await pick(page, "Carry on");
  await expect(page.getByTestId("graph-says")).toHaveText("The curve does not meet the x-axis.");
});

test("the graph waits for the prediction", async ({ page }) => {
  await page.goto("/");
  await say(page, "Practise graphs and roots");
  await page.getByRole("radio", { name: "Never" }).waitFor();
  const graph = page.getByRole("button", { name: "Show the graph" });
  await page.getByRole("button", { name: "More" }).click();
  await expect(graph).toBeDisabled();
  await expect(graph).toContainText("After your prediction");
  await page.keyboard.press("Escape");
  await page.getByRole("radio", { name: "Never" }).check();
  await submit(page);
  await pick(page, "Show the graph");
  await expect(page.getByTestId("graph")).toBeVisible();
});

test("dragging works by touch and does not scroll the page", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const page = await context.newPage();
  await page.addInitScript((id) => localStorage.setItem("tattva.learner", id), newGuest());
  await noModels(page);
  await openGraph(page);
  const { x, y, unit } = await grip(page, /^Curve/);
  const before = await page.evaluate(() => scrollY);
  const touch = await context.newCDPSession(page);
  const at = (dy: number) => [{ x, y: y - dy * unit.y }];
  await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: at(0) });
  for (const dy of [0.7, 1.4, 2.1, 3]) await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: at(dy) });
  await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await expect(page.getByTestId("exploring")).toHaveAttribute("aria-label", "x^2 - 5x + 9 = 0");
  expect(await page.evaluate(() => scrollY)).toBe(before);
  await context.close();
});

test("tab reaches the curve and then its roots", async ({ page }) => {
  await openGraph(page);
  await page.getByRole("slider", { name: /^Curve/ }).focus();
  for (const name of [/^Root at 2/, /^Root at 3/]) {
    await page.keyboard.press("Tab");
    await expect(page.getByRole("slider", { name })).toBeFocused();
  }
});
