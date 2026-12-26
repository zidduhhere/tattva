"""Mark a submission of any kind. Typed working goes to working.py."""

from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StrictBool, StrictInt, StrictStr

from .knowledge import check_answer
from .result import FirstError, MarkResult, Skill
from .working import mark_working


class _Content(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Working(_Content):
    lines: Annotated[list[StrictStr], Field(min_length=1, max_length=40)]


class Numbers(_Content):
    numbers: Annotated[list[StrictInt], Field(min_length=1, max_length=5)]


class Number(_Content):
    number: StrictInt


class YesNo(_Content):
    choice: StrictBool


class Count(_Content):
    choice: StrictInt


class Nature(_Content):
    choice: Literal["two_distinct", "one_repeated", "no_real"]
    reason: StrictInt | None = None


class Range(_Content):
    op: Literal["<", ">"]
    bound: StrictInt


_SHAPES = {
    "roots": Working,
    "standard_form": Numbers,
    "factor_pair": Numbers,
    "factorisation": Numbers,
    "k_values": Numbers,
    "discriminant": Number,
    "verify_factorisation": YesNo,
    "x_axis_count": Count,
    "root_nature": Nature,
    "k_range": Range,
}


def mark(activity: dict, content: dict) -> MarkResult:
    """Raises ValueError when the content does not fit this kind of question."""
    shape = _SHAPES.get(activity["kind"])
    if shape is None:
        return MarkResult(result="cannot_judge")
    given = shape.model_validate(content)
    if isinstance(given, Working):
        return mark_working(activity, given.lines)
    answer = _answer(given)
    if check_answer(activity, answer) is None:
        if "reason" in activity and given.reason != activity["reason"]["answer"]:
            return _marked(activity, "incomplete", "wrong_reason", "partial", answer_correct=True)
        return _marked(activity, "correct", None, "success", answer_correct=True)
    error = _error_name(activity, answer)
    if activity["kind"] == "k_values" and set(answer) < set(activity["answer"]):
        return _marked(activity, "incomplete", error, "partial", answer_correct=False)
    return _marked(activity, "incorrect", error, "error", answer_correct=False)


def _answer(given: _Content):
    match given:
        case Numbers(numbers=numbers):
            return numbers
        case Number(number=number):
            return number
        case Range():
            return given.model_dump()
    return given.choice


def _error_name(activity: dict, answer) -> str:
    def same(listed):
        if isinstance(answer, list) and activity["kind"] != "standard_form":
            return sorted(listed) == sorted(answer)
        return listed == answer

    for wrong in activity.get("wrong_answers", []):
        if same(wrong["answer"]):
            return wrong["error"]
    return "wrong_answer"


def _marked(activity, result, error, outcome, answer_correct) -> MarkResult:
    return MarkResult(
        result=result,
        answer_correct=answer_correct,
        first_error=FirstError(error=error) if error else None,
        skills=[Skill(id=skill, outcome=outcome) for skill in activity["observes"]["answer_only"]],
    )
