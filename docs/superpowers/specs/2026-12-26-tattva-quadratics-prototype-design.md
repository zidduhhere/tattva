# Tattva quadratics prototype: design

26 December 2026 · Status: approved 26 December 2026, including the Content Composer, draggable curve and review R01 · Builds on the V1.3 specification and the V1.5 changes

## Intent

A working demo of Tattva on one topic, quadratics, for a hackathon submission on 2-3 January 2027. A judge should see four things:

1. Tattva finds the exact line where a student's working goes wrong.
2. A student can stop, come back, and carry on by asking for it out loud.
3. The equation, graph and controls respond to what the student asks for.
4. A student can ask "why?" or "explain it with cricket" and get a new, checked, interactive explanation.

**Goals**
- Arjun's session (V1.3 §12) works from start to finish on the real system.
- All nine quadratics units can be opened and practised.
- One concept, nature of roots, can be explored through generated explanations and scenes from four starting points.
- V1.5's first-release list works: resume by voice, linked equation and graph, changing a coefficient, one clarifying question, undo. A draggable curve takes the place of V1.5's slider.

**Not included:** forecasts (digital twin), model-written questions that count as evidence, generated lessons for the other eight units, dictating maths by voice, handwriting, wake word, accounts and login, other topics, offline speech recognition.

**It has failed if:** it tells a student that correct working is wrong, a model decides a mark, a generated scene shows wrong mathematics, the demo only works when the internet is perfect, or seeded data is presented as a real student's.

## Constraints

- One builder, one week. The demo runs on one laptop (M5, 24 GB) and is recorded as a video. **Assumption:** no public link is required.
- Teaching content is read from `../knowledge_base` and never copied or edited here. It is still draft.
- Only fictional learners. No real child's name, voice or work is used.

## Approaches

| Option | Trade-off |
|---|---|
| **A. Browser app + Python services (chosen)** | Reuses `kcaa_math.py`, and suits a local model and saved sessions. More than one part to run. |
| B. Everything in the browser | One part to run, but the maths code must be rewritten and each visitor downloads a model. |
| C. Everything in Python | One language, but every drag of the curve would go through the server. |

**Decided by the project owner:** option A; separate Python services, each in Docker; the inference router inside the harness; a separate Content Composer service that shares that router; Groq for cloud models; Llama as the local model; Manim suggested for maths visuals.

## Services

```mermaid
flowchart TD
    subgraph Browser
        UI[Workspace] --> OR[Execution orchestrator]
        OR --> ST[Workspace state] --> UI
    end
    subgraph Docker
        W[web: serves the app, forwards requests]
        H[harness: transcription, resolver, tool registry, inference router]
        C[composer: builds and checks learning segments]
        L[learning: sessions, evidence, estimates, activity choice, parent card]
        M[marker: checks working and answers]
        DB[(SQLite)]
    end
    KB[(knowledge_base, read-only)]
    UI -->|voice or typed command| W --> H
    H -->|checked plan| OR
    OR -->|session actions| W
    W --> L --> DB
    L -->|submission| M
    KB --> L
    KB --> M
    KB -->|unit names| H
    KB -->|principles and starting points| C
    W -->|question while exploring| C
    C -->|needs a model| H
    H --> O[Ollama on the laptop: Llama 3.1]
    H --> G[Groq: Whisper, gpt-oss-20b, gpt-oss-120b]
```

| Service | Does | Must not |
|---|---|---|
| `web` | Serves the React app and forwards `/api/*`. The only port open on the laptop. | Hold keys |
| `harness` | Turns speech or text into a checked plan | Touch learner data, or run actions itself |
| `learning` | The only writer of sessions, evidence and learner estimates | Offer any way to set an estimate directly |
| `marker` | Marks one submission. Stores nothing. | Call a model |
| `composer` | Builds a checked learning segment. Keeps only a cache of checked segments, with no learner data. | Hold keys, mark work, write evidence, or show an unchecked segment |

