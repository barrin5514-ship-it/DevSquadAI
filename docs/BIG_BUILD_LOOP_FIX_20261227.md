# Big-build loop fixes (2026-12-27)

Status: **PARTIALLY VERIFIED**. Proven with simulated workers and local tests. Three live builds have run; none produced a working app.

## What was wrong and what changed

| Problem | Change |
| --- | --- |
| Corrections could repeat the same failure forever | Work pauses as STUCK when the same finding, worker error or council-agreed cause returns after three repairs. Different problems still have no cap. The count restarts after a saved plan item, an owner Retry or a finished build. Retry sends the saved findings to the Builder. |
| Two extra file reads were shared by the whole run | Each build step now gets its own two reads (`studio-run-scope.js`). |
| The council needed identical labels to agree | The synthesis decides which diagnoses agree. It still needs two saved diagnoses and must copy one supporter's labels (`studio-repair-council.js`). |
| A reply that was only too long marked its worker unavailable, which blocked the agreed repair | Only real availability failures do that when no fallback is eligible (`studio-failover.js`). |
| Codex installed from the Microsoft Store was not found outside the Codex app | The installed package is looked up by its exact publisher name (`codex-executable.js`). |

The pause banner now names a repeating problem. The November 9 rule stays: no limit on corrections for new problems. The change is that an unchanged problem now pauses after three failed repairs.

## Evidence (SIMULATED workers, real engine, disposable database, no network)

| Scenario | Before | After |
| --- | --- | --- |
| 12-step, 116 KB app | 51 AI calls, 5 needless repairs | 26 AI calls, 0 repairs |
| A test that never passes | Stopped only by the script at 120 calls | Paused itself after 20 calls and 3 repairs |
| Reply cut off twice, council labels differ | Paused, no repair | Repaired and finished |

Interface check on the simulated stuck build: banner shown, Retry returned 202, new repairs ran, then it paused again with no folder lock left.

## Tests

- `npm test`: 951 tests, 949 passed, 2 failed. Before this work the same suite had 6 failures.
- The dashboard text was changed after that run; the tests that read that file were rerun.
- Test expectation changed: the "council cycles continue" test now uses three identical failures instead of four, because the fourth now pauses.

Remaining failures, both present before this work:

1. `displayed team proposal requires no second consent control...` expects "fallback off" text that the page no longer shows.
2. `real Windows MXC executes npm test...` expects a blocked local connection to report `EACCES`. The installed Codex drops it, so Node reports `ETIMEDOUT`. A direct probe inside the sandbox found the internet denied (`EACCES`), name lookup failing and the local listener never reached. The security test was left unchanged for the owner to decide.

## Limits

- Recognizing a reworded problem depends on the council reusing its cause label. Without a council, only matching finding text is recognized.
- A live large build that finishes and works is still needed before calling this VERIFIED.

## Live builds (REAL AI workers, limit 60 calls or 90 minutes each)

| Build | Result |
| --- | --- |
| 1, chat `bc633bf4` | 15 AI calls, 3.6 minutes. All 4 steps saved, then paused in testing. The saved app crashes at start: `server.js` imports functions that `db.js` does not have. |
| 2, chat `32c33768`, after the fixes below | 11 AI calls, 2.2 minutes. Paused in the first Builder step. No app files saved. |
| 3, chat `ab8833e8`, after the fixes for build 2 | 25 AI calls, 4.9 minutes, 3 repairs. All 8 steps saved, then paused before the Tester. The app does not work: `server.js` calls `auth.isSignedIn`, which `auth.js` does not provide. |

### Fixes made after build 1

- Workers get far more of the project: packets up to 128,000 bytes, code files first, and an outline of exports and routes for files that do not fit.
- A finished multi-step build is started in the sandbox before the Tester. If it cannot start or its checks fail, it goes back to the Builder (`studio-start-check.js`).
- A worker may send notes such as a test plan together with a file request.
- Long council text is shortened instead of rejected. Plain-object replies are accepted.

Checks: 961 tests, 959 passed, 2 failed (the same two listed above). The suite ran as three parallel parts, not through `npm test`. In the real sandbox the start check named the missing function in the build 1 app and passed a small healthy app.

### What stopped build 2

1. The first Builder reply held the whole app (46,180 bytes) and was not valid JSON. The council agreed on a fix and the Builder tried again.
2. The second reply was withheld by the credential check. The council's reading is that the Builder wrote a fallback staff password into the source. The check was right to refuse it.
3. That refusal was recorded as an unknown worker outcome, so the council's plan was saved as advice only and the build paused.

Not reached in build 2, so still unproven live: the wider project view across steps, the start check and the Tester change. DeepSeek's second council reply was still rejected as an invalid diagnosis; the reason is not confirmed.

### What stopped build 3

The app's own test failed at once, but the server it had opened kept the test process alive. The 60-second limit then ended the run and the real error was lost, so the build paused instead of going back to the Builder. The app was not opened in a browser, because its own test already shows sign-in crashing.

## Free test set (SIMULATED workers, no network, no real AI)

- `node scripts/fault-scoreboard.js [part/parts] [fault]` breaks AI replies, connections and the app itself at each stage of a four-step build.
- `node scripts/replay-failures.js` feeds the failed replies saved on this PC back through the engine. It opens the main database read-only and prints no reply text.
- `tests/fault-lab.test.js` keeps a representative part in the normal test suite.

The real engine, database, project files and reply readers run. AI replies, the network and the test runner are scripted.

### Problems found and fixed

| Problem | Change |
| --- | --- |
| A failing test could hang and hide its error | Tests are ended when they finish, with 20 seconds allowed per test (`studio-test-plan.js`). |
| Tests that never finish paused the build | They are returned to the Builder as a finding (`studio-workers.js`). |
| A bad file path or a repeated file paused the build and Retry was refused | The refusal is now a known failure and is corrected (`project-studio.js`). |
| A valid reply inside a code fence, or with empty optional fields, caused a repair round | Both are accepted (`studio-workers.js`, `demo-workers.js`). |
| The project outline missed files that use `module.exports` | They are now listed (`studio-project-context.js`). |
| Only the first 6 KB of a failed reply was kept | The cleaned reply is kept up to 400,000 bytes in `studio_failed_replies` (migration 024). Secrets and hidden reasoning are removed first. |

### Results

| Scoreboard, 244 cases | Count |
| --- | --- |
| Finished without help | 127 |
| Paused, then Retry finished it | 94 |
| Paused, Retry refused, Rebuild from Builder finished it | 21 |
| Paused, folder stays locked | 2 |
| Endless loop, lost step, leaked password or write outside the project | 0 |

About half the cases repeat the same fault every time, so pausing is the correct result there.

Replay: 21 saved replies. 20 finished, 1 paused and finished after Retry. These are older cleaned copies of short replies, not exact originals.

Build 3's saved app in the real sandbox: the check now fails in 4.5 seconds and names `auth.isSignedIn is not a function`.

Suite: 992 tests, 990 passed, 2 failed (the same two listed above), run as three parallel parts.

### Still open

1. If DeepSeek drops the connection, returns a server error or goes silent during a Builder step, or the PC loses power then, Retry is refused. Only Rebuild from Builder continues. An existing test requires this.
2. If the PC loses power while the Tester or Reviewer works, the folder stays locked and the app offers no way to clear it. The rule against forcing locks was left unchanged.
3. The simulations cannot show whether real AI writes a correct large app. That needs new live builds.
