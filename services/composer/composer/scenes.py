"""The maths of a scene, and segments that need no model."""

import json
import sys
from typing import Literal

from .segment import Control, FollowUp, Question, Rule, Scene, Segment

PROJECTILE_SPEEDS = (10, 20, 30)        # greatest heights of 5, 20 and 45 m
LIMITS = {"a": 3, "b": 12, "c": 20, "line": 20}
WIDEST = 60           # of a control's range
Operation = Literal["reflect", "move_up", "move_down", "another_example"]

# (a, b, c), then the range of c, then the range of the line. Each touches within both ranges.
_CURVES = [((1, -4, 3), (0, 8), (-3, 5)), ((1, 2, -3), (-5, 4), (-6, 3)),
           ((1, -8, 12), (10, 20), (-6, 3)), ((-1, -4, 0), (-6, 3), (-3, 6))]
_LINES = {10: 3, 20: 15, 30: 25}


def discriminant(scene: Scene) -> int:
    """Of the curve minus the line, so it counts where they meet."""
    return scene.b ** 2 - 4 * scene.a * (scene.c - scene.line)


def crossings(scene: Scene) -> int:
    d = discriminant(scene)
    return 0 if d < 0 else 1 if d == 0 else 2


def touch_value(scene: Scene) -> int | None:
    """Where the control has to be for curve and line to touch, if that is a whole number."""
    drop, rest = divmod(scene.b ** 2, 4 * scene.a)
    if rest:
        return None
    return scene.line + drop if scene.control.name == "c" else scene.c - drop


def touch_reachable(scene: Scene) -> bool:
    value = touch_value(scene)
    return value is not None and scene.control.min <= value <= scene.control.max


def facts(scene: Scene) -> dict[str, int | None]:
    """What the markers in a text stand for."""
    return {"a": scene.a, "b": scene.b, "c": scene.c, "line": scene.line,
            "crossings": crossings(scene), "D": discriminant(scene), "touch_value": touch_value(scene)}


def statement(scene: Scene) -> str:
    """The fixed sentence for what is on screen. A model never writes this."""
    count = crossings(scene)
    if scene.component == "projectile":
        height = f"{scene.line} m"
        return {2: f"The ball is {height} high at two moments: on the way up and on the way down.",
                1: f"The ball is {height} high at one moment: the top.",
                0: f"The ball does not get as high as {height}."}[count]
    line = "the x-axis" if scene.line == 0 else "the line y = " + str(scene.line).replace("-", "−")
    return {2: f"The curve meets {line} at two points.", 1: f"The curve touches {line} at one point.",
            0: f"The curve does not meet {line}."}[count]


def projectile(speed: int, line: int, low: int = 0, high: int | None = None) -> Scene:
    """A ball thrown straight up: h = -5t^2 + speed * t, with gravity rounded to 10."""
    if speed not in PROJECTILE_SPEEDS:
        raise ValueError(f"speed must be one of {PROJECTILE_SPEEDS}")
    if line < 0 or low < 0:
        raise ValueError("a ball below the ground would be in the past")
    top = speed ** 2 // 20
    control = Control(name="line", min=low, max=top + 5 if high is None else high)
    return Scene(component="projectile", a=-5, b=speed, c=0, line=line, control=control)


def safe_scene(scene: Scene) -> Scene:
    """A scene sent by a browser, or an error. The browser is not trusted to stay in range."""
    control = scene.control
    if scene.component == "projectile":
        good = scene.a == -5 and scene.b in PROJECTILE_SPEEDS and scene.c == 0 and control.name == "line" and control.min >= 0
    else:
        good = scene.a != 0 and all(abs(getattr(scene, name)) <= most for name, most in LIMITS.items())
    if not good or not control.min <= getattr(scene, control.name) <= control.max or control.max - control.min > WIDEST:
        raise ValueError("this scene cannot be shown")
    return scene


def _curve(a: int, b: int, c: int, name: str, bounds: tuple[int, int], line: int = 0) -> Scene:
    return Scene(component="parabola", a=a, b=b, c=c, line=line, control=Control(name=name, min=bounds[0], max=bounds[1]))


_ENTRY_FOLLOW_UPS = [FollowUp(label="Why does that happen?", request="why does that happen"),
                     FollowUp(label="Show me another example", request="another example"),
                     FollowUp(label="Explain it with cricket", request="explain this using cricket")]
