import { readFileSync } from "node:fs";
import { expect, test, vi } from "vitest";
import { ApiError } from "./api";
import { handlers as appHandlers } from "./handlers";
import { type Action, Cannot, Commander, type Handlers, type PlanReply, type Report, type Step, run } from "./orchestrator";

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

const step = (tool: string, args: object = {}, then: string | null = null): PlanReply =>
  ({ ...TALK, outcome: "plan", says: "", actions: [action("a1", tool, args)], then });
const taken = (plan: ReturnType<typeof commander>["plan"], call: number) => (plan.mock.calls as unknown as [string, Step[]][])[call]![1];

test("each step is chosen after seeing what the last one really did", async () => {
  const handlers = fakes({ set_coefficient: vi.fn(async () => ({ says: "Now it never meets the axis." })) });
  const { command, plan, last } = commander({}, handlers);
  plan.mockResolvedValueOnce(step("show_graph", { source: null, position: "beside" }, "change the last number"))
    .mockResolvedValueOnce(step("set_coefficient", { coefficient: "c", from_value: null, value: 9 }, "say what changed"))
    .mockResolvedValueOnce({ ...TALK, says: "The two crossings disappear." });
  await command.ask("compare it with 9 at the end");
  expect(taken(plan, 0)).toEqual([]);
  expect(taken(plan, 1)).toEqual([{ tool: "show_graph", args: { source: null, position: "beside" }, ok: true, result: "Here's the graph.", then: "change the last number" }]);
  expect(taken(plan, 2).map(({ result }) => result)).toEqual(["Here's the graph.", "Now it never meets the axis."]);
  expect(last()).toMatchObject({ busy: false, message: "The two crossings disappear.", talked: true });
});

test("a step that fails goes back to the model, which can find another way", async () => {
  const handlers = fakes({ point_at: vi.fn().mockRejectedValueOnce(new Cannot("The graph isn't open.")).mockResolvedValue({ says: "" }) });
  const { command, plan, last } = commander({}, handlers);
  plan.mockResolvedValueOnce(step("point_at", { target: "roots", line: null }))        // it thought this was everything
    .mockResolvedValueOnce(step("show_graph", { source: null, position: "beside" }, "point at the roots"))
    .mockResolvedValueOnce(step("point_at", { target: "roots", line: null }, "say what they are"))
    .mockResolvedValueOnce({ ...TALK, says: "These are the roots." });
  await command.ask("where are the roots");
  expect(taken(plan, 1)[0]).toMatchObject({ ok: false, result: "The graph isn't open." });
  expect(last().message).toBe("These are the roots.");
});

test("a request stops at once when the student does something else", async () => {
  const handlers = fakes();
  const { command, plan } = commander({}, handlers);
  let answer!: (reply: PlanReply) => void;
  plan.mockResolvedValueOnce(step("show_graph", { source: null, position: "beside" }, "more"))
    .mockImplementationOnce(() => new Promise((resolve) => { answer = resolve; }));
  const asked = command.ask("do a lot of things");
  await vi.waitFor(() => expect(plan).toHaveBeenCalledTimes(2));
  await command.press("pause_session", {});
  answer(step("request_hint"));
  await asked;
  expect(handlers.pause_session).toHaveBeenCalledTimes(1);
  expect(handlers.request_hint).not.toHaveBeenCalled();
});

test("a new request waits only for the action being done, not for the rest of the last one", async () => {
  const order: string[] = [];
  let finish!: () => void;
  const handlers = fakes({
    show_graph: vi.fn(() => new Promise<{ says: string }>((resolve) => { order.push("graph starts"); finish = () => { order.push("graph ends"); resolve({ says: "" }); }; })),
    request_hint: vi.fn(async () => { order.push("hint"); return { says: "A hint." }; }),
    pause_session: vi.fn(async () => { order.push("paused"); return { says: "Paused." }; }) });
  const { command, plan } = commander({}, handlers);
  const first = command.answered("a lot", { ...step("show_graph", { source: null, position: "beside" }, "more"), attempt_id: "one" });
  await vi.waitFor(() => expect(order).toEqual(["graph starts"]));
  const second = command.answered("a hint", { ...step("request_hint"), understood_by: "phrase", attempt_id: "one" });
  await command.answered("pause", { ...step("pause_session"), understood_by: "phrase", attempt_id: "one" });
  expect(order).toEqual(["graph starts", "paused"]);          // leaving waits for nothing
  finish();
  await Promise.all([first, second]);
  expect(order).toEqual(["graph starts", "paused", "graph ends", "hint"]);
  expect(plan).not.toHaveBeenCalled();
});