**Changed on 26 December 2026:** the parts below about push-to-talk, Whisper and asking Llama first are replaced by [ADR-0001](../../decisions/0001-live-voice.md) and [ADR-0002](../../decisions/0002-one-call-conversation.md). [ADR-0003](../../decisions/0003-voice-and-page.md) adds a natural voice, talking over Tattva, and the page as a second input.

**Ollama runs directly on the laptop, not in Docker**, because Docker on a Mac cannot use the graphics chip and the model would be slow. The harness container reaches it at `host.docker.internal:11434`.

`learning` stays one service because sessions, evidence and estimates must be saved together. Inside it, each is a separate module.

## Harness

### From request to action

1. **Listen.** Push-to-talk records audio. The harness prepares it (see below), then Groq `whisper-large-v3-turbo` transcribes it, with maths words supplied as context. The transcript is shown. Typed commands skip this step.
2. **Match known phrases.** The request is split at commas, "and" and "then". If every part matches a known phrase, no model is used.
3. **Otherwise, route.** The whole request goes to the inference router.
4. **Check.** Each action must be in the tool registry, allowed in the current state, and have valid arguments. The browser then checks for one clear target just before running each action, because the equation may not be known until a lesson has reopened.
5. **Run.** The browser's orchestrator runs actions in order, filling references such as "the graph just opened". Buttons and dragging use this same orchestrator and skip steps 1 to 4.
6. **Report.** Success is announced only after an action succeeds. If one fails, actions depending on it are skipped and the student is told what did not happen.

### Preparing the audio

```mermaid
flowchart LR
    R[Recording from the browser] --> D[Decode: 16 kHz mono]
    D --> V[Find speech: VAD marks speech]
    V -->|speech found| C[Chunk: 1.5 s overlap]
    V -->|no speech| N[Ask the student to try again]
    C --> T[Transcribe with Whisper]
    T --> J[Join and remove repeated words]
    J --> P[Match known phrases]
```

| Step | What happens |
|---|---|
| Decode | `ffmpeg` in the harness container converts the browser's recording to 16 kHz mono. Unreadable audio gets a "try again or type it" message. |
| Find speech | Silero VAD (voice activity detection), running locally, marks where speech starts and ends. Silence at both ends is trimmed with a 0.2 s margin. Pauses inside the request are kept. |
| Chunk | Speech up to 28 s is sent as one chunk. Longer speech is split at a pause where possible, with 1.5 s of overlap so no word is cut in half. |
| Join | Overlapping chunks repeat some words, so word timestamps are used to drop the repeats. |

- **Silence is never sent to Groq.** This saves the request allowance and avoids Whisper inventing words from silence.
- **Most commands are one chunk.** Each chunk is a separate Groq request, and requests under 10 s are billed as 10 s, so splitting short commands would cost more and gain nothing.
- Recording stops at 60 s. Audio stays in memory and is discarded after transcription.
- The 28 s, 1.5 s, 0.2 s and 60 s values are settings.

### Inference router

| Order | Model | Time limit | Moves on when |
|---|---|---|---|
| 1 | Llama 3.1 through Ollama | 3 s | Slow, unavailable, invalid plan, or answers "unsure" |
| 2 | Groq `openai/gpt-oss-20b` | 3 s | Same, or rate limited |
| 3 | Groq `openai/gpt-oss-120b` | 6 s | Give up and offer the available commands |

- Every model fills the same plan format. On Groq this uses strict structured outputs, not native tool calling: Groq does not allow the two together, and lists both gpt-oss models as not supporting parallel tool calls. A plan with several linked actions fits one structured reply.
- Llama is not used on Groq because its docs list `llama-3.1-8b-instant` and `llama-3.3-70b-versatile` as shut down on 16 August 2026 for free and developer accounts.
- Groq's published base limits are 10 requests a minute and 100 a day per model. Matching known phrases first protects that allowance during rehearsals.
- A command uses at most three model calls, within 12 s in total.
- Model names, order and time limits are settings. The Llama model is loaded at startup so the first request is not slow.
- The router cannot detect a plan that is valid but not what the student meant. Undo covers that case.

