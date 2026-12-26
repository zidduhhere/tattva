"""Sound is 16-bit mono at 16 kHz."""

RATE = 16_000
MAX_SECONDS = 60                # the longest a turn can be
SPEECH, QUIET = 0.5, 0.35     # a voice starts above the first and stops below the second


def seconds(pcm: bytes) -> float:
    return len(pcm) / 2 / RATE
