import pytest
from fastapi.testclient import TestClient

from composer.main import create_app

client = TestClient(create_app())


def page(**wish):
    reply = client.post("/api/composer/page", json={"topic": None, "minutes": None, "exam": None, "unfinished": None, **wish})
    assert reply.status_code == 200, reply.text
    return reply.json()


def test_an_empty_page_asks_what_to_work_on_and_shows_a_curve():
    written = page()
    assert written["title"] == "What would you like to work on?"
    assert "I have an exam tomorrow and 20 minutes" in written["says"]
    assert (written["scene"]["a"], written["scene"]["b"], written["scene"]["c"]) == (1, 0, -4)


def test_an_unfinished_lesson_comes_first():
    written = page(unfinished={"unit": "root_solving", "when": "yesterday"})
    assert written["says"][0] == "Carry on where I left off"
    assert written["lines"][0] == "You stopped in the middle of root solving yesterday."


def test_what_was_said_is_repeated_and_the_topic_asked_for():
    written = page(exam="tomorrow", minutes=20)
    assert written["title"] == "What should we practise?"
    assert written["lines"] == ["Your exam is tomorrow, and you have 20 minutes."]
    assert written["says"] == ["Solving by factorising", "Graphs and roots"]


def test_an_exam_without_a_time_asks_how_long():
    written = page(exam="today", topic="factorisation")
    assert written["title"] == "How long do you have?"
    assert written["lines"] == ["Your exam is today. We'll practise solving by factorising."]
    assert written["says"] == ["10 minutes", "20 minutes", "Half an hour", "No limit"]


def test_time_alone_is_repeated_too():
    assert page(minutes=1)["lines"] == ["You have 1 minute."]
    assert page(minutes=0)["lines"] == ["There's no time limit."]


@pytest.mark.parametrize("wish", [{"topic": "calculus"}, {"minutes": -1}, {"minutes": 1000}, {"exam": "soon"}, {"name": "Arjun"},
                                  {"unfinished": {"unit": "root_solving", "when": "<b>"}}, {"unfinished": {"unit": "nope", "when": "today"}}])
def test_only_known_values_are_accepted(wish):
    body = {"topic": None, "minutes": None, "exam": None, "unfinished": None, **wish}
    assert client.post("/api/composer/page", json=body).status_code == 422
