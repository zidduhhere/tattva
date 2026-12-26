import pytest
from fastapi.testclient import TestClient

from harness import main
from harness.main import app
from harness.registry import TOOLS
from harness.router import Provider

client = TestClient(app)


@pytest.fixture(autouse=True)
def no_models(monkeypatch):
    monkeypatch.setattr(main, "providers", lambda: [])


CONTEXT = {"attempt_id": "att-1", "unit": "root_solving", "phase": "attempting", "selection": None,
           "components": [{"id": "graph", "type": "graph"}], "available_tools": list(TOOLS)}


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

    monkeypatch.setattr(main, "providers", lambda: [Provider("local", 1, ask)])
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
    {"text": "x" * 301, "context": CONTEXT}, {"text": "undo"},
    {"text": "undo", "context": {**CONTEXT, "learner_name": "Arjun"}},
])
def test_only_the_listed_fields_are_accepted(body):
    assert client.post("/api/harness/plan", json=body).status_code == 422


def test_health():
    assert client.get("/health").status_code == 200
