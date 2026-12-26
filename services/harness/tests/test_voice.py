import asyncio
import threading

import pytest
from fastapi.testclient import TestClient

from harness import voice
from harness.main import app

client = TestClient(app)


@pytest.fixture(autouse=True)
def made(monkeypatch):
    """Stands in for the voice model: two pieces of sound for a sentence. Returns the sentences it was given."""
    said = []

    def make(text, heard):
        said.append(text)
        heard(b"\x01\x00")
        heard(b"\x02\x00")

    monkeypatch.setattr(voice, "make", make)
    voice.forget()
    return said


def speak(text):
    return client.post("/api/harness/speak", json={"text": text})


def test_a_sentence_comes_back_as_sound(made):
    reply = speak("Here's a hint.")
    assert reply.content == b"\x01\x00\x02\x00" and made == ["Here's a hint."]
    assert reply.headers["content-type"] == "audio/L16;rate=24000;channels=1"
    assert reply.headers["x-accel-buffering"] == "no"        # the web server must pass each piece on at once


def test_the_same_sentence_is_made_once(made):
    speak("Here's a hint.")
    assert speak("Here's a hint.").content == b"\x01\x00\x02\x00" and made == ["Here's a hint."]


@pytest.mark.parametrize("written, spoken", [
    ("x² − 5x + 6 = 0.", "x squared minus 5 x plus 6 equals 0."),
    ("The pair is -2 and -3.", "The pair is minus 2 and minus 3."),
    ("Say “next” when you're ready.", "Say next when you're ready."),
    ("(x − 2)(x − 3) = 0", "x minus 2, x minus 3 equals 0"),
    ("A well-known rule: b² - 4ac", "A well-known rule: b squared minus 4 a c")])
def test_symbols_are_read_as_words(written, spoken):
    assert voice.aloud(written) == spoken


def test_a_reply_is_cut_into_sentences_and_short_ones_stay_with_the_next():
    assert voice.sentences("Hi! I'm Tattva, and I can help. Shall we carry on?") == ["Hi! I'm Tattva, and I can help.", "Shall we carry on?"]
    assert voice.sentences("Next: 2.5 metres") == ["Next: 2.5 metres"]
    assert voice.sentences("Look at the two brackets. OK?") == ["Look at the two brackets.", "OK?"]


def test_sound_is_passed_on_before_the_sentence_is_finished(monkeypatch):
    finish = threading.Event()

    def make(_, heard):
        heard(b"\x01\x00")
        finish.wait(5)
        heard(b"\x02\x00")

    monkeypatch.setattr(voice, "make", make)

    async def listen():
        pieces = voice.stream("Slowly.")
        first = await asyncio.wait_for(anext(pieces), 2)
        finish.set()
        return first, [piece async for piece in pieces]
    assert asyncio.run(listen()) == (b"\x01\x00", [b"\x02\x00"])


def test_a_reply_is_prepared_before_it_is_asked_for(made):
    async def prepare():
        voice.prepare("Look at the two brackets. Which numbers go in them?")
        return [piece async for piece in voice.stream("Look at the two brackets.")]
    asyncio.run(prepare())
    assert made.count("Look at the two brackets.") == 1


def test_without_the_model_the_browser_is_told(monkeypatch):
    def broken(*_):
        raise RuntimeError("no model")
    monkeypatch.setattr(voice, "make", broken)
    assert speak("Hello there.").status_code == 503
    monkeypatch.setattr(voice, "make", lambda text, heard: heard(b"\x01\x00"))
    assert speak("Hello there.").status_code == 200       # a failure is not remembered


@pytest.mark.parametrize("text", ["", "   ", "x" * 1001])
def test_nothing_or_too_much_is_refused(text):
    assert speak(text).status_code == 422
