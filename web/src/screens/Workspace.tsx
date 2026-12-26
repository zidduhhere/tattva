import { useEffect, useMemo, useReducer, useRef, useState } from "react";
import type { Content, SessionView } from "../api";
import { AnswerForm, type FormDraft, readForm } from "../components/AnswerForm";
import { Equation } from "../components/Equation";
import { GraphPanel } from "../components/GraphPanel";
import { Recap } from "../components/Recap";
import { WorkingEditor } from "../components/WorkingEditor";
import { controlsFor, parseEquation } from "../maths";
import { goTo } from "../route";
import { type Lesson, useLesson } from "../useLesson";
import { endMessage, endTitle, nudge, pretty, unitName } from "../words";
import { open as openLayout, reduce } from "../workspace";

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
  const lesson = useLesson(id);
  const { view, problem } = lesson;
  if (!view) {
    return <div className="page">{problem ? <p role="alert" className="problem">{problem}</p> : <p>Opening your lesson…</p>}</div>;
  }
  if (view.status === "paused") {
    return (
      <div className="page notice">
        <h1>Lesson paused</h1>
        <p>Your work and your place are saved.</p>
        <div className="actions">
          <button className="primary" onClick={() => lesson.act("resume")}>Carry on</button>
          <button onClick={() => goTo("/")}>Back to home</button>
        </div>
      </div>
    );
  }
  if (view.phase === "done") {
    return (
      <div className="page notice">
        <h1>{endTitle(view)}</h1>
        <p>{endMessage(view)}</p>
        {problem && <p role="alert" className="problem">{problem}</p>}
        <div className="actions">
          <button className="primary" onClick={() => goTo("/")}>Back to home</button>
          {view.outcome === "achieved" && <button disabled={lesson.busy} onClick={() => lesson.act("next")}>Practise more</button>}
        </div>
      </div>
    );
  }
  return <OpenLesson key={view.attempt!.id} lesson={lesson} view={view} />;
}

function OpenLesson({ lesson, view }: { lesson: Lesson; view: SessionView }) {
  const activity = view.activity!;
  const attempt = view.attempt!;
  const typed = activity.kind === "roots";
  const [draft, setDraft] = useState<Draft>(() => initialDraft(view));
  const [nothingYet, setNothingYet] = useState(false);
  const left = useCountdown(view);
  const curve = useMemo(() => parseEquation(activity.equation), [activity.equation]);
  const [history, dispatch] = useReducer(reduce, view.layout,
    (saved) => openLayout(saved, curve ? controlsFor(curve, view.controls) : undefined));
  const { save } = lesson;
  const firstLayout = useRef(history.present);
  useEffect(() => {
    if (history.present !== firstLayout.current && !history.dragFrom) save({ layout: history.present });
  }, [history, save]);

  const showGraph = async (position: "beside" | "below" = "beside") => {
    if (curve && await lesson.graphOpened()) dispatch({ type: "openGraph", position, coeffs: curve });
  };
  const graph = curve && history.present.graph && <GraphPanel history={history} original={curve} dispatch={dispatch} />;
  const open = view.phase === "attempting" || view.phase === "reflection";
  const unread = view.phase !== "recap" && attempt.evaluation?.result === "cannot_judge";

  const change = (next: Draft) => {
    setDraft(next);
    setNothingYet(false);
    lesson.save({ draft: next });
  };

  const submit = async () => {
    if (!open || lesson.busy) return;
    const lines = typed ? (draft as string[]).filter((line) => line.trim()) : [];
    const content: Content | null = typed ? (lines.length ? { lines } : null) : readForm(activity, draft as FormDraft);
    if (!content) {
      setNothingYet(true);
      return;
    }
    if (typed) setDraft(lines);
    await lesson.submit(content);
  };

  return (
    <div className="spread">
      <section className="page left-page" aria-labelledby="question">
        <div className="page-top">
          <span>{unitName(activity.unit)}{view.sample && <span className="tag">Sample data</span>}</span>
          {left !== null && <span className="time">{left >= 60 ? `${Math.ceil(left / 60)} min left` : `${left} s left`}</span>}
          <button onClick={() => lesson.act("pause")}>Pause</button>
        </div>
        <h1 id="question" className="question">{pretty(activity.prompt)}</h1>
        <p className="question-equation" aria-label={activity.accessible_prompt}><Equation text={activity.equation} large /></p>
        {attempt.repeat && <p className="quiet">You've seen this one before, so it's for practice.</p>}

        {typed
          ? <WorkingEditor lines={draft as string[]} evaluation={attempt.evaluation} readOnly={!open} onChange={change} onSubmit={submit} />
          : <AnswerForm activity={activity} draft={draft as FormDraft} disabled={!open} onChange={change} />}

        <div aria-live="polite">
          {nothingYet && <p className="nudge">{typed ? "Write at least one line first." : "Fill in your answer with whole numbers first."}</p>}
          {unread && <p className="nudge">I couldn't read all of that. This hasn't counted against you.</p>}
          {view.phase === "reflection" && !unread && (
            <div className="nudge"><p><strong>{nudge(view)}</strong></p><p>{pretty(attempt.probe ?? "")}</p></div>
          )}
          {view.phase === "pending" && <p className="nudge">Your work is saved. It will be checked in a moment.</p>}
        </div>
        {lesson.problem && <p role="alert" className="problem">{lesson.problem}{" "}
          {lesson.problem.includes("another tab") && <button onClick={lesson.refresh}>Refresh</button>}</p>}

        {open && (
          <div className="actions">
            <button className="primary" disabled={lesson.busy} onClick={submit}>Check my work</button>
          </div>
        )}
        {history.present.graph === "below" && graph}
      </section>

      <aside className="page right-page" aria-label="Graph and help">
        {history.present.graph === "beside" && graph}
        {view.phase === "recap" ? (
          <>
            <Recap view={view} />
            <div className="actions">
              <button className="primary" disabled={lesson.busy} onClick={() => lesson.act("next")}>Next question</button>
            </div>
          </>
        ) : (
          <>
            <h2>Stuck?</h2>
            {attempt.hints.length === 0 && <p>Ask for a hint, or see how it's done. It's fine to do either.</p>}
            {attempt.hints.length > 0 && (
              <ol className="hints" aria-live="polite">{attempt.hints.map((hint) => <li key={hint}>{pretty(hint)}</li>)}</ol>
            )}
            <div className="actions">
              {attempt.hints.length < 5 && (
                <button disabled={!open || lesson.busy} onClick={lesson.hint}>{attempt.hints.length ? "Another hint" : "Give me a hint"}</button>
              )}
              <button disabled={!open || lesson.busy} onClick={lesson.solution}>Show the solution</button>
            </div>
          </>
        )}
        {curve && !history.present.graph && (
          <div className="offer">
            <button disabled={view.graph_locked || lesson.busy || view.phase === "pending"} onClick={() => showGraph()}>Show the graph</button>
            {view.graph_locked && <p className="quiet">Make your prediction first. The graph opens after you check your answer.</p>}
            {!view.graph_locked && open && <p className="quiet">The graph shows the answers, so this question will count as done with help.</p>}
          </div>
        )}
      </aside>
    </div>
  );
}
