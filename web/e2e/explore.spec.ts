import type { Page, Route } from "@playwright/test";
import { RIGHT, expect, startRevision, submit, test, writeLines } from "./helpers";

const says = (page: Page) => page.getByTestId("graph-says");
const steps = (page: Page) => page.getByRole("article");

async function explore(page: Page, start?: string) {
  await page.goto("/");
  await page.getByRole("button", { name: "Explore nature of roots" }).click();
  await expect(steps(page)).toHaveCount(1);
  if (start) {
    await page.getByRole("button", { name: start, exact: true }).click();
    await expect(page.getByRole("button", { name: start, exact: true })).toHaveAttribute("aria-pressed", "true");
  }
}

async function drag(page: Page, name: RegExp, dx: number, dy: number) {
  const dot = page.getByRole("slider", { name }).locator(".handle-dot");
  await dot.scrollIntoViewIfNeeded();
  const box = (await dot.boundingBox())!;
  const unit = await page.getByTestId("graph").evaluate((svg) => {
    const matrix = (svg as unknown as SVGSVGElement).getScreenCTM()!;
    return { x: matrix.a * Number((svg as HTMLElement).dataset.unitX), y: matrix.d * Number((svg as HTMLElement).dataset.unitY) };
  });
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx * unit.x, y - dy * unit.y, { steps: 8 });
  await page.mouse.up();
}

/** A written segment, as if a model had answered. The first start is left to the real service. */
async function writer(page: Page, answer: (route: Route, written: object) => Promise<void>) {
  await page.route("**/api/composer/segments", async (route) => {
    const body = route.request().postDataJSON();
    if (body.request === null) return route.continue();
    const real = await (await route.fetch({ postData: JSON.stringify({ ...body, request: null, scene: null, recent: [] }) })).json();
    await answer(route, { ...real, model: "cloud_large", segment: {
      ...real.segment, level: "L3", ai_written: true, explanation: ["Think of a lofted shot. The reach is {line} metres."],
      follow_ups: [{ label: "Hit it harder", request: "what if it is hit harder" }] } });
  });
}

test("the target height gives two crossings, one, then none, without asking anyone", async ({ page }) => {
  await explore(page, "A problem");
  await page.getByRole("button", { name: "Twice" }).click();
  await expect(says(page)).toHaveText("The ball is 15 m high at two moments: on the way up and on the way down.");
  const calls: string[] = [];
  page.on("request", (r) => calls.push(r.url()));
  await drag(page, /^Line/, 0, 5);
  await expect(says(page)).toHaveText("The ball is 20 m high at one moment: the top.");
  await drag(page, /^Line/, 0, 5);
  await expect(says(page)).toHaveText("The ball does not get as high as 25 m.");
  expect(calls).toEqual([]);
});

test("the curve moves up and down only", async ({ page }) => {
  await explore(page);
  await expect(says(page)).toHaveText("The curve meets the x-axis at two points.");
  await drag(page, /^Curve/, 3, 0);
  await expect(page.getByTestId("scene-equation")).toHaveAttribute("aria-label", "y = x^2 - 4x + 3");
  await drag(page, /^Curve/, 0, 1);
  await expect(says(page)).toHaveText("The curve touches the x-axis at one point.");
  await drag(page, /^Curve/, 2, 1);
  await expect(page.getByTestId("scene-equation")).toHaveAttribute("aria-label", "y = x^2 - 4x + 5");
  await expect(says(page)).toHaveText("The curve does not meet the x-axis.");
});

