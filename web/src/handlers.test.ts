import { beforeEach, expect, test, vi } from "vitest";
import type { LessonSummary, SessionView } from "./api";
import { ApiError, api } from "./api";
import { handlers } from "./handlers";
import { lesson } from "./lesson";

const VIEW: SessionView = {
  session_id: "s1", learner: { id: "guest", name: "Guest" }, sample: false, goal: "quick_revision", unit: "root_solving",
  status: "active", outcome: null, end_reason: null, phase: "attempting", remaining_s: null, controls: null,
  graph_locked: false, solution: null, layout: {}, draft: [], knowledge_version: "1",
  activity: { id: "q1", unit: "root_solving", kind: "roots", prompt: "Solve", accessible_prompt: "Solve it", equation: "x^2 + 6x - 6 = 0", duration_s: 60 },
  attempt: { id: "one", role: "main", repeat: false, revision: 0, assisted: false, hints: [], content: null, evaluation: null, probe: null },
};
const lessonFrom = (days: number, changes: Partial<LessonSummary> = {}): LessonSummary => ({
  session_id: "s1", unit: "root_solving", goal: "quick_revision", status: "paused", outcome: null, sample: false,
  updated_at: new Date(Date.now() - days * 86_400_000).toISOString(), ...changes,
});

beforeEach(() => {
  vi.restoreAllMocks();
  vi.stubGlobal("window", globalThis);
  vi.stubGlobal("localStorage", { getItem: () => "guest", setItem: () => {} });
  vi.stubGlobal("history", { pushState: () => {} });
  vi.stubGlobal("scrollTo", () => {});
  vi.stubGlobal("PopStateEvent", Event);
  vi.stubGlobal("dispatchEvent", () => true);
  for (const name of ["graphOpened", "explanationOpened", "saveWorkspace"] as const) vi.spyOn(api, name).mockResolvedValue(undefined);
  vi.spyOn(api, "session").mockImplementation(async () => VIEW);
  lesson.show(null);
  lesson.show(VIEW);
});

test("two sixes ask which one", async () => {
  await handlers.show_graph({ source: null, position: "beside" });
  const reply = await handlers.set_coefficient({ coefficient: null, from_value: 6, value: 4 });
  expect(reply).toMatchObject({ options: [{ args: { coefficient: "b" } }, { args: { coefficient: "c" } }] });
  expect(lesson.state.history.present.exploring).toEqual({ a: 1, b: 6, c: -6 });
});

test("a number that is not there says so", async () => {
  await expect(handlers.make_adjustable({ model: null, coefficient: null, value: 9 })).rejects.toThrow("There's no 9 in");
});

test("a number out of range says how far it can go", async () => {
  await expect(handlers.set_coefficient({ coefficient: "c", from_value: null, value: 400 })).rejects.toThrow("from −40 to 40");
  await expect(handlers.set_coefficient({ coefficient: "a", from_value: null, value: 0 })).rejects.toThrow("can't be 0");
});

test("changing a number opens the graph first, by the same rules", async () => {
  await handlers.set_coefficient({ coefficient: "c", from_value: null, value: 5 });
  expect(api.graphOpened).toHaveBeenCalledWith("one");
  expect(lesson.state.history.present).toMatchObject({ graph: "beside", exploring: { a: 1, b: 6, c: 5 } });
});

test("a locked graph stays closed", async () => {
  lesson.show({ ...VIEW, graph_locked: true });
  await expect(handlers.show_graph({ source: null, position: "beside" })).rejects.toThrow("prediction");
  expect(lesson.state.history.present.graph).toBeNull();
});

test("'explain this' asks when there are two things it could be, and not when one is selected", async () => {
  expect(await handlers.explain_unit({ unit: null })).toMatchObject({ says: expect.any(String) });
  await handlers.hide_component({ target: "explanation" });
  await handlers.show_graph({ source: null, position: "beside" });
  expect(await handlers.explain_unit({ unit: null })).toMatchObject({ options: [{ args: { unit: "root_solving" } }, { args: { unit: "graph_roots" } }] });
  lesson.select("graph");
  await handlers.explain_unit({ unit: null });
  expect(lesson.state.history.present.explanation).toBe("graph_roots");
  expect(api.explanationOpened).toHaveBeenCalledWith("one");
});

test("no lesson yesterday offers the most recent one and waits", async () => {
  vi.spyOn(api, "lessons").mockResolvedValue([lessonFrom(3), lessonFrom(5)]);
  const reply = await handlers.resume_session({ when: "yesterday" });
  expect(reply).toMatchObject({ ask: expect.stringContaining("yesterday"), options: [{ args: { when: "latest" } }] });
});

test("nothing to go back to", async () => {
  vi.spyOn(api, "lessons").mockResolvedValue([lessonFrom(1, { status: "ended" })]);
  await expect(handlers.resume_session({ when: "yesterday" })).rejects.toThrow("no unfinished lesson");
});

test("carrying on with nothing unfinished takes the next step of the journey, until there is none", async () => {
  vi.spyOn(api, "lessons").mockResolvedValue([lessonFrom(1, { status: "ended" })]);
  const next = vi.spyOn(api, "carryOn").mockRejectedValue(new ApiError(409, "You've been through every skill in this topic."));
  expect(await handlers.resume_session({ when: "latest" })).toEqual({ says: "You've been through every skill in this topic." });
  expect(next).toHaveBeenCalledTimes(1);
});

test("going back to a skill that has slipped says so", async () => {
  vi.spyOn(api, "lessons").mockResolvedValue([lessonFrom(1, { status: "ended" })]);
  vi.spyOn(api, "carryOn").mockResolvedValue({ ...VIEW, session_id: "s2", unit: "standard_form", again: true });
  expect(await handlers.resume_session({ when: "latest" })).toMatchObject({ says: "Let's go over standard form once more." });
  vi.spyOn(api, "carryOn").mockResolvedValue({ ...VIEW, session_id: "s3", unit: "factor_pairs", again: false });
  expect(await handlers.resume_session({ when: "latest" })).toMatchObject({ says: "Next: factor pairs." });
});

test("undo never touches the student's work", async () => {
  lesson.save({ draft: ["x=2"] });
  await handlers.show_graph({ source: null, position: "beside" });
  await handlers.undo({});
  expect(lesson.state.history.present.graph).toBeNull();
  await lesson.flush();
  expect(api.saveWorkspace).toHaveBeenLastCalledWith("s1", expect.objectContaining({ draft: ["x=2"] }));
  await expect(handlers.undo({})).rejects.toThrow("nothing to undo");
});

test("outside a lesson, lesson tools say what to do", async () => {
  lesson.show(null);
  for (const name of ["request_hint", "show_solution", "next_activity", "pause_session", "undo"] as const) {
    await expect(handlers[name]({} as never)).rejects.toThrow("Open a lesson first");
  }
});

test("a request made while work is being checked waits, then acts on the result", async () => {
  lesson.show({ ...VIEW, graph_locked: true });
  let marked!: () => void;
  vi.spyOn(api, "submit").mockImplementation(() => new Promise((resolve) => {
    marked = () => resolve({ revision: 1, session: { ...VIEW, phase: "recap", graph_locked: false } });
  }));
  const submitting = lesson.submit({ lines: ["x=1"] });
  const showing = handlers.show_graph({ source: null, position: "beside" });
  await Promise.resolve();
  marked();
  await submitting;
  expect(await showing).toMatchObject({ gives: "graph" });
  expect(lesson.state.busy).toBe(false);
});
