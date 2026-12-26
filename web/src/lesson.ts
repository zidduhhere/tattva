/** The open lesson. It lives outside React so a command can start on one screen and finish on another. */
import { useSyncExternalStore } from "react";
import { ApiError, type Content, type SessionView, type Start, api } from "./api";
import { type Coeffs, controlsFor, parseEquation } from "./maths";
import { type Action as LayoutAction, type History, open as openLayout, reduce } from "./workspace";

const SAVE_DELAY_MS = 800;
const HEARTBEAT_MS = 15_000;    // the server counts at most 30 s between saves
const POLL_MS = 2000;

export type Selection = "question" | "graph" | "explanation" | null;
export type LessonState = {
  view: SessionView | null; curve: Coeffs | null; history: History; selection: Selection;
  busy: boolean; problem: string | null;
};

const EMPTY: LessonState = { view: null, curve: null, history: openLayout(), selection: null, busy: false, problem: null };

class LessonStore {
  state = EMPTY;
  /** Set by the open question: sends what is on the page to be marked, and says what happened. */
  check: (() => Promise<string>) | null = null;
  /** Whether the student has written anything for it. */
  begun: (() => boolean) | null = null;
  private listeners = new Set<() => void>();
  private unsaved: { draft?: unknown; layout?: unknown } = {};
  private saveTimer: ReturnType<typeof setTimeout> | undefined;
  private last: Promise<void> = Promise.resolve();
  private waiting = 0;
  private submission: { key: string; id: string } | null = null;

  constructor() {
    setInterval(() => { if (this.state.view?.status === "active" && !document.hidden) void this.flush(); }, HEARTBEAT_MS);
    setInterval(() => {
      const view = this.state.view;
      if (view?.phase === "pending" && !this.state.busy) void this.refresh().catch(() => {});
    }, POLL_MS);
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private set(changes: Partial<LessonState>) {
    this.state = { ...this.state, ...changes };
    this.listeners.forEach((listener) => listener());
  }

  /** Show what the server last said. A different question brings its own layout and history. */
  show(view: SessionView | null) {
    if (!view) return this.set({ ...EMPTY, history: openLayout(), busy: this.waiting > 0 });
    if (view.attempt?.id === this.state.view?.attempt?.id && view.session_id === this.state.view?.session_id) return this.set({ view });
    const curve = view.activity && parseEquation(view.activity.equation);
    const history = openLayout(view.layout, curve ? controlsFor(curve, view.controls) : undefined);
    this.set({ view, curve, history, selection: null, problem: null });
  }

  /** One request at a time, in order. Errors go to the caller. */
  private call(action: () => Promise<SessionView | void>): Promise<void> {
    this.waiting += 1;
    this.set({ busy: true });
    const mine = this.last.then(async () => {
      try {
        const view = await action();
        if (view) this.show(view);
      } finally {
        this.waiting -= 1;
        this.set({ busy: this.waiting > 0 });
      }
    });
    this.last = mine.catch(() => {});
    return mine;
  }

  /** Resolves once everything asked for so far has been answered. */
  settled = () => this.last;

  start = (body: Start) => this.call(async () => { await this.flush(); return api.start(body); });

  /** The next step of the journey through the topic, or the one left unfinished. True if it goes back over a skill. */
  carryOn = async (learner: string) => {
    let again = false;
    await this.call(async () => {
      await this.flush();
      const view = await api.carryOn(learner);
      again = view.again;
      return view;
    });
    return again;
  };

  /** Opening a paused lesson carries on with it. */
  open = (id: string) => this.call(async () => {
    await this.flush();
    const view = await api.session(id);
    return view.status === "paused" ? api.act(id, "resume") : view;
  });

  leave(id: string) {
    if (this.state.view?.session_id !== id) return;
    void this.flush();
    this.show(null);
  }

  private get id() { return this.state.view!.session_id; }
  private get attempt() { return this.state.view!.attempt!; }

  refresh = () => this.call(() => api.session(this.id));
  act = (action: Parameters<typeof api.act>[1]) => this.call(async () => { await this.flush(); return api.act(this.id, action); });
  setTime = (seconds: number | null) => this.call(async () => { await this.flush(); return api.setTime(this.id, seconds); });
  hint = () => this.call(async () => { await api.hint(this.attempt.id); return api.session(this.id); });
  solution = () => this.call(() => api.solution(this.attempt.id));
  graphOpened = () => this.call(async () => { await api.graphOpened(this.attempt.id); return api.session(this.id); });
  explanationOpened = () => this.call(async () => { await api.explanationOpened(this.attempt.id); return api.session(this.id); });

  async submit(content: Content) {
    if (this.state.busy) return;
    const { id, revision } = this.attempt;
    // The same answer sent again after a lost reply keeps its ID, so it is never counted twice.
    const key = `${id}/${revision}/${JSON.stringify(content)}`;
    if (this.submission?.key !== key) this.submission = { key, id: crypto.randomUUID() };
    const submission_id = this.submission.id;
    this.set({ problem: null });
    try {
      await this.call(async () => {
        delete this.unsaved.draft;
        return (await api.submit(id, { submission_id, expected_revision: revision, content })).session;
      });
    } catch (error) {
      const known = error instanceof ApiError && error.status > 0;
      this.set({ problem: known ? error.message : "Your work couldn't be sent, but it's still here. Try again." });
    }
  }

  dispatch(action: LayoutAction) {
    const history = reduce(this.state.history, action);
    if (history === this.state.history) return;
    this.set({ history });
    if (!history.dragFrom) this.save({ layout: history.present });
  }

  select(selection: Selection) {
    if (selection !== this.state.selection) this.set({ selection });
  }

  save(changes: { draft?: unknown; layout?: unknown }) {
    this.unsaved = { ...this.unsaved, ...changes };
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => void this.flush(), SAVE_DELAY_MS);
  }

  /** Save now. With nothing to save it still tells the server the student is here. */
  async flush() {
    clearTimeout(this.saveTimer);
    if (!this.state.view) return;
    const body = this.unsaved;
    this.unsaved = {};
    await api.saveWorkspace(this.id, body).catch(() => { this.unsaved = { ...body, ...this.unsaved }; });
  }
}

export const lesson = new LessonStore();
export const useLesson = () => useSyncExternalStore(lesson.subscribe, () => lesson.state);
