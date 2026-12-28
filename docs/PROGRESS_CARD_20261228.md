# Progress card and finish screen (2026-12-28)

The chat used to print every saved event as its own line. Each run is now one card.

## What changed
- `src/dashboard/conversations.js`: events between two owner messages go into one card with
  three steps (build, test, second opinion), times from saved events, and a moving bar that
  only means "working" (no made-up percentage). All records stay under "Show technical details".
- Finished work shows See my page, Ask for a change and Keep it. Keep it is the existing
  owner acceptance request, renamed; the server checks behind it are unchanged.
- Plain status and button words, for example "Ready for you" and "Try testing again".
- `src/dashboard/preview.js`: `open()` lets See my page start the existing static preview.
- `src/dashboard/workspace-shell.js`: opening a tool section no longer closes the preview
  or log section again.
- `src/dashboard/dashboard.css`: card styles; animation stops for reduced motion.

## Rules the card follows
- "Tests passed" and "found no problems" appear only when that run saved such a result.
- A step finished in an earlier try says so. Paused, stopped and failed runs show no bar.
- Questions for the owner stay visible outside the folded records.

## Checks
- `node --test tests/conversation-ui.test.js`: 54 of 55 pass (the failure predates this work).
- `node --test tests/workspace-shell.test.js`: 8 of 8 pass.
- Real interface, saved builds: finished, retried and paused chats, and a 390 px window.
  No browser errors. See my page opened a real saved page; Ask for a change moved to the
  message box.
- The working view and live step change were checked by replaying saved events in the
  browser. This is a SIMULATION, not a live AI run.
- Full suite: `npm test`, 1,076 of 1,078 pass. The two failures predate this work: "displayed team
  proposal requires no second consent control..." and "real Windows MXC executes npm test...".
- The committed version leaves out older unsaved edits in the same files; its own
  conversation and shell tests pass 62 of 62.

## Not checked
- A new live build with the card on screen (only the owner's Send starts one).
- Keep it was not pressed on a real build; acceptance belongs to the owner. Its request is
  covered by a test.
