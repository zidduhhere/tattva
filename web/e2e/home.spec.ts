import { RIGHT, expect, say, startRevision, submit, test, writeLines } from "./helpers";

test("six topics, one of them ready", async ({ page }) => {
  await page.goto("/");
  expect(await page.locator(".topic-name").first().evaluate((name) => getComputedStyle(name).fontFamily)).toContain("Hanken Grotesk");
  await expect(page.getByRole("heading", { name: "What shall we learn today?" })).toBeVisible();
  await expect(page.locator(".topic")).toHaveCount(6);
  await page.getByRole("button", { name: /^Geometry/ }).click();
  await expect(page.getByTestId("command-says")).toHaveText("Geometry isn't ready yet. Quadratic equations is.");
  await page.getByRole("button", { name: "Quadratic equations", exact: true }).click();
  await expect(page.getByRole("button", { name: "Practise solving by factorising" })).toBeVisible();
});

test("an unfinished lesson is offered under its topic", async ({ page }) => {
  await startRevision(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Carry on with root solving from today" }).click();
  await writeLines(page, RIGHT);
  await submit(page);
  await expect(page.getByRole("heading", { name: "All correct" })).toBeVisible();
});

test("a request can be typed from the menu", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "More" }).click();
  await page.getByRole("button", { name: "Type a request" }).click();
  await expect(page.getByRole("textbox", { name: "Ask Tattva" })).toBeFocused();
  await say(page, "open root solving");
  await expect(page.getByRole("textbox", { name: "Line 1" })).toBeVisible();
});

test("choosing another learner is remembered", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Studying as Guest" }).click();
  await page.getByRole("button", { name: "Arjun" }).click();
  await expect(page.getByRole("button", { name: "Studying as Arjun" })).toBeVisible();
});

test.describe("with motion", () => {
  test.use({ contextOptions: { reducedMotion: "no-preference" } });

  test("the title is written, and pointing at a topic moves its drawing", async ({ page }) => {
    await page.goto("/");
    expect(await page.locator(".word").first().evaluate((word) => getComputedStyle(word).animationName)).toBe("write");
    const dice = page.getByRole("button", { name: /^Probability/ }).locator(".drawing");
    await expect(dice).toHaveAttribute("data-moving", "false");
    await dice.hover();
    await expect(dice).toHaveAttribute("data-moving", "true");
    await page.mouse.move(5, 5);
    await expect(dice).toHaveAttribute("data-moving", "false");      // finishes, then rests
  });

  test("nothing in a drawing fades while it moves", async ({ page }) => {
    await page.goto("/");
    const pie = page.getByRole("button", { name: /^Fractions/ }).locator(".drawing");
    await pie.hover();
    await expect.poll(() => pie.locator(".shade").count()).toBe(8);
    expect(await pie.locator(".shade").last().evaluate((slice) => getComputedStyle(slice).animationName)).toBe("none");
  });

  test("each drawing moves in turn without being asked", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator('.topics li:nth-child(1) [data-moving="true"]')).toHaveCount(1);
    await expect(page.locator('.topics li:nth-child(2) [data-moving="true"]')).toHaveCount(1);
  });
});

test("with reduced motion nothing moves by itself", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /^Probability/ }).hover();
  await page.waitForTimeout(400);
  await expect(page.locator('[data-moving="true"]')).toHaveCount(0);
});

for (const height of [720, 800, 1000]) {
  test(`the voice button covers no topic in a window ${height} high`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height });
    await page.goto("/");
    const names = await page.locator(".topic-name").evaluateAll((all) => all.map((name) => name.getBoundingClientRect().bottom));
    const talk = (await page.getByRole("button", { name: "Talk" }).boundingBox())!;
    expect(Math.max(...names)).toBeLessThan(talk.y);
  });
}

const clear = "rgba(0, 0, 0, 0)";

test("the header is bare: no backgrounds, and it scrolls away with the page", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 500 });
  await startRevision(page);
  const more = page.getByRole("button", { name: "More" });
  await more.hover();
  for (const part of [page.locator(".top-bar"), page.locator(".top-right"), more]) {
    expect(await part.evaluate((element) => { const { backgroundColor, backgroundImage, boxShadow } = getComputedStyle(element); return [backgroundColor, backgroundImage, boxShadow]; }))
      .toEqual([clear, "none", "none"]);
  }
  await page.evaluate(() => window.scrollTo(0, 150));
  expect((await more.boundingBox())!.y).toBeLessThan(-60);
});

test("the learning header holds the logo, the topic, undo, redo and more", async ({ page }) => {
  for (const open of [() => page.goto("/explore/root_nature"), () => page.goto("/quadratics"), () => startRevision(page)]) {
    await open();
    await expect(page.getByRole("heading", { level: 1 }).or(page.getByRole("article")).first()).toBeVisible();
    await expect.poll(() => page.locator(".top-bar button").evaluateAll((all) => all.map((button) => button.getAttribute("aria-label"))))
      .toEqual(["Quadratic equations. Go somewhere else", "Undo", "Redo", "More"]);
    await expect(page.locator(".top-bar")).toHaveText(/^tattva\s*Quadratic equations\s*$/);
  }
});

test("an open menu stays open when the page moves the focus, and closes when tabbed out of", async ({ page }) => {
  await startRevision(page);
  await page.getByRole("button", { name: "More" }).click();
  await page.getByRole("heading", { level: 1 }).evaluate((heading) => heading.focus());      // as when marking finishes
  await expect(page.locator(".menu-list")).toBeVisible();
  await page.getByRole("button", { name: "Type a request" }).focus();
  await page.keyboard.press("Tab");
  await expect(page.locator(".menu-list")).toHaveCount(0);
});
