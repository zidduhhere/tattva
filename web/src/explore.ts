/** The idea being explored. It lives outside React, like the open lesson, so spoken requests can reach it. */
import { useSyncExternalStore } from "react";
import { ApiError, api } from "./api";
import type { Stroke } from "./ink";
import { currentLearner } from "./learner";
import type { Strategy } from "./orchestrator";
import { type ExploreState, type Reply, type Scene, type Segment, add, draw, erase, move, open, predict, readSaved, showing, undo } from "./segment";

type Exploring = {
  state: ExploreState | null;
  dragged: Scene | null;          // where the scene is during a drag
  writing: boolean;
  problem: string | null;
  blocked: boolean;               // an unfinished question has to be paused first
};

const EMPTY: Exploring = { state: null, dragged: null, writing: false, problem: null, blocked: false };
export const UNIT = "root_nature";      // the only unit with starting points

const sameText = (one: Segment, other: Segment) =>
  one.explanation.join() === other.explanation.join() && one.question.text === other.question.text;

class ExploreStore {
  now = EMPTY;
  private listeners = new Set<() => void>();
  private asking: AbortController | null = null;
  private learner = "";

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private set(changes: Partial<Exploring>) {
    this.now = { ...this.now, ...changes };
    this.listeners.forEach((listener) => listener());
  }

  private get key() { return `tattva.explore.${this.learner}`; }

  /** Exploring belongs to no lesson, so it is kept in this browser. */
  private keep(state: ExploreState) {
    this.set({ state, dragged: null });
    try {
      localStorage.setItem(this.key, JSON.stringify(state));
    } catch { /* full or blocked storage only means it is not there next time */ }
  }

  /** One request at a time: a new one replaces the one before. Null means it was cancelled. */
  private async request(strategy: Strategy, request: string | null, scene: Scene | null): Promise<Reply | null> {
    this.asking?.abort();
    const mine = this.asking = new AbortController();
    this.set({ writing: request !== null });
    try {
      const reply = await api.segment(
        { learner_id: this.learner, unit: UNIT, strategy, request, scene, recent: this.now.state?.events ?? [] }, mine.signal);
      return mine.signal.aborted ? null : reply;
    } catch (error) {
      if (mine.signal.aborted) return null;
      throw error;
    } finally {
      if (this.asking === mine) this.set({ writing: false });
    }
  }

  /** The server is asked even when something is saved, because it decides whether exploring is allowed now. */
  async open() {
    this.learner = currentLearner();
    this.set(EMPTY);
    try {
      const first = await this.request("experience_first", null, null);
      if (!first) return;
      const saved = readSaved(localStorage.getItem(this.key));
      this.keep(saved ? { ...saved, meanings: first.meanings } : open(first));
    } catch (error) {
      this.set({ problem: (error as Error).message, blocked: error instanceof ApiError && error.status === 409 });
    }
  }

  async pauseAndOpen() {
    try {
      const lessons = await api.lessons(this.learner);
      for (const { session_id, status } of lessons) if (status === "active") await api.act(session_id, "pause");
      await this.open();
    } catch (error) {
      this.set({ problem: (error as Error).message });
    }
  }

  async ask(request: string | null, strategy: Strategy | null): Promise<Reply | null> {
    const { state } = this.now;
    if (!state) return null;
    const reply = await this.request(strategy ?? showing(state).strategy, request, request === null ? null : state.scene);
    const now = this.now.state;                                 // it may have moved since
    // When nothing new could be written, the reviewed text comes back. It is not written twice.
    if (reply?.segment && now && !sameText(reply.segment, showing(now))) this.keep(add(now, reply));
    return reply;
  }

  cancel = () => { this.asking?.abort(); this.set({ writing: false }); };
  leave = () => { this.asking?.abort(); this.set(EMPTY); };

  drag = (scene: Scene) => this.set({ dragged: scene });
  letGo = () => { const { state, dragged } = this.now; if (state && dragged) this.keep(move(state, dragged)); };
  putBack = () => this.set({ dragged: null });
  predict = (count: number) => { if (this.now.state) this.keep(predict(this.now.state, count)); };
  draw = (stroke: Stroke) => { if (this.now.state) this.keep(draw(this.now.state, stroke)); };
  erase = (ids: string[]) => { if (this.now.state) this.keep(erase(this.now.state, ids)); };
  undo = () => { if (this.now.state) this.keep(undo(this.now.state)); };
}

export const explore = new ExploreStore();
export const useExplore = () => useSyncExternalStore(explore.subscribe, () => explore.now);
