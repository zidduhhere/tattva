"""The parts of a unit the composer needs, read from the knowledge base."""

import hashlib
import os
from pathlib import Path

import yaml


CROSSINGS = ("no_roots", "one_root", "two_roots")        # what each number of crossings means, from 0 to 2
STRATEGIES = ("experience_first", "problem_first", "intuition_first", "explanation_first")


def _folder() -> Path:
    root = os.environ.get("KNOWLEDGE_DIR") or Path(__file__).resolve().parents[4] / "knowledge_base" / "knowledge"
    return Path(root) / "quadratics"


def unit_names() -> set[str]:
    return {path.stem for path in (_folder() / "units").glob("*.yaml")}


def lacking(unit: dict) -> str | None:
    """What this unit needs before it can be explored, if anything is missing."""
    if missing := {"pedagogical_entries", "principles"} - unit.keys():
        return " and ".join(sorted(missing))
    if missing := set(CROSSINGS) - unit["principles"].keys():
        return f"principles: {', '.join(sorted(missing))}"
    for strategy in STRATEGIES:
        if missing := {"scene", "opening", "question"} - unit["pedagogical_entries"].get(strategy, {}).keys():
            return f"pedagogical_entries, {strategy}: {', '.join(sorted(missing))}"
    return None


def load_unit(name: str) -> dict:
    path = _folder() / "units" / f"{name}.yaml"
    unit = yaml.safe_load(path.read_text())
    practice = set()
    for file in sorted((_folder() / "activities").glob("*.yaml")):
        for activity in yaml.safe_load(file.read_text())["activities"]:
            if "coefficients" in activity:
                a, b, c = activity["coefficients"]
                practice |= {(a, b, c), (-a, -b, -c)}       # both have the same roots
    return {**unit, "id": name, "practice": practice,
            "content_version": f"{unit['version']}+{hashlib.sha256(path.read_bytes()).hexdigest()[:8]}"}