_FOLLOW_UPS = [FollowUp(label="Why does that happen?", request="why does that happen"),
               FollowUp(label="Turn it upside down", request="turn it upside down"),
               FollowUp(label="Show me another example", request="another example")]
_PLAIN_RULES = [Rule(crossings=n, say="") for n in (0, 1, 2)]       # the fixed statement and principle say enough


def open_entry(unit: dict, strategy: str) -> Segment:
    """L1: a starting point, exactly as written and reviewed in the knowledge base."""
    entry = unit["pedagogical_entries"][strategy]
    raw = entry["scene"]
    control = raw["control"]
    if raw["component"] == "projectile":
        scene = projectile(raw["speed"], raw["line"], control["min"], control["max"])
    else:
        scene = _curve(raw["a"], raw["b"], raw["c"], control["name"], (control["min"], control["max"]), raw["line"])
    return Segment(
        level="L1", strategy=strategy, explanation=[entry["opening"].strip()], principles=list(unit["principles"]), scene=scene,
        question=Question(text=entry["question"].strip(), kind="predict_crossings" if scene.component == "projectile" else "find_touch"),
        rules=_PLAIN_RULES, follow_ups=_ENTRY_FOLLOW_UPS, ai_written=False)


def transform(segment: Segment, operation: Operation, unit: dict) -> Segment:
    """L2: a change that code can make and describe."""
    scene, control = segment.scene, segment.scene.control
    ball = scene.component == "projectile"
    ask = Question(text="Move it until they only just touch.", kind="find_touch")
    if operation == "reflect" and not ball:
        after = scene.model_copy(update={
            "a": -scene.a, "b": -scene.b, "c": -scene.c, "line": -scene.line, "labels": {},
            "control": Control(name=control.name, min=-control.max, max=-control.min)})
        text = "Everything is turned upside down, so the curve and the line still meet in the same places."
    elif operation in ("move_up", "move_down"):
        by = 1 if operation == "move_up" else -1
        now = getattr(scene, control.name)
        value = min(max(now + by, control.min), control.max)
        after = scene.model_copy(update={control.name: value})
        moved = "The line" if control.name == "line" else "The curve"
        text = f"{moved} has moved {'up' if by > 0 else 'down'} by 1." if value != now else f"{moved} can't go any further this way."
    else:
        after = _another(scene, unit)
        text = ("A ball can't fall upwards, so here is a different throw instead." if operation == "reflect"
                else "Here is a different throw. Does the same thing happen?" if ball
                else "Here is a different curve. Does the same thing happen?")
    return Segment(level="L2", strategy=segment.strategy, explanation=[text], principles=list(unit["principles"]), scene=after,
                   question=ask, rules=_PLAIN_RULES, follow_ups=_FOLLOW_UPS if not ball else _ENTRY_FOLLOW_UPS, ai_written=False)


def _another(scene: Scene, unit: dict) -> Scene:
    if scene.component == "projectile":
        speed = PROJECTILE_SPEEDS[(PROJECTILE_SPEEDS.index(scene.b) + 1) % len(PROJECTILE_SPEEDS)]
        return projectile(speed, _LINES[speed])
    options = [curve for curve in _CURVES if curve[0] not in unit["practice"]]
    shown = next((i for i, (curve, _, _) in enumerate(options) if curve[:2] == (scene.a, scene.b)), -1)
    (a, b, c), range_c, range_line = options[(shown + 1) % len(options)]
    return _curve(a, b, c, scene.control.name, range_c if scene.control.name == "c" else range_line)


def sample_scenes() -> list[dict]:
    """Scenes with their answers. The browser does the same maths while something is dragged, and is tested on these."""
    scenes = [projectile(speed, line) for speed in PROJECTILE_SPEEDS for line in (0, 3, 5, 15, 20, 25, 45, 46)]
    for (a, b, c), range_c, range_line in _CURVES:
        scenes += [_curve(a, b, c + move, "c", range_c) for move in (-2, 0, 1, 2, 4)]
        scenes += [_curve(a, b, c, "line", range_line, line) for line in (-4, -1, 0, 4)]
    scenes += [_curve(1, -5, c, "c", (0, 8)) for c in (4, 6, 7)] + [_curve(2, 3, 1, "line", (-3, 3), 1)]
    return [{"scene": scene.model_dump(), "facts": facts(scene), "statement": statement(scene)} for scene in scenes]


if __name__ == "__main__":      # python -m composer.scenes > scenes.json
    json.dump(sample_scenes(), sys.stdout, indent=1)
    print()
