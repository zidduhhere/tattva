import { useEffect, useState } from "react";
import { press } from "../commands";
import { Dock } from "../components/Dock";
import { Notice } from "../components/Notice";
import { OnDots, Page } from "../components/Page";
import { SceneGraph } from "../components/Scene";
import { SegmentText } from "../components/Segment";
import { TopBar } from "../components/TopBar";
import { UNIT, explore, useExplore } from "../explore";
import { currentLearner } from "../learner";
import { lesson } from "../lesson";
import type { Strategy } from "../orchestrator";
import { goTo } from "../route";
import { TIMES, facts, outcome, showing } from "../segment";
import { pretty, unitName } from "../words";

const STARTS: [Strategy, string][] = [
  ["experience_first", "The curve"], ["problem_first", "A problem"],
  ["intuition_first", "A picture"], ["explanation_first", "The formula"],
];
const LESSON_LENGTH_S = 600;

export function Explore() {
  const { state, dragged, writing, problem, blocked } = useExplore();
  const [checking, setChecking] = useState<string | null>(null);
  useEffect(() => { if (!explore.now.state) void explore.open(); return explore.leave; }, []);       // a question may have opened it already

  if (!state) {
    return (
      <Notice title={unitName(UNIT)}>
        {problem ? <p role="alert" className="problem">{problem}</p> : <p>Opening…</p>}
        {blocked && <div className="actions"><button onClick={() => void explore.pauseAndOpen()}>Pause it and explore</button></div>}
      </Notice>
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
  const now = outcome({ ...state, scene });
  const segment = showing(state);
  const untouched = scene.c === segment.scene.c && scene.line === segment.scene.line;
  const last = state.current;
  return (
    <>
      <TopBar title={unitName(UNIT)} undo={{ back: state.history.length > 0, forward: null }} />
      <Page ink={state.ink} onDraw={explore.draw} onErase={explore.erase}>
        <div className="starts" role="group" aria-labelledby="start-from">
          <span id="start-from">Start from</span>
          {STARTS.map(([strategy, label]) => (
            <button key={strategy} aria-pressed={segment.strategy === strategy}
              onClick={() => { if (segment.strategy !== strategy) press("explore", { request: null, strategy }); }}>{label}</button>
          ))}
          <span className="quiet">Exploring isn't marked.</span>
        </div>
        {state.segments.slice(0, last).map((each, index) => (
          <SegmentText key={index} segment={each} scene={each.scene} current={false} added={false} />
        ))}
        <SegmentText key={last} segment={segment} scene={scene} current added={last > 0}>
          <div className="actions">
            {segment.follow_ups.map(({ label, request }) => <button key={label} onClick={() => press("explore", { request, strategy: null })}>{label}</button>)}
            <button disabled={checking === ""} onClick={check}>Check what I've learned</button>
          </div>
          {checking && <p role="alert" className="problem">{checking}</p>}
          {writing && (
            <div className="actions" role="status"><p>Writing an explanation… You can keep moving the graph.</p><button onClick={explore.cancel}>Cancel</button></div>
          )}
        </SegmentText>
        <aside className="column" aria-label="Graph to explore">
          <OnDots>
            <SceneGraph scene={scene} says={now?.statement ?? null} untouched={untouched} onChange={explore.drag} onCommit={explore.letGo} onCancel={explore.putBack} />
          </OnDots>
          {!now && (
            <div className="actions" role="group" aria-label="Your prediction">
              {TIMES.map((label, count) => <button key={label} onClick={() => explore.predict(count)}>{label}</button>)}
            </div>
          )}
          {now?.prediction && <p>{now.prediction}</p>}
          {now?.say && <p className="hand">{pretty(now.say)}</p>}
          {now && <p className="meaning">{pretty(now.meaning)}{" "}
            <span className="quiet">Here D = {String(facts(scene).D).replace("-", "−")}{scene.line !== 0 && ", for the curve minus the line"}.</span></p>}
          {(scene.labels.curve || scene.labels.line) && <p className="quiet">Curve: {scene.labels.curve}. Line: {scene.labels.line}.</p>}
        </aside>
      </Page>
      <Dock />
    </>
  );
}
