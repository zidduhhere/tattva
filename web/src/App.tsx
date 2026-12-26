import { LEARNERS, useLearner } from "./learner";
import { goTo, usePath } from "./route";
import { Home } from "./screens/Home";
import { Workspace } from "./screens/Workspace";

export function App() {
  const path = usePath();
  const [learner, chooseLearner] = useLearner();
  const lesson = /^\/session\/([\w-]+)$/.exec(path)?.[1];
  return (
    <>
      <header className="cover">
        <a href="/" className="wordmark" onClick={(event) => { event.preventDefault(); goTo("/"); }}>Tattva</a>
        {!lesson && (
          <label className="who">Studying as{" "}
            <select value={learner.split("-")[0]} onChange={(event) => chooseLearner(event.target.value)}>
              {Object.entries(LEARNERS).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
            </select>
          </label>
        )}
      </header>
      <main>{lesson ? <Workspace key={lesson} id={lesson} /> : <Home key={learner} learner={learner} />}</main>
    </>
  );
}
