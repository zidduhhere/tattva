from conftest import ACTIVITIES
from fastapi.testclient import TestClient

from marker.main import app

client = TestClient(app)


def test_mark():
    reply = client.post("/mark", json={
        "activity": ACTIVITIES["root_solving_01"],
        "content": {"lines": ["(x-2)(x-3)=0", "x=-2,-3"]},
    })
    assert reply.status_code == 200
    assert reply.json()["first_error"]["line"] == 2


def test_wrong_shape_is_422():
    reply = client.post("/mark", json={"activity": ACTIVITIES["root_solving_01"], "content": {"numbers": [1]}})
    assert reply.status_code == 422


def test_health():
    assert client.get("/health").status_code == 200
