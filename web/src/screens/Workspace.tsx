import { type MouseEvent, useEffect, useLayoutEffect, useRef, useState } from "react";
import { type Content, type SessionView, api } from "../api";
import { AnswerForm, type FormDraft, readForm } from "../components/AnswerForm";
import { press } from "../commands";
import { Dock } from "../components/Dock";
import { Equation } from "../components/Equation";
import { Explanation } from "../components/Explanation";
import { GraphPanel } from "../components/GraphPanel";
import { Hand, Title } from "../components/Hand";
import type { Item } from "../components/Menu";
import { Page } from "../components/Page";
import { Notice } from "../components/Notice";
import { Recap } from "../components/Recap";
import { TopBar } from "../components/TopBar";
import { WorkingEditor } from "../components/WorkingEditor";
import { Note } from "../components/Written";
import { isWorking, picture, workBottom } from "../ink";
import { lesson, useLesson } from "../lesson";
import { endMessage, endTitle, nudge, pretty, recapTitle } from "../words";

const ROOM_TO_WORK = 240;       // page units left free under a question
const LEFT_COLUMN = 744;
const READ = "I read your writing as this. Fix anything I got wrong, then check it.";
const UNREADABLE = "I couldn't read that. Tap the page to type it instead.";
const NO_LINES = "Write at least one line first.", NO_NUMBERS = "Fill in your answer with whole numbers first.";

const BUSY = "I can only read a few pages a minute. Check it again in a moment, or tap the page to type.";
const NEXT = "Say “next” when you're ready.";
const HOME: Item = { label: "Go home", pick: () => press("navigate_back", {}) };

type Draft = string[] | FormDraft;

/** What to show in the working area: unsent changes first, then the last answer sent. */
function initialDraft(view: SessionView): Draft {
  const typed = view.activity?.kind === "roots";
  const saved = view.draft;
  if (typed && Array.isArray(saved) && saved.length > 0) return saved as string[];
  if (!typed && saved && !Array.isArray(saved)) return saved as FormDraft;
  if (!typed) return {};
  const sent = view.attempt?.content;
  return sent && "lines" in sent ? sent.lines : [""];
}

function useCountdown(view: SessionView | null) {
  const [left, setLeft] = useState<number | null>(null);
  useEffect(() => {
    setLeft(view?.remaining_s ?? null);
    if (view?.status !== "active" || view.phase === "pending" || view.remaining_s === null) return;
    const tick = window.setInterval(() => { if (!document.hidden) setLeft((s) => (s ? s - 1 : 0)); }, 1000);
    return () => window.clearInterval(tick);
  }, [view]);
  return left;
}

export function Workspace({ id }: { id: string }) {
  const state = useLesson();
  const view = state.view?.session_id === id ? state.view : null;
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    // A command may have opened this lesson already.
    if (lesson.state.view?.session_id !== id) lesson.open(id).catch((error: Error) => setProblem(error.message));
    return () => lesson.leave(id);
  }, [id]);

  if (!view) {
    return <Notice title="Your lesson">{problem ? <p role="alert" className="problem">{problem}</p> : <p>Opening your lesson…</p>}</Notice>;
  }
  if (view.status === "paused") {
    return (
      <Notice title="Lesson paused" waiting="Say “carry on” when you're ready."
        more={[{ label: "Carry on", pick: () => void lesson.open(id).catch((error: Error) => setProblem(error.message)) }, HOME]}>
        <p>Your work and your place are saved.</p>
        {problem && <p role="alert" className="problem">{problem}</p>}
      </Notice>
    );
  }
  if (view.phase === "done") {
    const again = view.outcome === "achieved" || view.goal === "learn";
    return (
      <Notice title={endTitle(view)} waiting={again ? "Say “next” for another question, or “go home”." : "Say “go home” when you're ready."}
        more={[...(again ? [{ label: "Next question", pick: () => press("next_activity", {}), disabled: state.busy }] : []), HOME]}>
        <p>{endMessage(view)}</p>
        {problem && <p role="alert" className="problem">{problem}</p>}
      </Notice>
    );
  }
  return <OpenLesson key={view.attempt!.id} view={view} />;
}

