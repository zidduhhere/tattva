"""A live conversation: sound comes in all the time, and words go back as they are said. No sound is kept or sent on.

The answer is begun in the first short pause, before it is sure that the student has finished. If they go on, it is thrown away.
The page comes in beside the sound, but only after the student has done something on it, and it is forgotten once it has been answered."""

import asyncio
import json
import logging
import re
import time
from collections import deque
from collections.abc import Awaitable, Callable, Coroutine
from dataclasses import dataclass
from typing import Literal
from urllib.parse import urlsplit

from fastapi import WebSocket, WebSocketDisconnect
from pydantic import ValidationError
from pysilero_vad import SileroVoiceActivityDetector

from . import voice
from .audio import MAX_SECONDS, QUIET, SPEECH, seconds
from .recognise import Draft
from .talk import LONGEST, Canvas, Context, answer, fetch_progress

LARGEST_SOUND = 64_000          # two seconds
LARGEST_NOTE = 400_000          # a picture of the page
_BEFORE_S = 0.35                # kept from before the speech was noticed, so its first sound is not lost
_PAUSE_S = 0.35                 # the words are finished off, and an answer is begun
_QUIET_S = 0.6                  # the turn is over
_THINKING_S = 1.5               # the same, after words that cannot be the end of a sentence
PEN_S = 3.0                     # how long an answer waits for the student to finish drawing
FRESH_S = 60                    # what was done on the page longer ago than this is not what they are talking about
SCREEN_S = 1.0                  # how long to wait for the browser to say what is on screen
_SHORTEST_S = 0.2
_TOGETHER = 2                   # frames of speech in a row that start a turn

detector = SileroVoiceActivityDetector      # replaced in tests
log = logging.getLogger("uvicorn.error")


@dataclass(frozen=True)
class Event:
    name: Literal["started", "sound", "paused", "ended", "dropped"]
    pcm: bytes = b""


class Turns:
    """Cuts endless sound into turns."""

    def __init__(self, hear: Callable[[bytes], float] | None = None):
        self._hear = hear or detector()
        self._size = self._hear.chunk_bytes()
        self._step = seconds(bytes(self._size))
        self._rest = b""
        self._before: deque[bytes] = deque(maxlen=round(_BEFORE_S / self._step))
        self.drop()

    def drop(self) -> None:
        self._turn: bytearray | None = None
        self._before.clear()
        self._loud = self._still = self._spoken = 0
        self.patience_s = _QUIET_S      # can be changed during a turn

    def feed(self, pcm: bytes) -> list[Event]:
        self._rest += pcm
        events = []
        while len(self._rest) >= self._size:
            frame, self._rest = self._rest[:self._size], self._rest[self._size:]
            if event := self._frame(frame):
                events.append(event)
        return events

    def _frame(self, frame: bytes) -> Event | None:
        chance = self._hear(frame)
        if self._turn is None:
            self._before.append(frame)
            self._loud = self._loud + 1 if chance >= SPEECH else 0
            if self._loud < _TOGETHER:
                return None
            self._turn, self._spoken, self._still = bytearray(b"".join(self._before)), self._loud, 0
            return Event("started", bytes(self._turn))
        self._turn += frame
        self._spoken += chance >= SPEECH
        self._still = self._still + 1 if chance < QUIET else 0
        if self._still * self._step < self.patience_s and seconds(self._turn) < MAX_SECONDS:
            return Event("paused" if self._still == round(_PAUSE_S / self._step) else "sound", frame)
        event = Event("ended", bytes(self._turn)) if self._spoken * self._step >= _SHORTEST_S else Event("dropped")
        self.drop()
        return event


_UNFINISHED = re.compile(r"(?:^|\s)(?:and|but|so|because|or|if|then|when|the|a|an|my|of|to|with|for|plus|minus|times|equals|is|are"
                         r"|it's|that's|i|i'm|think|like|um|uh|er|erm|hmm)[\s,.…]*$", re.I)


def unfinished(words: str) -> bool:
    return bool(_UNFINISHED.search(words))


class Words:
    """The words of one turn. Each pause finishes off a stretch, because the model is a little behind the voice."""

    def __init__(self):
        self._before, self._draft = "", Draft()

    def feed(self, pcm: bytes) -> str:
        return f"{self._before} {self._draft.feed(pcm)}".strip()

    def finish(self) -> str:
        self._before = f"{self._before} {self._draft.finish()}".strip()
        self._draft = Draft()
        return self._before


