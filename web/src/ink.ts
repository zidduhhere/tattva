/** The student's own ink, in page units. */
import { getStroke } from "perfect-freehand";

export type Tool = "none" | "pen" | "highlighter" | "eraser";
export type Point = [x: number, y: number, pressure: number];
export type Stroke = { id: string; tool: "pen" | "highlighter"; points: Point[] };

export const MOST_STROKES = 600;
const CLOSEST = 1.5;            // points nearer than this add nothing you can see
const SIZE = { pen: 5, highlighter: 26 };

const round = (n: number, places: number) => Math.round(n * places) / places;

export function simplify(points: Point[]): Point[] {
  const kept: Point[] = [];
  points.forEach((point, index) => {
    const last = kept.at(-1);
    const end = index === points.length - 1;
    if (last && !end && Math.hypot(point[0] - last[0], point[1] - last[1]) < CLOSEST) return;
    kept.push([round(point[0], 10), round(point[1], 10), round(point[2], 100)]);
  });
  return kept;
}

/** The stroke as a filled shape. A real pen's pressure sets the width; a mouse gets a little from its speed. */
export function outline({ tool, points }: Stroke): string {
  const felt = points.some(([, , pressure]) => pressure !== 0.5 && pressure !== 0);
  const pen = tool === "pen";
  const edge = getStroke(points, {
    size: SIZE[tool], thinning: pen ? 0.45 : 0, smoothing: 0.6, streamline: pen ? 0.45 : 0.6, simulatePressure: pen && !felt,
  });
  if (edge.length === 0) return "";
  const at = (n: number) => n.toFixed(1);
  const [first, ...rest] = edge as [number, number][];
  // Curves through the midpoints, so the outline has no corners.
  const middle = rest.map(([x, y], i) => {
    const [nextX, nextY] = rest[i + 1] ?? first!;
    return `Q${at(x)},${at(y)} ${at((x + nextX) / 2)},${at((y + nextY) / 2)}`;
  });
  return `M${at(first![0])},${at(first![1])}${middle.join("")}Z`;
}

export function hits({ tool, points }: Stroke, x: number, y: number, radius: number): boolean {
  const reach = radius + SIZE[tool] / 2;
  return points.some(([ax, ay], index) => {
    const [bx, by] = points[index + 1] ?? [ax, ay];
    const length = (bx - ax) ** 2 + (by - ay) ** 2;
    const along = length === 0 ? 0 : Math.min(1, Math.max(0, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / length));
    return Math.hypot(x - ax - along * (bx - ax), y - ay - along * (by - ay)) <= reach;
  });
}

/** Read saved ink, leaving out anything that is not a stroke. */
export function readInk(saved: unknown): Stroke[] {
  if (!Array.isArray(saved)) return [];
  const point = (p: unknown) => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite);
  return saved.filter((s): s is Stroke => typeof s?.id === "string" && (s.tool === "pen" || s.tool === "highlighter")
    && Array.isArray(s.points) && s.points.length > 0 && s.points.every(point)).slice(0, MOST_STROKES);
}

const GAP = 24;
const NEAR = 72;                // about one line of handwriting

/** Where the student's working ends, so that whatever Tattva writes next goes below it. */
export function workBottom(ink: Stroke[], area: { top: number; height: number; right: number }): number {
  let bottom = area.top + area.height;
  for (const { points } of ink) {
    const ys = points.map((point) => point[1]);
    const top = Math.min(...ys);
    if (points[0]![0] < area.right && top >= area.top && top < bottom + NEAR) bottom = Math.max(bottom, Math.max(...ys) + GAP);
  }
  return bottom;
}
