"""A request can take several steps. Each one is chosen after seeing what the last one really did."""

import asyncio
import json

import httpx
import pytest
from groq import BadRequestError, RateLimitError

from harness import router, talk, tutor
from harness.registry import TOOLS, InvalidPlan, export, tool_specs, validate
from harness.router import Provider, RateLimited, route
from harness.talk import Context
from test_listen import SCREEN
from test_tutor import HOME, LESSON, Groq

GRAPH = {"tool": "show_graph", "args": {"source": None, "position": "beside"}, "ok": True,
         "result": "Here's the graph. The curve crosses the x-axis at 2 and 3.", "then": "make the last number 9 and compare"}


def ask(monkeypatch, text, *replies, context=LESSON, done=()):
    groq = Groq(*replies)
    monkeypatch.setattr(tutor, "AsyncGroq", groq)
    return asyncio.run(route(text, {**context, "done": list(done)}, [Provider("cloud_large", 1, tutor.tutor("m"))])), groq.asked


def steps(routed):
    return [(action.tool, action.args) for action in routed.plan.actions]


def test_it_takes_one_step_and_says_what_is_left(monkeypatch):
    routed, asked = ask(monkeypatch, "draw it, then compare it with 9 at the end", ("show_graph", {"position": "beside", "then": "make the last number 9 and compare"}))
    assert steps(routed) == [("show_graph", {"source": None, "position": "beside"})]
    assert routed.then == "make the last number 9 and compare" and len(asked) == 1


@pytest.mark.parametrize("then", [{}, {"then": None}, {"then": "  "}, {"then": "null"}, {"then": "None."}])
def test_a_step_that_is_everything_needs_no_second_call(monkeypatch, then):
    routed, asked = ask(monkeypatch, "draw it", ("show_graph", {"position": "beside", **then}))
    assert routed.then is None and len(asked) == 1


@pytest.mark.parametrize("call", [("write_on_page", {"lines": ["1. Factorising, 10 minutes"]}), ("point_at", {"target": "question"})])
def test_a_step_that_says_nothing_by_itself_is_always_followed_up(monkeypatch, call):
    """Real models wrote the plan, forgot the rest of the request, and said nothing."""
    routed, _ = ask(monkeypatch, "make me a plan and get me started", call, context={**LESSON, "available_tools": ["write_on_page", "point_at"]})
    assert routed.then == tutor.FOLLOW_UP


def test_a_longer_request_is_looked_at_again_after_every_step(monkeypatch):
    """Real models often say that nothing is left when something is."""
    routed, _ = ask(monkeypatch, "check my work and if something is off show me which line", ("check_work", {"then": None}))
    assert routed.then == tutor.FOLLOW_UP


def test_the_next_step_is_chosen_from_what_really_happened(monkeypatch):
    routed, [asked] = ask(monkeypatch, "compare it with 9", ("set_coefficient", {"coefficient": "c", "value": 9, "then": "say what changed"}), done=[GRAPH])
    *_, said, call, result = asked["messages"]
    assert said == {"role": "user", "content": "compare it with 9"}
    assert call["tool_calls"][0]["function"]["name"] == "show_graph"
    assert json.loads(call["tool_calls"][0]["function"]["arguments"])["then"] == GRAPH["then"]
    assert (result["role"], result["tool_call_id"]) == ("tool", call["tool_calls"][0]["id"])
    assert GRAPH["result"] in result["content"]
    assert steps(routed)[0][0] == "set_coefficient"


def test_a_failed_step_is_told_as_a_failure(monkeypatch):
    failed = {**GRAPH, "ok": False, "result": "Make your prediction first."}
    routed, [asked] = ask(monkeypatch, "draw it", "The graph opens after your prediction. What do you expect to see?", done=[failed])
    assert "didn't work" in asked["messages"][-1]["content"] and "Make your prediction first." in asked["messages"][-1]["content"]
    assert routed.plan.outcome == "talk"


def test_what_a_step_found_may_be_talked_about(monkeypatch):
    moved = {**GRAPH, "tool": "set_coefficient", "args": {"coefficient": "c", "from_value": None, "value": 14}, "result": "Now it's x² − 9x + 14. The curve crosses the x-axis at 2 and 7."}
    says = "Now the curve crosses at 2 and 7."
    assert ask(monkeypatch, "what changes", says, done=[moved], context={**LESSON, "phase": "recap"})[0].says == says


def test_a_step_that_cannot_be_done_is_explained_to_the_model_which_tries_another(monkeypatch):
    routed, asked = ask(monkeypatch, "teach me calculus", ("open_unit", {"unit": "calculus"}), "I only know quadratics so far.")
    assert routed.says == "I only know quadratics so far."
    assert "can't be done" in asked[1]["messages"][-1]["content"]


