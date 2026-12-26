import { readFileSync } from "node:fs";
import { expect, test, vi } from "vitest";
import { ApiError } from "./api";
import { handlers as appHandlers } from "./handlers";
import { type Action, Cannot, Commander, type Handlers, type PlanReply, type Report, run } from "./orchestrator";

const action = (id: string, tool: string, args: object = {}) => ({ id, tool, args }) as Action;
const OPENING = [
  action("a1", "resume_session", { when: "yesterday" }),
  action("a2", "show_graph", { source: "$a1.active_equation", position: "beside" }),
  action("a3", "make_adjustable", { model: "$a2.model_id", coefficient: null, value: 6 }),
];

function fakes(changes: Partial<Handlers> = {}): Handlers {
  return {
    ...Object.fromEntries(Object.keys(appHandlers).map((name) => [name, vi.fn(async () => ({ says: `did ${name}` }))])),
    resume_session: vi.fn(async () => ({ says: "Opened it.", gives: "x^2 - 5x + 6 = 0" })),
    show_graph: vi.fn(async () => ({ says: "Here's the graph.", gives: "graph" })),
    ...changes,
  } as unknown as Handlers;
}

test("every tool the harness can name has a handler, and there are no others", () => {
  const tools = JSON.parse(readFileSync("../services/harness/tools.json", "utf8"));
  expect(Object.keys(appHandlers).sort()).toEqual(Object.keys(tools).sort());
});

test("a reference is filled in once the earlier action has finished", async () => {
  const handlers = fakes();
  const result = await run(OPENING, handlers);
  expect(handlers.show_graph).toHaveBeenCalledWith({ source: "x^2 - 5x + 6 = 0", position: "beside" });
  expect(handlers.make_adjustable).toHaveBeenCalledWith({ model: "graph", coefficient: null, value: 6 });
  expect(result.done.map((d) => d.id)).toEqual(["a1", "a2", "a3"]);
});

test("when the second of three fails, the first stays and what depended on it is skipped", async () => {
  const handlers = fakes({ show_graph: vi.fn(async () => { throw new Cannot("Make your prediction first."); }) });
  const result = await run(OPENING, handlers);
  expect(result.done.map((d) => d.id)).toEqual(["a1"]);
  expect(result.failed.map((f) => f.id)).toEqual(["a2"]);
  expect(result.skipped.map((s) => s.id)).toEqual(["a3"]);
  expect(handlers.make_adjustable).not.toHaveBeenCalled();
  expect(result.message).toContain("Opened it.");
  expect(result.message).toContain("Couldn't show the graph. Make your prediction first.");
  expect(result.message).toContain("make the 6 adjustable");
});

test("an action that does not depend on the failure still runs", async () => {
  const handlers = fakes({ show_graph: vi.fn(async () => { throw new ApiError(409, "Not yet."); }) });
  const result = await run([action("a1", "show_graph", { source: null, position: "beside" }), action("a2", "request_hint")], handlers);
  expect(result.done.map((d) => d.id)).toEqual(["a2"]);
  expect(result.failed).toHaveLength(1);
});

const twoSixes = async (args: { coefficient?: string | null }) => args.coefficient
  ? { says: `Changed ${args.coefficient}.` }
  : { ask: "Which 6?", options: [{ label: "the 6 in front of x", args: { coefficient: "b" } }, { label: "the last number, −6", args: { coefficient: "c" } }] };

function commander(reply: Partial<PlanReply>, handlers: Handlers) {
  const world = { attempt: "one" as string | null, reports: [] as Report[] };
  const plan = vi.fn(async (): Promise<PlanReply> =>
    ({ outcome: "plan", reason: null, actions: [], says: "", helps: false, understood_by: "phrase", tried: [{ by: "phrase", ms: 3, result: "matched" }], ...reply }));
  const helped = vi.fn(async () => {});
  const command = new Commander(plan, handlers, () => world.attempt, (report) => world.reports.push(report), undefined, helped);
  return { command, helped, world, plan, last: () => world.reports.at(-1)! };
}

test("an unclear target asks, and the answer carries on without asking the harness again", async () => {
  const handlers = fakes({ set_coefficient: vi.fn(twoSixes) as never });
  const { command, plan, last } = commander({ actions: [
    action("a1", "show_graph", { source: null, position: "beside" }),
    action("a2", "set_coefficient", { coefficient: null, from_value: 6, value: 4 }),
    action("a3", "make_adjustable", { model: "$a1.model_id", coefficient: "c", value: null }),
  ] }, handlers);
  await command.ask("show the graph, change the six to four and make the last number adjustable");
  expect(last().question?.text).toBe("Which 6?");
  expect(last().question?.choices).toHaveLength(2);
  expect(handlers.make_adjustable).not.toHaveBeenCalled();

  await command.choose(1);
  expect(handlers.set_coefficient).toHaveBeenLastCalledWith({ coefficient: "c", from_value: 6, value: 4 });
  expect(handlers.make_adjustable).toHaveBeenCalledWith({ model: "graph", coefficient: "c", value: null });
  expect(handlers.show_graph).toHaveBeenCalledTimes(1);
  expect(plan).toHaveBeenCalledTimes(1);
  expect(last().question).toBeUndefined();
});

