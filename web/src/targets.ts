/** Work out which number a student means. */
import type { Coefficient, Coeffs } from "./maths";

const ALL = ["a", "b", "c"] as const;
export const minus = (n: number) => String(n).replace("-", "−");

/** Every number it could be. "The six" also finds −6, because that is how people read x² + x − 6. */
export function matchCoefficient(coeffs: Coeffs, said: number | null, named: Coefficient | null): Coefficient[] {
  if (said === null) return named ? [named] : [...ALL];
  const exact = ALL.filter((name) => coeffs[name] === said);
  const found = said < 0 && exact.length > 0 ? exact : ALL.filter((name) => Math.abs(coeffs[name]) === Math.abs(said));
  // The student said the number; the letter may be a model's guess. It only settles a tie.
  return named && found.includes(named) ? [named] : found;
}

export function nameOf(coeffs: Coeffs, name: Coefficient): string {
  if (name === "c") return `the last number, ${minus(coeffs.c)}`;
  return `the ${minus(coeffs[name])} in front of ${name === "a" ? "x²" : "x"}`;
}

/** "Change the five to a four" in x² − 5x means x² − 4x. */
export function keepSign(now: number, said: number | null, to: number): number {
  return said !== null && said > 0 && now === -said && to > 0 ? -to : to;
}
