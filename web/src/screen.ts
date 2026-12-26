/** What the harness is told about the page: the words on it and what was just said. Never the student's name.
    Their working is shared only by look.ts, after they have done something on the page. */
import type { PlanContext, Turn } from "./api";
import { UNIT, explore } from "./explore";
import { currentLearner } from "./learner";
import { lesson } from "./lesson";
import { describe, equationText } from "./maths";
import type { ToolName } from "./orchestrator";
import { note } from "./note";
import { fill, showing, statement } from "./segment";
import { wish } from "./wish";
import { endTitle, nudge, recapTitle } from "./words";

const LONGEST = 1000;
const REMEMBERED = 6;
const ANYWHERE: ToolName[] = ["resume_session", "open_unit", "navigate_back", "stop_speaking"];
const STARTING: ToolName[] = [...ANYWHERE, "start_lesson", "explore"];
const EXPLORING: ToolName[] = [...ANYWHERE, "explore", "undo", "read_aloud"];
const ELSEWHERE = ["explore"];       // makes no sense inside a lesson

const attempt = () => lesson.state.view?.attempt?.id ?? null;
let turns: (Turn & { about: string | null })[] = [];

/** Remember what was said, so "tell me more" makes sense. */
export function remember(student: string, tattva: string, talked: boolean) {
  turns = [...turns, { student: student.slice(0, LONGEST), tattva: tattva.slice(0, LONGEST), talked, about: attempt() }].slice(-REMEMBERED);
}

/** Talk about an earlier question is left out, because it could hold that question's answer. */
const recent = () => turns.filter(({ about }) => about === attempt()).map(({ about: _, ...turn }) => turn);

function shown(): string[] {
  const idea = explore.now.state;
  if (idea) {
    const { explanation, question } = showing(idea);
    return [statement(idea.scene), ...[...explanation, question.text].map((text) => fill(text, idea.scene))];
  }
  const { view, history } = lesson.state;
  const written = note.showing(attempt()).length > 0 ? `Your note: ${note.lines.join(" / ")}` : "";
  if (!view) return [wish.now.says, written];
  if (view.phase === "done") return [endTitle(view), written];
  const { exploring, graph } = history.present;
  return [
    `Question: ${view.activity?.accessible_prompt ?? ""}`,
    ...(view.attempt?.hints ?? []).map((hint) => `Hint: ${hint}`),
    // Only whether there is any: what it says is shared by look.ts alone.
    view.phase === "recap" || !lesson.begun ? "" : lesson.begun() ? "The student has written some working." : "The student has written no working yet.",
    view.phase === "reflection" ? `Marked: ${nudge(view)}` : view.phase === "recap" ? `Marked: ${recapTitle(view)}` : "",
    view.phase === "reflection" ? view.attempt?.probe ?? "" : "",
    view.solution ? `Solution: ${view.solution.steps.join(". ")}` : "",
    graph && exploring ? `Graph of ${equationText(exploring)}: ${describe(exploring)}` : "",
    written,
  ];
}

export function screen(tools: string[]): PlanContext {
  const { view, history, selection } = lesson.state;
  const exploring = explore.now.state !== null;
  const { graph, explanation } = history.present;
  const components = exploring ? ["graph", "explanation"] : view ? ["question", graph && "graph", explanation && "explanation"] : [];
  const component = (name: string) => ({ id: name, type: name });
  return {
    attempt_id: exploring ? null : attempt(), learner_id: currentLearner(),
    unit: exploring ? UNIT : view?.activity?.unit ?? null, phase: exploring ? "exploring" : view?.phase ?? null,
    selection: !exploring && selection ? component(selection) : null,
    components: components.filter((name): name is string => typeof name === "string").map(component),
    available_tools: exploring ? EXPLORING : !view ? (location.pathname === "/quadratics" ? [...STARTING, "write_on_page", "hide_component"] : STARTING) : view.phase === "done" ? [...STARTING, "next_activity"]
      : tools.filter((name) => !ELSEWHERE.includes(name)),
    shown: shown().filter(Boolean).map((text) => text.slice(0, LONGEST)).slice(0, 12),
    recent: recent(),
  };
}