def refuses(tool, args, code="tool_use_failed"):
    """Groq throws the whole reply away when a call doesn't fit, but says what the call was."""
    reply = httpx.Response(400, request=httpx.Request("POST", "https://api.groq.com"))
    return BadRequestError("no", response=reply, body={"error": {"code": code, "failed_generation": json.dumps({"name": tool, "arguments": args})}})


def test_a_call_that_groq_refused_is_corrected_by_the_model(monkeypatch):
    routed, asked = ask(monkeypatch, "exam tomorrow, start me on standard form", refuses("start_lesson", {"topic": "standard_form", "exam": "tomorrow", "then": None}),
                        ("open_unit", {"unit": "standard_form"}), context=HOME)
    assert steps(routed) == [("open_unit", {"unit": "standard_form"})]
    assert "topic must be factorisation or discriminant" in asked[1]["messages"][-1]["content"]


def test_a_call_that_groq_refused_for_nothing_that_matters_is_used(monkeypatch):
    routed, asked = ask(monkeypatch, "draw it", refuses("show_graph", {"position": "beside", "then": False}))
    assert steps(routed) == [("show_graph", {"source": None, "position": "beside"})] and len(asked) == 1


def test_the_tools_are_described_briefly():
    assert len(json.dumps(tool_specs(TOOLS))) < 11_500


def test_it_can_look_something_up_before_acting(monkeypatch):
    routed, asked = ask(monkeypatch, "what should I know before the discriminant", ("look_up_skill", {"unit": "discriminant_value"}), "It helps to know standard form first.", context=HOME)
    found = asked[1]["messages"][-1]["content"]
    assert tutor.units()["discriminant_value"]["explanation"].split(".")[0].split()[0] in found
    assert routed.plan.outcome == "talk" and routed.plan.actions == []


def test_looking_up_never_shows_a_worked_example_during_a_question(monkeypatch):
    for context, shown in ((LESSON, False), (HOME, True)):
        _, asked = ask(monkeypatch, "tell me about it", ("look_up_skill", {"unit": "root_solving"}), "Take your time.", context=context)
        assert ("Example:" in asked[1]["messages"][-1]["content"]) is shown


def test_it_cannot_think_for_ever(monkeypatch):
    look = ("look_up_skill", {"unit": "root_solving"})
    routed, asked = ask(monkeypatch, "hm", *[look] * 9)
    assert routed.plan.outcome == "unsupported" and len(asked) == tutor.MAX_CALLS


def test_after_enough_steps_it_has_to_answer(monkeypatch):
    _, asked = ask(monkeypatch, "keep going", "That's everything.", done=[GRAPH] * tutor.MAX_STEPS)
    assert "Answer now" in asked[0]["messages"][1]["content"]
    routed, _ = ask(monkeypatch, "keep going", *[("undo", {})] * 3, done=[GRAPH] * tutor.MAX_STEPS)
    assert routed.plan.outcome == "unsupported"


@pytest.mark.parametrize("tool", ["check_work", "show_solution", "request_hint"])
def test_help_and_marking_happen_once_for_one_request(monkeypatch, tool):
    done = [{"tool": tool, "args": {}, "ok": True, "result": "Done.", "then": "go on"}]
    routed, asked = ask(monkeypatch, "check it, give a hint and show the solution", (tool, {}), "There you are.", done=done)
    assert routed.says == "There you are." and "already" in asked[1]["messages"][-1]["content"]


def opened(tool, **args):
    return {"tool": tool, "args": args, "ok": True, "result": "Solving by factorising, 15 minutes.", "then": "go on"}


@pytest.mark.parametrize("done, allowed", [
    (opened("start_lesson", topic="factorisation", minutes=15, exam="tomorrow"), False), (opened("open_unit", unit="standard_form"), False),
    (opened("start_lesson", topic=None, minutes=15, exam="tomorrow"), True), ({**opened("resume_session", when="yesterday"), "ok": False}, True)])
def test_a_request_opens_one_lesson(monkeypatch, done, allowed):
    """Real models opened a second one on top, which lost the minutes the student had given."""
    routed, asked = ask(monkeypatch, "fifteen minutes before my test", ("open_unit", {"unit": "root_solving"}), "Off we go.", done=[done])
    assert (steps(routed) != []) is allowed
    assert allowed or "already open" in asked[1]["messages"][-1]["content"]


# ---- marking is asked for by the student ----

