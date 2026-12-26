import pytest
import yaml

from marker.knowledge import knowledge_dir


def load_activities() -> dict[str, dict]:
    found = {}
    for path in sorted((knowledge_dir() / "quadratics" / "activities").glob("*.yaml")):
        document = yaml.safe_load(path.read_text())
        for activity in document["activities"]:
            found[activity["id"]] = {**activity, "unit": path.stem}
    return found


ACTIVITIES = load_activities()


@pytest.fixture(scope="session")
def activities():
    return ACTIVITIES
