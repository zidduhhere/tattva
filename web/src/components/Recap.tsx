import { useEffect, useRef } from "react";
import type { SessionView } from "../api";
import { NATURE, cause, pretty, recapTitle } from "../words";
import { Hand, Title } from "./Hand";

function answerText(kind: string, answer: unknown): string {
  if (kind === "roots") return (answer as number[]).map((root) => `x = ${root}`).join(" or ");
  if (kind === "k_values") return (answer as number[]).map((value) => `k = ${value}`).join(" or ");
  if (kind === "standard_form") {
    const [a, b, c] = answer as number[];
    return `a = ${a}, b = ${b}, c = ${c}`;
  }
  if (kind === "factorisation") {
    return (answer as number[]).map((n) => `(x ${n < 0 ? "-" : "+"} ${Math.abs(n)})`).join("");
  }
  if (kind === "factor_pair") return (answer as number[]).join(" and ");
  if (kind === "discriminant") return `D = ${answer}`;
  if (kind === "k_range") {
    const range = answer as { op: string; bound: number };
    return `k ${range.op} ${range.bound}`;
  }
  if (kind === "root_nature") return NATURE[answer as string]!;
  if (kind === "verify_factorisation") return answer ? "Yes, they are correct" : "No, they are not correct";
  return ["Never", "Once", "Twice"][answer as number] ?? String(answer);
}

export function Recap({ view }: { view: SessionView }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), [view.attempt?.id]);
  const error = view.attempt?.evaluation?.first_error;
  const solution = view.solution!;
  return (
    <section className="recap" aria-live="polite">
      <h2 ref={heading} tabIndex={-1}><Title>{recapTitle(view)}</Title></h2>
      {error && <p>{cause(error.error)}</p>}
      <div className="solution" data-testid="solution">
        <ol>{solution.steps.map((step) => <li key={step}><Hand>{pretty(step)}</Hand></li>)}</ol>
        <p className="answer"><Title under={99} twice>{pretty(answerText(view.activity!.kind, solution.answer))}</Title></p>
        {solution.reason && <p>{pretty(solution.reason)}</p>}
      </div>
      {view.attempt?.assisted && <p className="quiet">You had some help on this one, so try the next on your own.</p>}
    </section>
  );
}
