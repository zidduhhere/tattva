from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient

from learning.main import create_app
from learning.marking import BadContent, MarkerDown
from marker.answers import mark


class Clock:
    def __init__(self):
        self.time = datetime(2026, 12, 26, 18, 0, tzinfo=UTC)

    def __call__(self):
        return self.time

    def skip(self, **amount):
        self.time += timedelta(**amount)


class LocalMarker:
    """The real marking rules, called directly instead of over the network."""

    def __init__(self):
        self.running = True
        self.received = []

    def __call__(self, activity, content):
        if not self.running:
            raise MarkerDown
        self.received.append(activity)
        try:
            return mark(activity, content).model_dump()
        except ValueError as error:
            raise BadContent from error


class Student:
    """Drives the API the way the browser does."""

    def __init__(self, http, learner="guest"):
        self.http, self.learner, self.view, self.sent = http, learner, None, 0

    def start(self, goal="quick_revision", path="factorisation", budget_s=600, **extra):
        body = {"learner_id": self.learner, "goal": goal, "budget_s": budget_s, "path": path, **extra}
        if "unit" in extra:
            del body["path"]
        reply = self.http.post("/api/learning/sessions", json=body)
        assert reply.status_code == 200, reply.text
        self.view = reply.json()
        return self.view

    def submit(self, *lines, submission_id=None, expected_revision=None, content=None, attempt_id=None):
        self.sent += 1
        attempt = self.view["attempt"]
        reply = self.http.post(f"/api/learning/attempts/{attempt_id or attempt['id']}/submissions", json={
            "submission_id": submission_id or f"{self.learner}-{self.sent}",
            "expected_revision": attempt["revision"] if expected_revision is None else expected_revision,
            "content": content or {"lines": list(lines)},
        })
        if reply.status_code == 200:
            self.view = reply.json()["session"]
        return reply

    def session(self, action):
        reply = self.http.post(f"/api/learning/sessions/{self.view['session_id']}/{action}")
        if reply.status_code == 200:
            self.view = reply.json()
        return reply

    def time(self, seconds):
        return self.http.post(f"/api/learning/sessions/{self.view['session_id']}/time", json={"remaining_s": seconds})

    def attempt(self, action):
        reply = self.http.post(f"/api/learning/attempts/{self.view['attempt']['id']}/{action}")
        self.reload()
        return reply

    def save(self, **workspace):
        return self.http.put(f"/api/learning/sessions/{self.view['session_id']}/workspace", json=workspace)

    def reload(self):
        self.view = self.http.get(f"/api/learning/sessions/{self.view['session_id']}").json()
        return self.view

    def states(self):
        topic = self.http.get(f"/api/learning/topic?learner_id={self.learner}").json()
        return {unit["id"]: unit["state"] for unit in topic["units"]}


@pytest.fixture
def clock():
    return Clock()


@pytest.fixture
def marker():
    return LocalMarker()


@pytest.fixture
def http(tmp_path, clock, marker):
    return TestClient(create_app(database=tmp_path / "test.db", clock=clock, marker=marker, demo_mode=True))


@pytest.fixture
def student(http):
    return Student(http)