function OpenLesson({ view }: { view: SessionView }) {
  const { busy, problem, curve, history } = useLesson();
  const activity = view.activity!;
  const attempt = view.attempt!;
  const typed = activity.kind === "roots";
  const [draft, setDraft] = useState<Draft>(() => initialDraft(view));
  const [nothingYet, setNothingYet] = useState(false);
  const [reading, setReading] = useState<"now" | "done" | "failed" | "busy" | null>(null);
  const givenUp = useRef("");                                     // the ink that couldn't be read
  const drafts = useRef(new Map<number, Draft>());                // the lines before and after each reading, for undo
  const left = useCountdown(view);
  const { graph, explanation } = history.present;
  const open = view.phase === "attempting" || view.phase === "reflection";
  const unread = view.phase !== "recap" && attempt.evaluation?.result === "cannot_judge";

  const change = (next: Draft) => {
    setDraft(next);
    setNothingYet(false);
    lesson.save({ draft: next });
  };

  const area = useRef<HTMLDivElement>(null);
  const { ink, reads } = history.present;
  const shown = useRef(reads);
  const justRead = useRef(false);                                 // false when undo or redo changed the lines
  useLayoutEffect(() => {
    if (shown.current === reads) return;
    drafts.current.set(shown.current, draft);
    shown.current = reads;
    const lines = drafts.current.get(reads);
    setReading(justRead.current ? "done" : null);
    justRead.current = false;
    if (open && lines) change(lines);
  }, [reads]);

  /** Turn ink into lines. The student sees them before anything is marked. */
  const read = async (ids: string[], lines: string[]): Promise<string> => {
    setReading("now");
    setNothingYet(false);
    try {
      const found = await api.read(await picture(ink.filter(({ id }) => ids.includes(id))));
      if (lesson.state.view?.attempt?.id !== attempt.id) return "";
      drafts.current.set(lesson.state.history.present.reads + 1, [...lines, ...found.map((line) => line.replaceAll("^2", "²"))]);
      justRead.current = true;
      lesson.dispatch({ type: "read", ids });
      return READ;
    } catch (error) {
      if ((error as Error).message === "reading_busy") {
        setReading("busy");
        return BUSY;
      }
      givenUp.current = ids.join();
      setReading("failed");
      return UNREADABLE;
    }
  };

  /** Send the work, or read it first. Says what happened, for a student who asked aloud. */
  const submit = async (): Promise<string> => {
    if (!open || busy || reading === "now") return "";
    const lines = typed ? (draft as string[]).filter((line) => line.trim()) : [];
    const ids = typed ? ink.filter(isWorking({ top: area.current!.offsetTop, right: LEFT_COLUMN })).map(({ id }) => id) : [];
    // Ink that couldn't be read doesn't stop typed work from being checked.
    if (ids.length > 0 && !(lines.length > 0 && givenUp.current === ids.join())) return read(ids, lines);
    setReading(null);
    const content: Content | null = typed ? (lines.length ? { lines } : null) : readForm(activity, draft as FormDraft);
    if (!content) {
      setNothingYet(true);
      return typed ? NO_LINES : NO_NUMBERS;
    }
    if (typed) setDraft(lines);
    await lesson.submit(content);
    const after = lesson.state.view;
    if (!after || lesson.state.problem) return lesson.state.problem ?? "";
    return after.phase === "recap" ? `${recapTitle(after)}. ${NEXT}` : nudge(after);
  };
  const begun = ink.length > 0 || (typed ? (draft as string[]).some((line) => line.trim()) : Object.keys(draft).length > 0);
  const latest = useRef({ submit, begun });
  latest.current = { submit, begun };
  useEffect(() => {
    lesson.check = () => latest.current.submit();
    lesson.begun = () => latest.current.begun;
    return () => { lesson.check = lesson.begun = null; };
  }, []);

  const [areaHeight, setAreaHeight] = useState(ROOM_TO_WORK);
  useLayoutEffect(() => {
    const top = area.current!.offsetTop;
    setAreaHeight(workBottom(ink, { top, height: ROOM_TO_WORK, right: LEFT_COLUMN }) - top);
  }, [ink, view]);

  /** The whole space is the student's. A tap anywhere in it carries on typing on the last line. */
  const startTyping = (event: MouseEvent) => {
    if (typed && event.target === event.currentTarget) [...area.current!.querySelectorAll("input")].at(-1)?.focus();
  };

  const hints = attempt.hints;
  const recap = view.phase === "recap";
  const more: Item[] = [
    ...(recap ? [{ label: "Next question", pick: () => press("next_activity", {}), disabled: busy }] : [
      { label: "Check my work", pick: () => void submit(), disabled: !open || busy || reading === "now" },
      { label: hints.length ? "Give me another hint" : "Give me a hint", pick: () => press("request_hint", {}), disabled: !open || busy || hints.length >= 5 }]),
    ...(curve && !graph ? [{
      label: "Show the graph", pick: () => press("show_graph", { source: null, position: "beside" }),
      disabled: view.graph_locked || busy || view.phase === "pending",
      note: view.graph_locked ? "After your prediction" : open && !attempt.assisted ? "This will count as done with help" : undefined }] : []),
    { label: "Explain this skill", pick: () => press("explain_unit", { unit: activity.unit }), disabled: explanation !== null || recap || busy },
    { label: "Show the solution", pick: () => press("show_solution", {}), disabled: !open || busy },
    ...(explanation ? [
      { label: "Read the explanation aloud", pick: () => press("read_aloud", { target: "explanation" }) },
      { label: "Close the explanation", pick: () => press("hide_component", { target: "explanation" }) }] : []),
    ...(graph ? [{ label: "Close the graph", pick: () => press("hide_component", { target: "graph" }) }] : []),
    { label: "Read the question aloud", pick: () => press("read_aloud", { target: "question" }) },
    { label: "Pause", pick: () => press("pause_session", {}) },
  ];

  return (
    <>
      <TopBar title="Quadratic equations" more={more} undo={{ back: history.past.length > 0, forward: history.future.length > 0 }} />
      <Page ink={ink} onDraw={(stroke) => lesson.dispatch({ type: "draw", stroke })} onErase={(ids) => lesson.dispatch({ type: "erase", ids })}>
        <section className="column" aria-labelledby="question">
          <h1 id="question" className="hand-title" tabIndex={-1} onPointerDown={() => lesson.select("question")}>
            <Title>{pretty(activity.prompt)}</Title></h1>
          <p className="question-equation" aria-label={activity.accessible_prompt}><Equation text={activity.equation} large /></p>
          {attempt.repeat && <p className="quiet">You've seen this one before, so it's for practice.</p>}

          <div ref={area} className="work" style={{ minHeight: areaHeight }} onClick={startTyping}>
            {typed
              ? <WorkingEditor lines={draft as string[]} evaluation={attempt.evaluation} readOnly={!open} onChange={change} onSubmit={() => void submit()} />
              : <AnswerForm activity={activity} draft={draft as FormDraft} disabled={!open} onChange={change} />}
          </div>

          <div className="said" aria-live="polite">
            {nothingYet && <p>{typed ? NO_LINES : NO_NUMBERS}</p>}
            {reading === "now" && <p>Reading your writing…</p>}
            {reading === "done" && <p>{READ}</p>}
            {reading === "busy" && <p>{BUSY}</p>}
            {reading === "failed" && <p>{UNREADABLE}</p>}
            {unread && <p>I couldn't read all of that. This hasn't counted against you.</p>}
            {view.phase === "reflection" && !unread && <><p>{nudge(view)}</p><p>{pretty(attempt.probe ?? "")}</p></>}
            {view.phase === "pending" && <p>Your work is saved. It will be checked in a moment.</p>}
          </div>
          {problem && <p role="alert" className="problem">{problem}{" "}
            {problem.includes("another tab") && <button onClick={() => void lesson.refresh()}>Refresh</button>}</p>}
          {!recap && hints.length > 0 && (
            <ol className="hints" aria-live="polite">{hints.map((hint) => <li key={hint}><Hand>{pretty(hint)}</Hand></li>)}</ol>
          )}
          {recap && <Recap view={view} />}
          {graph === "below" && <GraphPanel />}
        </section>

        <aside className="column" aria-label="Graph and help">
          {graph === "beside" && <GraphPanel />}
          {explanation && <Explanation unit={explanation} />}
          <Note attempt={attempt.id} />
        </aside>
      </Page>
      <p className="aside">
        {left !== null && <span>{left >= 60 ? `${Math.ceil(left / 60)} min left` : `${left} s left`}</span>}
        {view.sample && <span className="tag">Sample data</span>}
      </p>
      <Dock waiting={recap ? NEXT : undefined} />
    </>
  );
}
