"""Session rules: what a student may do now, and what each action saves."""

import re
from collections.abc import Callable
from datetime import datetime
from uuid import uuid4

from .content import Content, public_activity, short_name
from .controller import AttemptSummary, Choice, End, Start, choose_activity, next_step
from .evidence import Observation, State, estimate, shown_families
from .marking import BadContent, MarkerDown
from .parent import parent_card
from .store import Store

_LEARNER_ID = re.compile(r"arjun|guest(-[a-z0-9]{1,24})?")     # fictional learners only
CORRECTIONS = 1
LONGEST_GAP_S = 30      # the browser saves every few seconds, so a longer gap means nobody was there
GRAPH_UNITS = ("root_nature", "graph_roots")


class NotFound(Exception):
    pass


class NotNow(Exception):
    """The action does not fit the current state."""


class Sessions:
    def __init__(self, store: Store, content: Content, marker: Callable[[dict, dict], dict],
                 clock: Callable[[], datetime]):
        self.store, self.content, self.marker, self.clock = store, content, marker, clock

    # ---- starting and moving on ----

    def start(self, learner_id: str, goal: str, unit: str, budget_s: int | None, sample: bool = False,
              after_exploring: bool = False) -> dict:
        self._learner(learner_id)
        now = self._now()
        session_id = uuid4().hex
        with self.store.together():
            for other in self.store.all(
                    "SELECT * FROM session WHERE learner_id = ? AND status = 'active'", learner_id):
                self._tick(other)
                self.store.update("session", other["id"], status="paused")
            self.store.insert(
                "session", id=session_id, learner_id=learner_id, goal=goal, unit=unit, budget_s=budget_s,
                sample=int(sample), last_tick=now, created_at=now, updated_at=now,
                knowledge_version=self.content.version)
            session = self._session(session_id)
            # The unit names the questions that check what exploring it teaches.
            only = self.content.units[unit].get("verify_with") if after_exploring else None
            choice = choose_activity(self.content, unit, self._seen(session), set(), budget_s, only) if only else None
            if isinstance(choice, Choice):
                self._begin(session, 0, Start(choice.activity_id, "main", choice.repeat))
            else:
                self._advance(session)
        return self.view(session_id)

    def journey(self, learner_id: str) -> dict:
        """Where the student is in the topic. A skill is behind them once they finished it here, or showed it elsewhere.

        A skill that has since gone wrong is gone over `again` before one that rests on it. Others wait until the end."""
        lessons = self.lessons(learner_id)
        states = self.states(learner_id)
        done = {s["unit"] for s in lessons if s["goal"] == "learn" and s["outcome"] == "achieved"}
        left = [unit for unit in self.content.journey() if unit not in done and states[unit] != "DEMONSTRATED"]
        ahead = left[0] if left else None
        for unit in self.content.journey():
            if unit in done and states[unit] == "REVIEW_REQUIRED" and (ahead is None or unit in self.content.needs(ahead)):
                if self._slipped_since_taught(learner_id, unit):
                    return {"new": False, "next": unit, "again": True}
        return {"new": not lessons, "next": ahead, "again": False}

    def _slipped_since_taught(self, learner_id: str, unit: str) -> bool:
        """Each slip is gone over once. Errors made while going over it don't count, or a student could never move on."""
        taught = self.store.all("SELECT id, created_at FROM session WHERE learner_id = ? AND unit = ? AND goal = 'learn' "
                                "AND outcome = 'achieved' ORDER BY created_at, rowid", learner_id, unit)[-1]
        return any(o.skill == unit and o.outcome == "error" and o.session_id != taught["id"]
                   and o.at > datetime.fromisoformat(taught["created_at"]) for o in self.observations(learner_id))

    def carry_on(self, learner_id: str) -> dict:
        for lesson in self.lessons(learner_id):
            if lesson["goal"] == "learn" and lesson["status"] != "ended":
                return {**self.resume(lesson["session_id"]), "again": False}
        step = self.journey(learner_id)
        if step["next"] is None:
            raise NotNow("You've been through every skill in this topic.")
        return {**self.start(learner_id, "learn", step["next"], None), "again": step["again"]}

    def next(self, session_id: str) -> dict:
        session = self._current(session_id)
        phase = self._phase(session)
        if phase == "done" and session["outcome"] == "achieved":
            with self.store.together():
                self._practise(session)
        elif phase == "recap" and session["status"] == "active":
            with self.store.together():
                self._advance(session)
        else:
            raise NotNow("Finish this question first, or ask to see the solution.")
        return self.view(session_id)

    def set_time(self, session_id: str, remaining_s: int | None) -> dict:
        """The student said how long they have. The budget counts from the start of the lesson."""
        session = self._current(session_id)
        if session["status"] != "active":
            raise NotNow("Open the lesson first, then change the time.")
        budget = None if remaining_s is None else round(session["elapsed_s"] + remaining_s)
        self.store.update("session", session_id, budget_s=budget, updated_at=self._now())
        return self.view(session_id)

    def _advance(self, session: dict) -> None:
        attempts = self._attempts(session["id"])
        step = next_step(session["goal"], session["unit"], [_summary(a) for a in attempts],
                         self._seen(session), self._remaining(session), self.content, self._shown(session))
        if isinstance(step, End):
            self._close(session, step.outcome, step.reason)
        else:
            self._begin(session, len(attempts), step)

    def _practise(self, session: dict) -> None:
        attempts = self._attempts(session["id"])
        used = {a["activity"]["id"] for a in attempts}
        choice = choose_activity(self.content, session["unit"], self._seen(session), used, self._remaining(session),
                                 shown=self._shown(session))
        if not isinstance(choice, Choice):
            raise NotNow({"no_time": "Your time for this lesson is used up.",
                          "no_more_questions": "There are no more questions on this skill."}[choice.reason])
        self.store.update("session", session["id"], status="active", last_tick=self._now())
        self._begin(session, len(attempts), Start(choice.activity_id, "practice", choice.repeat))

    def _shown(self, session: dict) -> set[str]:
        return shown_families(self.observations(session["learner_id"]))

    def _begin(self, session: dict, position: int, step: Start) -> None:
        """Keep a copy of the question, so later edits cannot change how it is marked."""
        taught = session["goal"] == "learn" and step.role == "main"       # the explanation is beside it, so it is helped
        self.store.insert(
            "attempt", id=uuid4().hex, session_id=session["id"], position=position, role=step.role, assisted=int(taught),
            repeat=int(step.repeat), activity=self.content.activities[step.activity_id],
            hints=self.content.hints(step.activity_id), probe=self.content.probe(step.activity_id),
            started_at=self._now())
        # Everything else is cleared: an open graph could show the next answer.
        self.store.update("session", session["id"], draft=[], layout={"explanation": session["unit"]} if taught else {})

    def _close(self, session: dict, outcome: str, reason: str | None = None) -> None:
        self.store.update("session", session["id"], status="ended",
                          outcome=session["outcome"] or outcome, end_reason=reason, updated_at=self._now())

    # ---- pausing and stopping: allowed in every phase ----

    def pause(self, session_id: str) -> dict:
        session = self._current(session_id)
        if session["status"] == "active":
            self.store.update("session", session_id, status="paused")
        return self.view(session_id)

    def resume(self, session_id: str) -> dict:
        session = self._current(session_id)
        if session["status"] == "paused":
            with self.store.together():
                for other in self.store.all(
                        "SELECT * FROM session WHERE learner_id = ? AND status = 'active'", session["learner_id"]):
                    self.store.update("session", other["id"], status="paused")
                self.store.update("session", session_id, status="active", last_tick=self._now())
        return self.view(session_id)

    def end(self, session_id: str) -> dict:
        session = self._current(session_id)
        if session["status"] != "ended":
            tried = any(a["evaluations"] for a in self._attempts(session_id))
            self._close(session, "partial" if tried else "unmet")
        return self.view(session_id)

    def confirm_resolved(self, session_id: str) -> dict:
        session = self._current(session_id)
        if session["goal"] != "doubt_resolution" or session["status"] == "ended":
            raise NotNow("There is no open doubt to resolve.")
        self._close(session, "resolved_unverified")
        return self.view(session_id)

    def save_workspace(self, session_id: str, draft: list | dict | None, layout: dict | None) -> None:
        self._current(session_id)
        changes = {name: value for name, value in (("draft", draft), ("layout", layout)) if value is not None}
        self.store.update("session", session_id, updated_at=self._now(), **changes)

    # ---- working on a question ----

    def submit(self, attempt_id: str, submission_id: str, expected_revision: int, content: dict) -> dict:
        earlier = self.store.one("SELECT * FROM revision WHERE submission_id = ?", submission_id)
        if earlier:
            if earlier["attempt_id"] != attempt_id:
                raise NotNow("This submission belongs to another question.")
            return self._receipt(earlier["number"], attempt_id)

        session, attempt = self._open_attempt(attempt_id, "attempting", "reflection")
        if expected_revision != len(attempt["revisions"]):
            raise NotNow("This lesson changed in another tab. Refresh to see the latest.")
        number = len(attempt["revisions"]) + 1
        revision_id = self.store.insert(        # saved before anything else happens
            "revision", attempt_id=attempt_id, number=number, submission_id=submission_id,
            content=_without_blank_lines(content), received_at=self._now())
        try:
            self._evaluate(revision_id)
        except BadContent:
            self.store.delete("revision", revision_id)      # never acknowledged
            raise
        except MarkerDown:
            pass
        self.store.update("session", session["id"], updated_at=self._now(), draft=[])
        return self._receipt(number, attempt_id)

    def _receipt(self, number: int, attempt_id: str) -> dict:
        attempt = self.store.one("SELECT * FROM attempt WHERE id = ?", attempt_id)
        return {"revision": number, "session": self.view(attempt["session_id"])}

    def _evaluate(self, revision_id: int) -> None:
        row = self.store.one("SELECT r.content, a.activity FROM revision r JOIN attempt a ON a.id = r.attempt_id "
                             "WHERE r.id = ?", revision_id)
        result = self.marker(row["activity"], row["content"])
        self.store.insert("evaluation", revision_id=revision_id, result=result)

    def _finish_marking(self, session_id: str) -> None:
        """Mark anything saved while the marker was unavailable. Each revision is marked once."""
        waiting = self.store.all(
            "SELECT r.id FROM revision r JOIN attempt a ON a.id = r.attempt_id "
            "LEFT JOIN evaluation e ON e.revision_id = r.id WHERE a.session_id = ? AND e.revision_id IS NULL",
            session_id)
        for revision in waiting:
            try:
                self._evaluate(revision["id"])
            except MarkerDown:
                return
            except BadContent:
                self.store.insert("evaluation", revision_id=revision["id"], result={
                    "result": "cannot_judge", "answer_correct": None, "lines": [], "first_error": None,
                    "missing_roots": [], "skills": []})

    def hint(self, attempt_id: str) -> dict:
        _, attempt = self._open_attempt(attempt_id, "attempting", "reflection")
        level = min(attempt["hints_used"] + 1, len(attempt["hints"]))
        self.store.update("attempt", attempt_id, hints_used=level)
        self._mark_help(attempt)
        return {"level": level, "text": attempt["hints"][level - 1], "last": level == len(attempt["hints"])}

    def show_solution(self, attempt_id: str) -> dict:
        session, attempt = self._open_attempt(attempt_id, "attempting", "reflection")
        self.store.update("attempt", attempt_id, solution_shown=1)
        self._mark_help(attempt)
        return self.view(session["id"])

    def graph_opened(self, attempt_id: str) -> None:
        session, attempt = self._load_attempt(attempt_id)
        if self._graph_locked(attempt):
            raise NotNow("Make your prediction first. The graph opens after you submit.")
        if self._phase(session) in ("attempting", "reflection"):
            self._mark_help(attempt)

    def explanation_opened(self, attempt_id: str) -> None:
        """A worked example of the same skill is help, as a hint is."""
        session, attempt = self._load_attempt(attempt_id)
        if self._phase(session) in ("attempting", "reflection"):
            self._mark_help(attempt)

    def _mark_help(self, attempt: dict) -> None:
        column = "correction_assisted" if _counted(attempt) else "assisted"
        self.store.update("attempt", attempt["id"], **{column: 1})

    def _graph_locked(self, attempt: dict) -> bool:
        return (self.content.predict_first(attempt["activity"]["unit"])
                and not _counted(attempt) and not attempt["solution_shown"])

    def allow_exploring(self, learner_id: str, unit: str) -> dict:
        """The composer asks this before every segment, so the screen alone cannot decide."""
        self._learner(learner_id)
        state = self.states(learner_id).get(unit)
        if state is None:
            raise NotFound("There is no such unit.")
        sessions = self.store.all("SELECT * FROM session WHERE learner_id = ? AND status != 'ended'", learner_id)
        unfinished = [s for s in sessions if self._phase(s) in ("attempting", "reflection", "pending")]
        if any(s["status"] == "active" for s in unfinished):
            return {"allowed": False, "reason": "Finish or pause your question first.", "state": state}
        for session in unfinished:
            attempt = self._attempts(session["id"])[-1]
            if attempt["activity"]["unit"] in GRAPH_UNITS:
                self._mark_help(attempt)
        return {"allowed": True, "reason": None, "state": state}

    # ---- what the browser sees ----

    def view(self, session_id: str) -> dict:
        session = self._current(session_id)
        attempts = self._attempts(session_id)
        attempt = attempts[-1] if attempts else None
        phase = self._phase(session)
        finished = phase in ("recap", "done")
        return {
            "session_id": session_id,
            "learner": {"id": session["learner_id"], "name": learner_name(session["learner_id"])},
            "sample": bool(session["sample"]),
            "goal": session["goal"],
            "unit": session["unit"],
            "status": session["status"],
            "outcome": session["outcome"],
            "end_reason": session["end_reason"],
            "phase": phase,
            "remaining_s": self._remaining(session),
            "activity": public_activity(attempt["activity"]) if attempt else None,
            "attempt": self._attempt_view(attempt, finished) if attempt else None,
            "controls": self.content.controls(attempt["activity"]["unit"]) if attempt else None,
            "graph_locked": self._graph_locked(attempt) if attempt else False,
            "solution": _solution(attempt["activity"]) if attempt and finished else None,
            "layout": session["layout"],
            "draft": session["draft"],
            "knowledge_version": session["knowledge_version"],
        }

    def _attempt_view(self, attempt: dict, finished: bool) -> dict:
        evaluation = attempt["evaluations"][-1] if attempt["evaluations"] else None
        if evaluation and not finished:
            evaluation = {**evaluation, "missing_roots": []}
        return {
            "id": attempt["id"],
            "role": attempt["role"],
            "repeat": bool(attempt["repeat"]),
            "revision": len(attempt["revisions"]),
            "assisted": bool(attempt["assisted"]),
            "hints": attempt["hints"][:attempt["hints_used"]],
            "content": attempt["revisions"][-1]["content"] if attempt["revisions"] else None,
            "evaluation": evaluation,
            "probe": attempt["probe"] if _counted(attempt) else None,
        }

    def lessons(self, learner_id: str) -> list[dict]:
        self._learner(learner_id)
        rows = self.store.all("SELECT * FROM session WHERE learner_id = ? ORDER BY updated_at DESC, rowid DESC",
                              learner_id)
        return [{"session_id": s["id"], "unit": s["unit"], "goal": s["goal"], "status": s["status"],
                 "outcome": s["outcome"], "updated_at": s["updated_at"], "sample": bool(s["sample"])} for s in rows]

    def parent_card(self, learner_id: str) -> dict:
        self._learner(learner_id)
        lessons = self.lessons(learner_id)
        if not lessons:
            return parent_card(learner_name(learner_id), None, [], [], None, self.content)
        self._finish_marking(lessons[0]["session_id"])
        session = self._session(lessons[0]["session_id"])
        attempts = self._attempts(session["id"])
        return parent_card(learner_name(learner_id), session, attempts, [_summary(a) for a in attempts],
                           self._phase(session), self.content)

    def topic(self, learner_id: str) -> dict:
        self._learner(learner_id)
        states = self.states(learner_id)
        return {
            "units": [{"id": unit, "learner_can": self.content.units[unit]["learner_can"], "state": states[unit]}
                      for unit in self.content.units],
            "placeholders": self.content.placeholders,
            "paths": self.content.paths,
        }

    def states(self, learner_id: str) -> dict[str, State]:
        observations = self.observations(learner_id)
        return {unit: estimate(o for o in observations if o.skill == unit) for unit in self.content.units}

    def observations(self, learner_id: str) -> list[Observation]:
        found = []
        for session in self.store.all("SELECT * FROM session WHERE learner_id = ?", learner_id):
            for attempt in self._attempts(session["id"]):
                counted = _counted(attempt)
                if not counted:
                    continue
                first, corrected = counted[0], len(counted) > 1 and counted[-1]["result"] == "correct"
                activity = attempt["activity"]
                for skill in first["skills"]:
                    found.append(Observation(
                        skill=short_name(skill["id"]), outcome=skill["outcome"],
                        assisted=bool(attempt["assisted"]), corrected=corrected,
                        correction_assisted=bool(attempt["correction_assisted"]), repeat=bool(attempt["repeat"]),
                        family=f"{activity['unit']}/{activity['family']}", activity_id=activity["id"],
                        attempt_id=attempt["id"], at=datetime.fromisoformat(attempt["revisions"][0]["received_at"]),
                        session_id=session["id"]))
        return found

    # ---- reading and timing ----

    def _now(self) -> str:
        return self.clock().isoformat()

    def _learner(self, learner_id: str) -> None:
        if not _LEARNER_ID.fullmatch(learner_id):
            raise NotFound("There is no such learner.")

    def _session(self, session_id: str) -> dict:
        session = self.store.one("SELECT * FROM session WHERE id = ?", session_id)
        if session is None:
            raise NotFound("There is no such lesson.")
        return session

    def _current(self, session_id: str) -> dict:
        """The session with its clock and any delayed marking brought up to date."""
        self._tick(self._session(session_id))
        self._finish_marking(session_id)
        return self._session(session_id)

    def _tick(self, session: dict) -> None:
        now = self.clock()
        changes = {"last_tick": now.isoformat()}
        if session["status"] == "active" and self._phase(session) != "pending":
            gap = (now - datetime.fromisoformat(session["last_tick"])).total_seconds()
            changes["elapsed_s"] = session["elapsed_s"] + max(0, min(gap, LONGEST_GAP_S))
        self.store.update("session", session["id"], **changes)

    def _remaining(self, session: dict) -> int | None:
        if session["budget_s"] is None:
            return None
        return max(0, round(session["budget_s"] - session["elapsed_s"]))

    def _attempts(self, session_id: str) -> list[dict]:
        attempts = self.store.all("SELECT * FROM attempt WHERE session_id = ? ORDER BY position", session_id)
        for attempt in attempts:
            rows = self.store.all(
                "SELECT r.*, e.result FROM revision r LEFT JOIN evaluation e ON e.revision_id = r.id "
                "WHERE r.attempt_id = ? ORDER BY r.number", attempt["id"])
            attempt["revisions"] = rows
            attempt["evaluations"] = [row["result"] for row in rows if row["result"]]
        return attempts

    def _load_attempt(self, attempt_id: str) -> tuple[dict, dict]:
        row = self.store.one("SELECT session_id FROM attempt WHERE id = ?", attempt_id)
        if row is None:
            raise NotFound("There is no such question.")
        session = self._current(row["session_id"])
        return session, next(a for a in self._attempts(session["id"]) if a["id"] == attempt_id)

    def _open_attempt(self, attempt_id: str, *phases: str) -> tuple[dict, dict]:
        session, attempt = self._load_attempt(attempt_id)
        latest = self._attempts(session["id"])[-1]["id"]
        if session["status"] != "active" or latest != attempt_id or self._phase(session) not in phases:
            raise NotNow("This question is not open for answers.")
        return session, attempt

    def _phase(self, session: dict) -> str:
        if session["status"] == "ended":
            return "done"
        attempt = self._attempts(session["id"])[-1]
        if len(attempt["evaluations"]) < len(attempt["revisions"]):
            return "pending"
        counted = _counted(attempt)
        if attempt["solution_shown"] or len(counted) > CORRECTIONS:
            return "recap"
        if not counted:
            return "attempting"
        return "recap" if counted[-1]["result"] == "correct" else "reflection"

    def _seen(self, session: dict) -> dict[str, datetime]:
        rows = self.store.all(
            "SELECT a.activity, a.started_at FROM attempt a JOIN session s ON s.id = a.session_id "
            "WHERE s.learner_id = ? AND s.id != ? ORDER BY a.started_at", session["learner_id"], session["id"])
        return {row["activity"]["id"]: datetime.fromisoformat(row["started_at"]) for row in rows}


def learner_name(learner_id: str) -> str:
    return learner_id.split("-")[0].capitalize()


def _counted(attempt: dict) -> list[dict]:
    """Evaluations that reached a judgement. An unclear answer costs nothing."""
    return [e for e in attempt["evaluations"] if e["result"] != "cannot_judge"]


def _summary(attempt: dict) -> AttemptSummary:
    counted = _counted(attempt)
    error = None
    if not counted:
        outcome = "skipped"
    elif counted[-1]["result"] == "correct":
        outcome = "correct" if len(counted) == 1 else "corrected"
    else:
        outcome, error = "failed", (counted[-1]["first_error"] or {}).get("error")
    return AttemptSummary(attempt["activity"]["id"], attempt["role"], outcome, error)


def _solution(activity: dict) -> dict:
    solution = {"steps": activity["hints"], "answer": activity["answer"]}
    if "reason" in activity:
        solution["reason"] = activity["reason"]["choices"][activity["reason"]["answer"]]
    return solution


def _without_blank_lines(content: dict) -> dict:
    lines = content.get("lines")
    if not isinstance(lines, list):
        return content
    return {**content, "lines": [line for line in lines if not isinstance(line, str) or line.strip()]}
