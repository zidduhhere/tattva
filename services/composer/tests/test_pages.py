import pytest
from fastapi.testclient import TestClient

from composer.main import create_app

client = TestClient(create_app())
NOTHING = {"topic": None, "minutes": None, "exam": None, "unfinished": None, "next": None}


def says(**wish):
    reply = client.post("/api/composer/page", json={**NOTHING, **wish})
    assert reply.status_code == 200, reply.text
    return reply.json()["says"]


@pytest.mark.parametrize("wish, expected", [
    ({"unfinished": {"unit": "root_solving", "when": "yesterday"}, "next": "standard_form"},
     "Welcome back. You were in the middle of root solving yesterday. Shall we carry on?"),
    ({"unfinished": {"unit": "root_nature", "when": "today"}},
     "Welcome back. You were in the middle of nature of roots earlier today. Shall we carry on?"),
    ({"next": "factor_pairs"}, "Welcome back. Next is factor pairs. Shall we carry on?"),
    ({"next": "standard_form", "again": True},
     "Welcome back. Let's go over standard form once more. Shall we carry on?"),
    ({}, "What would you like to do? Tell me about an exam, how long you have, or something that puzzles you."),
    ({"exam": "tomorrow", "minutes": 20},
     "Your exam is tomorrow, and you have 20 minutes. Shall we practise solving by factorising, or graphs and roots?"),
    ({"minutes": 1}, "You have 1 minute. Shall we practise solving by factorising, or graphs and roots?"),
    ({"minutes": 0}, "There's no time limit. Shall we practise solving by factorising, or graphs and roots?"),
    ({"exam": "today", "topic": "factorisation"}, "Your exam is today. We'll practise solving by factorising. How long do you have?"),
])
def test_what_tattva_says_before_a_lesson(wish, expected):
    assert says(**wish) == expected


@pytest.mark.parametrize("wish", [{"topic": "calculus"}, {"minutes": -1}, {"minutes": 1000}, {"exam": "soon"}, {"name": "Arjun"},
                                  {"unfinished": {"unit": "root_solving", "when": "<b>"}}, {"unfinished": {"unit": "nope", "when": "today"}},
                                  {"next": "nope"}])
def test_only_known_values_are_accepted(wish):
    assert client.post("/api/composer/page", json={**NOTHING, **wish}).status_code == 422
