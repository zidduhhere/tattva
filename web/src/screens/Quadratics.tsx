import { useEffect, useState } from "react";
import { type LessonSummary, api } from "../api";
import { Dock } from "../components/Dock";
import { Equation } from "../components/Equation";
import { Title } from "../components/Hand";
import { PlainPage } from "../components/Page";
import { TopBar } from "../components/TopBar";
import { lesson } from "../lesson";
import { goTo } from "../route";
import { unitName, when } from "../words";

const LENGTHS: [string, number | null][] = [["10 minutes", 600], ["20 minutes", 1200], ["No limit", null]];
const PATHS = [
  { path: "factorisation", action: "Start factorising", about: "Solve an equation by splitting it into brackets.", sample: "x² − 5x + 6 = 0" },
  { path: "discriminant", action: "Start graphs and roots", about: "Predict where a curve meets the axis before you see it.", sample: "y = x² − 2x − 3" },
];

export function Quadratics({ learner }: { learner: string }) {
  const [lessons, setLessons] = useState<LessonSummary[] | null>(null);
  const [minutes, setMinutes] = useState(0);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let current = true;
    api.lessons(learner).then(
      (found) => current && setLessons(found),
      (error: Error) => current && setProblem(error.message));
    return () => { current = false; };
  }, [learner]);

  const start = async (path: string) => {
    setBusy(true);
    setProblem(null);
    try {
      await lesson.start({ learner_id: learner, goal: "quick_revision", path, budget_s: LENGTHS[minutes]![1] });
      goTo(`/session/${lesson.state.view!.session_id}`);
    } catch (error) {
      setProblem((error as Error).message);
      setBusy(false);
    }
  };

  const open = lessons?.filter((found) => found.status !== "ended") ?? [];
  return (
    <>
    <TopBar title="Quadratic equations" />
    <PlainPage>
      <h1 className="hand-title"><Title>What would you like to work on?</Title></h1>
      {problem && <p role="alert" className="problem">{problem}</p>}

      {open.length > 0 && (
        <section aria-labelledby="carry-on">
          <h2 id="carry-on">Pick up where you stopped</h2>
          <ul className="lesson-list">
            {open.slice(0, 3).map((past) => (
              <li key={past.session_id}>
                <button className="lesson-row" onClick={() => goTo(`/session/${past.session_id}`)}>
                  <strong>Carry on with {unitName(past.unit).toLowerCase()}</strong>
                  <span>Last opened {when(past.updated_at)}</span>
                  {past.sample && <span className="tag">Sample data</span>}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="start">
        <h2 id="start">Quick revision</h2>
        <fieldset className="lengths">
          <legend>How long do you have?</legend>
          {LENGTHS.map(([label], index) => (
            <label key={label}><input type="radio" name="length" checked={minutes === index} onChange={() => setMinutes(index)} /><span>{label}</span></label>
          ))}
        </fieldset>
        <ul className="paths">
          {PATHS.map(({ path, action, about, sample }) => (
            <li key={path}>
              <span className="path-sample" aria-hidden="true"><Equation text={sample} /></span>
              <p>{about}</p>
              <button className="primary" disabled={busy} onClick={() => start(path)}>{action}</button>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="explore">
        <h2 id="explore">Explore an idea</h2>
        <p>Why does a curve meet the axis twice, once, or not at all? Move it, and ask anything about it.</p>
        <div className="actions"><button onClick={() => goTo("/explore/root_nature")}>Explore nature of roots</button></div>
      </section>
    </PlainPage>
    <Dock />
    </>
  );
}
