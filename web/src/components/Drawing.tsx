/** The hand-drawn picture for each topic. Each one moves the way its mathematics does. */
import { type ReactNode, useEffect, useRef, useState } from "react";

export type Topic = "quadratics" | "geometry" | "fractions" | "linear" | "probability" | "statistics";
const SWING_MS = 2600;

const still = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Runs from 0 to 1 while playing. It always finishes the move it is in, so nothing jumps. */
function useSwing(playing: boolean): number {
  const [at, setAt] = useState(0);
  const wanted = useRef(playing);
  const frame = useRef(0);
  wanted.current = playing;
  useEffect(() => {
    if (!playing || frame.current || still()) return;
    let start = 0;
    const next = (now: number) => {
      start ||= now;
      let part = (now - start) / SWING_MS;
      if (part >= 1) {
        if (!wanted.current) { frame.current = 0; setAt(0); return; }
        start = now;
        part = 0;
      }
      setAt(part);
      frame.current = requestAnimationFrame(next);
    };
    frame.current = requestAnimationFrame(next);
  }, [playing]);
  useEffect(() => () => { cancelAnimationFrame(frame.current); frame.current = 0; }, []);
  return at;
}

const swing = (t: number) => Math.sin(Math.PI * t) ** 2;       // out and back, slow at both ends
const mix = (a: number, b: number, s: number) => a + (b - a) * s;
const f = (n: number) => n.toFixed(1);

/** The curve rises until its two roots meet, then comes back. */
function Quadratics({ t }: { t: number }) {
  const lift = mix(0, 1.18, swing(t));                          // y = x² − 1 + lift
  const x = (n: number) => 120 + n * 52, y = (n: number) => 146 - n * 59;
  const points = Array.from({ length: 41 }, (_, i) => -1.62 + (i / 40) * 3.24).map((n) => `${f(x(n))} ${f(y(n * n - 1 + lift))}`);
  const root = Math.sqrt(Math.max(0, 1 - lift));
  return (
    <>
      <path pathLength={1} d="M8 146.5C80 145.6 160 146.8 231 146m-10-7l10 7l-10 7" />
      <path pathLength={1} d="M120.6 221C119.8 150 120.4 80 120 13m-7 10l7-10l7 10" />
      <path pathLength={1} className="blue" d={`M${points.join("L")}`} />
      <g className="late">{lift < 1 && [-root, root].map((n, i) => <circle key={i} className="blue open" cx={x(n)} cy={146} r={8} />)}</g>
    </>
  );
}

/** The top corner moves: the triangle and its angle change together, and the smaller one keeps the same shape. */
function Geometry({ t }: { t: number }) {
  const s = Math.sin(2 * Math.PI * t);
  const top = [112 + s * 34, 44 + Math.abs(s) * 8] as const;
  const [left, right] = [[8, 202], [198, 199]] as const;
  const angle = Math.atan2(left[1] - top[1], top[0] - left[0]);
  const small = (p: readonly [number, number]) => `${f(116 + (p[0] - 8) * 0.69)} ${f(180 - (201 - p[1]) * 0.58)}`;
  return (
    <>
      <path pathLength={1} d={`M${left.join(" ")}L${f(top[0])} ${f(top[1])}L${right.join(" ")}Z`} />
      <path pathLength={1} className="blue" d={`M56 201.4A48 48 0 0 0 ${f(8 + 48 * Math.cos(angle))} ${f(202 - 48 * Math.sin(angle))}`} />
      <path pathLength={1} className="paper" d={`M${small(left)}L${small(top)}L${small(right)}Z`} />
    </>
  );
}

/** More slices are shaded, one at a time, up to the whole. */
function Fractions({ t }: { t: number }) {
  const shaded = Math.round(mix(3, 8, swing(t)));
  const at = (slice: number, r = 88) => {
    const turn = (slice / 8) * 2 * Math.PI - Math.PI / 2;
    return `${f(120 + r * Math.cos(turn))} ${f(124 + r * Math.sin(turn))}`;
  };
  return (
    <>
      <g className="late">{Array.from({ length: shaded }, (_, i) => <path key={i} className="shade" d={`M120 124L${at(i)}A88 88 0 0 1 ${at(i + 1)}Z`} />)}</g>
      <circle pathLength={1} cx={120} cy={124} r={88} />
      {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => <path pathLength={1} key={i} d={`M120 124L${at(i)}`} />)}
    </>
  );
}

