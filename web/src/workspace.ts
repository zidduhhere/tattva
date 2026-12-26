/** What is on the page besides the question and the typed answer, with undo. */
import { MOST_STROKES, type Stroke, readInk } from "./ink";
import { type Coefficient, type Coeffs, type Controls, DEFAULT_CONTROLS, same } from "./maths";

export type Position = "beside" | "below";
export type Layout = {
  graph: Position | null;
  adjustable: Coefficient[];
  explanation: string | null;
  exploring: Coeffs | null;
  ink: Stroke[];
  reads: number;                // how many times ink has been turned into lines
};
export type History = { present: Layout; past: Layout[]; future: Layout[]; dragFrom: Layout | null; controls: Controls };

export type Action =
  | { type: "openGraph"; position: Position; coeffs: Coeffs }
  | { type: "makeAdjustable"; coefficient: Coefficient }
  | { type: "setCoefficient"; coefficient: Coefficient; value: number }
  | { type: "setCurve"; coeffs: Coeffs }      // while dragging
  | { type: "commit" } | { type: "cancel" }   // the drag ended, or was abandoned
  | { type: "draw"; stroke: Stroke }
  | { type: "erase"; ids: string[] }          // one sweep of the eraser
  | { type: "read"; ids: string[] }           // these strokes are now typed lines
  | { type: "explain"; unit: string }
  | { type: "hide"; target: "graph" | "explanation" }
  | { type: "undo" } | { type: "redo" } | { type: "newQuestion" };

const EMPTY: Layout = { graph: null, adjustable: [], explanation: null, exploring: null, ink: [], reads: 0 };

export function open(saved?: unknown, controls = DEFAULT_CONTROLS): History {
  return { present: { ...EMPTY, ...readSaved(saved) }, past: [], future: [], dragFrom: null, controls };
}

function readSaved(saved: unknown): Partial<Layout> {
  const layout = (saved ?? {}) as Partial<Layout>;
  const ink = readInk(layout.ink);
  const reads = Number.isInteger(layout.reads) ? layout.reads! : 0;
  const q = layout.exploring;
  const explanation = typeof layout.explanation === "string" ? layout.explanation : null;
  const usable = q && [q.a, q.b, q.c].every(Number.isInteger) && q.a !== 0;
  if (!usable || !(layout.graph === "beside" || layout.graph === "below")) return { explanation, ink, reads };
  const adjustable = (Array.isArray(layout.adjustable) ? layout.adjustable : []).filter((n) => "abc".includes(n));
  return { graph: layout.graph, exploring: q, adjustable, explanation, ink, reads };
}

export function reduce(history: History, action: Action): History {
  const { present, past, future, dragFrom, controls } = history;
  const change = (next: Partial<Layout>): History =>
    ({ present: { ...present, ...next }, past: [...past, present], future: [], dragFrom: null, controls });

  switch (action.type) {
    case "openGraph":
      if (present.graph === action.position) return history;
      return change({ graph: action.position, exploring: present.exploring ?? action.coeffs });
    case "makeAdjustable":
      if (!present.exploring || present.adjustable.includes(action.coefficient)) return history;
      return change({ adjustable: [...present.adjustable, action.coefficient] });
    case "setCoefficient": {
      const range = controls[action.coefficient];
      const outside = action.value < range.min || action.value > range.max;
      if (!present.exploring || outside || (action.coefficient === "a" && action.value === 0)) return history;
      if (present.exploring[action.coefficient] === action.value) return history;
      return change({ exploring: { ...present.exploring, [action.coefficient]: action.value } });
    }
    case "setCurve":
      return { ...history, present: { ...present, exploring: action.coeffs }, dragFrom: dragFrom ?? present };
    case "commit":
      if (!dragFrom) return history;
      if (same(dragFrom.exploring!, present.exploring!)) return { ...history, dragFrom: null };
      return { present, past: [...past, dragFrom], future: [], dragFrom: null, controls };
    case "cancel":
      return dragFrom ? { ...history, present: dragFrom, dragFrom: null } : history;
    case "draw":
      return present.ink.length >= MOST_STROKES ? history : change({ ink: [...present.ink, action.stroke] });
    case "erase": {
      const ink = present.ink.filter((stroke) => !action.ids.includes(stroke.id));
      return ink.length === present.ink.length ? history : change({ ink });
    }
    case "read":
      return change({ ink: present.ink.filter((stroke) => !action.ids.includes(stroke.id)), reads: present.reads + 1 });
    case "explain":
      return present.explanation === action.unit ? history : change({ explanation: action.unit });
    case "hide":
      if (!present[action.target]) return history;
      return change(action.target === "graph" ? { graph: null, adjustable: [], exploring: null } : { explanation: null });
    case "undo":
      if (past.length === 0) return history;
      return { present: past.at(-1)!, past: past.slice(0, -1), future: [present, ...future], dragFrom: null, controls };
    case "redo":
      if (future.length === 0) return history;
      return { present: future[0]!, past: [...past, present], future: future.slice(1), dragFrom: null, controls };
    case "newQuestion":
      return open(undefined, controls);
  }
}
