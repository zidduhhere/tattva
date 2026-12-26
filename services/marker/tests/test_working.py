from itertools import permutations
from pathlib import Path

import pytest
import yaml
from conftest import ACTIVITIES

from marker.working import mark_working

CASES = yaml.safe_load((Path(__file__).parent / "marked_solutions.yaml").read_text())


@pytest.mark.parametrize("case", CASES, ids=lambda case: f"{case['q']}: {' / '.join(case['lines'])}")
def test_marked_solution(case):
    marked = mark_working(ACTIVITIES[case["q"]], case["lines"])
    assert marked.result == case["result"]
    found = marked.first_error
    assert (found and [found.line, found.error]) == case.get("error")
    if "detail" in case:
        assert found.detail == case["detail"]
    if "after_gap" in case:
        assert found.after_gap is case["after_gap"]
    assert marked.missing_roots == case.get("missing", [])
    if "answer" in case:
        assert marked.answer_correct is case["answer"]
    if "status" in case:
        assert [line.status for line in marked.lines] == case["status"]
    if "skills" in case:
        assert {s.id.rsplit(".", 1)[-1]: s.outcome for s in marked.skills} == case["skills"]


def test_missing_equals_zero_is_offered_back():
    marked = mark_working(ACTIVITIES["root_solving_01"], ["(x-2)(x-3)", "x=2,3"])
    assert "(x-2)(x-3) = 0" in marked.lines[0].note


ROOT_QUESTIONS = [a for a in ACTIVITIES.values() if a["kind"] == "roots"]


def bracket(root):
    return "x" if root == 0 else f"(x {'-' if root > 0 else '+'} {abs(root)})"


@pytest.mark.parametrize("activity", ROOT_QUESTIONS, ids=lambda a: a["id"])
def test_correct_working_is_never_marked_wrong(activity):
    """Every question, every root order, whole-line and one-case-at-a-time styles."""
    roots = activity["answer"]
    factors = roots * 2 if len(roots) == 1 else roots
    for order in permutations(roots):
        product = "".join(bracket(root) for root in factors) + " = 0"
        cases = [f"x - {root} = 0".replace("- -", "+ ") for root in order]
        answers = [f"x = {root}" for root in order]
        one_at_a_time = [line for pair in zip(cases, answers) for line in pair]
        for lines in (
            [product, " or ".join(cases), " or ".join(answers)],
            [product, ", ".join(answers)],
            [product, *one_at_a_time],
            [product, *cases, *answers],
            [product, *cases, *reversed(answers)],
            [", ".join(answers)],
        ):
            assert mark_working(activity, lines).result == "correct", lines
