import { useEffect, useState } from "react";
import { type LessonSummary, api } from "../api";
import { announce } from "../commands";
import { Dock } from "../components/Dock";
import { Drawing, type Topic } from "../components/Drawing";
import { Title } from "../components/Hand";
import { Icon } from "../components/Icon";
import { Menu } from "../components/Menu";
import { PlainPage } from "../components/Page";
import { TopBar } from "../components/TopBar";
import { LEARNERS } from "../learner";
import { goTo } from "../route";
import { wish } from "../wish";
import { unitName, when } from "../words";

const TOPICS: [Topic, string][] = [
  ["quadratics", "Quadratic equations"], ["geometry", "Geometry"], ["fractions", "Fractions"],
  ["linear", "Linear equations"], ["probability", "Probability"], ["statistics", "Statistics"],
];
const DRAWN_MS = 2600;          // the title and pictures are drawn first
const TURN_MS = 2700;           // then each picture moves once, in turn
const ROUNDS = 3;

type Props = { learner: string; onLearner: (id: string) => void };

export function Home({ learner, onLearner }: Props) {
  const [turn, setTurn] = useState(-1);
  const [over, setOver] = useState<Topic | null>(null);
  const [unfinished, setUnfinished] = useState<LessonSummary | null>(null);

  useEffect(() => wish.forget(), []);
  useEffect(() => {
    let current = true;
    setUnfinished(null);
    api.lessons(learner).then((found) => { if (current) setUnfinished(found.find(({ status }) => status !== "ended") ?? null); }, () => {});
    return () => { current = false; };
  }, [learner]);

  useEffect(() => {
    let timer = window.setTimeout(function next() {
      setTurn((now) => now + 1);
      timer = window.setTimeout(next, TURN_MS);
    }, DRAWN_MS);
    return () => window.clearTimeout(timer);
  }, []);
  const moving = turn >= 0 && turn < TOPICS.length * ROUNDS ? TOPICS[turn % TOPICS.length]![0] : null;

  const chosen = learner.split("-")[0] as keyof typeof LEARNERS;
  return (
    <>
      <TopBar
        aside={<>
          <Menu label={`Studying as ${LEARNERS[chosen]}`} face={<><Icon name="person" /><Icon name="down" /></>}
            items={Object.entries(LEARNERS).map(([id, name]) => ({ label: name, pick: () => onLearner(id), note: id === chosen ? "Studying now" : undefined }))} />
          <span className="bar-gap" />
        </>} />
      <PlainPage className="home">
        <h1 className="hand-title"><Title under={1}>What shall we learn today?</Title></h1>
        <Menu label="Subject: Mathematics" face={<>Mathematics <Icon name="down" /></>}
          items={[{ label: "Mathematics", pick: () => {}, note: "The only subject so far" }]} />
        <ul className="topics">
          {TOPICS.map(([topic, name], index) => {
            const ready = topic === "quadratics";
            return (
              <li key={topic} style={{ "--turn": index } as React.CSSProperties}
                onPointerEnter={() => setOver(topic)} onPointerLeave={() => setOver(null)}>
                <button className="topic" onFocus={() => setOver(topic)} onBlur={() => setOver(null)}
                  onClick={() => (ready ? goTo("/quadratics") : announce(`${name} isn't ready yet. Quadratic equations is.`))}>
                  <Drawing topic={topic} playing={over ? over === topic : moving === topic} />
                  <span className={ready ? "topic-name is-chosen" : "topic-name"}><span>{name}</span></span>
                  {!ready && <small>Not ready yet</small>}
                </button>
                {ready && unfinished && (
                  <button className="link" onClick={() => goTo(`/session/${unfinished.session_id}`)}>
                    Carry on with {unitName(unfinished.unit).toLowerCase()} from {when(unfinished.updated_at)}</button>
                )}
              </li>
            );
          })}
        </ul>
      </PlainPage>
      <Dock />
    </>
  );
}
