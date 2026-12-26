"""The parent card: fixed sentences filled from saved records. Read-only."""

from .content import Content, short_name
from .controller import AttemptSummary

_TROUBLE = {
    "root_sign": "the sign of an answer",
    "wrong_root": "matching each answer to its factor",
    "lost_root": "finding every answer",
    "no_answer": "finishing the last step",
    "factorisation_slip": "the factorising step",
    "rearrangement_slip": "rearranging the equation",
    "wrong_reason": "explaining the reason",
}


def parent_card(name: str, session: dict | None, attempts: list[dict], summaries: list[AttemptSummary],
                phase: str | None, content: Content) -> dict:
    if session is None:
        return _card(f"{name} has not started a lesson yet.", None, "Suggested next step: a short first lesson.")
    skill = _phrase(content, session["unit"])
    pending = phase == "pending"
    marked = [(a, s) for a, s in zip(attempts, summaries) if s.outcome != "skipped"]
    if marked:
        covered = f"{name} practised this skill: {skill}."
        right_first_time = sorted({
            short_name(s["id"]) for a, _ in marked for s in a["evaluations"][0]["skills"]
            if s["outcome"] == "success"} - {session["unit"]})
        if right_first_time:
            steps = " and to ".join(_phrase(content, unit) for unit in right_first_time)
            covered += f" The work showed {name} was able to {steps}."
    else:
        covered = f"{name} started this skill: {skill}. {name} has not submitted an answer yet."
    if pending:
        covered = f"{name} worked on this skill: {skill}. The latest answer is still being checked."
    return _card(covered, _help(name, attempts, marked), _next(name, session, summaries),
                 sample=bool(session["sample"]), pending=pending, date=session["updated_at"])


def _phrase(content: Content, unit: str) -> str:
    text = content.units[unit]["learner_can"].rstrip(".")
    return text[0].lower() + text[1:]


def _help(name: str, attempts: list[dict], marked: list) -> str | None:
    sentences = []
    for attempt, summary in marked:
        error = (attempt["evaluations"][0].get("first_error") or {}).get("error")
        if summary.outcome == "correct" or error is None:
            continue
        trouble = _TROUBLE.get(error, "one step")
        if summary.outcome == "corrected":
            sentence = f"{name} needed a second look at {trouble}, and corrected it after reviewing the work."
        else:
            sentence = f"Still needs attention: {trouble}."
        if sentence not in sentences:
            sentences.append(sentence)
    if any(a["solution_shown"] for a in attempts):
        sentences.append(f"{name} looked at a full solution.")
    elif any(a["hints_used"] for a in attempts):
        sentences.append(f"{name} used a hint.")
    return " ".join(sentences) or None


def _next(name: str, session: dict, summaries: list[AttemptSummary]) -> str:
    if session["status"] != "ended":
        waiting = "A follow-up question is waiting." if summaries and summaries[-1].outcome != "skipped" \
            else "The question is saved."
        return f"{waiting} {name} can resume the lesson at any time."
    if session["outcome"] == "achieved":
        return "Suggested next step: come back to this skill in a few days to see if it has stuck."
    return "Suggested next step: another short lesson on the same skill."


def _card(covered, help_needed, next_step, sample=False, pending=False, date=None) -> dict:
    return {"covered": covered, "help": help_needed, "next": next_step,
            "sample": sample, "pending": pending, "date": date}
