/** What the student has said they want, until a lesson starts, and what Tattva said in reply. */
import { useSyncExternalStore } from "react";
import { type Wish, api } from "./api";
import { currentLearner } from "./learner";
import { when } from "./words";

const NOTHING: Wish = { topic: null, minutes: null, exam: null };
type Now = { wish: Wish; says: string; problem: string | null };

class WishStore {
  now: Now = { wish: NOTHING, says: "", problem: null };
  private listeners = new Set<() => void>();
  private newest = 0;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private set(changes: Partial<Now>) {
    this.now = { ...this.now, ...changes };
    this.listeners.forEach((listener) => listener());
  }

  get empty() { return Object.values(this.now.wish).every((value) => value === null); }

  /** What is said later replaces what was said before. */
  add(said: Wish): Wish {
    const { wish } = this.now;
    this.set({ wish: { topic: said.topic ?? wish.topic, minutes: said.minutes ?? wish.minutes, exam: said.exam ?? wish.exam } });
    return this.now.wish;
  }

  forget() {
    this.newest += 1;
    this.set({ wish: NOTHING, says: "", problem: null });
  }

  fail(problem: string) { this.set({ problem }); }

  /** Have Tattva ask for what is missing. Returns nothing if the student has moved on. */
  async ask(): Promise<string> {
    const mine = ++this.newest;
    return this.reply(mine, { unfinished: null, next: null, again: false });
  }

  /** Greet a student who has been here before, with where they left off. */
  async welcome(next: string | null, again: boolean): Promise<string> {
    const mine = ++this.newest;
    const open = (await api.lessons(currentLearner())).find(({ status }) => status !== "ended");
    return this.reply(mine, { unfinished: open ? { unit: open.unit, when: when(open.updated_at) } : null, next, again });
  }

  private async reply(mine: number, place: { unfinished: { unit: string; when: string } | null; next: string | null; again: boolean }) {
    const { says } = await api.page({ ...this.now.wish, ...place });
    if (mine !== this.newest) return "";
    this.set({ says, problem: null });
    return says;
  }
}

export const wish = new WishStore();
export const useWish = () => useSyncExternalStore(wish.subscribe, () => wish.now);