test("a plan that arrives after the question changed is dropped", async () => {
  const handlers = fakes();
  const { command, world, plan, last } = commander({}, handlers);
  plan.mockImplementation(async () => {
    world.attempt = "two";
    return { outcome: "plan", reason: null, says: "", helps: false, actions: [action("a1", "request_hint")], understood_by: "local", tried: [] };
  });
  await command.ask("a hint would be nice");
  expect(handlers.request_hint).not.toHaveBeenCalled();
  expect(last().message).toContain("moved on");
});

test("an answer given after the question changed is dropped", async () => {
  const handlers = fakes({ set_coefficient: vi.fn(twoSixes) as never });
  const { command, world, last } = commander({ actions: [action("a1", "set_coefficient", { coefficient: null, from_value: 6, value: 4 })] }, handlers);
  await command.ask("change the six to four");
  world.attempt = "two";
  await command.choose(0);
  expect(handlers.set_coefficient).toHaveBeenCalledTimes(1);
  expect(last().message).toContain("moved on");
});

test("only the newest request runs", async () => {
  const handlers = fakes();
  const { command, plan } = commander({}, handlers);
  let answerFirst!: (reply: PlanReply) => void;
  plan.mockImplementationOnce(() => new Promise((resolve) => { answerFirst = resolve; }));
  const first = command.ask("something slow");
  plan.mockResolvedValueOnce({ outcome: "plan", reason: null, says: "", helps: false, actions: [action("a1", "undo")], understood_by: "phrase", tried: [] });
  await command.ask("undo");
  answerFirst({ outcome: "plan", reason: null, says: "", helps: false, actions: [action("a1", "request_hint")], understood_by: "local", tried: [] });
  await first;
  expect(handlers.undo).toHaveBeenCalledTimes(1);
  expect(handlers.request_hint).not.toHaveBeenCalled();
});

test("says how a request was understood", async () => {
  const { command, last } = commander({ actions: [action("a1", "undo")], tried: [
    { by: "phrase", ms: 1, result: "no match" }, { by: "local", ms: 840, result: "matched" }], understood_by: "local" }, fakes());
  await command.ask("take that back");
  expect(last().understood).toBe("Understood by the model on this laptop in 0.8 s");

  const quick = commander({ actions: [action("a1", "undo")], tried: [{ by: "phrase", ms: 0, result: "matched" }] }, fakes());
  await quick.command.ask("undo");
  expect(quick.last().understood).toBe("Understood from a known phrase in under 1 ms");
});

test("offers examples when nothing was understood, and says when the harness is down", async () => {
  const { command, plan, last } = commander({ outcome: "unsupported", reason: "not_understood", understood_by: "none" }, fakes());
  await command.ask("tell me a joke");
  expect(last().examples!.length).toBeGreaterThan(1);
  plan.mockRejectedValueOnce(new ApiError(0, "Tattva can't be reached."));
  await command.ask("undo");
  expect(last().message).toContain("You can still tap");
});

const TALK = { outcome: "talk", reason: null, actions: [], says: "Hi! Ready when you are.", helps: false, understood_by: "cloud_large", tried: [] } as PlanReply;

test("Tattva can simply answer", async () => {
  const { command, helped, last } = commander(TALK, fakes());
  await command.ask("hello");
  expect(last()).toMatchObject({ busy: false, heard: "hello", message: "Hi! Ready when you are.", talked: true });
  expect(last().examples).toBeUndefined();
  expect(helped).not.toHaveBeenCalled();
});

test("teaching during a question is recorded as help before it is said, or it isn't said", async () => {
  const { command, helped, last } = commander({ ...TALK, says: "Set each bracket to zero.", helps: true }, fakes());
  await command.ask("how do I do this");
  expect(helped).toHaveBeenCalledTimes(1);
  expect(last().message).toBe("Set each bracket to zero.");
  helped.mockRejectedValueOnce(new Error("offline"));
  await command.ask("how do I do this");
  expect(last().message).not.toContain("bracket");
});

test("an answer that came with the voice is used without asking again", async () => {
  const handlers = fakes();
  const { command, plan, last } = commander({}, handlers);
  await command.answered("give me a hint", { ...TALK, outcome: "plan", says: "", actions: [action("a1", "request_hint")], attempt_id: "one" });
  expect(handlers.request_hint).toHaveBeenCalledTimes(1);
  expect(plan).not.toHaveBeenCalled();
  await command.answered("give me a hint", { ...TALK, attempt_id: "an earlier one" });
  expect(last().message).toContain("moved on");
});

test("says so when no model has a request left", async () => {
  const { command, last } = commander({ ...TALK, outcome: "unsupported", reason: "busy", says: "" }, fakes());
  await command.ask("tell me a story");
  expect(last().message).toContain("can't chat");
  expect(last().message).toContain("show the graph");
});
