# Fixes after the first real build from Ask

Status: PARTIALLY VERIFIED. The checks below passed with simulated build workers. No real worker has used the new check or the returning-visitor guidance yet, and owner acceptance is open.

## What changed

1. **Same-name chats.** Each chat in Ask shows when it was last used and the last thing asked. The plan screen names the chat it was written from and warns when another chat has the same name. Chats from before this change have no time until they are used again. (`src/dashboard/ask-chats.js`)
2. **Returning visitors.** When project files keep something on the device (service worker, cache, local storage, IndexedDB), all three workers are told to handle people who already have an older version, and to check a case that starts from it. This is guidance, not a gate, so it cannot block a build. (`returningVisitors` in `src/services/studio-rulebook.js`)
3. **Check my changes.** When files change after the team approved the work, the Build page lists them and offers one button instead of a Keep it that would be refused. It skips the Builder: the Tester and Reviewer are told what changed, and every saved test runs again. A real problem goes to the Builder as usual. The changes are added to the project history, so Undo and Retry keep working. (`src/services/hand-edits.js`, retry mode `check`)
4. **Plans from short chats.** Found while testing: the local model could repeat itself until it ran out of room, so the plan failed after about 80 seconds, every time. A repeat penalty, list limits and separate instructions fixed it. The same chat now takes about 7 seconds. (`src/services/ask-plan.js`)

## Checks

- `tests/hand-edits.test.js` (8), `tests/ask-chat-list.test.js` (4), one new page test in `tests/conversation-ui.test.js`, and a stronger plan request test.
- Practice copy on port 3100, real pages and engine, simulated workers: two files were changed by hand, **Check my changes** ran the Tester and Reviewer only, both received the file names, and **Keep it** then finished the work.
- That run showed the notice hiding its own button. The layout was fixed and looked at again.
- Four chats, two short and two long, were planned with the real local model. All gave complete plans in 6 to 13 seconds.
- Ask was viewed at phone and desktop width.
- `npm test`: 1264 tests pass, none fail.

## Limits

- Work approved before this change has no saved file list, so its notice can name only files the team wrote.
- Dev Squad cannot tell who changed a file. If an AI tool made the change and the same AI is the Reviewer, it reviews its own work. Choose a different Reviewer in that case.
- A plan can still contain odd checks. The owner should read it before **Build it**.
