/** What each tool does. Buttons and spoken requests use the same functions. */
import { ApiError, type LessonSummary, type SessionView, api } from "./api";
import { UNIT, explore } from "./explore";
import { currentLearner } from "./learner";
import { lesson } from "./lesson";
import { type Coefficient, type Coeffs, describe, equationText } from "./maths";
import { note } from "./note";
import { Cannot, type Handlers, type Topic } from "./orchestrator";
import { pointAt } from "./point";
import { goTo } from "./route";
import { fill, showing, statement } from "./segment";
import { keepSign, matchCoefficient, minus, nameOf } from "./targets";
import { canSpeak, hush, speak } from "./voice";
import { wish } from "./wish";
import { endTitle, pretty, unitName, when } from "./words";

const LESSON_LENGTH_S = 600;
const LONGEST_MIN = 120;        // more than this is as good as no limit
const TOPICS: Record<Topic, string> = { factorisation: "Solving by factorising", discriminant: "Graphs and roots" };

const seconds = (minutes: number | null) => (minutes && minutes > 0 && minutes <= LONGEST_MIN ? minutes * 60 : null);

/** Wait for anything still being answered, so the action works on what is true now. */
async function openLesson(): Promise<SessionView> {
  await lesson.settled();
  const { view } = lesson.state;
  if (!view || view.status !== "active" || view.phase === "done") throw new Cannot("Open a lesson first, then ask for that.");
  return view;
}

const equation = () => lesson.state.view?.activity?.equation ?? "";

async function openGraph(position: "beside" | "below") {
  const view = await openLesson();
  const { curve, history } = lesson.state;
  if (!curve) throw new Cannot("This question has no curve to draw yet, because one of its numbers is unknown.");
  if (view.graph_locked) throw new Cannot("Make your prediction first. The graph opens after you check your answer.");
  if (!history.present.graph) await lesson.graphOpened();
  lesson.dispatch({ type: "openGraph", position, coeffs: curve });
}

/** Find the number the student means in their copy of the equation. */
async function findNumber(said: number | null, named: Coefficient | null): Promise<{ coeffs: Coeffs; found: Coefficient[] }> {
  if (!lesson.state.history.present.graph) await openGraph("beside");
  const coeffs = lesson.state.history.present.exploring!;
  const found = matchCoefficient(coeffs, said, named);
  if (found.length === 0) throw new Cannot(`There's no ${minus(Math.abs(said!))} in ${pretty(equationText(coeffs))}.`);
  return { coeffs, found };
}

const whichNumber = (said: number | null, coeffs: Coeffs, found: Coefficient[]) => ({
  ask: said === null ? "Which number?" : `Which ${Math.abs(said)}?`,
  options: found.map((name) => ({ label: nameOf(coeffs, name), args: { coefficient: name } })),
});

const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const unfinished = (lessons: LessonSummary[]) => lessons.filter((l) => l.status !== "ended");

/** On through the topic: the next skill, or the same one again if it didn't go well. */
async function nextStep() {
  const before = lesson.state.view?.unit;
  let again;
  try {
    again = await lesson.carryOn(currentLearner());
  } catch (error) {
    if (error instanceof ApiError && error.status === 409) return { says: error.message };
    throw error;
  }
  const { session_id, unit } = lesson.state.view!;
  goTo(`/session/${session_id}`);
  const name = unitName(unit).toLowerCase();
  return { says: unit === before ? `Let's go over ${name} again.` : again ? `Let's go over ${name} once more.` : `Next: ${name}.`, gives: equation() };
}

