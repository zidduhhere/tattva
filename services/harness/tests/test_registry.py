import json
from pathlib import Path

import pytest

from harness.registry import TOOLS, InvalidPlan, export, plan_schema, validate

EVERYTHING = list(TOOLS)


def plan(*actions):
    return {"outcome": "plan", "actions": [
        {"id": f"a{n}", "tool": tool, "args": args} for n, (tool, args) in enumerate(actions, 1)]}


GRAPH = ("show_graph", {"source": None, "position": "beside"})
RESUME = ("resume_session", {"when": "latest"})


def test_a_good_plan_passes():
    checked = validate(plan(RESUME, ("show_graph", {"source": "$a1.active_equation", "position": "below"}),
                            ("make_adjustable", {"model": "$a2.model_id", "coefficient": None, "value": 6})), EVERYTHING)
    assert [a.tool for a in checked.actions] == ["resume_session", "show_graph", "make_adjustable"]


@pytest.mark.parametrize("actions, reason", [
    ([("mark_understood", {})], "no such tool"),
    ([("submit_work", {})], "no such tool"),
    ([("undo", {"times": 3})], "arguments"),
    ([("show_graph", {"position": "beside"})], "arguments"),
    ([("show_graph", {"source": None, "position": "above"})], "position"),
    ([("show_graph", {"source": "the equation", "position": "beside"})], "source"),
    ([("set_coefficient", {"coefficient": None, "from_value": 6, "value": "4"})], "value"),
    ([("set_coefficient", {"coefficient": None, "from_value": 6, "value": True})], "value"),
    ([("set_coefficient", {"coefficient": None, "from_value": 6, "value": None})], "value"),
    ([("open_unit", {"unit": "calculus"})], "unit"),
    ([("show_graph", {"source": "$a2.active_equation", "position": "beside"}), RESUME], "source"),
    ([("show_graph", {"source": "$a7.active_equation", "position": "beside"})], "source"),
    ([("show_graph", {"source": "$a1.active_equation", "position": "beside"})], "source"),
    ([("undo", {}), ("show_graph", {"source": "$a1.active_equation", "position": "beside"})], "source"),
    ([("undo", {})] * 7, "too many"),
    ([], "no actions"),
])
def test_a_bad_plan_is_refused(actions, reason):
    with pytest.raises(InvalidPlan, match=reason):
        validate(plan(*actions), EVERYTHING)


@pytest.mark.parametrize("raw", [None, [], "undo", {}, {"outcome": "plan"}, {"outcome": "plan", "actions": "undo"},
                                 {"outcome": "plan", "actions": ["undo"]}, {"outcome": "done", "actions": []},
                                 {"outcome": "plan", "actions": [{"id": "a1", "tool": "undo"}]},
                                 {"outcome": "plan", "actions": [{"id": "a1", "tool": ["undo"], "args": {}}]}])
def test_a_reply_of_the_wrong_shape_is_refused(raw):
    with pytest.raises(InvalidPlan):
        validate(raw, EVERYTHING)


def test_two_actions_cannot_share_an_id():
    raw = plan(RESUME, ("undo", {}))
    raw["actions"][1]["id"] = "a1"
    with pytest.raises(InvalidPlan):
        validate(raw, EVERYTHING)


def test_a_tool_must_be_available():
    with pytest.raises(InvalidPlan, match="not available"):
        validate(plan(GRAPH), ["resume_session"])


def test_opening_a_lesson_makes_its_tools_available():
    assert validate(plan(RESUME, GRAPH), ["resume_session"])
    with pytest.raises(InvalidPlan, match="not available"):
        validate(plan(GRAPH, RESUME), ["resume_session"])


def test_unsure_and_unsupported_carry_no_actions():
    assert validate({"outcome": "unsupported", "actions": []}, EVERYTHING).actions == []
    with pytest.raises(InvalidPlan):
        validate({"outcome": "unsupported", "actions": plan(GRAPH)["actions"]}, EVERYTHING)


def test_the_schema_is_strict_everywhere():
    objects = []

    def walk(node):
        if isinstance(node, dict):
            if node.get("type") == "object":
                objects.append(node)
            for child in node.values():
                walk(child)
        elif isinstance(node, list):
            for child in node:
                walk(child)

    walk(plan_schema())
    assert len(objects) > len(TOOLS)
    for node in objects:
        assert node["additionalProperties"] is False
        assert sorted(node["required"]) == sorted(node["properties"])


def test_models_are_not_asked_for_ids_or_references():
    items = plan_schema()["properties"]["actions"]["items"]["anyOf"]
    assert all(set(item["properties"]) == {"tool", "args"} for item in items)
    graph = next(i for i in items if i["properties"]["tool"]["enum"] == ["show_graph"])
    assert set(graph["properties"]["args"]["properties"]) == {"position"}


def test_only_the_students_own_words_can_send_work():
    assert [name for name, tool in TOOLS.items() if tool.asked] == ["check_work"]
    offered = [i["properties"]["tool"]["enum"][0] for i in plan_schema()["properties"]["actions"]["items"]["anyOf"]]
    assert "check_work" not in offered and "look_up_skill" not in offered and len(offered) == len(TOOLS) - 2


def test_no_tool_can_submit_or_mark():
    assert not [name for name in TOOLS if any(word in name for word in ("submit", "mark", "estimate", "understood"))]


def test_the_browser_has_the_same_list():
    saved = json.loads((Path(__file__).parents[1] / "tools.json").read_text())
    assert saved == export()
