/** Exploring an idea: explanations with a scene to move. The maths matches services/composer, and nothing here needs the network. */
import { MOST_STROKES, type Stroke, readInk } from "./ink";
import { type Coeffs, discriminant, realRoots } from "./maths";
import type { Strategy } from "./orchestrator";

export type Scene = {
  component: "parabola" | "projectile"; a: number; b: number; c: number; line: number;
  control: { name: "c" | "line"; min: number; max: number }; labels: { curve?: string; line?: string };
};
export type Segment = {
  level: "L1" | "L2" | "L3"; strategy: Strategy; explanation: string[]; principles: string[]; scene: Scene;
  question: { text: string; kind: "predict_crossings" | "find_touch" }; rules: { crossings: number; say: string }[];
  follow_ups: { label: string; request: string }[]; ai_written: boolean; note?: string;
};
/** `meanings` are the reviewed principles for no, one and two crossings. */
export type Reply = {
  segment: Segment | null; model: string | null; note: string | null; choose: { label: string; request: string }[] | null;
  ms: number; meanings: string[];
};
export type Event = { kind: "moved" | "predicted"; from_crossings: number | null; to_crossings: number | null; correct: boolean | null };
export type ExploreState = {
  version: 1; segments: Segment[]; current: number; scene: Scene; prediction: number | null;
  ink: Stroke[];
  history: { scene: Scene; current: number; ink: Stroke[] }[]; events: Event[]; meanings: string[];
};

const MOST_STEPS = 200;
const MOST_EVENTS = 20;

export const coeffsOf = ({ a, b, c }: Scene): Coeffs => ({ a, b, c });
export const meets = (scene: Scene) => realRoots(coeffsOf(scene), scene.line);
export const crossings = (scene: Scene) => meets(scene).length;
const minus = (n: number) => String(n).replace("-", "−");

export function facts(scene: Scene) {
  const { a, b, c, line } = scene;
  const drop = (b * b) / (4 * a);
  const touch = scene.control.name === "c" ? line + drop : c - drop;
  return {
    a, b, c, line, crossings: crossings(scene), D: discriminant({ a, b, c: c - line }),
    touch_value: Number.isInteger(touch) ? touch : null,
  };
}

/** The sentence for what is on screen. A model never writes this. */
export function statement(scene: Scene): string {
  const count = crossings(scene);
  if (scene.component === "projectile") {
    if (count === 2) return `The ball is ${scene.line} m high at two moments: on the way up and on the way down.`;
    return count === 1 ? `The ball is ${scene.line} m high at one moment: the top.` : `The ball does not get as high as ${scene.line} m.`;
  }
  const line = scene.line === 0 ? "the x-axis" : `the line y = ${minus(scene.line)}`;
  if (count === 2) return `The curve meets ${line} at two points.`;
  return count === 1 ? `The curve touches ${line} at one point.` : `The curve does not meet ${line}.`;
}

/** Put the scene's numbers where a text has markers. */
export function fill(text: string, scene: Scene): string {
  const values: Record<string, number | null> = facts(scene);
  return text.replace(/\{(\w+)\}/g, (marker, name: string) => (values[name] == null ? marker : minus(values[name])));
}

export const ruleFor = (segment: Segment, scene: Scene) =>
  fill(segment.rules.find((rule) => rule.crossings === crossings(scene))?.say ?? "", scene);

// ---- what exploring remembers ----

const shown = ({ segment, note }: Reply): Segment => (note ? { ...segment!, note } : segment!);
export const showing = (state: ExploreState) => state.segments[state.current]!;

export function open(reply: Reply): ExploreState {
  const segment = shown(reply);
  return { version: 1, segments: [segment], current: 0, scene: segment.scene, prediction: null, ink: [], history: [], events: [], meanings: reply.meanings };
}

const step = ({ history, scene, current, ink }: ExploreState) => [...history, { scene, current, ink }].slice(-MOST_STEPS);
const note = (state: ExploreState, event: Partial<Event> & Pick<Event, "kind">) =>
  [...state.events, { from_crossings: null, to_crossings: null, correct: null, ...event }].slice(-MOST_EVENTS);

