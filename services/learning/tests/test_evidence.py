from datetime import datetime, timedelta

import pytest

from learning.evidence import Observation, estimate, shown_families

START = datetime(2026, 12, 26, 9, 0)


def obs(outcome, family="f1", t=1, assisted=False, corrected=False, correction_assisted=False, repeat=False):
    return Observation(
        skill="root_solving", outcome=outcome, assisted=assisted, corrected=corrected,
        correction_assisted=correction_assisted, repeat=repeat, family=family,
        activity_id=f"q{t}", attempt_id=f"a{t}", at=START + timedelta(minutes=t))


@pytest.mark.parametrize("history, state", [
    ([], "UNKNOWN"),
    ([obs("error")], "UNKNOWN"),
    ([obs("error", corrected=True)], "EMERGING"),
    ([obs("error", corrected=True, correction_assisted=True)], "ASSISTED"),
    ([obs("error", assisted=True, corrected=True)], "ASSISTED"),
    ([obs("error", corrected=True, t=1), obs("success", t=2)], "EMERGING"),       # Arjun
    ([obs("partial")], "EMERGING"),
    ([obs("partial", assisted=True)], "UNKNOWN"),
    ([obs("success")], "EMERGING"),
    ([obs("success", t=1), obs("success", t=2)], "EMERGING"),                      # same family
    ([obs("success", "f1", 1), obs("success", "f2", 2)], "DEMONSTRATED"),
    ([obs("success", "f1", 1), obs("success", "f2", 2), obs("error", t=3)], "REVIEW_REQUIRED"),
    ([obs("success", "f1", 1), obs("error", t=2), obs("success", "f2", 3)], "DEMONSTRATED"),
    ([obs("success", assisted=True)], "ASSISTED"),
    ([obs("success", "f1", 1, assisted=True), obs("success", "f2", 2)], "EMERGING"),
    ([obs("success", "f1", 1), obs("success", "f2", 2, repeat=True)], "EMERGING"),
    ([obs("success", repeat=True)], "UNKNOWN"),
    ([obs("success", "f1", 1), obs("error", t=2, repeat=True)], "REVIEW_REQUIRED"),
])
def test_state(history, state):
    assert estimate(history) == state


def test_order_given_does_not_matter():
    history = [obs("success", "f1", 1), obs("success", "f2", 2), obs("error", t=3)]
    assert estimate(history[::-1]) == "REVIEW_REQUIRED"


@pytest.mark.parametrize("history, shown", [
    ([], set()),
    ([obs("success", "root_solving/two_roots")], {"root_solving/two_roots"}),
    ([obs("success", "root_solving/two_roots", assisted=True)], set()),
    ([obs("success", "root_solving/two_roots", repeat=True)], set()),
    ([obs("error", "root_solving/two_roots", corrected=True)], set()),
    ([obs("success", "root_solving/two_roots", 1), obs("error", "root_solving/two_roots", 2)], set()),
    ([obs("success", "root_solving/two_roots", 1), obs("error", "root_solving/hidden_case", 2)], {"root_solving/two_roots"}),
])
def test_a_kind_of_question_is_shown_by_a_success_alone_that_no_later_error_undoes(history, shown):
    assert shown_families(history) == shown
