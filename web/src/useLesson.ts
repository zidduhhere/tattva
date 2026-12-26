import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, type Content, type SessionView, api } from "./api";

const SAVE_DELAY_MS = 800;
const HEARTBEAT_MS = 15_000;    // the server counts at most 30 s between saves

/** One open lesson: what the server last said, and every action the student can take. */
export function useLesson(id: string) {
  const [view, setView] = useState<SessionView | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const waiting = useRef(false);
  const submission = useRef<{ key: string; id: string } | null>(null);
  const unsaved = useRef<{ draft?: unknown; layout?: unknown }>({});
  const timer = useRef<number | undefined>(undefined);

  const run = useCallback(async (action: () => Promise<SessionView | void>, failure?: string) => {
    if (waiting.current) return false;
    waiting.current = true;
    setBusy(true);
    setProblem(null);
    try {
      const next = await action();
      if (next) setView(next);
      return true;
    } catch (error) {
      const known = error instanceof ApiError && error.status > 0;
      setProblem(known ? error.message : failure ?? "Tattva can't be reached. Check that it's running, then try again.");
      return false;
    } finally {
      waiting.current = false;
      setBusy(false);
    }
  }, []);

  const flush = useCallback(async () => {
    window.clearTimeout(timer.current);
    const body = unsaved.current;
    unsaved.current = {};
    await api.saveWorkspace(id, body).catch(() => { unsaved.current = { ...body, ...unsaved.current }; });
  }, [id]);

  const save = useCallback((changes: { draft?: unknown; layout?: unknown }) => {
    unsaved.current = { ...unsaved.current, ...changes };
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(flush, SAVE_DELAY_MS);
  }, [flush]);

  useEffect(() => {
    setView(null);
    // Opening a paused lesson carries on with it.
    void run(async () => {
      const current = await api.session(id);
      return current.status === "paused" ? api.act(id, "resume") : current;
    });
    return () => { if (Object.keys(unsaved.current).length) void flush(); };
  }, [id, run, flush]);

  useEffect(() => {
    if (view?.status !== "active") return;
    const beat = window.setInterval(() => { if (!document.hidden) void flush(); }, HEARTBEAT_MS);
    return () => window.clearInterval(beat);
  }, [view?.status, flush]);

  useEffect(() => {
    if (view?.phase !== "pending") return;
    const poll = window.setInterval(() => void run(() => api.session(id)), 2000);
    return () => window.clearInterval(poll);
  }, [view?.phase, id, run]);

  const submit = (content: Content) => {
    const attempt = view!.attempt!;
    // The same answer sent again after a lost reply keeps its ID, so it is never counted twice.
    const key = `${attempt.id}/${attempt.revision}/${JSON.stringify(content)}`;
    if (submission.current?.key !== key) submission.current = { key, id: crypto.randomUUID() };
    const submission_id = submission.current.id;
    return run(async () => {
      window.clearTimeout(timer.current);
      delete unsaved.current.draft;
      return (await api.submit(attempt.id, { submission_id, expected_revision: attempt.revision, content })).session;
    }, "Your work couldn't be sent, but it's still here. Try again.");
  };

  const act = (action: Parameters<typeof api.act>[1]) => run(async () => {
    if (Object.keys(unsaved.current).length) await flush();
    return api.act(id, action);
  });
  const hint = () => run(async () => {
    await api.hint(view!.attempt!.id);
    return api.session(id);
  });
  const solution = () => run(() => api.solution(view!.attempt!.id));

  const graphOpened = () => run(async () => {
    await api.graphOpened(view!.attempt!.id);
    return api.session(id);
  });

  return { view, problem, busy, submit, act, hint, solution, graphOpened, save, refresh: () => run(() => api.session(id)) };
}

export type Lesson = ReturnType<typeof useLesson>;
