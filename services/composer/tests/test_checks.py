import pytest

from composer.checks import Rejected, check
from composer.scenes import crossings


def test_a_good_cricket_segment(unit, reply):
    segment = check(reply, unit, "problem_first")
    assert (segment.level, segment.ai_written, crossings(segment.scene)) == ("L3", True, 2)
    assert "{line}" in segment.explanation[1]           # the browser fills these as the line moves
    assert (segment.scene.a, segment.scene.b, segment.scene.c) == (-5, 20, 0)
    assert segment.scene.labels["line"] == "Reach of the fielder"


TEXT = [lambda r, t: r["explanation"].__setitem__(0, t), lambda r, t: r["question"].__setitem__("text", t),
        lambda r, t: r["rules"][0].__setitem__("say", t), lambda r, t: r["follow_ups"][0].__setitem__("label", t),
        lambda r, t: r["follow_ups"][0].__setitem__("request", t), lambda r, t: r["labels"].__setitem__("line", t)]


@pytest.mark.parametrize("place", TEXT)
@pytest.mark.parametrize("text", [
    "It meets it 2 times.", "The answer is ٣.", "There are two of them.", "It happens Twice!", "Zero of them.", "It never does.",
    "Both vanish.", "There are none.", "It has no roots.", "It is <b>bold</b>.", "It is at {answer}.", "It is at {line.", "½ way"])
def test_no_numbers_markup_or_unknown_markers_anywhere(unit, reply, place, text):
    place(reply, text)
    with pytest.raises(Rejected):
        check(reply, unit, "problem_first")


def test_words_that_only_contain_a_number_word_are_fine(unit, reply):
    reply["explanation"][0] = "Someone throws a stone and it is gone in a moment."
    assert check(reply, unit, "problem_first")


@pytest.mark.parametrize("change, reason", [
    (lambda r: r.update(principles=["three_roots"]), "principle"),
    (lambda r: r["scene"].update(component="rocket"), "scene"),
    (lambda r: r["scene"].update(speed=25), "speed"),
    (lambda r: r["scene"].update(line=30), "control"),
    (lambda r: r["scene"]["control"].update(min=-5), "control"),
    (lambda r: r["scene"]["control"].update(name="speed"), "control"),
    (lambda r: r["scene"]["control"].update(max=18), "touch"),
    (lambda r: r["rules"].pop(), "rules"),
    (lambda r: r["rules"][0].update(crossings=1), "rules"),
    (lambda r: r["explanation"].__setitem__(0, "word " * 61), "long"),
    (lambda r: r.update(explanation=[]), "explanation"),
    (lambda r: r.update(answer="yes"), "format"),
    (lambda r: r.pop("question"), "format"),
])
def test_rejections_say_why(unit, reply, change, reason):
    change(reply)
    with pytest.raises(Rejected, match=reason):
        check(reply, unit, "problem_first")


def parabola(reply, a, b, c, line=0, name="c", low=0, high=8):
    reply["scene"] = {"component": "parabola", "a": a, "b": b, "c": c, "speed": None, "line": line,
                      "control": {"name": name, "min": low, "max": high}}
    return reply


@pytest.mark.parametrize("scene", [(0, 2, 3), (1, -5, 6), (9, 1, 1), (1, 40, 1), (1, -4, 9)])
def test_curves_that_cannot_be_used(unit, reply, scene):
    """Not a quadratic, touches between whole numbers, out of range twice, and outside its own control."""
    with pytest.raises(Rejected):
        check(parabola(reply, *scene), unit, "experience_first")


def test_a_practice_question_is_never_drawn(unit, reply):
    a, b, c = next(p for p in sorted(unit["practice"]) if p[0] == 1 and p[1] % 2 == 0 and 0 <= p[2] <= 9)
    with pytest.raises(Rejected, match="practice"):
        check(parabola(reply, a, b, c, high=40), unit, "experience_first")


@pytest.mark.parametrize("raw", [None, [], "text", {}])
def test_not_a_segment(unit, raw):
    with pytest.raises(Rejected):
        check(raw, unit, "problem_first")
