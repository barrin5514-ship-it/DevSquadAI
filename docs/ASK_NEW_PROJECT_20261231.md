# Ask: a new project in an old chat (2026-12-31)

A full request for a taco truck app, sent in a chat that began with a dog groomer, came back with booking rules in it. Ask read the whole chat, both for the answer and for "Turn into a project".

- A long message (400+ characters) that opens by asking for a new app, site or similar now starts afresh: only it and what follows reach the model. Messages that change a project keep the whole chat.
- Plans are told to keep saved things on the disk, never only in memory.
- "Turn into a project" had room for 30 rules, so a detailed request lost its last ones. It now has room for 50.

Also in this change: the Activity window keeps its lists open or closed as the owner left them, and remembers it after a reload.

## Checks
- `node --test tests/ask-new-project.test.js tests/live-workspace-ui.test.js`; each new test failed first.
- The real local model with the owner's taco request after a groomer chat: no groomer or booking rules, orders kept on disk, 38 rules in the project.
- Activity window in real Chrome 159 with sample data: closed by clicking, stayed closed after a redraw and a reload, opened again. A live update was covered by the test, not in Chrome.

## Limits
The local model words each plan a little differently and can still leave out a small detail, so the plan should be read before building.
- Full test run: 2,229 of 2,229 passed, in three parallel groups.