test("each of the four starts opens, marked as reviewed", async ({ page }) => {
  await explore(page);
  for (const start of ["A problem", "A picture", "The formula", "The curve"]) {
    await page.getByRole("button", { name: start, exact: true }).click();
    await expect(page.getByRole("button", { name: start, exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(steps(page).last()).toContainText("Reviewed content");
  }
});

test("why adds an explanation below, keeps the earlier one, and undo goes back", async ({ page }) => {
  await writer(page, (route, json) => route.fulfill({ json }));
  await explore(page, "A problem");
  await drag(page, /^Line/, 0, 5);
  const before = await steps(page).count();
  await page.getByRole("textbox", { name: "Ask Tattva" }).fill("Why?");
  await page.keyboard.press("Enter");
  await expect(steps(page)).toHaveCount(before + 1);
  await expect(steps(page).last()).toContainText("The reach is 15 metres.");
  await expect(steps(page).last()).toContainText("Written by AI, numbers checked");
  await expect(steps(page).nth(before - 1)).toContainText("A ball is thrown straight up");
  await drag(page, /^Line/, 0, 2);
  await expect(steps(page).last()).toContainText("The reach is 17 metres.");
  await page.getByRole("button", { name: "Undo" }).click();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(steps(page)).toHaveCount(before);
  await expect(says(page)).toHaveText("The ball is 20 m high at one moment: the top.");
});

test("a change that code can make is marked as built by code", async ({ page }) => {
  await explore(page);
  await page.getByRole("textbox", { name: "Ask Tattva" }).fill("turn it upside down");
  await page.keyboard.press("Enter");
  await expect(steps(page).last()).toContainText("Built by code");
  await expect(page.getByTestId("scene-equation")).toHaveAttribute("aria-label", "y = -x^2 + 4x - 3");
});

test("the scene still works while an explanation is written, and it can be cancelled", async ({ page }) => {
  let release = () => {};
  const held = new Promise<void>((done) => { release = done; });
  await writer(page, async (route, json) => { await held; await route.fulfill({ json }).catch(() => {}); });
  await explore(page);
  await page.getByRole("button", { name: "Why does that happen?" }).click();
  await expect(page.getByText("Writing an explanation")).toBeVisible();
  await drag(page, /^Curve/, 0, 1);
  await expect(says(page)).toHaveText("The curve touches the x-axis at one point.");
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByText("Writing an explanation")).toHaveCount(0);
  release();
  await page.waitForTimeout(300);
  await expect(steps(page)).toHaveCount(1);
  await expect(says(page)).toHaveText("The curve touches the x-axis at one point.");
});

test("closing and coming back restores everything", async ({ page }) => {
  await explore(page, "A problem");
  await page.getByRole("button", { name: "Once" }).click();
  await drag(page, /^Line/, 0, 10);
  const texts = await steps(page).allTextContents();
  await page.reload();
  await expect(steps(page)).toHaveCount(texts.length);
  expect(await steps(page).allTextContents()).toEqual(texts);
  await expect(page.getByText("You said once. At the start it was twice.")).toBeVisible();
  await expect(says(page)).toHaveText("The ball does not get as high as 25 m.");
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(says(page)).toHaveText("The ball is 15 m high at two moments: on the way up and on the way down.");
});

test("checking starts a question with the graph hidden, and exploring alone proves nothing", async ({ page, request, guest }) => {
  const state = async () => (await (await request.get(`/api/learning/topic?learner_id=${guest}`)).json())
    .units.find((unit: { id: string }) => unit.id === "root_nature").state;
  await explore(page);
  await drag(page, /^Curve/, 0, 2);
  expect(await state()).toBe("UNKNOWN");
  await page.getByRole("button", { name: "Check what I've learned" }).click();
  await expect(page.getByText("then choose the reason")).toBeVisible();
  await expect(page.getByTestId("graph")).toHaveCount(0);
  expect(await state()).toBe("UNKNOWN");
});

test("an unfinished question has to be paused first", async ({ page }) => {
  await startRevision(page);
  await writeLines(page, RIGHT.slice(0, 1));
  await page.goto("/explore/root_nature");
  await expect(page.getByRole("alert")).toContainText("Finish or pause your question first.");
  await expect(page.getByTestId("graph")).toHaveCount(0);
  await page.getByRole("button", { name: "Pause it and explore" }).click();
  await expect(steps(page)).toHaveCount(1);
});

test("a saved explanation stays shut during a question", async ({ page }) => {
  await explore(page);
  await startRevision(page);
  await page.goto("/explore/root_nature");
  await expect(page.getByRole("alert")).toContainText("Finish or pause");
  await expect(steps(page)).toHaveCount(0);
  await page.goBack();
  await writeLines(page, RIGHT);
  await submit(page);
});