test("a step may move to another question without ending the request, but the student moving on does", async () => {
  const { command, world, plan, last } = commander({}, fakes({ next_activity: vi.fn(async () => { world.attempt = "two"; return { says: "Here's the next question." }; }) }));
  plan.mockResolvedValueOnce(step("next_activity", {}, "encourage them")).mockResolvedValueOnce({ ...TALK, says: "Take your time." });
  await command.ask("give me another and cheer me on");
  expect(last().message).toBe("Take your time.");
  plan.mockResolvedValueOnce(step("undo", {}, "more")).mockImplementationOnce(async () => { world.attempt = "three"; return step("request_hint"); });
  await command.ask("undo and then something");
  expect(last().message).toContain("moved on");
});

test("a request cannot go on for ever", async () => {
  const handlers = fakes();
  const { command, plan, last } = commander(step("undo", {}, "again"), handlers);
  await command.ask("undo everything for ever");
  expect(plan.mock.calls.length).toBeLessThanOrEqual(8);
  expect(last()).toMatchObject({ busy: false });
});

test("when the rest can't be worked out, what was done is said, and that it isn't everything", async () => {
  const { command, plan, last } = commander({}, fakes());
  plan.mockResolvedValueOnce(step("show_graph", { source: null, position: "beside" }, "more")).mockRejectedValueOnce(new ApiError(0, ""));
  await command.ask("draw it and more");
  expect(last().message).toBe("Here's the graph. If you wanted more, ask me again in a minute.");
});

test("what the marker found is always said, whatever the model adds", async () => {
  const handlers = fakes({ check_work: vi.fn(async () => ({ says: "Line 3 doesn't follow." })) });
  const { command, plan, last } = commander({}, handlers);
  plan.mockResolvedValueOnce(step("check_work", {}, "help")).mockResolvedValueOnce({ ...TALK, says: "What happened to the sign?" });
  await command.ask("check it and help me");
  expect(last().message).toBe("Line 3 doesn't follow. What happened to the sign?");
  plan.mockResolvedValueOnce(step("check_work", {}, "help")).mockResolvedValueOnce({ ...TALK, says: "" });
  await command.ask("check it and help me");
  expect(last().message).toBe("Line 3 doesn't follow.");
});

test("a request that ends without an answer says how its last step went", async () => {
  const { command, plan, last } = commander({}, fakes({ undo: vi.fn(async () => ({ says: "Undone." })) }));
  plan.mockResolvedValueOnce(step("undo", {}, "draw it")).mockResolvedValueOnce(step("show_graph", { source: null, position: "beside" }));
  await command.ask("undo that and draw it");
  expect(last().message).toBe("Here's the graph.");
});

test("help that costs something is said even when the model doesn't mention it", async () => {
  const handlers = fakes({ show_graph: vi.fn(async () => ({ says: "Here's the graph.", cost: "This question now counts as done with help." })) });
  const { command, plan, last } = commander({}, handlers);
  plan.mockResolvedValueOnce(step("show_graph", { source: null, position: "beside" }, "talk")).mockResolvedValueOnce({ ...TALK, says: "Two crossings." });
  await command.ask("talk me through the graph");
  expect(last().message).toBe("Two crossings. This question now counts as done with help.");
  plan.mockResolvedValueOnce(step("show_graph", { source: null, position: "beside" }));
  await command.ask("the graph please");
  expect(last().message).toBe("Here's the graph. This question now counts as done with help.");
});

test("a request goes on after the student has said which one they mean", async () => {
  const handlers = fakes({ set_coefficient: vi.fn(twoSixes) as never });
  const { command, plan, last } = commander({}, handlers);
  plan.mockResolvedValueOnce(step("set_coefficient", { coefficient: null, from_value: 6, value: 4 }, "say what changed"))
    .mockResolvedValueOnce({ ...TALK, says: "It moved down." });
  await command.ask("change the six to four and tell me what happens");
  await command.choose(1);
  expect(taken(plan, 1)).toMatchObject([{ tool: "set_coefficient", args: { coefficient: "c" }, ok: true, result: "Changed c." }]);
  expect(last().message).toBe("It moved down.");
});

test("a note that teaches is recorded as help before it is written", async () => {
  const handlers = fakes();
  const { command, helped, plan } = commander({}, handlers);
  plan.mockResolvedValueOnce({ ...step("write_on_page", { lines: ["Set each bracket to zero."], stays: false }), helps: true });
  helped.mockRejectedValueOnce(new Error("offline"));
  await command.ask("write the steps");
  expect(handlers.write_on_page).not.toHaveBeenCalled();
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
