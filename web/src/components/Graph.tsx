import { useEffect, useMemo, useRef, useState } from "react";
import { type Frame, HEIGHT, WIDTH, onDots, ticks } from "../frame";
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
  frame?: Frame;                   // fixed, for a scene; otherwise it is worked out from the curve
  says?: string;
  dots?: boolean;
  lineName?: string;
  lineRange?: { min: number; max: number };
  ball?: { lands: number };        // the curve is height against time, and stops when the ball lands
  note?: string | null;            // written beside the thing that can be dragged
  onLine?: (line: number) => void;
  onChange: (coeffs: Coeffs) => void;
  onCommit: () => void;
  onCancel: () => void;
};

/** Shows the turning point, the roots and enough of the curve to see its shape. */
function fit(q: Coeffs): Frame {
  const turn = vertex(q);
  const reach = Math.max(5, Math.abs(turn.y) * 0.8);
  return onDots([turn.x - 1, turn.x + 1, ...realRoots(q)], [turn.y, q.a > 0 ? Math.max(0, turn.y) + reach : Math.min(0, turn.y) - reach]);
}

const inside = (q: Coeffs, f: Frame) => {
  const turn = vertex(q);
  return turn.x > f.left && turn.x < f.right && turn.y > f.bottom && turn.y < f.top && realRoots(q).every((x) => x > f.left && x < f.right);
};

const minus = (n: number) => String(Math.round(n * 10) / 10).replace("-", "−");

