import { useEffect, useState } from "react";
import { arrive } from "../arrive";
import { press } from "../commands";
import { Dock } from "../components/Dock";
import { Page } from "../components/Page";
import { TopBar } from "../components/TopBar";
import { Note } from "../components/Written";
import { MOST_STROKES, type Stroke } from "../ink";
import { hush } from "../voice";
import { useWish } from "../wish";

/** Before a lesson: a blank page. Tattva speaks, with a subtitle, and the student answers by talking or typing. */
export function Topic() {
  const { says, problem } = useWish();
  // This ink is only for now, so its undo lives here.
  const [{ past, ink, future }, setInk] = useState<{ past: Stroke[][]; ink: Stroke[]; future: Stroke[][] }>({ past: [], ink: [], future: [] });
  const change = (to: (ink: Stroke[]) => Stroke[]) => setInk((now) => ({ past: [...now.past, now.ink], ink: to(now.ink).slice(-MOST_STROKES), future: [] }));
  const back = () => setInk((now) => (now.past.length ? { past: now.past.slice(0, -1), ink: now.past.at(-1)!, future: [now.ink, ...now.future] } : now));
  const forward = () => setInk((now) => (now.future.length ? { past: [...now.past, now.ink], ink: now.future[0]!, future: now.future.slice(1) } : now));
  useEffect(() => { void arrive(); return hush; }, []);
  return (
    <>
      <TopBar title="Quadratic equations" undo={{ back: past.length > 0, forward: future.length > 0, onBack: back, onForward: forward }}
        more={[{ label: "Carry on", pick: () => press("resume_session", { when: "latest" }) }]} />
      <Page ink={ink} onDraw={(stroke) => change((before) => [...before, stroke])}
        onErase={(ids) => change((before) => before.filter(({ id }) => !ids.includes(id)))}>
        <Note attempt={null} />
      </Page>
      <Dock waiting={problem ?? says} />
    </>
  );
}
