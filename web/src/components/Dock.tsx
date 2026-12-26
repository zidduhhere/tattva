import { type FormEvent, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { announce, command, hear, useReport } from "../commands";
import { useExplore } from "../explore";
import type { Tool } from "../ink";
import { useLesson } from "../lesson";
import { pickUp, useTool } from "../tool";
import { MicProblem, type Recording, hush, record } from "../voice";
import { Icon } from "./Icon";

const TOOLS: [Exclude<Tool, "none">, string, string][] = [
  ["pen", "Pen", "p"], ["highlighter", "Highlighter", "h"], ["eraser", "Eraser", "e"]];
const SHOWN_MS = 8000;
let typing = false;             // stays open from one screen to the next
const watching = new Set<() => void>();
const showTyping = (open: boolean) => { typing = open; watching.forEach((changed) => changed()); };
export const toggleTyping = () => showTyping(!typing);
export const useTyping = () => useSyncExternalStore((changed) => { watching.add(changed); return () => watching.delete(changed); }, () => typing);

/** The tools, and what Tattva says back. */
export function Dock() {
  const report = useReport();
  const exploring = useExplore().state !== null;
  const inLesson = useLesson().view !== null;
  const tool = useTool();
  const open = useTyping();
  const first = useRef(true);
  const [text, setText] = useState("");
  const [recording, setRecording] = useState<Recording | null>(null);
  const starting = useRef(false);
  const box = useRef<HTMLInputElement>(null);

  const showBox = (show: boolean) => { showTyping(show); if (show) box.current?.focus(); };
  // Focus the box when it opens, but not when a new screen brings it along.
  useEffect(() => { if (open && !first.current) box.current?.focus(); first.current = false; }, [open]);

  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        hush();
        recording?.cancel();
      }
      const writing = (event.target as Element).closest?.("input, select, textarea");
      if (writing || event.metaKey || event.ctrlKey || event.altKey) return;
      const picked = TOOLS.find(([, , letter]) => letter === event.key);
      if (picked) pickUp(picked[0]);
      if (event.key === "/") {
        event.preventDefault();
        showBox(true);
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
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
      showBox(true);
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
  const answer = [report.message, report.question?.text].filter(Boolean).join(" ");
  // What was said clears away by itself, unless it is waiting for an answer.
  const [old, setOld] = useState<typeof report | null>(null);
  useEffect(() => {
    if (report.busy || report.question || report.examples) return;
    const timer = window.setTimeout(() => setOld(report), SHOWN_MS);
    return () => window.clearTimeout(timer);
  }, [report]);
  const talking = recording || report.heard || report.busy || answer;

  const shown = recording || old !== report;

  return (
    <section className="dock" aria-label="Ask Tattva">
      <div className={talking && shown ? "reply" : "reply is-empty"} aria-live="polite">
        {shown && <>
        {recording && <p>Listening. Press Escape to cancel.</p>}
        {!recording && report.heard && <p className="quiet" data-testid="heard">You asked: “{report.heard}”</p>}
        {!recording && report.busy && !report.heard && <p className="quiet">Working out what you said…</p>}
        {!recording && !report.busy && answer && <p data-testid="command-says">{answer}</p>}
        {!recording && !report.busy && choices && (
          <div className="actions">{choices.map(({ label, pick }) => <button key={label} onClick={pick}>{label}</button>)}</div>
        )}
        {report.understood && !report.busy && !recording && <p className="quiet understood" data-testid="understood">{report.understood}</p>}
        </>}
      </div>
      {open && (
        <form className="ask-row" onSubmit={send}>
          <input ref={box} aria-label="Ask Tattva" value={text} maxLength={300} autoComplete="off" enterKeyHint="send"
            placeholder={`Ask for something, like “${exploring ? "why does that happen?" : inLesson ? "show the graph" : "I have 20 minutes"}”`} onChange={(event) => setText(event.target.value)} />
          <button type="submit">Ask</button>
        </form>
      )}
        <div className="toolbar" role="group" aria-label="Tools">
          {TOOLS.map(([name, label, letter]) => (
            <button key={name} className="tool" aria-label={label} title={`${label} (${letter.toUpperCase()})`} aria-pressed={tool === name}
              onClick={() => pickUp(name)}><Icon name={name} /></button>
          ))}
          <span className="tool-gap" />
          <button className={recording ? "talk is-live" : "talk"} aria-label={recording ? "Stop and send" : "Talk"}
            title={recording ? "Stop and send" : inLesson ? "Talk: “check my work”, “give me a hint”, “show the graph”" : "Talk"} onClick={talk}><Icon name="voice" /></button>
        </div>
    </section>
  );
}
