import { CommandBar } from "./components/CommandBar";
import { LEARNERS, useLearner } from "./learner";
import { goTo, usePath } from "./route";
import { Explore } from "./screens/Explore";
import { Home } from "./screens/Home";
import { Workspace } from "./screens/Workspace";

export function App() {
  const path = usePath();
  const [learner, chooseLearner] = useLearner();
  const session = /^\/session\/([\w-]+)$/.exec(path)?.[1];
  return (
    <>
      <header className="cover">
        <a href="/" className="wordmark" onClick={(event) => { event.preventDefault(); goTo("/"); }}>Tattva</a>
        {!session && (
          <label className="who">Studying as{" "}
            <select value={learner.split("-")[0]} onChange={(event) => chooseLearner(event.target.value)}>
              {Object.entries(LEARNERS).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
            </select>
          </label>
        )}
      </header>
      <main>
        {session ? <Workspace key={session} id={session} />
          : path === "/explore/root_nature" ? <Explore key={learner} /> : <Home key={learner} learner={learner} />}
      </main>
      <CommandBar />
    </>
  );
}
