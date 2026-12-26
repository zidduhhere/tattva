import { useLearner } from "./learner";
import { usePath } from "./route";
import { Explore } from "./screens/Explore";
import { Home } from "./screens/Home";
import { Quadratics } from "./screens/Quadratics";
import { Workspace } from "./screens/Workspace";

export function App() {
  const path = usePath();
  const [learner, chooseLearner] = useLearner();
  const session = /^\/session\/([\w-]+)$/.exec(path)?.[1];
  return (
    <main>
      {session ? <Workspace key={session} id={session} />
        : path === "/explore/root_nature" ? <Explore key={learner} />
          : path === "/quadratics" ? <Quadratics key={learner} learner={learner} />
            : <Home key={learner} learner={learner} onLearner={chooseLearner} />}
    </main>
  );
}
