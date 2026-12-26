"""Tattva's voice, made on this laptop a sentence at a time. What it says is not sent anywhere."""

import asyncio
import logging
import os
import re
import wave
from collections import OrderedDict
from collections.abc import AsyncIterator, Callable
from concurrent.futures import ThreadPoolExecutor
from functools import cache
from pathlib import Path

log = logging.getLogger("uvicorn.error")
RATE = 24_000
KEPT = 64               # sentences, so that "Here's a hint." is made once
SHORT = 20              # letters; a sentence shorter than this sounds better said together with the next
_STEPS = 4              # more sound a little better and take longer


class VoiceUnavailable(Exception):
    pass


# ---- words ----

_SENTENCE = re.compile(r"\S.*?(?:[.!?]+[”’\"')]*(?=\s|$)|$)", re.S)       # the browser cuts in the same places


def sentences(text: str) -> list[str]:
    found: list[str] = []
    for sentence in _SENTENCE.findall(text.strip()):
        if found and len(found[-1]) < SHORT:
            found[-1] += f" {sentence}"
        else:
            found.append(sentence)
    return found


_WRITTEN = [(r"²", " squared"), (r"\)\s*\(", ", "), (r"[()“”\"]", ""), (r"[−–](?=\s*[\da-z(])", " minus "), (r"(?<![\w-])-(?=\s*[\da-z])", " minus "),
            (r"\+", " plus "), (r"=", " equals "), (r"\bac\b", "a c"), (r"(?<=\d)(?=(?:x|a c)\b)", " "), (r"\s+", " "), (r"\s+(?=[,.?!])", "")]


def aloud(text: str) -> str:
    """The way a person would read it out."""
    text = re.sub(r"(?<=\d)ac\b", " ac", text)
    for written, spoken in _WRITTEN:
        text = re.sub(written, spoken, text)
    return text.strip()


# ---- sound ----

@cache
def _model():
    import sherpa_onnx as s
    at = Path(os.environ.get("VOICE_MODEL_DIR", "/models/voice"))
    pocket = s.OfflineTtsPocketModelConfig(
        lm_flow=str(at / "lm_flow.int8.onnx"), lm_main=str(at / "lm_main.int8.onnx"), encoder=str(at / "encoder.onnx"),
        decoder=str(at / "decoder.int8.onnx"), text_conditioner=str(at / "text_conditioner.onnx"),
        vocab_json=str(at / "vocab.json"), token_scores_json=str(at / "token_scores.json"))
    return s.OfflineTts(s.OfflineTtsConfig(model=s.OfflineTtsModelConfig(pocket=pocket, num_threads=2), max_num_sentences=1))


@cache
def _speaker() -> tuple[list[float], int]:
    """The recording whose voice is used."""
    import numpy
    name = os.environ.get("VOICE") or "p225"
    folder = Path(os.environ.get("VOICE_MODEL_DIR", "/models/voice")) / "speakers"
    with wave.open(str(folder / f"{name}.wav")) as sound:
        samples = numpy.frombuffer(sound.readframes(sound.getnframes()), numpy.int16)[::sound.getnchannels()]
        return (samples.astype(numpy.float32) / 32768).tolist(), sound.getframerate()


def make(text: str, heard: Callable[[bytes], None]) -> None:
    """Say one sentence, handing over each piece of sound as soon as it is ready."""
    import numpy
    import sherpa_onnx

    def piece(samples, _progress=0) -> int:
        heard((numpy.clip(samples, -1, 1) * 32767).astype(numpy.int16).tobytes())
        return 1

    how = sherpa_onnx.GenerationConfig()
    how.reference_audio, how.reference_sample_rate = _speaker()
    how.num_steps = _STEPS
    _model().generate(text, how, callback=piece)


def load() -> None:
    make("Hello.", lambda _: None)      # the first sentence is slower than the rest


# ---- one sentence for as many listeners as want it ----

class _Line:
    def __init__(self):
        self.pieces: list[bytes] = []
        self.over = self.failed = False
        self._news = asyncio.get_running_loop().create_future()

    def add(self, piece: bytes) -> None:
        self.pieces.append(piece)
        self._tell()

    def end(self, failed: bool) -> None:
        self.over, self.failed = True, failed
        self._tell()

    def _tell(self) -> None:
        self._news.set_result(None)
        self._news = self._news.get_loop().create_future()

    async def news(self) -> None:
        await asyncio.shield(self._news)


_lines: OrderedDict[str, _Line] = OrderedDict()
_one_at_a_time = ThreadPoolExecutor(1, "voice")


def forget() -> None:
    _lines.clear()


def _line(text: str) -> _Line:
    if text in _lines:
        _lines.move_to_end(text)
        return _lines[text]
    line, loop = _lines.setdefault(text, _Line()), asyncio.get_running_loop()

    def work() -> None:
        failed = False
        try:
            make(text, lambda piece: loop.call_soon_threadsafe(line.add, piece))
        except Exception as error:
            failed = True
            log.warning("the voice failed: %s", error)
        loop.call_soon_threadsafe(finish, failed)

    def finish(failed: bool) -> None:
        line.end(failed)
        if failed and _lines.get(text) is line:
            del _lines[text]

    _one_at_a_time.submit(work)
    while len(_lines) > KEPT:
        _lines.popitem(last=False)
    return line


def prepare(text: str) -> None:
    """Start on the first sentence of a reply while the browser is still being told about it."""
    for sentence in sentences(text)[:1]:
        _line(aloud(sentence))


async def stream(sentence: str) -> AsyncIterator[bytes]:
    line, at = _line(aloud(sentence)), 0
    while True:
        while at < len(line.pieces):
            yield line.pieces[at]
            at += 1
        if line.over:
            if line.failed:
                raise VoiceUnavailable
            return
        await line.news()
