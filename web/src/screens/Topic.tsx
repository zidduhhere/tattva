import { useEffect, useState } from "react";
import { command } from "../commands";
import { Dock } from "../components/Dock";
import { Hand, Title } from "../components/Hand";
import { OnDots, Page } from "../components/Page";
import { SceneGraph } from "../components/Scene";
import { TopBar } from "../components/TopBar";
import type { Stroke } from "../ink";
import { type Scene, statement } from "../segment";
import { useWish, wish } from "../wish";

/** Before a lesson: Tattva asks what to work on, and the student answers by talking, typing or tapping a line. */
export function Topic() {
  const { page, problem } = useWish();
  const [ink, setInk] = useState<Stroke[]>([]);
  useEffect(() => { void wish.write(); }, []);
  return (
    <>
      <TopBar title="Quadratic equations" />
      <Page ink={ink} onDraw={(stroke) => setInk((before) => [...before, stroke])}
        onErase={(ids) => setInk((before) => before.filter(({ id }) => !ids.includes(id)))}>
        <section className="column" aria-live="polite">
          {problem && <p role="alert" className="problem">{problem}</p>}
          {page && (
            <div key={page.title + page.lines.join()} className="column">
              <h1 className="hand-title"><Title>{page.title}</Title></h1>
              {page.lines.map((line) => <p key={line} className="hand"><Hand>{line}</Hand></p>)}
              <ul className="says">
                {page.says.map((line) => <li key={line}><button onClick={() => void command.ask(line)}>{line}</button></li>)}
              </ul>
            </div>
          )}
        </section>
        <aside className="column" aria-label="A curve to drag">
          {page?.scene && <OnDots><Toy first={page.scene} /></OnDots>}
        </aside>
      </Page>
      <Dock />
    </>
  );
}

function Toy({ first }: { first: Scene }) {
  const [scene, setScene] = useState(first);
  const [settled, setSettled] = useState(first);
  return <SceneGraph scene={scene} says={statement(scene)} untouched={scene.c === first.c}
    onChange={setScene} onCommit={() => setSettled(scene)} onCancel={() => setScene(settled)} />;
}