class Conversation:
    """One student talking. Sound goes in; words and answers go out in order."""

    def __init__(self, send: Callable[[dict], Awaitable[None]]):
        self._send = send
        self._turns = Turns()
        self._in_order = asyncio.Lock()
        self._tasks: set[asyncio.Task] = set()
        self._page: Canvas | None = None
        self._page_at = 0.0
        self._pen_up = asyncio.Event()
        self._pen_up.set()
        self._forget()

    def _forget(self) -> None:
        self._words: Words | None = None
        self._shown = ""
        self._screen: asyncio.Future = asyncio.get_running_loop().create_future()
        self._early: tuple[str, Canvas | None, asyncio.Task] | None = None

    def drop(self) -> None:
        self._cancel_early()
        self._turns.drop()
        self._forget()

    def close(self) -> None:
        for task in self._tasks:
            task.cancel()

    def _start(self, work: Coroutine) -> asyncio.Task:
        task = asyncio.create_task(work)
        self._tasks.add(task)
        task.add_done_callback(self._tasks.discard)
        return task

    def screen(self, seen: object) -> None:
        """What the student is looking at. Their progress is looked up while they are still talking."""
        if self._screen.done() or self._words is None:
            return
        try:
            context = Context.model_validate(seen)
        except ValidationError:
            return
        self._screen.set_result((context, self._start(fetch_progress(context.learner_id))))

    def pen(self, down: bool) -> None:
        self._pen_up.clear() if down else self._pen_up.set()

    def canvas(self, seen: object) -> None:
        """The page, just after the student did something on it. Only the newest is kept."""
        self._pen_up.set()
        try:
            self._page = Canvas.model_validate(seen).model_copy(update={"during": self._words is not None})
        except ValidationError:
            return
        self._page_at = time.monotonic()

    def _fresh(self) -> Canvas | None:
        return self._page if self._page and time.monotonic() - self._page_at < FRESH_S else None

    def _drawing(self) -> bool:
        """Pictures are too few to spend one on a pause that may not be the end."""
        page = self._fresh()
        return not self._pen_up.is_set() or page is not None and page.picture is not None

    async def hear(self, pcm: bytes) -> None:
        for event in self._turns.feed(pcm):
            if event.name == "started":
                self._forget()
                self._words = Words()
                await self._send({"type": "started"})
            if event.name in ("started", "sound", "paused"):
                await self._show(self._words.feed(event.pcm))
            if event.name == "paused":
                words = self._words.finish()
                await self._show(words)
                self._turns.patience_s = _THINKING_S if unfinished(words) else _QUIET_S
                if words and not unfinished(words) and not self._drawing():
                    self._answer(words)
            elif event.name == "ended":
                if words := self._words.finish():
                    self._start(self._finish(words, self._answer(words)))
                else:
                    self._start(self._say_nothing())
                self._forget()
            elif event.name == "dropped":
                self._cancel_early()
                self._start(self._say_nothing())
                self._forget()

    async def _show(self, words: str) -> None:
        if words and words != self._shown:
            self._shown = words
            await self._send({"type": "words", "text": words})

    def _answer(self, words: str) -> asyncio.Task:
        """The answer to these words, begun once however often the student pauses."""
        page = self._fresh()
        if self._early and self._early[0] == words and self._early[1] is page:
            return self._early[2]
        self._cancel_early()
        self._early = words, page, self._start(self._think(words, self._screen))
        return self._early[2]

    def _cancel_early(self) -> None:
        if self._early:
            self._early[2].cancel()

    async def _think(self, words: str, screen: asyncio.Future) -> dict | None:
        try:
            context, progress = await asyncio.wait_for(asyncio.shield(screen), SCREEN_S)
            try:
                await asyncio.wait_for(self._pen_up.wait(), PEN_S)
            except TimeoutError:
                pass
            page = self._fresh()
            reply = await answer(words[:LONGEST], context.model_copy(update={"canvas": page}), await progress)
            if reply.get("says"):
                voice.prepare(reply["says"])
            return {**reply, "page": page, "attempt_id": context.attempt_id}      # the question may have changed by the time it arrives
        except TimeoutError:
            return None         # the browser then asks for itself
        except Exception:
            log.exception("no answer to a turn")
            return None

    async def _finish(self, words: str, thinking: asyncio.Task) -> None:
        async with self._in_order:
            reply = await thinking
            page = reply.pop("page") if reply else None
            if reply and reply.get("saw") and page is self._page:
                self._page = None
            await self._send({"type": "said", "text": words, "reply": reply})

    async def _say_nothing(self) -> None:
        async with self._in_order:
            await self._send({"type": "nothing"})


def same_site(socket: WebSocket) -> bool:
    """The browser lets any page open a connection, so the page's own address is checked here."""
    return urlsplit(socket.headers.get("origin", "")).netloc == socket.headers.get("host")


async def converse(socket: WebSocket) -> None:
    if not same_site(socket):
        return await socket.close(1008)
    await socket.accept()
    talk = Conversation(lambda message: socket.send_text(json.dumps(message)))
    try:
        while (message := await socket.receive())["type"] != "websocket.disconnect":
            if (note := message.get("text")) == "drop":
                talk.drop()
            elif len(note or "") > LARGEST_NOTE or len(message.get("bytes") or b"") > LARGEST_SOUND:
                return await socket.close(1009)
            elif note is not None:
                _take(note, talk)
            sound = message.get("bytes") or b""
            await talk.hear(sound)
    except WebSocketDisconnect:
        pass
    except Exception:
        log.exception("the conversation stopped")
        await socket.close(1011)
    finally:
        talk.close()


def _take(note: str, talk: Conversation) -> None:
    try:
        said = json.loads(note)
    except ValueError:
        return
    if not isinstance(said, dict):
        return
    if "screen" in said:
        talk.screen(said["screen"])
    if "pen" in said:
        talk.pen(said["pen"] == "down")
    if "canvas" in said:
        talk.canvas(said["canvas"])
