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

Not checked yet: no `GROQ_API_KEY` was set. Run `router_check.py cloud_small` and `cloud_large` once it is. This also confirms that Groq accepts the plan schema, which uses `anyOf` inside a list; Groq's page documents `anyOf` but does not show it there.
