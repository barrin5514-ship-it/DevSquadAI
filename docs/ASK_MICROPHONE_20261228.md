# Microphone button on Ask and Build

Status: PARTIALLY VERIFIED on the owner's Windows 11 laptop. A real person speaking into the real microphone has not been tried yet. Owner acceptance is still open.

## What changed
- `src/dashboard/microphone.js`: a Talk button shared by Ask and Build. The words go into the message box; nothing is sent. Stops by itself after three minutes.
- `src/services/speech.js`: passes the recording straight to Whisper (whisper.cpp build b5907, model `ggml-small.en-q5_1`, English) and returns the text. The recording is never saved or sent off this computer.
- `src/services/ask-chat.js`: `GET` and `POST /api/ask/speech`.
- `SPEECH_ENGINE_FOLDER` in `.env` turns it on. Blank hides the button.

## Checks
- `tests/ask-speech.test.js` (8 tests, the speech program is a SIMULATION): all 8 failed before the feature and pass after it.
- Real Whisper with a computer voice: a 3-second and a 15-second recording came back word for word, in 3 to 7 seconds while other tests were running.
- Real pages, with that recording standing in for the microphone: Ask kept the typed text and added the spoken words. Build kept listening through a forced redraw and filled the right box. Nothing was sent.
- Whisper invents phrases from near-silence, so quiet recordings and bracketed phrases are reported as "No speech was heard".

- `npm test`: 1,224 tests, all pass.

## Limits
- English only. Accents, background noise and quiet voices are untested.
- The browser asks for microphone permission the first time.
