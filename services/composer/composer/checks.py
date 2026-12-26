"""Checks a model's reply before a student sees any of it. Numbers and mathematical statements come only from code."""

import re
from typing import Literal

from pydantic import Field, ValidationError

from .scenes import projectile, touch_reachable
from .segment import Closed, Control, FollowUp, Question, Rule, Scene, Segment

MARKERS = ("a", "b", "c", "line", "crossings", "D", "touch_value")
MAX_WORDS = 60
_LIMITS = {"a": 3, "b": 12, "c": 20, "line": 20}
_WIDEST = 60

_NUMBER_WORDS = re.compile(
    r"\b(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|hundred|once|twice|thrice|both|none|never"
    r"|no (?:real )?(?:roots?|solutions?|crossings?|points?)|single|double|pair)\b", re.IGNORECASE)
_MARKER = re.compile(r"\{(\w+)\}")


class Rejected(Exception):
    """Why a reply was refused. The reason goes back to the model once."""


class _ReplyControl(Closed):
    name: str
    min: int
    max: int


class _ReplyScene(Closed):
    component: Literal["parabola", "projectile"]
    a: int | None
    b: int | None
    c: int | None
    speed: int | None
    line: int
    control: _ReplyControl


class _ReplyLabels(Closed):
    curve: str
    line: str


class _Reply(Closed):
    """What a model fills in."""
    explanation: list[str] = Field(min_length=1, max_length=3)
    principles: list[str] = Field(min_length=1, max_length=3)
    scene: _ReplyScene
    labels: _ReplyLabels
    question: Question
    rules: list[Rule]
    follow_ups: list[FollowUp] = Field(min_length=1, max_length=3)


def check(reply: object, unit: dict, strategy: str) -> Segment:
    try:
        parsed = _Reply.model_validate(reply)
    except ValidationError as error:
        first = error.errors()[0]
        where = ".".join(str(part) for part in first["loc"])
        raise Rejected(f"the format is wrong at {where or 'the top level'}: {first['msg']}") from None

    for text in parsed.explanation:
        _check_text(text, "explanation", MAX_WORDS)
    _check_text(parsed.question.text, "question", 40)
    for rule in parsed.rules:
        _check_text(rule.say, "rules", 40)
    for follow_up in parsed.follow_ups:
        _check_text(follow_up.label, "follow_ups", 8)
        _check_text(follow_up.request, "follow_ups", 20)
    for label in (parsed.labels.curve, parsed.labels.line):
        _check_text(label, "labels", 6)

    unknown = set(parsed.principles) - set(unit["principles"])
    if unknown:
        raise Rejected(f"unknown principle {sorted(unknown)[0]}; use {', '.join(unit['principles'])}")
    if sorted(rule.crossings for rule in parsed.rules) != [0, 1, 2]:
        raise Rejected("rules must have exactly one entry for each of 0, 1 and 2 crossings")
    scene = _scene(parsed.scene).model_copy(update={"labels": parsed.labels.model_dump()})
    if not touch_reachable(scene):
        raise Rejected("the control cannot reach the place where curve and line touch at a whole number")
    if (scene.a, scene.b, scene.c - scene.line) in unit["practice"]:
        raise Rejected("this scene shows the answer to a practice question; choose other values")
    return Segment(level="L3", strategy=strategy, explanation=parsed.explanation, principles=parsed.principles, scene=scene,
                   question=parsed.question, rules=parsed.rules, follow_ups=parsed.follow_ups, ai_written=True)


def _check_text(text: str, where: str, max_words: int) -> None:
    if not text.strip():
        raise Rejected(f"{where}: a text is empty")
    if len(text.split()) > max_words or len(text) > max_words * 12:
        raise Rejected(f"{where}: a text is too long, use at most {max_words} words")
    if "<" in text or ">" in text:
        raise Rejected(f"{where}: write plain text without < or >")
    for name in _MARKER.findall(text):
        if name not in MARKERS:
            raise Rejected(f"{where}: unknown marker {{{name}}}; use {', '.join(MARKERS)}")
    plain = _MARKER.sub("", text)
    if "{" in plain or "}" in plain:
        raise Rejected(f"{where}: a marker is not closed")
    if any(character.isnumeric() for character in plain):
        raise Rejected(f"{where}: write no digits; use a marker such as {{line}}")
    if word := _NUMBER_WORDS.search(plain):
        raise Rejected(f"{where}: write no number words such as '{word[0]}'; code states how many")


def _scene(raw: _ReplyScene) -> Scene:
    control = raw.control
    if control.min >= control.max or control.max - control.min > _WIDEST:
        raise Rejected("control: the range is empty or too wide")
    if raw.component == "projectile":
        if control.name != "line":
            raise Rejected("control: a projectile scene moves the line")
        try:
            scene = projectile(raw.speed or 0, raw.line, control.min, control.max)
        except ValueError as error:
            raise Rejected(f"scene or control: {error}") from None
    else:
        if control.name not in ("c", "line"):
            raise Rejected("control: a parabola scene moves c or line")
        values = {"a": raw.a, "b": raw.b, "c": raw.c, "line": raw.line}
        for name, value in values.items():
            if value is None or abs(value) > _LIMITS[name]:
                raise Rejected(f"scene: {name} must be from -{_LIMITS[name]} to {_LIMITS[name]}")
        if raw.a == 0:
            raise Rejected("scene: a cannot be 0")
        scene = Scene(component="parabola", **values, control=Control(name=control.name, min=control.min, max=control.max))
    if not control.min <= getattr(scene, control.name) <= control.max:
        raise Rejected(f"control: {control.name} starts outside its range")
    return scene

