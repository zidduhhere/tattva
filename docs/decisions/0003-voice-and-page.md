# ADR-0003: A natural voice, and the page as a second input

**Status:** Accepted
**Date:** 26 December 2026
**Deciders:** the project owner asked for a more natural voice, and for OpenAI's Skydive approach with the student's voice and canvas as inputs, the canvas shared only while the student is using it. The models, numbers and checks were chosen while building it.
**Replaces:** in [ADR-0001](0001-live-voice.md), the browser's own voice; in [ADR-0002](0002-one-call-conversation.md), "the student still can't talk over Tattva" and "it is not told their working"

## Context

[Skydive](https://openai.com/index/meet-skydive/) sends a live video feed of the screen and the user's voice straight into one model, so it can act while the user is still talking and be interrupted at any time. OpenAI offers it inside the ChatGPT desktop app, and we found no API for it. [MiniSkydive](https://github.com/MiG-NJU/MiniSkydive), an open version, gets close with separate parts: streaming speech recognition, pictures of the screen when it changes, and an ordinary model that takes pictures.

Tattva already had the first part. Its limits are Groq's free plan and the rule that no model marks work.

## Decision

### Voice

Pocket TTS runs in the harness. It says one sentence at a time and sends the sound as it is made. The harness starts on the first sentence as soon as the reply is known.

| Option | First sound, on this laptop in Docker | Why or why not |
|---|---|---|
| **Pocket TTS** (Kyutai, CC-BY) | 0.3 to 0.6 s | the soonest to be heard; takes its voice from a short recording |
| Kokoro (Apache 2.0) | 0.7 to 1.3 s | good, but slower, and skipped digits and "Here's" as we set it up |
| Supertonic 3 | 0.6 to 1.3 s | gives nothing until the sentence is finished |
| Orpheus on Groq | not tried | the free plan allows 3,600 tokens a day, a few minutes of speech |

Speed was measured. How natural each one sounds is for a person to judge.

### Talking over Tattva

The voice is now ordinary page sound, which Chrome can cancel out of the microphone, so the microphone stays on. When Tattva hears something it gets quieter. If that turns out to be words, it stops. If it was a noise, or its own words coming back, it carries on.

### The page

- The page is shared only during a voice conversation, and only after the student draws, rubs out, types or moves the graph. A small eye beside the mute button shows it.
- Typed lines and the graph are shared as words. A picture is made only for a drawing: the visible page, with the new ink in blue.
- The harness keeps only the newest page, in memory, for at most a minute, and forgets it once it has been used in an answer. A picture goes to Groq with the next question that needs a model.
- `qwen/qwen3.8-27b` answers when there is new ink. Otherwise `gpt-oss-120b` does.
- If the pen is down when the student stops talking, the answer waits up to 3 s for it.
- Looking is not marking. The model may not say a step is right or wrong, and the same checks in code apply as before.

### What differs from Skydive

| Skydive | Tattva |
|---|---|
| continuous video of the whole desktop | one picture of the page, after a drawing |
| sound goes into the model | words go into the model |
| acts while you are talking | starts the answer in your first short pause |
| controls any app | uses only Tattva's own tools |

## Result

With generated voices, an answer about a drawing was ready 1.4 to 1.5 s after the last sound, and other answers after 0.7 to 1.1 s. The voice started 0.25 to 0.66 s later. Asked "What does this point mean?" with the lowest point of the curve circled, it answered that this is the vertex. In a real browser it stopped when talked over and answered the interruption.

## Consequences

- Groq's free plan allows about two pictures a minute. When they are used up, `gpt-oss-120b` answers and is told that it can't see the drawing.
- The harness uses about 800 MB of memory, and its first build downloads about 100 MB more.
- The highlighted word in the subtitle is an estimate.
- Chrome's echo cancelling has not been tested with loudspeakers in a room. Headphones are safest for a demo.
- Tattva doesn't speak unless spoken to. Remarks about every drawing would interrupt thinking and use up the pictures.

## Revisit when

- it has been tried aloud with real students
- the Groq account has higher limits, so that every pause can include a picture
- a model that takes live sound and pictures together fits the budget
