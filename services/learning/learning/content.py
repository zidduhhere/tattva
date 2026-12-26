"""Read the knowledge base at startup. Units use short names, such as root_solving."""

import hashlib
import os
from dataclasses import dataclass
from pathlib import Path

import yaml

_PUBLIC_FIELDS = ("id", "unit", "kind", "prompt", "accessible_prompt", "equation", "proposed", "target", "duration_s")


@dataclass(frozen=True)
class Content:
    version: str
    units: dict[str, dict]
    activities: dict[str, dict]
    families: dict[tuple[str, str], dict]
    paths: dict[str, list[str]]
    links: list[dict]
    placeholders: list[dict]

    def predict_first(self, unit: str) -> bool:
        return "predict_first" in self.units[unit].get("representation", {})

    def controls(self, unit: str) -> dict[str, dict] | None:
        """How far the student can move each number in this unit's graph."""
        controls = self.units[unit].get("representation", {}).get("controls")
        return {c["name"]: {"min": c["min"], "max": c["max"]} for c in controls} if controls else None

    def journey(self) -> list[str]:
        """Every skill once, in the order the map's paths teach them."""
        return list(dict.fromkeys(unit for path in self.paths.values() for unit in path))

    def needs(self, unit: str) -> set[str]:
        """Every skill this one rests on, by the map's essential links. A link is never evidence; it only sets an order."""
        found, waiting = set(), [unit]
        while waiting:
            to = waiting.pop()
            direct = {short_name(link["from"]) for link in self.links
                      if link["type"] == "essential" and short_name(link["to"]) == to}
            waiting += (direct & self.units.keys()) - found
            found |= direct & self.units.keys()
        return found

    def hints(self, activity_id: str) -> list[str]:
        """H1 to H5: three for the family of questions, then two for this one."""
        activity = self.activities[activity_id]
        return self._family(activity)["hints"] + activity["hints"]

    def probe(self, activity_id: str) -> str:
        return self._family(self.activities[activity_id])["probe"]

    def _family(self, activity: dict) -> dict:
        return self.families[activity["unit"], activity["family"]]


def short_name(concept_id: str) -> str:
    return concept_id.rsplit(".", 1)[-1]


def knowledge_dir() -> Path:
    configured = os.environ.get("KNOWLEDGE_DIR")
    if configured:
        return Path(configured)
    return Path(__file__).resolve().parents[4] / "knowledge_base" / "knowledge"


def load_content(folder: Path | None = None) -> Content:
    folder = folder or knowledge_dir() / "quadratics"
    files = [folder / "map.yaml", *sorted(folder.glob("units/*.yaml")), *sorted(folder.glob("activities/*.yaml"))]
    digest = hashlib.sha256(b"".join(path.read_bytes() for path in files)).hexdigest()
    topic = yaml.safe_load(files[0].read_text())
    units, activities, families = {}, {}, {}
    for path in sorted(folder.glob("units/*.yaml")):
        units[path.stem] = yaml.safe_load(path.read_text())
    for path in sorted(folder.glob("activities/*.yaml")):
        document = yaml.safe_load(path.read_text())
        for name, family in document["families"].items():
            families[path.stem, name] = family
        for activity in document["activities"]:
            activities[activity["id"]] = {**activity, "unit": path.stem}
    return Content(
        version=f"{topic['version']}+{digest[:8]}",
        units=units,
        activities=activities,
        families=families,
        paths=topic["paths"],
        links=topic["links"],
        placeholders=[
            {"id": short_name(concept["id"]), "summary": concept["summary"]}
            for concept in topic["concepts"] if concept["status"] == "placeholder"
        ],
    )


def public_activity(activity: dict) -> dict:
    """What the browser may see before the work is marked."""
    public = {field: activity[field] for field in _PUBLIC_FIELDS if field in activity}
    if "reason" in activity:
        public["reason"] = {field: activity["reason"][field] for field in ("question", "choices")}
    return public
