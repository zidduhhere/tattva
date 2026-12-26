/** Runs actions in order. Commands, buttons and answers to questions all come through here. */
import { ApiError } from "./api";
import type { Coefficient } from "./maths";
import type { Position } from "./workspace";
import { unitName } from "./words";

export type Args = {
  resume_session: { when: "latest" | "yesterday" };
  open_unit: { unit: string };
  start_lesson: { topic: Topic | null; minutes: number | null; exam: Exam | null };
  set_time: { minutes: number };
  check_work: object;
  next_activity: object;
  pause_session: object;
  navigate_back: object;
  request_hint: object;
  show_solution: object;
  explain_unit: { unit: string | null };
  show_graph: { source: string | null; position: Position };
  make_adjustable: { model: string | null; coefficient: Coefficient | null; value: number | null };
  set_coefficient: { coefficient: Coefficient | null; from_value: number | null; value: number };
  hide_component: { target: "graph" | "explanation" | null };
  undo: object;
  redo: object;
  read_aloud: { target: "question" | "graph" | "hint" | "explanation" | null };
  stop_speaking: object;
  explore: { request: string | null; strategy: Strategy | null };
};
export type Strategy = "experience_first" | "problem_first" | "intuition_first" | "explanation_first";
export type Topic = "factorisation" | "discriminant";
export type Exam = "today" | "tomorrow" | "this_week" | "later";
export type ToolName = keyof Args;
export type Action = { [T in ToolName]: { id: string; tool: T; args: Args[T] } }[ToolName];

type Done = { says: string; gives?: string };            // `gives` is what a later action can refer to
type Unclear = { ask: string; options: { label: string; args: object }[] };
export type Handler<T extends ToolName> = (args: Args[T]) => Promise<Done | Unclear>;
export type Handlers = { [T in ToolName]: Handler<T> };

/** The action makes no sense now. The message is for the student. */
export class Cannot extends Error {}

export type Question = { text: string; choices: { label: string; actions: Action[] }[] };
export type Outcome = { done: Action[]; failed: Action[]; skipped: Action[]; question?: Question; message: string };

const REFERENCE = /^\$(\w+)\.\w+$/;

export async function run(actions: Action[], handlers: Handlers): Promise<Outcome> {
  const given = new Map<string, string>();
  const outcome: Outcome = { done: [], failed: [], skipped: [], message: "" };
  const says: string[] = [];

  /** Fill in what earlier actions gave. References to actions still to come are left as they are. */
  const fill = (action: Action): Action => ({
    ...action,
    args: Object.fromEntries(Object.entries(action.args).map(([name, value]) => {
      const source = typeof value === "string" ? REFERENCE.exec(value)?.[1] : undefined;
      return [name, source && given.has(source) ? given.get(source) : value];
    })),
  } as Action);

  for (const [index, planned] of actions.entries()) {
    const lost = [...outcome.failed, ...outcome.skipped].some((earlier) =>
      Object.values(planned.args).some((value) => typeof value === "string" && REFERENCE.exec(value)?.[1] === earlier.id));
    if (lost) {
      outcome.skipped.push(planned);
      continue;
    }
    const action = fill(planned);
    try {
      const result = await (handlers[action.tool] as Handler<ToolName>)(action.args);
      if ("ask" in result) {
        const rest = actions.slice(index + 1).map(fill);
        outcome.question = {
          text: result.ask,
          choices: result.options.map(({ label, args }) =>
            ({ label, actions: [{ ...action, args: { ...action.args, ...args } } as Action, ...rest] })),
        };
        break;
      }
      if (result.gives !== undefined) given.set(action.id, result.gives);
      outcome.done.push(action);
      if (result.says) says.push(result.says);
    } catch (error) {
      if (!(error instanceof Cannot || error instanceof ApiError)) console.error(error);
      const reason = error instanceof Cannot || error instanceof ApiError ? error.message : "Something went wrong.";
      outcome.failed.push(action);
      says.push(`Couldn't ${label(action)}. ${reason}`);
    }
  }
  if (outcome.skipped.length > 0) says.push(`So I also didn't ${outcome.skipped.map(label).join(" or ")}.`);
  outcome.message = says.join(" ");
  return outcome;
}

function label(action: Action): string {
  switch (action.tool) {
    case "resume_session": return "reopen a lesson";
    case "open_unit": return `open ${unitName(action.args.unit).toLowerCase()}`;
    case "start_lesson": return "start a lesson";
    case "set_time": return "change the time";
    case "check_work": return "check your work";
    case "next_activity": return "go to the next question";
    case "pause_session": return "pause the lesson";
    case "navigate_back": return "go to the home page";
    case "request_hint": return "give a hint";
    case "show_solution": return "show the solution";
    case "explain_unit": return "open the explanation";
    case "show_graph": return "show the graph";
    case "make_adjustable": return action.args.value === null ? "make a number adjustable" : `make the ${action.args.value} adjustable`;
    case "set_coefficient": return `change a number to ${action.args.value}`;
    case "hide_component": return "close that";
    case "undo": return "undo";
    case "redo": return "redo";
    case "read_aloud": return "read aloud";
    case "stop_speaking": return "stop speaking";
    case "explore": return "explain that another way";
  }
}

