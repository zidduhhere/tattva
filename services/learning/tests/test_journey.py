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
    assert journey(student) == {"new": True, "next": "standard_form", "again": False}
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
    assert journey(student) == {"new": False, "next": "factor_pairs", "again": False}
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
    assert journey(student) == {"new": False, "next": "standard_form", "again": False}


def test_the_journey_ends_after_the_last_skill(student):
    store = student.http.app.state.sessions.store
    for unit in ORDER:
        student.start(unit=unit)
        store.update("session", student.view["session_id"], goal="learn", status="ended", outcome="achieved")
    assert journey(student) == {"new": False, "next": None, "again": False}
    reply = carry_on(student)
    assert (reply.status_code, reply.json()["detail"]) == (409, "You've been through every skill in this topic.")


@pytest.mark.parametrize("learner", ["someone-real", ""])
def test_only_fictional_learners(http, learner):
    assert http.get(f"/api/learning/journey?learner_id={learner}").status_code == 404
    assert http.post("/api/learning/journey", json={"learner_id": learner}).status_code == 404


def test_the_browser_cannot_start_a_learning_step_directly(http):
    body = {"learner_id": "guest", "goal": "learn", "unit": "root_solving"}
    assert http.post("/api/learning/sessions", json=body).status_code == 422


def finish(student):
    """Teach and check the skill the student is on, all right."""
    carry_on(student)
    solve(student)
    student.session("next")
    solve(student)
    student.session("next")
    assert student.view["outcome"] == "achieved"


def solve(student, wrong=False):
    """Answer any question about standard form or factor pairs."""
    activity = student.http.app.state.content.activities[student.view["activity"]["id"]]
    numbers = [n + 1 if wrong else n for n in activity["answer"]]
    assert student.submit(content={"numbers": numbers}).status_code == 200


def slip(student, unit, clock):
    """Get a question wrong while revising, then leave."""
    clock.skip(minutes=5)
    student.start(unit=unit)
    solve(student, wrong=True)
    student.session("end")


def test_a_shaken_skill_the_next_one_needs_is_gone_over_first(student, clock):
    finish(student)
    slip(student, "standard_form", clock)
    assert student.states()["standard_form"] == "REVIEW_REQUIRED"
    assert journey(student) == {"new": False, "next": "standard_form", "again": True}
    carry_on(student)
    assert (student.view["unit"], student.view["goal"], student.view["again"]) == ("standard_form", "learn", True)


def test_going_over_it_leads_back_to_the_next_skill(student, clock):
    finish(student)
    slip(student, "standard_form", clock)
    clock.skip(minutes=5)
    finish(student)
    assert journey(student) == {"new": False, "next": "factor_pairs", "again": False}


def test_it_is_gone_over_once_for_each_slip_even_if_it_needed_a_correction(student, clock):
    """Otherwise a student who keeps needing one correction could never move on."""
    finish(student)
    slip(student, "standard_form", clock)
    clock.skip(minutes=5)
    carry_on(student)
    for _ in range(2):
        solve(student, wrong=True)
        solve(student)
        clock.skip(seconds=30)
        student.session("next")
    assert (student.view["outcome"], student.states()["standard_form"]) == ("achieved", "REVIEW_REQUIRED")
    assert journey(student)["next"] == "factor_pairs"
    slip(student, "standard_form", clock)
    assert journey(student) == {"new": False, "next": "standard_form", "again": True}


def test_a_shaken_skill_the_next_one_does_not_need_can_wait(student, clock):
    """factor_pairs is not needed for the discriminant, so it is left until the end."""
    store = student.http.app.state.sessions.store
    finish(student)
    finish(student)
    for unit in ORDER[2:5]:
        student.start(unit=unit)
        store.update("session", student.view["session_id"], goal="learn", status="ended", outcome="achieved")
    slip(student, "factor_pairs", clock)
    assert student.states()["factor_pairs"] == "REVIEW_REQUIRED"
    assert journey(student) == {"new": False, "next": "discriminant_value", "again": False}
    for unit in ORDER[5:]:
        student.start(unit=unit)
        store.update("session", student.view["session_id"], goal="learn", status="ended", outcome="achieved")
    assert journey(student) == {"new": False, "next": "factor_pairs", "again": True}


def test_what_a_skill_needs_comes_from_the_essential_links():
    needs = load_content().needs
    assert needs("factor_pairs") == {"standard_form"}
    assert needs("root_solving") == {"standard_form", "factor_pairs", "factor_equivalence", "zero_product"}
    assert needs("graph_roots") == {"standard_form", "discriminant_value", "root_nature"}      # root_solving only helps


def test_the_conversation_can_ask_how_far_the_student_is(student):
    finish(student)
    reply = student.http.post("/internal/progress", json={"learner_id": "guest"}).json()
    assert reply == {"states": student.states(), "next": "factor_pairs"}
