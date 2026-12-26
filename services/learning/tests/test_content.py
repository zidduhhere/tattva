import json

import pytest

from learning.content import load_content, public_activity

CONTENT = load_content()


def test_everything_loads():
    assert len(CONTENT.units) == 9
    assert len(CONTENT.activities) == 45
    assert len(CONTENT.placeholders) == 5
    assert CONTENT.paths["factorisation"][-1] == "root_solving"
    assert CONTENT.version.startswith("1.3.0+")


def test_only_two_units_ask_for_a_prediction_first():
    assert [unit for unit in CONTENT.units if CONTENT.predict_first(unit)] == ["graph_roots", "root_nature"]


@pytest.mark.parametrize("activity", CONTENT.activities.values(), ids=lambda a: a["id"])
def test_public_view_gives_nothing_away(activity):
    public = public_activity(activity)
    assert set(public) <= {"id", "unit", "kind", "prompt", "accessible_prompt", "equation", "proposed",
                           "target", "duration_s", "reason"}
    assert set(public.get("reason", {})) <= {"question", "choices"}
    for hint in activity["hints"]:
        assert hint not in json.dumps(public)


def test_hints_run_from_general_to_full():
    hints = CONTENT.hints("root_solving_01")
    assert len(hints) == 5
    assert hints[-1] == CONTENT.activities["root_solving_01"]["hints"][1]


def test_units_with_a_graph_say_how_far_its_numbers_go():
    assert CONTENT.controls("graph_roots")["b"] == {"min": -8, "max": 8}
    assert CONTENT.controls("root_nature")["a"] == {"min": -9, "max": 9}
    assert CONTENT.controls("root_solving") is None