export type By = "phrase" | "local" | "cloud_small" | "cloud_large" | "none";
export type PlanReply = {
  outcome: "plan" | "talk" | "unsupported"; reason: "not_understood" | "not_available" | "busy" | null; actions: Action[];
  says: string; helps: boolean;         // `helps`: it teaches something while a question is open
  saw?: boolean;                       // it looked at what the student had done on the page
  understood_by: By; tried: { by: By; ms: number; result: string }[];
};
export type Report = {
  busy: boolean; heard: string; message: string; question?: Question; understood?: string; examples?: string[]; talked?: boolean;
};
export const QUIET: Report = { busy: false, heard: "", message: "" };

export const EXAMPLES = ["Show the graph", "Give me a hint", "Explain this"];
const MOVED_ON = "You moved on to something else, so I left that request.";

const BY: Record<By, string> = {
  phrase: "from a known phrase", local: "by the model on this laptop",
  cloud_small: "by the small cloud model", cloud_large: "by the large cloud model", none: "",
};

function understood({ understood_by, tried }: PlanReply): string | undefined {
  if (understood_by === "none") return undefined;
  const ms = tried.reduce((total, step) => total + step.ms, 0);
  return `Understood ${BY[understood_by]} in ${ms < 1 ? "under 1 ms" : ms < 100 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`}`;
}

/** One request at a time: from the student's words to what happened. */
export class Commander {
  private newest = 0;
  private asked: { question: Question; attempt: string | null; report: Report } | null = null;

  constructor(
    private plan: (text: string) => Promise<PlanReply>,
    private handlers: Handlers,
    private attempt: () => string | null,
    private show: (report: Report) => void,
    private examples: () => string[] = () => EXAMPLES,
    private helped: () => Promise<void> = async () => {},
  ) {}

  async ask(text: string) {
    const mine = ++this.newest;
    const attempt = this.attempt();
    this.asked = null;
    this.show({ busy: true, heard: text, message: "" });
    let reply: PlanReply;
    try {
      reply = await this.plan(text);
    } catch {
      if (mine === this.newest) this.show({ busy: false, heard: text, message: "Requests aren't working right now. You can still tap what is on the page." });
      return;
    }
    if (mine === this.newest) await this.take(text, reply, attempt, mine);
  }

  /** The answer to something said aloud. It was made while the student was finishing, so there is nothing to ask for. */
  async answered(text: string, reply: PlanReply & { attempt_id: string | null }) {
    const mine = ++this.newest;
    this.asked = null;
    await this.take(text, reply, reply.attempt_id, mine);
  }

  private async take(text: string, reply: PlanReply, attempt: string | null, mine: number) {
    const report: Report = { busy: false, heard: text, message: "", understood: understood(reply) };
    if (this.attempt() !== attempt) return this.show({ ...report, message: MOVED_ON });
    if (reply.reason === "not_available") return this.show({ ...report, message: "Open a lesson first, then ask for that." });
    if (reply.reason === "busy") {
      const [one, other] = this.examples();
      return this.show({ ...report, message: `I can't chat just now, but I can still do things like “${one!.toLowerCase()}” or “${other!.toLowerCase()}”.` });
    }
    if (reply.outcome === "talk") {
      try {
        if (reply.helps) await this.helped();
      } catch {
        return this.show({ ...report, message: "I can't reach your lesson just now. Ask me again in a moment." });
      }
      if (mine === this.newest) this.show({ ...report, message: reply.says, talked: true });
      return;
    }
    if (reply.outcome !== "plan") return this.show({ ...report, message: "I didn't understand that. You could try:", examples: this.examples() });
    await this.carryOut(reply.actions, report, mine);
  }

  async choose(index: number) {
    const waiting = this.asked;
    if (!waiting) return;
    const mine = ++this.newest;
    this.asked = null;
    if (this.attempt() !== waiting.attempt) return this.show({ ...waiting.report, message: MOVED_ON });
    await this.carryOut(waiting.question.choices[index]!.actions, waiting.report, mine);
  }

  /** A button. Nothing is announced when it works, because the change is already on screen. */
  async press<T extends ToolName>(tool: T, args: Args[T]) {
    const mine = ++this.newest;
    this.asked = null;
    const outcome = await run([{ id: "a1", tool, args } as Action], this.handlers);
    if (mine !== this.newest) return;
    if (outcome.question) this.wait(outcome.question, QUIET);
    else this.show(outcome.failed.length > 0 ? { ...QUIET, message: outcome.message } : QUIET);
  }

  private async carryOut(actions: Action[], report: Report, mine: number) {
    this.show({ ...report, busy: true, message: "" });
    const outcome = await run(actions, this.handlers);
    if (mine !== this.newest) return;
    if (outcome.question) this.wait(outcome.question, { ...report, message: outcome.message });
    else this.show({ ...report, message: outcome.message });
  }

  private wait(question: Question, report: Report) {
    this.asked = { question, attempt: this.attempt(), report };
    this.show({ ...report, question });
  }
}
