import { describe as group, expect, test } from "vitest";
import {
  DEFAULT_CONTROLS, controlsFor, describe, discriminant, equationText, moveCurve, moveRoot, parseEquation, realRoots,
} from "./maths";

const q = (a: number, b: number, c: number) => ({ a, b, c });

test.each([
  [q(1, -5, 6), "x^2 - 5x + 6 = 0"], [q(1, 0, -9), "x^2 - 9 = 0"], [q(-1, 1, 6), "-x^2 + x + 6 = 0"],
  [q(1, -4, 0), "x^2 - 4x = 0"], [q(2, -1, 0), "2x^2 - x = 0"], [q(-3, 0, 0), "-3x^2 = 0"],
])("writes %o as %s", (coeffs, text) => {
  expect(equationText(coeffs)).toBe(text);
  expect(parseEquation(text)).toEqual(coeffs);
});

test.each([
  ["y = x^2 - 2x - 3", q(1, -2, -3)], ["(x - 4)(x + 1) = 0", q(1, -3, -4)], ["x^2 = 4x", q(1, -4, 0)],
  ["x(x - 6) = 0", q(1, -6, 0)], ["(x - 5)^2 = 0", q(1, -10, 25)], ["y = -2x^2 + 3x + 1", q(-2, 3, 1)],
])("reads %s", (text, coeffs) => expect(parseEquation(text)).toEqual(coeffs));

test.each(["x^2 + kx + 9 = 0", "x - 2 = 0", "banana", "(x - 1", "x^2 = = 3"])("cannot graph %s", (text) =>
  expect(parseEquation(text)).toBeNull());

test("says what the graph shows", () => {
  expect(describe(q(1, -5, 6))).toBe("The curve crosses the x-axis at 2 and 3.");
  expect(describe(q(1, -5, 4))).toBe("The curve crosses the x-axis at 1 and 4.");
  expect(describe(q(1, -5, 7))).toBe("The curve does not meet the x-axis.");
  expect(describe(q(1, -4, 4))).toBe("The curve touches the x-axis once, at 2.");
  expect(describe(q(1, -5, 5))).toBe("The curve crosses the x-axis at about 1.4 and 3.6.");
  expect(realRoots(q(1, -5, 6))).toEqual([2, 3]);
  expect(realRoots(q(-1, 5, -6))).toEqual([2, 3]);
  expect(discriminant(q(1, -5, 6))).toBe(1);
});

group("dragging the curve", () => {
  test("moves by whole numbers", () => {
    expect(moveCurve(q(1, -4, 3), 0, 1)).toEqual(q(1, -4, 4));
    expect(moveCurve(q(1, -4, 3), 1, 0)).toEqual(q(1, -6, 8));
    expect(moveCurve(q(-1, 4, -3), 1, 0)).toEqual(q(-1, 6, -8));
    for (const value of Object.values(moveCurve(q(1, -5, 6), 0.37, 1.81))) expect(Number.isInteger(value)).toBe(true);
  });
  test("stops at the edge of the range", () => {
    const controls = { ...DEFAULT_CONTROLS, c: { min: -8, max: 8 } };
    expect(moveCurve(q(1, -4, 3), 0, 100, controls)).toEqual(q(1, -4, 8));
    expect(moveCurve(q(1, -4, 3), 0, -100, controls)).toEqual(q(1, -4, -8));
  });
});

group("dragging a root", () => {
  test("changes both numbers together", () => {
    expect(moveRoot(q(1, -5, 6), 1, 5)).toEqual(q(1, -7, 10));
    expect(moveRoot(q(1, -5, 6), 0, 3)).toEqual(q(1, -6, 9));
    expect(moveRoot(q(-1, 5, -6), 1, 5)).toEqual(q(-1, 7, -10));
    expect(moveRoot(q(1, -5, 6), 1, 4.4)).toEqual(q(1, -6, 8));
  });
  test("stops at the edge of the range", () => {
    const controls = { ...DEFAULT_CONTROLS, c: { min: -8, max: 8 } };
    const moved = moveRoot(q(1, -5, 6), 1, 50, controls);
    expect(moved.c).toBeLessThanOrEqual(8);
    expect(realRoots(moved)).toContain(2);
  });
});

group("how far the numbers can go", () => {
  const unit = { a: { min: -3, max: 3 }, b: { min: -8, max: 8 }, c: { min: -8, max: 8 } };
  test("the unit decides", () => {
    expect(controlsFor(q(1, -2, -3), unit)).toEqual(unit);
    expect(controlsFor(q(1, -2, -3))).toEqual(DEFAULT_CONTROLS);
  });
  test("a question outside the range can still be moved", () => {
    const controls = controlsFor(q(9, -6, 1), unit);
    expect(controls.a).toEqual({ min: -3, max: 9 });
    expect(moveCurve(q(9, -6, 1), 0, 2, controls)).toEqual(q(9, -6, 3));
  });
});