export const handlers: Handlers = {
  async resume_session({ when: asked }) {
    const lessons = unfinished(await api.lessons(currentLearner()));
    const latest = lessons[0];
    if (!latest && asked === "latest") return nextStep();
    if (!latest) throw new Cannot("You have no unfinished lesson to go back to.");
    const chosen = asked === "latest" ? latest : lessons.find((l) => when(l.updated_at) === "yesterday");
    if (!chosen) {
      return {
        ask: "You have no unfinished lesson from yesterday. Open your most recent one?",
        options: [{ label: `${unitName(latest.unit)}, last opened ${when(latest.updated_at)}`, args: { when: "latest" } }],
      };
    }
    await lesson.open(chosen.session_id);
    goTo(`/session/${chosen.session_id}`);
    return { says: `Opened your ${unitName(chosen.unit).toLowerCase()} lesson from ${when(chosen.updated_at)}.`, gives: equation() };
  },

  async start_lesson(said) {
    const { topic, minutes, exam } = wish.add(said);
    if (!topic || (exam && minutes === null)) {
      const says = await wish.ask();       // for what is missing
      goTo("/quadratics");
      return { says };
    }
    const budget_s = seconds(minutes);
    await lesson.start({ learner_id: currentLearner(), goal: "quick_revision", path: topic, budget_s });
    wish.forget();
    goTo(`/session/${lesson.state.view!.session_id}`);
    return { says: `${TOPICS[topic]}${budget_s ? `, ${minutes} minute${minutes === 1 ? "" : "s"}` : ""}.`, gives: equation() };
  },

  async set_time({ minutes }) {
    await openLesson();
    const left = seconds(minutes);
    await lesson.setTime(left);
    return { says: left ? `You have ${minutes} minute${minutes === 1 ? "" : "s"} from now.` : "There's no time limit now." };
  },

  async check_work() {
    const { phase } = await openLesson();
    if (phase === "recap" || !lesson.check) throw new Cannot("This question is finished.");
    return { says: await lesson.check() };
  },

  async open_unit({ unit }) {
    await lesson.start({ learner_id: currentLearner(), goal: "quick_revision", unit, budget_s: LESSON_LENGTH_S });
    goTo(`/session/${lesson.state.view!.session_id}`);
    return { says: `Started ${unitName(unit).toLowerCase()}.`, gives: equation() };
  },

  async next_activity() {
    await lesson.settled();
    const { view } = lesson.state;
    if (view?.goal === "learn" && view.phase === "done") return nextStep();
    if (view?.outcome !== "achieved") await openLesson();
    await lesson.act("next");
    const after = lesson.state.view!;
    if (after.goal === "learn" && after.phase === "done") return nextStep();
    return { says: after.phase === "done" ? `${endTitle(after)}.` : "Here's the next question.", gives: equation() };
  },

  async pause_session() {
    hush();
    await openLesson();
    await lesson.act("pause");
    return { says: "Paused. Your work is saved." };
  },

  async navigate_back() {
    await lesson.flush();
    goTo("/");
    return { says: "" };
  },

  async request_hint() {
    const { phase } = await openLesson();
    if (phase === "recap") throw new Cannot("This question is finished, and the full solution is on screen.");
    await lesson.hint();
    return { says: "Here's a hint." };
  },

  async show_solution() {
    if ((await openLesson()).phase === "recap") return { says: "The solution is already on screen." };
    await lesson.solution();
    return { says: "Here's how it works." };
  },

  async explain_unit({ unit }) {
    const view = await openLesson();
    const { history, selection } = lesson.state;
    const current = view.activity!.unit;
    let target = unit ?? (selection === "graph" && history.present.graph ? "graph_roots" : selection ? current : null);
    if (!target && history.present.graph && current !== "graph_roots") {
      return {
        ask: "What should I explain?",
        options: [{ label: "This question", args: { unit: current } }, { label: "The graph", args: { unit: "graph_roots" } }],
      };
    }
    target ??= current;
    await lesson.explanationOpened();
    lesson.dispatch({ type: "explain", unit: target });
    return { says: `Here's an explanation of ${unitName(target).toLowerCase()}.` };
  },

  async show_graph({ position }) {
    const alone = lesson.state.view?.attempt?.assisted === false;
    await openGraph(position);
    const { view, history } = lesson.state;
    const cost = alone && view!.attempt!.assisted ? "This question now counts as done with help." : undefined;
    return { says: `Here's the graph. ${describe(history.present.exploring!)}`, cost, gives: "graph" };
  },

  async make_adjustable({ coefficient, value }) {
    await openLesson();
    const { coeffs, found } = await findNumber(value, coefficient);
    if (found.length > 1) return whichNumber(value, coeffs, found);
    lesson.dispatch({ type: "makeAdjustable", coefficient: found[0]! });
    return { says: `You can now change ${nameOf(coeffs, found[0]!)}.` };
  },

  async set_coefficient({ coefficient, from_value, value }) {
    await openLesson();
    const { coeffs, found } = await findNumber(from_value, coefficient);
    if (found.length > 1) return whichNumber(from_value, coeffs, found);
    const name = found[0]!;
    const to = keepSign(coeffs[name], coefficient && from_value === null ? null : from_value, value);
    const { min, max } = lesson.state.history.controls[name];
    if (name === "a" && to === 0) throw new Cannot("The number in front of x² can't be 0, or it stops being a quadratic.");
    if (to < min || to > max) throw new Cannot(`${sentence(nameOf(coeffs, name))}, can go from ${minus(min)} to ${minus(max)} here.`);
    lesson.dispatch({ type: "setCoefficient", coefficient: name, value: to });
    return { says: `Now it's ${pretty(equationText(lesson.state.history.present.exploring!))}. ${describe(lesson.state.history.present.exploring!)}` };
  },

  async write_on_page({ lines, stays }) {
    note.write(lines, stays);
    return { says: "It's on your page." };
  },

  async point_at({ target, line }) {
    const { view, history } = lesson.state;
    if (!view) throw new Cannot("Open a lesson first, then ask for that.");
    if ((target === "roots" || target === "turning_point") && !history.present.graph) throw new Cannot("The graph isn't open.");
    // Circling a line that hasn't been checked would say something about it.
    if (target === "line" && (view.attempt?.evaluation?.lines[(line ?? 0) - 1]?.text === undefined)) throw new Cannot("I can only point at a line once it has been checked.");
    if (!pointAt(target, line)) throw new Cannot(target === "roots" ? "The curve doesn't meet the axis, so there are no roots to point at." : "I can't see that on the page.");
    return { says: "" };
  },

  async hide_component({ target }) {
    const written = note.showing(lesson.state.view?.attempt?.id ?? null).length > 0;
    if (target === "note" || (!target && written)) {
      if (!written) throw new Cannot("There's no note to take away.");
      note.write([], true);
      return { says: "" };
    }
    await openLesson();
    const { graph, explanation } = lesson.state.history.present;
    const showing = [graph && "graph", explanation && "explanation"].filter(Boolean) as ("graph" | "explanation")[];
    if (!target && showing.length > 1) {
      return { ask: "Close which one?", options: [{ label: "The graph", args: { target: "graph" } }, { label: "The explanation", args: { target: "explanation" } }] };
    }
    const chosen = target ?? showing[0];
    if (!chosen || !showing.includes(chosen)) throw new Cannot(chosen ? `The ${chosen} isn't open.` : "There's nothing open to close.");
    lesson.dispatch({ type: "hide", target: chosen });
    return { says: `Closed the ${chosen}.` };
  },

  async undo() {
    const exploring = explore.now.state;
    if (exploring) {
      if (exploring.history.length === 0) throw new Cannot("There's nothing to undo.");
      explore.undo();
      return { says: "Undone." };
    }
    await openLesson();
    if (lesson.state.history.past.length === 0) throw new Cannot("There's nothing to undo.");
    lesson.dispatch({ type: "undo" });
    return { says: "Undone." };
  },

  async redo() {
    await openLesson();
    if (lesson.state.history.future.length === 0) throw new Cannot("There's nothing to redo.");
    lesson.dispatch({ type: "redo" });
    return { says: "Redone." };
  },

  async read_aloud({ target }) {
    const idea = explore.now.state;
    if (idea) {
      if (!canSpeak()) throw new Cannot("This browser can't read aloud.");
      const { explanation, question } = showing(idea);
      speak(target === "graph" ? statement(idea.scene) : [...explanation, question.text].map((text) => fill(text, idea.scene)).join(" "));
      return { says: "" };
    }
    const view = await openLesson();
    if (!canSpeak()) throw new Cannot("This browser can't read aloud.");
    const { exploring, explanation } = lesson.state.history.present;
    const chosen = target ?? lesson.state.selection ?? "question";
    if (chosen === "graph" && !exploring) throw new Cannot("The graph isn't open.");
    if (chosen === "explanation" && !explanation) throw new Cannot("The explanation isn't open.");
    if (chosen === "hint" && view.attempt!.hints.length === 0) throw new Cannot("There's no hint on screen yet.");
    speak(chosen === "graph" ? describe(exploring!)
      : chosen === "explanation" ? (await api.unit(explanation!)).explanation
        : chosen === "hint" ? view.attempt!.hints.at(-1)! : view.activity!.accessible_prompt);
    return { says: "" };
  },

  async stop_speaking() {
    hush();
    return { says: "" };
  },

  async explore({ request, strategy }) {
    if (!explore.now.state) {
      await explore.open();
      if (!explore.now.state) throw new Cannot(explore.now.problem ?? "That can't be opened right now.");
      goTo(`/explore/${UNIT}`);
    }
    const reply = await explore.ask(request, strategy);
    if (!reply) return { says: "" };
    if (reply.choose) {
      return { ask: "Let's use a sport instead. Which one?", options: reply.choose.map(({ label, request: ask }) => ({ label, args: { request: ask } })) };
    }
    return { says: reply.note ?? "Here's another way to see it." };
  },
};
