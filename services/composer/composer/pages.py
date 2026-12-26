"""What Tattva says before a lesson. It is spoken and shown as a subtitle, so it is short and ends with one question."""

from typing import Literal

from pydantic import Field

from .segment import Closed

TOPICS = {"factorisation": "solving by factorising", "discriminant": "graphs and roots"}
EXAMS = {"today": "your exam is today", "tomorrow": "your exam is tomorrow",
         "this_week": "your exam is this week", "later": "you have an exam coming up"}


class Unfinished(Closed):
    unit: str = Field(max_length=60)
    when: str = Field(pattern=r"^(today|yesterday|\d{1,4} days ago)$")


class Wish(Closed):
    """What the student has said so far, and where they are in the topic."""
    topic: Literal["factorisation", "discriminant"] | None
    minutes: int | None = Field(ge=0, le=999)       # 0 means no limit
    exam: Literal["today", "tomorrow", "this_week", "later"] | None
    unfinished: Unfinished | None
    next: str | None = Field(max_length=60)
    again: bool = False         # `next` was finished before, and has gone wrong since


class PageText(Closed):
    says: str


def opening(wish: Wish) -> PageText:
    return PageText(says=_says(wish))


def _says(wish: Wish) -> str:
    heard = _heard(wish)
    if wish.topic:
        return f"{heard} We'll practise {TOPICS[wish.topic]}. How long do you have?".strip()
    if heard:
        return f"{heard} Shall we practise {TOPICS['factorisation']}, or {TOPICS['discriminant']}?"
    if wish.unfinished:
        when = "earlier today" if wish.unfinished.when == "today" else wish.unfinished.when
        return f"Welcome back. You were in the middle of {_name(wish.unfinished.unit)} {when}. Shall we carry on?"
    if wish.next and wish.again:
        return f"Welcome back. Let's go over {_name(wish.next)} once more. Shall we carry on?"
    if wish.next:
        return f"Welcome back. Next is {_name(wish.next)}. Shall we carry on?"
    return "What would you like to do? Tell me about an exam, how long you have, or something that puzzles you."


def _name(unit: str) -> str:
    return "nature of roots" if unit == "root_nature" else unit.replace("_", " ")


def _heard(wish: Wish) -> str:
    time = None
    if wish.minutes is not None:
        time = "there's no time limit" if wish.minutes == 0 else f"you have {wish.minutes} minute{'' if wish.minutes == 1 else 's'}"
    said = ", and ".join(part for part in (EXAMS[wish.exam] if wish.exam else None, time) if part)
    return said[:1].upper() + said[1:] + "." if said else ""
