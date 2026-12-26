"""One piece of teaching: some text, a scene to move, a question, and what to say for each outcome."""

from typing import Literal

from pydantic import BaseModel, ConfigDict


class Closed(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)


class Control(Closed):
    """The one thing the student can move, in whole steps."""
    name: Literal["c", "line"]
    min: int
    max: int


class Scene(Closed):
    """A curve y = ax^2 + bx + c and a level line. For a ball, y is height, x is time and b is the starting speed."""
    component: Literal["parabola", "projectile"]
    a: int
    b: int
    c: int
    line: int
    control: Control
    labels: dict[Literal["curve", "line"], str] = {}


class Rule(Closed):
    crossings: Literal[0, 1, 2]
    say: str


class Question(Closed):
    text: str
    kind: Literal["predict_crossings", "find_touch"]


class FollowUp(Closed):
    label: str
    request: str


class Segment(Closed):
    level: Literal["L1", "L2", "L3"]
    strategy: str
    explanation: list[str]
    principles: list[str]
    scene: Scene
    question: Question
    rules: list[Rule]
    follow_ups: list[FollowUp]
    ai_written: bool
