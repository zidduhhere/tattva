import json

import pytest
from conftest import Student

WRONG = ["x^2-5x+6=0", "(x-2)(x-3)=0", "x=-2,-3"]
RIGHT = ["(x-2)(x-3)=0", "x=2,3"]


def test_arjun_sequence(student):
    view = student.start()
    assert (view["activity"]["id"], view["phase"], view["status"]) == ("root_solving_01", "attempting", "active")
    assert view["remaining_s"] == 600

    view = student.submit(*WRONG).json()["session"]
    assert view["phase"] == "reflection"
    assert view["attempt"]["evaluation"]["first_error"]["line"] == 3
    assert view["attempt"]["probe"]
    assert view["solution"] is None
    assert view["attempt"]["evaluation"]["missing_roots"] == []

    view = student.submit("(x-2)(x-3)=0", "x=2 or x=3").json()["session"]
    assert view["phase"] == "recap"
    assert view["attempt"]["revision"] == 2
    assert view["solution"]["answer"] == [2, 3]
    assert student.states()["root_solving"] == "EMERGING"

    assert student.session("pause").json()["status"] == "paused"
    assert student.session("resume").json()["phase"] == "recap"
    view = student.session("next").json()
    assert (view["activity"]["id"], view["attempt"]["role"]) == ("root_solving_02", "check")
    student.submit("(x+3)(x-2)=0", "x=-3,2")
    view = student.session("next").json()
    assert (view["status"], view["outcome"], view["phase"]) == ("ended", "achieved", "done")

    states = student.states()
    assert states["factor_equivalence"] == states["root_solving"] == "EMERGING"
    assert states["zero_product"] == "UNKNOWN"


def test_lost_root_is_not_named_before_the_recap(student):
    student.start()
    view = student.submit("x=2").json()["session"]
    assert view["phase"] == "reflection"
    assert view["attempt"]["evaluation"]["first_error"]["error"] == "lost_root"
    assert view["attempt"]["evaluation"]["missing_roots"] == []
    view = student.submit("x=2").json()["session"]
    assert view["attempt"]["evaluation"]["missing_roots"] == [3]


def test_answer_never_reaches_the_browser_early(student):
    view = student.start(goal="doubt_resolution", unit="root_nature")
    assert "answer" not in json.dumps(view["activity"])
    assert "coefficients" not in json.dumps(view) and "wrong_answers" not in json.dumps(view)


def test_replay_returns_same_receipt(student):
    student.start()
    first = student.submit(*WRONG, submission_id="same").json()
    again = student.submit(*WRONG, submission_id="same", expected_revision=0).json()
    assert again["revision"] == first["revision"] == 1
    assert again["session"]["phase"] == "reflection"


def test_stale_revision_refused(student):
    student.start()
    student.submit(*WRONG)
    assert student.submit(*RIGHT, expected_revision=0).status_code == 409
    assert student.reload()["attempt"]["revision"] == 1


@pytest.mark.parametrize("content", [{"lines": ["", "  "]}, {"lines": []}, {"numbers": [2, 3]}, {}])
def test_empty_or_misfit_working_refused(student, content):
    student.start()
    before = student.states()
    reply = student.http.post(f"/api/learning/attempts/{student.view['attempt']['id']}/submissions", json={
        "submission_id": "s", "expected_revision": 0, "content": content})
    assert reply.status_code == 422
    view = student.reload()
    assert (view["attempt"]["revision"], view["phase"]) == (0, "attempting")
    assert student.states() == before


def test_marker_down(student, marker):
    student.start()
    marker.running = False
    view = student.submit(*WRONG).json()["session"]
    assert (view["phase"], view["attempt"]["revision"]) == ("pending", 1)
    assert student.session("pause").status_code == 200
    marker.running = True
    assert student.reload()["phase"] == "reflection"
    student.reload()
    assert len(marker.received) == 1


def test_tab_closed_overnight(student, clock):
    student.start()
    clock.skip(seconds=20)
    student.save(draft=["(x-2)"], layout={"graph": "beside"})
    clock.skip(hours=15)
    view = student.reload()
    assert view["draft"] == ["(x-2)"] and view["layout"] == {"graph": "beside"}
    assert view["remaining_s"] == 600 - 20 - 30


def test_paused_time_is_free(student, clock):
    student.start()
    student.session("pause")
    clock.skip(minutes=5)
    assert student.session("resume").json()["remaining_s"] == 600


