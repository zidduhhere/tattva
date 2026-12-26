import { useEffect, useRef } from "react";
import { press } from "../commands";
import { lesson, useLesson } from "../lesson";
import { same } from "../maths";
import { AdjustableEquation } from "./AdjustableEquation";
import { Graph } from "./Graph";
import { OnDots } from "./Page";

export function GraphPanel() {
  const { history, curve } = useLesson();
  const { exploring, adjustable } = history.present;
  const panel = useRef<HTMLElement>(null);
  useEffect(() => { void panel.current?.scrollIntoView({ block: "nearest" }); }, []);      // on a phone it opens behind the toolbar
  if (!exploring || !curve) return null;
  const untouched = same(exploring, curve) && !history.dragFrom;
  return (
    <section ref={panel} className="graph-panel" aria-label="Graph to explore"
      onPointerDownCapture={() => lesson.select("graph")} onFocusCapture={() => lesson.select("graph")}>
      <OnDots>
        <Graph coeffs={exploring} drag="free" rootHandles controls={history.controls} note={untouched ? "drag me" : null}
          onChange={(coeffs) => lesson.dispatch({ type: "setCurve", coeffs })}
          onCommit={() => lesson.dispatch({ type: "commit" })} onCancel={() => lesson.dispatch({ type: "cancel" })} />
      </OnDots>
      <AdjustableEquation coeffs={exploring} adjustable={adjustable}
        onUnlock={(coefficient) => press("make_adjustable", { model: "graph", coefficient, value: null })}
        onSet={(coefficient, value) => lesson.dispatch({ type: "setCoefficient", coefficient, value })} />
      {!untouched && <p className="quiet">This is your copy to explore. The question is still the same.</p>}
    </section>
  );
}
