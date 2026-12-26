"""POST /mark: mark one submission. Stores nothing and calls no model."""

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel

from .answers import mark
from .result import MarkResult

app = FastAPI(title="Tattva marker")


class MarkRequest(BaseModel):
    activity: dict
    content: dict


@app.post("/mark")
def mark_submission(request: MarkRequest) -> MarkResult:
    try:
        return mark(request.activity, request.content)
    except ValueError as error:
        raise HTTPException(422, "This answer does not fit the question.") from error


@app.get("/health")
def health() -> dict:
    return {"status": "ok"}
