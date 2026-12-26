"""The journey takes a new student through the topic in the order of the knowledge map."""

import pytest

from learning.content import load_content

ORDER = ["standard_form", "factor_pairs", "factor_equivalence", "zero_product", "root_solving",
         "discriminant_value", "root_nature", "graph_roots", "discriminant_conditions"]


def journey(student):
    return student.http.get(f"/api/learning/journey?learner_id={student.learner}").json()


def carry_on(student):
    reply = student.http.post("/api/learning/journey", json={"learner_id": student.learner})
    if reply.status_code == 200:
        student.view = reply.json()
    return reply


def answer(student, wrong=False):
    """Send the right answer to a question about standard form."""
    activity = student.http.app.state.content.activities[student.view["activity"]["id"]]
    numbers = [n + 1 if wrong else n for n in activity["answer"]]
    assert student.submit(content={"numbers": numbers}).status_code == 200


def test_the_order_comes_from_the_paths_in_the_map():
    assert load_content().journey() == ORDER


def test_a_new_student_starts_at_the_first_skill(student):
    assert journey(student) == {"new": True, "next": "standard_form"}
    assert carry_on(student).status_code == 200
    assert (student.view["goal"], student.view["unit"], student.view["remaining_s"]) == ("learn", "standard_form", None)
    assert journey(student)["new"] is False


def test_the_first_question_has_the_explanation_beside_it_and_counts_as_helped(student):
    carry_on(student)
    assert student.view["layout"] == {"explanation": "standard_form"}
    assert student.view["attempt"]["assisted"] is True
    answer(student)
    assert student.states()["standard_form"] == "ASSISTED"


def test_the_second_question_is_on_their_own_and_finishes_the_skill(student):
    carry_on(student)
    answer(student)
    student.session("next")
    assert (student.view["attempt"]["role"], student.view["attempt"]["assisted"], student.view["layout"]) == ("check", False, {})
    answer(student)
    student.session("next")
    assert (student.view["phase"], student.view["outcome"]) == ("done", "achieved")
    assert student.states()["standard_form"] == "EMERGING"
    assert journey(student) == {"new": False, "next": "factor_pairs"}
    carry_on(student)
    assert student.view["unit"] == "factor_pairs"


def test_a_skill_that_went_wrong_is_taught_again(student):
    carry_on(student)
    for _ in range(2):
        answer(student, wrong=True)
        answer(student, wrong=True)
        student.session("next")
    assert student.view["phase"] == "done"
    first = student.view["session_id"]
    carry_on(student)
    assert student.view["unit"] == "standard_form" and student.view["session_id"] != first


def test_an_unfinished_step_is_carried_on_not_started_again(student):
    carry_on(student)
    first = student.view["session_id"]
    student.session("pause")
    carry_on(student)
    assert (student.view["session_id"], student.view["status"]) == (first, "active")


def test_revising_something_else_does_not_move_the_journey(student):
    student.start()
    assert journey(student) == {"new": False, "next": "standard_form"}


def test_the_journey_ends_after_the_last_skill(student):
    store = student.http.app.state.sessions.store
    for unit in ORDER:
        student.start(unit=unit)
        store.update("session", student.view["session_id"], goal="learn", status="ended", outcome="achieved")
    assert journey(student) == {"new": False, "next": None}
    reply = carry_on(student)
    assert (reply.status_code, reply.json()["detail"]) == (409, "You've been through every skill in this topic.")


@pytest.mark.parametrize("learner", ["someone-real", ""])
def test_only_fictional_learners(http, learner):
    assert http.get(f"/api/learning/journey?learner_id={learner}").status_code == 404
    assert http.post("/api/learning/journey", json={"learner_id": learner}).status_code == 404


def test_the_browser_cannot_start_a_learning_step_directly(http):
    body = {"learner_id": "guest", "goal": "learn", "unit": "root_solving"}
    assert http.post("/api/learning/sessions", json=body).status_code == 422