def test_time_waiting_for_the_marker_is_free(student, clock, marker):
    student.start()
    marker.running = False
    student.submit(*WRONG)
    clock.skip(seconds=25)
    assert student.reload()["remaining_s"] == 600


def test_cannot_judge_costs_nothing(student):
    student.start()
    before = student.states()
    view = student.submit("banana").json()["session"]
    assert view["phase"] == "attempting"
    assert view["attempt"]["evaluation"]["result"] == "cannot_judge"
    assert student.states() == before
    student.submit(*WRONG)
    assert student.submit("(x-2)(x-3)=0", "x=2.0").json()["session"]["phase"] == "reflection"
    assert student.submit(*RIGHT).json()["session"]["phase"] == "recap"


def test_one_correction(student):
    student.start()
    student.submit(*WRONG)
    assert student.submit(*WRONG).json()["session"]["phase"] == "recap"
    assert student.submit(*RIGHT).status_code == 409


@pytest.mark.parametrize("action", ["hint", "solution", "graph-opened", "explanation-opened"])
def test_help_marks_attempt_assisted(student, action):
    student.start()
    assert student.attempt(action).status_code in (200, 204)
    assert student.view["attempt"]["assisted"] is True


def test_help_after_submitting(student):
    student.start()
    student.submit(*WRONG)
    student.attempt("graph-opened")
    assert student.view["attempt"]["assisted"] is False
    student.submit(*RIGHT)
    assert student.states()["root_solving"] == "ASSISTED"       # the correction had help


def test_hints_run_out_calmly(student):
    student.start()
    levels = [student.attempt("hint").json()["level"] for _ in range(6)]
    assert levels == [1, 2, 3, 4, 5, 5]
    assert len(student.view["attempt"]["hints"]) == 5


@pytest.mark.parametrize("unit, content", [
    ("root_nature", {"choice": "no_real", "reason": None}), ("graph_roots", {"choice": 2})])
def test_graph_locked_until_the_prediction(student, unit, content):
    student.start(goal="doubt_resolution", unit=unit)
    assert student.view["graph_locked"] is True
    assert student.attempt("graph-opened").status_code == 409
    assert student.view["attempt"]["assisted"] is False
    student.submit(content=content)
    assert student.view["graph_locked"] is False
    assert student.attempt("graph-opened").status_code == 204


def test_solution_without_answer(student):
    student.start()
    student.attempt("solution")
    assert student.view["phase"] == "recap" and student.view["solution"]["answer"] == [2, 3]
    assert student.states()["root_solving"] == "UNKNOWN"
    assert student.session("next").json()["attempt"]["role"] == "check"


def test_next_needs_a_finished_question(student):
    student.start()
    assert student.session("next").status_code == 409


def test_pause_from_every_phase(student, marker):
    def pauses(phase):
        assert student.view["phase"] == phase
        assert student.session("pause").json()["status"] == "paused"
        assert student.session("resume").json()["phase"] == phase

    student.start()
    pauses("attempting")
    student.submit(*WRONG)
    pauses("reflection")
    student.submit(*RIGHT)
    pauses("recap")


def test_content_edit_does_not_change_attempt(student, http, marker):
    student.start()
    http.app.state.content.activities["root_solving_01"] = {"id": "root_solving_01", "changed": True}
    student.submit(*WRONG)
    assert marker.received[0]["answer"] == [2, 3]


def test_end_early(student):
    student.start()
    assert student.session("end").json()["outcome"] == "unmet"
    student.start()
    student.submit(*WRONG)
    assert student.session("end").json()["outcome"] == "partial"
    assert student.submit(*RIGHT).status_code == 409


def test_practice_after_the_goal_is_met(student):
    student.start(goal="doubt_resolution", unit="root_solving", budget_s=None)
    student.submit(*RIGHT)
    assert student.session("next").json()["outcome"] == "achieved"
    view = student.session("next").json()
    assert (view["attempt"]["role"], view["status"], view["outcome"]) == ("practice", "active", "achieved")


def test_confirming_a_doubt_adds_no_evidence(student):
    student.start(goal="doubt_resolution", unit="zero_product")
    view = student.session("confirm-resolved").json()
    assert (view["outcome"], student.states()["zero_product"]) == ("resolved_unverified", "UNKNOWN")
    student.start()
    assert student.session("confirm-resolved").status_code == 409


