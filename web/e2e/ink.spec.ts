import type { Page } from "@playwright/test";
import { RIGHT, expect, pick, startRevision, submit, test, writeLines } from "./helpers";

const strokes = (page: Page) => page.locator("[data-ink]");
const tool = (page: Page, name: string) => page.getByRole("button", { name, exact: true }).click();

async function scribble(page: Page, from: [number, number], to: [number, number]) {
  await page.mouse.move(...from);
  await page.mouse.down();
  await page.mouse.move((from[0] + to[0]) / 2, (from[1] + to[1]) / 2 + 6, { steps: 6 });
  await page.mouse.move(...to, { steps: 6 });
  await page.mouse.up();
}

test("ink is drawn, undone, redone and still there after reopening", async ({ page }) => {
  await startRevision(page);
  await scribble(page, [900, 300], [1100, 340]);
  await tool(page, "Highlighter");
  await scribble(page, [900, 420], [1100, 420]);
  await expect(strokes(page)).toHaveCount(2);
  await expect(page.locator('[data-ink="highlighter"]')).toHaveCount(1);
  await tool(page, "Undo");
  await expect(strokes(page)).toHaveCount(1);
  const saved = page.waitForResponse((r) => r.url().endsWith("/workspace") && r.ok());
  await tool(page, "Redo");
  await saved;
  const shapes = await strokes(page).evaluateAll((all) => all.map((path) => path.getAttribute("d")));
  await page.reload();
  await expect(strokes(page)).toHaveCount(2);
  expect(await strokes(page).evaluateAll((all) => all.map((path) => path.getAttribute("d")))).toEqual(shapes);
});

test("ink stays under the pen, at any window size", async ({ page }) => {
  for (const width of [1000, 1440, 1800]) {
    await page.setViewportSize({ width, height: 800 });
    await startRevision(page);
    await scribble(page, [width * 0.6, 300], [width * 0.7, 300]);
    const box = (await strokes(page).last().boundingBox())!;
    expect(Math.abs(box.x - width * 0.6)).toBeLessThan(10);
    expect(Math.abs(box.x + box.width - width * 0.7)).toBeLessThan(10);
  }
});

test("a tap with the pen reaches what is under it, and a stroke does not press it", async ({ page }) => {
  await startRevision(page);
  const line = page.getByRole("textbox", { name: "Line 1" });
  await line.click();
  await expect(line).toBeFocused();
  await expect(strokes(page)).toHaveCount(0);
  await page.goto("/quadratics");
  const button = (await page.getByRole("button", { name: "Practise graphs and roots" }).boundingBox())!;
  await scribble(page, [button.x + 8, button.y + 14], [button.x + button.width - 8, button.y + 14]);
  await expect(strokes(page)).toHaveCount(1);
  await expect(page).toHaveURL(/\/quadratics$/);
});

test("one sweep of the eraser removes what it touched, as one step", async ({ page }) => {
  await startRevision(page);
  for (const y of [300, 340, 480]) await scribble(page, [900, y], [1100, y]);
  await tool(page, "Eraser");
  await scribble(page, [1000, 270], [1000, 390]);
  await expect(strokes(page)).toHaveCount(1);
  await tool(page, "Undo");
  await expect(strokes(page)).toHaveCount(3);
});

test("the graph's handles work while holding the pen", async ({ page }) => {
  await startRevision(page);
  await writeLines(page, RIGHT);
  await submit(page);
  await pick(page, "Show the graph");
  await expect(page.getByTestId("note")).toBeVisible();
  const dot = (await page.getByRole("slider", { name: /^Curve/ }).locator(".handle-dot").boundingBox())!;
  await page.mouse.move(dot.x + dot.width / 2, dot.y + dot.height / 2);
  await page.mouse.down();
  await page.mouse.move(dot.x + dot.width / 2, dot.y - 60, { steps: 6 });
  await page.mouse.up();
  await expect(strokes(page)).toHaveCount(0);
  await expect(page.getByTestId("exploring")).not.toHaveAttribute("aria-label", "x^2 - 5x + 6 = 0");
  await expect(page.getByTestId("note")).toHaveCount(0);
});

/** How far each tick is from the nearest dot, in page units. */
const offDots = (page: Page) => page.getByTestId("graph").evaluate((svg) => {
  const sheet = document.querySelector(".sheet")!.getBoundingClientRect();
  const scale = sheet.width / (document.querySelector(".sheet") as HTMLElement).offsetWidth;
  const ticks = [...svg.querySelectorAll("[data-tick]")];
  if (ticks.length < 4) return 99;
  return Math.max(...ticks.map((tick) => {
    const box = tick.getBoundingClientRect();
    const at = tick.getAttribute("data-tick") === "x" ? box.x + box.width / 2 - sheet.x : box.y + box.height / 2 - sheet.y;
    const units = at / scale;
    return Math.abs(units - Math.round(units / 24) * 24);
  }));
});