A small strip under the command bar shows how each request was understood (known phrase, local, cloud small, cloud large) and how long it took, so judges can see the architecture working.

### Plan format

```json
{
  "outcome": "plan",
  "actions": [
    {"id": "a1", "tool": "resume_session", "args": {"when": "yesterday"}},
    {"id": "a2", "tool": "show_graph", "args": {"source": "$a1.active_equation", "position": "beside"}},
    {"id": "a3", "tool": "make_adjustable", "args": {"model": "$a2.model_id", "coefficient": null, "value": 6}}
  ]
}
```

`outcome` is `plan`, `clarify` or `unsupported`. A clarification carries two or more labelled choices, each with its finished action, so choosing one needs no second model call. Question wording comes from code.

**Choosing the target:** what the student named, then what is selected, then the only recent match. Otherwise ask. "The six" matches a coefficient by its digits, so it also finds −6. If two coefficients match, ask.

**Late answers:** a request carries the current attempt and target IDs. If either has changed when the plan arrives, the plan is dropped and the student is told.

### Tools in the first release

| Group | Tools |
|---|---|
| Navigation | `resume_session`, `open_unit`, `next_activity`, `pause_session`, `navigate_back` |
| Help | `request_hint`, `show_solution`, `explain_unit` |
| Workspace | `show_graph`, `make_adjustable`, `set_coefficient`, `hide_component`, `undo`, `redo` |
| Speech | `read_aloud`, `stop_speaking` |
| Exploring | `explore` (nature of roots only) |

There is no tool to submit work, mark work or change an estimate. Speech output uses the browser's built-in voice. Pressing the talk button or Escape silences it immediately.

## Content Composer

The harness works out what the student wants. The composer decides how to teach it. The knowledge base fixes what is true, where teaching starts and what must be checked at the end.

**First release: one concept, nature of roots (`root_nature`).** The other eight units keep their reviewed explanations.

### Starting points

These are authored in the knowledge base as `pedagogical_entries` in `units/root_nature.yaml`, and need the same review as other content.

| Start | Opens with | Student drags |
|---|---|---|
| Experience first | The curve `y = x^2 - 4x + 3` | The curve, up and down |
| Problem first | A ball's height, `h = -5t^2 + 20t`, and a target height | The target height line |
| Intuition first | The curve `y = x^2 - 4x + 3` crossed by a level line | The level line |
| Explanation first | The discriminant and its three cases, beside `y = x^2 - 4x + 3` | The curve, up and down, while D updates |

The start is `x^2 - 4x + 3`, not `x^2 - 5x + 6`, for two reasons. The curve touches the axis at c = 4, so a curve that moves in whole-number steps can reach it (the other needs 6.25). And `x^2 - 5x + 6` is a practice question whose roots should not be shown.

### Three levels, cheapest first

| Level | Used for | Model |
|---|---|---|
| L1 Retrieve | Opening a starting point, reviewed explanation | None |
| L2 Build with code | "Turn it upside down", "another example", "move it up" | None |
| L3 Compose | "Why did the points disappear?", "Explain it with cricket" | One call per segment |

Code chooses the level. Checked L3 segments are cached. One is reused only when the request, the exact scene, the starting point, the state label, the recent events and the content version all match, so text written for one situation never appears in another.

### A learning segment

One model reply produces a whole segment: explanation, scene, a prediction question, what to say for each outcome, and follow-up suggestions. Dragging, answering the prediction and expected mistakes are then handled in the browser with no further call.

Scenes use two checked components: `parabola` and `projectile`. For the ball, code allows starting speeds of 10, 20 or 30 m/s, giving greatest heights of 5, 20 and 45 m, so the "just touches" height is always a whole number. It states that gravity is rounded to 10 m/s².

### Checks before anything is shown

