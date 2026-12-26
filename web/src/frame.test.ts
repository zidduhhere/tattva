import { expect, test } from "vitest";
import { DOT, HEIGHT, WIDTH, onDots, ticks } from "./frame";

const cases: [string, number[], number[]][] = [
  ["x² − 4", [-2, 2], [-4, 6]], ["x² − 5x + 6", [2, 3], [-0.25, 9]], ["roots far apart", [-14, 9], [-130, 20]],
  ["a ball", [0, 4], [0, 25]], ["a fast ball", [0, 6], [0, 50]], ["all below", [1, 3], [-30, -2]], ["huge", [-40, 40], [-1600, 40]]];

test.each(cases)("%s: everything fits, and the axes and ticks are on dots", (_, xs, ys) => {
  const frame = onDots(xs, ys);
  const unitX = WIDTH / (frame.right - frame.left), unitY = HEIGHT / (frame.top - frame.bottom);
  const onDot = (n: number) => Math.abs(n / DOT - Math.round(n / DOT)) < 1e-6;
  for (const x of [0, ...ticks(frame.left, frame.right, unitX)]) expect(onDot((x - frame.left) * unitX)).toBe(true);
  for (const y of [0, ...ticks(frame.bottom, frame.top, unitY)]) expect(onDot((frame.top - y) * unitY)).toBe(true);
  for (const x of [0, ...xs]) expect((x - frame.left) * unitX).toBeGreaterThanOrEqual(24);
  for (const x of [0, ...xs]) expect((frame.right - x) * unitX).toBeGreaterThanOrEqual(24);
  for (const y of [0, ...ys]) expect((frame.top - y) * unitY).toBeGreaterThanOrEqual(24);
  for (const y of [0, ...ys]) expect((y - frame.bottom) * unitY).toBeGreaterThanOrEqual(24);
});
