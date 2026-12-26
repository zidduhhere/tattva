import asyncio
import json
import shutil
import subprocess
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

from harness import listen, main
from harness.audio import RATE, seconds
from harness.listen import Turns

SAMPLES = Path(__file__).parent / "samples"
FRAME = 2048
needs_ffmpeg = pytest.mark.skipif(not shutil.which("ffmpeg"), reason="ffmpeg turns the samples into raw sound")


def sample(name):
    return subprocess.run(["ffmpeg", "-v", "error", "-i", SAMPLES / f"{name}.webm", "-ac", "1", "-ar", str(RATE), "-f", "s16le", "-"],
                          capture_output=True, check=True).stdout


def quiet(length_s):
    return bytes(2 * round(RATE * length_s))


class Detector:
    """Hears speech in any frame that is not silent."""

    def __call__(self, frame):
        return 1.0 if any(frame) else 0.0

    def chunk_bytes(self):
        return 1024


def loud(length_s):
    return b"\x01\x10" * round(RATE * length_s)


def play(turns, pcm):
    return [event for at in range(0, len(pcm), FRAME) for event in turns.feed(pcm[at:at + FRAME])]


def names(events):
    return [event.name for event in events if event.name not in ("sound", "paused")]


def test_a_turn_starts_with_speech_and_ends_with_quiet():
    events = play(Turns(Detector()), quiet(1) + loud(1) + quiet(0.45) + loud(1) + quiet(1))
    assert names(events) == ["started", "ended"]                     # the short pause does not end it
    assert [event.name for event in events].count("paused") == 2      # but each pause is noticed
    assert 2.6 < seconds(events[-1].pcm) < 3.6                        # a little before and after is kept
    live = b"".join(e.pcm for e in events if e.name in ("started", "sound", "paused"))
    assert events[-1].pcm.startswith(live) and len(events[-1].pcm) - len(live) == 1024      # all but the last quiet frame


def test_a_click_is_not_a_turn():
    assert names(play(Turns(Detector()), quiet(0.96) + loud(0.03) + quiet(2))) == []
    assert names(play(Turns(Detector()), quiet(1) + loud(0.1) + quiet(2))) == ["started", "dropped"]


def test_two_turns_are_kept_apart():
    assert names(play(Turns(Detector()), loud(1) + quiet(1) + loud(1) + quiet(1))) == ["started", "ended"] * 2


def test_a_turn_cannot_go_on_for_ever():
    events = play(Turns(Detector()), loud(61))
    assert names(events)[:2] == ["started", "ended"]
    assert seconds(next(e for e in events if e.name == "ended").pcm) <= 60.1


def test_dropping_forgets_what_was_heard():
    turns = Turns(Detector())
    play(turns, loud(1))
    turns.drop()
    assert names(play(turns, quiet(2))) == []


def test_more_patience_keeps_a_turn_open():
    turns = Turns(Detector())
    play(turns, loud(1) + quiet(0.4))
    turns.patience_s = 1.5
    assert names(play(turns, quiet(0.9))) == []
    assert names(play(turns, quiet(0.6))) == ["ended"]


@pytest.mark.parametrize("words, waits", [
    ("I think it's", True), ("so the first number is", True), ("because", True), ("I found two and", True), ("um", True),
    ("give me a hint", False), ("what is a quadratic equation?", False), ("is the answer two and three", False), ("undo", False)])
def test_a_sentence_that_is_not_finished_is_waited_for(words, waits):
    assert listen.unfinished(words) is waits


@needs_ffmpeg
def test_the_real_detector_finds_the_turns_in_a_recording():
    assert "ended" in names(play(Turns(), sample("command") + quiet(1)))
    assert names(play(Turns(), sample("silence") + sample("noise"))) == []


class Draft:
    """Stands in for the speech model. Each stretch of speech between pauses gets the next words of `script`."""
    script: list[str] = []

    def __init__(self):
        self.words = ""

    def feed(self, pcm):
        if any(pcm) and not self.words and Draft.script:
            self.words = Draft.script.pop(0)
        return self.words

    def finish(self):
        return self.words


SCREEN = {"attempt_id": "att-1", "learner_id": "guest-1", "unit": "root_solving", "phase": "attempting", "selection": None,
          "components": [], "available_tools": ["request_hint"], "shown": [], "recent": []}
ONE = quiet(0.5) + loud(1) + quiet(1)


