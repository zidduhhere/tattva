"""The page is a second way of talking: it is shared only after the student has done something on it."""

import asyncio
import base64
import json
import struct

import pytest
from fastapi.testclient import TestClient

from harness import listen, router, talk, tutor
from harness.main import app
from harness.router import Provider, RateLimited, route
from harness.talk import Canvas, Context
from test_listen import FRAME, ONE, SCREEN, Detector, Draft, loud, no_progress, quiet
from test_tutor import LESSON, Groq

PNG = b"\x89PNG\r\n\x1a\n" + struct.pack(">I", 13) + b"IHDR" + struct.pack(">II", 900, 500) + bytes(9)
PICTURE = "data:image/png;base64," + base64.b64encode(PNG).decode()
DREW = {"did": ["drew"], "now": ["Line 1: (x - 2)(x - 3) = 0"], "picture": PICTURE}
TYPED = {"did": ["typed"], "now": ["Line 1: (x - 2)(x - 3) = 0"], "picture": None}


# ---- over the live connection ----

@pytest.fixture
def live(monkeypatch):
    """Play a list of sounds and notes into a conversation. Returns what came back and the page that went with each answer."""
    def run(*script, words=("is this bit okay",), saw=True, turns=1):
        asked = []

        async def answer(text, context, progress=None):
            asked.append((text, context.canvas))
            return {"outcome": "talk", "says": "Tell me about it.", "saw": saw and context.canvas is not None}

        monkeypatch.setattr(Draft, "script", list(words))
        for name, stand_in in {"Draft": Draft, "detector": Detector, "answer": answer, "fetch_progress": no_progress}.items():
            monkeypatch.setattr(listen, name, stand_in)
        monkeypatch.setattr(listen.voice, "prepare", lambda _: None)
        got = []
        with TestClient(app).websocket_connect("/api/harness/listen", headers={"origin": "http://testserver"}) as socket:
            for each in script:
                if isinstance(each, dict):
                    socket.send_text(json.dumps(each))
                    continue
                for at in range(0, len(each), FRAME):
                    socket.send_bytes(each[at:at + FRAME])
                    if at // FRAME % 8 == 7:
                        socket.send_text(json.dumps({"screen": SCREEN}))
            while sum(m["type"] in ("said", "nothing") for m in got) < turns:
                got.append(json.loads(socket.receive_text()))
        return got, asked
    return run


def test_what_was_drawn_goes_with_the_next_words(live):
    _, asked = live({"canvas": DREW}, ONE)
    [(_, canvas)] = asked
    assert (canvas.did, canvas.now, canvas.picture, canvas.during) == (["drew"], DREW["now"], PICTURE, False)


def test_drawing_while_talking_is_told_apart(live):
    _, asked = live(quiet(0.5) + loud(0.5), {"canvas": DREW}, loud(0.5) + quiet(1))
    assert asked[-1][1].during is True


def test_nothing_is_shared_when_nothing_was_done(live):
    _, asked = live(ONE)
    assert asked[0][1] is None


def test_a_page_is_looked_at_once(live):
    _, asked = live({"canvas": DREW}, ONE * 2, words=("is this bit okay", "and why is that"), turns=2)
    assert [canvas is not None for _, canvas in asked] == [True, False]


def test_a_page_nobody_looked_at_waits_for_the_next_words(live):
    _, asked = live({"canvas": DREW}, ONE * 2, words=("undo", "is this bit okay"), saw=False, turns=2)
    assert [canvas is not None for _, canvas in asked] == [True, True]


def test_pictures_are_few_so_one_is_not_spent_on_a_pause(live):
    pause_then_more = quiet(0.5) + loud(1) + quiet(0.45) + loud(1) + quiet(1)
    _, asked = live({"canvas": DREW}, pause_then_more, words=("is this bit okay", "or this one"))
    assert [text for text, _ in asked] == ["is this bit okay or this one"]
    _, asked = live({"canvas": TYPED}, pause_then_more, words=("is this bit okay", "or this one"))
    assert [text for text, _ in asked] == ["is this bit okay", "is this bit okay or this one"]


def test_an_answer_waits_for_the_pen_to_come_up(live):
    _, asked = live({"pen": "down"}, ONE, {"canvas": DREW})
    assert asked[0][1].picture == PICTURE


def test_a_pen_that_never_comes_up_does_not_hold_the_answer_for_ever(live, monkeypatch):
    monkeypatch.setattr(listen, "PEN_S", 0.05)
    _, asked = live({"pen": "down"}, ONE)
    assert asked[0][1] is None


def test_an_old_page_is_forgotten(live, monkeypatch):
    monkeypatch.setattr(listen, "FRESH_S", 0)
    _, asked = live({"canvas": DREW}, ONE)
    assert asked[0][1] is None


@pytest.mark.parametrize("canvas", [
    None, 3, {"did": ["cheated"], "now": [], "picture": None}, {**DREW, "picture": "https://example.com/a.png"},
    {**DREW, "picture": "data:image/png;base64,AAAA"}, {**DREW, "picture": "data:image/png;base64,***"}, {**DREW, "name": "Arjun"}])
def test_a_page_that_makes_no_sense_is_left_out(live, canvas):
    _, asked = live({"canvas": canvas}, ONE)
    assert asked[0][1] is None


# ---- what the models are told ----

