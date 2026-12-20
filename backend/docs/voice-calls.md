# Voice calls on /voice

## Render setup

Use the backend web service that serves the frontend's API base. For an existing service, add new secrets in its Environment panel. Render ignores newly added `sync: false` values during Blueprint updates. See [Render Blueprints](https://render.com/docs/blueprint-spec). Never put keys in Vite variables, source control or browser storage.

| Backend variable | Purpose |
| --- | --- |
| `FISH_AUDIO_API_KEY_1`, `FISH_AUDIO_API_KEY_2`, `FISH_AUDIO_API_KEY_3` | Set at least one for Fish. Empty and duplicate values are ignored. |
| `MURF_API_KEY` | Optional Murf Falcon 2.1 streaming output. Pooja, Rachna and Pranav correspond to the three agents. Devanagari selects Hindi and other text uses Indian English. |
| `GEMINI_VOICE_API_KEY` | Dedicated Google key for voice. If absent, the backend uses its existing Gemini pool. |
| `FISH_AUDIO_TTS_MODEL` | Defaults to `s3-pro-free` for testing. Verify model access, costs and usage terms before production. |
| `FISH_AUDIO_VOICE_SARASWATI` | Optional authorized Fish voice reference for Saraswati. Gemini uses Aoede. |
| `FISH_AUDIO_VOICE_LAKSHMI` | Optional authorized Fish voice reference for Lakshmi. Gemini uses Kore. |
| `FISH_AUDIO_VOICE_MADHAV` | Optional authorized Fish voice reference for Madhav. Gemini uses Charon. |

An unset voice reference uses the Fish default. Set three distinct reference IDs for three distinct Fish voices. API keys are shared across agents. The pool skips rejected credentials briefly. Adding more credentials does not replenish the team's balance. Check [Fish TTS](https://docs.fish.audio/features/text-to-speech) and [realtime transcription](https://docs.fish.audio/api-reference/endpoint/websocket/asr-realtime) access separately.

## Rollout and behavior

1. Deploy the backend with a single instance and HTTPS. Allow the frontend origin and forward WebSocket upgrades on `/api/v1/tts/live`. Disable proxy buffering for `POST /api/v1/tts/stream`. Tickets and active call limits live in process memory. Multiple instances need shared atomic session storage or equivalent session routing and admission control.
2. Deploy the frontend pointing to that API. Sign in, visit `/voice`, select an agent and Fish Audio, open voice chat and select Live call. Allow microphone access. Speak after the live or fallback input status appears.
3. Live input sends 40 ms frames of mono 16 kHz PCM to Fish via the backend. A 30-second single-use ticket comes from authenticated `POST /api/v1/tts/live-ticket`. The client sends it in the first socket message. One live socket is allowed per user for up to 40 minutes.
4. If the Fish stream disconnects or lacks credit, the browser detects pauses locally and sends each following spoken turn as WAV to Gemini. Repeat an unfinished utterance after a disconnect. This fallback has no interim transcripts. Mute disables microphone tracks. End session releases the microphone and cancels outstanding speech.
5. Replies use the existing chat service. Fish and Murf output can fall back to Google before audio begins. A failed stream that already started is never replayed automatically. Browser speech is the last backup when available. Providers can bill independently. Browser speech may use the device vendor's cloud service.
6. Verify Hindi and English on each agent, speak over the reply, mute and unmute, then end. Confirm the mic indicator disappears. Check the actual output provider using the `X-Voice-Provider` response header. Measure from end of user speech to audible reply separately from TTS time to first byte. Avoid recording tokens, audio or transcript contents in logs.

## Local verification

Install backend and frontend dependencies and Google Chrome. Use a Node version supporting experimental module mocks. The browser smoke test uses fake microphone audio, authentication, chat and speech providers with real React, Express, WebSocket and Web Audio paths. It does not verify live credits or voice quality.

From `backend` run

```sh
node --experimental-test-module-mocks --test src/routes/tts.routes.test.js src/routes/voiceStream.test.js
npm run test:voice-call
npm run build
```

From `frontend` run

```sh
npm test -- VoiceChatPage voiceLive
npm run build
```
