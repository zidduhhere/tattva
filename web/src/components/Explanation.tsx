import { useEffect, useState } from "react";
import { type UnitPage, api } from "../api";
import { press } from "../commands";
import { pretty, unitName } from "../words";

export function Explanation({ unit }: { unit: string }) {
  const [page, setPage] = useState<UnitPage | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    let current = true;
    setPage(null);
    setProblem(null);
    api.unit(unit).then((found) => current && setPage(found), (error: Error) => current && setProblem(error.message));
    return () => { current = false; };
  }, [unit]);

  return (
    <section className="explanation" aria-label="Explanation">
      <h2 className="hand-heading">{unitName(unit)}</h2>
      {problem && <p role="alert" className="problem">{problem}</p>}
      {page && <p>{pretty(page.explanation)}</p>}
      {page?.worked_example && (
        <div className="solution">
          <h3>An example</h3>
          <p>{pretty(page.worked_example.question)}</p>
          <ol>{page.worked_example.steps.map((step) => <li key={step}>{pretty(step)}</li>)}</ol>
        </div>
      )}
      <div className="actions">
        <button onClick={() => press("read_aloud", { target: "explanation" })}>Read aloud</button>
        <button onClick={() => press("hide_component", { target: "explanation" })}>Close the explanation</button>
      </div>
    </section>
  );
}
