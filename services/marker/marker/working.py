"""Find the first line of working that does not follow from the line before."""

from fractions import Fraction
from math import isqrt

from .knowledge import discriminant
from .reader import Cases, NoUnknown, Quadratic, Unreadable, read_line
from .result import FirstError, LineResult, MarkResult, Skill

_SLIPS_BY_SKILL = {"factorisation_slip": "factorisation", "rearrangement_slip": "rearrangement"}


def mark_working(activity: dict, lines: list[str]) -> MarkResult:
    question = read_line(activity["equation"])
    check = _Check(question, asks_for_rearranging=not (question.equals_zero or activity["equation"].startswith("y")))
    for number, text in enumerate(lines, start=1):
        check.read(number, text)
    return check.finish(activity["observes"])


class _Check:
    def __init__(self, question: Quadratic, asks_for_rearranging: bool):
        self.question = question
        self.asks_for_rearranging = asks_for_rearranging
        self.reference: Quadratic | Cases = question
        self.lines: list[LineResult] = []
        self.first_error: FirstError | None = None
        self.shown: set[str] = set()
        self.covered: set[Fraction] = set()     # solutions reached case by case
        self.split: set[Fraction] = set()       # cases written out before being solved
        self.open: set[Fraction] = set()        # cases written out and still to be solved
        self.answers: set[Fraction] = set()     # values given as x = number
        self.last_cases_line: int | None = None
        self.gap = False                        # the line just before was unreadable
        self.may_hide_a_root = False

    def read(self, number: int, text: str) -> None:
        line = read_line(text)
        if isinstance(line, Unreadable):
            note = f"Did you mean {line.suggestion}?" if line.suggestion else line.reason
            self.lines.append(LineResult(text=text, status="cannot_judge", note=note))
            self.gap = True
            # A missing "= 0" hides nothing. Anything else might hold a root we did not see.
            self.may_hide_a_root |= line.suggestion is None
            return
        if isinstance(line, NoUnknown):
            self.lines.append(LineResult(text=text, status="not_marked"))
            return
        slip = self._quadratic(line) if isinstance(line, Quadratic) else self._cases(number, line)
        if self.first_error:
            status = "unchecked" if slip else "follows"
        elif slip:
            error, detail = slip
            self.first_error = FirstError(line=number, error=error, detail=detail, after_gap=self.gap)
            status = "incorrect"
        else:
            status = "correct"
        self.lines.append(LineResult(text=text, status=status))
        self.gap = False

    def _quadratic(self, line: Quadratic):
        previous, self.reference = self.reference, line
        if _agree(previous, line):
            if self.first_error is None and line.is_product:
                self.shown.add("factorisation")
            elif self.first_error is None and line.equals_zero and self.asks_for_rearranging:
                self.shown.add("rearrangement")
            return None
        self.covered, self.split, self.open, self.answers = set(), set(), set(), set()
        error = "factorisation_slip" if line.is_product else "rearrangement_slip"
        return error, _changed_coefficient(previous, line)

    def _cases(self, number: int, line: Cases):
        self.last_cases_line = number
        self.answers |= {part.value for part in line.parts if part.solved}
        wrong = {value for value in line.values if not _satisfies(value, self.reference)}
        if wrong:
            mirrored = all(value and _satisfies(-value, self.reference) for value in wrong)
            self.open.clear()
            if len(line.values) > 1:
                self.reference, self.covered = line, set()
            return ("root_sign" if mirrored else "wrong_root"), None

        whole = _is_every_solution(line.values, self.reference)
        if not (whole and (line.solved or not any(part.solved for part in line.parts))):
            slip = self._follow_branches(line)
            if slip:
                return slip, None
        else:
            self.open.clear()
        self.split |= {part.value for part in line.parts if not part.solved}
        if self.first_error is None and _is_every_solution(self.split, self.reference):
            self.shown.add("cases")
        if whole:
            self.reference, self.covered = line, set()
            self.may_hide_a_root = False
        else:
            self.covered |= line.values
        return None

    def _follow_branches(self, line: Cases) -> str | None:
        """x - 2 = 0 must lead to x = 2, even when 3 is also a root of the equation."""
        for part in line.parts:
            if not part.solved:
                self.open.add(part.value)
            elif part.value in self.open:
                self.open.discard(part.value)
            elif self.open:
                mirrored = -part.value in self.open
                self.open.clear()
                return "root_sign" if mirrored else "wrong_root"
        return None

    def finish(self, observes: dict) -> MarkResult:
        roots = _rational_roots(self.question)
        answer_correct = self.answers == roots if self.answers else None
        result = self._result()
        if result == "cannot_judge":
            answer_correct = None
        missing = sorted(roots - self.answers) if result == "incomplete" and self.answers else []
        return MarkResult(
            result=result,
            answer_correct=answer_correct,
            lines=self.lines,
            first_error=self.first_error,
            missing_roots=[int(root) for root in missing],
            skills=self._skills(observes, result, answer_correct),
        )

    def _result(self) -> str:
        if self.first_error:
            return "incorrect"
        reached = self.covered | self.answers
        lost_a_root = bool(self.covered) and not _is_every_solution(reached, self.reference)
        unfinished = not _is_every_solution(self.answers, self.question)
        if not (lost_a_root or unfinished):
            return "correct"
        readable = [n for n, line in enumerate(self.lines, 1) if line.status == "correct"]
        if self.may_hide_a_root or not readable:
            return "cannot_judge"       # the missing part may be in the line we could not read
        if lost_a_root:
            self.first_error = FirstError(line=self.last_cases_line, error="lost_root")
        else:
            self.first_error = FirstError(line=readable[-1], error="no_answer")
        return "incomplete"

    def _skills(self, observes: dict, result: str, answer_correct: bool | None) -> list[Skill]:
        by_name = observes.get("if_shown", {})
        if result == "correct" and self.shown & {"factorisation", "cases"}:
            self.shown.add("solving")
        skills = [Skill(id=skill, outcome="success") for name, skill in by_name.items() if name in self.shown]
        slipped = _SLIPS_BY_SKILL.get(self.first_error.error) if self.first_error else None
        blamed_elsewhere = slipped in by_name
        if blamed_elsewhere:
            skills = [skill for skill in skills if skill.id != by_name[slipped]]
            skills.append(Skill(id=by_name[slipped], outcome="error"))
        if result == "cannot_judge" or (blamed_elsewhere and not answer_correct):
            return skills
        if result == "correct":
            outcome = "success"
        elif result == "incomplete" or answer_correct:
            outcome = "partial"
        else:
            outcome = "error"
        return skills + [Skill(id=skill, outcome=outcome) for skill in observes["answer_only"]]


