import type { Coeffs } from "../maths";
import { same } from "../maths";
import type { Action, History } from "../workspace";
import { AdjustableEquation } from "./AdjustableEquation";
import { Graph } from "./Graph";

type Props = { history: History; original: Coeffs; dispatch: (action: Action) => void };

export function GraphPanel({ history, original, dispatch }: Props) {
  const { exploring, adjustable } = history.present;
  if (!exploring) return null;
  return (
    <section className="graph-panel" aria-label="Graph to explore">
      <AdjustableEquation coeffs={exploring} adjustable={adjustable}
        onUnlock={(coefficient) => dispatch({ type: "makeAdjustable", coefficient })}
        onSet={(coefficient, value) => dispatch({ type: "setCoefficient", coefficient, value })} />
      <Graph coeffs={exploring} drag="free" rootHandles controls={history.controls}
        onChange={(coeffs) => dispatch({ type: "setCurve", coeffs })}
        onCommit={() => dispatch({ type: "commit" })} onCancel={() => dispatch({ type: "cancel" })} />
      <p className="quiet">
        {same(exploring, original) ? "Drag the curve or its roots. The question itself won't change."
          : "This is your copy to explore. The question is still the same."}
      </p>
      <div className="actions">
        <button disabled={history.past.length === 0} onClick={() => dispatch({ type: "undo" })}>Undo</button>
        <button disabled={history.future.length === 0} onClick={() => dispatch({ type: "redo" })}>Redo</button>
        <button onClick={() => dispatch({ type: "hide", target: "graph" })}>Close the graph</button>
      </div>
    </section>
  );
}
