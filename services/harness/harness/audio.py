"""Prepare a recording: decode to 16 kHz mono, find the speech, and cut it into chunks for Whisper."""

import subprocess
import tempfile
from dataclasses import dataclass

from pysilero_vad import SileroVoiceActivityDetector

RATE = 16_000
MAX_SECONDS = 60
CHUNK_S = 28.0          # Whisper hears 30 s at a time
OVERLAP_S = 1.5         # so a word at a cut is whole in one of the chunks
MARGIN_S = 0.2

_SPEECH, _QUIET = 0.5, 0.35     # start above the first, stop below the second
_PAUSE_S = 0.3                  # shorter gaps are part of speaking
_SHORTEST_S = 0.1
_DECODE_TIMEOUT_S = 10
# Only plain recordings. Playlist formats could make ffmpeg open other files.
_FORMATS = "matroska,webm,mov,mp4,m4a,ogg,wav,mp3,aac,flac"


class BadAudio(Exception):
    pass


@dataclass(frozen=True)
class Span:
    start_s: float
    end_s: float


@dataclass(frozen=True)
class Chunk:
    start_s: float
    pcm: bytes


def seconds(pcm: bytes) -> float:
    return len(pcm) / 2 / RATE


def decode(data: bytes) -> bytes:
    """16-bit mono samples at 16 kHz. Safari's recordings cannot be read from a pipe, hence the file."""
    with tempfile.NamedTemporaryFile() as recording:
        recording.write(data)
        recording.flush()
        command = ["ffmpeg", "-v", "error", "-nostdin", "-protocol_whitelist", "file", "-format_whitelist", _FORMATS,
                   "-i", recording.name, "-t", str(MAX_SECONDS + 2), "-vn", "-ac", "1", "-ar", str(RATE), "-f", "s16le", "-"]
        try:
            pcm = subprocess.run(command, capture_output=True, timeout=_DECODE_TIMEOUT_S, check=True).stdout
        except (subprocess.CalledProcessError, subprocess.TimeoutExpired) as error:
            raise BadAudio from error
    if not pcm:
        raise BadAudio
    return pcm


def find_speech(pcm: bytes) -> list[Span]:
    detector = SileroVoiceActivityDetector()
    size = detector.chunk_bytes()
    step = seconds(bytes(size))
    spans: list[Span] = []
    start = None
    for index in range(0, len(pcm), size):
        at = index // size * step
        chance = detector(pcm[index:index + size].ljust(size, b"\0"))
        if start is None and chance >= _SPEECH:
            start = at
        elif start is not None and chance < _QUIET:
            spans.append(Span(start, at))
            start = None
    if start is not None:
        spans.append(Span(start, seconds(pcm)))

    joined: list[Span] = []
    for span in spans:
        if joined and span.start_s - joined[-1].end_s < _PAUSE_S:
            joined[-1] = Span(joined[-1].start_s, span.end_s)
        else:
            joined.append(span)
    return [span for span in joined if span.end_s - span.start_s >= _SHORTEST_S]


def chunk(pcm: bytes, spans: list[Span]) -> list[Chunk]:
    """Trim the silence at both ends. Split only what Whisper cannot take in one go."""
    start = max(0.0, spans[0].start_s - MARGIN_S)
    end = min(seconds(pcm), spans[-1].end_s + MARGIN_S)
    pauses = [(before.end_s + after.start_s) / 2 for before, after in zip(spans, spans[1:])]
    chunks = []
    while end - start > CHUNK_S:
        limit = start + CHUNK_S
        cut = max((pause for pause in pauses if start + CHUNK_S / 2 < pause <= limit), default=limit)
        chunks.append(_cut(pcm, start, cut))
        start = cut - OVERLAP_S
    return [*chunks, _cut(pcm, start, end)]


def _cut(pcm: bytes, start: float, end: float) -> Chunk:
    first, last = round(start * RATE), round(end * RATE)
    return Chunk(first / RATE, pcm[first * 2:last * 2])
