import { useSyncExternalStore } from "react";
import type { Tool } from "./ink";

// A finger should scroll the page until the student picks up the pen.
let tool: Tool = typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches ? "none" : "pen";
const listeners = new Set<() => void>();

export function pickUp(next: Tool) {
  tool = next === tool ? "none" : next;        // pressing the tool in hand puts it down
  listeners.forEach((listener) => listener());
}
export const useTool = () => useSyncExternalStore(
  (listener) => { listeners.add(listener); return () => listeners.delete(listener); }, () => tool);
