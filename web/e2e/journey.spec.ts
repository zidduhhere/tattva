import type { Page } from "@playwright/test";
import { RIGHT, expect, pause, say, startRevision, submit, test, writeLines } from "./helpers";

const says = (page: Page) => page.getByTestId("command-says");
const started = (page: Page) => expect(page.getByRole("textbox", { name: "Line 1" })).toBeVisible();
const listen = (page: Page) => page.addInitScript(() => {
  const heard: string[] = [];
  Object.assign(window, { heard });
  speechSynthesis.speak = (words) => {
    heard.push(words.text);
    const at = words.text.indexOf("carry");
    if (at > 0) setTimeout(() => words.onboundary?.({ name: "word", charIndex: at } as SpeechSynthesisEvent), 50);
  };
});
const heard = (page: Page) => page.evaluate(() => (window as unknown as { heard: string[] }).heard);

/** The first question of the journey is always the same one: x^2 = 7x - 10. */
async function answerStandardForm(page: Page, numbers: number[]) {
  for (const [index, box] of (await page.locator(".work input").all()).entries()) await box.fill(String(numbers[index]));
  await submit(page);
}

test("a new student is taken straight to the first skill, taught beside the question", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Quadratic equations", exact: true }).click();
  await expect(page).toHaveURL(/\/session\//);
  await expect(page.getByRole("region", { name: "Explanation" })).toContainText("Standard form");
  await expect(page.locator(".sheet button")).toHaveCount(0);
  await expect(says(page)).toHaveCount(0);
  const font = await page.locator(".explanation p").first().evaluate((text) => getComputedStyle(text).fontFamily);
  expect(font).toContain("Kalam");
  // The title may wrap, but never inside its equation.
  const tops = await page.locator("h1 .word").evaluateAll((all) => all.filter((word) => /^(ax²|\+|bx|c|=|0)$/.test(word.textContent!.trim())).map((word) => (word as HTMLElement).offsetTop));
  expect(new Set(tops).size).toBeLessThanOrEqual(1);
});

test("the journey goes on to the next skill when a question is solved alone", async ({ page }) => {
  await page.goto("/quadratics");
  await expect(page.getByRole("region", { name: "Explanation" })).toBeVisible();
  await answerStandardForm(page, [1, -7, 10]);
  await expect(page.getByRole("heading", { name: "All correct" })).toBeVisible();
  await expect(says(page)).toHaveText("Say “next” when you're ready.");
  await say(page, "next");
  await expect(page.getByRole("heading", { name: "All correct" })).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Explanation" })).toHaveCount(0);
  await answerStandardForm(page, [1, 3, -18]);
  await expect(page.getByRole("heading", { name: "All correct" })).toBeVisible();
  await say(page, "next");
  await expect(says(page)).toHaveText("Next: factor pairs.");
  await expect(page.getByRole("region", { name: "Explanation" })).toContainText("Factor pairs");
});

test("a skill that slips later is gone over before the next one, and the welcome says so", async ({ page, guest }) => {
  const api = (path: string, data?: object) => page.request.post(`/api/learning${path}`, { data }).then((reply) => reply.json());
  const answer = async (view: { attempt: { id: string; revision: number } }, numbers: number[]) =>
    (await api(`/attempts/${view.attempt.id}/submissions`, { submission_id: crypto.randomUUID(), expected_revision: view.attempt.revision, content: { numbers } })).session;
  const first = await api("/journey", { learner_id: guest });
  await answer(first, [1, -7, 10]);
  await answer(await api(`/sessions/${first.session_id}/next`), [1, 3, -18]);
  await api(`/sessions/${first.session_id}/next`);
  const revising = await api("/sessions", { learner_id: guest, goal: "quick_revision", budget_s: null, unit: "standard_form" });
  await answer(revising, [9, 9, 9]);
  await api(`/sessions/${revising.session_id}/end`);

  await page.goto("/quadratics");
  await expect(says(page)).toHaveText("Welcome back. Let's go over standard form once more. Shall we carry on?");
  await say(page, "yes");
  await expect(says(page)).toHaveText("Let's go over standard form once more.");
  await expect(page.getByRole("region", { name: "Explanation" })).toContainText("Standard form");
});

test("a student who left off is asked aloud, on an empty page, and yes carries on", async ({ page }) => {
  await listen(page);
  await startRevision(page);
  await pause(page);
  await page.goto("/quadratics");
  const line = "Welcome back. You were in the middle of root solving earlier today. Shall we carry on?";
  await expect(says(page)).toHaveText(line);
  expect(await heard(page)).toEqual([line]);
  await expect(says(page).locator("mark")).toHaveText("carry");
  await expect(page.locator(".sheet button, .sheet h1, .sheet p, .subtitle button")).toHaveCount(0);
  await expect(page.getByTestId("graph")).toHaveCount(0);
  await say(page, "yes, let's carry on");
  await started(page);
});

test("saying no asks what they would like instead", async ({ page }) => {
  await startRevision(page);
  await page.goto("/quadratics");
  await expect(says(page)).toContainText("Shall we carry on?");
  await say(page, "no");
  await expect(says(page)).toContainText("What would you like to do?");
  await say(page, "factorising");
  await started(page);
  await expect(page.getByText(/min left/)).toHaveCount(0);
});

test("an exam and a time said in parts are remembered, and only the missing part is asked for", async ({ page }) => {
  await page.goto("/");
  await say(page, "I have an exam tomorrow");
  await expect(says(page)).toHaveText("Your exam is tomorrow. Shall we practise solving by factorising, or graphs and roots?");
  await say(page, "Solving by factorising");
  await expect(says(page)).toHaveText("Your exam is tomorrow. We'll practise solving by factorising. How long do you have?");
  await say(page, "half an hour");
  await started(page);
  await expect(page.getByText("30 min left")).toBeVisible();
});

test("an exam can come up in the middle of the journey", async ({ page }) => {
  await page.goto("/quadratics");
  await expect(page.getByRole("region", { name: "Explanation" })).toBeVisible();
  await say(page, "My exam is tomorrow, factorising for 20 minutes");
  await started(page);
  await expect(page.getByText("20 min left")).toBeVisible();
});

test("what was said before is forgotten once home", async ({ page }) => {
  await startRevision(page);
  await page.goto("/");
  await say(page, "I have an exam tomorrow");
  await expect(says(page)).toContainText("Your exam is tomorrow.");
  await page.getByRole("link", { name: "tattva" }).click();
  await page.getByRole("button", { name: "Quadratic equations", exact: true }).click();
  await expect(says(page)).toContainText("Shall we carry on?");
});

test("a finished question leaves nothing to press on the page", async ({ page }) => {
  await startRevision(page);
  await writeLines(page, RIGHT);
  await submit(page);
  await expect(page.getByRole("heading", { name: "All correct" })).toBeVisible();
  await expect(page.locator(".sheet button")).toHaveCount(0);
});
