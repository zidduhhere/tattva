import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import {
  type Reply, type Scene, type Segment, add, crossings, draw, erase, facts, fill, move, open, outcome, predict, readSaved, ruleFor, statement, undo,
} from "./segment";

const samples: { scene: Scene; facts: object; statement: string }[] =
  JSON.parse(readFileSync(new URL("../../services/composer/scenes.json", import.meta.url), "utf8"));

const BALL: Scene = {
  component: "projectile", a: -5, b: 20, c: 0, line: 15, control: { name: "line", min: 0, max: 25 },
  labels: { curve: "Height of the ball", line: "Reach of the fielder" },
};
const segment = (changes: Partial<Segment> = {}): Segment => ({
  level: "L3", strategy: "problem_first", explanation: ["The reach is {line} metres."], principles: ["two_roots"], scene: BALL,
  question: { text: "How often?", kind: "predict_crossings" }, ai_written: true, follow_ups: [],
  rules: [{ crossings: 0, say: "It drops first." }, { crossings: 1, say: "The top, at {touch_value}." }, { crossings: 2, say: "Up and down." }],
  ...changes,
});
const reply = (changes: Partial<Segment> = {}): Reply =>
  ({ segment: segment(changes), note: null, choose: null, model: null, ms: 1, meanings: ["none", "one", "two"] });
const at = (line: number) => ({ ...BALL, line });

test("the browser and the composer agree on every sample scene", () => {
  expect(samples.length).toBeGreaterThanOrEqual(50);
  for (const sample of samples) {
    expect(facts(sample.scene)).toEqual(sample.facts);
    expect(statement(sample.scene)).toBe(sample.statement);
  }
});

test("markers follow the scene", () => {
  expect(fill("Reach {line}, {crossings} times, top {touch_value}, a = {a}.", BALL)).toBe("Reach 15, 2 times, top 20, a = −5.");
  expect(fill("{answer} stays", BALL)).toBe("{answer} stays");
});

test("each count has its own sentence", () => {
  expect([15, 20, 25].map((line) => crossings(at(line)))).toEqual([2, 1, 0]);
  expect([15, 20, 25].map((line) => ruleFor(segment(), at(line)))).toEqual(["Up and down.", "The top, at 20.", "It drops first."]);
});

test("undo goes back through drags, then segments", () => {
  let state = open(reply());
  state = move(state, at(20));
  state = move(state, at(25));
  state = add(state, reply({ explanation: ["Second"] }));
  expect([state.segments.length, state.current, state.scene.line]).toEqual([2, 1, 15]);
  state = move(state, at(16));
  const seen = [];
  while (state.history.length > 0) {
    state = undo(state);
    seen.push([state.current, state.scene.line]);
  }
  expect(seen).toEqual([[1, 15], [0, 25], [0, 20], [0, 15]]);
});

test("a new segment after undo replaces the one that was undone", () => {
  let state = add(open(reply()), reply({ explanation: ["Second"] }));
  state = add(undo(state), reply({ explanation: ["Third"] }));
  expect(state.segments.map((s) => s.explanation[0])).toEqual(["The reach is {line} metres.", "Third"]);
});

test("ink is undone with everything else, and stays with its own segment", () => {
  const stroke = { id: "a", tool: "pen" as const, points: [[0, 0, 0.5]] as [number, number, number][] };
  let state = draw(open(reply()), stroke);
  expect(outcome(state)).toBeNull();              // drawing is not the same as trying it
  state = add(state, reply());
  expect(state.ink).toEqual([]);
  state = undo(state);
  expect(state.ink).toEqual([stroke]);
  expect(readSaved(JSON.stringify(state))).toEqual(state);
  state = erase(state, ["a"]);
  expect([state.ink, undo(state).ink, undo(undo(state)).ink]).toEqual([[], [stroke], []]);
});

test("a move that changes nothing is not a step to undo", () => {
  expect(move(open(reply()), at(15)).history).toEqual([]);
});

test("crossings are remembered as events, without any words", () => {
  let state = move(move(open(reply()), at(16)), at(25));
  state = predict(add(state, reply()), 1);
  expect(state.events).toEqual([
    { kind: "moved", from_crossings: 2, to_crossings: 0, correct: null },
    { kind: "predicted", from_crossings: null, to_crossings: null, correct: false }]);
});

test("the count stays hidden until the student predicts or moves something", () => {
  const start = open(reply());
  expect(outcome(start)).toBeNull();
  expect(outcome(predict(start, 2))).toMatchObject({ prediction: "You said twice, and that was right.", statement: statement(BALL), meaning: "two" });
  expect(outcome(predict(start, 0))?.prediction).toBe("You said not at all. At the start it was twice.");
  expect(outcome(move(start, at(25)))).toMatchObject({ prediction: null, meaning: "none", say: "It drops first." });
  expect(outcome(open(reply({ question: { text: "Drag", kind: "find_touch" } })))).not.toBeNull();
});

test("what was saved comes back whole, and anything damaged is ignored", () => {
  const state = predict(move(add(open(reply()), reply()), at(20)), 2);
  expect(readSaved(JSON.stringify(state))).toEqual(state);
  for (const bad of [null, "", "{", "[]", "{}", JSON.stringify({ ...state, current: 9 }), JSON.stringify({ ...state, segments: [] }),
    JSON.stringify({ ...state, scene: { ...BALL, a: 0 } }), JSON.stringify({ ...state, history: [{ current: 0 }] }), JSON.stringify({ ...state, version: 0 })]) {
    expect(readSaved(bad)).toBeNull();
  }
});
