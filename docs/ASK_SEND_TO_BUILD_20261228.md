# Ask: turn a chat into a project

Status: PARTIALLY VERIFIED. The checks below passed, including one small real build started by the owner. Owner acceptance is still open.

## What it does

1. **Turn into a project** on the Ask page has the local model write the chat up as a plan. Nothing is created.
2. **Check the plan** shows the name, description, must-haves, checks, open questions, team and folder. All of it can be changed, and changes are kept with the chat.
3. **Build it** creates the project and starts the chosen team. This is the owner's Send, so it can use paid DeepSeek, also as a stand-in for an unavailable worker.

## How it works

- `src/services/ask-plan.js`: the instructions and fixed format for the written plan. `POST /api/ask/plan` contacts local Ollama only.
- `src/services/plan-build.js`: `POST /api/console/studio/plan-builds` uses the existing project, team, proposal and run steps, so folder locks, Stop, stuck detection, no-self-review and usage tracking apply as usual.
- Pressing **Build it** twice, or again after a lost answer, joins the first build. If starting fails after the project was made, trying again uses that project.
- Questions left empty are passed on as "Not decided yet".
- Every plan opens with the same stated goal, so a word such as "repairs" cannot make Dev Squad treat a new build as a bug fix. A test caught this.

## Checks

Windows 11, real Ask page, real local model (`my-ai-fast`), **simulated build workers**, throwaway data on port 3100.

- A made-up bike shop chat was written up in about 10 seconds. Every price, hour, limit and exclusion was kept, including a price changed later in the chat.
- An answer typed on the page survived a refresh and reached the saved task.
- A folder that is not allowed was refused with a message, and nothing was created.
- **Build it** made one project, opened its Build page and gave the simulated Builder the whole plan.
- The plan page was looked at in a normal and a phone-width window.
- After a refresh, Ask reopens the chat that was open. On an empty chat the button explains what is missing.
- One real build, started by the owner: a small calculator page. DeepSeek built it, Codex tested it, one problem was found and repaired, and Claude Code reviewed it. The finished page was then used by hand: sums, rounding, bad input and Reset were right. DeepSeek cost about $0.03.
- `npm test`: 1,251 tests pass, none fail.

## Problems found and fixed

- **Creating a project could fail at random.** Windows can lock a new file for a moment, and the setup step gave up at once (`EPERM` on rename). This failed three tests in one full run. It now waits and retries like other file saves (`tests/busy-file.test.js`).
- **Plans left out details and contained wrong sums.** The instructions were rewritten, and a check containing a decimal amount the person never gave is now dropped. Tried on two chats.

## Limits

- Only one small real build has been run from a plan. It was started from a chat that lacked later decisions, so it does not show that a long chat reaches a finished build intact.
- The local model is small. The owner has to read the plan before building.
- Files attached in Ask are read for the plan but are not sent to the team.
- In a very long chat the oldest messages are left out, and the page says so.
- Groq, Gemini and NVIDIA work only as a set of three, so they are chosen on the Build page.
