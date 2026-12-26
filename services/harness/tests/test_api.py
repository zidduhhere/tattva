import asyncio

import pytest
from fastapi.testclient import TestClient

from harness import talk
from harness.main import app
from harness.registry import TOOLS
from harness.router import Provider, RateLimited

client = TestClient(app)


@pytest.fixture(autouse=True)
def no_models(monkeypatch):
    monkeypatch.setattr(talk, "providers", lambda: [])


CONTEXT = {"attempt_id": "att-1", "unit": "root_solving", "phase": "attempting", "selection": None,
           "components": [{"id": "graph", "type": "graph"}], "available_tools": list(TOOLS), "learner_id": "guest-1",
           "shown": ["Solve x^2 - 5x + 6 = 0."], "recent": []}


def ask(text, **context):
    return client.post("/api/harness/plan", json={"text": text, "context": {**CONTEXT, **context}})


def test_a_known_phrase_needs_no_model():
    reply = ask("give me a hint").json()
    assert reply["outcome"] == "plan"
    assert reply["understood_by"] == "phrase"
    assert reply["actions"] == [{"id": "a1", "tool": "request_hint", "args": {}}]
    assert [t["by"] for t in reply["tried"]] == ["phrase"]


def test_an_unknown_request_is_unsupported():
    reply = ask("tell me a joke").json()
    assert (reply["outcome"], reply["reason"], reply["actions"]) == ("unsupported", "not_understood", [])
    assert reply["understood_by"] == "none"


def test_a_model_is_asked_only_when_no_phrase_matches(monkeypatch):
    calls = []

    async def ask(text, context, schema):
        calls.append(text)
        return {"outcome": "plan", "actions": [{"tool": "request_hint", "args": {}}]}

    monkeypatch.setattr(talk, "providers", lambda: [Provider("local", 1, ask)])
    assert ask_harness("undo")["understood_by"] == "phrase" and calls == []
    reply = ask_harness("nudge me in the right direction")
    assert (reply["understood_by"], reply["actions"][0]["tool"]) == ("local", "request_hint")
    assert [t["by"] for t in reply["tried"]] == ["phrase", "local"]


def ask_harness(text):
    return ask(text).json()


def test_an_understood_request_that_cannot_happen_now_says_so():
    reply = ask("give me a hint", available_tools=["resume_session"]).json()
    assert (reply["outcome"], reply["reason"], reply["actions"]) == ("unsupported", "not_available", [])


@pytest.mark.parametrize("body", [
    {"text": "x" * 1001, "context": CONTEXT}, {"text": "undo"},
    {"text": "undo", "context": {**CONTEXT, "learner_name": "Arjun"}},
])
def test_only_the_listed_fields_are_accepted(body):
    assert client.post("/api/harness/plan", json=body).status_code == 422


def test_conversation_comes_back_as_words_to_say(monkeypatch):
    seen = {}

    async def ask_model(text, context, schema):
        seen.update(context)
        return {"outcome": "talk", "actions": [], "says": "Find two numbers that multiply to 6."}

    async def progress(learner):
        return {"states": {}, "next": learner}

    monkeypatch.setattr(talk, "providers", lambda: [Provider("cloud_large", 1, ask_model)])
    monkeypatch.setattr(talk, "fetch_progress", progress)
    reply = ask_harness("how do I start this one off")
    assert (reply["outcome"], reply["says"], reply["helps"], reply["actions"]) == ("talk", "Find two numbers that multiply to 6.", True, [])
    assert seen["progress"]["next"] == "guest-1"


def test_out_of_requests_says_so(monkeypatch):
    async def limited(*_):
        raise RateLimited
    monkeypatch.setattr(talk, "providers", lambda: [Provider("cloud_large", 1, limited)])
    assert ask_harness("tell me a story")["reason"] == "busy"


def test_progress_is_optional(monkeypatch):
    monkeypatch.setenv("LEARNING_URL", "http://127.0.0.1:9")
    assert asyncio.run(talk.fetch_progress("guest-1")) is None
    monkeypatch.delenv("LEARNING_URL")
    assert asyncio.run(talk.fetch_progress("guest-1")) is None


def test_health():
    assert client.get("/health").status_code == 200
