# Strict exams, break-it round 3 and Skills, December 28, 2026

Status: **PARTIALLY VERIFIED**. All workers and test results in these checks are simulations. Skills and the fixes below have not been used by real AI workers yet.

## The exams

Codex and DeepSeek each wrote 100 tests, one point each, without seeing the other's. They are in `tests/strict` and run with `npm run exam` (scores only) and with `npm test`. The picture editor is not covered.

| Exam | First score | Faults in Dev Squad |
|---|---|---|
| Codex | 88 of 100 | C59 C60 C72 C73 C79 C84 C90 C93 C94 C95 C99 C100 |
| DeepSeek | 95 of 100, after it corrected its own mistakes | D23 D36 D37 D63 D72 |

DeepSeek cannot run code, so many of its first tests failed through mistakes in the tests. Each went back to DeepSeek with the reason. Rulings that need to be known:

- D63 was relaxed: the old project record may stay in the list, as long as the retry succeeds.
- D58 was first ruled a fault. That was wrong: three older tests require a repeated Retry to be refused. The change was undone and DeepSeek rewrote D58.
- D71, D72, D73 and D79 were first sent back with a team that Dev Squad rightly refuses. That was corrected.

## Final run

Windows 11, Node 26.15.1, `npm test`, one file at a time: 1,502 tests, 1,502 passed. Codex exam 100 of 100, DeepSeek exam 100 of 100. The run before it had 3 failures in older tests, all from the wrong D58 change.

## Fixed

- Weakened checks are noticed when a check is commented out or changed on a later line.
- A team change made while a worker is busy no longer blocks Retry, a new build or a check. A new build may use the earlier Builder as its Tester.
- Plan checks may not contain a price the owner did not give, also without cents.
- A failed Ollama answer is no longer read as a plan.
- Skill files with an empty line in the header are read correctly. Putting a ready-made skill back keeps it switched off and cannot create two skills with one name.
- The private webhook file is private in any spelling. Hard-linked files are left out of the project list.
- A text file that ends in a broken character is refused instead of cut without notice.
- The blueprint check notices a promised name missing from an .mjs file, reads quoted export names and follows a replaced `module.exports`.
- Build it works again when the new project's folder was removed before the team started. A folder can be added again after its project was deleted (migration 027).

Round 3 before this: no second project after a restart, a clear answer when Build it is pressed again, no empty project after a pasted key, hand edits during a paused check, damaged saved chats, and two open tabs.

## Not checked

- Real AI workers with skills or with these fixes.
- Most of these fixes in the browser. One was checked there: Tester and Reviewer changed during a build, Stop, Try building again; the new team finished the work (practice copy, SIMULATED workers).
- The running Dev Squad has the old engine until it is restarted.
