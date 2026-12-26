/** A circle that Tattva draws round something on the page for a moment. */
import { useSyncExternalStore } from "react";
import type { Args } from "./orchestrator";

const SHOWN_MS = 6000;
const ROOM = 14;            // pixels between the thing and the circle
const SMALLEST = 26;

export type Ring = { x: number; y: number; rx: number; ry: number };       // in page units
const NONE: Ring[] = [];
let rings = NONE;
let frame = 0;
const watching = new Set<() => void>();
const show = (next: Ring[]) => { rings = next; watching.forEach((changed) => changed()); };
export const useRings = () => useSyncExternalStore((changed) => { watching.add(changed); return () => watching.delete(changed); }, () => rings);

const WHERE = {
  question: ".question-equation", roots: ".handle-root .handle-dot, .root-dot", turning_point: ".handle:not(.handle-root) .handle-dot",
};

/** False when it isn't on the page. */
export function pointAt(target: Args["point_at"]["target"], line: number | null): boolean {
  const sheet = document.querySelector<HTMLElement>(".sheet");
  const found = sheet ? [...sheet.querySelectorAll(target === "line" ? `.working-line input[aria-label="Line ${line}"]` : WHERE[target])] : [];
  if (found.length === 0) return false;
  found[0]!.scrollIntoView({ block: "nearest" });
  follow(sheet!, found, performance.now() + SHOWN_MS);
  return true;
}

/** Keep the circles round things that move, and drop them when those are gone. */
function follow(sheet: HTMLElement, found: Element[], until: number) {
  cancelAnimationFrame(frame);
  const there = found.filter((each) => each.isConnected);
  const next = performance.now() < until ? there.map((each) => around(each, sheet)) : [];
  if (JSON.stringify(next) !== JSON.stringify(rings)) show(next);
  if (next.length > 0) frame = requestAnimationFrame(() => follow(sheet, there, until));
}

function around(each: Element, sheet: HTMLElement): Ring {
  const box = each.getBoundingClientRect(), page = sheet.getBoundingClientRect(), scale = page.width / sheet.offsetWidth;
  const wide = each instanceof HTMLInputElement ? Math.min(box.width, 40 + each.value.length * 13 * scale) : box.width;
  return { x: Math.round((box.left - page.left + wide / 2) / scale), y: Math.round((box.top - page.top + box.height / 2) / scale),
    rx: Math.max(SMALLEST, (wide / 2 + ROOM) / scale), ry: Math.max(SMALLEST, (box.height / 2 + ROOM / 2) / scale) };
}
