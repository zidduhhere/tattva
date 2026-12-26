import { useNote } from "../note";
import { useRings } from "../point";
import { pretty } from "../words";
import { Hand } from "./Hand";

/** Tattva's note, in its own hand. */
export function Note({ attempt }: { attempt: string | null }) {
  const lines = useNote(attempt);
  if (lines.length === 0) return null;
  return <section className="tattva-note" aria-label="Tattva's note" key={lines.join()}>{lines.map((line, index) => <p key={index}><Hand>{pretty(line)}</Hand></p>)}</section>;
}

/** The circles Tattva draws while it talks about something. They aren't quite closed, like a real one. */
export function Rings() {
  const rings = useRings();
  if (rings.length === 0) return null;
  return (
    <svg className="rings" data-testid="rings" aria-hidden="true">
      {rings.map(({ x, y, rx, ry }, index) => <path key={index} pathLength={1}
        d={`M${x + rx * 0.8} ${y - ry * 0.68}C${x + rx * 0.2} ${y - ry * 1.25} ${x - rx * 1.1} ${y - ry * 1.05} ${x - rx} ${y + ry * 0.05}S${x + rx * 0.35} ${y + ry * 1.3} ${x + rx} ${y + ry * 0.2}S${x + rx * 0.5} ${y - ry} ${x - rx * 0.1} ${y - ry * 0.98}`} />)}
    </svg>
  );
}
