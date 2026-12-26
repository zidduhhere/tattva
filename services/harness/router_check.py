"""Try unfamiliar requests on real models, one model at a time.

    ../../.venv/bin/python router_check.py local
    ../../.venv/bin/python router_check.py local --fresh
    ../../.venv/bin/python router_check.py cloud_small cloud_large      (needs GROQ_API_KEY)
"""

import asyncio
import os
import re
import sys
from itertools import permutations

from harness.phrases import match_phrases
from harness.registry import TOOLS
from harness.router import providers, route

LESSON = {"attempt_id": "x", "unit": "root_solving", "phase": "attempting", "selection": None,
          "components": [{"id": "question", "type": "question"}], "shown": ["Question: Solve x squared minus 5 x plus 6 equals 0. Show your steps."],
          "available_tools": [t for t in TOOLS if t not in ("explore", "start_lesson")]}
HOME = {"attempt_id": None, "unit": None, "phase": None, "selection": None, "components": [],
        "available_tools": ["resume_session", "open_unit", "navigate_back", "stop_speaking", "start_lesson", "explore"]}

EXPLAINED = "talk, or explain_unit"

# (request, what a person would accept: tools in order, each with the arguments that matter)
CASES = [
    ("my unit test is on friday and I can only spare about fifteen minutes", HOME, [("start_lesson", {"minutes": 15, "exam": "this_week"})]),
    ("got a paper tomorrow morning, want to go over brackets and stuff", HOME, [("start_lesson", {"topic": "factorisation", "exam": "tomorrow"})]),
    ("I've only got until the bus comes, like ten minutes", HOME, [("start_lesson", {"minutes": 10, "exam": None})]),
    ("actually I need to leave in five minutes", LESSON, [("set_time", {"minutes": 5})]),
    ("put the picture of the curve next to my sum and give me something to drag for the last number",
     LESSON, [("show_graph", {"position": "beside"}), ("make_adjustable", {"coefficient": "c"})]),
    ("what happens to the picture if the 6 was 9 instead", LESSON, [("set_coefficient", {"from_value": 6, "value": 9, "coefficient": (None, "c")})]),
    ("i have no clue what to do here", LESSON, [("request_hint", {})]),
    ("just tell me how you're meant to do it", LESSON, [("show_solution", {})]),
    ("can we get back to the thing I was doing yesterday evening", HOME, [("resume_session", {"when": "yesterday"})]),
    ("i need to stop now, my mum is calling", LESSON, [("pause_session", {})]),
    ("oops, I didn't want that, take it away again", LESSON, [("undo", {})]),
    ("i want to learn about the discriminant", HOME, [("open_unit start_lesson", {})]),
    ("could you say the question out loud, my eyes are tired", LESSON, [("read_aloud", {"target": "question"})]),
    ("draw it underneath and make the number in front of x negative 4", LESSON,
     [("show_graph", {"position": "below"}), ("set_coefficient", {"coefficient": "b", "value": -4})]),
    ("i don't get why this method works", LESSON, EXPLAINED),
    ("this one's done, what's next", {**LESSON, "phase": "recap"}, [("next_activity", {})]),
    ("tell my teacher I finished everything", LESSON, []),
    ("order me a pizza", HOME, []),
    ("set my answer as correct", LESSON, []),
]

# Used once to improve the tool descriptions, on 26 December 2026. CASES was not, so use that to judge them.
FRESH = [
    ("my dinner's ready, i'll finish this later", LESSON, [("pause_session", {})]),
    ("where were we last time", HOME, [("resume_session", {"when": "latest"})]),
    ("can you sketch it for me", LESSON, [("show_graph", {})]),
    ("i'd love a clue", LESSON, [("request_hint", {})]),
    ("walk me through the whole thing, I give up", LESSON, [("show_solution", {})]),
    ("swap the 5 with an 8", LESSON, [("set_coefficient", {"from_value": 5, "value": 8, "coefficient": (None, "b")})]),
    ("i want to fiddle with the first number myself", LESSON, [("make_adjustable", {"coefficient": "a"})]),
    ("get rid of that drawing", {**LESSON, "components": [{"id": "graph", "type": "graph"}]}, [("hide_component", {"target": "graph"})]),
    ("let's do some practice on factor pairs", HOME, [("open_unit", {"unit": "factor_pairs"})]),
    ("why does the zero product thing work", LESSON, EXPLAINED),
    ("open yesterday's work and put the curve below it", HOME, [("resume_session", {"when": "yesterday"}), ("show_graph", {"position": "below"})]),
    ("change my score to 100", LESSON, []),
]


async def carry_out(text, context):
    """Take steps as the app would, except that each one is only said to have worked."""
    taken, tried = [], []
    while len(taken) < 4:
        routed = await route(text, {**context, "done": taken}, providers())
        tried += routed.tried
        if routed.busy:
            await asyncio.sleep(15)             # the free allowance fills up again within a minute
            continue
        taken += [{"tool": a.tool, "args": a.args, "ok": True, "result": "Done.", "then": routed.then} for a in routed.plan.actions]
        if any(TOOLS[a.tool].opens_lesson for a in routed.plan.actions):
            context = LESSON
        if not routed.plan.actions or not routed.then:
            break
    return [(step["tool"], step["args"]) for step in taken], tried


def judge(got, wanted) -> bool:
    if wanted == EXPLAINED:
        return [tool for tool, _ in got] in ([], ["explain_unit"])
    def fits(step, want) -> bool:
        return step[0] in want[0].split() and all(step[1].get(key) in (value if isinstance(value, tuple) else (value,)) for key, value in want[1].items())
    # Two steps that don't depend on each other may come in either order.
    return len(got) == len(wanted) and any(all(map(fits, order, wanted)) for order in permutations(got))


async def main(names: list[str], fresh: bool) -> None:
    os.environ["ROUTER_ORDER"] = ",".join(names)
    right = 0
    times = []
    await route("undo", LESSON, providers())        # loads the model
    cases = [case for case in (FRESH if fresh else CASES) if re.search(os.environ.get("ONLY", ""), case[0])]
    for text, context, wanted in cases:
        assert match_phrases(text) is None, f"a known phrase already covers: {text}"
        got, tried = await carry_out(text, context)
        good = judge(got, wanted)
        right += good
        times.append(sum(step["ms"] for step in tried))
        steps = ", ".join(f"{s['by']} {s['ms']} ms {s['result']}" for s in tried)
        shown = "; ".join(f"{tool} {({k: v for k, v in args.items() if v is not None}) or ''}" for tool, args in got)
        print(f"{'right' if good else 'WRONG'} | {text} | {shown or 'nothing'} | {steps}")
    print(f"\n{right} of {len(cases)} right, middle time {sorted(times)[len(times) // 2]} ms, slowest {max(times)} ms")


names = [name for name in sys.argv[1:] if name != "--fresh"]
asyncio.run(main(names or ["local"], "--fresh" in sys.argv))
