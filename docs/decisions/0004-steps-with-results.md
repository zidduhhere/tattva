# ADR-0004: Work in steps, and look at the result of each one

**Status:** Accepted
**Date:** 26 December 2026
**Deciders:** the project owner asked for chained tool calls and a model that can do advanced tasks, because the system felt "like a big if else loop". The design below was chosen while building it.
**Replaces:** in [ADR-0002](0002-one-call-conversation.md), "a known phrase is tried first" and planning every action in one go

## Context

The feeling was right, for two reasons in the code:

- **Fixed phrases came first.** A request was compared with a list of patterns, and the model only saw what matched none of them.
- **The model never saw what happened.** Each tool call was answered with the word "Done". The number of steps came from counting words like "and" in the request. If something failed, the model didn't know.

So "make me a plan and get me started" couldn't work, however good the model was.

## Decision

```mermaid
sequenceDiagram
    participant S as Student
    participant B as Browser
    participant H as Harness
    participant M as Model on Groq
    S->>H: "Show the graph, make the last number 9, what happens to the roots?"
    H->>M: the request, what is on screen, the tools that work here
    M->>B: change the last number to 9
    B->>H: done: "Now it's x² − 5x + 9 = 0. The curve does not meet the x-axis."
    H->>M: the same, with that result and the new screen
    M->>B: show the graph
    B->>H: done: "Here's the graph."
    H->>M: the same again
    M->>S: "The curve never touches the x-axis, so there are no real roots."
```

- **One step at a time.** The browser carries out a step and sends back what really happened, including failures. The model then chooses the next step or answers. The harness keeps nothing between steps.
- **The model decides.** Only plain controls, such as "pause", "undo", "next" and "show the graph", skip it. They mean one thing, and some must not wait. The longer phrase list is used only when no model can answer.
- **New tools.** `write_on_page` writes a plan or steps on the page. `point_at` circles the question, a marked line, the roots or the turning point. `look_up_skill` reads the notes on a skill, inside the harness.
- **Marking on request.** The model may send work to be marked, but only when the student's words ask for it. The marker still decides, and its words are always the ones the student gets.

### When it stops

- The model answers, or says that a short request is finished.
- A request of more than eight words is always looked at again after a step, because real models often said nothing was left when something was.
- After six steps the model must answer.
- A request opens at most one lesson, and asks for marking, a hint or the solution at most once.
- A new request ends the one before it. "Pause", "stop" and "go home" don't even wait for the action in progress.

### Rules that did not change

- Every step and every sentence is checked in code, and so is every line written on the page.
- Teaching during an open question counts as help, spoken or written.
- A plan stays on the page. A note that teaches goes away with its question, or it would be a free hint on the next one.
- The model is told whether the student has written any working, but not what it says. That is still shared only as in [ADR-0003](0003-voice-and-page.md).

### Options considered

| Option | Why or why not |
|---|---|
| **The loop runs through the browser** | Results are real, because the browser does the work. Voice and typing use the same loop. |
| The whole loop runs in the harness | It would have to guess what the browser did, which was the fault being fixed |
| Plan every step first, then run them | One call, but it can't react to a result or a failure |
| An agent framework | The loop is small, and Tattva's checks would still have to go round every step |

## Result

Typed into the real app, with real models:

| Request | Steps | Seconds |
|---|---|---|
| "I have an exam tomorrow and only 20 minutes, make me a plan and get me started" | wrote a plan, opened the first skill, introduced it | 1.9 |
| "show me the graph, make the last number 9 and tell me what happens to the roots" | changed the number, drew the graph, explained it | 2.1 |
| "check my work, and if something's off show me which line and help me see why" | had it marked, then asked about the line at fault | 0.7 |
| "find what I'm weakest at and teach me that" | opened the next skill, introduced it | 1.3 |

These are single runs. The models don't choose the same steps every time.

## Consequences

- Each step is a request to Groq of about 2,500 tokens at most. The free plan gives each model 8,000 tokens a minute, so about three steps. Three models are now tried in turn, and the harness waits up to 8 s when all are used up.
- Several long requests in one minute can still use up everything. Tattva then says what it has done and asks the student to try again in a minute.
- Only the tools that work on the current screen are sent, because Groq reused none of the repeated text when we measured it.
- When Groq refuses a tool call that doesn't fit, the model is shown its mistake and tries again. That costs one more request.

## Revisit when

- the Groq account has higher limits, so that every step can use the largest model
- students' real requests show which tools are missing
