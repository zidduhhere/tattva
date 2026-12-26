"""Turns speech and handwriting into words, and a request into a checked plan. It never marks working and never runs an action."""

import asyncio
import time
from contextlib import asynccontextmanager
from typing import Literal

from fastapi import FastAPI, HTTPException, UploadFile
from pydantic import BaseModel, ConfigDict, Field

from . import reading
from .audio import MAX_SECONDS, BadAudio, chunk, decode, find_speech, seconds
from .phrases import match_phrases
from .registry import InvalidPlan, validate
from .router import providers, route, warm_up, write, writers
from .transcribe import SpeechUnavailable, join, transcribe

MAX_BYTES = 5_000_000
whisper = transcribe        # replaced in tests


@asynccontextmanager
async def lifespan(_: FastAPI):
    warming = asyncio.create_task(warm_up())
    yield
    warming.cancel()


app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)


class Closed(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Component(Closed):
    id: str = Field(max_length=60)
    type: str = Field(max_length=30)


class Context(Closed):
    attempt_id: str | None = Field(max_length=60)
    unit: str | None = Field(max_length=60)
    phase: str | None = Field(max_length=20)
    selection: Component | None
    components: list[Component] = Field(max_length=20)
    available_tools: list[str] = Field(max_length=40)


class Request(Closed):
    text: str = Field(max_length=300)
    context: Context


@app.get("/health")
def health() -> dict:
    return {"status": "ok"}


@app.post("/api/harness/transcribe")
async def transcribe_speech(audio: UploadFile) -> dict:
    data = await audio.read(MAX_BYTES + 1)
    if len(data) > MAX_BYTES:
        raise HTTPException(422, "too_long")
    try:
        pcm = await asyncio.to_thread(decode, data)
    except BadAudio:
        raise HTTPException(422, "bad_audio") from None
    if seconds(pcm) > MAX_SECONDS + 1:
        raise HTTPException(422, "too_long")
    spans = await asyncio.to_thread(find_speech, pcm)
    if not spans:       # silence is never sent: Whisper would invent words for it
        raise HTTPException(422, "no_speech")
    chunks = chunk(pcm, spans)
    try:
        heard = await asyncio.gather(*(whisper(part.pcm) for part in chunks))
    except SpeechUnavailable:
        raise HTTPException(503, "speech_unavailable") from None
    if len(chunks) == 1:
        return {"text": heard[0][0]}
    return {"text": join([(part.start_s, words) for part, (_, words) in zip(chunks, heard)])}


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


@app.post("/api/harness/plan")
async def plan(request: Request) -> dict:
    started = time.perf_counter()
    matched = match_phrases(request.text, "explore" in request.context.available_tools, request.context.available_tools)
    step = {"by": "phrase", "ms": round((time.perf_counter() - started) * 1000), "result": "matched" if matched else "no match"}
    if matched is None:
        routed = await route(request.text, request.context.model_dump(), providers())
        reason = None if routed.plan.outcome == "plan" else "not_understood"
        return _reply(routed.plan.outcome, routed.understood_by, [step, *routed.tried],
                      actions=routed.plan.as_dict()["actions"], reason=reason)
    try:
        checked = validate(matched.as_dict(), request.context.available_tools)
    except InvalidPlan:
        return _reply("unsupported", "phrase", [step], reason="not_available")
    return _reply("plan", "phrase", [step], actions=checked.as_dict()["actions"])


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


def _reply(outcome: str, understood_by: str, tried: list[dict], actions: list[dict] = [], reason: str | None = None) -> dict:
    return {"outcome": outcome, "reason": reason, "actions": actions, "understood_by": understood_by, "tried": tried}
