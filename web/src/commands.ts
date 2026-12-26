/** Joins the command bar and the buttons to the handlers. */
import { useSyncExternalStore } from "react";
import { api } from "./api";
import { explore } from "./explore";
import { handlers } from "./handlers";
import { lesson } from "./lesson";
import { type Args, Commander, EXAMPLES, type PlanReply, QUIET, type Report, type ToolName } from "./orchestrator";
import { remember, screen } from "./screen";
import { canSpeak, speak } from "./voice";

const context = () => screen(Object.keys(handlers));

const STARTERS = ["Carry on", "I have an exam tomorrow", "Practise solving by factorising"];

let report = QUIET;
const listeners = new Set<() => void>();
const show = (next: Report) => {
  report = next;
  if (next.heard && !next.busy) remember(next.heard, [next.message, next.question?.text].filter(Boolean).join(" "), next.talked ?? false);
  listeners.forEach((listener) => listener());
};

export const command = new Commander(
  (text, done) => api.plan(text, { ...context(), done: done.map((step) => ({ ...step, result: step.result.slice(0, 600) })) }), handlers, () => lesson.state.view?.attempt?.id ?? null, show,
  () => (explore.now.state ? ["Why does that happen?", "Explain this using cricket", "Show me another example"] : lesson.state.view ? EXAMPLES : STARTERS),
  () => lesson.explanationOpened());
/** Tell the student something that did not come from a request. */
export const announce = (message: string) => show({ ...QUIET, message });

export type SpokenReply = PlanReply & { attempt_id: string | null };
/** Sent as the student starts talking, so that everything the answer needs is ready when they stop. */
export const onScreen = () => JSON.stringify({ screen: context() });

/** A spoken request is answered aloud as well as on screen, unless the student is talking again. */
export async function hear(text: string, reply: SpokenReply | null, talking: () => boolean) {
  await (reply ? command.answered(text, reply) : command.ask(text));
  if (report.heard !== text || report.examples || talking() || !canSpeak()) return;     // `examples`: it wasn't understood
  const answer = [report.message, report.question?.text].filter(Boolean).join(" ");
  if (answer) speak(answer);
}

export const press = <T extends ToolName>(tool: T, args: Args[T]) => void command.press(tool, args);
export const useReport = () => useSyncExternalStore(
  (listener) => { listeners.add(listener); return () => listeners.delete(listener); }, () => report);
