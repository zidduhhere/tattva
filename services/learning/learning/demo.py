"""Arjun's sample lesson, replayed through the real rules as if it happened yesterday."""

from datetime import timedelta
from uuid import uuid4

from .sessions import Sessions

_FIRST_TRY = ["x^2 - 5x + 6 = 0", "(x - 2)(x - 3) = 0", "x = -2, -3"]
_CORRECTION = ["(x - 2)(x - 3) = 0", "x - 2 = 0 or x - 3 = 0", "x = 2 or x = 3"]


def reset(sessions: Sessions) -> dict:
    """Replace everything saved for Arjun, a fictional learner. Other learners are untouched."""
    store = sessions.store
    now = sessions.clock()
    time = now - timedelta(days=1)
    yesterday = Sessions(store, sessions.content, sessions.marker, lambda: time)
    for old in store.all("SELECT id FROM session WHERE learner_id = 'arjun'"):
        store.delete("session", old["id"])
    view = yesterday.start("arjun", "quick_revision", "root_solving", 600, sample=True)
    attempt = view["attempt"]["id"]
    for revision, lines in enumerate((_FIRST_TRY, _CORRECTION)):
        time += timedelta(seconds=25)
        yesterday.submit(attempt, uuid4().hex, revision, {"lines": lines})
    return yesterday.pause(view["session_id"])
