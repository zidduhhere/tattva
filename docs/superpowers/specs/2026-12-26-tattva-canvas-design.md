# Tattva canvas: design

26 December 2026 · Requested by the project owner with a reference picture · Changes the workspace in the [prototype design](2026-12-26-tattva-quadratics-prototype-design.md). Marking, evidence, sessions, the inference router and the checks on generated text stay as they are.

## What changes

The lesson becomes **one dotted page**. The student writes on it with a pen. Tattva writes on the same page, by hand: the question, hints, worked steps, marks and short notes such as "drag me". The graph sits on the page and can be dragged.

| Needed | How |
|---|---|
| Pen, highlighter, eraser, voice | A low floating toolbar at the bottom of every screen. Pressing the tool in hand puts it down. |
| Undo and redo | One history for ink, graph and explanations |
| Tattva writes on the page | Text appears in handwriting, line by line, in blue for prompts and black for working |
| Handwritten work can be marked | Read into lines, **shown to the student to correct**, then marked as now |
| Come back later | Ink is saved with the lesson |

**Not included:** shape recognition, moving or resizing items, several pages, two people on one page, a phone layout beyond scrolling.

**It has failed if** a misread line is marked without the student seeing it first, or if a student without a pen or without internet cannot finish a lesson. Typing on the page always works.

## Look

| Token | Value | Used for |
|---|---|---|
| Paper | `#fdfdfe` | The page |
| Dot | `#d4d6df` | The dotted grid, every 24 units, drawn very small |
| Ink | `#16171c` | Printed maths, working |
| Blue pen | `#1f27e0` | The student's pen, the curve, Tattva's prompts and notes |
| Highlighter | `#fbf3a0` | The part of an equation to look at, or that can be changed |
| Marking pen | `#c22a3a` | Marks on working only |

- **Type:** Kalam Light for everything handwritten, KaTeX for printed maths, Hanken Grotesk for buttons and menus, Lexend for the logo.
- **The page's dots are the graph's grid.** The axes and the numbers marked on them always fall on dots, so reading a value never needs a second grid. This is the one detail to get exactly right.
- **Motion:** handwriting is revealed as if being written, once, when it is new. With reduced motion it simply appears.

```
 tattva               Quadratic equations v              undo redo ...

   Solve by factorising                            y
   ───────────                                     |      /   drag me
   x² − 5x + [6] = 0                        \      |     /  <---
                                             \     |    /
   (x − 2)(x − 3) = 0      ✓                  o----|---o-------- x
   x = −2, −3              ✗                   \___●__/

   Hint        [ pen  highlighter  eraser | voice ]   Check my work
```

Content is left-aligned: question and working on the left, graph on the right. The page is 1440 units wide and scales to the window. It grows downwards as more is written.

### Home and the top bar

Added the same day, from the owner's second picture and notes.

- **Home** asks "What shall we learn today?" above six drawn topics. Quadratic equations is highlighted and opens; the other five say they aren't ready yet.
- **Each drawing moves the way its mathematics does:** the curve rises until its roots meet, the triangle's corner and angle change together, slices fill up, the line turns, dice roll, bars change height. They take turns three times, then rest. Pointing at one moves it. With reduced motion nothing moves by itself.
- **The top bar has no background,** so the dots run behind it and nothing is cut off. It scrolls away with the page; undo, redo and the menu stay on a small pill.
- **Typing a request** is in the "More" menu, or press `/`.
- Ink drawn on home and other pages of buttons is not saved.

### Only the canvas

Asked for on 26 December: no forms and no buttons, only the canvas and the toolbar. What is on the page is written by the composer. Exams and time are understood by the harness from what the student says.

