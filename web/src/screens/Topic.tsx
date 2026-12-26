import { useEffect, useState } from "react";
import { command } from "../commands";
import { Dock } from "../components/Dock";
import { Hand, Title } from "../components/Hand";
import { OnDots, Page } from "../components/Page";
import { SceneGraph } from "../components/Scene";
import { TopBar } from "../components/TopBar";
import { MOST_STROKES, type Stroke } from "../ink";
import { type Scene, statement } from "../segment";
import { useWish, wish } from "../wish";

/** Before a lesson: Tattva asks what to work on, and the student answers by talking, typing or tapping a line. */
export function Topic() {
  const { page, problem } = useWish();
  // This ink is only for now, so its undo lives here.
  const [{ past, ink, future }, setInk] = useState<{ past: Stroke[][]; ink: Stroke[]; future: Stroke[][] }>({ past: [], ink: [], future: [] });
  const change = (to: (ink: Stroke[]) => Stroke[]) => setInk((now) => ({ past: [...now.past, now.ink], ink: to(now.ink).slice(-MOST_STROKES), future: [] }));
  const back = () => setInk((now) => (now.past.length ? { past: now.past.slice(0, -1), ink: now.past.at(-1)!, future: [now.ink, ...now.future] } : now));
  const forward = () => setInk((now) => (now.future.length ? { past: [...now.past, now.ink], ink: now.future[0]!, future: now.future.slice(1) } : now));
  useEffect(() => { void wish.write(); }, []);
  return (
    <>
      <TopBar title="Quadratic equations" undo={{ back: past.length > 0, forward: future.length > 0, onBack: back, onForward: forward }} />
      <Page ink={ink} onDraw={(stroke) => change((before) => [...before, stroke])}
        onErase={(ids) => change((before) => before.filter(({ id }) => !ids.includes(id)))}>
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
