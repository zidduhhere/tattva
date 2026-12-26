import json
import shutil
import subprocess
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

from harness import listen, main
from harness.audio import RATE, Span, seconds
from harness.listen import Turns
from harness.transcribe import SpeechUnavailable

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
    return [event.name for event in events if event.name != "sound"]


def test_a_turn_starts_with_speech_and_ends_with_quiet():
    events = play(Turns(Detector()), quiet(1) + loud(1) + quiet(0.5) + loud(1) + quiet(1))
    assert names(events) == ["started", "ended"]                     # the short pause does not end it
    assert 2.6 < seconds(events[-1].pcm) < 3.8                        # a little before and after is kept
    live = b"".join(e.pcm for e in events if e.name in ("started", "sound"))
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


@needs_ffmpeg
def test_the_real_detector_finds_the_turns_in_a_recording():
    assert "ended" in names(play(Turns(), sample("command") + quiet(1)))
    assert names(play(Turns(), sample("silence") + sample("noise"))) == []


class Draft:
    """Stands in for the model on the laptop: `script` holds the words after each piece of sound, then the last ones."""
    script: list[str] = []

    def __init__(self):
        self.left = list(self.script)

    def feed(self, _pcm):
        return self.left.pop(0) if len(self.left) > 1 else (self.left[0] if self.left else "")

    def finish(self):
        return self.left[-1] if self.left else ""


@pytest.fixture
def heard(monkeypatch):
    """Play sound into a conversation and collect what comes back."""
    calls = []

    def run(script, whisper=None, pcm=quiet(0.5) + loud(1) + quiet(1), expect=1, before=None):
        async def cloud(sound):
            calls.append(seconds(sound))
            if isinstance(whisper, Exception):
                raise whisper
            return whisper, []

        monkeypatch.setattr(Draft, "script", script)
        monkeypatch.setattr(listen, "Draft", Draft)
        monkeypatch.setattr(listen, "detector", Detector)
        monkeypatch.setattr(listen, "whisper", cloud)
        monkeypatch.setattr(listen, "find_speech", lambda sound: [Span(0.3, seconds(sound) - 0.8)])     # `loud` is not a voice
        got = []
        with TestClient(main.app).websocket_connect("/api/harness/listen", headers={"origin": "http://testserver"}) as socket:
            if before:
                before(socket)
            for at in range(0, len(pcm), FRAME):
                socket.send_bytes(pcm[at:at + FRAME])
            while sum(m["type"] in ("said", "nothing") for m in got) < expect:
                got.append(json.loads(socket.receive_text()))
        return got, calls
    return run


def test_words_appear_while_talking_and_a_known_phrase_stays_on_the_laptop(heard):
    got, calls = heard(["", "give", "give me a", "give me a hint"], whisper="unused")
    assert [m["text"] for m in got if m["type"] == "words"] == ["give", "give me a", "give me a hint"]
    assert got[-1] == {"type": "said", "text": "give me a hint", "by": "laptop"}
    assert calls == []


@pytest.mark.parametrize("text", ["yes", "Practise solving by factorizing", "I have an exam tomorrow and twenty minutes", "check my work"])
def test_what_can_be_said_before_or_in_a_lesson_needs_no_cloud(heard, text):
    got, calls = heard([text], whisper="unused")
    assert (got[-1]["text"], got[-1]["by"], calls) == (text, "laptop", [])


def test_an_unfamiliar_sentence_is_heard_again_by_whisper(heard):
    got, calls = heard(["what happens if the bee is bigger"], whisper="What happens if the b is bigger?")
    assert got[-1] == {"type": "said", "text": "What happens if the b is bigger?", "by": "whisper"}
    assert len(calls) == 1


@pytest.mark.parametrize("whisper", [SpeechUnavailable(), ""])
def test_without_whisper_the_laptops_words_are_used(heard, whisper):
    got, _ = heard(["what happens if the bee is bigger"], whisper=whisper)
    assert got[-1] == {"type": "said", "text": "what happens if the bee is bigger", "by": "laptop"}


def test_a_noise_without_words_never_reaches_whisper(heard):
    got, calls = heard([""], whisper="Thank you.")
    assert got == [{"type": "nothing"}] and calls == []


def test_the_conversation_goes_on_after_a_turn(heard):
    one = quiet(0.3) + loud(1) + quiet(1)
    got, _ = heard(["undo"], pcm=one + one + one, expect=3)
    assert [m["text"] for m in got if m["type"] == "said"] == ["undo"] * 3


def test_a_dropped_turn_is_never_said(heard):
    def start_and_drop(socket):
        socket.send_bytes(loud(0.06) * 8)
        socket.send_text("drop")
    got, _ = heard(["undo"], before=start_and_drop)
    assert sum(m["type"] == "said" for m in got) == 1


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