1. The reply matches the segment format and names only principles from the unit.
2. **The model writes no numbers.** It writes markers such as `{crossings}` or `{line}`, and code fills in calculated values. Digits in its text are rejected.
3. The scene uses an allowed component, with values and drag ranges in bounds. If the student is asked to find a touching point, dragging can reach it.
4. **Code writes every mathematical statement.** How many times the curve meets the line comes from the discriminant of `ax² + bx + c = line`, not of the curve alone. The sentence stating it is fixed wording, followed by the matching reviewed principle. The model only adds commentary, and number words such as "two", "twice" or "none" are rejected in its text just like digits.
5. Text is short, shown as plain text and never as HTML.

If a check fails, try once more, then use the reviewed explanation. With no internet, a cached segment still opens and anything new falls back to the reviewed explanation. An unsuitable theme gets a choice of sports instead.

**What these checks cannot do:** code can guarantee the numbers, graph and outcomes, but not that every sentence is a good explanation. Generated text is therefore labelled "Written by AI, numbers checked", and a set of 20 sample requests is read by a person before the demo.

### Limits on its use

- Exploring never counts as evidence, including prediction answers. Evidence comes only from the reviewed questions that follow.
- During an unsubmitted question the composer is closed, and hints are offered instead, so it cannot give away the answer. **The server enforces this**, not only the screen: the composer asks `learning` for permission before every segment. Exploring while a nature-of-roots or graph question is paused marks that question as assisted.
- The model receives the unit's principles, current scene, a short list of named events (such as "moved the curve, crossings went from two to none"), the state label and the request. It never receives a name or a student's working.

### Models

The composer asks the harness's inference router, so the Groq key stays in one place. Composing needs better writing than command matching, so the order is reversed: `gpt-oss-120b`, then `gpt-oss-20b`, then the reviewed explanation. **A segment normally takes one model call and never more than two, within 15 s in total.** A rejected reply is retried on the same model with the reason; a timeout or rate limit moves to the next one. A spoken request also uses one transcription call, counted separately. The local model is not used here at first; it can be added in settings if tests show it is good enough. Groq's published base limit of 8,000 tokens a minute allows only a few segments a minute, which the cache helps with.

### What exploring remembers

One saved record holds the starting point, the list of segments, which one is showing, the current scene (curve, target line and what can be dragged), the prediction and the undo history. Resume restores all of it. Undo steps back through drags, then through segments.

## Step marker

The step marker reads working line by line, as a teacher would, and finds the first line that does not follow from the one before. It is ordinary code.

| Arjun writes | Marker finds |
|---|---|
| `x^2 - 5x + 6 = 0` | Matches the question |
| `(x-2)(x-3) = 0` | Correct: expands to the same equation |
| `x = -2, -3` | **First error:** the line above gives 2 and 3 |

**Reading.** Accepts `²`, `−`, `±`, commas, "or" and "and". Quadratic lines use `kcaa_math.parse_equation`. That function rejects linear equations, so the marker has its own reader for lines such as `x - 2 = 0`.

**Rules**
1. Two quadratic equations agree if one is a non-zero multiple of the other. If not, name the coefficient that changed.
2. When a line gives cases or roots, compare its solutions with the line above. The same set is correct, a smaller valid set is **incomplete**, and any wrong value is **incorrect**.
3. Cases worked on separate lines (`x-2=0`, `x=2`, `x-3=0`, `x=3`) are grouped before checking for a missing root, so correct working is not marked incomplete halfway through. **Each branch is also checked on its own:** `x-2=0` then `x=3` is wrong even if the other branch gives 2 and the final set looks right.
4. Report only the earliest verified error. Later lines are checked against the student's own previous line and never counted as the same mistake again.
5. Check the final answer against the original question separately.
6. A line it cannot read, including fractions, decimals and the quadratic formula in this release, is **cannot judge**. The next readable line is compared with the last readable one, and the gap is shown as unchecked.
7. Lines without `x`, such as an arithmetic check, are left unmarked.
8. An answer with no working is marked as an answer, with the method left unknown. Working that stops before an answer is incomplete.

It never claims an invisible step. For `x^2 = 4x` then `x = 4`, it says 0 is missing, not that the student divided by `x`.

