/** Joins the command bar and the buttons to the handlers. */
import { useSyncExternalStore } from "react";
import { ApiError, type PlanContext, api } from "./api";
import { UNIT, explore } from "./explore";
import { handlers } from "./handlers";
import { lesson } from "./lesson";
import { type Args, Commander, EXAMPLES, QUIET, type Report, type ToolName } from "./orchestrator";
import { canSpeak, speak } from "./voice";
import { wish } from "./wish";

const ANYWHERE: ToolName[] = ["resume_session", "open_unit", "navigate_back", "stop_speaking"];
const STARTING: ToolName[] = [...ANYWHERE, "start_lesson", "explore"];
const ELSEWHERE = ["explore", "start_lesson"];       // tools that make no sense inside a lesson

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

const STARTERS = ["I have an exam tomorrow and 20 minutes", "Practise solving by factorising"];

let report = QUIET;
const listeners = new Set<() => void>();
const show = (next: Report) => {
  report = next;
  listeners.forEach((listener) => listener());
};

export const command = new Commander(
  (text) => api.plan(text, context()), handlers, () => lesson.state.view?.attempt?.id ?? null, show,
  () => (explore.now.state ? ["Why does that happen?", "Explain this using cricket", "Show me another example"] : lesson.state.view ? EXAMPLES : wish.now.page?.says ?? STARTERS));
/** Tell the student something that did not come from a request. */
export const announce = (message: string) => show({ ...QUIET, message });

const NOT_HEARD: Record<string, string> = {
  no_speech: "I didn't hear anything. Try again, a little closer to the microphone.",
  bad_audio: "That recording couldn't be read. Try again, or type it.",
  too_long: "That was over a minute. Try a shorter request.",
  speech_unavailable: "Speech isn't working right now, so please type instead.",
};

/** A spoken request is answered aloud as well as on screen. */
export async function hear(sound: Blob) {
  show({ ...QUIET, busy: true });
  let text: string;
  try {
    text = await api.transcribe(sound);
  } catch (error) {
    return announce(NOT_HEARD[(error as ApiError).message] ?? NOT_HEARD.speech_unavailable!);
  }
  if (!text) return announce(NOT_HEARD.no_speech!);
  await command.ask(text);
  const written = location.pathname === "/quadratics" ? wish.now.page?.title : "";       // the page asked something back
  const answer = [report.message, report.question?.text].filter(Boolean).join(" ") || written;
  if (answer && canSpeak()) speak(answer);
}

export const press = <T extends ToolName>(tool: T, args: Args[T]) => void command.press(tool, args);
export const useReport = () => useSyncExternalStore(
  (listener) => { listeners.add(listener); return () => listeners.delete(listener); }, () => report);
