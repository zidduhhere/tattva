import { type KeyboardEvent, type PointerEvent, type ReactNode, type RefObject, useEffect, useRef } from "react";

type Props<T> = {
  svg: RefObject<SVGSVGElement | null>;
  name: string;
  says: string;
  value: number;
  x: number; y: number;             // position in the drawing
  unitX: number; unitY: number;     // drawing units for one graph unit
  sideways?: boolean; upright?: boolean; root?: boolean;
  from: T;                          // what the drag starts from
  move: (from: T, dx: number, dy: number) => void;
  onStart: () => void;
  onEnd: (keep: boolean) => void;
  children?: ReactNode;
};

/** Something in the graph that can be dragged, or moved with the arrow keys. */
export function Handle<T>(props: Props<T>) {
  const { svg, name, says, value, x, y, unitX, unitY, sideways, upright, root, from, move, onStart, onEnd, children } = props;
  // Every move is worked out from where the drag began, so rounding never builds up, and
  // the page can shift (words under the graph change length) without the curve slipping.
  const element = useRef<SVGGElement>(null);
  const start = useRef<{ x: number; y: number; from: T; pointer: number; toDrawing: DOMMatrix } | null>(null);

  const point = (event: PointerEvent, toDrawing: DOMMatrix) => {
    const at = new DOMPoint(event.clientX, event.clientY).matrixTransform(toDrawing);
    return { x: at.x / unitX, y: -at.y / unitY };
  };
  const down = (event: PointerEvent<SVGGElement>) => {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const toDrawing = svg.current!.getScreenCTM()!.inverse();
    start.current = { ...point(event, toDrawing), from, pointer: event.pointerId, toDrawing };
    onStart();
  };
  const drag = (event: PointerEvent) => {
    if (start.current?.pointer !== event.pointerId) return;
    const at = point(event, start.current.toDrawing);
    move(start.current.from, at.x - start.current.x, at.y - start.current.y);
  };
  const finish = (keep: boolean) => {
    if (!start.current) return;
    start.current = null;
    onEnd(keep);
  };
  const finishLatest = useRef(finish);
  finishLatest.current = finish;

  // Chrome ignores touch-action inside an SVG, so a drag would scroll the page. React's own
  // touch listeners cannot prevent that, so this one is added by hand.
  useEffect(() => {
    const handle = element.current!;
    const holdPage = (event: TouchEvent) => event.preventDefault();
    handle.addEventListener("touchstart", holdPage, { passive: false });
    return () => handle.removeEventListener("touchstart", holdPage);
  }, []);

  useEffect(() => {
    const escape = (event: globalThis.KeyboardEvent) => { if (event.key === "Escape") finishLatest.current(false); };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, []);

  const key = (event: KeyboardEvent) => {
    const steps: Record<string, [number, number]> = {
      ...(sideways && { ArrowLeft: [-1, 0], ArrowRight: [1, 0] }),
      ...(upright && { ArrowUp: [0, 1], ArrowDown: [0, -1] }),
    };
    const by = steps[event.key];
    if (!by || start.current) return;
    event.preventDefault();
    onStart();
    move(from, ...by);
    onEnd(true);
  };

  return (
    <g ref={element} className={root ? "handle handle-root" : "handle"} role="slider" tabIndex={0} aria-label={name}
      aria-valuenow={value} aria-valuetext={says} aria-orientation={sideways && !upright ? "horizontal" : "vertical"}
      onPointerDown={down} onPointerMove={drag} onPointerUp={() => finish(true)} onPointerCancel={() => finish(false)}
      onKeyDown={key}>
      {children}
      <circle className="handle-reach" cx={x} cy={y} r={26} />
      <circle className="handle-dot" cx={x} cy={y} r={root ? 9 : 11} />
    </g>
  );
}