/** Show a new segment under the current one. Ink belongs to the segment it was drawn on. */
export function add(state: ExploreState, reply: Reply): ExploreState {
  const segment = shown(reply);
  return {
    ...state, segments: [...state.segments.slice(0, state.current + 1), segment], current: state.current + 1,
    scene: segment.scene, prediction: null, ink: [], history: step(state), meanings: reply.meanings,
  };
}

/** The end of one drag. */
export function move(state: ExploreState, scene: Scene): ExploreState {
  if (scene.c === state.scene.c && scene.line === state.scene.line) return state;
  const [before, after] = [crossings(state.scene), crossings(scene)];
  const events = before === after ? state.events : note(state, { kind: "moved", from_crossings: before, to_crossings: after });
  return { ...state, scene, history: step(state), events };
}

export const draw = (state: ExploreState, stroke: Stroke): ExploreState =>
  (state.ink.length >= MOST_STROKES ? state : { ...state, ink: [...state.ink, stroke], history: step(state) });

export const erase = (state: ExploreState, ids: string[]): ExploreState =>
  ({ ...state, ink: state.ink.filter((stroke) => !ids.includes(stroke.id)), history: step(state) });

export function predict(state: ExploreState, prediction: number): ExploreState {
  return { ...state, prediction, events: note(state, { kind: "predicted", correct: prediction === crossings(showing(state).scene) }) };
}

export function undo(state: ExploreState): ExploreState {
  const last = state.history.at(-1);
  if (!last) return state;
  return { ...state, ...last, history: state.history.slice(0, -1), prediction: last.current === state.current ? state.prediction : null };
}

export const TIMES = ["Not at all", "Once", "Twice"];

/** What to say about the scene, or null while the student has still to predict. */
export function outcome(state: ExploreState) {
  const segment = showing(state);
  const { prediction, scene } = state;
  const elsewhere = (s: Scene) => s.c !== segment.scene.c || s.line !== segment.scene.line;
  const moved = elsewhere(scene) || state.history.some((past) => past.current === state.current && elsewhere(past.scene));
  if (segment.question.kind === "predict_crossings" && prediction === null && !moved) return null;
  const started = crossings(segment.scene), right = prediction === started;
  return {
    prediction: prediction === null ? null
      : `You said ${TIMES[prediction]!.toLowerCase()}${right ? ", and that was right." : `. At the start it was ${TIMES[started]!.toLowerCase()}.`}`,
    statement: statement(scene), meaning: state.meanings[crossings(scene)] ?? "", say: ruleFor(segment, scene),
  };
}

/** Read what an earlier visit saved. Null when there is nothing, or it cannot be used. */
export function readSaved(text: string | null): ExploreState | null {
  let saved: ExploreState;
  try {
    saved = JSON.parse(text ?? "null");
  } catch {
    return null;
  }
  const scene = (s: Scene | undefined) => !!s && ["parabola", "projectile"].includes(s.component) && s.a !== 0
    && ["c", "line"].includes(s.control?.name) && !!s.labels
    && [s.a, s.b, s.c, s.line, s.control.min, s.control.max].every(Number.isInteger);
  const place = (n: number) => Number.isInteger(n) && n >= 0 && n < saved.segments.length;
  const good = saved?.version === 1 && Array.isArray(saved.segments) && Array.isArray(saved.history) && Array.isArray(saved.events)
    && Array.isArray(saved.meanings) && place(saved.current) && scene(saved.scene)
    && saved.history.every((past) => place(past?.current) && scene(past.scene))
    && saved.segments.every((s) => scene(s?.scene) && [s.explanation, s.rules, s.follow_ups].every(Array.isArray) && typeof s.question?.text === "string");
  if (!good) return null;
  return { ...saved, ink: readInk(saved.ink), history: saved.history.map((past) => ({ ...past, ink: readInk(past.ink) })) };
}
