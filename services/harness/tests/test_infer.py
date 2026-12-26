import asyncio

from fastapi.testclient import TestClient

from harness import main
from harness.router import RateLimited, Writer

client = TestClient(main.app)
BODY = {"purpose": "compose", "system": "s", "user": "u", "schema": {"type": "object"}, "models": None, "max_calls": 2, "within_s": 15}


def writer(name, reply, calls, delay=0.0):
    async def ask(messages, schema):
        calls.append(name)
        await asyncio.sleep(delay)
        if isinstance(reply, Exception):
            raise reply
        return reply
    return Writer(name, 0.05, ask)


def infer(monkeypatch, *writers, **changes):
    monkeypatch.setattr(main, "writers", lambda: list(writers))
    return client.post("/infer", json={**BODY, **changes})


def test_the_first_model_that_answers(monkeypatch):
    calls = []
    reply = infer(monkeypatch, writer("cloud_large", RateLimited(), calls), writer("cloud_small", {"ok": 1}, calls)).json()
    assert (reply["reply"], reply["model"], reply["calls"]) == ({"ok": 1}, "cloud_small", 2)


def test_a_slow_model_is_left(monkeypatch):
    calls = []
    reply = infer(monkeypatch, writer("cloud_large", {}, calls, 5), writer("cloud_small", {"ok": 1}, calls)).json()
    assert reply["model"] == "cloud_small"


def test_never_more_calls_than_allowed(monkeypatch):
    calls = []
    down = infer(monkeypatch, *[writer(n, RateLimited(), calls) for n in ("cloud_large", "cloud_small", "local")])
    assert (down.status_code, down.json()["detail"]["calls"], len(calls)) == (503, 2, 2)


def test_a_named_model_only(monkeypatch):
    calls = []
    infer(monkeypatch, writer("cloud_large", {}, calls), writer("cloud_small", {}, calls), models=["cloud_small"], max_calls=1)
    assert calls == ["cloud_small"]


def test_without_a_key_there_is_nobody_to_ask(monkeypatch):
    monkeypatch.delenv("GROQ_API_KEY", raising=False)
    from harness.router import writers
    assert writers() == []
    assert client.post("/infer", json=BODY).status_code == 503


def test_it_is_not_under_the_public_path():
    assert client.post("/api/harness/infer", json=BODY).status_code == 404
