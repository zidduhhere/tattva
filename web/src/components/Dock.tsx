import { type FormEvent, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { command, useReport } from "../commands";
import { useExplore } from "../explore";
import type { Tool } from "../ink";
import { useLesson } from "../lesson";
import { end, mute, start, useLive } from "../live";
import { pickUp, useTool } from "../tool";
import { useSharing } from "../look";
import { hush, useSaying } from "../voice";
import { Icon } from "./Icon";

const TOOLS: [Exclude<Tool, "none">, string, string][] = [
  ["pen", "Pen", "p"], ["highlighter", "Highlighter", "h"], ["eraser", "Eraser", "e"]];
const SHOWN_MS = 8000;
let typing = false;             // stays open from one screen to the next
const watching = new Set<() => void>();
const showTyping = (open: boolean) => { typing = open; watching.forEach((changed) => changed()); };
export const toggleTyping = () => showTyping(!typing);
export const useTyping = () => useSyncExternalStore((changed) => { watching.add(changed); return () => watching.delete(changed); }, () => typing);

/** What Tattva says, with the highlighter on the word being spoken. */
function Said({ text }: { text: string }) {
  const { text: spoken, from, to } = useSaying();
  if (spoken !== text) return <span>{text}</span>;
  return <span>{text.slice(0, from)}<mark>{text.slice(from, to)}</mark>{text.slice(to)}</span>;
}

/** The tools, and what Tattva says as a subtitle. `waiting` stays up when nothing else is being said. */
export function Dock({ waiting }: { waiting?: string }) {
  const report = useReport();
  const exploring = useExplore().state !== null;
  const inLesson = useLesson().view !== null;
  const tool = useTool();
  const open = useTyping();
  const first = useRef(true);
  const [text, setText] = useState("");
  const live = useLive();
  const sharing = useSharing();
  const box = useRef<HTMLInputElement>(null);

  const showBox = (show: boolean) => { showTyping(show); if (show) box.current?.focus(); };
  // Focus the box when it opens, but not when a new screen brings it along.
  useEffect(() => { if (open && !first.current) box.current?.focus(); first.current = false; }, [open]);

  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") hush();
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
  }, []);

  const talk = async () => {
    if (live.state !== "off") return end();
    if (!(await start())) showBox(true);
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
  const shown = old !== report;
  const line = (shown && answer) || waiting;

  return (
    <section className="dock" aria-label="Ask Tattva">
      <div className="subtitle" aria-live="polite">
        {live.words ? <p className="hearing" data-testid="hearing" aria-hidden="true"><span>{live.words}</span></p> : <>
          {shown && report.heard && <p className="quiet" data-testid="heard"><span>You: {report.heard}</span></p>}
          {shown && report.busy && report.heard && report.message && <p data-testid="doing"><span>{report.message}</span></p>}
          {shown && report.busy && !report.heard && <p className="quiet"><span>Working out what you said…</span></p>}
          {!report.busy && line && <p data-testid="command-says"><Said text={line} /></p>}
          {!report.busy && choices && (
            <div className="actions">{choices.map(({ label, pick }) => <button key={label} onClick={pick}>{label}</button>)}</div>
          )}
        </>}
      </div>
      {open && (
        <form className="ask-row" onSubmit={send}>
          <input ref={box} aria-label="Ask Tattva" value={text} maxLength={300} autoComplete="off" enterKeyHint="send"
            placeholder={`Ask for something, like “${exploring ? "why does that happen?" : inLesson ? "show the graph" : "carry on"}”`} onChange={(event) => setText(event.target.value)} />
          <button type="submit">Ask</button>
        </form>
      )}
        <div className="toolbar" role="group" aria-label="Tools">
          {TOOLS.map(([name, label, letter]) => (
            <button key={name} className="tool" aria-label={label} title={`${label} (${letter.toUpperCase()})`} aria-pressed={tool === name}
              onClick={() => pickUp(name)}><Icon name={name} /></button>
          ))}
          <span className="tool-gap" />
          <button className={live.state === "off" ? "talk" : `talk is-live${live.words ? " is-hearing" : ""}`}
            aria-label={live.state === "off" ? "Talk" : "End the conversation"}
            title={live.state !== "off" ? "End the conversation" : inLesson ? "Talk: “check my work”, “give me a hint”, “show the graph”" : "Talk"}
            onClick={talk}><Icon name="voice" /></button>
          {live.state === "on" && (
            <button className="mute" aria-label={live.muted ? "Unmute" : "Mute"} title={live.muted ? "Unmute" : "Mute"}
              onClick={() => mute(!live.muted)}><Icon name={live.muted ? "muted" : "microphone"} /></button>
          )}
          {live.state === "on" && sharing && (
            <span className="sees" role="img" aria-label="Tattva can see what you just did" title="Tattva can see what you just did on the page"><Icon name="eye" /></span>
          )}
        </div>
    </section>
  );
}
