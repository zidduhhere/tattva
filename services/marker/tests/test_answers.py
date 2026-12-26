import pytest
from conftest import ACTIVITIES

from marker.answers import mark

FORMS = [a for a in ACTIVITIES.values() if a["kind"] != "roots"]
NUMBER_LISTS = ("standard_form", "factor_pair", "factorisation", "k_values")


def as_content(activity, answer, reason=None):
    kind = activity["kind"]
    if kind == "roots":
        return {"lines": [f"x = {root}" for root in answer]}
    if kind in NUMBER_LISTS:
        return {"numbers": answer}
    if kind == "discriminant":
        return {"number": answer}
    if kind == "k_range":
        return answer
    if kind == "root_nature":
        return {"choice": answer, "reason": reason}
    return {"choice": answer}


@pytest.mark.parametrize("activity", ACTIVITIES.values(), ids=lambda a: a["id"])
def test_stored_answer_is_correct(activity):
    reason = activity.get("reason", {}).get("answer")
    marked = mark(activity, as_content(activity, activity["answer"], reason))
    assert marked.result == "correct"
    assert [(s.id, s.outcome) for s in marked.skills] == [(s, "success") for s in activity["observes"]["answer_only"]]


WRONG = [(a, w) for a in ACTIVITIES.values() for w in a.get("wrong_answers", []) if w["answer"] != []]


@pytest.mark.parametrize("activity, wrong", WRONG, ids=lambda v: v.get("id") or v["error"])
def test_listed_wrong_answers(activity, wrong):
    marked = mark(activity, as_content(activity, wrong["answer"]))
    assert marked.result in ("incorrect", "incomplete")
    if activity["kind"] != "roots":
        assert marked.first_error.error == wrong["error"]


def test_order_matters_only_for_standard_form():
    assert mark(ACTIVITIES["factor_pairs_01"], {"numbers": [4, 3]}).result == "correct"
    assert mark(ACTIVITIES["factor_pairs_01"], {"numbers": [6, 2]}).first_error.error == "product_only"
    assert mark(ACTIVITIES["standard_form_01"], {"numbers": [10, -7, 1]}).result == "incorrect"


def test_unlisted_wrong_answer_has_a_plain_name():
    assert mark(ACTIVITIES["factor_pairs_01"], {"numbers": [50, 60]}).first_error.error == "wrong_answer"


@pytest.mark.parametrize("reason", [0, None])
def test_right_choice_wrong_reason(reason):
    marked = mark(ACTIVITIES["root_nature_04"], {"choice": "no_real", "reason": reason})
    assert marked.result == "incomplete"
    assert marked.first_error.error == "wrong_reason"
    assert marked.skills[0].outcome == "partial"


def test_one_of_two_k_values_is_incomplete():
    assert mark(ACTIVITIES["discriminant_conditions_01"], {"numbers": [6]}).result == "incomplete"


def test_unknown_kind_is_not_judged():
    marked = mark({**ACTIVITIES["factor_pairs_01"], "kind": "essay"}, {"numbers": [1]})
    assert marked.result == "cannot_judge" and marked.skills == []


@pytest.mark.parametrize("question, content", [
    ("root_solving_01", {"numbers": [2, 3]}),
    ("root_solving_01", {"lines": "x = 2"}),
    ("root_solving_01", {"lines": []}),
    ("factor_pairs_01", {"numbers": ["3", "4"]}),
    ("factor_pairs_01", {"numbers": [3, 4], "state": "DEMONSTRATED"}),
    ("discriminant_conditions_04", {"op": "=", "bound": 4}),
    ("graph_roots_01", {"choice": None}),
])
def test_wrong_shape_is_refused(question, content):
    with pytest.raises(ValueError):
        mark(ACTIVITIES[question], content)
