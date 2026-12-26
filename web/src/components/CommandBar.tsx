import { type FormEvent, useEffect, useRef, useState } from "react";
import { announce, command, hear, useReport } from "../commands";
import { useExplore } from "../explore";
import { MicProblem, type Recording, hush, record } from "../voice";

/** Say or type what you want. The answer and any question back appear above the box. */
export function CommandBar() {
  const report = useReport();
  const exploring = useExplore().state !== null;
  const [text, setText] = useState("");
  const [recording, setRecording] = useState<Recording | null>(null);
  const starting = useRef(false);
  const box = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      hush();
      recording?.cancel();
    };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [recording]);

  const talk = async () => {
    if (recording) return recording.stop();
    if (starting.current) return;
    starting.current = true;
    try {
      const started = await record();
      setRecording(started);
      const sound = await started.sound;
      setRecording(null);
      starting.current = false;
      if (sound) await hear(sound);
    } catch (error) {
      announce(error instanceof MicProblem ? error.message : "Recording didn't work, so please type instead.");
      box.current?.focus();
    } finally {
      starting.current = false;
    }
  };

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
        {recording && <p>Listening. Press Escape to cancel.</p>}
        {!recording && report.heard && <p className="quiet" data-testid="heard">You asked: “{report.heard}”</p>}
        {!recording && report.busy && !report.heard && <p className="quiet">Working out what you said…</p>}
        {!recording && !report.busy && (report.message || report.question) && (
          <p data-testid="command-says">{[report.message, report.question?.text].filter(Boolean).join(" ")}</p>
        )}
        {!recording && !report.busy && choices && (
          <div className="actions">{choices.map(({ label, pick }) => <button key={label} onClick={pick}>{label}</button>)}</div>
        )}
      </div>
      <form className="command-row" onSubmit={send}>
        <button type="button" className={recording ? "talk is-live" : "talk"} onClick={talk}>{recording ? "Stop and send" : "Talk"}</button>
        <input ref={box} aria-label="Ask Tattva" value={text} maxLength={300} autoComplete="off" enterKeyHint="send"
          placeholder={`Or type, like “${exploring ? "why does that happen?" : "show the graph"}”`} onChange={(event) => setText(event.target.value)} />
        <button type="submit">Ask</button>
      </form>
      {report.understood && !report.busy && !recording && <p className="understood" data-testid="understood">{report.understood}</p>}
    </section>
  );
}
