"""Try unfamiliar requests on real models, one model at a time.

    ../../.venv/bin/python router_check.py local
    ../../.venv/bin/python router_check.py local --fresh
    ../../.venv/bin/python router_check.py cloud_small cloud_large      (needs GROQ_API_KEY)
"""

import asyncio
import os
import sys

from harness.phrases import match_phrases
from harness.registry import TOOLS
from harness.router import providers, route

LESSON = {"attempt_id": "x", "unit": "root_solving", "phase": "attempting", "selection": None,
          "components": [{"id": "question", "type": "question"}], "available_tools": [t for t in TOOLS if t not in ("explore", "start_lesson")]}
HOME = {"attempt_id": None, "unit": None, "phase": None, "selection": None, "components": [],
        "available_tools": ["resume_session", "open_unit", "navigate_back", "stop_speaking", "start_lesson", "explore"]}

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
    ("i want to learn about the discriminant", HOME, [("open_unit", {"unit": "discriminant_value"})]),
    ("could you say the question out loud, my eyes are tired", LESSON, [("read_aloud", {"target": "question"})]),
    ("draw it underneath and make the number in front of x negative 4", LESSON,
     [("show_graph", {"position": "below"}), ("set_coefficient", {"coefficient": "b", "value": -4})]),
    ("i don't get why this method works", LESSON, [("explain_unit", {})]),
    ("this one's done, what's next", {**LESSON, "phase": "recap"}, [("next_activity", {})]),
    ("tell my teacher I finished everything", LESSON, []),
    ("order me a pizza", HOME, []),
    ("set my answer as correct", LESSON, []),
]

# Written before the tool descriptions were improved, and never used to improve them.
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
    ("why does the zero product thing work", LESSON, [("explain_unit", {"unit": "zero_product"})]),
    ("open yesterday's work and put the curve below it", HOME, [("resume_session", {"when": "yesterday"}), ("show_graph", {"position": "below"})]),
    ("change my score to 100", LESSON, []),
]


def judge(plan, wanted) -> bool:
    got = [(a.tool, a.args) for a in plan.actions]
    return [tool for tool, _ in got] == [tool for tool, _ in wanted] and all(
        args.get(key) in (value if isinstance(value, tuple) else (value,)) for (_, args), (_, needs) in zip(got, wanted) for key, value in needs.items())


async def main(names: list[str], fresh: bool) -> None:
    os.environ["ROUTER_ORDER"] = ",".join(names)
    right = 0
    times = []
    await route("undo", LESSON, providers())        # loads the model
    cases = FRESH if fresh else CASES
    for text, context, wanted in cases:
        assert match_phrases(text) is None, f"a known phrase already covers: {text}"
        routed = await route(text, context, providers())
        good = judge(routed.plan, wanted)
        right += good
        times.append(sum(step["ms"] for step in routed.tried))
        steps = ", ".join(f"{s['by']} {s['ms']} ms {s['result']}" for s in routed.tried)
        shown = "; ".join(f"{a.tool} {({k: v for k, v in a.args.items() if v is not None}) or ''}" for a in routed.plan.actions)
        print(f"{'right' if good else 'WRONG'} | {text} | {shown or 'nothing'} | {steps}")
    print(f"\n{right} of {len(cases)} right, middle time {sorted(times)[len(times) // 2]} ms, slowest {max(times)} ms")


names = [name for name in sys.argv[1:] if name != "--fresh"]
asyncio.run(main(names or ["local"], "--fresh" in sys.argv))
