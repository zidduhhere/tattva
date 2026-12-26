# Tattva

A study companion for quadratic equations. A student writes on a blank page and talks to it; Tattva marks each line of working, draws the graph and explains.

![A lesson: the working on the left with the wrong line marked, and the graph on the right](docs/images/lesson.png)

**Status:** a hackathon prototype for one topic, due 2 to 3 January 2027. The learners are fictional and the teaching content is a draft under review. The code is on the `prototype` branch.

- [What it does](#what-it-does)
- [Quick start](#quick-start)
- [Using it](#using-it)
- [How it works](#how-it-works)
- [Settings](#settings)
- [Privacy](#privacy)
- [Development](#development)
- [Troubleshooting](#troubleshooting)
- [Limits](#limits)
- [Documents](#documents)
- [Credits and licence](#credits-and-licence)

## What it does

- **Marks working line by line.** Ordinary code finds the exact line where a solution goes wrong. No AI model decides a mark.
- **Listens and answers.** One tap starts a live conversation with subtitles and a mute button.
- **Teaches in order.** A new student starts at the first skill of the topic. A returning student is asked whether to carry on.
- **Links the equation and the graph.** Drag the curve, its roots or its turning point, and the equation follows.
- **Reads handwriting.** Written lines are turned into typed ones. The student checks them before anything is marked.
- **Explains another way.** Ask "why?" or "explain this using cricket" while exploring the nature of roots.
- **Keeps everything.** Pause at any point and pick the lesson up later.

Not built yet: a topic map, a screen for parents, and Manim clips. The parent summary exists only in the API.

## Quick start

You need [Docker](https://docs.docker.com/get-docker/) and, for requests in unusual words, [Ollama](https://ollama.com/download) on the same computer. A [Groq](https://console.groq.com/keys) key is optional. It has been built and tested on an Apple M5 Mac with 24 GB of memory, in Chrome.

1. Clone both repositories side by side. The teaching content lives in the second one.

   ```bash
   git clone -b prototype https://github.com/zidduhhere/tattva.git
   git clone https://github.com/zidduhhere/knowledge_base.git
   cd tattva
   ```

2. Get the local model, about 4.9 GB. Skip `ollama serve` if Ollama is already running.

   ```bash
   ollama pull llama3.1
   ollama serve
   ```

3. In another terminal, make the settings file. Add a Groq key to it if you have one.

   ```bash
   cp .env.example .env
   ```

4. Start everything. The first build downloads a speech model.

   ```bash
   docker compose up -d --build --wait
   ```

5. Open <http://127.0.0.1:8080> in Chrome.

To load the sample lesson of Arjun, a fictional student:

```bash
curl -X POST http://127.0.0.1:8080/api/learning/demo/reset
```

This replaces everything saved for Arjun and leaves Guest alone.

To stop the app, run `docker compose down`. Adding `-v` also deletes all saved lessons.

### What works without a Groq key

| Feature | Without a key | With a key |
|---|---|---|
| Marking, hints, graph, typed work | Yes | Yes |
| Voice | Yes, using the speech model in the harness | Better with unusual sentences |
| Unfamiliar requests | Local Llama model only | Groq takes over when the local model is slow or unsure |
| Reading handwriting | No | Yes |
| New explanations | Reviewed text only | Yes |

## Using it

![The home page: six drawn topics under the words What shall we learn today?](docs/images/home.png)

Choose **Quadratic equations**. The other five topics are drawings only. The person icon switches between the two made-up learners, Arjun and Guest.

**Working.** Type your lines, or write them with the pen. Handwriting is read into typed lines first; check them, then ask again to have them marked.

**Voice.** Tap the black voice button and talk. It turns blue, and a mute button slides out to its right. A short pause ends your turn, and Tattva goes on listening after it answers. Tap the voice button again to end the conversation. It also ends after 5 minutes without speech.

**Without a microphone.** The main actions of a lesson are also in the **•••** menu. "Type a request" there opens a text box.

Things to say or type:

| To | Say |
|---|---|
| Start | "I have an exam tomorrow and twenty minutes", "Practise solving by factorising" |
| Come back | "Yes", "Carry on", "Take me back to yesterday's lesson" |
| Get help | "Give me a hint", "Explain this", "Show me the solution" |
| Have work marked | "Check my work", "I'm done" |
| Use the graph | "Show the graph", "Change the six to four", "Make the five adjustable", "Hide the graph" |
| Move on | "Next", "Pause", "Go home" |
| Change your mind | "Undo", "Redo" |
| Explore | "Why?", "What if the curve opened downwards?", "Explain this using cricket" |

Requests can be joined: "Show the graph and change the six to four."

| Key | Does |
|---|---|
| `P` `H` `E` | Pen, highlighter, eraser |
| `/` | Open the text box |
| `Ctrl` or `⌘` + `Z`, with `Shift` to redo | Undo |
| Arrow keys | Move the chosen point on the graph |
| `Esc` | Stop Tattva talking |

## How it works

```mermaid
flowchart LR
    B[Browser app] --> W[web]
    W --> H[harness]
    W --> L[learning]
    W --> C[composer]
    L --> M[marker]
    L --> DB[(SQLite)]
    C --> L
    C --> H
    H --> O[Ollama on the laptop]
    H --> G[Groq, optional]
    KB[(knowledge_base, read-only)] -.-> L & M & H & C
```

| Service | Does | Never |
|---|---|---|
| `web` | Serves the React app and forwards requests. The only port open on the laptop. | holds a key |
| `harness` | Turns speech, handwriting and requests into words and checked plans. Chooses which model to ask. | marks work or runs an action |
| `learning` | Sessions, evidence, estimates of what a student can do, and the choice of the next question | lets anything else set an estimate |
| `marker` | Checks one piece of working, line by line | calls a model or stores anything |
| `composer` | Builds new explanations and checks them before they are shown | shows an unchecked one |

### From a request to an action

1. While the student talks, a small speech model in the harness writes the words.
2. If the words are a phrase the harness knows, they are used at once. If not, Whisper on Groq hears the sentence again.
3. Unfamiliar requests go to the local Llama model, then to Groq's small and large models if needed.
4. The model may only choose from the actions in [`tools.json`](services/harness/tools.json). The harness checks every plan against that list.
5. The browser carries out the plan, and can undo it.

The reasons for the live voice design, and the options that were turned down, are in [ADR-0001](docs/decisions/0001-live-voice.md).

### Models

| Job | Model | Runs on |
|---|---|---|
| Live subtitles | Kroko streaming model for English | harness container |
| Unusual sentences | `whisper-large-v3-turbo` | Groq |
| Understanding requests | `llama3.1`, then `openai/gpt-oss-20b`, then `openai/gpt-oss-120b` | laptop, then Groq |
| Writing explanations | `openai/gpt-oss-120b`, then `openai/gpt-oss-20b` | Groq |
| Reading handwriting | `qwen/qwen3.8-27b` | Groq |
| Tattva's voice | The browser's own | browser |

### Rules the code keeps

- No model marks work, writes evidence or changes an estimate.
- The browser is not sent answers or hints the student has not asked for.
- Help counts. Work done with an explanation or a hint is not recorded as independent.
- Exploring and dragging the graph never count as evidence.
- A skill nobody has seen the student use stays `UNKNOWN`.
- Handwriting is never marked until the student has seen how it was read.
- Teaching content is read from `knowledge_base` when the services start, and never edited from here.

## Settings

`GROQ_API_KEY` and `READ_MODEL` are read from `.env`. The other settings have defaults in the code; to change one, add it under `environment:` for that service in [`compose.yaml`](compose.yaml).

| Setting | Service | Default | Does |
|---|---|---|---|
| `GROQ_API_KEY` | harness | empty | Turns on the cloud models |
| `READ_MODEL` | harness | `qwen/qwen3.8-27b` | Reads handwriting. A preview model, so it may change. |
| `WHISPER_MODEL` | harness | `whisper-large-v3-turbo` | Hears unusual sentences |
| `LOCAL_MODEL` | harness | `llama3.1` | The Ollama model |
| `OLLAMA_URL` | harness | `http://host.docker.internal:11434` | Where Ollama runs |
| `ROUTER_ORDER` | harness | `local,cloud_small,cloud_large` | Who tries to understand a request, in order |
| `CLOUD_SMALL_MODEL`, `CLOUD_LARGE_MODEL` | harness | `openai/gpt-oss-20b`, `openai/gpt-oss-120b` | The two Groq models |
| `LOCAL_TIMEOUT_S` | harness | 3 with a Groq key, 8 without | Seconds before the next model is tried |
| `CLOUD_SMALL_TIMEOUT_S`, `CLOUD_LARGE_TIMEOUT_S` | harness | 3, 6 | The same, for Groq |
| `COMPOSE_ORDER` | harness | `cloud_large,cloud_small` | Who writes explanations. `local` can be added. |
| `COMPOSE_TIMEOUT_S` | harness | 10 | Seconds allowed for each writer |
| `DEMO_MODE` | learning | `1` | Allows the sample lesson to be reset |

## Privacy

- The app is reachable only from the laptop it runs on. It has no accounts or sign-in, so don't put it on the internet as it is.
- Sound is held in memory while a sentence is understood, and never saved.
- With a Groq key, unfamiliar sentences, pictures of handwriting, unfamiliar requests and questions asked while exploring can be sent to Groq. Without a key, nothing is.
- Lessons are saved in a Docker volume on the laptop.
- The Groq key goes only to the harness. `.env` is ignored by git.
- Use the made-up learners. Don't enter a real child's name, voice or work.

## Development

```
services/
  marker/      checks working
  learning/    sessions, evidence, estimates, next question
  harness/     speech, handwriting, requests, choice of model
  composer/    explanations and their checks
web/
  src/         the React app
  public/      files served as they are
  e2e/         browser tests
docs/          specification, design, plan and decisions
compose.yaml   how the services run together
```

The services use Python 3.12 and FastAPI. The app uses React, TypeScript and Vite.

### Set up

```bash
python3.12 -m venv .venv
.venv/bin/pip install -r requirements-dev.txt
(cd web && npm ci)
```

To work on the web app with live reload, keep the containers running and start `npm run dev` in `web/`. After changing a service, rebuild it: `docker compose up -d --build --wait harness`.

### Tests

```bash
for s in marker learning harness composer; do (cd services/$s && ../../.venv/bin/python -m pytest -q); done
(cd web && npx tsc --noEmit && npm test)
(cd web && npm run e2e)        # needs Chrome, and the app running
```

Some harness tests need `ffmpeg`, and are skipped without it. The tests use stand-ins for the models, so they need no key.

The composer tests and one learning test also need the `starting-points` branch of `knowledge_base`. They fail on its `main` branch.

Three checks use the real models:

| Check | Run | Needs |
|---|---|---|
| Understanding requests | `../../.venv/bin/python router_check.py local` in `services/harness` | Ollama |
| The same, on Groq | `../../.venv/bin/python router_check.py cloud_small cloud_large` in `services/harness` | `GROQ_API_KEY` in the shell |
| 20 sample explanations | `../../.venv/bin/python samples.py` in `services/composer` | The app running with a key. Takes about 8 minutes. |

### API

All paths go through `http://127.0.0.1:8080`.

| Path | Does |
|---|---|
| `GET /api/learning/journey?learner_id=` | Whether the student is new, and their next skill |
| `POST /api/learning/journey` | Start the next skill |
| `GET`, `POST /api/learning/sessions` | List lessons, or start one |
| `GET /api/learning/sessions/{id}` | One lesson |
| `PUT /api/learning/sessions/{id}/workspace` | Save unfinished work |
| `POST /api/learning/sessions/{id}/time` | Change the time left |
| `POST /api/learning/sessions/{id}/{action}` | `pause`, `resume`, `next`, `end` or `confirm-resolved` |
| `POST /api/learning/attempts/{id}/submissions` | Hand in work to be marked |
| `POST /api/learning/attempts/{id}/hint`, `/solution` | Ask for help. It is recorded. |
| `GET /api/learning/topic?learner_id=` | The skills and what is known about each |
| `GET /api/learning/units/{unit}` | The explanation of one skill |
| `GET /api/learning/learners/{id}/parent-card` | The summary for a parent |
| `POST /api/learning/demo/reset` | Load Arjun's sample lesson |
| `WS /api/harness/listen` | Live voice: 16 kHz, 16-bit mono sound in, words out |
| `POST /api/harness/plan` | Turn a request into checked actions |
| `POST /api/harness/read` | Read a picture of handwriting |
| `POST /api/composer/page` | The opening words of the topic page |
| `POST /api/composer/segments` | One new explanation |

### Teaching content

Units and activities live in [knowledge_base](https://github.com/zidduhhere/knowledge_base). Change them there, never here. To check them:

```bash
.venv/bin/python ../knowledge_base/knowledge/quadratics/validate.py
```

## Troubleshooting

| Problem | Try |
|---|---|
| A service doesn't start | `docker compose logs <service>`. Check that `knowledge_base` sits beside `tattva`. |
| "The microphone is blocked" | Allow the microphone from Chrome's address bar, then tap the voice button again |
| Unusual requests aren't understood | Check that `ollama list` shows `llama3.1` and that Ollama is running |
| Handwriting can't be read | It needs a Groq key, and free accounts allow only a few pages a minute |
| Port 8080 is taken | In `compose.yaml`, change `127.0.0.1:8080:8080` to another first port, such as `127.0.0.1:8090:8080` |
| "Exploring needs newer teaching content" | It needs the starting points on the `starting-points` branch of `knowledge_base`, which may not be published yet. `docker compose logs composer` names what is missing. |

## Limits

- One topic, quadratics that can be factorised, and one new-explanation concept, the nature of roots.
- The student can't talk over Tattva, because it would hear its own voice.
- The voice has been tested with a generated voice, and handwriting with typeset samples. Neither has been tried with real students.
- Only Chrome has been tested.
- The local model misreads some unusual requests. See the [router check](docs/router-check.md).
- A person who teaches maths still has to review the marked solutions, the starting points and the sample explanations.

## Documents

| Document | What it is |
|---|---|
| [Architecture V1.3](docs/V-1.3-architecture.md) | The full specification |
| [Architecture V1.5](docs/V-1.5-architecture.md) | Changes for voice and a linked workspace |
| [Analysis of V1.3](docs/1.3-analysis.md) | Open gaps and trade-offs |
| [Prototype design](docs/superpowers/specs/2026-12-26-tattva-quadratics-prototype-design.md) | What this prototype includes, and why |
| [Canvas design](docs/superpowers/specs/2026-12-26-tattva-canvas-design.md) | The blank page, ink and drawn graph |
| [Plan](docs/superpowers/plans/2026-12-26-tattva-quadratics-prototype.md) | The build, task by task |
| [ADR-0001](docs/decisions/0001-live-voice.md) | Why the voice works the way it does |
| [Router check](docs/router-check.md) | How well the models understand requests |
| [Change log](docs/Tattva-Prototype-CHANGELOG.md) | How the design and plan changed |

The prototype builds part of the specification. Where they differ, the prototype design says what was left out.

## Credits and licence

- Live speech: [Kroko ASR](https://huggingface.co/Banafo/Kroko-ASR) community model for English, CC-BY-SA, run with [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx)
- Finding speech in sound: [Silero VAD](https://github.com/snakers4/silero-vad)
- Ink: [perfect-freehand](https://github.com/steveruizok/perfect-freehand). Maths: [KaTeX](https://katex.org).
- Fonts: Kalam, Hanken Grotesk and Lexend

No licence has been chosen for this repository yet.
