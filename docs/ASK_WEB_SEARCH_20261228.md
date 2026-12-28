# Free web search on the Ask page

Status: VERIFIED for the checks below, on the owner's Windows 11 laptop. Owner acceptance is still open. Nothing committed.

## What changed
- `src/services/web-search.js`: Exa finds pages, Parallel is the backup and finds pictures and YouTube videos. No account or key. Only the search words are sent.
- `src/services/ask-chat.js`: with `web: true`, search first, then give the results to the local model. No results means an error, not a guess.
- `src/dashboard/ask.{html,js,css}`: "Search the web" box (off by default), links, picture and video tiles.
- `src/app.js`: the Ask page may load pictures from secure websites. Scripts and connections stay limited to Dev Squad.

## Checks
- `tests/ask-web.test.js` (10 tests, search and model are fixtures): 9 of 10 failed before the feature, all pass after it.
- `npm test`: 1,063 tests, 1,061 pass. The 2 failures also appear in earlier runs: the "displayed team proposal" screen test and the "real Windows MXC" npm test. This run came before the small dead-video change.
- Real page, real local model, real searches: pictures, videos, a current sports result, a follow-up ("How old is he?" was searched with the right name), a plain offline hello, reload of saved chats, and a 390-pixel-wide window.
- Repeated on the live app after a restart. One dead YouTube video showed a grey tile, so dead videos are now hidden.

## Limits
- The free services have short-term limits and can change or stop. When both fail, Ask says so.
- The model is small. It can misread pages or cite the wrong one, so check the links for anything important.
- Videos open on YouTube; they do not play inside Ask.
- Losing the internet mid-search was only tested with fixtures.
## Optional Exa key (added later the same day)
Status: PARTIALLY VERIFIED. A real, working key has not been tried; the owner adds it.
- `EXA_API_KEY` in `.env` is read at startup and sent only to Exa. The Ask page is told only whether a key is set. The key joins the list of private values blanked out of saved text.
- If the key is refused or its credit runs out, Ask says so and uses the backup search.
- Checks: 5 new tests failed before the change and pass after it. `npm test`: 1,068 tests, 1,066 pass, same 2 older failures. In a throwaway server a made-up key was refused by the real Exa service, Ask explained it, and the backup answered. The live app was restarted without a key.
