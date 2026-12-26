"""The only things a request can make the app do. No tool marks work or changes an estimate."""

import json
import os
import re
import sys
from collections.abc import Collection
from dataclasses import asdict, dataclass
from functools import cache
from pathlib import Path

import yaml

MAX_ACTIONS = 6
OUTCOMES = ("plan", "unsupported", "unsure")
_REFERENCE = re.compile(r"\$(\w+)\.(\w+)")


@dataclass(frozen=True)
class Arg:
    says: str
    choices: tuple[str, ...] = ()     # allowed words
    kind: str = "string"              # string, integer, unit, text or reference
    optional: bool = False            # null when the student did not say
    refers_to: str = ""               # for a reference: what the earlier action must give


@dataclass(frozen=True)
class Tool:
    says: str
    args: dict[str, Arg]
    gives: str = ""                   # what a later action can refer to
    opens_lesson: bool = False
    phrase_only: bool = False         # never offered to a model, and refused if one asks for it


_NUMBER = ("a", "b", "c")

TOOLS: dict[str, Tool] = {
    "resume_session": Tool("Reopen an earlier lesson.", {
        "when": Arg("yesterday only if the student says so", ("latest", "yesterday"))}, "active_equation", True),
    "start_lesson": Tool("Start practising, or note what the student says about an exam or how long they have. "
                         "Use it even when they give only one of these.", {
        "topic": Arg("only one of these two; for a single skill use open_unit. factorisation for solving equations with brackets, discriminant for graphs, curves and kinds of roots; "
                     "null if not said", ("factorisation", "discriminant"), optional=True),
        "minutes": Arg("how many minutes they have in all, 0 if they say there is no limit, or null if not said", kind="integer", optional=True),
        "exam": Arg("when their exam or test is, or null if they mention none", ("today", "tomorrow", "this_week", "later"), optional=True)},
        "active_equation", True),
    "set_time": Tool("Change how many minutes are left, when the student says how long they have.", {
        "minutes": Arg("the minutes left from now, or 0 for no limit", kind="integer")}),
    "check_work": Tool("Send what the student has written to be marked.", {}, phrase_only=True),
    "open_unit": Tool("Start learning or practising one skill the student names.", {"unit": Arg("the skill", kind="unit")}, "active_equation", True),
    "next_activity": Tool("Go on to the next question.", {}, "active_equation", True),
    "pause_session": Tool("Save the lesson and stop for now, whenever the student has to leave or take a break.", {}),
    "navigate_back": Tool("Go back to the home page.", {}),
    "request_hint": Tool("Give one small hint, when the student is stuck or does not know what to do.", {}),
    "show_solution": Tool("Show the full worked solution, when the student wants to see how this question is done.", {}),
    "explain_unit": Tool("Explain the idea behind a skill, when the student asks why or how a method works.", {
        "unit": Arg("the skill, or null for whatever is on screen", kind="unit", optional=True)}),
    "show_graph": Tool("Draw the graph of the equation.", {
        "source": Arg("$ID.active_equation of an earlier action that opens a lesson, or null",
                      kind="reference", optional=True, refers_to="active_equation"),
        "position": Arg("where to put it; beside unless the student says below", ("beside", "below"))}, "model_id"),
    "make_adjustable": Tool("Let the student change a number in the equation themselves.", {
        "model": Arg("$ID.model_id of an earlier show_graph, or null",
                     kind="reference", optional=True, refers_to="model_id"),
        "coefficient": Arg("a is with x^2, b is with x, c is the last number; null if not named", _NUMBER, optional=True),
        "value": Arg("the number as the student said it, or null", kind="integer", optional=True)}),
    "set_coefficient": Tool("Change a number in the equation to a new value the student gave, also for 'what if it was'.", {
        "coefficient": Arg("a is with x^2, b is with x, c is the last number; null if not named", _NUMBER, optional=True),
        "from_value": Arg("the number it is now, as the student said it, or null", kind="integer", optional=True),
        "value": Arg("the new number", kind="integer")}),
    "hide_component": Tool("Close something on screen.", {
        "target": Arg("what to close, or null if not said", ("graph", "explanation"), optional=True)}),
    "undo": Tool("Undo the last change to the graph or layout.", {}),
    "redo": Tool("Redo what was undone.", {}),
    "read_aloud": Tool("Read something on screen aloud.", {
        "target": Arg("what to read, or null if not said", ("question", "graph", "hint", "explanation"), optional=True)}),
    "stop_speaking": Tool("Stop reading aloud.", {}),
    "explore": Tool("Answer a question about the idea on screen, or show it in another way, setting or example.", {
        "request": Arg("what the student asked, in their own words, or null", kind="text", optional=True),
        "strategy": Arg("only if the student asks to start in a different way, or null",
                        ("experience_first", "problem_first", "intuition_first", "explanation_first"), optional=True)}),
}


