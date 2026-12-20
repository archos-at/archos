# Voice dictation

A microphone button in the chat composer. The member clicks it, speaks for up
to ten minutes and clicks again, or holds it while speaking and lets go; the
message they would have typed appears where the caret was. The aim is the feel
of a dictation tool: speak naturally, with false starts and self-corrections,
and get clean, punctuated text.

## What is true when it works

- The button sits in the composer's control row, between the paperclip and
  Send, where the thumb ends up.
- While recording with a mouse, the button shows a live waveform of the
  microphone level and the elapsed seconds (`AudioWave`,
  `apps/workspace/ui/components/ui/audio-wave.tsx`). In a composer card under
  28rem the wave folds and the time stays. Under 24rem (a phone, a chat
  beside a document) it is a stop square as wide as the microphone, so a row
  that just fit does not wrap, and the touch strip's pulsing dot on its
  corner says the microphone is open; the time is then in its accessible
  name only. On a touch screen the
  button stays a 44px Stop square, so the row never reflows, and a full-width
  strip above the row (`DictationStrip`) shows the level, the time against the
  ten-minute limit and a progress line; the whole strip is the Stop target.
- Recording stops by itself at ten minutes (`MAX_DICTATION_SECONDS`).
- **Two ways to talk.** A click starts a hands-free recording and the next
  click stops it. A press held for `HOLD_TO_TALK_MS` (400 ms) or longer is
  push-to-talk: letting go stops it. A release while the browser still asks
  for the microphone keeps the recording hands-free, so answering the
  permission prompt never ends it. Keyboard activation (Enter, Space) is a
  click.
- **Escape discards** a recording that is starting or running: no request, no
  message, the composer untouched. Once the audio is on its way, Escape no
  longer reaches it.
- A browser with no microphone API, no supported container, a page that is not
  `https`, or a microphone permission the member denied gets the button
  **unavailable** (`aria-disabled`, dimmed), with the reason on hover and on
  keyboard focus, and, on a press, as a line under the composer: a touch
  screen has no hover, and a disabled button would answer a finger with
  nothing.
- Chromium and Firefox record WebM/Opus (Firefox also Ogg); Safari records
  MP4/AAC, sent as `m4a`. A browser offering none of them gets the disabled
  button.
- German and English mixed in one sentence come back as spoken. **No language
  is ever sent to the provider.** The UI language picks only a wording hint.
- The text is inserted at the caret, or appended when the composer never had
  one. A selection is not replaced; the transcript goes after it. Existing text
  is never overwritten.
- Fillers (`äh`, `ähm`, `öhm`, `uh`, `uhm`, `erm`, `hmm`, `umm`) are removed.
  `um` is removed only where the German preposition cannot stand: opening a
  sentence before a comma ("Um, I think …") or as an aside between commas.
