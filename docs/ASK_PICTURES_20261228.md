# Making pictures on the Ask page

Status: VERIFIED for the checks below, on the owner's Windows 11 laptop (6 GB graphics card). Owner acceptance is still open.

## What changed
- `src/services/pictures.js`: starts a separately installed ComfyUI on 127.0.0.1, draws three pictures with a second sharpening pass, and closes it when idle (2 minutes), when chat needs the graphics memory, on Stop, and when Dev Squad ends for any reason.
- `src/services/ask-chat.js`: `POST /api/ask/pictures`; the status call says whether picture making is set up.
- `src/app.js`: `GET /ask/pictures/<name>` serves finished pictures to this computer only.
- `src/dashboard/ask.{html,js,css}`: "Make a picture" box, Tall / Wide / Square, open full size, Save.
- `PICTURE_ENGINE_FOLDER` in `.env` turns it on. Blank hides the option.

## Good to know
- Free and offline. No account, no paid worker, no project access.
- Pictures are kept in `data/pictures`, which is not in git. Deleting a chat does not delete its pictures.
- The engine gets no keys or other settings from Dev Squad. ComfyUI's own add-ons are off, and it writes only inside `data/pictures`.
- Two ComfyUI memory features are off because the defaults crashed once in an earlier test. The cause was not proven.
- Descriptions are used as written. There is no content filter.

## Problems found while testing the real page
- The engine froze at start-up: a helper that waited on an input pipe blocked Python on Windows. It now watches the Dev Squad process instead. The simulated tests had not caught this.
- Reloading mid-way lost the finished pictures from the chat. Each one is now saved as it arrives.

## Checks
- `tests/ask-pictures.test.js` (14 tests, the engine is a SIMULATION): the original tests were watched failing before the feature; all pass now.
- Real page and real engine: tall, wide and square pictures, about 30 to 37 seconds each after a start of up to a minute; three in a row without a crash; Stop; reload; a normal chat straight afterwards (the engine closed first); Dev Squad killed mid-picture (the engine closed itself and the finished picture stayed).
- The shared ComfyUI folders were compared before and after: unchanged.

- `npm test`: 1,224 tests, all pass.

## Limits
- Details such as hands and tools can be wrong. Drawing styles come out close to photos, because this is a photo model.
- Another program using the chat model at the same time can slow a picture down or make it fail.
