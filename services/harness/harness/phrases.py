"""Requests that need no model. Every part must match exactly, or the whole request is left to the router."""

import re
from collections.abc import Callable

from .registry import MAX_ACTIONS, Action, Plan, link, unit_names

_ONES = ("zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen "
         "sixteen seventeen eighteen nineteen").split()
_TENS = dict(zip("twenty thirty forty fifty".split(), (20, 30, 40, 50)))
_WORDS = {word: n for n, word in enumerate(_ONES)} | _TENS
_COMPOUND = re.compile(rf"\b({'|'.join(_TENS)})[ -]({'|'.join(_ONES[1:10])})\b")

_FILLER = re.compile(r"^(?:(?:please|can you|could you|would you|will you|now|ok|okay|hey|tattva|i want to|i want you to"
                     r"|i'd like to|let's|just)\s+)+")
_ALIASES = {"discriminant": "discriminant_value", "nature of roots": "root_nature"}

_N = r"-?\d+"
_GRAPH = r"(?:the |a |its |my )?(?:graph|curve|parabola)"
_WHERE = r"(?P<below>(?:below|under|underneath|beneath)(?: the (?:equation|question))?)"
_BESIDE = r"(?:beside|next to|alongside)(?: the (?:equation|question))?"
_NTH = r"(?:the )?(?P<nth>first|middle|last) (?:number|one)"
_LESSON = r"(?:lesson|session|work)"


def _change(m: re.Match) -> dict:
    return {"coefficient": _letter(m), "from_value": _int(m["old"]), "value": int(m["new"])}


def _unlock(m: re.Match) -> dict:
    return {"model": None, "coefficient": _letter(m), "value": _int(m["old"])}


def _letter(m: re.Match) -> str | None:
    return m["letter"] or {"first": "a", "middle": "b", "last": "c", None: None}[m["nth"]]


def _int(text: str | None) -> int | None:
    return None if text is None else int(text)


_WHICH = rf"(?:{_NTH}|(?:the )?(?P<letter>[abc])|(?:the )?(?P<old>{_N}))"

# (tool, pattern for one whole part, how to read its arguments)
_PATTERNS: list[tuple[str, str, Callable[[re.Match], dict]]] = [
    ("resume_session", rf"(?:take me back to|go back to|open|resume|continue|carry on with|show me)"
                       rf" (?:yesterday's {_LESSON}|the {_LESSON} from yesterday)", lambda m: {"when": "yesterday"}),
    ("resume_session", rf"(?:continue|carry on|resume|pick up)(?: from)?(?: where (?:i|we) (?:stopped|left off|was|were)"
                       rf"|(?: with)? (?:my|the) (?:last |latest )?{_LESSON})?", lambda m: {"when": "latest"}),
    ("resume_session", rf"(?:take me back to|go back to|open) my last {_LESSON}", lambda m: {"when": "latest"}),
    ("next_activity", r"(?:go to |go on to |show me |give me |do )?(?:the )?(?:next|another|a new) (?:question|one|problem)",
     lambda m: {}),
    ("next_activity", r"next", lambda m: {}),
    ("pause_session", rf"(?:pause|stop|exit|quit|leave)(?: (?:the|this|my) {_LESSON})?|take a break", lambda m: {}),
    ("navigate_back", r"(?:go |take me )?(?:back|home)(?: to the home page| to home)?|go to the home page", lambda m: {}),
    ("request_hint", r"(?:give me |show me |i need |can i have )?(?:a|another|the next) hint|hint|i'm stuck|help me",
     lambda m: {}),
    ("show_solution", r"(?:show|give|tell)(?: me)? (?:the |how to get the )?(?:solution|answer)|show me how (?:it's|it is) done",
     lambda m: {}),
    ("hide_component", rf"(?:hide|close|remove|take away) (?:{_GRAPH}|the (?P<explanation>explanation))",
     lambda m: {"target": "explanation" if m["explanation"] else "graph"}),
    ("hide_component", r"(?:hide|close) (?:this|that|it)", lambda m: {"target": None}),
    ("undo", r"undo(?: that| it| this)?|put it back|change it back|go back one step", lambda m: {}),
    ("redo", r"redo(?: that| it| this)?|do (?:it|that) again", lambda m: {}),
    ("read_aloud", r"read(?: me)? (?:the )?(?P<what>question|graph|hint|explanation)(?: aloud| out loud| out| to me)?",
     lambda m: {"target": m["what"]}),
    ("read_aloud", r"read (?:this|it|that)(?: aloud| out loud| out| to me)?|read aloud", lambda m: {"target": None}),
    ("stop_speaking", r"stop (?:speaking|talking|reading)|be quiet|quiet|silence|shush", lambda m: {}),
    ("show_graph", rf"(?:show|draw|open|see|put|bring up|plot|let me see)(?: me)? {_GRAPH}(?: (?:{_WHERE}|{_BESIDE}|here))?",
     lambda m: {"source": None, "position": "below" if m["below"] else "beside"}),
    ("set_coefficient", rf"(?:make|change|set|turn) {_WHICH} (?:to |into |equal to |be |equals |a |an |to a |to an |into a )"
                        rf"(?P<new>{_N})", _change),
    ("set_coefficient", rf"(?:make|set) (?:the )?(?P<letter>[abc]) (?P<new>{_N})(?P<old>(?!))?(?P<nth>(?!))?", _change),
    ("make_adjustable", rf"(?:let me|i want to) (?:change|move|adjust|drag|edit|play with) {_WHICH}", _unlock),
    ("make_adjustable", rf"make {_WHICH} (?:adjustable|changeable|movable|moveable)", _unlock),
    ("explain_unit", r"explain (?:this|that|it)(?: to me)?", lambda m: {"unit": None}),
]
_COMPILED = [(tool, re.compile(pattern), read) for tool, pattern, read in _PATTERNS]
_UNIT = re.compile(r"(?P<verb>explain|open|start|take me to|go to|practise|teach me|show me)(?: the)? (?P<unit>[a-z ]+)")


