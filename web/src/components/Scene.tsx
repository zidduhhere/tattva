import { useMemo } from "react";
import { type Controls, equationText, vertex } from "../maths";
import { type Scene, coeffsOf, facts, meets } from "../segment";
import { Equation } from "./Equation";
import { Graph, type Window } from "./Graph";

type Props = {
  scene: Scene;
  says: string | null;            // null hides the count until the student has predicted it
  onChange: (scene: Scene) => void;
  onCommit: () => void;
  onCancel: () => void;
};

/** A window with room for the whole of the control's range, so it never jumps. */
function windowFor(scene: Scene): Window {
  const { component, a, b, control } = scene;
  if (component === "projectile") {
    const lands = -b / a, top = Math.max(control.max, (b * b) / (-4 * a));
    return { left: -lands * 0.1, right: lands * 1.15, bottom: -top * 0.12, top: top * 1.12 };
  }
  const ends = [control.min, control.max].map((value) => ({ ...scene, [control.name]: value }));
  const xs = [0, ...ends.flatMap((end) => [vertex(coeffsOf(end)).x, ...meets(end)])];
  const ys = [0, ...ends.flatMap((end) => [vertex(coeffsOf(end)).y, end.line])];
  return {
    left: Math.floor(Math.min(...xs)) - 1, right: Math.ceil(Math.max(...xs)) + 1,
    bottom: Math.floor(Math.min(...ys)) - (a > 0 ? 2 : 3), top: Math.ceil(Math.max(...ys)) + (a > 0 ? 3 : 2),
  };
}

export function SceneGraph({ scene, says, onChange, onCommit, onCancel }: Props) {
  const { a, b, c, line, control, labels } = scene;
  const ball = scene.component === "projectile";
  const view = useMemo(() => windowFor(scene), [scene.component, a, b, control, control.name === "c" ? line : c]);
  const fixed = (n: number) => ({ min: n, max: n });
  const controls: Controls = { a: fixed(a), b: fixed(b), c: control };
  const text = equationText(coeffsOf(scene)).replace(" = 0", "");
  const equation = ball ? `h = ${text.replaceAll("x", "t")}` : `y = ${text}`;
  return (
    <div className="scene">
      <p className="scene-equation" role="math" aria-label={equation} data-testid="scene-equation"><Equation text={equation} /></p>
      <Graph coeffs={coeffsOf(scene)} line={line} drag={control.name === "line" ? "line" : "vertical"} rootHandles={false} controls={controls}
        window={view} says={says ?? "Predict first, or drag it to find out."} dots={says !== null}
        lineName={ball ? `${line} m` : line === 0 && control.name === "c" ? undefined : `y = ${line}`}
        ball={ball ? { lands: -b / a } : undefined} lineRange={control}
        onChange={(moved) => onChange({ ...scene, c: moved.c })} onLine={(to) => onChange({ ...scene, line: to })}
        onCommit={onCommit} onCancel={onCancel} />
      {says !== null && <p className="quiet">D = {String(facts(scene).D).replace("-", "−")}{line !== 0 && ", for the curve minus the line"}</p>}
      {(labels.curve || labels.line) && <p className="quiet">Curve: {labels.curve}. Line: {labels.line}.</p>}
    </div>
  );
}
