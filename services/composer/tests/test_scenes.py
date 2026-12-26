import json
from pathlib import Path

import pytest

from composer.scenes import (
    PROJECTILE_SPEEDS, crossings, facts, open_entry, projectile, sample_scenes, statement, touch_reachable, transform,
)
from composer.segment import Control, Scene


def parabola(a, b, c, line=0, name="c", low=0, high=8):
    return Scene(component="parabola", a=a, b=b, c=c, line=line, control=Control(name=name, min=low, max=high))


@pytest.mark.parametrize("line, count", [(10, 2), (15, 2), (20, 1), (25, 0), (0, 2)])
def test_ball_at_20(line, count):
    scene = projectile(20, line)
    assert crossings(scene) == count
    assert facts(scene)["touch_value"] == 20


def test_greatest_heights_are_whole_numbers():
    assert {speed: facts(projectile(speed, 3))["touch_value"] for speed in PROJECTILE_SPEEDS} == {10: 5, 20: 20, 30: 45}


def test_a_ball_is_never_in_the_past():
    with pytest.raises(ValueError):
        projectile(20, -1)


@pytest.mark.parametrize("line, count, d", [(-2, 0, -4), (-1, 1, 0), (0, 2, 4)])
def test_the_discriminant_is_of_curve_minus_line(line, count, d):
    scene = parabola(1, -4, 3, line, "line", -3, 5)
    assert (crossings(scene), facts(scene)["D"], facts(scene)["touch_value"]) == (count, d, -1)


@pytest.mark.parametrize("c, count", [(3, 2), (4, 1), (5, 0)])
def test_moving_the_curve(c, count):
    scene = parabola(1, -4, c)
    assert (crossings(scene), facts(scene)["touch_value"]) == (count, 4)


def test_statements_are_fixed_and_agree_with_the_count():
    assert statement(parabola(1, -4, 3)) == "The curve meets the x-axis at two points."
    assert statement(parabola(1, -4, 4)) == "The curve touches the x-axis at one point."
    assert statement(parabola(1, -4, 3, -2, "line", -3, 5)) == "The curve does not meet the line y = −2."
    assert statement(projectile(20, 15)) == "The ball is 15 m high at two moments: on the way up and on the way down."
    assert statement(projectile(20, 20)) == "The ball is 20 m high at one moment: the top."
    assert statement(projectile(20, 25)) == "The ball does not get as high as 25 m."


@pytest.mark.parametrize("strategy", ["experience_first", "problem_first", "intuition_first", "explanation_first"])
def test_starting_points_open_as_written(unit, strategy):
    entry = unit["pedagogical_entries"][strategy]
    segment = open_entry(unit, strategy)
    assert (segment.level, segment.ai_written, segment.strategy) == ("L1", False, strategy)
    assert segment.explanation == [entry["opening"]] and segment.question.text == entry["question"]
    assert crossings(segment.scene) == 2 and touch_reachable(segment.scene)
    assert sorted(rule.crossings for rule in segment.rules) == [0, 1, 2]


def test_reflecting_keeps_the_crossings(unit):
    before = open_entry(unit, "experience_first")
    after = transform(before, "reflect", unit)
    assert (after.scene.a, after.scene.b, after.scene.c) == (-1, 4, -3)
    assert crossings(after.scene) == crossings(before.scene)
    assert after.scene.control.min <= after.scene.c <= after.scene.control.max and touch_reachable(after.scene)
    assert (after.level, after.ai_written) == ("L2", False)
    assert transform(after, "reflect", unit).scene == before.scene


def test_moving(unit):
    start = open_entry(unit, "experience_first")
    assert transform(start, "move_up", unit).scene.c == 4
    assert transform(start, "move_down", unit).scene.c == 2
    moved = start
    for _ in range(20):
        moved = transform(moved, "move_up", unit)
    assert moved.scene.c == 8       # stops at the edge


def test_another_example_is_different_reachable_and_not_a_practice_question(unit):
    for strategy in ("experience_first", "problem_first", "intuition_first"):
        segment, seen = open_entry(unit, strategy), []
        for _ in range(4):
            after = transform(segment, "another_example", unit)
            assert after.scene != segment.scene and touch_reachable(after.scene) and crossings(after.scene) == 2
            assert after.scene.component == segment.scene.component
            assert after.scene.control.name == segment.scene.control.name
            assert (after.scene.a, after.scene.b, after.scene.c - after.scene.line) not in unit["practice"]
            segment = after


def test_a_ball_cannot_be_turned_upside_down(unit):
    after = transform(open_entry(unit, "problem_first"), "reflect", unit)
    assert after.scene.component == "projectile" and after.scene.b != 20        # a different throw instead
    assert "different throw" in after.explanation[0]


def test_the_browser_is_tested_against_the_same_scenes():
    saved = json.loads((Path(__file__).parents[1] / "scenes.json").read_text())
    assert len(saved) >= 50 and saved == sample_scenes()
