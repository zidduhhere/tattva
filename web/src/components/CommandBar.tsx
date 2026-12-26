import { type FormEvent, useState } from "react";
import { command, useReport } from "../commands";

/** Type what you want. The answer and any question back appear above the box. */
export function CommandBar() {
  const report = useReport();
  const [text, setText] = useState("");

  const send = (event: FormEvent) => {
    event.preventDefault();
    if (!text.trim()) return;
    void command.ask(text.trim());
    setText("");
  };

  const choices = report.question?.choices.map(({ label }, index) => ({ label, pick: () => command.choose(index) }))
    ?? report.examples?.map((label) => ({ label, pick: () => command.ask(label) }));

  return (
    <section className="command" aria-label="Ask Tattva">
      <div className="command-reply" aria-live="polite">
        {report.busy && report.heard && <p className="quiet">Working on “{report.heard}”</p>}
        {!report.busy && (report.message || report.question) && (
          <p data-testid="command-says">{[report.message, report.question?.text].filter(Boolean).join(" ")}</p>
        )}
        {!report.busy && choices && (
          <div className="actions">{choices.map(({ label, pick }) => <button key={label} onClick={pick}>{label}</button>)}</div>
        )}
      </div>
      <form className="command-row" onSubmit={send}>
        <input aria-label="Ask Tattva" value={text} maxLength={300} autoComplete="off" enterKeyHint="send"
          placeholder="Ask for something, like “show the graph”" onChange={(event) => setText(event.target.value)} />
        <button type="submit">Ask</button>
      </form>
      {report.understood && !report.busy && <p className="understood" data-testid="understood">{report.understood}</p>}
    </section>
  );
}
