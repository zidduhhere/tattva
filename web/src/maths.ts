/** Quadratics in the browser. Coefficients are always whole numbers. No network, no model. */

export type Coeffs = { a: number; b: number; c: number };
export type Coefficient = keyof Coeffs;
export type Controls = Record<Coefficient, { min: number; max: number }>;

export const DEFAULT_CONTROLS: Controls = { a: { min: -3, max: 3 }, b: { min: -12, max: 12 }, c: { min: -40, max: 40 } };

/** The unit's own ranges, widened where the question starts outside them. */
export function controlsFor(question: Coeffs, unit?: Controls | null): Controls {
  const range = (n: Coefficient) => {
    const { min, max } = (unit ?? DEFAULT_CONTROLS)[n];
    return { min: Math.min(min, question[n]), max: Math.max(max, question[n]) };
  };
  return { a: range("a"), b: range("b"), c: range("c") };
}

export const discriminant = ({ a, b, c }: Coeffs) => b * b - 4 * a * c;
export const valueAt = ({ a, b, c }: Coeffs, x: number) => a * x * x + b * x + c;
export const vertex = (q: Coeffs) => ({ x: -q.b / (2 * q.a) || 0, y: valueAt(q, -q.b / (2 * q.a)) });
export const same = (p: Coeffs, q: Coeffs) => p.a === q.a && p.b === q.b && p.c === q.c;

/** Where the curve meets the level line y = line, from left to right. */
export function realRoots({ a, b, c }: Coeffs, line = 0): number[] {
  const d = discriminant({ a, b, c: c - line });
  if (d < 0) return [];
  if (d === 0) return [-b / (2 * a) || 0];
  return [(-b - Math.sqrt(d)) / (2 * a) || 0, (-b + Math.sqrt(d)) / (2 * a) || 0].sort((p, q) => p - q);
}

export function equationText({ a, b, c }: Coeffs): string {
  const term = (n: number, unit: string, first: boolean) => {
    if (n === 0) return "";
    const size = Math.abs(n) === 1 && unit ? unit : `${Math.abs(n)}${unit}`;
    if (first) return n < 0 ? `-${size}` : size;
    return n < 0 ? ` - ${size}` : ` + ${size}`;
  };
  return `${term(a, "x^2", true)}${term(b, "x", false)}${term(c, "", false)} = 0`;
}

const say = (n: number) => String(Math.round(n * 10) / 10).replace("-", "−");

export function describe(q: Coeffs): string {
  const roots = realRoots(q);
  const about = roots.every(Number.isInteger) ? "" : "about ";
  if (roots.length === 0) return "The curve does not meet the x-axis.";
  if (roots.length === 1) return `The curve touches the x-axis once, at ${about}${say(roots[0]!)}.`;
  return `The curve crosses the x-axis at ${about}${say(roots[0]!)} and ${say(roots[1]!)}.`;
}

const allowed = (q: Coeffs, controls: Controls) =>
  q.a !== 0 && (["a", "b", "c"] as const).every((n) => q[n] >= controls[n].min && q[n] <= controls[n].max);

/** The furthest allowed point along a drag, so the curve stops at the edge instead of freezing. */
function furthest(make: (share: number) => Coeffs, controls: Controls, from: Coeffs): Coeffs {
  for (let share = 100; share > 0; share -= 1) {
    const moved = make(share / 100);
    if (allowed(moved, controls)) return moved;
  }
  return from;
}

const tidy = (n: number) => Math.round(n) || 0;     // never -0

export function moveCurve(from: Coeffs, dx: number, dy: number, controls = DEFAULT_CONTROLS): Coeffs {
  const { a, b, c } = from;
  return furthest((share) => {
    const [x, y] = [dx * share, dy * share];
    return { a, b: tidy(b - 2 * a * x), c: tidy(a * x * x - b * x + c + y) };
  }, controls, from);
}

export function moveRoot(from: Coeffs, which: 0 | 1, to: number, controls = DEFAULT_CONTROLS): Coeffs {
  const roots = realRoots(from);
  const start = roots[which] ?? roots[0]!;
  const other = roots[1 - which] ?? roots[0]!;
  return furthest((share) => {
    const moved = Math.round(start + (to - start) * share);
    return { a: from.a, b: tidy(-from.a * (moved + other)), c: tidy(from.a * moved * other) };
  }, controls, from);
}

/** Read an equation from the question. Null when it is not a plain quadratic in x. */
export function parseEquation(text: string): Coeffs | null {
  const sides = text.replaceAll(" ", "").split("=");
  if (sides.length !== 2) return null;
  try {
    const left = sides[0] === "y" ? [0, 0, 0] : polynomial(sides[0]!);
    const right = polynomial(sides[1]!);
    const [c, b, a] = [0, 1, 2].map((n) =>
      (sides[0] === "y" ? right[n]! : left[n]! - right[n]!) || 0) as [number, number, number];
    return a === 0 ? null : { a, b, c };
  } catch {
    return null;
  }
}

/** Coefficients [constant, x, x²] of an expression such as 2x(x-1)^2. Throws if it cannot be read. */
function polynomial(text: string): number[] {
  const tokens = text.match(/\d+|[x()+\-*^]/g) ?? [];
  if (tokens.join("") !== text || !text) throw new Error("unreadable");
  let at = 0;
  const times = (p: number[], q: number[]) => {
    const out = [0, 0, 0];
    p.forEach((m, i) => q.forEach((n, j) => {
      if (m * n === 0) return;
      if (i + j > 2) throw new Error("too high a power");
      out[i + j]! += m * n;
    }));
    return out;
  };
  const factor = (): number[] => {
    const token = tokens[at++];
    let value: number[];
    if (token === "x") value = [0, 1, 0];
    else if (token === "(") {
      value = sum();
      if (tokens[at++] !== ")") throw new Error("a bracket is not closed");
    } else if (token && /\d/.test(token)) value = [Number(token), 0, 0];
    else throw new Error("something is missing");
    if (tokens[at] === "^") {
      if (tokens[at + 1] !== "2") throw new Error("only squares");
      at += 2;
      value = times(value, value);
    }
    return value;
  };
  const product = (): number[] => {
    let value = factor();
    while (at < tokens.length && !"+-)".includes(tokens[at]!)) {
      if (tokens[at] === "*") at += 1;
      value = times(value, factor());
    }
    return value;
  };
  const sum = (): number[] => {
    let total = [0, 0, 0];
    let sign = 1;
    if (tokens[at] === "+" || tokens[at] === "-") sign = tokens[at++] === "-" ? -1 : 1;
    for (;;) {
      const next = product();
      total = total.map((n, i) => n + sign * next[i]!);
      if (tokens[at] !== "+" && tokens[at] !== "-") return total;
      sign = tokens[at++] === "-" ? -1 : 1;
    }
  };
  const value = sum();
  if (at !== tokens.length) throw new Error("unreadable");
  return value;
}