export function Graph(props: Props) {
  const { coeffs, line = 0, drag, rootHandles, controls = DEFAULT_CONTROLS, lineName, lineRange, ball, dots = true, note } = props;
  const { onChange, onLine, onCommit, onCancel } = props;
  const says = props.says ?? describe(coeffs);
  const svg = useRef<SVGSVGElement>(null);
  const [fitted, setFitted] = useState(() => fit(coeffs));
  const view = props.frame ?? fitted;
  const dragging = useRef(false);

  // The window stays still during a drag, then moves only if something left it.
  useEffect(() => { if (!dragging.current && !inside(coeffs, fitted)) setFitted(fit(coeffs)); }, [coeffs, fitted]);

  const unitX = WIDTH / (view.right - view.left), unitY = HEIGHT / (view.top - view.bottom);
  const px = (x: number) => (x - view.left) * unitX;
  const py = (y: number) => (view.top - y) * unitY;

  const path = useMemo(() => {
    const points = [];
    const [from, to] = ball ? [0, ball.lands] : [view.left, view.right];
    for (let i = 0; i <= 200; i += 1) {
      const x = from + ((to - from) * i) / 200;
      const y = py(valueAt(coeffs, x));
      if (y > -4 && y < HEIGHT + 4) points.push(`${px(x).toFixed(1)},${y.toFixed(1)}`);
    }
    return points.length > 0 ? `M${points.join("L")}` : "";
  }, [coeffs, view, ball?.lands]);

  const roots = realRoots(coeffs, line);
  const wholeRoots = roots.every(Number.isInteger);
  const turn = vertex(coeffs);
  const shared = {
    svg, unitX, unitY,
    onStart: () => { dragging.current = true; },
    onEnd: (keep: boolean) => {
      dragging.current = false;
      if (keep) onCommit(); else onCancel();
      if (keep && !inside(coeffs, fitted)) setFitted(fit(coeffs));
    },
  };
  const sideways = drag === "free";
  const canMove = drag === "free" || drag === "vertical";
  const [x0, y0] = [px(0), py(0)];
  const labelled = dots && line === 0 ? roots : [];       // the roots carry their own, larger numbers

  return (
    <figure className="graph">
      <svg ref={svg} width={WIDTH} height={HEIGHT} viewBox={`0 0 ${WIDTH} ${HEIGHT}`} data-testid="graph" data-unit-x={unitX} data-unit-y={unitY}
        role="group" aria-label={`Graph of ${equationText(coeffs).replace(" = 0", "")}`}>
        <g className="axes" aria-hidden="true">
          <path d={`M12 ${y0}H${WIDTH - 12}m-11 -7l11 7l-11 7M${x0} ${HEIGHT - 12}V12m-7 11l7 -11l7 11`} />
          {ticks(view.left, view.right, unitX).filter((x) => px(x) > 20 && px(x) < WIDTH - 40).map((x) => (
            <g key={`x${x}`}><path data-tick="x" d={`M${px(x)} ${y0 - 4}v8`} />
              {!labelled.some((root) => Math.abs(root - x) * unitX < 30) && <text x={px(x)} y={y0 + 24} textAnchor="middle">{minus(x)}</text>}</g>
          ))}
          {ticks(view.bottom, view.top, unitY).filter((y) => py(y) > 40 && py(y) < HEIGHT - 20).map((y) => (
            <g key={`y${y}`}><path data-tick="y" d={`M${x0 - 4} ${py(y)}h8`} />
              <text x={x0 - 11} y={py(y) + 5} textAnchor="end">{minus(y)}</text></g>
          ))}
          <text className="axis-letter" x={WIDTH - 8} y={y0 + (ball ? 26 : -14)} textAnchor="end">{ball ? "seconds" : "x"}</text>
          <text className="axis-letter" x={x0 + 14} y={24}>{ball ? "metres" : "y"}</text>
        </g>
        {canMove ? (
          <Handle {...shared} name="Curve" says={says} value={coeffs.c} x={px(turn.x)} y={py(turn.y)}
            sideways={sideways} upright from={coeffs}
            move={(from: Coeffs, dx, dy) => onChange(moveCurve(from, sideways ? dx : 0, dy, controls))}>
            <path className="curve-grab" d={path} />
            <path className="curve" d={path} />
          </Handle>
        ) : <path className={drag === "line" ? "curve is-still" : "curve"} d={path} />}
        {drag === "line" ? (
          <Handle {...shared} name="Line" says={says} value={line} x={WIDTH - 60} y={py(line)} upright from={line}
            move={(from: number, _, dy) => onLine?.(Math.min(Math.max(Math.round(from + dy), lineRange!.min), lineRange!.max))}>
            <path className="curve-grab" d={`M12,${py(line)}H${WIDTH - 12}`} />
            <path className="curve" d={`M12,${py(line)}H${WIDTH - 12}`} />
          </Handle>
        ) : lineName && <path className="curve is-still" d={`M12,${py(line)}H${WIDTH - 12}`} />}
        {lineName && <text className="line-name" x={WIDTH - 92} y={py(line) - 12} textAnchor="end">{lineName.replace("-", "−")}</text>}
        {labelled.map((x, index) => {
          const outward = roots.length === 1 ? 18 : index === 0 ? -14 : 14;     // clear of the curve
          return <text key={`n${index}`} className="root-name" x={px(x) + outward} y={y0 + 34} textAnchor={outward < 0 ? "end" : "start"}>{minus(x)}</text>;
        })}
        {dots && roots.map((x, index) => rootHandles && wholeRoots ? (
          <Handle key={index} {...shared} name={`Root at ${minus(x)}`} says={`x = ${minus(x)}`} value={x} x={px(x)} y={y0}
            sideways from={coeffs} root
            move={(from: Coeffs, dx) => {
              const start = realRoots(from);
              const which = start.length === 1 ? (dx < 0 ? 0 : 1) : index as 0 | 1;
              onChange(moveRoot(from, which, (start[which] ?? start[0]!) + dx, controls));
            }} />
        ) : <circle key={index} className="root-dot" cx={px(x)} cy={py(line)} r={7} />)}
        {note && <Note text={note} {...notePlace()} />}
      </svg>
      <figcaption data-testid="graph-says" aria-live="polite">{says}</figcaption>
    </figure>
  );

  /** Beside the right arm of the curve, or above the line's handle. */
  function notePlace() {
    if (drag === "line") return { x: WIDTH - 66, y: py(line) - 16, toX: WIDTH - 150, toY: py(line) - 74 };
    const y = view.bottom + (view.top - view.bottom) * (coeffs.a > 0 ? 0.72 : 0.28);
    const arm = Math.max(...realRoots(coeffs, y), turn.x);
    const right = px(arm) + 170 < WIDTH + 40;
    const from = right ? px(arm) + 10 : px(Math.min(...realRoots(coeffs, y), turn.x)) - 10;
    return { x: from, y: py(y), toX: from + (right ? 76 : -76), toY: py(y) - 40 };
  }
}

/** A word in blue pen, with an arrow drawn from it. */
function Note({ text, x, y, toX, toY }: { text: string; x: number; y: number; toX: number; toY: number }) {
  const side = toX > x ? 1 : -1;
  return (
    <g className="note" data-testid="note">
      <path d={`M${toX} ${toY + 8}Q${x + side * 48} ${y + 4} ${x + side * 4} ${y}m${side * 15} -9l${-side * 15} 9l${side * 13} 9`} />
      <text x={toX - side * 6} y={toY - 4} textAnchor={side > 0 ? "start" : "end"}>{text}</text>
    </g>
  );
}
