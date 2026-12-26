"""Requests that need no model. Every part must match exactly, or the whole request is left to the router."""

import re
from collections.abc import Callable, Collection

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
    ("check_work", r"(?:check|mark)(?: (?:my|the) (?:work|working|answer)| it| this)?|is (?:it|this|that) right"
                   r"|(?:i'm |i am |i have |i've )?(?:done|finished)", lambda m: {}),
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


# What a student says when starting: a topic, an exam and a time, in any order. Anything else in the request leaves it to a model.
_MINUTES: list[tuple[str, Callable[[re.Match], int]]] = [
    (r"(?:a )?quarter of an hour", lambda m: 15), (r"half an hour", lambda m: 30),
    (r"an hour and a half", lambda m: 90), (r"an hour", lambda m: 60),
    (r"(\d{1,3}) (?:minutes?|mins?)", lambda m: int(m[1])), (r"(\d) hours?", lambda m: 60 * int(m[1])),
    (r"no (?:time )?limit|no rush|(?:plenty|lots) of time|as long as it takes|all day", lambda m: 0)]
_TOPICS = [("factorisation", r"(?:solv(?:e|ing) )?(?:equations )?(?:by )?factor(?:[iy][sz](?:ing|e|ation)|ing|isation|ization|e)"),
           ("discriminant", r"graphs(?: & roots)?|parabolas?|(?:the )?discriminant|kinds of roots")]
_WHEN: list[tuple[str, Callable[[re.Match], str]]] = [
    (r"today|tonight|this (?:morning|afternoon|evening)", lambda m: "today"), (r"tomorrow", lambda m: "tomorrow"),
    (r"this week|(?:on )?(?:mon|tues|wednes|thurs|fri|satur|sun)day", lambda m: "this_week"),
    (r"in (\d{1,2}) days?", lambda m: "tomorrow" if m[1] == "1" else "this_week" if int(m[1]) <= 7 else "later"),
    (r"next (?:week|month)|soon|in (?:a|\d) (?:weeks?|months?)", lambda m: "later")]
_EXAM = r"(?:exam|test|quiz)(?: is| coming up| coming)?"
_SMALL = set("i i've i'd have got get there's there is it's we my a an the some only just about around for with in to so because "
             "please left now want like let's let me help do make it practise practice revise revision study learn try work on "
             "math maths algebra quadratics unit".split())


def _wish(text: str, available: Collection[str]) -> Plan | None:
    said = re.sub(r"\bgraphs? and roots\b", "graphs & roots", _tidy(text))
    said = re.sub(r"\s*(?:[,;.?!]|\band\b(?! a half)|\bbut\b)\s*", " ", said).strip()
    topic = minutes = when = None
    exam = False

    def take(pattern: str) -> re.Match | None:
        nonlocal said
        if found := re.match(rf"(?:{pattern})(?=\s|$)", said):
            said = said[found.end():].lstrip()
        return found

    while said:
        if any(m := take(pattern) for pattern, _ in _MINUTES if minutes is None):
            minutes = next(read(m) for pattern, read in _MINUTES if re.fullmatch(pattern, m[0]))
        elif topic is None and any(m := take(pattern) for _, pattern in _TOPICS):
            topic = next(name for name, pattern in _TOPICS if re.fullmatch(pattern, m[0]))
        elif when is None and any(m := take(pattern) for pattern, _ in _WHEN):
            when = next(read(m) for pattern, read in _WHEN if re.fullmatch(pattern, m[0]))
        elif not exam and take(_EXAM):
            exam = True
        elif not take("|".join(map(re.escape, _SMALL))):
            return None
    if (when and not exam) or not (topic or exam or minutes is not None):
        return None
    if "start_lesson" in available and (exam or "set_time" not in available):       # in a lesson, only an exam starts another
        return Plan("plan", [Action("a1", "start_lesson", {"topic": topic, "minutes": minutes, "exam": (when or "later") if exam else None})])
    if "set_time" in available and minutes is not None and not topic:
        return Plan("plan", [Action("a1", "set_time", {"minutes": minutes})])
    return None


# Answers to Tattva's own question before a lesson. Inside one, a bare yes or no could mean anything.
_YES = re.compile(r"(?:(?:yes|yeah|yep|yup|sure|ok|okay|alright|please|let's|lets|go|go on|go ahead|carry on|continue|start|begin"
                  r"|do it|do that|i'm ready|ready|sounds good|why not)\s*)+")
_NO = re.compile(r"(?:(?:no|nope|nah|not now|not today|thanks|thank you|something else|anything else|not that)\s*)+")


def _answer(text: str, available: Collection[str]) -> Plan | None:
    if "start_lesson" not in available or "set_time" in available:
        return None
    said = re.sub(r"[\s,;.!?]+", " ", _tidy(text)).strip()
    if _YES.fullmatch(said):
        return Plan("plan", [Action("a1", "resume_session", {"when": "latest"})])
    if _NO.fullmatch(said):
        return Plan("plan", [Action("a1", "start_lesson", {"topic": None, "minutes": None, "exam": None})])
    return None


def match_phrases(text: str, exploring: bool = False, available: Collection[str] = ()) -> Plan | None:
    if exploring and (plan := _exploring(text)):
        return plan
    return _answer(text, available) or _listed(text) or _wish(text, available)


_BEFORE = ("start_lesson", "explore")
_DURING = ("start_lesson", "set_time")


def known(text: str) -> bool:
    """Whether the words are a complete request somewhere in the app, wherever the student is now.

    A question to explore is passed on in the student's own words, so its wording has to be right: that one is not known."""
    plans = [match_phrases(text, "explore" in place, place) for place in (_BEFORE, _DURING)]
    return any(plan and all(action.tool != "explore" for action in plan.actions) for plan in plans)


def _listed(text: str) -> Plan | None:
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
