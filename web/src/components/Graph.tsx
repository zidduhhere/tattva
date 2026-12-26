import { useEffect, useMemo, useRef, useState } from "react";
import {
  type Coeffs, type Controls, DEFAULT_CONTROLS, describe, equationText, moveCurve, moveRoot, realRoots, valueAt, vertex,
} from "../maths";
import { Handle } from "./Handle";

type Props = {
  coeffs: Coeffs;
  line?: number;
  drag: "free" | "vertical" | "line" | "none";
  rootHandles: boolean;
  controls?: Controls;
  onChange: (coeffs: Coeffs) => void;
  onCommit: () => void;
  onCancel: () => void;
};

const [WIDTH, HEIGHT] = [560, 460];

type Window = { left: number; right: number; bottom: number; top: number };

/** A window that shows the turning point, the roots and both axes. */
function fit(q: Coeffs): Window {
  const turn = vertex(q);
  const xs = [0, turn.x, ...realRoots(q)];
  const left = Math.floor(Math.min(...xs)) - 3, right = Math.ceil(Math.max(...xs)) + 3;
  const reach = Math.max(6, Math.abs(turn.y) * 1.2);
  const [low, high] = q.a > 0 ? [Math.min(0, turn.y) - 4, Math.max(0, turn.y) + reach + 3]
    : [Math.min(0, turn.y) - reach - 3, Math.max(0, turn.y) + 4];
  return { left, right, bottom: Math.floor(low), top: Math.ceil(high) };
}

const inside = (q: Coeffs, w: Window) => {
  const turn = vertex(q);
  return turn.x > w.left + 1 && turn.x < w.right - 1 && turn.y > w.bottom + 1 && turn.y < w.top - 1
    && realRoots(q).every((x) => x > w.left + 0.5 && x < w.right - 0.5);
};

const step = (span: number) => [1, 2, 5, 10, 20, 50].find((size) => span / size <= 14) ?? 100;
const ticks = (from: number, to: number, size: number) => {
  const found = [];
  for (let n = Math.ceil(from / size) * size; n <= to; n += size) found.push(n);
  return found;
};

export function Graph({ coeffs, drag, rootHandles, controls = DEFAULT_CONTROLS, onChange, onCommit, onCancel }: Props) {
  const svg = useRef<SVGSVGElement>(null);
  const [view, setView] = useState(() => fit(coeffs));
  const dragging = useRef(false);

  // The window stays still during a drag, then moves only if something left it.
  useEffect(() => { if (!dragging.current && !inside(coeffs, view)) setView(fit(coeffs)); }, [coeffs, view]);

  const unitX = WIDTH / (view.right - view.left), unitY = HEIGHT / (view.top - view.bottom);
  const px = (x: number) => (x - view.left) * unitX;
  const py = (y: number) => (view.top - y) * unitY;

  const path = useMemo(() => {
    const points = [];
    for (let i = 0; i <= 160; i += 1) {
      const x = view.left + ((view.right - view.left) * i) / 160;
      points.push(`${px(x).toFixed(1)},${py(valueAt(coeffs, x)).toFixed(1)}`);
    }
    return `M${points.join("L")}`;
  }, [coeffs, view]);

  const roots = realRoots(coeffs);
  const wholeRoots = roots.every(Number.isInteger);
  const turn = vertex(coeffs);
  const shared = {
    svg, unitX, unitY,
    onStart: () => { dragging.current = true; },
    onEnd: (keep: boolean) => {
      dragging.current = false;
      if (keep) onCommit(); else onCancel();
      if (keep && !inside(coeffs, view)) setView(fit(coeffs));
    },
  };
  const sideways = drag === "free";
  const canMove = drag === "free" || drag === "vertical";
  const minus = (n: number) => String(n).replace("-", "−");

  return (
    <figure className="graph">
      <svg ref={svg} viewBox={`0 0 ${WIDTH} ${HEIGHT}`} data-testid="graph" data-unit-x={unitX} data-unit-y={unitY}
        role="group" aria-label={`Graph of ${equationText(coeffs).replace(" = 0", "")}`}>
        <g className="grid" aria-hidden="true">
          {ticks(view.left, view.right, step(view.right - view.left)).map((x) => (
            <g key={`x${x}`}><line x1={px(x)} x2={px(x)} y1={0} y2={HEIGHT} />
              {x !== 0 && px(x) > 14 && px(x) < WIDTH - 14 && <text x={px(x)} y={py(0) + 19} textAnchor="middle">{minus(x)}</text>}</g>
          ))}
          {ticks(view.bottom, view.top, step(view.top - view.bottom)).map((y) => (
            <g key={`y${y}`}><line y1={py(y)} y2={py(y)} x1={0} x2={WIDTH} />
              {y !== 0 && py(y) > 12 && py(y) < HEIGHT - 12 && <text x={px(0) - 7} y={py(y) + 5} textAnchor="end">{minus(y)}</text>}</g>
          ))}
          <line className="axis" x1={0} x2={WIDTH} y1={py(0)} y2={py(0)} />
          <line className="axis" y1={0} y2={HEIGHT} x1={px(0)} x2={px(0)} />
        </g>
        {canMove ? (
          <Handle {...shared} name="Curve" says={describe(coeffs)} value={coeffs.c} x={px(turn.x)} y={py(turn.y)}
            sideways={sideways} upright from={coeffs}
            move={(from: Coeffs, dx, dy) => onChange(moveCurve(from, sideways ? dx : 0, dy, controls))}>
            <path className="curve-grab" d={path} />
            <path className="curve" d={path} />
          </Handle>
        ) : <path className="curve" d={path} />}
        {roots.map((x, index) => rootHandles && wholeRoots ? (
          <Handle key={index} {...shared} name={`Root at ${minus(x)}`} says={`x = ${minus(x)}`} value={x} x={px(x)} y={py(0)}
            sideways from={coeffs} root
            move={(from: Coeffs, dx) => {
              const start = realRoots(from);
              const which = start.length === 1 ? (dx < 0 ? 0 : 1) : index as 0 | 1;
              onChange(moveRoot(from, which, (start[which] ?? start[0]!) + dx, controls));
            }} />
        ) : <circle key={index} className="root-dot" cx={px(x)} cy={py(0)} r={6} />)}
      </svg>
      <figcaption data-testid="graph-says" aria-live="polite">{describe(coeffs)}</figcaption>
    </figure>
  );
}
