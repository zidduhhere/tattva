"""HTTP routes. Every segment needs permission from the learning service first."""

import logging
import os
import time
from collections.abc import Awaitable, Callable
from typing import Literal

import httpx
from fastapi import FastAPI, HTTPException
from pydantic import Field

from .compose import Cache, Infer, ModelDown, Reply, compose, reply_schema
from .content import CROSSINGS, lacking, load_unit, unit_names
from .pages import PageText, Wish, opening
from .scenes import safe_scene
from .segment import Closed, Scene

UNITS = ("root_nature",)        # the units with starting points
log = logging.getLogger("uvicorn.error")
Permission = Callable[[str, str], Awaitable[dict]]


class Event(Closed):
    """Something the student did. No free text, so nothing personal can be passed on."""
    kind: Literal["moved", "predicted", "asked"]
    from_crossings: Literal[0, 1, 2] | None = None
    to_crossings: Literal[0, 1, 2] | None = None
    correct: bool | None = None


class SegmentBody(Closed):
    learner_id: str = Field(max_length=60)
    unit: str
    strategy: str
    request: str | None = Field(max_length=300)
    scene: Scene | None
    recent: list[Event] = Field(max_length=20)


async def _ask_learning(learner_id: str, unit: str) -> dict:
    async with httpx.AsyncClient(base_url=os.environ["LEARNING_URL"], timeout=3) as client:
        reply = await client.post("/internal/explore", json={"learner_id": learner_id, "unit": unit})
    if reply.status_code == 404:
        raise HTTPException(404, reply.json()["detail"])
    return reply.raise_for_status().json()


def _harness(unit: dict) -> Infer:
    schema = reply_schema(unit)

    async def infer(system: str, user: str, models: list[str] | None, max_calls: int, within_s: float) -> Reply:
        try:
            async with httpx.AsyncClient(base_url=os.environ["HARNESS_URL"], timeout=within_s + 1) as client:
                reply = await client.post("/infer", json={
                    "purpose": "compose", "system": system, "user": user, "schema": schema,
                    "models": models, "max_calls": max_calls, "within_s": within_s})
        except httpx.HTTPError as error:
            raise ModelDown(max_calls) from error
        if reply.status_code != 200:
            raise ModelDown(max_calls)
        body = reply.json()
        return Reply(body["reply"], body["model"], body["calls"])
    return infer


def create_app(infer: Infer | None = None, permission: Permission = _ask_learning, cache: Cache | None = None) -> FastAPI:
    app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
    units = {}
    for name in UNITS:
        unit = load_unit(name)
        if missing := lacking(unit):        # lessons don't need it, so the rest of the app still starts
            log.error("Exploring %s is off: the knowledge base lacks its %s. Update knowledge_base.", name, missing)
        else:
            units[name] = unit
    saved = cache or Cache(os.environ.get("CACHE", ":memory:"))

    @app.get("/health")
    def health() -> dict:
        return {"status": "ok", "exploring": len(units) == len(UNITS)}

    @app.post("/api/composer/page")
    def page(body: Wish) -> PageText:
        if {body.unfinished and body.unfinished.unit, body.next} - {None} - unit_names():
            raise HTTPException(422, "There is no such unit.")
        return opening(body)

    @app.post("/api/composer/segments")
    async def segments(body: SegmentBody) -> dict:
        started = time.perf_counter()
        if body.unit in UNITS and body.unit not in units:
            raise HTTPException(503, "Exploring needs newer teaching content. Lessons still work.")
        unit = units.get(body.unit)
        if unit is None or body.strategy not in unit["pedagogical_entries"]:
            raise HTTPException(404, "There is no such starting point.")
        try:
            if body.request is not None:
                if body.scene is None:
                    raise ValueError("a request needs the scene it is about")
                safe_scene(body.scene)
        except ValueError as error:
            raise HTTPException(422, str(error)) from None
        try:
            allowed = await permission(body.learner_id, body.unit)
        except httpx.HTTPError:
            raise HTTPException(503, "Exploring isn't available right now.") from None
        if not allowed["allowed"]:
            raise HTTPException(409, allowed["reason"])
        result = await compose(body.request, unit, body.strategy, body.scene, allowed["state"],
                               [event.model_dump() for event in body.recent], infer or _harness(unit), saved)
        return {"segment": result.segment.model_dump() if result.segment else None, "model": result.model, "note": result.note,
                "choose": result.choose, "meanings": [unit["principles"][name] for name in CROSSINGS],
                "ms": round((time.perf_counter() - started) * 1000)}

    return app
