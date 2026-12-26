"""Decide what the student does next. Rules only; ties go to the lowest question ID."""

from collections.abc import Collection
from dataclasses import dataclass
from datetime import datetime
from typing import Literal

from .content import Content

RECAP_S = 60

Goal = Literal["quick_revision", "doubt_resolution", "learn"]        # learn: one skill of the journey
Role = Literal["main", "support", "check", "practice"]

SUPPORT_UNIT = {
    "rearrangement_slip": "standard_form",
    "factorisation_slip": "factor_equivalence",
    "root_sign": "zero_product",
    "wrong_root": "zero_product",
    "lost_root": "zero_product",
}


@dataclass(frozen=True)
class AttemptSummary:
    activity_id: str
    role: Role
    outcome: Literal["correct", "corrected", "failed", "skipped"]
    error: str | None = None

    @property
    def succeeded(self) -> bool:
        return self.outcome in ("correct", "corrected")


@dataclass(frozen=True)
class Choice:
    activity_id: str
    repeat: bool


@dataclass(frozen=True)
class NoChoice:
    reason: Literal["no_time", "no_more_questions"]


@dataclass(frozen=True)
class Start:
    activity_id: str
    role: Role
    repeat: bool


@dataclass(frozen=True)
class End:
    outcome: Literal["achieved", "partial", "unmet"]
    reason: str | None


def choose_activity(
    content: Content, unit: str, seen: dict[str, datetime], used: set[str], remaining_s: int | None,
    only: list[str] | None = None, shown: Collection[str] = (), again: str | None = None,
) -> Choice | NoChoice:
    """`seen` holds questions from every session, `used` those from this one.

    Two kinds of question must be answered alone before a skill counts as demonstrated. So, among questions that fit,
    prefer the kind asked for with `again`, or else one the student has not `shown` yet."""
    unused = [a for a in content.activities.values()
              if a["unit"] == unit and a["id"] not in used and (only is None or a["id"] in only)]
    unseen = [a for a in unused if a["id"] not in seen]
    pool = [a for a in unseen if not a["fallback"]] or unseen or unused
    if not pool:
        return NoChoice("no_more_questions")
    fitting = [a for a in pool if remaining_s is None or a["duration_s"] + RECAP_S <= remaining_s]
    if not fitting:
        return NoChoice("no_time")
    fitting = [a for a in fitting if family(a) == again] or [a for a in fitting if family(a) not in shown] or fitting
    if unseen:
        best = min(fitting, key=lambda a: (a["duration_s"], a["id"]))
    else:
        best = min(fitting, key=lambda a: (seen[a["id"]], a["id"]))
    return Choice(best["id"], repeat=not unseen)


def family(activity: dict) -> str:
    return f"{activity['unit']}/{activity['family']}"


def next_step(
    goal: Goal,
    unit: str,
    attempts: list[AttemptSummary],
    seen: dict[str, datetime],
    remaining_s: int | None,
    content: Content,
    shown: Collection[str] = (),
) -> Start | End:
    target = [a for a in attempts if a.role in ("main", "check")]
    if _goal_is_met(goal, target):
        return End("achieved", None)
    if any(a.role == "check" for a in attempts):
        return End("partial", None)

    used = {a.activity_id for a in attempts}
    if target and not target[-1].succeeded and not any(a.role == "support" for a in attempts):
        support = SUPPORT_UNIT.get(target[-1].error)
        if support and support != unit:
            choice = choose_activity(content, support, seen, used, remaining_s, shown=shown)
            if isinstance(choice, Choice):
                return Start(choice.activity_id, "support", choice.repeat)

    # What needed help or a correction is asked again; what was shown alone is followed by the other kind.
    last = family(content.activities[target[-1].activity_id]) if target else None
    choice = choose_activity(content, unit, seen, used, remaining_s, shown=shown, again=None if last in shown else last)
    if isinstance(choice, NoChoice):
        return End("partial" if attempts else "unmet", choice.reason)
    return Start(choice.activity_id, "check" if target else "main", choice.repeat)


def _goal_is_met(goal: Goal, target: list[AttemptSummary]) -> bool:
    if goal == "doubt_resolution":
        return any(a.succeeded for a in target)
    return any(a.role == "check" and a.succeeded for a in target)
