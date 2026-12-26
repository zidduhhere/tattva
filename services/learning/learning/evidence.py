"""What a student's attempts establish about one skill. Pure rules, no storage."""

from collections.abc import Iterable
from dataclasses import dataclass
from datetime import datetime
from typing import Literal

State = Literal["UNKNOWN", "REVIEW_REQUIRED", "DEMONSTRATED", "EMERGING", "ASSISTED"]


@dataclass(frozen=True)
class Observation:
    """One attempt's evidence about one skill, taken from its first submission."""

    skill: str
    outcome: Literal["success", "partial", "error"]
    assisted: bool              # had help before the first submission
    corrected: bool             # got it right on the one correction
    correction_assisted: bool   # had help before that correction
    repeat: bool                # this exact question was seen in an earlier session
    family: str
    activity_id: str
    attempt_id: str
    at: datetime
    session_id: str = ""


def estimate(observations: Iterable[Observation]) -> State:
    """The first matching row of the evidence table in the design."""
    history = sorted(observations, key=lambda o: o.at)
    successes = [o for o in history if o.outcome == "success" and not o.repeat]
    unaided = [o for o in successes if not o.assisted]
    errors = [o for o in history if o.outcome == "error"]

    if unaided and errors and errors[-1].at > unaided[-1].at:
        return "REVIEW_REQUIRED"
    if len({o.family for o in unaided}) >= 2:
        return "DEMONSTRATED"
    if unaided or any(_unaided_progress(o) for o in history):
        return "EMERGING"
    if successes or any(o.corrected for o in history):
        return "ASSISTED"
    return "UNKNOWN"


def shown_families(observations: Iterable[Observation]) -> set[str]:
    """Kinds of question the student got right alone, with no later error in the same kind."""
    shown: set[str] = set()
    for o in sorted(observations, key=lambda o: o.at):
        if o.outcome == "error":
            shown.discard(o.family)
        elif o.outcome == "success" and not o.assisted and not o.repeat:
            shown.add(o.family)
    return shown


def _unaided_progress(o: Observation) -> bool:
    if o.assisted:
        return False
    return o.outcome == "partial" or (o.corrected and not o.correction_assisted)
