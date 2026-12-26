# Tattva quadratics prototype | Change log

## R01 · 26 December 2026

**Document review.** The previous design was approved. The revised header marks the Composer and draggable curve as awaiting approval. The first implementation plan incorporates both in 6 stages and 20 tasks. No checklist entry is marked complete. Implementation and test results remain unverified.

### Changes against the earlier design

| Area | Previously | Current proposal |
|---|---|---|
| Demo | Three outcomes | Adds an interactive explanation using cricket |
| Teaching | Authored explanations only | Four authored starting points and generated continuations for root_nature alone |
| Services | Web, marker, learning and harness | Composer reuses the inference router in the harness |
| Delivery | Retrieved content | L1 retrieval, L2 transformations in code, L3 generated segments with checked scenes, cached responses and reviewed fallback |
| Interaction | Slider and show_slider | Direct dragging, root handles, coefficient buttons, keyboard controls and make_adjustable |
| Evidence | Reviewed activities | Predictions in exploration excluded. Composer disabled during unsubmitted questions |
| Testing | Generation out of scope | Adds AT-13, 20 human-reviewed outputs and 50 scenes checked in browser and Python |

### First implementation plan baseline

Tasks 1–3 cover parsing and marking. Tasks 4–7 cover the learning service, estimated states, recovery and parent card. Tasks 8–9 cover the workspace. Tasks 10–13 cover the harness. Tasks 14–17 cover the Composer. Tasks 18–20 finish coverage and rehearsal. The plan expects 9 units, 45 activities and 5 placeholders. This is the first plan supplied, so no earlier plan diff is available.

### Open technical review items

| ID | Source | Required clarification or test |
|---|---|---|
| R01-01 | Task 2 | Check each linear branch locally before unioning its answers. Reject swapped branch solutions even when the final set is right. |
| R01-02 | Tasks 6 and 16 | Enforce active attempt phase inside the server path for segments. Send no raw work to the model. |
| R01-03 | Tasks 15–17 | Check the discriminant relative to the target line. Bind mathematical assertions to deterministic wording. |
| R01-04 | Task 16 | Key the cache by current scene and relevant context. Do not reuse context-dependent prose across different states. |
| R01-05 | Tasks 16 and 20 | Explicitly test cold offline fallback, replay from a validated cache and live composition separately. |
| R01-06 | Tasks 9, 15 and 17 | Define exploration state, target line, active control, segment history, undo and resume together. |
| R01-07 | Design and task 16 | Separate one successful composition from provider calls, retries and transcription. Cap total time and provider attempts. |
| R01-08 | Design header, starting points and registry | Reconcile pending scope, fill missing explanation-first opening cell and add explore to the tool table. |
| R01-09 | Task 5 | Specify the transition after all questions including fallback are seen. |

### Source fingerprints

- 2026-12-26-tattva-quadratics-prototype-design(1).md · 372 lines · SHA-256 05b52febde7327a7d280d06332ca82423b5606824e4ffd7cffb089e295a040b8
- 2026-12-26-tattva-quadratics-prototype-design.md · 292 lines · SHA-256 8aa3bc3ff4eac20d2a6332a68868b8f2bf1464b96bccfc720e0cacea938f8ec8
- 2026-12-26-tattva-quadratics-prototype.md · 620 lines · SHA-256 899d5da19b07ef08f966f0d42b221add23d4747d6b3839f0b0dfb008d759818e

### Next review

Compare new files against the latest design and plan independently. Add a dated entry, preserve earlier decisions, and mark open items resolved only when the relevant change is present. Distinguish proposed, approved, planned, implemented and verified behaviour.

## R02 · 26 December 2026

**Status.** The project owner approved the design and plan with the Composer, the draggable curve and the `knowledge_base` edits, and asked for building to start. The items below are **specified in the design and plan**. They are not implemented or verified yet.

| ID | Decision | Where |
|---|---|---|
| R01-01 | A solved value must match its own open branch. A swapped branch is an error even if the final set is right. | Design: step marker rule 3. Plan: task 2, two new cases |
| R01-02 | `learning` gives permission before every segment, so bypassing the screen does not help. Recent activity is sent as named events. The student's typed request is still sent. | Design: limits on its use. Plan: tasks 6 and 16 |
| R01-03 | `D = b² - 4a(c - line)`. Code writes each mathematical statement. Number words are rejected in model text. | Design: checks. Plan: task 15 |
| R01-04 | The cache key includes scene, events, state label, and content and prompt versions. | Design: three levels. Plan: task 16 |
| R01-05 | Empty-cache offline, cached replay and live composition are tested separately. | Plan: tasks 16 and 20 |
| R01-06 | One `ExploreState` holds scene, line, control, segments, prediction and undo history. | Design: what exploring remembers. Plan: tasks 9 and 17 |
| R01-07 | Composing: one call normally, two at most, 15 s in total. Commands: three calls at most, 12 s in total. Transcription is counted separately. | Design: models, inference router. Plan: tasks 13 and 16 |
| R01-08 | Header updated, missing table cell restored, `explore` added to the tool table. | Design |
| R01-09 | Reuse the question seen longest ago as practice, never one from the same session. Otherwise end and say so. | Design: choosing an activity. Plan: task 5 |

## R03 · 26 December 2026

**Canvas workspace.** The project owner gave a reference picture: a blank dotted page with pen, highlighter, eraser and voice, where the system writes by hand and the graph can be dragged. It is specified in `docs/superpowers/specs/2026-12-26-tattva-canvas-design.md` and planned as tasks 21 to 24, ahead of tasks 18 to 20.

| Area | Previously | Now |
|---|---|---|
| Workspace | A ruled notebook with panels | One dotted page shared by the student and Tattva |
| Handwriting | Not included | Included. Read by a cloud model, corrected by the student, then marked by code |
| Generated text | Explanation, question, follow-ups | Also a title and notes that point at the scene. Still no numbers from a model |
| Movable things | Marigold | Blue pen, with a highlighter behind numbers that can change |
