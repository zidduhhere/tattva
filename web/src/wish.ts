/** What the student has said they want, until a lesson starts, and what Tattva wrote in reply. */
import { useSyncExternalStore } from "react";
import { type PageText, type Wish, api } from "./api";
import { currentLearner } from "./learner";
import { when } from "./words";

const NOTHING: Wish = { topic: null, minutes: null, exam: null };
type Now = { wish: Wish; page: PageText | null; problem: string | null };

class WishStore {
  now: Now = { wish: NOTHING, page: null, problem: null };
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

  /** What is said later replaces what was said before. */
  add(said: Wish): Wish {
    const { wish } = this.now;
    this.set({ wish: { topic: said.topic ?? wish.topic, minutes: said.minutes ?? wish.minutes, exam: said.exam ?? wish.exam } });
    return this.now.wish;
  }

  forget() {
    this.newest += 1;
    this.set({ wish: NOTHING, page: null, problem: null });
  }

  /** Have the page written again for what is known now. */
  async write() {
    const mine = ++this.newest;
    try {
      const lessons = await api.lessons(currentLearner()).catch(() => []);
      const open = lessons.find(({ status }) => status !== "ended");
      const page = await api.page({ ...this.now.wish, unfinished: open ? { unit: open.unit, when: when(open.updated_at) } : null });
      if (mine === this.newest) this.set({ page, problem: null });
    } catch (error) {
      if (mine === this.newest) this.set({ problem: (error as Error).message });
    }
  }
}

export const wish = new WishStore();
export const useWish = () => useSyncExternalStore(wish.subscribe, () => wish.now);
