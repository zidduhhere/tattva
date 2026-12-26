"""What Tattva writes before a lesson: it repeats what the student said and asks for the next thing it needs."""

from typing import Literal

from pydantic import Field

from .segment import Closed, Control, Scene

TOPICS = {"factorisation": "Solving by factorising", "discriminant": "Graphs and roots"}
EXAMS = {"today": "Your exam is today", "tomorrow": "Your exam is tomorrow", "this_week": "Your exam is this week", "later": "You have an exam coming up"}
CURVE = Scene(component="parabola", a=1, b=0, c=-4, line=0, control=Control(name="c", min=-9, max=5))


class Unfinished(Closed):
    unit: str = Field(max_length=60)
    when: str = Field(pattern=r"^(today|yesterday|\d{1,4} days ago)$")


class Wish(Closed):
    """What the student has said so far."""
    topic: Literal["factorisation", "discriminant"] | None
    minutes: int | None = Field(ge=0, le=999)       # 0 means no limit
    exam: Literal["today", "tomorrow", "this_week", "later"] | None
    unfinished: Unfinished | None


class PageText(Closed):
    title: str
    lines: list[str]
    says: list[str]             # things the student could say next
    scene: Scene | None


def opening(wish: Wish) -> PageText:
    if not (wish.topic or wish.exam or wish.minutes is not None):
        lines, says = ["Tell me about an exam, how long you have, or something that puzzles you."], [
            "I have an exam tomorrow and 20 minutes", "Practise solving by factorising", "Practise graphs and roots",
            "Why do some curves never touch the x-axis?"]
        if wish.unfinished:
            unit = wish.unfinished.unit.replace("_", " ")
            lines.insert(0, f"You stopped in the middle of {unit} {wish.unfinished.when}.")
            says.insert(0, "Carry on where I left off")
        return PageText(title="What would you like to work on?", lines=lines, says=says, scene=CURVE)
    heard = _heard(wish)
    if wish.topic is None:
        return PageText(title="What should we practise?", lines=heard, says=list(TOPICS.values()), scene=CURVE)
    return PageText(title="How long do you have?", lines=heard, says=["10 minutes", "20 minutes", "Half an hour", "No limit"], scene=CURVE)


def _heard(wish: Wish) -> list[str]:
    time = None
    if wish.minutes is not None:
        time = "there's no time limit" if wish.minutes == 0 else f"you have {wish.minutes} minute{'' if wish.minutes == 1 else 's'}"
    parts = [part for part in (EXAMS[wish.exam] if wish.exam else None, time) if part]
    said = ", and ".join(parts)
    lines = said[:1].upper() + said[1:] + "." if said else ""
    if wish.topic:
        lines = f"{lines} We'll practise {TOPICS[wish.topic].lower()}.".strip()
    return [lines]
