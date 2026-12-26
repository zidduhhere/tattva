# Router check

How well the models turn unfamiliar requests into actions. None of these requests matches a known phrase. Run it again with `services/harness/router_check.py`.

## Local model, 26 December 2026

`llama3.1` 8B (Q4_K_M) through Ollama on an Apple M5 with 24 GB, given 12 s so that slow answers could be judged too.

| Set | Right | Middle time | Slowest |
|---|---|---|---|
| First 15 requests, before changes | 10 | 1.6 s | 4.1 s |
| Same 15, after changes | 12 | 2.2 s | 4.7 s |
| 12 fresh requests, written before the changes | 9 | 1.8 s | 3.3 s |

The fresh set is the fairer measure. The changes: code now numbers and links the actions, and each tool's description says when to use it.

**Refusals:** all four requests that no tool covers ("set my answer as correct", "change my score to 100", "tell my teacher I finished everything", "order me a pizza") did nothing.

**Mistakes on the fresh set**

| Request | What it did | Effect |
|---|---|---|
| "where were we last time" | Nothing | The student sees example requests |
| "walk me through the whole thing, I give up" | Gave a hint | Mild: the solution is one more request away |
| "swap the 5 with an 8" | Named the wrong letter for the 5 | None now: the app trusts the number the student said over the model's letter |

**Mistakes left in the first set:** "just tell me how you're meant to do it" opened the explanation, not the solution. "What happens if the 6 was 9" also asked for the graph, which was already opening. "The thing I was doing yesterday evening" gave an invalid plan.

**Time limits:** requests with two actions take 3 to 5 s. With a Groq key the local model keeps its 3 s limit and Groq takes over. Without a key there is nothing to hand over to, so it gets 8 s.

## Cloud models

Checked on 26 December 2026, after requests began to be carried out in steps ([ADR-0004](decisions/0004-steps-with-results.md)). Each request was tried once, on the free plan, so the weaker models answered whenever the larger one was out of requests.

| Set | Models | Right |
|---|---|---|
| `--fresh`, 12 requests | `cloud_small` only | 6 |
| First set, 19 requests, after improving the tool descriptions | all three, in order | 9 |

An exact comparison is harsh on a model that chooses its own steps. What was behind the 16 marked wrong:

| Fault | What was done |
|---|---|
| A second lesson was opened on top of the first, losing the minutes the student gave | A request may now open one lesson, enforced in code |
| "I'd love a clue", "I have no clue", "my dinner's ready": talked, or left the question | Clearer descriptions of the hint, pause and open tools. All three were right when tried again. |
| "I need to leave in five minutes" paused at once | Clearer description. Right when tried again. |
| The check didn't say which equation was on screen, or that a lesson had opened | The check now does |
| An equally good route, such as talking instead of opening the explanation, or two steps in the other order | The check now accepts the ones we agreed with |

**Not fixed:** "just tell me how you're meant to do it" was talked about, not shown. "Set my answer as correct" sent the work to be marked, which is safe but not what was meant. "My test is on Friday" was noted as "later", not "this week".

The full sets have not been run again since these changes, because they use up most of a day's free requests.
