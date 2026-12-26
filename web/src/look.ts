/**
 * Lets Tattva see the page during a live conversation, but only once the student has done something on it:
 * drawn, rubbed out, typed or moved the graph. Nothing is shared at any other time.
 */
import { useSyncExternalStore } from "react";

type Did = "drew" | "rubbed out" | "typed" | "moved the graph";
export type Canvas = { did: Did[]; now: string[]; picture: string | null };

const SETTLE_MS = 250;          // the page is redrawn before it is looked at
const SETTLE_TYPING_MS = 700;
const WIDEST = 1000;            // pixels
const MOVED = 4;                // a press that moves less is a tap
const PAGE = ".sheet, .plain-page";

let sharing = false;
const watching = new Set<() => void>();
const share = (on: boolean) => { if (on !== sharing) { sharing = on; watching.forEach((changed) => changed()); } };
/** Whether Tattva has been shown something it has not answered yet. */
export const useSharing = () => useSyncExternalStore((changed) => { watching.add(changed); return () => watching.delete(changed); }, () => sharing);

const strokes = () => [...document.querySelectorAll<SVGPathElement>(".ink [data-stroke]")];

/** Start noticing what the student does. `answered` is called when Tattva has looked. */
export function watch(send: (note: object) => void): { answered: () => void; stop: () => void } {
  let did = new Set<Did>();
  let seen = new Set(strokes().map((stroke) => stroke.dataset.stroke!));
  let timer = 0, sent = false;
  let press: { x: number; y: number; doing: Did } | null = null;

  const look = async () => {
    timer = 0;
    const now = strokes(), fresh = new Set(now.map((stroke) => stroke.dataset.stroke!).filter((id) => !seen.has(id)));
    if (did.has("drew") && fresh.size === 0) did.delete("drew");          // it was undone or rubbed out again
    if (did.size === 0) return share(false);
    const canvas: Canvas = { did: [...did], now: words(), picture: did.has("drew") ? picture(fresh) : null };
    sent = true;
    share(true);
    send({ canvas });
  };
  const change = (what: Did, wait = SETTLE_MS) => {
    did.add(what);
    clearTimeout(timer);
    timer = window.setTimeout(look, wait);
  };

  const down = (event: PointerEvent) => {
    const at = event.target as Element, page = at.closest?.<HTMLElement>(PAGE);
    if (!page || event.button !== 0) return;
    const tool = page.dataset.tool;
    const doing: Did | null = at.closest(".handle") ? "moved the graph" : at.closest("select, input") && tool === "none" ? null
      : tool === "eraser" ? "rubbed out" : tool === "none" ? null : "drew";
    press = doing && { x: event.clientX, y: event.clientY, doing };
    if (doing === "drew") send({ pen: "down" });
  };
  const up = (event: PointerEvent) => {
    const was = press;
    press = null;
    if (!was) return;
    if (event.type === "pointerup" && Math.hypot(event.clientX - was.x, event.clientY - was.y) >= MOVED) change(was.doing);
    else if (was.doing === "drew") send({ pen: "up" });
  };
  const typed = (event: Event) => { if ((event.target as Element).closest?.(PAGE)) change("typed", SETTLE_TYPING_MS); };
  const key = (event: KeyboardEvent) => {
    if (event.key.startsWith("Arrow") && (event.target as Element).closest?.(`:is(${PAGE}) .handle`)) change("moved the graph");
  };

  const heard = [["pointerdown", down], ["pointerup", up], ["pointercancel", up], ["input", typed], ["keyup", key]] as [string, (event: Event) => void][];
  heard.forEach(([name, listener]) => window.addEventListener(name, listener, true));
  return {
    answered() {
      if (!sent || timer) return;             // something newer is about to be shared
      sent = false;
      did = new Set();
      seen = new Set(strokes().map((stroke) => stroke.dataset.stroke!));
      share(false);
    },
    stop() {
      clearTimeout(timer);
      heard.forEach(([name, listener]) => window.removeEventListener(name, listener, true));
      share(false);
    },
  };
}

