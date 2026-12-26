import { RIGHT, expect, modelSays, say, startRevision, test, writeLines } from "./helpers";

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
  await page.goto("/");
  const request = "Why do some curves never touch the x-axis?";
  await modelSays(page, { outcome: "plan", actions: [{ id: "a1", tool: "explore", args: { request, strategy: null } }] });
  await say(page, request);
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

test("what was understood clears away by itself", async ({ page }) => {
  await page.clock.install();
  await startRevision(page);
  await say(page, "undo");
  await expect(page.getByTestId("command-says")).toContainText("nothing to undo");
  await page.clock.fastForward(9000);
  await expect(page.getByTestId("heard")).toHaveCount(0);
  await expect(page.getByTestId("command-says")).toHaveCount(0);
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
