import type { Page } from "@playwright/test";
import { expect, pick, startRevision, test } from "./helpers";

const strokes = (page: Page) => page.locator("[data-ink]");
const check = (page: Page) => pick(page, "Check my work");
const line = (page: Page, n: number) => page.getByRole("textbox", { name: `Line ${n}` });

async function stroke(page: Page, x: number, y: number) {
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 60, y + 20, { steps: 5 });
  await page.mouse.up();
}

/** Write two strokes in the working area, with the harness's reply faked. Returns what was sent for marking and for reading. */
async function write(page: Page, reply: { status?: number; json: unknown }) {
  const sent = { submissions: [] as string[][], pictures: [] as Buffer[] };
  page.on("request", (request) => {
    if (request.url().endsWith("/submissions")) sent.submissions.push(request.postDataJSON().content.lines);
  });
  await page.route("**/api/harness/read", async (route) => {
    sent.pictures.push(route.request().postDataBuffer()!);
    await route.fulfill(reply);
  });
  await startRevision(page);
  const box = (await line(page, 1).boundingBox())!;
  await stroke(page, box.x + 40, box.y + 60);
  await stroke(page, box.x + 140, box.y + 60);
  return sent;
}

test("writing is read, corrected by the student, and only then marked", async ({ page }) => {
  const sent = await write(page, { json: { lines: ["(x-2)(x-3)=0", "x=2,8"] } });
  await stroke(page, 1000, 300);                                    // a doodle beside the working
  await check(page);
  await expect(page.getByText("I read your writing as this. Fix anything I got wrong, then check it.")).toBeVisible();
  await expect(line(page, 1)).toHaveValue("(x-2)(x-3)=0");
  await expect(line(page, 2)).toHaveValue("x=2,8");
  await expect(strokes(page)).toHaveCount(1);                       // the doodle stays
  expect(sent.pictures).toHaveLength(1);
  expect(sent.submissions).toEqual([]);

  await line(page, 2).fill("x=2,3");
  await check(page);
  await expect(page.getByRole("heading", { name: "All correct" })).toBeVisible();
  expect(sent.submissions).toEqual([["(x-2)(x-3)=0", "x=2,3"]]);
  expect(sent.pictures).toHaveLength(1);
});

test("lines already typed stay above what is read", async ({ page }) => {
  await write(page, { json: { lines: ["x=2,3"] } });
  await line(page, 1).fill("(x-2)(x-3)=0");
  await check(page);
  await expect(line(page, 2)).toHaveValue("x=2,3");
  await expect(line(page, 1)).toHaveValue("(x-2)(x-3)=0");
});

test("undo brings the ink back instead of the lines, and redo the lines", async ({ page }) => {
  await write(page, { json: { lines: ["x=2,3"] } });
  await check(page);
  await expect(line(page, 1)).toHaveValue("x=2,3");
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(strokes(page)).toHaveCount(2);
  await expect(line(page, 1)).toHaveValue("");
  await page.getByRole("button", { name: "Redo" }).click();
  await expect(strokes(page)).toHaveCount(0);
  await expect(line(page, 1)).toHaveValue("x=2,3");
});

for (const code of ["reading_unavailable", "nothing_read"]) {
  test(`${code}: the ink stays and typing still works`, async ({ page }) => {
    const sent = await write(page, { status: code === "nothing_read" ? 422 : 503, json: { detail: code } });
    await check(page);
    await expect(page.getByText("I couldn't read that. Tap the page to type it instead.")).toBeVisible();
    await expect(strokes(page)).toHaveCount(2);
    expect(sent.submissions).toEqual([]);
    await line(page, 1).fill("(x-2)(x-3)=0");
    await page.keyboard.press("Enter");
    await page.keyboard.type("x=2,3");
    await check(page);
    await expect(page.getByRole("heading", { name: "All correct" })).toBeVisible();
    expect(sent.pictures).toHaveLength(1);                          // not asked again once there is typed work
  });
}

test("the highlighter is never read as working", async ({ page }) => {
  const sent = await write(page, { json: { lines: ["x=9"] } });
  for (let left = 2; left > 0; left -= 1) await page.getByRole("button", { name: "Undo" }).click();
  await expect(strokes(page)).toHaveCount(0);
  await page.keyboard.press("h");
  const box = (await line(page, 1).boundingBox())!;
  await stroke(page, box.x + 40, box.y + 60);
  await check(page);
  await expect(page.getByText("Write at least one line first.")).toBeVisible();
  expect(sent.pictures).toHaveLength(0);
});

test("a limit on reading is not blamed on the writing", async ({ page }) => {
  await write(page, { status: 503, json: { detail: "reading_busy" } });
  await check(page);
  await expect(page.getByText("I can only read a few pages a minute.")).toBeVisible();
});
