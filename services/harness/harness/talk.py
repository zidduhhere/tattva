"""One request, spoken or typed: known phrases first, then the conversation model."""

import logging
import os
import time

import httpx
from pydantic import BaseModel, ConfigDict, Field

from .phrases import match_phrases
from .registry import InvalidPlan, validate
from .router import providers, route

log = logging.getLogger("uvicorn.error")
LONGEST = 1000


class Closed(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Component(Closed):
    id: str = Field(max_length=60)
    type: str = Field(max_length=30)


class Turn(Closed):
    student: str = Field(max_length=LONGEST)
    tattva: str = Field(max_length=LONGEST)
    talked: bool = False        # Tattva talked, rather than doing something


class Context(Closed):
    attempt_id: str | None = Field(max_length=60)
    learner_id: str | None = Field(default=None, max_length=60)        # to look up progress; no model is told it
    unit: str | None = Field(max_length=60)
    phase: str | None = Field(max_length=20)
    selection: Component | None
    components: list[Component] = Field(max_length=20)
    available_tools: list[str] = Field(max_length=40)
    shown: list[str] = Field(default=[], max_length=12)                 # the words on screen
    recent: list[Turn] = Field(default=[], max_length=6)


async def fetch_progress(learner_id: str | None) -> dict | None:
    """What the learning service says the student can do. Without it the conversation still works."""
    url = os.environ.get("LEARNING_URL")
    if not url or not learner_id:
        return None
    try:
        async with httpx.AsyncClient(base_url=url, timeout=1) as client:
            reply = await client.post("/internal/progress", json={"learner_id": learner_id})
            return reply.raise_for_status().json()
    except (httpx.HTTPError, ValueError):
        return None


async def answer(text: str, context: Context, progress: dict | None = None) -> dict:
    """What to do or say. `progress` is passed in when it was fetched while the student was still talking."""
    started = time.perf_counter()
    asked = bool(context.recent) and context.recent[-1].talked      # so "yes" answers what Tattva just said
    matched = match_phrases(text, context.phase == "exploring", context.available_tools, answering=asked)
    step = {"by": "phrase", "ms": round((time.perf_counter() - started) * 1000), "result": "matched" if matched else "no match"}
    if matched is None:
        known = {**context.model_dump(), "progress": progress or await fetch_progress(context.learner_id)}
        routed = await route(text, known, providers())
        reason = None if routed.plan.outcome in ("plan", "talk") else "busy" if routed.busy else "not_understood"
        return _reply(routed.plan.outcome, routed.understood_by, [step, *routed.tried], routed.plan.as_dict()["actions"],
                      reason, routed.says, routed.helps)
    try:
        checked = validate(matched.as_dict(), context.available_tools)
    except InvalidPlan:
        return _reply("unsupported", "phrase", [step], reason="not_available")
    return _reply("plan", "phrase", [step], checked.as_dict()["actions"])


def _reply(outcome: str, understood_by: str, tried: list[dict], actions: list[dict] = [], reason: str | None = None,
           says: str = "", helps: bool = False) -> dict:
    return {"outcome": outcome, "reason": reason, "actions": actions, "says": says, "helps": helps,
            "understood_by": understood_by, "tried": tried}
