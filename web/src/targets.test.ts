import { expect, test } from "vitest";
import { keepSign, matchCoefficient, nameOf } from "./targets";

const q = (a: number, b: number, c: number) => ({ a, b, c });

test.each([
  ["the six", q(1, -5, 6), 6, null, ["c"]],
  ["the six, when it is minus six", q(1, 1, -6), 6, null, ["c"]],
  ["two sixes", q(1, 6, -6), 6, null, ["b", "c"]],
  ["minus six, when both are there", q(1, 6, -6), -6, null, ["c"]],
  ["minus five", q(1, -5, 6), -5, null, ["b"]],
  ["minus five, when it is plus five", q(1, 5, 6), -5, null, ["b"]],
  ["a nine that is not there", q(1, -5, 6), 9, null, []],
  ["b by name", q(1, -5, 6), null, "b", ["b"]],
  ["the five, when a model guessed the wrong letter", q(1, -5, 6), 5, "a", ["b"]],
  ["the six by x, when there are two", q(1, 6, -6), 6, "b", ["b"]],
  ["a number that is not there, whatever the letter", q(1, -5, 6), 9, "c", []],
  ["nothing at all", q(1, -5, 6), null, null, ["a", "b", "c"]],
] as const)("%s", (_, coeffs, said, named, found) => {
  expect(matchCoefficient(coeffs, said, named)).toEqual(found);
});

test("each number has a name a student would know", () => {
  expect(nameOf(q(1, 6, -6), "b")).toBe("the 6 in front of x");
  expect(nameOf(q(1, 6, -6), "c")).toBe("the last number, −6");
  expect(nameOf(q(2, 6, -6), "a")).toBe("the 2 in front of x²");
});

test("changing 'the five' in x² − 5x to four keeps the minus", () => {
  expect(keepSign(-5, 5, 4)).toBe(-4);
  expect(keepSign(-5, -5, 4)).toBe(4);
  expect(keepSign(-5, null, 4)).toBe(4);
  expect(keepSign(-5, 5, -4)).toBe(-4);
  expect(keepSign(6, 6, 4)).toBe(4);
});
