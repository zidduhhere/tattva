import asyncio
import json
import struct
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient
from groq import GroqError

from harness import main, reading
from harness.main import app

client = TestClient(app)


def png(width=400, height=200, size=100):
    return (b"\x89PNG\r\n\x1a\n" + struct.pack(">I", 13) + b"IHDR" + struct.pack(">II", width, height)).ljust(size, b"\0")


def send(data):
    return client.post("/api/harness/read", files={"image": ("work.png", data, "image/png")})


@pytest.fixture
def groq(monkeypatch):
    """Groq, answering with whatever `reply` holds."""
    fake = SimpleNamespace(reply='{"lines": ["x = 2"]}', asked=[])

    async def create(**request):
        fake.asked.append(request)
        if isinstance(fake.reply, Exception):
            raise fake.reply
        return SimpleNamespace(choices=[SimpleNamespace(message=SimpleNamespace(content=fake.reply))])

    monkeypatch.setenv("GROQ_API_KEY", "test")
    monkeypatch.setattr(reading, "_groq", lambda: SimpleNamespace(chat=SimpleNamespace(completions=SimpleNamespace(create=create))))
    return fake


def test_the_lines_come_back_in_order(groq):
    groq.reply = json.dumps({"lines": [" (x - 2)(x - 3) = 0 ", "", "x = -2, -3"]})
    reply = send(png())
    assert (reply.status_code, reply.json()) == (200, {"lines": ["(x - 2)(x - 3) = 0", "x = -2, -3"]})


def test_only_the_picture_and_the_rules_are_sent(groq):
    send(png())
    [asked] = groq.asked
    rules, picture = asked["messages"][0]["content"]
    assert asked["model"] == reading.MODEL and len(asked["messages"]) == 1
    assert picture["image_url"]["url"].startswith("data:image/png;base64,")
    assert "mistakes" in rules["text"] and "never correct" in rules["text"].lower()


@pytest.mark.parametrize("data", [b"", b"GIF89a", b"\x89PNG\r\n\x1a\n", png(0, 10), png(9000, 10)])
def test_anything_but_a_sensible_png_is_refused(groq, data):
    reply = send(data)
    assert (reply.status_code, reply.json()["detail"]) == (422, "bad_image")
    assert groq.asked == []


def test_a_picture_over_2_mb_is_refused(groq):
    reply = send(png(size=2_000_001))
    assert (reply.status_code, reply.json()["detail"]) == (422, "too_big")
    assert groq.asked == []


@pytest.mark.parametrize("reply", ['{"lines": []}', '{"lines": ["  ", ""]}'])
def test_nothing_on_the_page_says_so(groq, reply):
    groq.reply = reply
    assert (send(png()).status_code, send(png()).json()["detail"]) == (422, "nothing_read")


@pytest.mark.parametrize("reply", [GroqError("down"), "", "not json", "[]", '{"lines": "x = 2"}', '{"lines": [2]}', '{"text": "x"}'])
def test_a_model_that_fails_or_answers_badly_is_unavailable(groq, reply):
    groq.reply = reply
    answer = send(png())
    assert (answer.status_code, answer.json()["detail"]) == (503, "reading_unavailable")


def test_a_slow_model_is_unavailable(groq, monkeypatch):
    async def wait(**_):
        await asyncio.sleep(5)

    monkeypatch.setattr(reading, "TIMEOUT_S", 0.05)
    monkeypatch.setattr(reading, "_groq", lambda: SimpleNamespace(chat=SimpleNamespace(completions=SimpleNamespace(create=wait))))
    assert send(png()).json()["detail"] == "reading_unavailable"


def test_without_a_key_nothing_is_asked(groq, monkeypatch):
    monkeypatch.delenv("GROQ_API_KEY")
    assert send(png()).json()["detail"] == "reading_unavailable"
    assert groq.asked == []


def test_a_long_reply_is_cut(groq):
    groq.reply = json.dumps({"lines": ["x" * 300] * 30})
    lines = send(png()).json()["lines"]
    assert (len(lines), {len(line) for line in lines}) == (20, {200})