def test_starting_a_lesson_pauses_the_last_one(student, http):
    first = student.start()["session_id"]
    student.start()
    listed = http.get("/api/learning/sessions?learner_id=guest").json()
    assert [(s["status"], s["session_id"] == first) for s in listed] == [("active", False), ("paused", True)]


def explore(http, learner="guest"):
    return http.post("/internal/explore", json={"learner_id": learner, "unit": "root_nature"}).json()


def test_explore_permission(student, http):
    assert explore(http) == {"allowed": True, "reason": None, "state": "UNKNOWN"}
    student.start()
    assert explore(http)["allowed"] is False
    student.submit(*RIGHT)
    assert explore(http)["allowed"] is True


def test_exploring_around_a_paused_question_counts_as_help(student, http):
    student.start(goal="doubt_resolution", unit="root_nature")
    student.session("pause")
    assert explore(http)["allowed"] is True
    assert student.reload()["attempt"]["assisted"] is True


@pytest.mark.parametrize("body", [
    {"learner_id": "someone_real", "goal": "quick_revision", "path": "factorisation"},
    {"learner_id": "guest", "goal": "quick_revision", "path": "calculus"},
    {"learner_id": "guest", "goal": "quick_revision"},
    {"learner_id": "guest", "goal": "exam", "path": "factorisation"},
    {"learner_id": "guest", "goal": "quick_revision", "path": "factorisation", "state": "DEMONSTRATED"},
])
def test_bad_start_refused(http, body):
    assert http.post("/api/learning/sessions", json=body).status_code in (404, 422)


def test_no_route_sets_an_estimate(http):
    spec = http.app.openapi()
    writable = [path for path, methods in spec["paths"].items() if set(methods) - {"get"}]
    bodies = [name for name in spec["components"]["schemas"] if name.endswith("Body")]
    fields = {field for name in bodies for field in spec["components"]["schemas"][name].get("properties", {})}
    assert bodies
    assert not [w for w in [*writable, *fields] if any(bad in w for bad in ("state", "estimate", "mastery"))]


def test_unit_page_and_unknown_ids(http):
    unit = http.get("/api/learning/units/root_solving").json()
    assert unit["explanation"] and unit["worked_example"]["steps"]
    assert http.get("/api/learning/units/nope").status_code == 404
    assert http.get("/api/learning/sessions/nope").status_code == 404


def test_refused_answer_keeps_the_draft(student):
    student.start()
    student.save(draft=["(x-2)(x-3)=0"])
    student.submit(content={"numbers": [2, 3]})
    assert student.reload()["draft"] == ["(x-2)(x-3)=0"]


def test_guests_are_separate(http):
    Student(http, "guest-one").start()
    assert http.get("/api/learning/sessions?learner_id=guest-two").json() == []


def test_a_new_question_closes_the_graph(student):
    student.start()
    student.submit(*RIGHT)
    student.save(layout={"graph": "beside"})
    assert student.session("next").json()["layout"] == {}


def test_checking_what_exploring_taught_uses_the_units_own_questions(student):
    first = student.start(unit="root_nature", after_exploring=True)
    assert first["activity"]["id"] == "root_nature_04"
    assert first["graph_locked"] is True and first["attempt"]["assisted"] is False
    student.session("end")
    assert student.start(unit="root_nature", after_exploring=True)["activity"]["id"] == "root_nature_05"
    student.session("end")
    again = student.start(unit="root_nature", after_exploring=True)
    assert (again["activity"]["id"], again["attempt"]["repeat"]) == ("root_nature_04", True)


def test_after_exploring_a_unit_without_its_own_questions_starts_as_usual(student):
    usual = student.start(unit="zero_product")["activity"]["id"]
    other = type(student)(student.http, "guest-other")
    assert other.start(unit="zero_product", after_exploring=True)["activity"]["id"] == usual


def test_the_time_left_can_be_changed(student, clock):
    student.start()
    clock.skip(seconds=20)
    assert student.time(300).json()["remaining_s"] == 300
    clock.skip(seconds=20)
    assert student.reload()["remaining_s"] == 280
    assert student.time(None).json()["remaining_s"] is None


def test_time_is_not_changed_in_a_finished_or_paused_lesson(student):
    student.start()
    student.session("pause")
    assert student.time(300).status_code == 409


@pytest.mark.parametrize("seconds", [0, 59, 7201, "ten"])
def test_the_time_left_must_make_sense(student, seconds):
    student.start()
    assert student.time(seconds).status_code == 422