def _satisfies(value: Fraction, reference: Quadratic | Cases) -> bool:
    if isinstance(reference, Cases):
        return value in reference.values
    return reference.a * value * value + reference.b * value + reference.c == 0


def _is_every_solution(values: set[Fraction], reference: Quadratic | Cases) -> bool:
    if isinstance(reference, Cases):
        return values == reference.values
    d = discriminant(reference.a, reference.b, reference.c)
    count = 0 if d < 0 else 1 if d == 0 else 2
    return count > 0 and len(values) == count and all(_satisfies(value, reference) for value in values)


def _rational_roots(q: Quadratic) -> set[Fraction]:
    d = discriminant(q.a, q.b, q.c)
    if d < 0 or isqrt(d) ** 2 != d:
        return set()
    return {Fraction(-q.b + sign * isqrt(d), 2 * q.a) for sign in (1, -1)}


def _agree(previous: Quadratic | Cases, line: Quadratic) -> bool:
    if isinstance(previous, Cases):
        return _is_every_solution(set(previous.values), line)
    return previous.b * line.a == line.b * previous.a and previous.c * line.a == line.c * previous.a


def _changed_coefficient(previous: Quadratic | Cases, line: Quadratic) -> dict | None:
    """Which number changed, after scaling the new line to match the old one."""
    if isinstance(previous, Cases):
        return None
    scale = Fraction(previous.a, line.a)
    for name, expected, found in (("x", previous.b, line.b * scale), ("constant", previous.c, line.c * scale)):
        if expected != found:
            return {"coefficient": name, "expected": expected, "found": int(found) if found == int(found) else str(found)}
    return None