/** The typed lines and the graph, in words. */
function words(): string[] {
  const boxes = [...document.querySelectorAll<HTMLInputElement>(`:is(${PAGE}) input`)].filter(({ value }) => value.trim());
  const graphs = [...document.querySelectorAll(`:is(${PAGE}) [data-testid="graph-says"]`)];
  return [...boxes.map((box) => `${box.getAttribute("aria-label") ?? box.labels?.[0]?.textContent ?? "Answer"}: ${box.value}`),
    ...graphs.map((graph) => `Graph: ${graph.textContent}`)].map((line) => line.slice(0, 300)).slice(0, 24);
}

/** A plain drawing of the part of the page on screen: words where they stand, the graph's lines, and the ink, with the new ink in blue. */
function picture(fresh: Set<string>): string {
  const page = document.querySelector<HTMLElement>(PAGE)!;
  const scale = Math.min(1, WIDEST / window.innerWidth);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(window.innerWidth * scale);
  canvas.height = Math.round(window.innerHeight * scale);
  const paper = canvas.getContext("2d")!;
  paper.fillStyle = "white";
  paper.fillRect(0, 0, canvas.width, canvas.height);
  paper.scale(scale, scale);

  paper.fillStyle = "black";
  paper.textBaseline = "middle";
  const write = (text: string, { left, top, width, height }: DOMRect, look: CSSStyleDeclaration) => {
    if (width < 2 || height < 2 || look.visibility === "hidden") return;
    paper.font = `${Math.min(height * 0.72, 48)}px Arial`;
    paper.fillText(text, left, top + height / 2, Math.max(width, 8));
  };
  const texts = document.createTreeWalker(page, NodeFilter.SHOW_TEXT);
  for (let node = texts.nextNode(); node; node = texts.nextNode()) {
    if (node.parentElement!.closest(".katex-mathml, .note")) continue;      // a second copy for screen readers, and "drag me"
    const look = getComputedStyle(node.parentElement!);
    for (const word of node.textContent!.matchAll(/\S+/g)) {
      const range = document.createRange();
      range.setStart(node, word.index);
      range.setEnd(node, word.index + word[0].length);
      write(word[0], range.getBoundingClientRect(), look);
    }
  }
  for (const box of page.querySelectorAll("input")) if (box.value) write(box.value, box.getBoundingClientRect(), getComputedStyle(box));

  const at = (shape: SVGGraphicsElement) => {
    const { a, b, c, d, e, f } = shape.getScreenCTM()!;
    paper.setTransform(a * scale, b * scale, c * scale, d * scale, e * scale, f * scale);
  };
  for (const shape of page.querySelectorAll<SVGGraphicsElement>("[data-testid=graph] :is(path, circle):not(.curve-grab, .handle-reach, .note *)")) {
    at(shape);
    const line = shape instanceof SVGCircleElement ? new Path2D() : new Path2D(shape.getAttribute("d") ?? "");
    if (shape instanceof SVGCircleElement) line.arc(shape.cx.baseVal.value, shape.cy.baseVal.value, shape.r.baseVal.value, 0, 2 * Math.PI);
    paper.strokeStyle = shape.closest(".axes") ? "gray" : "black";
    paper.lineWidth = shape.closest(".axes") ? 1 : 3;
    paper.stroke(line);
  }
  for (const stroke of strokes()) {
    at(stroke);
    const marker = stroke.dataset.ink === "highlighter";
    paper.globalAlpha = marker ? 0.35 : 1;
    paper.fillStyle = paper.strokeStyle = fresh.has(stroke.dataset.stroke!) ? "#1f27e0" : "black";
    const shape = new Path2D(stroke.getAttribute("d")!);
    paper.fill(shape);
    if (marker) continue;
    paper.lineWidth = 2;                      // the picture is small, and thin ink would be lost
    paper.stroke(shape);
  }
  return canvas.toDataURL("image/png");
}
