"""One request, spoken or typed: known phrases first, then the conversation model."""

import base64
import logging
import os
import time
from typing import Annotated, Literal

import httpx
from pydantic import BaseModel, ConfigDict, Field, field_validator

from . import reading
from .phrases import match_phrases
from .registry import InvalidPlan, Plan, validate
from .router import eyes, providers, route

log = logging.getLogger("uvicorn.error")
LONGEST = 1000
LARGEST_PICTURE = 300_000
_PNG = "data:image/png;base64,"


class Closed(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Component(Closed):
    id: str = Field(max_length=60)
    type: str = Field(max_length=30)


class Turn(Closed):
    student: str = Field(max_length=LONGEST)
    tattva: str = Field(max_length=LONGEST)
    talked: bool = False        # Tattva talked, rather than doing something


class Canvas(Closed):
    """What the student has done on the page since Tattva last looked. Kept in memory until it has been answered."""
    did: list[Literal["drew", "rubbed out", "typed", "moved the graph"]] = Field(max_length=4)
    now: list[Annotated[str, Field(max_length=300)]] = Field(max_length=24)         # the page in words: typed lines and the graph
    picture: str | None = Field(max_length=LARGEST_PICTURE)     # only when something was drawn; the new ink is blue
    during: bool = False                                        # done while they were talking, not before

    @field_validator("picture")
    @classmethod
    def _is_a_picture(cls, picture: str | None) -> str | None:
        if picture is None:
            return None
        try:
            if not picture.startswith(_PNG):
                raise reading.BadImage
            reading.check(base64.b64decode(picture.removeprefix(_PNG), validate=True))
        except (reading.BadImage, ValueError):
            raise ValueError("not a picture") from None
        return picture


class Step(Closed):
    """Something done in the app for this request, and what really happened."""
    tool: str = Field(max_length=40)
    args: dict[str, str | bool | int | list[str] | None]
    ok: bool
    result: str = Field(max_length=600)
    then: str | None = Field(default=None, max_length=300)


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
    canvas: Canvas | None = None
    done: list[Step] = Field(default=[], max_length=8)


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


# Plain controls. They mean one thing, some must not wait, and a model has too few requests to spend on them.
CONTROLS = {"pause_session", "stop_speaking", "navigate_back", "undo", "redo", "next_activity", "request_hint", "check_work",
            "show_solution", "show_graph", "hide_component", "read_aloud", "resume_session", "explore"}


async def answer(text: str, context: Context, progress: dict | None = None, models: bool = True) -> dict:
    """The next thing to do or say. `progress` is passed in when it was fetched while the student was still talking.
    Without models, or when none can answer, only known phrases are understood."""
    started = time.perf_counter()
    asked = bool(context.recent) and context.recent[-1].talked      # so "yes" answers what Tattva just said
    matched = None if context.done else match_phrases(text, context.phase == "exploring", context.available_tools, answering=asked)
    control = matched is not None and len(matched.actions) == 1 and matched.actions[0].tool in CONTROLS
    step = {"by": "phrase", "ms": round((time.perf_counter() - started) * 1000), "result": "matched" if matched else "no match"}
    if models and not control:
        known = {**context.model_dump(), "progress": progress or await fetch_progress(context.learner_id)}
        drawn = context.canvas is not None and context.canvas.picture is not None
        routed = await route(text, known, [*(eyes() if drawn else []), *providers()], wait=matched is None)
        reason = None if routed.plan.outcome in ("plan", "talk") else "busy" if routed.busy else "not_understood"
        if reason and matched:
            return _known(matched, context, [step, *routed.tried])
        saw = context.canvas is not None and reason is None and (not drawn or routed.understood_by == "cloud_eyes")
        return _reply(routed.plan.outcome, routed.understood_by, [step, *routed.tried], routed.plan.as_dict()["actions"],
                      reason, routed.says, routed.helps, saw, routed.then)
    return _known(matched, context, [step]) if matched else _reply("unsupported", "none", [step], reason="not_understood")


def _known(matched: Plan, context: Context, tried: list[dict]) -> dict:
    try:
        checked = validate(matched.as_dict(), context.available_tools)
    except InvalidPlan:
        return _reply("unsupported", "phrase", tried, reason="not_available")
    return _reply("plan", "phrase", tried, checked.as_dict()["actions"])


def _reply(outcome: str, understood_by: str, tried: list[dict], actions: list[dict] = [], reason: str | None = None,
           says: str = "", helps: bool = False, saw: bool = False, then: str | None = None) -> dict:
    return {"outcome": outcome, "reason": reason, "actions": actions, "says": says, "helps": helps, "saw": saw, "then": then,
            "understood_by": understood_by, "tried": tried}