- **The transcript is written up.** A fast model (`DICTATION_POLISH_MODEL`,
  default `openai/gpt-oss-120b`, routed to Cerebras, Groq or SambaNova by
  latency, zero data retention kept) gets the cleaned transcript with a short
  prompt that says it is speech: it applies self-corrections ("nein, ich meine
  …", a restated attempt replaces the whole abandoned one), fixes punctuation
  and misheard building terms, writes numbers as typed, applies spoken
  punctuation, turns a spoken enumeration into a list, and keeps the language
  mix, the register and the meaning. It never answers what was dictated. Fewer
  than four words skip it. The rules follow Wispr Flow's documented behaviour
  (its prompt is not public); its budget is the target: text back within
  700 ms of the end of speech.
- **The Small model stands behind it.** When the fast model has not answered
  within 1.5 s, or failed, the organization's Small model starts beside it
  (`provider.sort: latency`) and the first usable write-up wins. On 2026-12-02
  the Small model alone (`openai/gpt-6-luna`, whose only zero-retention
  endpoint is Azure) ran 5.6 s into its deadline on a 41-word dictation (trace
  `e86ddc4aa541d19c716f19a1f35fafc0`). An organization's own key writes up on
  its own Small model only.
- **It continues what is already there.** The write-up gets the draft before
  the caret (its last 1,500 characters), masked by the composer's own chat
  screening (`useChatScreening`) in the browser before it is sent, so an IBAN
  or a social-security number in the draft reaches no model. A dictation into
  the middle of a sentence starts in lower case and keeps the draft's
  language and register.
- **Reasoning is kept low:** `reasoning: {effort: low}` on the fast model,
  `minimal` on the Small one, excluded from the reply; a model that refuses the
  setting is asked once more without it.
- **The plain transcript always stands behind it.** When both models fail, run
  past the deadline (3 s plus 0.01 s a word, at most 12 s), are cut off, return
  nothing, or change the word count beyond half to one and a quarter of the
  transcript (plus six words), the deterministic cleanup is inserted instead
  (`polished: false`).
- **A dictation is transcribed while it is spoken.** The recording is cut into
  parts at a pause once a part is 10 s long (`PART_MIN_MS`; a pause is 350 ms
  under a fifth of the part's loudness), and at 25 s regardless
  (`PART_MAX_MS`). Each part is only transcribed (`polish: false`) as soon as it
  closes, all of them in parallel. On Stop the last part goes up with the plain
  transcript of the earlier ones (`previous`) and the masked draft
  (`context`), and the whole dictation is written up once, so a list spoken
  across parts is still one list and Stop waits only for the last few seconds.
  A part the meter heard nothing in is not sent. A part that failed is tried
  once more at the end; a second failure fails the dictation and inserts
  nothing (`dictation-parts.ts`).
- **The transcription is hedged.** When the primary model has not answered
  after 2.5 s plus a tenth of the audio's length, the fallback starts beside it
  and the first transcript wins; a primary that fails starts the fallback at
  once.
- **Keyboard:** Ctrl/⌘ + Shift + Space in the message field works like the
  button: a tap toggles, a hold is push-to-talk.
- Silence inserts nothing.
- Every failure is the composer's usual inline error. The message is never
  cleared, and the chat is never affected.
- Nobody is billed for dictation and no budget ever blocks it. The real cost,
  with the seconds of audio, is on the ledger, and Platform → Overview names
  the share of cost that was voice input.
- The transcript is not screened for „Sensible Daten" when it comes back: it
  lands in the composer as is, and is screened at send like typed text (the
  composer's hold, then the chat socket's mask). The audio itself reaches the
  transcription model unscreened (zero data retention on the platform's key,
  the provider's own policy for an office on its own key), so dictation is one
  of the doors the
  [ADR-0086 chat amendment](../adr/0086-uploads-are-screened-locally-and-matches-wait-in-quarantine.md#amendment-2026-10-02-chat-messages-are-screened-too)
  lists under "Neutral", outside chat screening. The draft it is given as
  context is masked first, so the write-up adds no unscreened door.

## How a recording travels

```
Browser (features/dictation)          BFF (lib/dictation)                 Python (agent_host/routes/dictation.py)        OpenRouter
───────────────────────────           ───────────────────                 ────────────────────────────────────        ──────────
MediaRecorder, ≤10 min, 32 kbit/s
level meter: silent? → stop here
POST /api/dictation (multipart) ──▶  session, DICTATION_LIMIT,
                                      size ≤16 MB, format check
                                      POST /v1/dictation (JSON, ──────▶   internal token; org credential (BYOK
                                      internal token, org, user)          or platform, pinned ZDR); provider
                                                                          limiter slot; primary, then
                                                                          fallback only on failure ──────────▶  /audio/transcriptions
                                                                          clean_transcript (fillers, silence)
                                                                          polish_transcript: fast, then Small ▶  /chat/completions
                                                                          ledger: activity=dictation, audio_seconds
                                      ◀── { text } or error code ◀───────
insertTranscript at caret ◀──────────
```

| Concern | Owning code |
|---|---|
| The button and its states | `apps/workspace/ui/features/dictation/components/DictationButton.tsx` (`DictationButton`, presentational `DictationControl`) |
| The phases and every move between them, the ten-minute stop, hold to talk, Escape, the silence gate, discarding parts | `apps/workspace/ui/features/dictation/lib/dictation-machine.ts` (an XState machine, ADR-0179) |
| The microphone, the recorder and the request the machine drives | `apps/workspace/ui/features/dictation/hooks/use-dictation.ts` |
| The bounds that keep the button from getting stuck: two minutes for a microphone that does not answer (a second press cancels sooner), two seconds for a recorder that does not report its stop, one second for a permission query that does not answer | `MICROPHONE_ANSWER_LIMIT_MS` and `STOP_LIMIT_MS` in `apps/workspace/ui/features/dictation/lib/dictation-machine.ts`; `PERMISSION_QUERY_LIMIT_MS` in `apps/workspace/ui/features/dictation/lib/recording-support.ts` |
| A recorder that hangs: a WebM recording is taken in one-second slices so a forced finish still holds what was said (MP4 is not sliced: Safari's slices have not been through the transcription); a forced finish with no audio on a recording the meter heard speech in says it could not be saved (`dictation.errors.notSaved`) | `RECORDER_TIMESLICE_MS` and `sliced` in `apps/workspace/ui/features/dictation/hooks/use-dictation.ts`; the `forced` state and `heardSpeech` in `apps/workspace/ui/features/dictation/lib/dictation-machine.ts` |
| Which browsers can dictate, and why not | `apps/workspace/ui/features/dictation/lib/recording-support.ts` |
| Where the text goes | `apps/workspace/ui/features/dictation/lib/insert-transcript.ts` |
| Bounds shared by both sides | `apps/workspace/bff/dictation/contract.ts` |
| The BFF route and service | `apps/workspace/app/api/dictation/route.ts`, `apps/workspace/bff/dictation/service.ts` |
| The provider call, models, fallback, ledger row | `apps/agent-host/src/agent_host/routes/dictation.py` |
| Filler removal and silence phrases | `apps/agent-host/src/agent_host/routes/_dictation_text.py` |
| The write-up: prompt, fast model and Small fallback, reasoning, deadline, plausibility check | `apps/agent-host/src/agent_host/routes/_dictation_polish.py` |
| Parts of a recording: where one ends, the transcript before the last one, context and retry | `apps/workspace/ui/features/dictation/lib/dictation-parts.ts` |
| The keyboard shortcut | `apps/workspace/ui/features/dictation/lib/shortcut.ts` |
| The draft as context, masked | `readDictationContext` in `apps/workspace/ui/features/layout/components/input-area/use-input-area-controller.tsx` |
| The composer's side | `apps/workspace/ui/features/layout/components/InputArea.tsx` (`handleTranscript`) |
| Preview | `/dev/dictation` |

The facade is `apps/workspace/ui/features/dictation/index.ts`; the composer
imports nothing else from the module. There is no new deployable and no feature
flag.

## The decision: a transcription endpoint, not a chat model

Two ways were on the table:

- **A. A dedicated transcription endpoint** (`/audio/transcriptions`). It is
  documented, takes the browser's own containers, returns the duration and the
  cost, and does not take instructions from the audio.
- **B. A chat model given the audio**, which could transcribe and clean up in
  one call. Its browser-format support, duration reporting and mixed-language
  quality are unverified, and it may paraphrase or follow an instruction spoken
  into the microphone.

**A is built, followed by a text-only write-up.** Filler removal stays
deterministic (`clean_transcript`), so it never depends on a prompt. What it
cannot do, self-corrections, punctuation, lists and misheard terms, is done by
a fast model on the *text*, not the audio: the transcription stays the
documented endpoint with its duration and cost, and the write-up is bounded by
a word-count check and falls back to the plain transcript. That is B's benefit
without its risks.

## Models and fallback

| Variable | Default | |
|---|---|---|
| `DICTATION_MODEL` | `elevenlabs/scribe-v2` | Primary model |
| `DICTATION_FALLBACK_MODEL` | `openai/whisper-large-v3-turbo` | Started when the primary failed or is slow (`hedge_after`); empty switches it off |

These are environment variables, like `SUMMARY_LLM_MODEL`, because dictation
is not an agent group: Platform → Models validates a group's model against chat
requirements, and a transcription model meets none of them. Making it
admin-selectable needs an audio requirement in `validateModelForGroup` first.

On the platform's key the request is pinned to zero data retention, as for every
model the platform fixes (`openrouter.PLATFORM_FIXED`), so **a dictation model
must have a ZDR endpoint**: check `GET https://openrouter.ai/api/v1/endpoints/zdr`
before changing either variable. On OpenRouter the body is JSON with
`input_audio`.

An organization on its own OpenAI-compatible key follows its own policy and is
sent that provider's own model names (`OWN_KEY_MODELS`: `gpt-4o-transcribe`,
then `whisper-1`) in the provider's multipart contract, because the defaults
above are OpenRouter ids. A custom provider without those models, and Azure
OpenAI's deployment paths, fail as `transcription_failed`.

### Why these two: the live test

Run on 2026-10-08 against OpenRouter with the platform's ZDR pin, through the
route's own `_attempt` and `clean_transcript`. **The ten clips were synthetic**:
ElevenLabs multilingual TTS (one male voice) reading mixed German and English
sentences with written-in fillers, transcoded to WebM/Opus and MP4/AAC at
64 kbit/s the way the browsers record. Synthetic speech is cleaner than a
person in an office, so this ranks the models; it does not prove real-world
quality.

| Model | ZDR endpoint | Succeeded (pinned) | Mixed DE/EN | Cost, 10 clips | Latency |
|---|---|---|---|---|---|
| `elevenlabs/scribe-v2` | ElevenLabs | 10/10 WebM, 10/10 M4A | Kept every sentence as spoken | $0.0014 | ~1.2 s |
| `openai/whisper-large-v3-turbo` | DeepInfra, Groq | 10/10, 10/10 | Kept, more misspelt German terms ("Brandebschnitt", "Baupalizai") | $0.0003 | ~3.5 s |
| `openai/whisper-large-v3` | DeepInfra, Together, Groq | 5/10 (404s) | Kept | $0.0015 (5 clips) | ~1.1 s |
| `deepgram/nova-3` | Deepgram | 10/10 | **Dropped the German half** of mixed sentences, or returned nothing | $0.0033 | ~0.5 s |
| `mistralai/voxtral-mini-transcribe` | Mistral | 0/10 (404) | — | — | — |
| `openai/gpt-4o-transcribe` | **none** | 0/10 (404 under the pin) | — | — | — |

What it settled:

- **Fillers:** Scribe and Whisper Turbo both write `äh`, `ähm`, `um` and `uh`
  into the transcript. `clean_transcript` removed every one in all twenty
  outputs. The requirement rests on the cleanup, not on the model.
- **Pricing:** both report `usage.cost` and `usage.seconds`. Scribe is about
  $0.00003 per second of audio, so a one-minute dictation costs about $0.002. The write-up adds one short Small-model call.
- **Formats:** WebM/Opus and MP4/AAC (sent as `m4a`) both work on both models.
- **Silence:** pure silence returns nothing; Scribe writes `[pause]` over room
  noise, which the cleanup now strips with any other short bracketed
  audio-event tag.

## Cost: recorded, never billed

The backend books each successful transcription as a ledger row with
`activity = 'dictation'`, `agent_group = 'dictation'`, the provider's reported
`cost_usd` and `audio_seconds` (the provider's duration, else the browser's
measurement). The BFF then:

- prices it at nothing (`UNBILLED_USAGE_ACTIVITIES` in `recordUsageEvents`), and
  migration 0107's CHECK refuses a dictation row with a price, so a later writer
  cannot bill it by mistake;
- keeps it out of `llm_usage_rollups` (`buildRollupIncrements`), which is all a
  budget reads, so dictation can never block anyone.

What bounds the spend instead is the per-member `DICTATION_LIMIT` (120 an hour,
6 a minute) and the provider limiter. An organization on its own key pays its
provider for dictation like for every other call; the agent bills it nothing.

Tenant-facing usage views read the ledger, so a dictation row shows there with
0 credits. Its tokens are counted in those views and in no budget.

## Still unverified

Each item stays marked here until it is tested.

- **Real voices.** The live test used synthetic speech. Mixed German and
  English quality on about ten real clips (different speakers, an office
  microphone, an Austrian accent, a switch mid-sentence) is still open. The
  failure to look for is a model translating or dropping the other language,
  which `deepgram/nova-3` did even on clean synthetic audio.
- **Whether a model drops fillers on its own** with natural hesitation (the
  synthetic fillers were read out as words). It no longer matters for the
  requirement, since the cleanup removes them either way.
- **Whether OpenRouter forwards the wording hint.** It is sent as
  `provider.options.<openai|groq>.prompt`. OpenRouter documents that path for
  Groq only, and Scribe has no slot for it. No observable effect was tested.
- **The silence floor** (`SILENCE_RMS = 0.01`) against real microphones,
  including a quiet one. Set too high, it drops quiet speech without a word.
- **Safari end to end.** The MP4/AAC container was tested against the
  provider; recording in a real Safari was not.
- **An organization's own OpenAI key** (`OWN_KEY_MODELS`, multipart) was not
  tested against `api.openai.com`.
- **The write-up on real dictations.** The prompt and the word-count bounds
  are unit-tested with a stubbed model only. Still open: how the default Small
  model handles a long, rambling German–English dictation, and whether the
  bounds reject a legitimate heavy self-correction.
- **Ten-minute recordings end to end.** The provider timeout grows with the
  recording (25 s plus a fifth of its length, at most 120 s); a ten-minute
  WebM/Opus file at 32 kbit/s is about 2.4 MB. Not yet sent to the provider.

## What fails how

| Situation | Code | What the member sees |
|---|---|---|
| Rate limit reached | 429 | "Too many recordings in a short time …" |
| Recording over 16 MB | 413 | "The recording is too large to transcribe." |
| No credential configured | 503 (`transcription_not_configured`) | "Voice input is not available right now." |
| Both models failed, timeout, backend down | 502 (`transcription_failed`) | "The recording could not be transcribed. Your message is unchanged." |
| Silence, or a hallucinated subtitle credit | 200, empty text | Nothing |
| The write-up failed or went astray | 200, `polished: false` | The plain transcript, fillers removed |
| Escape while recording | none, nothing is sent | Nothing; the composer is unchanged |
