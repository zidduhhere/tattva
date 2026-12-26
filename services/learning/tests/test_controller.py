from datetime import datetime, timedelta

import pytest

from learning.content import load_content
from learning.controller import AttemptSummary, End, Start, choose_activity, next_step

CONTENT = load_content()
LONG_AGO = datetime(2026, 12, 1)


def step(attempts=(), goal="quick_revision", unit="root_solving", seen=None, remaining_s=None, shown=()):
    return next_step(goal, unit, list(attempts), seen or {}, remaining_s, CONTENT, set(shown))


def did(activity_id, role, outcome, error=None):
    return AttemptSummary(activity_id, role, outcome, error)


ARJUN = did("root_solving_01", "main", "corrected", "root_sign")


def test_revision_starts_with_the_last_skill_in_the_path():
    assert step() == Start("root_solving_01", "main", repeat=False)
    assert step(unit="graph_roots") == Start("graph_roots_01", "main", repeat=False)


@pytest.mark.parametrize("outcome", ["correct", "corrected"])
def test_success_leads_to_a_check_on_a_different_question(outcome):
    assert step([did("root_solving_01", "main", outcome)]) == Start("root_solving_02", "check", repeat=False)


@pytest.mark.parametrize("error, unit", [
    ("root_sign", "zero_product"), ("wrong_root", "zero_product"), ("lost_root", "zero_product"),
    ("factorisation_slip", "factor_equivalence"), ("rearrangement_slip", "standard_form"),
])
def test_failure_leads_to_support_for_that_step(error, unit):
    chosen = step([did("root_solving_01", "main", "failed", error)])
    assert (chosen.role, CONTENT.activities[chosen.activity_id]["unit"]) == ("support", unit)


def test_support_happens_once_then_the_check():
    failed = did("root_solving_01", "main", "failed", "root_sign")
    chosen = step([failed, did("zero_product_01", "support", "failed", "root_sign")])
    assert chosen == Start("root_solving_02", "check", repeat=False)


def test_no_support_from_the_unit_being_studied():
    failed = did("zero_product_01", "main", "failed", "root_sign")
    assert step([failed], unit="zero_product") == Start("zero_product_02", "check", repeat=False)


@pytest.mark.parametrize("outcome, session", [("correct", "achieved"), ("corrected", "achieved"), ("failed", "partial")])
def test_the_check_ends_the_session(outcome, session):
    assert step([ARJUN, did("root_solving_02", "check", outcome)]) == End(session, None)


def test_a_question_must_leave_time_for_the_recap():
    assert step([ARJUN], remaining_s=180).activity_id == "root_solving_02"
    assert step([ARJUN], remaining_s=179) == End("partial", "no_time")
    assert step(remaining_s=170) == End("unmet", "no_time")


def test_doubt_resolution_needs_one_success():
    assert step([ARJUN], goal="doubt_resolution") == End("achieved", None)
    failed = did("root_solving_01", "main", "failed", "root_sign")
    assert step([failed], goal="doubt_resolution").role == "support"


def test_fallback_question_comes_last():
    seen = {f"root_solving_0{n}": LONG_AGO for n in (1, 2, 4)}
    assert choose_activity(CONTENT, "root_solving", seen, set(), None).activity_id == "root_solving_05"
    seen["root_solving_05"] = LONG_AGO
    assert choose_activity(CONTENT, "root_solving", seen, set(), None).activity_id == "root_solving_03"


def test_when_all_are_seen_the_oldest_is_repeated():
    seen = {f"root_solving_0{n}": LONG_AGO + timedelta(days=(n + 2) % 5) for n in range(1, 6)}
    choice = choose_activity(CONTENT, "root_solving", seen, set(), None)
    assert (choice.activity_id, choice.repeat) == ("root_solving_03", True)
    assert choose_activity(CONTENT, "root_solving", seen, {"root_solving_03"}, None).activity_id == "root_solving_04"


def test_a_question_is_never_repeated_within_a_session():
    used = [did(f"root_solving_0{n}", "main", "failed") for n in range(1, 6)]
    assert step(used) == End("partial", "no_more_questions")


def kind(start):
    activity = CONTENT.activities[start.activity_id]
    return f"{activity['unit']}/{activity['family']}"


@pytest.mark.parametrize("unit", list(CONTENT.units))
def test_a_kind_shown_alone_is_followed_by_the_other_kind(unit):
    first = step(unit=unit)
    second = step([did(first.activity_id, "main", "correct")], unit=unit, shown={kind(first)})
    assert second.role == "check" and kind(second) != kind(first)


@pytest.mark.parametrize("unit", list(CONTENT.units))
@pytest.mark.parametrize("outcome", ["correct", "corrected"])       # correct, but with help
def test_a_kind_not_yet_shown_alone_is_asked_again(unit, outcome):
    first = step(unit=unit)
    second = step([did(first.activity_id, "main", outcome)], unit=unit)
    assert second.activity_id != first.activity_id and kind(second) == kind(first)


def test_a_new_lesson_starts_with_the_kind_not_yet_shown():
    assert step(shown={"root_solving/two_roots"}) == Start("root_solving_04", "main", repeat=False)
    assert step(shown={"root_solving/two_roots", "root_solving/hidden_case"}).activity_id == "root_solving_01"


def test_time_and_new_questions_matter_more_than_the_kind():
    slow = max(a["duration_s"] for a in CONTENT.activities.values() if a["id"] in ("root_solving_04", "root_solving_05"))
    quick = CONTENT.activities["root_solving_01"]["duration_s"]
    if quick < slow:
        assert step(shown={"root_solving/two_roots"}, remaining_s=quick + 60).activity_id == "root_solving_01"
    seen = {"root_solving_04": LONG_AGO, "root_solving_05": LONG_AGO}
    assert not step(shown={"root_solving/two_roots"}, seen=seen).repeat
