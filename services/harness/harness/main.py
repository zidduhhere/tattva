"""Turns speech and handwriting into words, a request into a checked plan or something to say, and that into a voice. It never marks working and never runs an action."""

import asyncio
import logging
import time
from collections.abc import Callable
from contextlib import asynccontextmanager
from typing import Literal

from fastapi import FastAPI, HTTPException, UploadFile
from fastapi.responses import StreamingResponse
from pydantic import Field

from . import reading, recognise, voice
from .listen import converse
from .router import warm_up, write, writers
from .talk import LONGEST, Closed, Context, answer

log = logging.getLogger("uvicorn.error")


@asynccontextmanager
async def lifespan(_: FastAPI):
    warming = asyncio.gather(warm_up(), _load("Live speech", recognise.load), _load("The natural voice", voice.load))
    yield
    warming.cancel()


async def _load(what: str, load: Callable[[], None]) -> None:
    try:
        await asyncio.to_thread(load)
    except Exception as error:
        log.warning("%s is off, because its model did not load: %s", what, error)


app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)


class Request(Closed):
    text: str = Field(max_length=LONGEST)
    context: Context


@app.get("/health")
def health() -> dict:
    return {"status": "ok"}


app.add_api_websocket_route("/api/harness/listen", converse)


@app.post("/api/harness/read")
async def read_handwriting(image: UploadFile) -> dict:
    """Only copies the writing. The student checks the lines before anything is marked."""
    png = await image.read(reading.MAX_BYTES + 1)
    if len(png) > reading.MAX_BYTES:
        raise HTTPException(422, "too_big")
    try:
        reading.check(png)
        return {"lines": await reading.read(png)}
    except reading.BadImage:
        raise HTTPException(422, "bad_image") from None
    except reading.NothingRead:
        raise HTTPException(422, "nothing_read") from None
    except reading.ReadingBusy:
        raise HTTPException(503, "reading_busy") from None
    except reading.ReadingUnavailable:
        raise HTTPException(503, "reading_unavailable") from None


class Sentence(Closed):
    text: str = Field(max_length=LONGEST, pattern=r"\S")


@app.post("/api/harness/speak")
async def speak(said: Sentence) -> StreamingResponse:
    """One sentence as sound, sent as it is made."""
    pieces = voice.stream(said.text)
    try:
        first = await anext(pieces, b"")
    except voice.VoiceUnavailable:
        raise HTTPException(503, "voice_unavailable") from None

    async def rest():
        yield first
        async for piece in pieces:
            yield piece
    return StreamingResponse(rest(), headers={"X-Accel-Buffering": "no", "Content-Type": f"audio/L16;rate={voice.RATE};channels=1"})


@app.post("/api/harness/plan")
async def plan(request: Request, models: bool = True) -> dict:
    """One step, or the answer. `?models=false` understands known phrases only, which is how the browser tests run without Groq."""
    return await answer(request.text, request.context, models=models)


class InferBody(Closed):
    purpose: Literal["compose"]
    system: str = Field(max_length=12_000)
    user: str = Field(max_length=6_000)
    schema_: dict = Field(alias="schema")
    models: list[str] | None        # null means the usual order
    max_calls: int = Field(ge=1, le=2)
    within_s: float = Field(gt=0, le=15)


@app.post("/infer")         # for the composer only: the web server forwards /api/harness/ and nothing else
async def infer(body: InferBody) -> dict:
    started = time.perf_counter()
    chosen = [writer for writer in writers() if body.models is None or writer.name in body.models]
    chat = [{"role": "system", "content": body.system}, {"role": "user", "content": body.user}]
    written = await write(chat, body.schema_, chosen, body.max_calls, body.within_s)
    if written.reply is None:
        raise HTTPException(503, {"calls": written.calls})
    return {"reply": written.reply, "model": written.model, "calls": written.calls,
            "ms": round((time.perf_counter() - started) * 1000)}
