import { press } from "../commands";
import { lesson, useLesson } from "../lesson";
import { same } from "../maths";
import { AdjustableEquation } from "./AdjustableEquation";
import { Graph } from "./Graph";

export function GraphPanel() {
  const { history, curve } = useLesson();
  const { exploring, adjustable } = history.present;
  if (!exploring || !curve) return null;
  return (
    <section className="graph-panel" aria-label="Graph to explore"
      onPointerDownCapture={() => lesson.select("graph")} onFocusCapture={() => lesson.select("graph")}>
      <AdjustableEquation coeffs={exploring} adjustable={adjustable}
        onUnlock={(coefficient) => press("make_adjustable", { model: "graph", coefficient, value: null })}
        onSet={(coefficient, value) => lesson.dispatch({ type: "setCoefficient", coefficient, value })} />
      <Graph coeffs={exploring} drag="free" rootHandles controls={history.controls}
        onChange={(coeffs) => lesson.dispatch({ type: "setCurve", coeffs })}
        onCommit={() => lesson.dispatch({ type: "commit" })} onCancel={() => lesson.dispatch({ type: "cancel" })} />
      <p className="quiet">
        {same(exploring, curve) ? "Drag the curve or its roots. The question itself won't change."
          : "This is your copy to explore. The question is still the same."}
      </p>
      <div className="actions">
        <button disabled={history.past.length === 0} onClick={() => press("undo", {})}>Undo</button>
        <button disabled={history.future.length === 0} onClick={() => press("redo", {})}>Redo</button>
        <button onClick={() => press("hide_component", { target: "graph" })}>Close the graph</button>
      </div>
    </section>
  );
}