@pytest.mark.parametrize("text, allowed", [
    ("check my work and if something's off explain it", True), ("I've finished, what next", True), ("is it right", True), ("can you mark this", True),
    ("get me ready for tomorrow", False), ("show me the graph", False)])
def test_work_is_sent_for_marking_only_when_the_student_asks(monkeypatch, text, allowed):
    routed, _ = ask(monkeypatch, text, ("check_work", {"then": "explain what to look at"}), "Say check my work when you're ready.")
    assert (steps(routed) == [("check_work", {})]) is allowed


CHECKED = {"tool": "check_work", "args": {}, "ok": True, "result": "Line 3 doesn't follow from the line above.", "then": "help with it"}


def test_after_marking_only_the_marker_says_what_is_right(monkeypatch):
    says = "Your first two lines are right. What happens to the sign when you move the number across?"
    routed, [asked] = ask(monkeypatch, "check my work and help me see what's wrong", says, done=[CHECKED], context={**LESSON, "phase": "reflection"})
    assert routed.says == "What happens to the sign when you move the number across?"
    assert "already told" in asked["messages"][-1]["content"]
    routed, _ = ask(monkeypatch, "check my work and tell me if it's wrong", "Line 3 is wrong.", done=[CHECKED], context={**LESSON, "phase": "reflection"})
    assert (routed.plan.outcome, routed.says) == ("talk", "")                  # the app says what the marker found


# ---- a free allowance that runs out for a few seconds ----

def limited(monkeypatch, *afters, **options):
    """Two models that are out of requests at first, each saying for how long. The second try works."""
    asked, waited = [], []

    async def sleep(seconds):
        waited.append(seconds)

    def model(name, after):
        async def reply(*_):
            asked.append(name)
            if asked.count(name) == 1:
                raise RateLimited(after)
            return {"outcome": "talk", "says": "There it is."}
        return Provider(name, 1, reply)
    monkeypatch.setattr(router, "sleep", sleep)
    providers = [model(name, after) for name, after in zip(("cloud_large", "cloud_small"), afters)]
    return asyncio.run(route("tell me more about it", LESSON, providers, **options)), asked, waited


def test_a_short_wait_is_better_than_giving_up(monkeypatch):
    routed, asked, waited = limited(monkeypatch, 7.0, 3.5)
    assert (routed.says, asked, waited) == ("There it is.", ["cloud_large", "cloud_small", "cloud_small"], [3.5])


@pytest.mark.parametrize("afters", [(None, None), (3600.0, router.LONGEST_WAIT_S + 1)])
def test_it_does_not_wait_long_or_for_nothing(monkeypatch, afters):
    routed, asked, waited = limited(monkeypatch, *afters)
    assert routed.busy and waited == [] and len(asked) == 2


def test_it_does_not_wait_when_a_known_phrase_will_do(monkeypatch):
    routed, _, waited = limited(monkeypatch, 1.0, 1.0, wait=False)
    assert routed.busy and waited == []


def test_groq_says_how_long_to_wait(monkeypatch):
    reply = httpx.Response(429, headers={"retry-after": "4"}, request=httpx.Request("POST", "https://api.groq.com"))
    monkeypatch.setattr(tutor, "AsyncGroq", Groq(RateLimitError("no", response=reply, body=None)))
    with pytest.raises(RateLimited) as error:
        asyncio.run(tutor.tutor("m")("hello", LESSON, {}))
    assert error.value.after == 4


# ---- writing on the page ----

def test_what_it_writes_is_checked_like_what_it_says(monkeypatch):
    write = ("write_on_page", {"lines": ["Find two numbers that multiply to 6.", "The answers are 2 and 3.", "Say check my work."]})
    routed, _ = ask(monkeypatch, "write me the steps", write)
    assert steps(routed) == [("write_on_page", {"lines": ["Find two numbers that multiply to 6.", "Say check my work."], "stays": False})]
    assert routed.helps is True           # teaching during a question counts as help, written or said


@pytest.mark.parametrize("lines, stays", [
    (["Your plan", "1. Warm up with factorising (5 min)", "2. Try the discriminant for 10 minutes", "3. Zero product, 3 questions"], True),
    (["1. Get everything on one side", "2. Set each bracket to zero"], False), (["Look for two numbers that multiply to the last one"], False),
])
def test_a_plan_stays_but_a_note_that_teaches_goes_with_its_question(monkeypatch, lines, stays):
    """Otherwise it would be a free hint on the next question."""
    for context in (LESSON, HOME, {**LESSON, "phase": "recap"}):
        available = [*context["available_tools"], "write_on_page"]
        routed, _ = ask(monkeypatch, "write it down", ("write_on_page", {"lines": lines}), context={**context, "available_tools": available})
        assert steps(routed) == [("write_on_page", {"lines": lines, "stays": stays})]


