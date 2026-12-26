"""What marking one submission produces."""

from typing import Literal

from pydantic import BaseModel


class LineResult(BaseModel):
    text: str
    # follows: consistent with the student's own earlier mistake. unchecked: after a mistake, not judged.
    status: Literal["correct", "incorrect", "follows", "unchecked", "cannot_judge", "not_marked"]
    note: str | None = None


class FirstError(BaseModel):
    line: int | None = None     # counted from 1; none for form answers
    error: str
    detail: dict | None = None
    after_gap: bool = False     # an unreadable line sits just before it


class Skill(BaseModel):
    id: str
    outcome: Literal["success", "partial", "error"]


class MarkResult(BaseModel):
    result: Literal["correct", "incorrect", "incomplete", "cannot_judge"]
    answer_correct: bool | None = None
    lines: list[LineResult] = []
    first_error: FirstError | None = None
    missing_roots: list[int] = []
    skills: list[Skill] = []
