"""Speech to text with Whisper on Groq. Audio stays in memory and is not kept."""

import io
import os
import wave
from dataclasses import dataclass
from functools import cache

from groq import AsyncGroq, GroqError

from .audio import RATE

MODEL = os.environ.get("WHISPER_MODEL", "whisper-large-v3-turbo")
TIMEOUT_S = 10
PROMPT = ("A student is studying quadratic equations and gives commands. Take me back to yesterday's lesson, show the graph "
          "beside the equation, and let me change the six. x squared minus five x plus six equals zero. Factorise, roots, "
          "discriminant, coefficient, parabola, curve, hint, solution. Undo. Pause. Change minus five to three. Set c to four.")


class SpeechUnavailable(Exception):
    pass


@dataclass(frozen=True)
class Word:
    text: str
    start_s: float
    end_s: float


@cache
def _groq() -> AsyncGroq:
    return AsyncGroq(max_retries=0, timeout=TIMEOUT_S)


async def transcribe(pcm: bytes) -> tuple[str, list[Word]]:
    if not os.environ.get("GROQ_API_KEY"):
        raise SpeechUnavailable
    try:
        reply = await _groq().audio.transcriptions.create(
            model=MODEL, file=("speech.wav", _wav(pcm)), language="en", temperature=0, prompt=PROMPT,
            response_format="verbose_json", timestamp_granularities=["word"])
    except GroqError as error:
        raise SpeechUnavailable from error
    found = getattr(reply, "words", None) or []
    return reply.text.strip(), [Word(w["word"].strip(), float(w["start"]), float(w["end"])) for w in found]


def _wav(pcm: bytes) -> bytes:
    file = io.BytesIO()
    with wave.open(file, "wb") as sound:
        sound.setnchannels(1)
        sound.setsampwidth(2)
        sound.setframerate(RATE)
        sound.writeframes(pcm)
    return file.getvalue()


def join(parts: list[tuple[float, list[Word]]]) -> str:
    """Join chunks that overlap. In the overlap, the nearer half of each chunk is trusted."""
    joined: list[Word] = []
    for offset, words in parts:
        later = [Word(w.text, w.start_s + offset, w.end_s + offset) for w in words]
        if not joined or not later:
            joined += later
            continue
        seam = (offset + joined[-1].end_s) / 2
        kept = [w for w in joined if _middle(w) < seam] + [w for w in later if _middle(w) >= seam]
        # Times drift a little between chunks. Never lose a word that only one side put near the seam.
        kept += [w for w in joined + later if w not in kept and not any(_together(w, other) for other in kept)]
        joined = sorted(kept, key=lambda w: w.start_s)
    return " ".join(word.text for word in joined)


def _middle(word: Word) -> float:
    return (word.start_s + word.end_s) / 2


def _together(one: Word, other: Word) -> bool:
    return min(one.end_s, other.end_s) - max(one.start_s, other.start_s) > 0
