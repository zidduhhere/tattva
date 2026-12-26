import { useEffect, useState } from "react";
import { press } from "../commands";
import { SceneGraph } from "../components/Scene";
import { SegmentText } from "../components/Segment";
import { UNIT, explore, useExplore } from "../explore";
import { currentLearner } from "../learner";
import { lesson } from "../lesson";
import type { Strategy } from "../orchestrator";
import { goTo } from "../route";
import { TIMES, outcome, showing } from "../segment";
import { pretty, unitName } from "../words";

const STARTS: [Strategy, string][] = [
  ["experience_first", "The curve"], ["problem_first", "A problem"],
  ["intuition_first", "A picture"], ["explanation_first", "The formula"],
];
const LESSON_LENGTH_S = 600;

export function Explore() {
  const { state, dragged, writing, problem, blocked } = useExplore();
  const [checking, setChecking] = useState<string | null>(null);
  useEffect(() => { void explore.open(); return explore.leave; }, []);

  if (!state) {
    return (
      <div className="page notice">
        <h1>{unitName(UNIT)}</h1>
        {problem ? <p role="alert" className="problem">{problem}</p> : <p>Opening…</p>}
        {blocked && <div className="actions"><button className="primary" onClick={() => void explore.pauseAndOpen()}>Pause it and explore</button></div>}
      </div>
    );
  }

  const check = async () => {
    setChecking("");
    try {
      await lesson.start({ learner_id: currentLearner(), goal: "quick_revision", unit: UNIT, budget_s: LESSON_LENGTH_S, after_exploring: true });
      goTo(`/session/${lesson.state.view!.session_id}`);
    } catch (error) {
      setChecking((error as Error).message);
    }
  };

  const scene = dragged ?? state.scene;
  // While something is dragged, the words follow it as if it had been let go there.
  const now = outcome(dragged ? { ...state, scene, history: [...state.history, { scene: state.scene, current: state.current }] } : state);
  const segment = showing(state);
  return (
    <div className="spread explore">
      <div className="page left-page">
        <h1>{unitName(UNIT)}</h1>
        <div className="starts" role="group" aria-labelledby="start-from">
          <span id="start-from">Start from</span>
          {STARTS.map(([strategy, label]) => (
            <button key={strategy} aria-pressed={segment.strategy === strategy}
              onClick={() => { if (segment.strategy !== strategy) press("explore", { request: null, strategy }); }}>{label}</button>
          ))}
        </div>
        {state.segments.slice(0, state.current + 1).map((each, index) => (
          <SegmentText key={index} segment={each} scene={index === state.current ? scene : each.scene} current={index === state.current}
            added={index > 0} onAsk={(request) => press("explore", { request, strategy: null })} />
        ))}
        {writing && (
          <div className="actions" role="status"><p>Writing an explanation… You can keep moving the graph.</p><button onClick={explore.cancel}>Cancel</button></div>
        )}
      </div>
      <div className="page right-page">
        <div className="scene-panel">
          <SceneGraph scene={scene} says={now?.statement ?? null} onChange={explore.drag} onCommit={explore.letGo} onCancel={explore.putBack} />
          {!now && (
            <div className="actions" role="group" aria-label="Your prediction">
              {TIMES.map((label, count) => <button key={label} onClick={() => explore.predict(count)}>{label}</button>)}
            </div>
          )}
          {now?.prediction && <p>{now.prediction}</p>}
          {now?.say && <p>{pretty(now.say)}</p>}
          {now && <p className="meaning">{pretty(now.meaning)}</p>}
          <div className="actions"><button disabled={state.history.length === 0} onClick={() => press("undo", {})}>Undo</button></div>
        </div>
      </div>
      <section className="page left-page check" aria-label="Check">
        <p>Exploring isn't marked. When you're ready, try a question without the graph.</p>
        {checking && <p role="alert" className="problem">{checking}</p>}
        <button className="primary" disabled={checking === ""} onClick={check}>Check what I've learned</button>
      </section>
    </div>
  );
}
