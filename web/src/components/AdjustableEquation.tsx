import type { Coefficient, Coeffs } from "../maths";
import { equationText } from "../maths";

type Props = {
  coeffs: Coeffs;
  adjustable: Coefficient[];
  onUnlock: (coefficient: Coefficient) => void;
  onSet: (coefficient: Coefficient, value: number) => void;
};

/** The student's own copy of the equation. Any number in it can be changed. */
export function AdjustableEquation({ coeffs, adjustable, onUnlock, onSet }: Props) {
  const show = (n: number) => String(n).replace("-", "−");
  const number = (name: Coefficient, first: boolean) => {
    const value = coeffs[name];
    const sign = first ? "" : value < 0 ? " − " : " + ";
    if (!adjustable.includes(name)) {
      return (
        <>{sign}<button className="number" aria-label={`Change ${name}, now ${show(value)}`} onClick={() => onUnlock(name)}>
          {first ? show(value) : Math.abs(value)}</button></>
      );
    }
    const step = (by: number) => onSet(name, value + by || (name === "a" ? by : 0));
    return (
      <>{sign}
        <span className="stepper">
          <button aria-label={`Increase ${name}`} onClick={() => step(1)}>▲</button>
          <output aria-label={`${name} is ${show(value)}`}>{first ? show(value) : Math.abs(value)}</output>
          <button aria-label={`Decrease ${name}`} onClick={() => step(-1)}>▼</button>
        </span></>
    );
  };
  return (
    <div className="adjustable" role="group" data-testid="exploring" aria-label={equationText(coeffs)}>
      {number("a", true)}<i>x</i><sup>2</sup>{number("b", false)}<i>x</i>{number("c", false)} = 0
    </div>
  );
}
