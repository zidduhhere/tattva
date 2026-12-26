import { RIGHT, expect, modelSays, say, startRevision, submit, test, writeLines } from "./helpers";

const OPENING = "Take me back to yesterday's lesson, show the graph beside the equation, and let me change the six.";

test("the opening request reopens the sample lesson with the graph and an adjustable six", async ({ page, request }) => {
  expect((await request.post("/api/learning/demo/reset")).ok()).toBe(true);
  await page.addInitScript(() => localStorage.setItem("tattva.learner", "arjun"));
  await page.goto("/");
  await say(page, OPENING);
  await expect(page.getByTestId("graph-says")).toHaveText("The curve crosses the x-axis at 2 and 3.");
  await expect(page.getByRole("button", { name: "Increase c" })).toBeVisible();
  await expect(page.getByText("Sample data")).toBeVisible();
  await page.getByRole("button", { name: "More" }).click();
  await expect(page.getByRole("button", { name: "Type a request" }).or(page.getByRole("button", { name: "Put the text box away" }))).toContainText("understood from a known phrase");
  await page.keyboard.press("Escape");

  const lines = await page.getByRole("textbox", { name: /^Line/ }).evaluateAll((all) => all.map((i) => (i as HTMLInputElement).value));
  await say(page, "undo");
  await expect(page.getByRole("button", { name: "Change c, now 6" })).toBeVisible();
  await say(page, "undo");
  await expect(page.getByTestId("graph")).toHaveCount(0);
  expect(await page.getByRole("textbox", { name: /^Line/ }).evaluateAll((all) => all.map((i) => (i as HTMLInputElement).value))).toEqual(lines);
});

test("a typed change moves the graph", async ({ page }) => {
  await startRevision(page);
  await writeLines(page, RIGHT);
  await submit(page);
  await say(page, "Show the graph and change the six to four");
  await expect(page.getByTestId("graph-says")).toHaveText("The curve crosses the x-axis at 1 and 4.");
  await say(page, "change the nine to four");
  await expect(page.getByTestId("command-says")).toContainText("There's no 9 in");
});

test("a request nobody knows offers examples that work", async ({ page }) => {
  await startRevision(page);
  await modelSays(page, { outcome: "unsupported", reason: "not_understood", understood_by: "none" });
  await say(page, "mark this as understood");
  await expect(page.getByTestId("command-says")).toContainText("didn't understand");
  await page.getByRole("button", { name: "Give me a hint", exact: true }).last().click();
  await expect(page.locator(".hints li")).toHaveCount(1);
});

test("an explanation opens beside the work and counts as help", async ({ page }) => {
  await startRevision(page);
  await say(page, "explain this");
  await expect(page.getByRole("region", { name: "Explanation" })).toContainText("Put the equation in standard form");
  await writeLines(page, RIGHT);
  await submit(page);
  await expect(page.getByText("You had some help on this one")).toBeVisible();
});

test("pause, carry on and go home by typing", async ({ page }) => {
  await startRevision(page);
  await say(page, "stop");
  await expect(page.getByRole("heading", { name: "Lesson paused" })).toBeVisible();
  await say(page, "continue where I stopped");
  await expect(page.getByRole("textbox", { name: "Line 1" })).toBeVisible();
  await say(page, "take me home");
  await expect(page.getByRole("heading", { name: "What shall we learn today?" })).toBeVisible();
  await say(page, "give me a hint");
  await expect(page.getByTestId("command-says")).toContainText("Open a lesson first");
});
