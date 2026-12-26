import { expect, test } from "vitest";
import { type Action, open, reduce } from "./workspace";

const START = { a: 1, b: -5, c: 6 };
const play = (...actions: Action[]) => actions.reduce(reduce, open());

test("one whole drag is one undo step", () => {
  const dragged = play(
    { type: "openGraph", position: "beside", coeffs: START },
    { type: "setCurve", coeffs: { ...START, c: 5 } },
    { type: "setCurve", coeffs: { ...START, c: 4 } },
    { type: "commit" },
  );
  expect(dragged.present.exploring?.c).toBe(4);
  const back = reduce(dragged, { type: "undo" });
  expect(back.present.exploring?.c).toBe(6);
  expect(reduce(back, { type: "redo" }).present.exploring?.c).toBe(4);
  expect(reduce(back, { type: "undo" }).present.graph).toBeNull();
});

test("escape puts the curve back and leaves nothing to undo", () => {
  const cancelled = play(
    { type: "openGraph", position: "beside", coeffs: START },
    { type: "setCurve", coeffs: { ...START, c: 1 } },
    { type: "cancel" },
  );
  expect(cancelled.present.exploring).toEqual(START);
  expect(cancelled.past).toHaveLength(1);
});

test("a drag that ends where it began is not a step", () => {
  const same = play(
    { type: "openGraph", position: "beside", coeffs: START },
    { type: "setCurve", coeffs: { ...START, c: 1 } },
    { type: "setCurve", coeffs: START },
    { type: "commit" },
  );
  expect(same.past).toHaveLength(1);
});

test("numbers can be changed and never make a zero", () => {
  const state = play(
    { type: "openGraph", position: "beside", coeffs: START },
    { type: "makeAdjustable", coefficient: "c" },
    { type: "setCoefficient", coefficient: "c", value: 4 },
  );
  expect(state.present.adjustable).toEqual(["c"]);
  expect(state.present.exploring).toEqual({ a: 1, b: -5, c: 4 });
  expect(reduce(state, { type: "setCoefficient", coefficient: "a", value: 0 })).toBe(state);
});

test("a new question closes the graph and forgets the history", () => {
  const state = play({ type: "openGraph", position: "beside", coeffs: START }, { type: "newQuestion" });
  expect(state).toEqual(open());
});

test("opening saved work ignores anything that is not a layout", () => {
  expect(open({ graph: "sideways", exploring: { a: 0, b: 1, c: 1 } }).present).toEqual(open().present);
  expect(open({ graph: "beside", exploring: START, adjustable: ["c", "z"] }).present.adjustable).toEqual(["c"]);
});

test("numbers stay inside the range for the question", () => {
  const controls = { a: { min: -3, max: 3 }, b: { min: -8, max: 8 }, c: { min: -8, max: 8 } };
  const state = reduce(open(undefined, controls), { type: "openGraph", position: "beside", coeffs: START });
  expect(reduce(state, { type: "setCoefficient", coefficient: "c", value: 9 })).toBe(state);
  expect(reduce(state, { type: "setCoefficient", coefficient: "c", value: 8 }).present.exploring?.c).toBe(8);
});
