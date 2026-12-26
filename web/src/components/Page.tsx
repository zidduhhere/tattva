import { type CSSProperties, type PointerEvent, type ReactNode, type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";
import { MOST_STROKES, type Point, type Stroke, hits, outline, simplify } from "../ink";
import { useTool } from "../tool";
import { Rings } from "./Written";

export const DOT = 24;                      // the page's dots, and the graph's grid
const [WIDE, NARROW] = [1440, 720];         // page units; a narrow page puts the graph below the working
const NARROW_BELOW = 900;                   // pixels
const LARGEST = 1.4;
const TAP = 4;                              // pixels a press may move and still be a tap
const ERASER = 12;

type Ink = { ink: Stroke[]; onDraw: (stroke: Stroke) => void; onErase: (ids: string[]) => void };
type Press = { id: number; x: number; y: number; points: Point[]; moved: boolean };

function useWindow() {
  const [size, setSize] = useState({ width: document.documentElement.clientWidth, height: window.innerHeight });
  useEffect(() => {
    const measure = () => setSize({ width: document.documentElement.clientWidth, height: window.innerHeight });
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, []);
  return size;
}

/** Drawing and rubbing out on one sheet: the handlers it needs, and its ink. */
function usePen(sheet: RefObject<HTMLDivElement | null>, scale: number, { ink, onDraw, onErase }: Ink) {
  const tool = useTool();
  const press = useRef<Press | null>(null);
  const [live, setLive] = useState<Stroke | null>(null);
  const [rubbed, setRubbed] = useState<string[]>([]);

  const drop = () => { press.current = null; setLive(null); setRubbed([]); };
  useEffect(() => {
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") drop(); };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, []);

  const at = (event: { clientX: number; clientY: number; pressure: number }): Point => {
    const box = sheet.current!.getBoundingClientRect();
    return [(event.clientX - box.left) / scale, (event.clientY - box.top) / scale, event.pressure || 0.5];
  };
  const under = (points: Point[]) => ink.filter((stroke) => points.some(([x, y]) => hits(stroke, x, y, ERASER))).map((stroke) => stroke.id);

  // Drawing draws and tapping taps: nothing is taken from what is under the pen until it has moved.
  const down = (event: PointerEvent) => {
    if (tool === "none" || event.button !== 0 || press.current || (event.target as Element).closest(".handle, select")) return;
    press.current = { id: event.pointerId, x: event.clientX, y: event.clientY, points: [at(event)], moved: false };
  };
  const move = (event: PointerEvent) => {
    const now = press.current;
    if (now?.id !== event.pointerId) return;
    const all = event.nativeEvent.getCoalescedEvents?.() ?? [];
    now.points.push(...(all.length > 0 ? all : [event.nativeEvent]).map(at));
    if (!now.moved) {
      if (Math.hypot(event.clientX - now.x, event.clientY - now.y) < TAP) return;
      now.moved = true;
      sheet.current!.setPointerCapture(event.pointerId);
      window.getSelection()?.removeAllRanges();
    }
    if (tool === "eraser") setRubbed(under(now.points));
    else setLive({ id: "live", tool: tool as Stroke["tool"], points: [...now.points] });
  };
  const up = (event: PointerEvent) => {
    const now = press.current;
    if (now?.id !== event.pointerId) return;
    drop();
    if (tool === "eraser") {
      const ids = under(now.points);
      if (ids.length > 0) onErase(ids);
    } else if (now.moved) onDraw({ id: crypto.randomUUID(), tool: tool as Stroke["tool"], points: simplify(now.points) });
    if (!now.moved) return;
    // The end of a stroke must not also press a button it happened to finish on.
    const ignore = (click: MouseEvent) => { click.stopPropagation(); click.preventDefault(); };
    window.addEventListener("click", ignore, { capture: true, once: true });
    setTimeout(() => window.removeEventListener("click", ignore, true), 0);
  };

  const drawn = (
    <svg className="ink" aria-hidden="true">
      {(live ? [...ink, live] : ink).map((stroke) => <path key={stroke.id} data-ink={stroke.tool} data-stroke={stroke === live ? undefined : stroke.id} d={outline(stroke)}
        className={rubbed.includes(stroke.id) ? `ink-${stroke.tool} is-rubbed` : `ink-${stroke.tool}`} />)}
    </svg>
  );
  const pen = { "data-tool": tool, onPointerDownCapture: down, onPointerMoveCapture: move, onPointerUpCapture: up, onPointerCancelCapture: drop };
  return { pen, drawn };
}

/** A page of buttons and links that can also be drawn on. Its ink is only for now: it isn't saved. */
export function PlainPage({ className = "", children }: { className?: string; children?: ReactNode }) {
  const sheet = useRef<HTMLDivElement>(null);
  const [ink, setInk] = useState<Stroke[]>([]);
  const { pen, drawn } = usePen(sheet, 1, {
    ink,
    onDraw: (stroke) => setInk((before) => [...before, stroke].slice(-MOST_STROKES)),
    onErase: (ids) => setInk((before) => before.filter(({ id }) => !ids.includes(id))),
  });
  return <div ref={sheet} className={`plain-page ${className}`} {...pen}>{children}{drawn}</div>;
}

/** One dotted page of fixed width, scaled to the window, so ink stays beside what it was written next to. */
export function Page({ ink, onDraw, onErase, children }: Ink & { children?: ReactNode }) {
  const room = useWindow();
  const sheet = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState(0);

  const width = room.width < NARROW_BELOW ? NARROW : WIDE;
  const scale = Math.min(room.width / width, LARGEST);

  const { pen, drawn } = usePen(sheet, scale, { ink, onDraw, onErase });

  useLayoutEffect(() => {
    const observer = new ResizeObserver(() => setHeight(sheet.current!.offsetHeight));
    observer.observe(sheet.current!);
    return () => observer.disconnect();
  }, []);

  return (
    <div className="sheet-room" style={{ height: height * scale }}>
      <div ref={sheet} className={width === NARROW ? "sheet is-narrow" : "sheet"} data-testid="page"
        style={{ width, minHeight: room.height / scale, transform: `scale(${scale})`, "--fit": scale } as CSSProperties}
        {...pen}>
        {children}
        {drawn}
        <Rings />
      </div>
    </div>
  );
}

/** Moves its content down to the next row of dots, so a graph's grid is the page's grid. */
export function OnDots({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [push, setPush] = useState(0);
  useLayoutEffect(() => {
    const element = box.current!;
    const settle = () => setPush((before) => (DOT - ((element.offsetTop - before) % DOT)) % DOT);
    settle();
    const observer = new ResizeObserver(settle);
    observer.observe(element.closest(".sheet")!);
    if (element.parentElement) observer.observe(element.parentElement);
    return () => observer.disconnect();
  }, []);
  return <div ref={box} style={{ marginTop: push }}>{children}</div>;
}
