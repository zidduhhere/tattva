/** Joins the command bar and the buttons to the handlers. */
import { useSyncExternalStore } from "react";
import { type PlanContext, api } from "./api";
import { handlers } from "./handlers";
import { lesson } from "./lesson";
import { type Args, Commander, QUIET, type Report, type ToolName } from "./orchestrator";

const ANYWHERE: ToolName[] = ["resume_session", "open_unit", "navigate_back", "stop_speaking"];

function context(): PlanContext {
  const { view, history, selection } = lesson.state;
  const { graph, explanation } = history.present;
  const components = view ? ["question", graph && "graph", explanation && "explanation"].filter(Boolean) as string[] : [];
  const component = (name: string) => ({ id: name, type: name });
  return {
    attempt_id: view?.attempt?.id ?? null, unit: view?.activity?.unit ?? null, phase: view?.phase ?? null,
    selection: selection && component(selection), components: components.map(component),
    available_tools: view ? Object.keys(handlers) : ANYWHERE,
  };
}

let report = QUIET;
const listeners = new Set<() => void>();
const show = (next: Report) => {
  report = next;
  listeners.forEach((listener) => listener());
};

export const command = new Commander(
  (text) => api.plan(text, context()), handlers, () => lesson.state.view?.attempt?.id ?? null, show);
export const press = <T extends ToolName>(tool: T, args: Args[T]) => void command.press(tool, args);
export const useReport = () => useSyncExternalStore(
  (listener) => { listeners.add(listener); return () => listeners.delete(listener); }, () => report);
