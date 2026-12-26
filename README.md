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

You need [Docker](https://docs.docker.com/get-docker/). To talk freely with Tattva you also need a [Groq](https://console.groq.com/keys) key. Without one, [Ollama](https://ollama.com/download) on the same computer can still understand requests in unusual words. It has been built and tested on an Apple M5 Mac with 24 GB of memory, in Chrome.

1. Clone both repositories side by side. The teaching content lives in the second one.

   ```bash
   git clone -b prototype https://github.com/zidduhhere/tattva.git
   git clone https://github.com/zidduhhere/knowledge_base.git
   cd tattva
   ```

2. Skip this step if you have a Groq key. Get the local model, about 4.9 GB. Skip `ollama serve` if Ollama is already running.

   ```bash
   ollama pull llama3.1
   ollama serve
   ```

3. Make the settings file. Add your Groq key to it if you have one.

   ```bash
   cp .env.example .env
   ```

4. Start everything. The first build downloads the models for hearing and speaking.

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
| Voice commands | Yes | Yes |
| Conversation | No | Yes |
| Requests in unusual words | Local Llama model | Groq |
| Reading handwriting | No | Yes |
| New explanations | Reviewed text only | Yes |

## Using it

![The home page: six drawn topics under the words What shall we learn today?](docs/images/home.png)

Choose **Quadratic equations**. The other five topics are drawings only. The person icon switches between the two made-up learners, Arjun and Guest.

**Working.** Type your lines, or write them with the pen. Handwriting is read into typed lines first; check them, then ask again to have them marked.

**Voice.** Tap the black voice button and talk, about the maths or anything else. Tattva answers, or does what you ask. It turns blue, and a mute button slides out to its right. A short pause ends your turn, and Tattva goes on listening after it answers. You can talk over it, and it stops. Tap the voice button again to end the conversation. It also ends after 5 minutes without speech.

**Talking about the page.** During a conversation, draw something and ask about it: circle a point and say "what does this mean?". Tattva sees the page only after you draw, rub out, type or move the graph, and a small eye beside the mute button shows when it can. Looking isn't marking; for that, say "check my work".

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

Ask for something bigger, and Tattva works through it in steps:

- "I have an exam tomorrow and twenty minutes. Make me a plan and get me started."
- "Show me the graph, make the last number nine, and tell me what happens to the roots."
- "Check my work, and if something's off, help me see why."
- "Write down the steps for this kind of question."

Tattva can also write on the page and circle things on it. "Take your note away" clears what it wrote.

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
    H --> G[Groq]
    H --> O[Ollama, without a Groq key]
    H --> L
    KB[(knowledge_base, read-only)] -.-> L & M & H & C
```

| Service | Does | Never |
|---|---|---|
| `web` | Serves the React app and forwards requests. The only port open on the laptop. | holds a key |
| `harness` | Turns speech and handwriting into words, and requests into checked actions or something to say, and says it. Chooses which model to ask. | marks work or runs an action |
| `learning` | Sessions, evidence, estimates of what a student can do, and the choice of the next question | lets anything else set an estimate |
| `marker` | Checks one piece of working, line by line | calls a model or stores anything |
| `composer` | Builds new explanations and checks them before they are shown | shows an unchecked one |

### From a request to an action

1. While the student talks, a small speech model in the harness writes the words. What is on screen and the student's progress are fetched meanwhile, and anything they do on the page is sent beside the sound.
2. The first short pause starts the answer. If the student goes on, it is thrown away. After a drawing it waits for the end of the turn, because pictures are few.
3. A plain control, such as "pause" or "undo", is carried out without a model. Anything else goes to `gpt-oss-120b` on Groq, which either talks or takes one step with a tool. If the student has just drawn something, a model that takes pictures answers instead.
4. The browser carries out the step and sends back what really happened, even if it failed. The model then takes the next step or answers. A request can take up to six steps, and a new request ends it at once.
5. The model may only use the tools in [`tools.json`](services/harness/tools.json) and one that looks up notes. The harness checks every step, every sentence and every line written on the page, so that Tattva never says an answer is right or gives one away.
6. The harness makes the voice a sentence at a time, and the browser plays it.

The reasons are in [ADR-0001](docs/decisions/0001-live-voice.md), [ADR-0002](docs/decisions/0002-one-call-conversation.md), [ADR-0003](docs/decisions/0003-voice-and-page.md) and [ADR-0004](docs/decisions/0004-steps-with-results.md).

### Models

| Job | Model | Runs on |
|---|---|---|
| Hearing | Kroko streaming model for English | harness container |
| Conversation and requests | `openai/gpt-oss-120b`, then `openai/gpt-oss-20b`, then `qwen/qwen3.8-27b` | Groq |
| Requests without a Groq key | `llama3.1` | laptop |
| Writing explanations | `openai/gpt-oss-120b`, then `openai/gpt-oss-20b` | Groq |
| Reading handwriting | `qwen/qwen3.8-27b` | Groq |
| Questions about a drawing | `qwen/qwen3.8-27b` | Groq |
| Tattva's voice | Pocket TTS, or the browser's own if that fails | harness container |

### Rules the code keeps

- No model marks work, writes evidence or changes an estimate.
- The browser is not sent answers or hints the student has not asked for.
- Help counts. Work done with an explanation or a hint is not recorded as independent.
- Exploring and dragging the graph never count as evidence.
- A skill nobody has seen the student use stays `UNKNOWN`.
- Handwriting is never marked until the student has seen how it was read.
- Teaching content is read from `knowledge_base` when the services start, and never edited from here.

## Settings

`GROQ_API_KEY`, `READ_MODEL` and `VOICE` are read from `.env`. The other settings have defaults in the code; to change one, add it under `environment:` for that service in [`compose.yaml`](compose.yaml).

| Setting | Service | Default | Does |
|---|---|---|---|
| `GROQ_API_KEY` | harness | empty | Turns on the cloud models |
| `READ_MODEL` | harness | `qwen/qwen3.8-27b` | Reads handwriting. A preview model, so it may change. |
| `VOICE` | harness | `p225` | Who Tattva sounds like: `p225`, `p248`, `p251` or `p294` |
| `CLOUD_EYES_MODEL`, `CLOUD_EYES_TIMEOUT_S` | harness | `qwen/qwen3.8-27b`, 5 | Answers questions about a drawing, and other requests when the two models below are used up |
| `LOCAL_MODEL` | harness | `llama3.1` | The Ollama model |
| `OLLAMA_URL` | harness | `http://host.docker.internal:11434` | Where Ollama runs |
| `ROUTER_ORDER` | harness | `cloud_large,cloud_small,cloud_spare` with a Groq key, `local` without | Who answers, in order |
| `CLOUD_SMALL_MODEL`, `CLOUD_LARGE_MODEL` | harness | `openai/gpt-oss-20b`, `openai/gpt-oss-120b` | The two Groq models |
| `LOCAL_TIMEOUT_S` | harness | 8 | Seconds before the next model is tried |
| `CLOUD_SMALL_TIMEOUT_S`, `CLOUD_LARGE_TIMEOUT_S` | harness | 4, 6 | The same, for Groq |
| `COMPOSE_ORDER` | harness | `cloud_large,cloud_small` | Who writes explanations. `local` can be added. |
| `COMPOSE_TIMEOUT_S` | harness | 10 | Seconds allowed for each writer |
| `DEMO_MODE` | learning | `1` | Allows the sample lesson to be reset |

## Privacy

- The app is reachable only from the laptop it runs on. It has no accounts or sign-in, so don't put it on the internet as it is.
- Sound is held in memory while a sentence is understood, and never saved.
- During a voice conversation, the page is shared with the harness only after the student does something on it. A picture goes to Groq only when they have drawn something and then asked a question that needs a model. Typed working goes as text. Neither is saved by Tattva.
- With a Groq key, most of what the student says or types, pictures of handwriting, and questions asked while exploring can be sent to Groq. Without a key, nothing is.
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
| `WS /api/harness/listen` | Live voice: 16 kHz, 16-bit mono sound and changes to the page in, words and answers out |
| `POST /api/harness/speak` | One sentence as sound: 24 kHz, 16-bit mono |
| `POST /api/harness/plan` | The next step of a request, or something to say. `done` holds the steps so far. `?models=false` understands known phrases only. |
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
| Tattva says it can't chat just now | Groq's free limit is used up. Each of three models allows 100 requests a day, and about three steps a minute. Plain commands still work. `docker compose logs harness` shows each call. |
| Tattva can't talk, only obey | It needs a Groq key in `.env`. Then run `docker compose up -d`. |
| Without a key, unusual requests aren't understood | Check that `ollama list` shows `llama3.1` and that Ollama is running |
| Tattva says it can't see a drawing | Groq's free plan allows about two pictures a minute. Wait a moment, or say what it shows. |
| Tattva sounds like a computer | The natural voice failed, so the browser's own is used. See `docker compose logs harness`. |
| Tattva stops as if interrupted | It is hearing itself. Use headphones, or turn the sound down. |
| Handwriting can't be read | It needs a Groq key, and free accounts allow only a few pages a minute |
| Port 8080 is taken | In `compose.yaml`, change `127.0.0.1:8080:8080` to another first port, such as `127.0.0.1:8090:8080` |
| "Exploring needs newer teaching content" | It needs the starting points on the `starting-points` branch of `knowledge_base`, which may not be published yet. `docker compose logs composer` names what is missing. |

## Limits

- One topic, quadratics that can be factorised, and one new-explanation concept, the nature of roots.
- Talking over Tattva has not been tested with loudspeakers in a room. Headphones are safest.
- The voice has been tested with a generated voice, and handwriting with typeset samples. Neither has been tried with real students.
- What Tattva says in conversation is based on reviewed notes, but the wording is the model's own.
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
| [ADR-0001](docs/decisions/0001-live-voice.md), [ADR-0002](docs/decisions/0002-one-call-conversation.md), [ADR-0003](docs/decisions/0003-voice-and-page.md), [ADR-0004](docs/decisions/0004-steps-with-results.md) | Why the voice, the conversation, the shared page and the steps work the way they do |
| [Router check](docs/router-check.md) | How well the models understand requests |
| [Change log](docs/Tattva-Prototype-CHANGELOG.md) | How the design and plan changed |

The prototype builds part of the specification. Where they differ, the prototype design says what was left out.

## Credits and licence

- Live speech: [Kroko ASR](https://huggingface.co/Banafo/Kroko-ASR) community model for English, CC-BY-SA, run with [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx)
- Tattva's voice: [Pocket TTS](https://huggingface.co/kyutai/pocket-tts) by Kyutai, CC-BY-4.0, speaking like recordings from the [VCTK corpus](https://datashare.ed.ac.uk/handle/10283/3443), CC-BY-4.0
- Finding speech in sound: [Silero VAD](https://github.com/snakers4/silero-vad)
- Ink: [perfect-freehand](https://github.com/steveruizok/perfect-freehand). Maths: [KaTeX](https://katex.org).
- Fonts: Kalam, Hanken Grotesk and Lexend

No licence has been chosen for this repository yet.