# Questions about the idea on screen. The student's own words are passed on whole.
_EXPLORE = re.compile(r"why(?: .+)?|(?:what if|what happens (?:if|when)|how come)\b.+|explain (?:this|that|it) (?:using|with|through|in terms of) .+"
                      r"|(?:turn|flip) (?:it|this|that|the curve) (?:upside down|over)|(?:show me |give me )?another (?:example|one)")
_START = [("problem_first", r"(?:start with|show me|try) (?:a |the )?(?:problem|ball)(?: version| first)?"),
          ("intuition_first", r"(?:start with|show me|try) (?:the )?(?:bowl|water|picture)(?: version| first)?"),
          ("experience_first", r"(?:start with|show me|try) (?:the )?(?:curve)(?: version| first)"),
          ("explanation_first", r"(?:start with|show me|try) (?:the )?(?:explanation|rule|formula)(?: version| first)?")]


def _exploring(text: str) -> Plan | None:
    said = _FILLER.sub("", _tidy(text).rstrip(" ?.!") + " ").strip()
    for strategy, pattern in _START:
        if re.fullmatch(pattern, said):
            return Plan("plan", [Action("a1", "explore", {"request": None, "strategy": strategy})])
    if _EXPLORE.fullmatch(said):
        return Plan("plan", [Action("a1", "explore", {"request": text.strip(), "strategy": None})])
    return None


def match_phrases(text: str, exploring: bool = False) -> Plan | None:
    if exploring and (plan := _exploring(text)):
        return plan
    parts = [part for part in re.split(r"\s*(?:[,;.?!]|\band then\b|\bthen\b|\band\b)\s*", _tidy(text)) if part]
    if not parts or len(parts) > MAX_ACTIONS:
        return None
    actions: list[Action] = []
    for number, part in enumerate(parts, 1):
        found = _match(part)
        if found is None:
            return None
        tool, args = found
        actions.append(Action(f"a{number}", tool, link(tool, args, actions)))
    return Plan("plan", actions)


def _tidy(text: str) -> str:
    text = text.lower().replace("’", "'").replace("−", "-")
    text = _COMPOUND.sub(lambda m: str(_TENS[m[1]] + _WORDS[m[2]]), text)
    # "next one" and "the last one" are not numbers.
    text = re.sub(rf"\b(?<!next )(?<!last )(?<!first )(?<!middle )(?<!another )(?<!new )({'|'.join(_WORDS)})\b",
                  lambda m: str(_WORDS[m[1]]), text)
    text = re.sub(r"\b(?:minus|negative) (?=\d)", "-", text)
    text = re.sub(r"\b(?:plus|positive) (?=\d)", "", text)
    return re.sub(r"\s+", " ", text).strip()


def _match(part: str) -> tuple[str, dict] | None:
    without = _FILLER.sub("", part + " ").strip().removesuffix(" please").removesuffix(" now").strip()
    for candidate in dict.fromkeys((part, without)):
        for tool, pattern, read in _COMPILED:
            if m := pattern.fullmatch(candidate):
                return tool, read(m)
        if (m := _UNIT.fullmatch(candidate)) and (unit := _unit(m["unit"])):
            return ("explain_unit" if m["verb"] in ("explain", "teach me") else "open_unit"), {"unit": unit}
    return None


def _unit(said: str) -> str | None:
    if said in _ALIASES:
        return _ALIASES[said]
    words = {word.rstrip("s") for word in said.split()} - {"of", "the", "lesson", "unit"}
    return next((unit for unit in unit_names() if {w.rstrip("s") for w in unit.split("_")} == words), None)
