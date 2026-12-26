import { useMemo } from "react";
import { onDots } from "../frame";
import { type Controls, equationText, vertex } from "../maths";
import { type Scene, coeffsOf, meets } from "../segment";
import { Equation } from "./Equation";
import { Graph } from "./Graph";

const minus = (n: number) => String(n).replace("-", "−");

/** The equation in print. The number that moves has highlighter behind it. */
export function SceneEquation({ scene }: { scene: Scene }) {
  const ball = scene.component === "projectile";
  const text = equationText(coeffsOf(scene)).replace(" = 0", "");
  const full = ball ? `h = ${text.replaceAll("x", "t")}` : `y = ${text}`;
  const moves = scene.control.name === "c";
  const still = moves ? `y = ${equationText({ ...coeffsOf(scene), c: 0 }).replace(" = 0", "")}` : full;
  return (
    <p className="question-equation" role="math" aria-label={full} data-testid="scene-equation">
      <Equation text={still} large />
      {moves && <span className="marked"><Equation text={`${scene.c < 0 ? "-" : "+"} ${Math.abs(scene.c)}`} large /></span>}
    </p>
  );
}

type Props = {
  scene: Scene;
  says: string | null;            // null hides the count until the student has predicted it
  untouched: boolean;
  onChange: (scene: Scene) => void;
  onCommit: () => void;
  onCancel: () => void;
};

/** A window with room for the whole of the control's range, so it never jumps. */
function frameFor(scene: Scene) {
  const { component, a, b, control } = scene;
  if (component === "projectile") return onDots([-b / a], [Math.max(control.max, (b * b) / (-4 * a))]);
  const ends = [control.min, control.max].map((value) => ({ ...scene, [control.name]: value }));
  return onDots(ends.flatMap((end) => [vertex(coeffsOf(end)).x, ...meets(end)]),
    ends.flatMap((end) => [vertex(coeffsOf(end)).y + (a > 0 ? 2 : -2), vertex(coeffsOf(end)).y, end.line]));
}

export function SceneGraph({ scene, says, untouched, onChange, onCommit, onCancel }: Props) {
  const { a, b, c, line, control } = scene;
  const ball = scene.component === "projectile";
  const frame = useMemo(() => frameFor(scene), [scene.component, a, b, control, control.name === "c" ? line : c]);
  const fixed = (n: number) => ({ min: n, max: n });
  const controls: Controls = { a: fixed(a), b: fixed(b), c: control };
  return (
    <Graph coeffs={coeffsOf(scene)} line={line} drag={control.name === "line" ? "line" : "vertical"} rootHandles={false} controls={controls}
      frame={frame} says={says ?? "Predict first, or drag it to find out."} dots={says !== null} note={untouched ? "drag me" : null}
      lineName={ball ? `${line} m` : line === 0 && control.name === "c" ? undefined : `y = ${minus(line)}`}
      ball={ball ? { lands: -b / a } : undefined} lineRange={control}
      onChange={(moved) => onChange({ ...scene, c: moved.c })} onLine={(to) => onChange({ ...scene, line: to })}
      onCommit={onCommit} onCancel={onCancel} />
  );
}
