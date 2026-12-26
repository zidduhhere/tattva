# ADR-0002: One model call for a spoken conversation

**Status:** Accepted. The voice, interruption and what the model sees of the page are changed by [ADR-0003](0003-voice-and-page.md)
**Date:** 26 December 2026
**Deciders:** the project owner chose gpt-oss on Groq in place of Llama, one call for each turn, and the pipeline below. The numbers and checks were chosen while building it.
**Replaces:** in [ADR-0001](0001-live-voice.md), hearing a sentence again with Whisper, and the 0.8 s pause

## Context

Tattva could carry out commands but could not talk. Anything else ended in "I didn't understand that", because every reply had to be one of the app's actions. An unusual sentence also went through three steps after the student stopped: a 0.8 s pause, Whisper, then a language model.

## Decision

```
microphone ── 64 ms pieces ──▶ harness
                               ├ voice detection ─┐
                               └ live words ──────┴▶ turn manager
turn starts ──▶ what is on screen, and the student's progress, are fetched
0.35 s pause ─▶ the words are finished off, and the answer is begun
0.6 s pause ──▶ the turn is over, and the answer is sent
answer = known phrase ──▶ its actions, with no model
       | otherwise ─────▶ gpt-oss-120b, then gpt-oss-20b ──▶ words to say, or tool calls ──▶ checks
```

- **The live words are final.** On 24 generated sentences in an Indian and a British voice, the speech model in the harness got 23 exactly right, and finishing the words took about 23 ms. Sound no longer leaves the laptop.
- **The model either talks or calls tools**, using Groq's tool calling. The tools are those in `tools.json`. A request for two things may take two calls.
- **Replies are not streamed.** The whole reply arrives about 40 ms after its first word, and it has to be checked before it is spoken.
- **A sentence that sounds unfinished** ("I think it's…") is given 1.5 s, and nothing is asked until it ends.
- **If the student goes on after a short pause**, the answer already begun is thrown away.

### What the model is told

The words on screen, the reviewed notes for the skill, which skills the student can do or should go over, and the last six exchanges about the same question. It is not told the student's name or id, their working, or the answer to an open question. It isn't given the worked example until the question is over.

### What is checked before Tattva speaks

These are rules in code, not only instructions, because in the first test the model told a student that their answer "sounds like the right pair".

| A sentence that… | What happens |
|---|---|
| says work is right or wrong, before the marker has | the reply is replaced: "I can't judge that by ear…" |
| gives a value of x or a factor while the question is open | it is left out |
| has a number that isn't in the question, the notes or the conversation | it is left out |
| teaches something while the question is open | it is said, and the question counts as done with help |

If the help can't be recorded, it isn't said.

## Result

With generated voices, 11 of 14 answers were ready 0.7 to 1.1 s after the last sound, including the 0.6 s pause. The slowest took 2.8 s: the large model was over its limit, so the small one answered, with two tools.

## Consequences

- The wording of an explanation given in conversation is the model's own. It is based on reviewed notes, but no one has reviewed the sentence. The checks catch verdicts, answers and stray numbers. They don't catch every loose statement.
- The checks look for known wordings, so an unusual one can get through, and a harmless sentence is sometimes left out.
- Groq allows this account 10 requests a minute, 100 a day and 8,000 tokens a minute for each of the two models. A turn that isn't a known phrase uses at least one, and one that is thrown away counts too.
- Without a Groq key, Llama still turns requests into actions, but can't hold a conversation.
- The student still can't talk over Tattva.

## Revisit when

- it has been tried with real students' voices
- the Groq account has higher limits
