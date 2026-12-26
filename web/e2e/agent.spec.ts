import { RIGHT, WRONG, expect, modelTakes, say, startRevision, step, submit, test, writeLines } from "./helpers";

test("a request is carried out step by step, and each step is told what really happened", async ({ page }) => {
  await startRevision(page);
  await writeLines(page, RIGHT);
  await submit(page);
  const told = await modelTakes(page,
    step("show_graph", { source: null, position: "beside" }, "make the last number 9 and compare"),
    step("set_coefficient", { coefficient: "c", from_value: null, value: 9 }, "say what changed"),
    { says: "Now the curve floats above the axis." });
  await say(page, "draw it, then compare it with 9 at the end");
  await expect(page.getByTestId("command-says")).toHaveText("Now the curve floats above the axis.");
  await expect(page.getByTestId("exploring")).toHaveAttribute("aria-label", "x^2 - 5x + 9 = 0");
  expect(told[1]!.context.done).toMatchObject([{ tool: "show_graph", ok: true }]);
  expect(told[1]!.context.done![0]!.result).toContain("2 and 3");
  expect(told[2]!.context.done).toHaveLength(2);
  expect(told[2]!.context.shown.join(" ")).toContain("x^2 - 5x + 9");       // and what is on screen is up to date
});

test("work can be checked and then talked about in one request", async ({ page }) => {
  await startRevision(page);
  await writeLines(page, WRONG);
  const told = await modelTakes(page, step("check_work", {}, "help with whatever is off"), step("point_at", { target: "line", line: 3 }, "ask about it"),
    { says: "Look at this line again." });
  await say(page, "check my work and if something is off show me where");
  await expect(page.getByTestId("command-says")).toHaveText(/^Line 3 .+ Look at this line again\.$/);
  await expect(page.getByTestId("rings").locator("path")).toHaveCount(1);
  expect(told[1]!.context.done).toMatchObject([{ tool: "check_work", ok: true }]);
  expect(told[0]!.context.shown).toContain("The student has written some working.");
  expect(JSON.stringify(told[0])).not.toContain("(x-2)");           // but not what it says
});

test("Tattva points at the roots on the graph, or learns that it can't", async ({ page }) => {
  await startRevision(page);
  await writeLines(page, RIGHT);
  await submit(page);
  const told = await modelTakes(page, step("point_at", { target: "roots", line: null }), step("show_graph", { source: null, position: "beside" }, "point at the roots"),
    step("point_at", { target: "roots", line: null }, "say what they are"), { says: "These are the roots." });
  await say(page, "where are the roots");
  await expect(page.getByTestId("command-says")).toHaveText("These are the roots.");
  expect(told[1]!.context.done).toMatchObject([{ tool: "point_at", ok: false, result: "The graph isn't open." }]);
  const rings = page.getByTestId("rings").locator("path");
  await expect(rings).toHaveCount(2);
  for (const [index, dot] of (await page.locator(".handle-root .handle-dot, .root-dot").all()).entries()) {
    const inner = (await dot.boundingBox())!, outer = (await rings.nth(index).boundingBox())!;
    expect(outer.x).toBeLessThan(inner.x);
    expect(outer.x + outer.width).toBeGreaterThan(inner.x + inner.width);
    expect(outer.y).toBeLessThan(inner.y);
  }
  await say(page, "close the graph");
  await expect(rings).toHaveCount(0);              // they go with what they were round
});

test("a plan written before the lesson stays on the page, and can be taken away", async ({ page }) => {
  await page.goto("/quadratics");
  await modelTakes(page, step("write_on_page", { lines: ["1. Warm up with factorising", "2. Try the discriminant"], stays: true }, "start the first one"),
    step("start_lesson", { topic: "factorisation", minutes: 20, exam: "tomorrow" }), { says: "never asked for" });
  await say(page, "exam tomorrow and I have 20 minutes, make me a plan and start");
  await expect(page.getByRole("textbox", { name: "Line 1" })).toBeVisible();
  const note = page.getByRole("region", { name: "Tattva's note" });
  await expect(note.locator("p")).toHaveText(["1. Warm up with factorising", "2. Try the discriminant"]);
  await modelTakes(page, step("hide_component", { target: "note" }));
  await say(page, "take your note away");
  await expect(note).toHaveCount(0);
});

test("a note that teaches goes away with its question", async ({ page }) => {
  await startRevision(page);
  await writeLines(page, RIGHT);
  await submit(page);
  await modelTakes(page, step("write_on_page", { lines: ["Set each bracket to zero"], stays: false }));
  await say(page, "write down what to remember");
  const note = page.getByRole("region", { name: "Tattva's note" });
  await expect(note).toBeVisible();
  await say(page, "next question");
  await expect(page.getByRole("img", { name: /Line 1/ })).toHaveCount(0);
  await expect(note).toHaveCount(0);
});

test("stop ends a request between two steps", async ({ page }) => {
  await startRevision(page);
  let asked = 0;
  await page.route("**/api/harness/plan", async (route) => {
    const { text } = route.request().postDataJSON();
    if (text === "pause") return route.fallback();
    asked += 1;
    if (asked > 1) await new Promise((resolve) => setTimeout(resolve, 1500));
    return route.fulfill({ json: { reason: null, says: "", helps: false, understood_by: "cloud_large", tried: [],
      ...(asked > 1 ? step("request_hint", {}) : step("explain_unit", { unit: "root_solving" }, "give a hint")) } }).catch(() => {});
  });
  await say(page, "explain it and then help me");
  await expect.poll(() => asked).toBe(2);
  await say(page, "pause");
  await expect(page.getByRole("heading", { name: /Paused|paused/ })).toBeVisible();
  await page.waitForTimeout(1700);
  await expect(page.locator(".hints")).toHaveCount(0);
});
