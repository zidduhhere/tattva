/** Words shown to the student that depend on codes from the server. */
import type { SessionView } from "./api";

export const unitName = (id: string) => {
  if (id === "root_nature") return "Nature of roots";
  const words = id.replaceAll("_", " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
};

/** Plain text from the content files, with ^2 shown as a raised 2. */
export const pretty = (text: string) => text.replaceAll("^2", "²").replaceAll("+/-", "±").replace(/sqrt\((\w+)\)/g, "√$1").replace(/ - |(?<=[\s(=]|^)-(?=[\dxb(])/g, (m) => m.replace("-", "−"));

/** Said while the student can still correct it, so it points without telling. */
export function nudge(view: SessionView): string {
  const error = view.attempt?.evaluation?.first_error;
  if (!error) return "";
  if (error.error === "lost_root") return "What you have is right, but there is more to find.";
  if (error.error === "no_answer") return "You're on track. Finish by giving the values of x.";
  if (error.error === "wrong_reason") return "Your answer is right. Think again about the reason.";
  if (error.line === null) return "That isn't right yet.";
  const from = error.line === 1 ? "the question" : "the line above";
  const gap = error.after_gap ? " I couldn't read the line in between." : "";
  return `Line ${error.line} doesn't follow from ${from}.${gap}`;
}

const CAUSES: Record<string, string> = {
  root_sign: "The signs were swapped. If x − 2 = 0, then x is 2, not −2.",
  wrong_root: "A value didn't match the bracket it came from.",
  lost_root: "One value of x was missing.",
  no_answer: "The working stopped before giving the values of x.",
  factorisation_slip: "The brackets multiply out to a different equation.",
  rearrangement_slip: "A term changed while the equation was being rearranged.",
  wrong_reason: "The answer was right, but the reason wasn't.",
};
export const cause = (error: string) => CAUSES[error] ?? "Compare your answer with the solution below.";

export function recapTitle(view: SessionView): string {
  const attempt = view.attempt;
  if (!attempt?.evaluation || attempt.evaluation.result === "cannot_judge") return "Here's how it works";
  if (attempt.evaluation.result !== "correct") return "Let's look at it together";
  return attempt.revision > 1 ? "You fixed it" : "All correct";
}

export function endTitle(view: SessionView): string {
  if (view.outcome === "achieved") return "Goal reached";
  if (view.outcome === "resolved_unverified") return "Glad that's clear";
  return view.end_reason === "no_time" ? "Time's up for today" : "Lesson finished";
}

export function endMessage(view: SessionView): string {
  if (view.end_reason === "no_more_questions") return "You've used every question on this skill for now.";
  if (view.outcome === "achieved") return "You solved a follow-up question on this skill.";
  if (view.outcome === "partial") return "You made a start. Your work is saved, and you can come back to this skill any time.";
  if (view.outcome === "resolved_unverified") return "Try a question on it when you're ready, to be sure.";
  return "Nothing was checked this time. Start again whenever you like.";
}

export const NATURE: Record<string, string> = {
  two_distinct: "Two different real roots",
  one_repeated: "One repeated real root",
  no_real: "No real roots",
};

export function when(iso: string): string {
  const day = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const days = Math.round((day(new Date()) - day(new Date(iso))) / 86_400_000);
  if (days <= 0) return "today";
  return days === 1 ? "yesterday" : `${days} days ago`;
}