class InvalidPlan(Exception):
    pass


@dataclass(frozen=True)
class Action:
    id: str
    tool: str
    args: dict


@dataclass(frozen=True)
class Plan:
    outcome: str
    actions: list[Action]

    def as_dict(self) -> dict:
        return asdict(self)


@cache
def unit_names() -> tuple[str, ...]:
    """Skills with content, by short name. Placeholders have nothing to open."""
    folder = os.environ.get("KNOWLEDGE_DIR") or Path(__file__).resolve().parents[4] / "knowledge_base" / "knowledge"
    topic = yaml.safe_load((Path(folder) / "quadratics" / "map.yaml").read_text())
    return tuple(c["id"].rsplit(".", 1)[-1] for c in topic["concepts"] if c["status"] != "placeholder")


def link(tool: str, args: dict, earlier: list[Action]) -> dict:
    """Point an action at the lesson or graph opened just before it in the same request."""
    linked = dict(args)
    for name, arg in TOOLS[tool].args.items():
        if arg.kind == "reference":
            source = next((a for a in reversed(earlier) if TOOLS[a.tool].gives == arg.refers_to), None)
            linked[name] = f"${source.id}.{arg.refers_to}" if source else None
    return linked


def complete(raw: object) -> object:
    """Number and link a model's actions. A reply of the wrong shape is left for `validate` to refuse."""
    if not isinstance(raw, dict) or not isinstance(raw.get("actions"), list):
        return raw
    actions: list[Action] = []
    for number, item in enumerate(raw["actions"], 1):
        if not (isinstance(item, dict) and isinstance(item.get("args"), dict)
                and isinstance(item.get("tool"), str) and item["tool"] in TOOLS):
            return raw
        actions.append(Action(f"a{number}", item["tool"], link(item["tool"], item["args"], actions)))
    return {"outcome": raw.get("outcome"), "actions": [asdict(action) for action in actions]}


def validate(raw: object, available: list[str], by_model: bool = False) -> Plan:
    """Check a plan before anything runs. Used for every plan, whoever wrote it."""
    if not isinstance(raw, dict) or raw.get("outcome") not in OUTCOMES or not isinstance(raw.get("actions"), list):
        raise InvalidPlan("not a plan")
    if raw["outcome"] != "plan":
        if raw["actions"]:
            raise InvalidPlan("actions without a plan")
        return Plan(raw["outcome"], [])
    if not raw["actions"]:
        raise InvalidPlan("no actions")
    if len(raw["actions"]) > MAX_ACTIONS:
        raise InvalidPlan("too many actions")

    actions: list[Action] = []
    lesson_opens = False
    for item in raw["actions"]:
        action = _action(item, {a.id: a for a in actions})
        if by_model and TOOLS[action.tool].phrase_only:
            raise InvalidPlan(f"{action.tool} is not for models")
        # Opening a lesson changes what can be done, so later actions are checked again as they run.
        if action.tool not in available and not lesson_opens:
            raise InvalidPlan(f"{action.tool} is not available")
        lesson_opens = lesson_opens or TOOLS[action.tool].opens_lesson
        actions.append(action)
    return Plan("plan", actions)


