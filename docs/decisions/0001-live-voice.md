# ADR-0001: A live voice conversation

**Status:** Accepted. Whisper and the 0.8 s pause were replaced by [ADR-0002](0002-one-call-conversation.md).
**Date:** 26 December 2026
**Deciders:** the project owner asked for streamed voice with a mute button; the choices below were made while building it

## Context

Voice worked like a walkie-talkie: record, stop, upload, wait. Tattva now leads with voice, so it has to feel like a conversation: tap once, talk, see the words appear, hear the answer, carry on.

What limits the choice:

- Groq's speech service takes whole files. Its documentation lists no streaming connection.
- This Groq account allows 100 Whisper requests a day (read from the reply headers on 26 December 2026). Subtitles made by sending the audio again every second would use that up in a few minutes.
- The speech may be a child's. Audio should leave the laptop only when it has to, and never be stored.
- One person is building this, and the hackathon submission is on 2 to 3 January 2027.

## Decision

The browser streams 16 kHz audio over a WebSocket to the harness. The harness finds where each turn starts and ends, and a small speech model on the laptop writes the words as they are said. When the turn ends:

1. If the laptop's words are a phrase the harness knows, they are used at once. No cloud call is made.
2. Otherwise Whisper on Groq hears the turn again, because it is better with unusual sentences.
3. If Whisper is unreachable or over its limit, the laptop's words are used.

```
microphone ── 64 ms frames ──▶ harness
                               ├ speech detector: start and end of a turn
                               ├ laptop model ──▶ words so far ──▶ subtitle
                               └ end of turn ──▶ known phrase? ── yes ─▶ final words
                                                     └ no ─▶ Whisper ─▶ final words
final words ──▶ /plan (unchanged) ──▶ browser carries it out ──▶ spoken answer
```

The router, its tools and its checks do not change. The conversation only delivers words.

### Messages

| From | Message | Meaning |
|---|---|---|
| browser | binary | 16-bit mono samples at 16 kHz |
| browser | `drop` | forget the turn being heard (muted, or Tattva started speaking) |
| harness | `{"type": "words", "text"}` | the words so far |
| harness | `{"type": "said", "text", "by"}` | the turn is over; `by` is `laptop` or `whisper` |
| harness | `{"type": "nothing"}` | that was a noise, not words |

### Rules

- Muting switches the microphone track off and sends nothing. What was being said is forgotten, not sent.
- Nothing is sent while Tattva is speaking. The browser's own voice is not covered by echo cancellation, so Tattva would answer itself. Escape makes it stop talking. It also stays quiet if the student is already speaking again.
- A turn ends after 0.8 s of quiet, or after 60 s.
- The conversation ends by itself after 5 minutes without speech.
- Only this site may open the connection. A WebSocket is not covered by the browser's usual cross-site rules, so the harness compares the `Origin` with the `Host`.
- An answer to words nobody understood is shown but not spoken, so thinking aloud is not interrupted.

## Options considered

| | A. WebSocket, laptop model and Whisper | B. WebSocket, Whisper only | C. The browser's speech recognition | D. A voice framework (LiveKit, Pipecat) |
|---|---|---|---|---|
| Words while speaking | yes | only by sending audio again and again | yes | depends on the speech provider |
| Cloud calls | none for known phrases | several per sentence | every sentence | every sentence |
| Where audio goes | the laptop; Groq for unfamiliar sentences | Groq | the browser's maker | the provider |
| Works offline | yes | no | no | no |
| Effort | medium | low | low | high |
| Main drawback | about 70 MB more in the image | runs out within minutes at 100 a day | sends a child's voice to another company, and support differs by browser | much more to run and learn in a week |

## Consequences

- Known requests are answered sooner, and voice works without a Groq key.
- ffmpeg and the upload route are gone. The browser already delivers the right format.
- The laptop model writes in steps of a little over a second, so words appear in small groups.
- The laptop model is Kroko's community model, under CC-BY-SA. That needs crediting, and checking again before anything commercial.
- The student cannot talk over Tattva yet. That would need Tattva's voice to play as ordinary page audio, so that echo cancellation covers it. Groq offers a speech model that could do this.

## Revisit when

- the Groq account has higher limits, or Groq offers streaming
- more than a few students talk at once: each open conversation holds a detector and a decoder in memory, on one process
- the app leaves the laptop: the connection then needs signing in, not only an origin check
