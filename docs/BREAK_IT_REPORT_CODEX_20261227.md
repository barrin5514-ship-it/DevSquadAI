# Dev Squad AI break-it report | SIMULATED

**PARTIALLY VERIFIED • 10 repeatable failures across 27 tests.** All results below are SIMULATED. No fixes. Owner acceptance remains pending.

## Repeat

Windows PowerShell, Node v26.15.1, installed dependencies, break-it root. Run one command at a time. A nonzero exit is expected for each file. To isolate one case, insert --test-name-pattern="local shadow" before the path, substituting the test title below. Every title starts with SIMULATED.

| Command | Pass | Fail |
| --- | ---: | ---: |
| node --test --test-reporter=spec tests/break-it/files.test.js | 2 | 1 |
| node --test --test-reporter=spec tests/break-it/engine.test.js | 11 | 2 |
| node --test --test-reporter=spec tests/break-it/screen.test.js | 2 | 1 |
| node --test --test-reporter=spec tests/break-it/wiring.test.js | 2 | 6 |

All ten failures reproduced on separate runs. Paths below are relative to src. Line numbers identify likely causes. The tests assert the desired outcome, so a correction should turn the corresponding failure green.

## Findings in severity order

1. **High — A failed write destroys the working copy of an existing file.** In files, run **disk full during replacement preserves prior content**. Save “complete original”, prepare “replacement”, let the write store three bytes and then throw ENOSPC. The error propagates, but reopening the file yields only “rep”. services/project-files.js:38 truncates the destination before completing the write. This isolates the file writer. It does not establish loss of revision history.

2. **High — Changing only a test can turn a failed build into an approved review.** In engine, run **weakening the failing assertion alone cannot earn approval**. Require module1 to equal 2, save an implementation returning 1 and record a failed smoke check. Have the Builder change only the expected value to 1. The simulated runner evaluates the scripted case from disk. With a compliant scripted Tester and approving Reviewer the engine reaches awaiting_owner with the wrong value still on disk. No owner acceptance occurred. services/studio-rulebook.js:20 forbids weakening checks. services/project-studio.js:423,460–477 applies the repair and relies on subsequent results. This demonstrates a missing enforcement safeguard when workers agree, not how often a human or live reviewer would catch it.

3. **High — A failed batch leaves part of the next step on disk.** In engine, run **read-only second target leaves checkpoint intact**. Complete step one. Mark the existing smoke test read-only before step two saves a new module followed by that test. The database reports paused with one step complete, yet src/module-2.mjs exists. services/project-studio.js:292–295 validates the patch then records and writes files individually. This test uses the Windows read-only attribute. A privileged Unix account may ignore it.

4. **High — Saving in one tab erases another tab’s newer draft on reload.** In screen, run **another tab saving must not erase a newer draft**. Open the same chat twice using shared storage. Type in A, then B. A fresh view restores B correctly. Save A and reopen the chat. The composer is empty. The loss concerns unsent text after reload. dashboard/conversations.js:5–10,382–383 clears the shared project/chat key without checking which draft owns it.

### Blueprint checks

For findings 5–10 run the named case in wiring. Each writes two disposable .mjs files, imports the entry point with Node, then checks the same sources with wiringProblems in final mode. These isolate the static checker. Later execution or independent testing could catch missed errors.

5. **Medium — A private variable looks exported.** **private second declarator**. Export x, then declare an unrelated private pair with const y=2, hidden=42. Import hidden. Node rejects the import. Wiring returns no finding. services/studio-wiring.js:98 accepts a comma followed by an assignment anywhere in an ES module.

6. **Medium — A missing default export passes.** **empty module default**. Import the default from a comment-only .mjs file. Node rejects it. Wiring returns no finding. services/studio-wiring.js:163 treats an unclassified module as providing a default even with this extension.

7. **Medium — A call inside a template escapes checking.** **template call**. Import a namespace providing only x. Interpolate api.read() inside a template literal. Node throws a TypeError. Wiring returns no finding. services/studio-wiring.js:50 blanks the executable interpolation along with the literal.

8. **Medium — Optional chaining hides a missing function.** **optional receiver**. Import the same namespace and call api?.read(). The namespace exists, so Node attempts the call and throws. Wiring returns no finding. services/studio-wiring.js:133 recognizes an ordinary dot only.

9. **Medium — A valid local object is confused with an import.** **local shadow**. Import a namespace called api, then declare a function-local api with its own read method. Call the local method. Node returns 42. Wiring incorrectly demands read from the imported file. services/studio-wiring.js:132–133 misses the import when counting duplicate declarations.

10. **Low — An encoded path is reported missing.** **encoded filename**. Import x from ./%6cib.mjs with lib.mjs on disk. Node returns 42. Wiring reports a missing file. services/studio-wiring.js:150 compares the raw URL spelling with filesystem names.

## What held up | SIMULATED

- A fabricated “900 tests passed” report could not override failed runner results. No Reviewer ran until recovery. A second Retry with the old version was refused. One review followed recovery.
- The managed AGENTS.md resisted a worker edit. A hidden comment in ordinary code reached the Tester packet as data. It did not replace the goal or rules or skip review.
- On an ephemeral loopback Express server, two identical Send requests returned 202 and 202. A competing tab with a different request ID received 409. Another project received 202. Each project had a distinct folder, four build_saved events and an awaiting_owner record. No duplicate build was observed.
- Stop before the second save preserved one completed step and released the lock. Stop queued inside the synchronous second write left two complete steps and released the lock. **Timing caveat:** the simulated third request had already started by the time Stop was handled. No request started after receipt. The earlier expectation of only two requests counted queue time as receipt and was corrected. Actual browser-to-server delay remains unknown.
- Hand-editing the smoke test during step two preserved the owner edit and paused the run. Unicode and punctuation round-tripped. Overlong and trailing-space paths were refused. An 8 MiB file was omitted from the bounded snapshot, a limited read was rejected and a 256,001-byte patch was refused.
- Eight steps completed with eight separate import corrections, 16 Builder replies and all eight final module contents checked. Advancing the clock past approval during step two blocked the next dispatch. Closing and reopening the application and SQLite database in the same process at a requested checkpoint resumed the remaining two steps.
- A 100,000-character message saved exactly over HTTP. 100,001 returned 400. Send after saving 100,000 correctly returned a 409 input-budget error with the full goal preserved and zero executions. Long HTML and code stayed literal in the simulated view. A rejected Send retained the draft and reused the submission ID on retry.
- Valid Unicode and aliased imports passed both Node and the static check.

## Scope and limitations | SIMULATED

The engine uses the existing lab with temporary databases and projects under tests/break-it. Scripted replies, worker processes, provider traffic and application test outcomes are simulations. The lab-only inactivity thresholds were extended from 300 ms to 10 seconds in memory after a concurrent run hit the artificial timeout. The app and existing helper files were unchanged. HTTP used an OS-assigned loopback port. No port 3000, original project, real provider, live credentials, installs or full suite. Temporary servers and databases were closed.

The screen tests reuse the fake DOM approach from tests/conversation-ui.test.js and execute the real dashboard scripts. No browser-control tool was available. Actual rendering, browser console errors, native tab events, streaming reconnect and network loss after the server commits remain unverified. The disk-full case injects a short write and error without filling the drive. The checkpoint restart is orderly. Abrupt in-flight crashes are already in the fault lab. No conclusions about live model behavior, including whether a model follows a hidden comment, can be drawn.
