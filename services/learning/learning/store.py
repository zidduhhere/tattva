"""SQLite storage. Estimates are never stored: they are worked out from evaluations."""

import json
import sqlite3
import threading
from contextlib import contextmanager
from pathlib import Path

_SCHEMA = """
CREATE TABLE IF NOT EXISTS session (
  id TEXT PRIMARY KEY, learner_id TEXT NOT NULL, goal TEXT NOT NULL, unit TEXT NOT NULL,
  budget_s INTEGER, elapsed_s REAL NOT NULL DEFAULT 0, last_tick TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active', outcome TEXT, end_reason TEXT,
  sample INTEGER NOT NULL DEFAULT 0, layout TEXT NOT NULL DEFAULT '{}', draft TEXT NOT NULL DEFAULT '[]',
  knowledge_version TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS attempt (
  id TEXT PRIMARY KEY, session_id TEXT NOT NULL REFERENCES session(id) ON DELETE CASCADE,
  position INTEGER NOT NULL, role TEXT NOT NULL, repeat INTEGER NOT NULL,
  activity TEXT NOT NULL, hints TEXT NOT NULL, probe TEXT NOT NULL,
  hints_used INTEGER NOT NULL DEFAULT 0, assisted INTEGER NOT NULL DEFAULT 0,
  correction_assisted INTEGER NOT NULL DEFAULT 0, solution_shown INTEGER NOT NULL DEFAULT 0,
  started_at TEXT NOT NULL, UNIQUE (session_id, position));
CREATE TABLE IF NOT EXISTS revision (
  id INTEGER PRIMARY KEY, attempt_id TEXT NOT NULL REFERENCES attempt(id) ON DELETE CASCADE,
  number INTEGER NOT NULL, submission_id TEXT NOT NULL UNIQUE, content TEXT NOT NULL,
  received_at TEXT NOT NULL, UNIQUE (attempt_id, number));
CREATE TABLE IF NOT EXISTS evaluation (
  revision_id INTEGER PRIMARY KEY REFERENCES revision(id) ON DELETE CASCADE, result TEXT NOT NULL);
"""
_JSON_COLUMNS = {"layout", "draft", "activity", "hints", "content", "result"}


class Store:
    """One connection behind one lock: this serves a single laptop."""

    def __init__(self, path: Path | str):
        self._db = sqlite3.connect(path, check_same_thread=False, isolation_level=None)
        self._db.row_factory = sqlite3.Row
        self._db.execute("PRAGMA foreign_keys = ON")
        self._db.executescript(_SCHEMA)
        self.lock = threading.RLock()

    @contextmanager
    def together(self):
        """Every write inside is saved, or none is."""
        self._db.execute("BEGIN IMMEDIATE")
        try:
            yield
        except BaseException:
            self._db.execute("ROLLBACK")
            raise
        self._db.execute("COMMIT")

    def insert(self, table: str, **values) -> int:
        columns = ", ".join(values)
        marks = ", ".join("?" * len(values))
        return self._db.execute(
            f"INSERT INTO {table} ({columns}) VALUES ({marks})", _encoded(values)).lastrowid

    def update(self, table: str, row_id, **values) -> None:
        changes = ", ".join(f"{column} = ?" for column in values)
        self._db.execute(f"UPDATE {table} SET {changes} WHERE id = ?", [*_encoded(values), row_id])

    def delete(self, table: str, row_id) -> None:
        self._db.execute(f"DELETE FROM {table} WHERE id = ?", [row_id])

    def one(self, sql: str, *values) -> dict | None:
        row = self._db.execute(sql, values).fetchone()
        return _decoded(row) if row else None

    def all(self, sql: str, *values) -> list[dict]:
        return [_decoded(row) for row in self._db.execute(sql, values)]


def _encoded(values: dict) -> list:
    return [json.dumps(value) if column in _JSON_COLUMNS else value for column, value in values.items()]


def _decoded(row: sqlite3.Row) -> dict:
    return {key: json.loads(row[key]) if key in _JSON_COLUMNS and row[key] is not None else row[key]
            for key in row.keys()}
