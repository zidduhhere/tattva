/** Types and calls for the learning service. One function per route. */

import type { Controls } from "./maths";
import type { Exam, PlanReply, Strategy, Topic } from "./orchestrator";
import type { Event, Reply, Scene } from "./segment";

export type Goal = "quick_revision" | "doubt_resolution" | "learn";
export type Phase = "attempting" | "pending" | "reflection" | "recap" | "done";
export type State = "UNKNOWN" | "REVIEW_REQUIRED" | "DEMONSTRATED" | "EMERGING" | "ASSISTED";
export type RootNature = "two_distinct" | "one_repeated" | "no_real";

export type Content =
  | { lines: string[] }
  | { numbers: number[] }
  | { number: number }
  | { choice: boolean | number }
  | { choice: RootNature; reason: number | null }
  | { op: "<" | ">"; bound: number };

export type Activity = {
  id: string; unit: string; kind: string; prompt: string; accessible_prompt: string; equation: string;
  duration_s: number; proposed?: [number, number]; target?: RootNature;
  reason?: { question: string; choices: string[] };
};

export type LineStatus = "correct" | "incorrect" | "follows" | "unchecked" | "cannot_judge" | "not_marked";

export type Evaluation = {
  result: "correct" | "incorrect" | "incomplete" | "cannot_judge";
  answer_correct: boolean | null;
  lines: { text: string; status: LineStatus; note: string | null }[];
  first_error: { line: number | null; error: string; detail: Record<string, unknown> | null; after_gap: boolean } | null;
  missing_roots: number[];
};

export type Attempt = {
  id: string; role: "main" | "support" | "check" | "practice"; repeat: boolean; revision: number;
  assisted: boolean; hints: string[]; content: Content | null; evaluation: Evaluation | null; probe: string | null;
};

export type SessionView = {
  session_id: string; learner: { id: string; name: string }; sample: boolean; goal: Goal; unit: string;
  status: "active" | "paused" | "ended"; outcome: "achieved" | "partial" | "unmet" | "resolved_unverified" | null;
  end_reason: "no_time" | "no_more_questions" | null; phase: Phase; remaining_s: number | null;
  activity: Activity | null; attempt: Attempt | null; controls: Controls | null; graph_locked: boolean;
  solution: { steps: string[]; answer: unknown; reason?: string } | null;
  layout: Record<string, unknown>; draft: unknown; knowledge_version: string;
};

export type LessonSummary = {
  session_id: string; unit: string; goal: Goal; status: SessionView["status"]; outcome: SessionView["outcome"];
  updated_at: string; sample: boolean;
};

export type UnitPage = {
  id: string; learner_can: string; explanation: string;
  worked_example: { question: string; steps: string[] } | null;
};

/** All the harness is told: what is on screen, never the student's name or working. */
export type PlanContext = {
  attempt_id: string | null; unit: string | null; phase: string | null;
  selection: { id: string; type: string } | null; components: { id: string; type: string }[]; available_tools: string[];
};

export class ApiError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

const BASE = "/api/learning";

export async function request<T>(method: string, url: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  let reply: Response;
  try {
    reply = await fetch(url, {
      method,
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
    });
  } catch {
    throw new ApiError(0, "Tattva can't be reached.");
  }
  if (!reply.ok) {
    const detail = await reply.json().then((b) => b.detail, () => null);
    throw new ApiError(reply.status, typeof detail === "string" ? detail : "Something went wrong. Try again.");
  }
  return reply.status === 204 ? (undefined as T) : reply.json();
}

/** Send a recording and get the words back. Refusals carry a code, not a sentence. */
async function transcribe(sound: Blob): Promise<string> {
  const form = new FormData();
  form.append("audio", sound, "speech");
  const reply = await fetch("/api/harness/transcribe", { method: "POST", body: form }).catch(() => null);
  if (reply?.ok) return (await reply.json()).text;
  throw new ApiError(reply?.status ?? 0, (await reply?.json().catch(() => null))?.detail ?? "speech_unavailable");
}

/** Send a picture of handwriting and get its lines back. */
async function read(picture: Blob): Promise<string[]> {
  const form = new FormData();
  form.append("image", picture, "work.png");
  const reply = await fetch("/api/harness/read", { method: "POST", body: form }).catch(() => null);
  if (reply?.ok) return (await reply.json()).lines;
  throw new ApiError(reply?.status ?? 0, (await reply?.json().catch(() => null))?.detail ?? "reading_unavailable");
}

const post = <T,>(path: string, body?: unknown) => request<T>("POST", BASE + path, body);
const get = <T,>(path: string) => request<T>("GET", BASE + path);

export type Start = { learner_id: string; goal: Goal; path?: string; unit?: string; budget_s: number | null; after_exploring?: true };
/** What the student has said so far. Minutes of 0 means there is no limit. */
export type Wish = { topic: Topic | null; minutes: number | null; exam: Exam | null };
export type SegmentAsk = {
  learner_id: string; unit: string; strategy: Strategy; request: string | null; scene: Scene | null; recent: Event[];
};

export const api = {
  start: (body: Start) => post<SessionView>("/sessions", body),
  /** Where the student is in the topic, in the order of the knowledge map. */
  journey: (learner: string) => get<{ new: boolean; next: string | null }>(`/journey?learner_id=${encodeURIComponent(learner)}`),
  carryOn: (learner_id: string) => post<SessionView>("/journey", { learner_id }),
  lessons: (learner: string) => get<LessonSummary[]>(`/sessions?learner_id=${encodeURIComponent(learner)}`),
  session: (id: string) => get<SessionView>(`/sessions/${id}`),
  act: (id: string, action: "pause" | "resume" | "next" | "end" | "confirm-resolved") =>
    post<SessionView>(`/sessions/${id}/${action}`),
  saveWorkspace: (id: string, body: { draft?: unknown; layout?: unknown }) =>
    request<void>("PUT", `${BASE}/sessions/${id}/workspace`, body),
  submit: (attempt: string, body: { submission_id: string; expected_revision: number; content: Content }) =>
    post<{ revision: number; session: SessionView }>(`/attempts/${attempt}/submissions`, body),
  hint: (attempt: string) => post<{ level: number; text: string; last: boolean }>(`/attempts/${attempt}/hint`),
  solution: (attempt: string) => post<SessionView>(`/attempts/${attempt}/solution`),
  explanationOpened: (attempt: string) => post<void>(`/attempts/${attempt}/explanation-opened`),
  unit: (id: string) => get<UnitPage>(`/units/${id}`),
  transcribe,
  read,
  plan: (text: string, context: PlanContext) => request<PlanReply>("POST", "/api/harness/plan", { text, context }),
  page: (body: Wish & { unfinished: { unit: string; when: string } | null; next: string | null }) => request<{ says: string }>("POST", "/api/composer/page", body),
  setTime: (id: string, remaining_s: number | null) => post<SessionView>(`/sessions/${id}/time`, { remaining_s }),
  segment: (body: SegmentAsk, signal: AbortSignal) => request<Reply>("POST", "/api/composer/segments", body, signal),
  graphOpened: (attempt: string) => post<void>(`/attempts/${attempt}/graph-opened`),
};
