"""Turns a request into a checked plan. It never sees the student's working and never runs an action."""

import time

from fastapi import FastAPI
from pydantic import BaseModel, ConfigDict, Field

from .phrases import match_phrases
from .registry import InvalidPlan, validate

app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)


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


@app.post("/api/harness/plan")
async def plan(request: Request) -> dict:
    started = time.perf_counter()
    matched = match_phrases(request.text)
    step = {"by": "phrase", "ms": round((time.perf_counter() - started) * 1000), "result": "matched" if matched else "no match"}
    if matched is None:
        return _reply("unsupported", "none", [step], reason="not_understood")
    try:
        checked = validate(matched.as_dict(), request.context.available_tools)
    except InvalidPlan:
        return _reply("unsupported", "phrase", [step], reason="not_available")
    return _reply("plan", "phrase", [step], actions=checked.as_dict()["actions"])


def _reply(outcome: str, understood_by: str, tried: list[dict], actions: list[dict] = [], reason: str | None = None) -> dict:
    return {"outcome": outcome, "reason": reason, "actions": actions, "understood_by": understood_by, "tried": tried}
