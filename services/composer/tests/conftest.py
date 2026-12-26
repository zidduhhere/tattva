import copy

import pytest

from composer.content import load_unit

UNIT = load_unit("root_nature")

CRICKET = {
    "explanation": ["Think of a lofted shot over the bowler. The ball climbs, slows, and falls back to the ground.",
                    "A fielder's reach is the line at {line} metres. The ball meets that height at {crossings} moments."],
    "principles": ["two_roots", "no_roots"],
    "scene": {"component": "projectile", "a": None, "b": None, "c": None, "speed": 20, "line": 15,
              "control": {"name": "line", "min": 0, "max": 25}},
    "labels": {"curve": "Height of the ball", "line": "Reach of the fielder"},
    "question": {"text": "Raise the reach until the ball only just gets there.", "kind": "find_touch"},
    "rules": [{"crossings": 0, "say": "The ball drops before it gets that high."},
              {"crossings": 1, "say": "That is the very top of the shot."},
              {"crossings": 2, "say": "The ball passes that height going up and again coming down."}],
    "follow_ups": [{"label": "Hit it harder", "request": "what if the shot is hit harder"},
                   {"label": "Why the top?", "request": "why does it happen at the top"}],
}


@pytest.fixture
def unit():
    return UNIT


@pytest.fixture
def reply():
    return copy.deepcopy(CRICKET)