test("the graph's numbers sit on the page's dots, before and after a drag", async ({ page }) => {
  await page.setViewportSize({ width: 1300, height: 800 });
  await startRevision(page);
  await writeLines(page, RIGHT);
  await submit(page);
  await pick(page, "Show the graph");
  await expect.poll(() => offDots(page)).toBeLessThan(0.8);
  await page.getByRole("slider", { name: /^Curve/ }).focus();
  for (let i = 0; i < 12; i += 1) await page.keyboard.press("ArrowDown");
  await expect.poll(() => offDots(page)).toBeLessThan(0.8);
  await page.goto("/explore/root_nature");
  await expect.poll(() => offDots(page)).toBeLessThan(0.8);
});

test("a hint is written below the student's ink", async ({ page }) => {
  await startRevision(page);
  const line = (await page.getByRole("textbox", { name: "Line 1" }).boundingBox())!;
  for (const drop of [80, 160, 240, 310]) await scribble(page, [line.x + 40, line.y + drop], [line.x + 240, line.y + drop]);
  await pick(page, "Give me a hint");
  const hint = (await page.locator(".hints li").boundingBox())!;
  const ink = (await strokes(page).last().boundingBox())!;
  expect(hint.y).toBeGreaterThan(ink.y + ink.height);
});

test("a new question starts with a clean page", async ({ page }) => {
  await startRevision(page);
  await scribble(page, [900, 300], [1100, 340]);
  await writeLines(page, RIGHT);
  await submit(page);
  await page.getByRole("button", { name: "Next question" }).click();
  await expect(page.getByRole("textbox", { name: "Line 1" })).toHaveValue("");
  await expect(strokes(page)).toHaveCount(0);
});

test("with reduced motion the writing is simply there", async ({ page }) => {
  await startRevision(page);
  expect(await page.locator(".word").first().evaluate((word) => getComputedStyle(word).animationName)).toBe("none");
});

test("the same three tools and the voice button are on every screen", async ({ page }) => {
  const names = () => page.getByRole("group", { name: "Tools" }).getByRole("button")
    .evaluateAll((all) => all.map((button) => button.getAttribute("aria-label")));
  for (const path of ["/", "/quadratics", "/explore/root_nature"]) {
    await page.goto(path);
    await expect.poll(names).toEqual(["Pen", "Highlighter", "Eraser", "Talk"]);
  }
  await startRevision(page);
  expect(await names()).toEqual(["Pen", "Highlighter", "Eraser", "Talk"]);
});

test("pressing the tool in hand puts it down", async ({ page }) => {
  await startRevision(page);
  await tool(page, "Pen");
  await expect(page.getByRole("button", { name: "Pen" })).toHaveAttribute("aria-pressed", "false");
  await scribble(page, [900, 300], [1100, 340]);
  await expect(strokes(page)).toHaveCount(0);
  await page.keyboard.press("p");
  await scribble(page, [900, 300], [1100, 340]);
  await expect(strokes(page)).toHaveCount(1);
});

test("the pen draws on the home page, and a tap still opens a topic", async ({ page }) => {
  await page.goto("/");
  const topic = page.getByRole("button", { name: "Quadratic equations", exact: true });
  const box = (await topic.boundingBox())!;
  await scribble(page, [box.x + 10, box.y + 60], [box.x + box.width - 10, box.y + 70]);
  await expect(strokes(page)).toHaveCount(1);
  await expect(page).toHaveURL(/\/$/);
  await tool(page, "Eraser");
  await scribble(page, [box.x + 60, box.y + 30], [box.x + 60, box.y + 110]);
  await expect(strokes(page)).toHaveCount(0);
  await topic.click();
  await expect(page).toHaveURL(/\/quadratics$/);
});

test("the toolbar is small", async ({ page }) => {
  await page.goto("/");
  const bar = (await page.getByRole("group", { name: "Tools" }).boundingBox())!;
  expect(bar.height).toBeLessThan(54);
  expect(bar.width).toBeLessThan(230);
});

test("undo and redo work from the keyboard, also before a lesson", async ({ page }) => {
  for (const open of [() => page.goto("/quadratics"), () => startRevision(page)]) {
    await open();
    await page.getByRole("button", { name: "Undo" }).waitFor();
    await scribble(page, [300, 490], [420, 500]);
    await expect(strokes(page)).toHaveCount(1);
    await page.keyboard.press("ControlOrMeta+z");
    await expect(strokes(page)).toHaveCount(0);
    await page.keyboard.press("ControlOrMeta+Shift+z");
    await expect(strokes(page)).toHaveCount(1);
  }
});

test("the tool in hand is marked without a filled background", async ({ page }) => {
  await page.goto("/");
  const pen = page.getByRole("button", { name: "Pen" });
  await pen.hover();
  expect(await pen.evaluate((button) => getComputedStyle(button).backgroundColor)).toBe("rgba(0, 0, 0, 0)");
  const mark = (name: string) => page.getByRole("button", { name }).evaluate((button) => getComputedStyle(button, "::after").content);
  expect([await mark("Pen"), await mark("Eraser")]).toEqual(['""', "none"]);
});