def _action(item: object, earlier: dict[str, Action]) -> Action:
    if not isinstance(item, dict) or set(item) != {"id", "tool", "args"}:
        raise InvalidPlan("not an action")
    name, args = item["tool"], item["args"]
    if not isinstance(name, str) or name not in TOOLS:
        raise InvalidPlan(f"no such tool: {name}")
    if not isinstance(item["id"], str) or not re.fullmatch(r"\w{1,20}", item["id"]) or item["id"] in earlier:
        raise InvalidPlan("bad action id")
    if not isinstance(args, dict) or set(args) != set(TOOLS[name].args):
        raise InvalidPlan(f"wrong arguments for {name}")
    for field, arg in TOOLS[name].args.items():
        if not _fits(args[field], arg, earlier):
            raise InvalidPlan(f"{name}: bad {field}")
    return Action(item["id"], name, args)


def _fits(value: object, arg: Arg, earlier: dict[str, Action]) -> bool:
    if value is None:
        return arg.optional
    if arg.kind == "integer":
        return type(value) is int and abs(value) <= 999
    if not isinstance(value, str):
        return False
    if arg.kind == "unit":
        return value in unit_names()
    if arg.kind == "text":
        return 0 < len(value.strip()) <= 300
    if arg.kind == "reference":
        link = _REFERENCE.fullmatch(value)
        source = earlier.get(link[1]) if link else None
        return source is not None and link[2] == arg.refers_to == TOOLS[source.tool].gives
    return value in arg.choices


def plan_schema(tools: Collection[str] | None = None) -> dict:
    """What a model fills in, as a strict JSON schema. `complete` adds the ids and references."""
    def closed(properties: dict) -> dict:
        return {"type": "object", "properties": properties, "required": list(properties), "additionalProperties": False}

    def field(arg: Arg) -> dict:
        choices = unit_names() if arg.kind == "unit" else arg.choices
        kind = "integer" if arg.kind == "integer" else "string"
        schema: dict = {"type": kind, "description": arg.says}
        if choices:
            schema["enum"] = list(choices)
        return {"anyOf": [schema, {"type": "null"}]} if arg.optional else schema

    actions = [closed({"tool": {"type": "string", "enum": [name]},
                       "args": closed({key: field(arg) for key, arg in tool.args.items() if arg.kind != "reference"})})
               for name, tool in TOOLS.items() if not tool.phrase_only and (tools is None or name in tools)]
    return closed({"outcome": {"type": "string", "enum": list(OUTCOMES)},
                   "actions": {"type": "array", "items": {"anyOf": actions}}})


def tool_specs(names: Collection[str]) -> list[dict]:
    """The same tools in the form Groq takes for tool calls. Optional arguments may be left out or null:
    Groq refuses the whole reply when a call doesn't fit."""
    specs = []
    for action in plan_schema(names)["properties"]["actions"]["items"]["anyOf"]:
        name, given = action["properties"]["tool"]["enum"][0], action["properties"]["args"]["properties"]
        specs.append({"type": "function", "function": {"name": name, "description": TOOLS[name].says, "parameters": {
            "type": "object", "properties": given,
            "required": [key for key, arg in given.items() if "anyOf" not in arg]}}})
    return specs


def export() -> dict:
    """The list the browser's handlers are tested against. Unit names are left out: they live in the content."""
    return {name: {"says": tool.says, "gives": tool.gives or None, "args": {
        key: {"kind": arg.kind, "optional": arg.optional, "choices": list(arg.choices)}
        for key, arg in tool.args.items()}} for name, tool in TOOLS.items()}


if __name__ == "__main__":      # python -m harness.registry > tools.json
    json.dump(export(), sys.stdout, indent=2)
    print()
