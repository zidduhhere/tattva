import { type KeyboardEvent, useEffect, useRef } from "react";
import type { Evaluation, LineStatus } from "../api";

type Props = {
  lines: string[];
  evaluation: Evaluation | null;
  readOnly: boolean;
  onChange: (lines: string[]) => void;
  onSubmit: () => void;
};

const MARKS: Record<LineStatus, { sign: string; says: (n: number) => string } | null> = {
  correct: { sign: "✓", says: (n) => `Line ${n} is right` },
  incorrect: { sign: "✗", says: (n) => `Look at line ${n} again` },
  follows: { sign: "↳", says: (n) => `Line ${n} follows from your earlier line` },
  unchecked: { sign: "–", says: (n) => `Line ${n} was not checked` },
  cannot_judge: { sign: "?", says: (n) => `Line ${n} could not be read` },
  not_marked: null,
};

/** Typed working, in the student's own hand. Marks appear in the margin. */
export function WorkingEditor({ lines, evaluation, readOnly, onChange, onSubmit }: Props) {
  const inputs = useRef<(HTMLInputElement | null)[]>([]);
  const focusNext = useRef<number | null>(null);

  useEffect(() => {
    if (focusNext.current === null) return;
    inputs.current[focusNext.current]?.focus();
    focusNext.current = null;
  });

  const edit = (index: number, text: string) => onChange(lines.map((line, i) => (i === index ? text.replaceAll("^2", "²") : line)));

  const onKey = (event: KeyboardEvent, index: number) => {
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      onSubmit();
    } else if (event.key === "Enter") {
      event.preventDefault();
      if (lines[index + 1] !== "") onChange([...lines.slice(0, index + 1), "", ...lines.slice(index + 1)]);
      focusNext.current = index + 1;
      if (lines[index + 1] === "") inputs.current[index + 1]?.focus();
    } else if (event.key === "Backspace" && lines[index] === "" && lines.length > 1) {
      event.preventDefault();
      focusNext.current = Math.max(0, index - 1);
      onChange(lines.filter((_, i) => i !== index));
    }
  };

  return (
    <ol className="working">
      {lines.map((line, index) => {
        const marked = evaluation?.lines[index];
        const mark = marked && marked.text === line ? MARKS[marked.status] : null;
        const number = index + 1;
        const looksOff = mark !== null && marked?.status === "incorrect";
        return (
          <li key={index} className={looksOff ? "working-line is-wrong" : "working-line"}>
            <span className="margin">
              {mark && (
                <span role="img" data-testid={`mark-${number}`} aria-label={mark.says(number)}
                  className={`mark mark-${marked?.status}`}>{mark.sign}</span>
              )}
            </span>
            <input
              ref={(element) => { inputs.current[index] = element; }}
              aria-label={`Line ${number}`} aria-invalid={looksOff || undefined}
              value={line} readOnly={readOnly} maxLength={200} autoComplete="off" autoCapitalize="off" spellCheck={false}
              placeholder={index === 0 && lines.length === 1 ? "Write here, or tap to type" : undefined}
              onChange={(event) => edit(index, event.target.value)}
              onKeyDown={(event) => onKey(event, index)}
            />
            {marked?.note && mark && <p className="line-note">{marked.note}</p>}
          </li>
        );
      })}
    </ol>
  );
}