**Other question types** (coefficients, factor pairs, multiple choice, values of k) use form inputs and `kcaa_math.check_answer`.

**Result:** overall result, a result per line, first error, error name, missing roots, and which skills were shown. Skills come from the activity's `observes` entry; `if_shown` skills count only when that line is present and correct.

## Learning service

### Student journey

1. **Home:** resume, or pick a goal and optional time limit.
2. **Topic map:** nine units with their current state. The five placeholder concepts are labelled "not available yet".
3. **Workspace:** equation, working area, help, command bar.
4. **Mark, then reflect:** on an error, show the probe question and allow one correction.
5. **Recap:** what was right, the first error, the worked solution.
6. **Check:** one different question, if time allows.
7. **Parent card:** a separate page.

| Goal | Starts with | Ends when |
|---|---|---|
| Quick revision | The last skill in the path: `root_solving` for factorisation, `graph_roots` for the discriminant | A question and a follow-up check are done, or time runs out |
| Doubt resolution | The unit the student names: explanation, worked example, then a question | They get a question right, or say it is resolved (recorded as unverified) |

**The journey** teaches each skill once, in the order of the map's paths. If a finished skill has since become REVIEW_REQUIRED and the next skill rests on it through essential links, it is gone over first, once for each slip. Other slips wait until the end of the topic.

**Choosing an activity:** from the needed unit, take unseen questions that fit the remaining time minus 60 seconds for the recap. Among those, ask the same kind of question again if the last one needed help or a correction; otherwise prefer a kind the student has not yet got right alone. Choose the shortest, then the lowest ID. If a correction also fails, offer one support question, then return:

| First error | Support unit |
|---|---|
| Equation changed while rearranging | `standard_form` |
| Factorisation does not match | `factor_equivalence` |
| Root sign wrong, or a root missing | `zero_product` |

A suggestion is never evidence about that unit.

**When every question in a unit has been seen,** including the fallback, reuse the one seen longest ago, but never one already used in this session. A repeat is labelled as practice: a right answer adds no new success, and a mistake still counts. If this session has used them all, it ends with its current outcome and says there are no more questions.

### Saving and recovery

- Work is saved before it is acknowledged. The browser creates the submission ID, and a repeated ID returns the original receipt.
- If `marker` is down, the submission stays pending and is marked once when it returns.
- Pause, stop and exit work from every screen. The checkpoint holds the draft, phase, hints used, remaining time, layout and curve position.
- Each attempt keeps a copy of its question and marking details, so later content edits cannot change how it was marked.

### What counts as evidence

Each attempt gives at most one observation per skill, based on its first submission. Apply the first matching row:

| Condition | State |
|---|---|
| Nothing observed | UNKNOWN |
| A verified error is more recent than the last unaided success, and there is an earlier unaided success | REVIEW_REQUIRED |
| Two unaided successes from different question families | DEMONSTRATED |
| One or more unaided successes, a correction without hints, or a partly correct attempt | EMERGING |
| Success only with help | ASSISTED |
| Only errors | UNKNOWN, with the errors kept |

For Arjun: the factorisation counts as one success. The root error, then a correction, gives EMERGING. Success on the follow-up keeps it EMERGING, because both questions are in the same family. This matches V1.3 §12.

**Help counts as help.** Any hint or shown solution before the first submission makes the attempt assisted. So does opening the graph, because it shows the roots. In units whose content says `predict_first` (`root_nature` and `graph_roots`), the graph and discriminant stay hidden until they submit. Starting a new question closes any open graph, so it cannot give away the next answer by accident.

### Parent card

Fixed sentence templates filled from saved records: what was covered, where help was needed, what to do next. It leaves out raw working, guesses about misconceptions and scores.

## Workspace visuals

**The student moves the curve itself.** There is no slider panel.

| Drag | What changes | What it teaches |
|---|---|---|
| The curve | It moves; b and c update | How position relates to the equation |
| A root on the x-axis | That root moves; b and c update | Roots and factors are the same information |
| The level line or target height | Only the line | How many times a curve meets a line |

