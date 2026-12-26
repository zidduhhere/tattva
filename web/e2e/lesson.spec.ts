import { RIGHT, WRONG, expect, pause, startRevision, submit, test, writeLines } from "./helpers";

test("solve, see the first wrong line, correct it, pause and come back", async ({ page }) => {
  await startRevision(page);
  await writeLines(page, WRONG);
  await submit(page);

  await expect(page.getByTestId("mark-1")).toHaveAccessibleName("Line 1 is right");
  await expect(page.getByTestId("mark-2")).toHaveAccessibleName("Line 2 is right");
  await expect(page.getByTestId("mark-3")).toHaveAccessibleName("Look at line 3 again");
  await expect(page.getByText("Line 3 doesn't follow from the line above")).toBeVisible();
  await expect(page.locator("body")).not.toContainText("x = 2 or x = 3");

  await page.getByRole("textbox", { name: "Line 3" }).fill("x=2,3");
  await submit(page);
  await expect(page.getByRole("heading", { name: "You fixed it" })).toBeVisible();
  await expect(page.getByTestId("solution")).toContainText("x = 2 or x = 3");

  await pause(page);
  await expect(page.getByRole("heading", { name: "Lesson paused" })).toBeVisible();
  await page.goto("/quadratics");
  await page.getByRole("button", { name: /^Carry on/ }).click();
  await expect(page.getByRole("heading", { name: "You fixed it" })).toBeVisible();

  await page.getByRole("button", { name: "Next question" }).click();
  await expect(page.getByRole("textbox", { name: "Line 1" })).toHaveValue("");
  await writeLines(page, ["(x+3)(x-2)=0", "x=-3,2"]);
  await submit(page);
  await expect(page.getByRole("heading", { name: "All correct" })).toBeVisible();
  await page.getByRole("button", { name: "Next question" }).click();
  await expect(page.getByRole("heading", { name: "Goal reached" })).toBeVisible();
});

test("asking twice sends one submission", async ({ page }) => {
  let sent = 0;
  page.on("request", (r) => { if (r.url().endsWith("/submissions")) sent += 1; });
  await startRevision(page);
  await writeLines(page, WRONG);
  await page.keyboard.press("ControlOrMeta+Enter");
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(page.getByTestId("mark-3")).toBeVisible();
  expect(sent).toBe(1);
});

test("the whole lesson works from the keyboard", async ({ page }) => {
  await startRevision(page);
  await writeLines(page, RIGHT);
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(page.getByRole("heading", { name: "All correct" })).toBeFocused();
});

test("a draft survives closing the tab without pausing", async ({ page }) => {
  await startRevision(page);
  const saved = page.waitForResponse((r) => r.url().endsWith("/workspace") && r.ok());
  await writeLines(page, ["(x-2)(x-3)=0"]);
  await saved;
  await page.waitForTimeout(1200);
  await page.goto("/quadratics");
  await page.getByRole("button", { name: /^Carry on/ }).click();
  await expect(page.getByRole("textbox", { name: "Line 1" })).toHaveValue("(x-2)(x-3)=0");
});

test("an unreadable line is a question, not a mistake", async ({ page }) => {
  await startRevision(page);
  await writeLines(page, ["(x-2)(x-3)"]);
  await submit(page);
  await expect(page.getByText("Did you mean (x-2)(x-3) = 0?")).toBeVisible();
  await expect(page.getByText("This hasn't counted against you")).toBeVisible();
});

test("a failed save keeps the working and offers another try", async ({ page }) => {
  await startRevision(page);
  await writeLines(page, RIGHT);
  await page.route("**/submissions", (route) => route.abort());
  await submit(page);
  await expect(page.getByRole("alert")).toContainText("couldn't be sent");
  await expect(page.getByRole("textbox", { name: "Line 2" })).toHaveValue("x=2,3");
  await page.unroute("**/submissions");
  await submit(page);
  await expect(page.getByRole("heading", { name: "All correct" })).toBeVisible();
});

test("the page fits a phone", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 720 });
  await startRevision(page);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});