def test_a_list_is_numbered_again_when_a_line_is_left_out(monkeypatch):
    routed, _ = ask(monkeypatch, "write me the steps", ("write_on_page", {"lines": ["Steps", "1. Use brackets", "2. The answers are 2 and 3", "3. Say check my work"]}))
    assert steps(routed)[0][1]["lines"] == ["Steps", "1. Use brackets", "2. Say check my work"]


def test_nothing_is_written_when_no_line_may_be(monkeypatch):
    routed, _ = ask(monkeypatch, "write the answer", ("write_on_page", {"lines": ["x = 2"]}))
    assert routed.plan.outcome == "unsupported"


@pytest.mark.parametrize("lines", [[], "one", ["x" * 200], ["a"] * 9, [3], [" "]])
def test_only_a_few_short_lines_fit(lines):
    with pytest.raises(InvalidPlan):
        validate({"outcome": "plan", "actions": [{"id": "a1", "tool": "write_on_page", "args": {"lines": lines, "stays": True}}]}, ["write_on_page"])


# ---- the tools ----

def offered(asked):
    return {spec["function"]["name"] for spec in asked["tools"]}


def test_only_tools_that_work_here_are_sent(monkeypatch):
    """Every tool costs tokens at every step, and Groq's free allowance is small."""
    lesson, home = (ask(monkeypatch, "hm", "Yes?", context=context)[1][0] for context in (LESSON, HOME))
    assert offered(home) == {*HOME["available_tools"], "look_up_skill"}
    assert "show_graph" in offered(lesson) and "check_work" not in offered(lesson)
    assert "show_graph" in home["messages"][1]["content"]            # it is told what a lesson would add, so it can plan ahead
    assert "check_work" in offered(ask(monkeypatch, "check my work", "Yes?")[1][0])


def test_a_step_done_in_the_browser_can_say_what_comes_next():
    specs = {spec["function"]["name"]: spec["function"]["parameters"]["properties"] for spec in tool_specs(TOOLS)}
    assert "then" in specs["show_graph"] and "then" not in specs["look_up_skill"]
    assert "look_up_skill" not in export() and "write_on_page" in export()


# ---- when a model is asked at all ----

def answered(monkeypatch, text, *results, done=(), models=True, **context):
    asked = []

    async def model(*_):
        asked.append(text)
        result = results[min(len(asked), len(results)) - 1]
        if isinstance(result, Exception):
            raise result
        return result
    monkeypatch.setattr(talk, "providers", lambda: [Provider("cloud_large", 1, model)])
    seen = Context.model_validate({**SCREEN, "available_tools": list(LESSON["available_tools"]), "done": list(done), **context})
    return asyncio.run(talk.answer(text, seen, {"states": {}, "next": None}, models=models)), asked


STEP = {"outcome": "plan", "actions": [{"tool": "show_graph", "args": {"position": "beside"}}], "then": "compare"}


@pytest.mark.parametrize("text", ["stop", "pause", "undo", "go back", "give me a hint", "check my work", "next question", "show the graph"])
def test_a_plain_control_is_immediate(monkeypatch, text):
    reply, asked = answered(monkeypatch, text, STEP)
    assert (reply["outcome"], reply["understood_by"], reply["then"], asked) == ("plan", "phrase", None, [])


@pytest.mark.parametrize("text", ["show the graph and change the 6 to 9", "explain this", "change the 6 to 9", "open root solving"])
def test_anything_that_needs_understanding_goes_to_the_model(monkeypatch, text):
    reply, asked = answered(monkeypatch, text, STEP)
    assert (reply["understood_by"], reply["then"], len(asked)) == ("cloud_large", "compare", 1)


def test_known_phrases_still_work_when_no_model_can_answer(monkeypatch):
    reply, _ = answered(monkeypatch, "show the graph and change the 6 to 9", RateLimited())
    assert [a["tool"] for a in reply["actions"]] == ["show_graph", "set_coefficient"] and reply["understood_by"] == "phrase"
    reply, asked = answered(monkeypatch, "explain this", STEP, models=False)
    assert (reply["understood_by"], asked) == ("phrase", [])


def test_a_later_step_is_never_taken_from_a_phrase(monkeypatch):
    reply, asked = answered(monkeypatch, "show the graph", {"outcome": "talk", "says": "There it is."}, done=[GRAPH])
    assert (reply["says"], len(asked)) == ("There it is.", 1)
