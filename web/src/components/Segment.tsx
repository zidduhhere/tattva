import { useEffect, useRef } from "react";
import { type Scene, type Segment, fill } from "../segment";
import { pretty } from "../words";

const MADE_BY = { L1: "Reviewed content", L2: "Built by code", L3: "Written by AI, numbers checked" };

type Props = { segment: Segment; scene: Scene; current: boolean; added: boolean; onAsk: (request: string) => void };

/** One explanation. Its numbers follow the scene while it is the current one. */
export function SegmentText({ segment, scene, current, added, onAsk }: Props) {
  const article = useRef<HTMLElement>(null);
  useEffect(() => { if (current && added) article.current?.scrollIntoView({ block: "nearest" }); }, [current, added]);
  const text = (words: string) => pretty(fill(words, scene));
  return (
    <article ref={article} className={current ? "segment" : "segment is-earlier"}>
      {segment.note && <p className="quiet">{segment.note}</p>}
      {segment.explanation.map((paragraph, index) => <p key={index}>{text(paragraph)}</p>)}
      <p className="segment-question">{text(segment.question.text)}</p>
      <p className="made-by">{MADE_BY[segment.level]}</p>
      {current && (
        <div className="actions">
          {segment.follow_ups.map(({ label, request }) => <button key={label} onClick={() => onAsk(request)}>{label}</button>)}
        </div>
      )}
    </article>
  );
}
