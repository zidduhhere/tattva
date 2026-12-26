/** Joins the command bar and the buttons to the handlers. */
import { useSyncExternalStore } from "react";
import { type PlanContext, api } from "./api";
import { UNIT, explore } from "./explore";
import { handlers } from "./handlers";
import { lesson } from "./lesson";
import { type Args, Commander, EXAMPLES, QUIET, type Report, type ToolName } from "./orchestrator";
import { canSpeak, speak } from "./voice";

const ANYWHERE: ToolName[] = ["resume_session", "open_unit", "navigate_back", "stop_speaking"];
const STARTING: ToolName[] = [...ANYWHERE, "start_lesson", "explore"];
const ELSEWHERE = ["explore"];       // makes no sense inside a lesson

const EXPLORING: ToolName[] = [...ANYWHERE, "explore", "undo", "read_aloud"];

function context(): PlanContext {
  if (explore.now.state) {
    return {
      attempt_id: null, unit: UNIT, phase: "exploring", selection: null, available_tools: EXPLORING,
      components: [{ id: "graph", type: "graph" }, { id: "explanation", type: "explanation" }],
    };
  }
  const { view, history, selection } = lesson.state;
  const { graph, explanation } = history.present;
  const components = view ? ["question", graph && "graph", explanation && "explanation"].filter(Boolean) as string[] : [];
  const component = (name: string) => ({ id: name, type: name });
  return {
    attempt_id: view?.attempt?.id ?? null, unit: view?.activity?.unit ?? null, phase: view?.phase ?? null,
    selection: selection && component(selection), components: components.map(component),
    available_tools: view && view.phase !== "done" ? Object.keys(handlers).filter((name) => !ELSEWHERE.includes(name))
      : view ? [...STARTING, "next_activity"] : STARTING,
  };
}

const STARTERS = ["Carry on", "I have an exam tomorrow", "Practise solving by factorising"];

let report = QUIET;
const listeners = new Set<() => void>();
const show = (next: Report) => {
  report = next;
  listeners.forEach((listener) => listener());
};

export const command = new Commander(
  (text) => api.plan(text, context()), handlers, () => lesson.state.view?.attempt?.id ?? null, show,
  () => (explore.now.state ? ["Why does that happen?", "Explain this using cricket", "Show me another example"] : lesson.state.view ? EXAMPLES : STARTERS));
/** Tell the student something that did not come from a request. */
export const announce = (message: string) => show({ ...QUIET, message });

/** A spoken request is answered aloud as well as on screen, unless the student is talking again. */
export async function hear(text: string, talking: () => boolean) {
  await command.ask(text);
  if (report.heard !== text || report.examples || talking() || !canSpeak()) return;     // `examples`: it wasn't understood
  const answer = [report.message, report.question?.text].filter(Boolean).join(" ");
  if (answer) speak(answer);
}

export const press = <T extends ToolName>(tool: T, args: Args[T]) => void command.press(tool, args);
export const useReport = () => useSyncExternalStore(
  (listener) => { listeners.add(listener); return () => listeners.delete(listener); }, () => report);
