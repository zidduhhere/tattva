import { useId } from "react";
import type { Activity, Content } from "../api";
import { NATURE, pretty } from "../words";
import { Equation } from "./Equation";

export type FormDraft = Record<string, string>;

type Props = { activity: Activity; draft: FormDraft; disabled: boolean; onChange: (draft: FormDraft) => void };

const whole = (text: string | undefined): number | null => {
  const tidy = (text ?? "").trim().replace(/[−–]/, "-");
  return /^[+-]?\d{1,6}$/.test(tidy) ? Number(tidy) : null;
};

/** The answer in the shape the marker expects, or null while something is missing. */
export function readForm(activity: Activity, draft: FormDraft): Content | null {
  const all = (...names: string[]) => {
    const numbers = names.map((name) => whole(draft[name]));
    return numbers.includes(null) ? null : { numbers: numbers as number[] };
  };
  switch (activity.kind) {
    case "standard_form": return all("a", "b", "c");
    case "factor_pair":
    case "factorisation": return all("p", "q");
    case "k_values": return draft.q?.trim() ? all("p", "q") : all("p");
    case "discriminant": {
      const number = whole(draft.d);
      return number === null ? null : { number };
    }
    case "verify_factorisation": return draft.choice ? { choice: draft.choice === "yes" } : null;
    case "x_axis_count": return draft.choice ? { choice: Number(draft.choice) } : null;
    case "root_nature": {
      if (!draft.choice || (activity.reason && !draft.reason)) return null;
      return { choice: draft.choice as "no_real", reason: draft.reason ? Number(draft.reason) : null };
    }
    case "k_range": {
      const bound = whole(draft.bound);
      return bound === null || !draft.op ? null : { op: draft.op as "<" | ">", bound };
    }
  }
  return null;
}

export function AnswerForm({ activity, draft, disabled, onChange }: Props) {
  const group = useId();
  const set = (name: string, value: string) => onChange({ ...draft, [name]: value });
  const box = (name: string, label: string) => (
    <input className="number-box" aria-label={label} inputMode="text" autoComplete="off" maxLength={7}
      value={draft[name] ?? ""} disabled={disabled} onChange={(event) => set(name, event.target.value)} />
  );
  const pick = (name: string, legend: string, options: [string, string][]) => (
    <fieldset className="choices" disabled={disabled}>
      <legend>{legend}</legend>
      {options.map(([value, label]) => (
        <label key={value}>
          <input type="radio" name={`${group}-${name}`} checked={draft[name] === value} onChange={() => set(name, value)} />
          <span>{label}</span>
        </label>
      ))}
    </fieldset>
  );

  switch (activity.kind) {
    case "standard_form":
      return <div className="answer-row">{["a", "b", "c"].map((n) => <label key={n}><i>{n}</i> = {box(n, n)}</label>)}</div>;
    case "factor_pair":
      return <div className="answer-row">{box("p", "First number")}<span>and</span>{box("q", "Second number")}</div>;
    case "factorisation":
      return <div className="answer-row">(<i>x</i> + {box("p", "First number")})(<i>x</i> + {box("q", "Second number")})</div>;
    case "k_values":
      return (
        <div className="answer-row"><i>k</i> = {box("p", "First value of k")}<span>or</span>
          {box("q", "Second value of k, if there is one")}<span className="quiet">Leave the second box empty if there is only one.</span></div>
      );
    case "discriminant":
      return <div className="answer-row"><i>D</i> = {box("d", "D")}</div>;
    case "verify_factorisation": {
      const [p, q] = activity.proposed!;
      const bracket = (n: number) => `(x ${n < 0 ? "-" : "+"} ${Math.abs(n)})`;
      return <><p><Equation text={bracket(p) + bracket(q)} /></p>
        {pick("choice", "Are they correct?", [["yes", "Yes"], ["no", "No"]])}</>;
    }
    case "x_axis_count":
      return pick("choice", "How many times does it meet the x-axis?", [["0", "Never"], ["1", "Once"], ["2", "Twice"]]);
    case "root_nature":
      return <>{pick("choice", "What kind of roots?", Object.entries(NATURE))}
        {activity.reason && pick("reason", activity.reason.question,
          activity.reason.choices.map((choice, index) => [String(index), pretty(choice)]))}</>;
    case "k_range":
      return (
        <div className="answer-row"><i>k</i>
          <select aria-label="Less than or greater than" value={draft.op ?? ""} disabled={disabled}
            onChange={(event) => set("op", event.target.value)}>
            <option value="" disabled>choose</option><option value="<">&lt; less than</option><option value=">">&gt; greater than</option>
          </select>{box("bound", "Number")}</div>
      );
  }
  return <p>This question can't be shown yet.</p>;
}
