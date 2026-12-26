import { type ReactNode, useEffect, useRef } from "react";
import { type Scene, type Segment, fill } from "../segment";
import { pretty } from "../words";
import { Hand, Title } from "./Hand";
import { SceneEquation } from "./Scene";

const MADE_BY = { L1: "Reviewed content", L2: "Built by code", L3: "Written by AI, numbers checked" };

type Props = { segment: Segment; scene: Scene; current: boolean; added: boolean; children?: ReactNode };

/** One explanation, written on the page. Its numbers follow the scene while it is the current one. */
export function SegmentText({ segment, scene, current, added, children }: Props) {
  const article = useRef<HTMLElement>(null);
  useEffect(() => { if (current && added) article.current?.scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }); }, [current, added]);
  const text = (words: string) => pretty(fill(words, scene));
  return (
    <article ref={article} className={current ? "segment column" : "segment column is-earlier"}>
      {segment.note && <p className="quiet">{segment.note}</p>}
      <h2 className="hand-title">{current ? <Title>{text(segment.question.text)}</Title> : text(segment.question.text)}</h2>
      {current && <SceneEquation scene={scene} />}
      {segment.explanation.map((paragraph, index) => <p key={index} className="hand">{current ? <Hand>{text(paragraph)}</Hand> : text(paragraph)}</p>)}
      <p className="made-by">{MADE_BY[segment.level]}</p>
      {children}
    </article>
  );
}
