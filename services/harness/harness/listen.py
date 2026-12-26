"""A live conversation: sound comes in all the time, and words go back as they are said. No sound is kept."""

import asyncio
import json
import logging
from collections import deque
from collections.abc import Callable
from dataclasses import dataclass
from typing import Literal
from urllib.parse import urlsplit

from fastapi import WebSocket, WebSocketDisconnect
from pysilero_vad import SileroVoiceActivityDetector

from .audio import MAX_SECONDS, QUIET, RATE, SPEECH, chunk, find_speech, seconds
from .phrases import known
from .recognise import Draft
from .transcribe import SpeechUnavailable, join, transcribe

LARGEST_MESSAGE = 64_000        # two seconds of sound
_BEFORE_S = 0.35                # kept from before the speech was noticed, so its first sound is not lost
_QUIET_S = 0.8                  # a student pauses to think, so a turn ends later than a phone call's would
_SHORTEST_S = 0.2
_TOGETHER = 2                   # frames of speech in a row that start a turn

detector = SileroVoiceActivityDetector      # these two are replaced in tests
whisper = transcribe
log = logging.getLogger("uvicorn.error")


@dataclass(frozen=True)
class Event:
    name: Literal["started", "sound", "ended", "dropped"]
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
        if self._still * self._step < _QUIET_S and seconds(self._turn) < MAX_SECONDS:
            return Event("sound", frame)
        event = Event("ended", bytes(self._turn)) if self._spoken * self._step >= _SHORTEST_S else Event("dropped")
        self.drop()
        return event


async def careful(pcm: bytes) -> str:
    """Whisper's words for a whole turn. Long turns are split in pauses, with an overlap."""
    spans = await asyncio.to_thread(find_speech, pcm)
    if not spans:       # silence is never sent: Whisper would invent words for it
        return ""
    chunks = chunk(pcm, spans)
    heard = await asyncio.gather(*(whisper(part.pcm) for part in chunks))
    if len(chunks) == 1:
        return heard[0][0]
    return join([(part.start_s, words) for part, (_, words) in zip(chunks, heard)])


async def settle(pcm: bytes, words: str) -> dict:
    """The final words of a turn. The cloud is asked only when the laptop heard something it doesn't know."""
    if not words:
        return {"type": "nothing"}
    if not known(words):
        try:
            if better := await careful(pcm):
                return {"type": "said", "text": better, "by": "whisper"}
        except SpeechUnavailable:
            pass
    return {"type": "said", "text": words, "by": "laptop"}


def same_site(socket: WebSocket) -> bool:
    """The browser lets any page open a connection, so the page's own address is checked here."""
    return urlsplit(socket.headers.get("origin", "")).netloc == socket.headers.get("host")


async def converse(socket: WebSocket) -> None:
    if not same_site(socket):
        return await socket.close(1008)
    await socket.accept()
    turns, draft, words = Turns(), None, ""
    settling: set[asyncio.Task] = set()
    in_order = asyncio.Lock()

    async def finish(pcm: bytes, last: str) -> None:
        async with in_order:
            await socket.send_text(json.dumps(await settle(pcm, last)))

    try:
        while (message := await socket.receive())["type"] != "websocket.disconnect":
            if message.get("text") == "drop":
                turns.drop()
                draft, words = None, ""
            sound = message.get("bytes") or b""
            if len(sound) > LARGEST_MESSAGE:
                return await socket.close(1009)
            for event in turns.feed(sound):
                if event.name == "started":
                    draft, words = Draft(), ""
                if event.name in ("started", "sound"):
                    now = draft.feed(event.pcm)
                    if now and now != words:
                        words = now
                        await socket.send_text(json.dumps({"type": "words", "text": words}))
                elif event.name == "ended":
                    task = asyncio.create_task(finish(event.pcm, draft.finish()))
                    settling.add(task)
                    task.add_done_callback(settling.discard)
                else:
                    await socket.send_text(json.dumps({"type": "nothing"}))
    except WebSocketDisconnect:
        pass
    except Exception:
        log.exception("the conversation stopped")
        await socket.close(1011)
    finally:
        for task in settling:
            task.cancel()
