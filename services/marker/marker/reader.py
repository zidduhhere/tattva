"""Turn one typed line of working into something that can be checked."""

import re
from dataclasses import dataclass
from fractions import Fraction

from .knowledge import parse_equation

_MAX_LENGTH = 200
_SYMBOLS = str.maketrans({"²": "^2", "−": "-", "–": "-", "—": "-", "×": "*", "·": "*", "⋅": "*"})
_LABEL = re.compile(r"^[a-z ]+:\s*")
_LEAD_IN = re.compile(r"^(?:so|then|therefore|thus|hence|or|and)(?![a-z])\s*")
_SEPARATOR = re.compile(r"\s*(?:,|;|=>|⇒|→|(?<![a-z])(?:or|and|so|then|therefore|thus|hence)(?![a-z]))\s*")
_TOKEN = re.compile(r"\s*(\d+|[x()+\-*^])")
_INTEGER = re.compile(r"[+-]?\s*\d+|\(\s*[+-]?\s*\d+\s*\)")


@dataclass(frozen=True)
class Quadratic:
    a: int
    b: int
    c: int
    is_product: bool    # written as factors multiplied together, equal to 0
    equals_zero: bool


@dataclass(frozen=True)
class Part:
    value: Fraction
    solved: bool        # written as x = number


@dataclass(frozen=True)
class Cases:
    parts: tuple[Part, ...]

    @property
    def values(self) -> frozenset[Fraction]:
        return frozenset(part.value for part in self.parts)

    @property
    def solved(self) -> bool:
        return all(part.solved for part in self.parts)


@dataclass(frozen=True)
class Unreadable:
    reason: str
    suggestion: str | None = None


@dataclass(frozen=True)
class NoUnknown:
    """A line without x, such as an arithmetic check."""


Line = Quadratic | Cases | Unreadable | NoUnknown


def read_line(text: str) -> Line:
    if len(text) > _MAX_LENGTH:
        return Unreadable("This line is too long to read.")
    line = _LEAD_IN.sub("", _LABEL.sub("", text.lower().translate(_SYMBOLS).strip()))
    if not line:
        return Unreadable("This line is empty.")
    if "x" not in line:
        return _read_arithmetic(line)
    if "=" not in line:
        suggestion = f"{line} = 0"
        if _read_quadratic(suggestion):
            return Unreadable("This line has no equals sign.", suggestion)
        return Unreadable("This line has no equals sign.")
    quadratic = _read_quadratic(line)
    if quadratic:
        return quadratic
    try:
        return Cases(tuple(_read_parts(line)))
    except ValueError:
        return Unreadable("I can't read this line yet.")


def _read_arithmetic(line: str) -> Line:
    sides = line.split("=")
    try:
        if len(sides) == 2:
            for side in sides:
                _linear(side)
            return NoUnknown()
    except ValueError:
        pass
    return Unreadable("I can't read this line yet.")


def _read_quadratic(line: str) -> Quadratic | None:
    try:
        a, b, c = parse_equation(line)
    except ValueError:
        return None
    left, right = (side.strip() for side in line.split("="))
    if right == "0":
        return Quadratic(a, b, c, _is_product(left), True)
    if left == "0":
        return Quadratic(a, b, c, _is_product(right), True)
    return Quadratic(a, b, c, False, False)


def _is_product(side: str) -> bool:
    """True for (x-2)(x-3), x(x-4), 2(x-3)^2. False for (x-1)^2 - 4 or 2(x^2-4)."""
    tokens = [match.group(1) for match in _TOKEN.finditer(side)]
    depth, linear_factors, has_bracket, index = 0, 0, False, 0
    group: list[str] = []
    for index, token in enumerate(tokens):
        if token == "(":
            depth += 1
            if depth == 1:
                group = []
            continue
        if token == ")":
            depth -= 1
        if depth > 0:
            group.append(token)
            continue
        if token in "+-" and index > 0:
            return False
        if token == ")" or token == "x":
            if token == ")" and ("x" not in group):
                continue
            if token == ")" and "^" in group:
                return False
            has_bracket |= token == ")"
            power = tokens[index + 2] if tokens[index + 1:index + 2] == ["^"] else "1"
            linear_factors += int(power)
    return has_bracket and linear_factors == 2


def _read_parts(line: str):
    pieces = _SEPARATOR.split(line)
    left_of_previous = None
    for piece in pieces:
        if "=" not in piece and left_of_previous == "x" and _INTEGER.fullmatch(piece.replace("±", "")):
            piece = f"x = {piece}"      # "x = 2 or 3"
        sides = [side.strip() for side in piece.split("=")]
        if len(sides) != 2:
            raise ValueError(piece)
        left_of_previous = sides[0]
        signs = "+-" if piece.count("±") == 1 else " "
        for sign in signs:
            left, right = (side.replace("±", sign).strip() for side in sides)
            yield Part(_solve(left, right), _is_solved(left, right))


def _is_solved(left: str, right: str) -> bool:
    if right == "x":
        left, right = right, left
    return left == "x" and _INTEGER.fullmatch(right) is not None


def _solve(left: str, right: str) -> Fraction:
    (m1, k1), (m2, k2) = _linear(left), _linear(right)
    if m1 == m2:
        raise ValueError("x cancels out")
    return Fraction(k2 - k1, m1 - m2)


def _linear(text: str) -> tuple[int, int]:
    """Read an expression as m*x + k. Raises ValueError for anything else."""
    tokens, position = [], 0
    text = text.strip()
    while position < len(text):
        match = _TOKEN.match(text, position)
        if not match or match.group(1) == "^":
            raise ValueError(text)
        if tokens and tokens[-1].isdigit() and match.group(1).isdigit():
            raise ValueError("two numbers with nothing between them")
        tokens.append(match.group(1))
        position = match.end()
    value, rest = _sum(tokens)
    if rest:
        raise ValueError(text)
    return value


def _sum(tokens):
    m, k, sign = 0, 0, 1
    if tokens and tokens[0] in "+-":
        sign, tokens = (-1 if tokens[0] == "-" else 1), tokens[1:]
    while True:
        (term_m, term_k), tokens = _product(tokens)
        m, k = m + sign * term_m, k + sign * term_k
        if not tokens or tokens[0] not in "+-":
            return (m, k), tokens
        sign, tokens = (-1 if tokens[0] == "-" else 1), tokens[1:]


def _product(tokens):
    (m, k), tokens = _factor(tokens)
    while tokens and tokens[0] not in "+-)":
        if tokens[0] == "*":
            tokens = tokens[1:]
        (m2, k2), tokens = _factor(tokens)
        if m and m2:
            raise ValueError("not linear")
        m, k = m * k2 + m2 * k, k * k2
    return (m, k), tokens


def _factor(tokens):
    if not tokens:
        raise ValueError("something is missing")
    first, rest = tokens[0], tokens[1:]
    if first.isdigit():
        return (0, int(first)), rest
    if first == "x":
        return (1, 0), rest
    if first == "(":
        value, rest = _sum(rest)
        if not rest or rest[0] != ")":
            raise ValueError("a bracket is not closed")
        return value, rest[1:]
    raise ValueError(first)
