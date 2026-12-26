import json
import re

import pytest
from conftest import Student

from learning.main import create_app
from fastapi.testclient import TestClient

WRONG = ["x^2-5x+6=0", "(x-2)(x-3)=0", "x=-2,-3"]
RIGHT = ["(x-2)(x-3)=0", "x=2,3"]


def card(http, learner="arjun"):
    return http.get(f"/api/learning/learners/{learner}/parent-card").json()


@pytest.fixture
def arjun(http):
    return Student(http, "arjun")


def test_arjuns_paused_lesson(arjun, http):
    arjun.start()
    arjun.submit(*WRONG)
    arjun.submit(*RIGHT)
    arjun.session("pause")
    shown = card(http)
    assert "factorising" in shown["covered"]
    assert "(x + p)(x + q)" in shown["covered"]         # the step he got right first time
    assert "sign" in shown["help"] and "corrected" in shown["help"]
    assert "follow-up question" in shown["next"] and "resume" in shown["next"]
    assert shown["sample"] is False and shown["pending"] is False


def test_no_lesson_yet(http):
    assert card(http)["covered"] == "Arjun has not started a lesson yet."


def test_started_is_not_completed(arjun, http):
    arjun.start()
    shown = card(http)
    assert "started" in shown["covered"] and "not submitted" in shown["covered"]
    assert shown["help"] is None


def test_first_try_success_mentions_no_trouble(arjun, http):
    arjun.start(goal="doubt_resolution", unit="root_solving")
    arjun.submit(*RIGHT)
    arjun.session("next")
    shown = card(http)
    assert shown["help"] is None and shown["next"].startswith("Suggested next step:")


def test_waiting_for_marking_is_said(arjun, http, marker):
    arjun.start()
    marker.running = False
    arjun.submit(*WRONG)
    shown = card(http)
    assert shown["pending"] is True and "still being checked" in shown["covered"]


def test_card_leaves_out_private_detail(arjun, http):
    arjun.start()
    arjun.attempt("hint")
    arjun.submit(*WRONG)
    arjun.submit(*WRONG)
    text = json.dumps(card(http))
    for unwanted in ("misconception", "improved", "UNKNOWN", "EMERGING", "ASSISTED", "x=-2", *WRONG):
        assert unwanted not in text
    assert not re.search(r"\d\s*%", text)
    assert not re.search(r"\b(he|she|his|her|him)\b", text, re.I)
    assert "hint" in text


def test_demo_reset(http, clock, arjun):
    guest = Student(http)
    guest.start()
    arjun.start()
    for _ in range(2):
        assert http.post("/api/learning/demo/reset").status_code == 200
    [lesson] = http.get("/api/learning/sessions?learner_id=arjun").json()
    assert (lesson["status"], lesson["sample"]) == ("paused", True)
    assert lesson["updated_at"][:10] == "2026-12-25"
    view = http.get(f"/api/learning/sessions/{lesson['session_id']}").json()
    assert (view["phase"], view["activity"]["id"], view["attempt"]["revision"]) == ("recap", "root_solving_01", 2)
    assert len(http.get("/api/learning/sessions?learner_id=guest").json()) == 1
    assert card(http)["sample"] is True


def test_demo_reset_needs_demo_mode(tmp_path, clock, marker):
    http = TestClient(create_app(database=tmp_path / "x.db", clock=clock, marker=marker, demo_mode=False))
    assert http.post("/api/learning/demo/reset").status_code == 404