- The curve moves in steps that keep a, b and c whole numbers, so the equation stays readable.
- When exploring nature of roots, the curve moves only up and down, so only c changes and the cause is clear.
- Dragged together, two roots join into one. They cannot be dragged off the axis; lifting the curve does that.
- **Any number in the equation can also be changed** with small up and down controls. This is how a is changed, and what "let me change the six" switches on.
- Every handle can be reached with Tab and moved with arrow keys, and the new equation is read aloud. Handles are at least 44 pixels wide for touch.

- **Equation and graph share one set of coefficients.** Dragging the curve updates the equation, graph and spoken description in the browser, with no server or model call.
- Dragging changes an exploration copy, labelled as such. The set question and submitted work do not change.
- Undo covers layout and curve changes only, never submitted work.
- Equations use KaTeX. The graph is drawn in SVG and follows the control ranges in the unit files.
- **Manim makes short clips ahead of time**, using its Docker image so LaTeX need not be installed. There are two: factors becoming roots, and moving a parabola from two roots to one to none. They use each unit's worked example, never a practice question, so they cannot give away an answer. The finished videos ship with the app. Manim does not run during the demo.

## Demo story

1. Arjun says: *"Take me back to yesterday's lesson, show the graph beside the equation, and let me change the six."*
2. Yesterday's finished question, `x^2 - 5x + 6 = 0`, returns with his work and recap. The graph opens beside it. Because that question is already submitted, the graph is not counted as help.
3. The six is now adjustable. He pulls the curve down until the six becomes 4, and the roots become 1 and 4. He lifts it until the number is 7: it no longer meets the x-axis, so there are no real roots. He says "undo".
4. He starts the waiting check, `x^2 + x - 6 = 0`, and solves it.
5. A new attempt shows the marker catching a sign error.
6. In nature of roots, he raises the curve and asks "Why did the two points disappear?", then "Can you explain this using cricket?" and moves the target height from 15 to 20 to 25 metres: two crossings, one, none.
7. The parent card shows what happened.

Yesterday's session is created by a script that sends Arjun's submissions through the real services with an earlier date. It is labelled as sample data, and one command resets it.

**Backups:** typed commands if the microphone fails, known phrases and buttons if the internet fails, and the recorded video if everything fails.

## Testing

1. **Marker first:** a set of marked solutions covering every error above, unusual correct methods and unreadable input. **No correct working may be marked wrong.** A person with maths teaching knowledge should review the set.
2. **Evidence table:** one test per row, plus Arjun's full sequence.
3. **V1.3 scenarios:** AT-01 to AT-12, AT-13 (for generated segments), AT-15 and AT-18. AT-14 (forecasts) does not apply. AT-16 and AT-17 are covered only for the included tools and keyboard use.
4. **V1.5 scenarios:** V15-01 to V15-09, with model replies faked in automated tests, then one live run against Groq and Ollama.
5. **Audio:** recorded samples of a short command, silence, background noise only, and speech over 28 s. Silence must make no Groq request, and joined chunks must not repeat or lose words.
6. **Full demo story** in a real browser, once with the internet off after loading.

## Build order

Each stage leaves something that can be shown.

1. Step marker and its tests
2. Learning service: sessions, evidence, activity choice
3. Workspace: solve, mark, recap, pause, resume, all by button
4. Linked graph with a draggable curve, undo
5. Harness: known phrases and typed commands, then speech, then the router
6. Content Composer for nature of roots
7. Topic map, doubt resolution, parent card
8. Manim clips and visual polish

From 1 January: fixes, rehearsal and recording only. **If time runs short, cut in this order:** clips, the explanation-first and intuition-first starts, doubt resolution, the local model.

## Security

The Groq key lives in `.env`, which git ignores, and is given only to `harness`. Audio is sent to Groq for transcription and not stored by Tattva. Ports are open to this laptop only. Student text is treated as data: the marker parses it without `eval`, and a model can only propose registered tools.

## Left to the builder

Visual style, exact phrase lists, database columns, component structure, choice of test tools, and tuning of time limits.