/** The line turns about the point where it meets the axis. */
function Linear({ t }: { t: number }) {
  const slope = mix(0.58, -0.35, swing(t));
  const y = (x: number) => 144 - slope * (x - 78);
  return (
    <>
      <path pathLength={1} d="M8 144.5C80 143.8 160 144.8 240 144m-10-7l10 7l-10 7" />
      <path pathLength={1} d="M120.5 206C119.8 150 120.4 80 120 22m-7 10l7-10l7 10" />
      <path pathLength={1} className="blue" d={`M10 ${f(y(10))}L230 ${f(y(230))}`} />
      <circle className="blue full late" cx={78} cy={144} r={6} />
      <circle className="blue full late" cx={168} cy={y(168)} r={6} />
    </>
  );
}

const PIPS: [number, number][][] = [[], [[0, 0]], [[-1, -1], [1, 1]], [[-1, -1], [0, 0], [1, 1]], [[-1, -1], [1, -1], [-1, 1], [1, 1]],
  [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]], [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]]];

/** Two dice hop and land on new numbers. */
function Probability({ t }: { t: number }) {
  const roll = Math.floor(t * 9);
  const die = (x: number, y: number, tilt: number, faces: [number, number, number], late: number) => {
    const own = Math.min(1, Math.max(0, t * 1.25 - late));
    const hop = Math.abs(Math.sin(own * 2 * Math.PI)) * (1 - own) * 46;
    const show = (face: number, by: number) => PIPS[(own > 0 && own < 1 ? (face + roll * by) % 6 + 1 : face)]!;
    const turn = own > 0 && own < 1 ? Math.sin(own * 4 * Math.PI) * (1 - own) * 26 : 0;
    return (
      <g transform={`translate(${x} ${f(y - hop)}) rotate(${f(tilt + turn)})`}>
        <path pathLength={1} className="paper" d="M-46-22Q-46-28-40-29L4-45Q9-46 14-44L44-31Q49-29 48-23L45 26Q45 31 40 34L16 50Q11 53 5 52L-38 42Q-44 41-44 35Z" />
        <path pathLength={1} d="M-45-26L10-14Q14-13 18-16L47-28M12-13L11 51" />
        <g className="late">{show(faces[0], 1).map(([px, py], i) => <ellipse key={`f${i}`} className="pip" cx={-17 + px * 14} cy={16 + py * 14 + px * 3} rx={4.6} ry={5} />)}
        {show(faces[1], 5).map(([px, py], i) => <ellipse key={`t${i}`} className="pip" cx={3 + px * 17 - py * 9} cy={-29.5 + py * 6 + px * 1} rx={4.8} ry={3} />)}
        {show(faces[2], 2).map(([px, py], i) => <ellipse key={`s${i}`} className="pip" cx={30 + px * 8} cy={9 + py * 15 - px * 6} rx={3} ry={4.8} />)}</g>
      </g>
    );
  };
  return <>{die(172, 86, 11, [2, 4, 3], 0.18)}{die(74, 152, -2, [4, 1, 2], 0)}</>;
}

/** The bars trade heights, as if new results were coming in. */
function Statistics({ t }: { t: number }) {
  const s = swing(t);
  const heights = [[62, 118], [100, 74], [62, 136], [136, 48]] as const;
  return (
    <>
      {heights.map(([from, to], i) => {
        const height = mix(from, to, s), x = 18 + i * 59;
        return (
          <g key={i}>
            <rect className="shade late" x={x} y={190 - height} width={42} height={height} />
            <path pathLength={1} d={`M${x} 190L${x + 0.6} ${f(193 - height)}Q${x + 0.6} ${f(190 - height)} ${x + 4} ${f(190 - height)}H${x + 39}Q${x + 42} ${f(190 - height)} ${x + 42} ${f(193 - height)}V190`} />
          </g>
        );
      })}
      <path pathLength={1} d="M6 190.5C90 189.6 170 191 252 190" />
    </>
  );
}

const DRAWINGS: Record<Topic, (props: { t: number }) => ReactNode> = {
  quadratics: Quadratics, geometry: Geometry, fractions: Fractions, linear: Linear, probability: Probability, statistics: Statistics,
};

export function Drawing({ topic, playing }: { topic: Topic; playing: boolean }) {
  const t = useSwing(playing);
  const Picture = DRAWINGS[topic];
  return (
    <svg className="drawing" viewBox="-4 0 262 232" aria-hidden="true" data-moving={t > 0}>
      <defs>
        <pattern id={`hatch-${topic}`} width="9" height="9" patternUnits="userSpaceOnUse" patternTransform="rotate(38)">
          <path d="M4.5 -1V10" stroke="#1f27e0" strokeWidth="1.7" />
        </pattern>
      </defs>
      <g style={{ "--hatch": `url(#hatch-${topic})` } as React.CSSProperties}><Picture t={t} /></g>
    </svg>
  );
}