def ask(monkeypatch, text, *replies, canvas=DREW, sees=True, **context):
    groq = Groq(*replies)
    monkeypatch.setattr(tutor, "AsyncGroq", groq)
    seen = {**LESSON, **context, "canvas": canvas and {**canvas, "during": True}}
    return asyncio.run(route(text, seen, [Provider("cloud_eyes", 1, tutor.tutor("m", sees=sees))])), groq.asked


def test_a_model_that_can_see_gets_the_picture_and_no_other_does(monkeypatch):
    _, [asked] = ask(monkeypatch, "what does this mean", "That's where the curve meets the axis.")
    words, picture = asked["messages"][-1]["content"]
    assert words == {"type": "text", "text": "what does this mean"} and picture["image_url"]["url"] == PICTURE
    assert "blue" in asked["messages"][1]["content"] and asked["reasoning_effort"] == "none"
    _, [asked] = ask(monkeypatch, "what does this mean", "Tell me which part.", sees=False)
    assert asked["messages"][-1]["content"] == "what does this mean" and PICTURE not in json.dumps(asked)
    assert "can't see" in asked["messages"][1]["content"]


def test_typed_lines_are_told_as_words(monkeypatch):
    _, [asked] = ask(monkeypatch, "what next", "What makes a bracket zero?", canvas=TYPED, sees=False)
    told = asked["messages"][1]["content"]
    assert "Line 1: (x - 2)(x - 3) = 0" in told and "typed" in told and "can't see" not in told


def test_without_a_page_nothing_is_said_about_one(monkeypatch):
    _, [asked] = ask(monkeypatch, "what next", "What makes a bracket zero?", canvas=None, sees=False)
    assert "their page" not in asked["messages"][1]["content"]


@pytest.mark.parametrize("says", ["Yes, that line is right.", "That's correct.", "The second line is wrong."])
def test_looking_at_the_page_is_not_marking_it(monkeypatch, says):
    routed, _ = ask(monkeypatch, "is this bit okay", says)
    assert routed.says == tutor.CANNOT_MARK


def test_numbers_read_from_the_page_by_eye_are_not_repeated(monkeypatch):
    routed, _ = ask(monkeypatch, "what about here", "You wrote 17 there. What does a bracket tell you?", canvas={**DREW, "now": []})
    assert routed.says == "What does a bracket tell you?"


# ---- which model looks ----

def answered(monkeypatch, text, canvas, *results):
    """The answer when each model in turn gives one of `results`."""
    asked = []

    def model(name, result):
        async def reply(*_):
            asked.append(name)
            if isinstance(result, Exception):
                raise result
            return {"outcome": "talk", "says": result}
        return Provider(name, 1, reply)

    names = ["cloud_eyes", "cloud_large"]
    monkeypatch.setattr(talk, "eyes", lambda: [model(names[0], results[0])])
    monkeypatch.setattr(talk, "providers", lambda: [model(names[1], results[-1])])
    context = Context.model_validate({**SCREEN, "canvas": canvas})
    return asyncio.run(talk.answer(text, context, {"states": {}, "next": None})), asked


def test_only_a_drawing_needs_the_model_that_can_see(monkeypatch):
    reply, asked = answered(monkeypatch, "what is this", DREW, "Hm, tell me.")
    assert (reply["saw"], reply["understood_by"], asked) == (True, "cloud_eyes", ["cloud_eyes"])
    reply, asked = answered(monkeypatch, "what is this", TYPED, "Hm, tell me.")
    assert (reply["saw"], asked) == (True, ["cloud_large"])
    reply, asked = answered(monkeypatch, "what is this", None, "Hm, tell me.")
    assert (reply["saw"], asked) == (False, ["cloud_large"])


def test_a_drawing_is_kept_when_nobody_could_look_at_it(monkeypatch):
    reply, asked = answered(monkeypatch, "what is this", DREW, RateLimited(), "Which part do you mean?")
    assert (reply["saw"], asked) == (False, ["cloud_eyes", "cloud_large"])
    reply, asked = answered(monkeypatch, "give me a hint", DREW, "never asked")
    assert (reply["saw"], reply["understood_by"], asked) == (False, "phrase", [])


def test_eyes_need_a_key(monkeypatch):
    monkeypatch.delenv("GROQ_API_KEY", raising=False)
    assert router.eyes() == []
    monkeypatch.setenv("GROQ_API_KEY", "k")
    assert [provider.name for provider in router.eyes()] == ["cloud_eyes"]


def test_a_picture_must_be_a_small_png():
    assert Canvas.model_validate(DREW).picture == PICTURE
    with pytest.raises(ValueError):
        Canvas.model_validate({**DREW, "picture": PICTURE + "A" * 400_000})


@pytest.mark.parametrize("says", ["You’ve got the factors on your first line.", "You've got it.", "You have got that bit."])
def test_saying_what_they_have_got_is_marking_too(monkeypatch, says):
    assert ask(monkeypatch, "did I get this bit", says)[0].says == tutor.CANNOT_MARK


def test_what_leans_on_a_sentence_left_out_goes_with_it(monkeypatch):
    routed, _ = ask(monkeypatch, "I am stuck here", "Look at the 17. That will lead you to the next step. What does each bracket tell you?")
    assert routed.says == "What does each bracket tell you?"
    routed, _ = ask(monkeypatch, "I am stuck here", "Look at the 17. That will lead you to the next step.")
    assert routed.says == tutor.CANNOT_TELL


def test_it_knows_the_working_is_already_on_the_page(monkeypatch):
    _, [asked] = ask(monkeypatch, "is my second line right", "Say check my work.", canvas=TYPED, sees=False)
    assert "already on the page" in asked["messages"][1]["content"]
