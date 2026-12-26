"""HTTP routes for lessons. Run with: uvicorn learning.main:create_app --factory"""

import os
from collections.abc import Callable
from datetime import UTC, datetime
from pathlib import Path
from typing import Annotated, Literal

from fastapi import APIRouter, FastAPI, Request
from fastapi.responses import JSONResponse, Response
from pydantic import BaseModel, ConfigDict, Field, model_validator

from . import demo
from .content import load_content
from .marking import BadContent, HttpMarker
from .sessions import NotFound, NotNow, Sessions
from .store import Store


class _Body(BaseModel):
    model_config = ConfigDict(extra="forbid")


class StartBody(_Body):
    learner_id: str
    goal: Literal["quick_revision", "doubt_resolution"]
    path: str | None = None
    unit: str | None = None
    budget_s: Annotated[int, Field(ge=60, le=7200)] | None = None
    after_exploring: bool = False

    @model_validator(mode="after")
    def one_target(self):
        if (self.path is None) == (self.unit is None):
            raise ValueError("Give a path or a unit.")
        return self


class WorkspaceBody(_Body):
    draft: list | dict | None = None
    layout: dict | None = None


class TimeBody(_Body):
    remaining_s: Annotated[int, Field(ge=60, le=7200)] | None


class SubmissionBody(_Body):
    submission_id: Annotated[str, Field(min_length=1, max_length=100)]
    expected_revision: Annotated[int, Field(ge=0)]
    content: dict


class JourneyBody(_Body):
    learner_id: str


class ExploreBody(_Body):
    learner_id: str
    unit: str


def create_app(
    database: Path | str | None = None,
    clock: Callable[[], datetime] = lambda: datetime.now(UTC),
    marker: Callable[[dict, dict], dict] | None = None,
    demo_mode: bool | None = None,
) -> FastAPI:
    app = FastAPI(title="Tattva learning")
    content = load_content()
    store = Store(database or os.environ.get("DATABASE", "learning.db"))
    sessions = Sessions(store, content, marker or HttpMarker(os.environ.get("MARKER_URL", "http://marker:8000")), clock)
    app.state.content = content
    app.state.sessions = sessions
    app.state.demo_mode = os.environ.get("DEMO_MODE") == "1" if demo_mode is None else demo_mode

    @app.exception_handler(NotFound)
    def not_found(_: Request, error: NotFound):
        return JSONResponse({"detail": str(error)}, 404)

    @app.exception_handler(NotNow)
    def not_now(_: Request, error: NotNow):
        return JSONResponse({"detail": str(error)}, 409)

    @app.exception_handler(BadContent)
    def bad_content(_: Request, error: BadContent):
        return JSONResponse({"detail": "There is nothing to mark yet. Write an answer first."}, 422)

    app.include_router(_routes(sessions, app.state.demo_mode), prefix="/api/learning")

    @app.post("/internal/explore")      # not forwarded by the web server
    def explore(body: ExploreBody) -> dict:
        with store.lock:
            return sessions.allow_exploring(body.learner_id, body.unit)

    @app.post("/internal/progress")     # for the conversation, which may read this but never change it
    def progress(body: JourneyBody) -> dict:
        with store.lock:
            return {"states": sessions.states(body.learner_id), "next": sessions.journey(body.learner_id)["next"]}

    @app.get("/health")
    def health() -> dict:
        return {"status": "ok"}

    return app


def _routes(sessions: Sessions, demo_mode: bool) -> APIRouter:
    routes = APIRouter()
    lock, content = sessions.store.lock, sessions.content

    @routes.post("/sessions")
    def start(body: StartBody) -> dict:
        unit = body.unit
        if body.path:
            if body.path not in REVISION_TARGET:
                raise NotFound("There is no such path.")
            unit = REVISION_TARGET[body.path]
        if unit not in content.units:
            raise NotFound("There is no such unit.")
        with lock:
            return sessions.start(body.learner_id, body.goal, unit, body.budget_s, after_exploring=body.after_exploring)

    @routes.get("/sessions")
    def list_sessions(learner_id: str) -> list[dict]:
        with lock:
            return sessions.lessons(learner_id)

    @routes.get("/journey")
    def journey(learner_id: str) -> dict:
        with lock:
            return sessions.journey(learner_id)

    @routes.post("/journey")
    def carry_on(body: JourneyBody) -> dict:
        with lock:
            return sessions.carry_on(body.learner_id)

    @routes.get("/sessions/{session_id}")
    def view(session_id: str) -> dict:
        with lock:
            return sessions.view(session_id)

    @routes.put("/sessions/{session_id}/workspace", status_code=204)
    def save_workspace(session_id: str, body: WorkspaceBody) -> Response:
        with lock:
            sessions.save_workspace(session_id, body.draft, body.layout)
        return Response(status_code=204)

    @routes.post("/sessions/{session_id}/time")
    def set_time(session_id: str, body: TimeBody) -> dict:
        with lock:
            return sessions.set_time(session_id, body.remaining_s)

    @routes.post("/sessions/{session_id}/{action}")
    def act(session_id: str, action: Literal["pause", "resume", "next", "end", "confirm-resolved"]) -> dict:
        with lock:
            return getattr(sessions, action.replace("-", "_"))(session_id)

    @routes.post("/attempts/{attempt_id}/submissions")
    def submit(attempt_id: str, body: SubmissionBody) -> dict:
        with lock:
            return sessions.submit(attempt_id, body.submission_id, body.expected_revision, body.content)

    @routes.post("/attempts/{attempt_id}/hint")
    def hint(attempt_id: str) -> dict:
        with lock:
            return sessions.hint(attempt_id)

    @routes.post("/attempts/{attempt_id}/solution")
    def solution(attempt_id: str) -> dict:
        with lock:
            return sessions.show_solution(attempt_id)

    @routes.post("/attempts/{attempt_id}/graph-opened", status_code=204)
    def graph_opened(attempt_id: str) -> Response:
        with lock:
            sessions.graph_opened(attempt_id)
        return Response(status_code=204)

    @routes.post("/attempts/{attempt_id}/explanation-opened", status_code=204)
    def explanation_opened(attempt_id: str) -> Response:
        with lock:
            sessions.explanation_opened(attempt_id)
        return Response(status_code=204)

    @routes.get("/topic")
    def topic(learner_id: str) -> dict:
        with lock:
            return sessions.topic(learner_id)

    @routes.get("/learners/{learner_id}/parent-card")
    def parent_card(learner_id: str) -> dict:
        with lock:
            return sessions.parent_card(learner_id)

    @routes.post("/demo/reset")
    def reset_demo() -> dict:
        if not demo_mode:
            raise NotFound("Demo mode is off.")
        with lock:
            return demo.reset(sessions)

    @routes.get("/units/{unit}")
    def unit_page(unit: str) -> dict:
        if unit not in content.units:
            raise NotFound("There is no such unit.")
        page = content.units[unit]
        return {"id": unit, **{field: page.get(field) for field in (
            "learner_can", "explanation", "worked_example", "representation")}}

    return routes


# Quick revision starts from the skill that uses the rest of the path.
REVISION_TARGET = {"factorisation": "root_solving", "discriminant": "graph_roots"}
