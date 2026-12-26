from fractions import Fraction as F

import pytest

from marker.reader import Cases, NoUnknown, Quadratic, Unreadable, read_line


@pytest.mark.parametrize("text, abc, product", [
    ("x^2 - 5x + 6 = 0", (1, -5, 6), False),
    ("x² − 5x + 6 = 0", (1, -5, 6), False),
    ("(X-2)(x-3)=0", (1, -5, 6), True),
    ("0 = (x-2)(x-3)", (-1, 5, -6), True),
    ("x(x - 4) = 0", (1, -4, 0), True),
    ("2(x-2)(x-3) = 0", (2, -10, 12), True),
    ("(x-3)^2 = 0", (1, -6, 9), True),
    ("(x-1)^2 = 4", (1, -2, -3), False),
    ("(x-1)^2 - 4 = 0", (1, -2, -3), False),
    ("x^2 = 4x", (1, -4, 0), False),
])
def test_quadratics(text, abc, product):
    line = read_line(text)
    assert isinstance(line, Quadratic)
    assert (line.a, line.b, line.c) == abc
    assert line.is_product is product


def test_equals_zero_is_recorded():
    assert read_line("x^2 - 4x = 0").equals_zero is True
    assert read_line("x^2 = 4x").equals_zero is False


@pytest.mark.parametrize("text, values, solved", [
    ("x = 2, 3", {2, 3}, True),
    ("x = 2 or x = 3", {2, 3}, True),
    ("x = 2 and x = 3", {2, 3}, True),
    ("x=2, x=3", {2, 3}, True),
    ("x = 2 or 3", {2, 3}, True),
    ("x = ±3", {3, -3}, True),
    ("x = -2", {-2}, True),
    ("x = –2", {-2}, True),
    ("2 = x", {2}, True),
    ("x = (2)", {2}, True),
    ("x - 2 = 0 or x - 3 = 0", {2, 3}, False),
    ("x - 1 = 2 or x - 1 = -2", {3, -1}, False),
    ("2x = 4", {2}, False),
    ("x - 2 = 0 so x = 2", {2}, False),
])
def test_cases(text, values, solved):
    line = read_line(text)
    assert isinstance(line, Cases)
    assert (line.values, line.solved) == (frozenset(map(F, values)), solved)


def test_parts_keep_their_order():
    line = read_line("x - 2 = 0, x = 3")
    assert [(p.value, p.solved) for p in line.parts] == [(2, False), (3, True)]


def test_missing_equals_zero_is_a_question():
    line = read_line("(x-2)(x-3)")
    assert isinstance(line, Unreadable)
    assert line.suggestion == "(x-2)(x-3) = 0"


@pytest.mark.parametrize("text", [
    "x = (5 ± 1)/2", "x = 2.5", "banana", "x = ", "x^2 = = 4", "0x = 0", "(" * 500, "",
    "x^3 = 8", "x = y", "x = 2 or banana", "x = 2 3",
])
def test_unreadable(text):
    line = read_line(text)
    assert isinstance(line, Unreadable)
    assert line.suggestion is None


@pytest.mark.parametrize("text", ["4 - 10 + 6 = 0", "Check: 4 - 10 + 6 = 0"])
def test_arithmetic_check(text):
    assert read_line(text) == NoUnknown()
