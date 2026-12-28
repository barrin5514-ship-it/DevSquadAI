# Shared blueprint and rulebook (2026-12-28)

Status: **PARTIALLY VERIFIED**. Proven with simulated workers, local tests and a scan of real code. No real AI has built with it yet.

## Why

Live builds 1 and 3 both broke because one file called functions another file did not provide. Nothing compared the files until all steps were done.

## What was added

| Part | What it does | Where |
| --- | --- | --- |
| Blueprint | The Builder lists every file, its step and the names it provides. Builder, Tester and Reviewer all receive the same list. | `studio-blueprint.js` |
| Check after every step | Dev Squad reads the saved code and finds missing names, missing files and broken blueprint promises. Nothing is run. | `studio-wiring.js` |
| Direct return | A mismatch goes straight back to the Builder. The repair council meets only if the first fix fails. Three failed repairs still pause as STUCK. | `project-studio.js` |
| Rulebook | Ten shared rules and three to five per role, sent with every request. Comments mark which rules are also checked by code. | `studio-rulebook.js` |
| Handoff checklists | The Tester waits until a Builder check passed and the data to protect is named. The Tester is asked once more for a missing check before the Reviewer is used. | `project-studio.js` |
| Disagreements | Test results outrank opinions. A Reviewer that rejects without a reason is asked once more, then the build pauses for the owner. | `project-studio.js` |
| Screen | The chat shows the blueprint, mismatches and checklists. | `conversations.js` |

If the Builder gives no blueprint, the build is not stopped. Dev Squad makes the list from the saved files and still checks that names match.

Problems that were in a project before the build are not blamed on it. Code that cannot be read exactly is not reported.

Also fixed: a later step that updated only its check name was refused for not repeating the whole plan.

## Evidence

- Scan of 605 real code files in 119 folders: it reports build 1, build 3 and `studio-run-scope.js`, a stray copy in the main folder. Everything else is clean. In build 3 it names four missing functions, not only the one that crashed.
- Fault scoreboard (SIMULATED), 274 cases: 150 finished, 101 finished after Retry, 21 finished after Rebuild, 2 keep the folder locked (known limit). No endless loop, lost step, leaked password or write outside the project.
- Suite: 1,014 tests, 1,012 passed, run as four parallel parts on the final code. The 2 failures are the ones listed in `BIG_BUILD_LOOP_FIX_20261227.md`. The scoreboard ran before two last small fixes (folder imports, and Retry on builds that started before this check existed).
- Interface: a simulated build on a throwaway server showed the blueprint, the mismatch and the checklist, with no browser errors.
- Test changed: the fake Tester in `studio-methods.test.js` now misses its security check twice, because the Tester gets a second chance before the Reviewer.

## Limits

- It checks that names exist, not that the code behind them is right. The Tester and Reviewer still do that.
- Only JavaScript files are checked.
- Style, scope and "ask one clear question" rules are instructions only.
- Whether DeepSeek writes a useful blueprint is unknown until a live build.