- **Choosing what to do is a conversation.** Tattva writes a question and a few things the student could say, beside a curve to drag. The student talks, types or taps one of those lines. All three go through the harness as the same request.
- **The harness reads three facts** into `start_lesson {topic, minutes, exam}`. Each may be missing. The browser remembers them until the lesson starts; the composer's page asks for the next missing one. Topic is always needed. Time is asked for only when there is an exam.
- **An exam changes only that:** Tattva asks how long there is. It does not change marking, question choice or evidence, and is not saved.
- **`set_time {minutes}`** changes the time left in an open lesson. `learning` still keeps the clock.
- **`check_work`** sends what is on the page to be marked, exactly as tapping "Check my work" does. It runs only when the student says one of a few exact phrases. Models are never offered it, and a plan from a model that contains it is refused.
- **Things to tap are handwritten lines,** not pills. They stay real buttons underneath, so keyboards and screen readers work, and a lesson can be finished without a microphone.
- The top bar stays, as in the owner's pictures: logo, topic, undo, redo and the menu.

## Parts

```mermaid
flowchart LR
    P[Pen, mouse or touch] --> I[Ink layer]
    I --> H[(History: ink, graph, explanation)]
    H -->|saved with the lesson| L[learning]
    I -->|Check my work| R[harness: read handwriting]
    R --> G[Groq vision model]
    R -->|lines| C[Student corrects the lines]
    C -->|typed lines| L --> M[marker]
    M -->|marks| W[Tattva writes on the page]
    K[composer] -->|title, notes, scene| W
```

### Ink

`Stroke = {id, tool: "pen" | "highlighter", points: [x, y, pressure][]}` in page units. It lives in `layout.ink`, which `learning` already saves with a lesson and clears for a new question.

- The eraser removes whole strokes, and only the student's own. One sweep is one undo step.
- With the pen selected, **drawing draws and tapping taps**: a press without movement goes to what is under it, so lines, buttons and the graph's handles work without changing tool.
- At most 600 strokes a page.

### Reading handwriting

`POST /api/harness/read`: a PNG of the ink only, at most 2 MB → `{lines: string[]}`. `502`-style failures return the codes `reading_unavailable` or `nothing_read`.

- Model: Groq `qwen/qwen3.8-27b`, the only model its docs list for images that is open to normal accounts. It is a **preview** model limited to about 100 requests a day, so the name is a setting.
- The image is drawn from the strokes alone, on white. It holds no name and no question. The harness does not keep it.
- The lines replace the ink on the page as editable text, with "I read your writing as this. Fix anything I got wrong, then check it." **Nothing is marked until the student presses Check my work again.** Undo brings the ink back.
- The model is told to copy what is written, mistakes included, and never to correct it.
- If it fails: "I couldn't read that. Click the page to type it instead." The ink stays.

### What Tattva writes

| On the page | Comes from | Model? |
|---|---|---|
| Question, hints, probe, worked steps | Knowledge base | No |
| Ticks, crosses, "look at this line" | Marker | No |
| Statement about the graph, value of D | Code | No |
| Explanation, title, notes pointing at the scene | Composer, checked | Yes, when code cannot answer |

The composer's reply gains `title` and up to two `notes`, each `{at, text}`. `at` is one of `curve`, `turning_point`, `crossings` or `line`; code decides where that is. The same text checks apply, so **a model still writes no numbers**.

## Choices and what they cost

| Choice | Instead of | Cost |
|---|---|---|
| SVG ink over normal page elements | One big `<canvas>`, or a library such as tldraw | Slows down past a few thousand strokes. In return text stays selectable and readable by screen readers, and handles stay real controls. |
| Read when asked, and show the result | Reading while the student writes | One extra step. It protects the rule that correct work is never marked wrong, and the request allowance. |
| A page of fixed width, scaled | Rearranging for each screen | Small on a phone, but ink always stays beside what it was written next to. |
| Whole-stroke eraser | Rubbing out part of a stroke | Less precise, but simple to undo. |

**Look at again later:** a local handwriting model, so it works offline; ink in its own table if pages grow; a phone layout.
