/** What Tattva has written on the page. A plan stays; a note that teaches goes with the question it was written for. */
import { useSyncExternalStore } from "react";
import { lesson } from "./lesson";

const watching = new Set<() => void>();
const NONE: string[] = [];
const EVERYWHERE = Symbol();

class Note {
  lines: string[] = NONE;
  private about: string | null | typeof EVERYWHERE = EVERYWHERE;

  write(lines: string[], stays: boolean) {
    this.lines = lines.length > 0 ? lines : NONE;
    this.about = stays ? EVERYWHERE : lesson.state.view?.attempt?.id ?? null;
    watching.forEach((changed) => changed());
  }

  showing = (attempt: string | null) => (this.about === EVERYWHERE || this.about === attempt ? this.lines : NONE);
}

export const note = new Note();
export const useNote = (attempt: string | null) => useSyncExternalStore(
  (changed) => { watching.add(changed); return () => watching.delete(changed); }, () => note.showing(attempt));