@pytest.fixture
def talk(monkeypatch):
    """Play sound into a conversation. Returns what came back, and what was asked of the tutor."""
    def run(*script, pcm=ONE, turns=1, screen=SCREEN, slow_s=0.0, before=None, error=None):
        asked = []

        async def answer(text, context, progress=None):
            asked.append((text, context.unit))
            await asyncio.sleep(slow_s)
            if error:
                raise error
            return {"outcome": "talk", "says": f"about {text}"}

        monkeypatch.setattr(Draft, "script", list(script))
        monkeypatch.setattr(listen, "Draft", Draft)
        monkeypatch.setattr(listen, "detector", Detector)
        monkeypatch.setattr(listen, "answer", answer)
        monkeypatch.setattr(listen, "fetch_progress", no_progress)
        monkeypatch.setattr(listen, "SCREEN_S", 0.2)
        got = []
        with TestClient(main.app).websocket_connect("/api/harness/listen", headers={"origin": "http://testserver"}) as socket:
            if before:
                before(socket)
            for at in range(0, len(pcm), FRAME):
                socket.send_bytes(pcm[at:at + FRAME])
                if screen and at // FRAME % 8 == 7:
                    socket.send_text(json.dumps({"screen": screen}))
            while sum(m["type"] in ("said", "nothing") for m in got) < turns:
                got.append(json.loads(socket.receive_text()))
        return got, asked
    return run


async def no_progress(_learner):
    return None


def test_words_come_back_while_talking_and_the_answer_comes_with_the_last_ones(talk):
    got, asked = talk("why two brackets")
    assert [m["type"] for m in got] == ["started", "words", "said"]
    assert got[-1] == {"type": "said", "text": "why two brackets", "reply": {"outcome": "talk", "says": "about why two brackets", "attempt_id": "att-1"}}
    assert asked == [("why two brackets", "root_solving")]        # one call for one turn


def test_the_answer_is_begun_in_the_pause_before_the_turn_is_over(talk):
    turn = quiet(0.5) + loud(1) + quiet(0.45)
    _, asked = talk("why two brackets", "hello", pcm=turn + quiet(0.4) + ONE, turns=2)
    assert [text for text, _ in asked] == ["why two brackets", "hello"]


def test_carrying_on_after_a_pause_throws_the_early_answer_away(talk):
    got, asked = talk("why two brackets", "in this one", pcm=quiet(0.5) + loud(1) + quiet(0.45) + loud(1) + quiet(1))
    assert [m["text"] for m in got if m["type"] == "said"] == ["why two brackets in this one"]
    assert got[-1]["reply"]["says"] == "about why two brackets in this one"
    assert asked[-1][0] == "why two brackets in this one"


def test_nothing_is_asked_while_a_sentence_is_unfinished(talk):
    got, asked = talk("I think it's", "minus five", pcm=quiet(0.5) + loud(1) + quiet(1) + loud(1) + quiet(1))
    assert [text for text, _ in asked] == ["I think it's minus five"] == [got[-1]["text"]]


def test_a_noise_without_words_asks_nobody(talk):
    got, asked = talk()
    assert got[-1] == {"type": "nothing"} and asked == []


@pytest.mark.parametrize("change", [{"screen": None}, {"error": RuntimeError("a surprise")}])
def test_without_an_answer_the_words_still_arrive(talk, change):
    got, _ = talk("hello", **change)
    assert got[-1] == {"type": "said", "text": "hello", "reply": None}


def test_the_conversation_goes_on_after_a_turn(talk):
    got, _ = talk("undo", "redo", "undo", pcm=ONE * 3, turns=3)
    assert [m["text"] for m in got if m["type"] == "said"] == ["undo", "redo", "undo"]


def test_a_dropped_turn_is_never_said(talk):
    def start_and_drop(socket):
        socket.send_bytes(loud(0.06) * 8)
        socket.send_text("drop")
    got, _ = talk("one", "two", before=start_and_drop)
    assert [m["text"] for m in got if m["type"] == "said"] == ["two"]


@pytest.mark.parametrize("note", ["{", "[]", "hello", '{"screen": {"name": "Arjun"}}', '{"screen": 3}'])
def test_a_note_that_makes_no_sense_changes_nothing(talk, note):
    got, _ = talk("hello", before=lambda socket: socket.send_text(note))
    assert got[-1]["reply"] is not None


@pytest.mark.parametrize("origin", ["http://elsewhere.example", "null", ""])
def test_another_site_cannot_listen_in(origin):
    with pytest.raises(WebSocketDisconnect):
        with TestClient(main.app).websocket_connect("/api/harness/listen", headers={"origin": origin}):
            pass


def test_oversized_messages_end_the_conversation(monkeypatch):
    monkeypatch.setattr(listen, "Draft", Draft)
    monkeypatch.setattr(listen, "detector", Detector)
    with TestClient(main.app).websocket_connect("/api/harness/listen", headers={"origin": "http://testserver"}) as socket:
        socket.send_bytes(bytes(100_000))
        with pytest.raises(WebSocketDisconnect):
            socket.receive_text()
