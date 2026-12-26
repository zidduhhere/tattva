import asyncio
import random
import shutil
import tempfile
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from harness import main
from harness.audio import BadAudio, Span, chunk, decode, find_speech, seconds
from harness.transcribe import SpeechUnavailable, Word, join

SAMPLES = Path(__file__).parent / "samples"
pytestmark = pytest.mark.skipif(not shutil.which("ffmpeg"), reason="ffmpeg is needed to decode audio")


@pytest.fixture(scope="module")
def pcm():
    return {path.stem: decode(path.read_bytes()) for path in SAMPLES.glob("*.webm")}


class Whisper:
    """Stands in for Groq: counts calls and returns set words."""

    def __init__(self, *replies):
        self.replies, self.lengths = list(replies), []

    async def __call__(self, pcm):
        self.lengths.append(seconds(pcm))
        reply = self.replies.pop(0) if self.replies else ("undo", [Word("undo", 0.2, 0.5)])
        if isinstance(reply, Exception):
            raise reply
        return reply


def send(whisper, data, monkeypatch):
    monkeypatch.setattr(main, "whisper", whisper)
    return TestClient(main.app).post("/api/harness/transcribe", files={"audio": ("speech.webm", data, "audio/webm")})


def test_decodes_to_16_khz_mono(pcm):
    assert seconds(pcm["command"]) == pytest.approx(9.8, abs=0.1)
    assert len(pcm["command"]) % 2 == 0


@pytest.mark.parametrize("data", [b"", b"hello", random.Random(1).randbytes(5000),
                                  b"#EXTM3U\n#EXTINF:1,\nfile:///etc/passwd\n",
                                  b"ffconcat version 1.0\nfile /etc/passwd\n"])
def test_anything_else_is_bad_audio(data):
    with pytest.raises(BadAudio):
        decode(data)


@pytest.mark.parametrize("name", ["silence", "noise"])
def test_no_speech_never_reaches_whisper(name, monkeypatch):
    whisper = Whisper()
    reply = send(whisper, (SAMPLES / f"{name}.webm").read_bytes(), monkeypatch)
    assert (reply.status_code, reply.json()["detail"]) == (422, "no_speech")
    assert whisper.lengths == []


def test_a_short_command_is_one_trimmed_chunk(pcm):
    spans = find_speech(pcm["command"])
    chunks = chunk(pcm["command"], spans)
    assert len(chunks) == 1
    assert chunks[0].start_s == pytest.approx(spans[0].start_s - 0.2, abs=0.01)
    assert 1.1 <= chunks[0].start_s <= 1.6                      # the 1.5 s of silence is gone
    assert seconds(chunks[0].pcm) == pytest.approx(spans[-1].end_s - spans[0].start_s + 0.4, abs=0.02)
    assert len(spans) >= 2                                      # the pause inside is kept, not cut


def test_long_speech_is_split_in_a_pause_with_overlap(pcm):
    spans = find_speech(pcm["long"])
    first, second = chunk(pcm["long"], spans)
    end = first.start_s + seconds(first.pcm)
    assert seconds(first.pcm) <= 28 and seconds(second.pcm) <= 28
    assert end - second.start_s == pytest.approx(1.5, abs=0.01)
    assert not any(span.start_s < end < span.end_s for span in spans)


def test_long_speech_without_a_pause_is_still_split():
    sound = bytes(2 * 16000 * 50)
    first, second = chunk(sound, [Span(0.0, 50.0)])
    assert seconds(first.pcm) == pytest.approx(28)
    assert second.start_s == pytest.approx(26.5)
    assert second.start_s + seconds(second.pcm) == pytest.approx(50)


def words(text, *starts):
    return [Word(word, start, start + 0.25) for word, start in zip(text.split(), starts, strict=True)]


def test_join_drops_the_repeated_words():
    assert join([(0.0, words("change the six", 0, 0.5, 0.8)),
                 (0.45, words("the six to four", 0.05, 0.35, 0.7, 1.0))]) == "change the six to four"


def test_join_keeps_a_word_said_twice():
    assert join([(0.0, words("it is very", 0, 0.3, 0.6)),
                 (0.55, words("very very good", 0.05, 0.4, 0.8))]) == "it is very very good"


def test_join_loses_nothing_when_the_times_drift():
    assert join([(0.0, words("change the six", 0, 0.5, 1.2)),
                 (1.0, words("to four", 0.6, 0.9))]) == "change the six to four"


def test_one_chunk_keeps_the_punctuation(monkeypatch):
    whisper = Whisper(("Take me back to yesterday's lesson, show the graph.", []))
    reply = send(whisper, (SAMPLES / "command.webm").read_bytes(), monkeypatch)
    assert reply.json() == {"text": "Take me back to yesterday's lesson, show the graph."}


def test_long_speech_is_joined(monkeypatch):
    whisper = Whisper(("one", words("one", 1)), ("two", words("two", 5)))
    assert send(whisper, (SAMPLES / "long.webm").read_bytes(), monkeypatch).json() == {"text": "one two"}
    assert len(whisper.lengths) == 2


def test_too_long(monkeypatch):
    whisper = Whisper()
    monkeypatch.setattr(main, "MAX_SECONDS", 5)
    reply = send(whisper, (SAMPLES / "command.webm").read_bytes(), monkeypatch)
    assert (reply.status_code, reply.json()["detail"], whisper.lengths) == (422, "too_long", [])


def test_bad_audio_and_whisper_down(monkeypatch):
    assert send(Whisper(), b"hello", monkeypatch).json()["detail"] == "bad_audio"
    reply = send(Whisper(SpeechUnavailable()), (SAMPLES / "command.webm").read_bytes(), monkeypatch)
    assert (reply.status_code, reply.json()["detail"]) == (503, "speech_unavailable")


def test_without_a_key_speech_is_unavailable(monkeypatch):
    from harness.transcribe import transcribe
    monkeypatch.delenv("GROQ_API_KEY", raising=False)
    with pytest.raises(SpeechUnavailable):
        asyncio.run(transcribe(bytes(32000)))


def test_no_recording_is_left_behind(monkeypatch, tmp_path):
    monkeypatch.setattr(tempfile, "tempdir", str(tmp_path))
    decode((SAMPLES / "command.webm").read_bytes())
    with pytest.raises(BadAudio):
        decode(b"hello")
    assert list(tmp_path.iterdir()) == []


def test_the_whisper_prompt_is_short_enough():
    from harness.transcribe import PROMPT
    assert len(PROMPT.split()) < 110        # Groq allows 224 tokens, about two for each maths word
