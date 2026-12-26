/** Fits a graph to the page's dots: the axes and every numbered tick fall on a dot. */

export const DOT = 24;
export const [WIDTH, HEIGHT] = [26 * DOT, 20 * DOT];
export type Frame = { left: number; right: number; bottom: number; top: number };

const UNITS = [96, 72, 48, 24, 12, 4.8, 2.4, 1.2, 0.48, 0.24];     // page units for 1 on an axis
const STEPS = [1, 2, 5, 10, 20, 50, 100, 200, 500];
const [ROOM_X, ROOM_Y] = [60, 48];                                  // kept clear at the edges
const LABEL = 40;

/** A window with room for all the given points, and for 0 on both axes. */
export function onDots(xs: number[], ys: number[]): Frame {
  const across = axis([0, ...xs], WIDTH, ROOM_X);
  const up = axis([0, ...ys].map((y) => -y), HEIGHT, ROOM_Y);
  return { left: across.from, right: across.to, top: -up.from, bottom: -up.to };
}

function axis(values: number[], size: number, room: number) {
  const low = Math.min(...values), high = Math.max(...values);
  const unit = UNITS.find((u) => (high - low) * u <= size - 2 * room) ?? UNITS.at(-1)!;
  const zero = Math.round((size / 2 - ((low + high) / 2) * unit) / DOT) * DOT;
  return { from: -zero / unit || 0, to: (size - zero) / unit };
}

/** Whole numbers to mark between two values: far enough apart to read, and on the dots. */
export function ticks(from: number, to: number, unit: number): number[] {
  const step = STEPS.find((n) => n * unit >= LABEL && Math.abs(((n * unit) / DOT) - Math.round((n * unit) / DOT)) < 1e-6) ?? 1000;
  const found = [];
  for (let n = Math.ceil(from / step) * step; n <= to; n += step) if (n !== 0) found.push(n);
  return found;
}
