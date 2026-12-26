import { expect, test } from "vitest";
import { isWorking, MOST_STROKES, type Stroke, hits, outline, readInk, simplify, workBottom } from "./ink";
import { type History, open, reduce } from "./workspace";

const line = (id: string, y = 0, tool: Stroke["tool"] = "pen"): Stroke => ({ id, tool, points: [[0, y, 0.5], [50, y, 0.5], [100, y, 0.5]] });
const ids = (history: History) => history.present.ink.map((stroke) => stroke.id);
const draw = (history: History, ...strokes: Stroke[]) => strokes.reduce((now, stroke) => reduce(now, { type: "draw", stroke }), history);

test("points too close to matter are dropped, and both ends are kept", () => {
  const points = simplify([[0, 0, 0.5], [0.4, 0.2, 0.5], [10.26, 0, 0.512], [10.5, 0, 0.5]]);
  expect(points).toEqual([[0, 0, 0.5], [10.3, 0, 0.51], [10.5, 0, 0.5]]);
  expect(simplify([[5, 5, 0.5]])).toEqual([[5, 5, 0.5]]);
});

test("a stroke has a shape, even a dot", () => {
  expect(outline(line("a"))).toMatch(/^M.*Z$/);
  expect(outline({ id: "dot", tool: "pen", points: [[5, 5, 0.5]] })).toMatch(/^M.*Z$/);
});

test("the eraser touches a stroke between its points, and misses one further away", () => {
  expect(hits(line("a"), 75, 6, 10)).toBe(true);
  expect(hits(line("a"), 75, 30, 10)).toBe(false);
  expect(hits(line("a"), 130, 0, 10)).toBe(false);
});

test("draw, erase and graph changes undo in order", () => {
  let history = draw(open(), line("a"), line("b"));
  history = reduce(history, { type: "openGraph", position: "beside", coeffs: { a: 1, b: 0, c: -4 } });
  history = reduce(history, { type: "erase", ids: ["a"] });
  expect(ids(history)).toEqual(["b"]);
  history = reduce(history, { type: "undo" });
  expect(ids(history)).toEqual(["a", "b"]);
  history = reduce(history, { type: "undo" });
  expect(history.present.graph).toBeNull();
  history = reduce(history, { type: "undo" });
  expect(ids(history)).toEqual(["a"]);
  history = reduce(reduce(reduce(history, { type: "redo" }), { type: "redo" }), { type: "redo" });
  expect([ids(history), history.present.graph]).toEqual([["b"], "beside"]);
});

test("erasing nothing is not a step", () => {
  const history = draw(open(), line("a"));
  expect(reduce(history, { type: "erase", ids: ["zzz"] })).toBe(history);
});

test("a page holds only so much ink", () => {
  const full = open({ ink: Array.from({ length: MOST_STROKES }, (_, i) => line(`s${i}`)) });
  expect(ids(full)).toHaveLength(MOST_STROKES);
  expect(reduce(full, { type: "draw", stroke: line("more") })).toBe(full);
});

test("ink comes back after saving, with or without a graph", () => {
  const history = draw(open(), line("a"), line("b", 9, "highlighter"));
  expect(ids(open(JSON.parse(JSON.stringify(history.present))))).toEqual(["a", "b"]);
  expect(ids(open({ ...history.present, graph: "beside", exploring: { a: 1, b: 0, c: -4 } }))).toEqual(["a", "b"]);
});

test("damaged ink is dropped without losing the rest", () => {
  const good = line("a");
  expect(readInk([good, null, {}, { ...good, tool: "crayon" }, { ...good, points: [] }, { ...good, points: [["x", 1, 1]] }, { ...good, id: 4 }])).toEqual([good]);
  for (const bad of [undefined, null, "ink", {}]) expect(readInk(bad)).toEqual([]);
});

test("Tattva writes below the student's work, not over it", () => {
  const area = { top: 300, height: 200, right: 700 };
  const at = (x: number, from: number, to: number): Stroke => ({ id: `${x}${from}`, tool: "pen", points: [[x, from, 0.5], [x, to, 0.5]] });
  expect(workBottom([], area)).toBe(500);
  expect(workBottom([at(100, 320, 380)], area)).toBe(500);
  expect(workBottom([at(100, 480, 560), at(100, 590, 640)], area)).toBe(664);    // one line after another
  expect(workBottom([at(900, 320, 900)], area)).toBe(500);                       // beside the graph
  expect(workBottom([at(100, 800, 900)], area)).toBe(500);                       // a note further down
});

test("only pen strokes in the working area are working", () => {
  const area = { top: 300, right: 744 };
  const at = (tool: "pen" | "highlighter", x: number, y: number): Stroke => ({ id: "s", tool, points: [[x, y, 0.5], [x + 20, y + 20, 0.5]] });
  expect(isWorking(area)(at("pen", 200, 320))).toBe(true);
  expect(isWorking(area)(at("highlighter", 200, 320))).toBe(false);
  expect(isWorking(area)(at("pen", 200, 200))).toBe(false);       // beside the question
  expect(isWorking(area)(at("pen", 900, 320))).toBe(false);       // on the graph
});
