# Remaining local verification — November 11, 2026 ET

Branch `feature/workspace-ui-redesign`, HEAD `ceaa0a7`. The dirty working tree and the untracked root-level run-scope copy were preserved. This pass used disposable workspaces, SQLite databases and simulated workers. The two Chrome fixture families used the actual dashboard and local Node fixture tests.

## Windows suite

Command: `npm test`. The package runs `node scripts/test-serial.js`, which runs Node's test runner with a 128 MiB old-space cap, serial file execution, and 103 files including the offline pilot fixture. The default sandbox denied loopback connections (EACCES), invalidating early HTTP fixture results. The complete run was launched with loopback available. Its output is at `C:/Users/barri/AppData/Local/Temp/DevSquadAI-verification-suite-20261111.log`.

## Chrome restart evidence

All five supported question types rendered, rejected empty input without advancing the request, survived Chrome refresh and a change of backend PID, and accepted a reply in the original request. The same Reviewer received the exact answer. Only that role ran again. The workspace hash and the two independently executed test results were identical across the question and restart. Each run reached Awaiting Owner with zero browser page errors. Keyboard focus on the reply field and Space activation of the multiple-selection buttons were checked. This was a basic keyboard check, not a screen-reader audit.

Evidence folders under `C:/Users/barri/AppData/Local/Temp/`. Each contains `before-restart.png`, `after-restart.png`, `awaiting-owner.png`, and `result.json`.

| Case | Evidence folder |
| --- | --- |
| Single choice | DevSquadAI-restart-chrome-3qzoIm |
| Multiple selection | DevSquadAI-restart-chrome-kZOa2v |
| Free text | DevSquadAI-restart-chrome-YKDL98 |
| Confirmation, declining the recommended Yes | DevSquadAI-restart-chrome-gPKAg7 |
| Blocker, supplying custom text instead of the recommendation | DevSquadAI-restart-chrome-4mfCgb |
| Instruction queued while Builder was active | DevSquadAI-restart-chrome-iWYyOy |

Queue request `b4dff2d0-47a8-45a8-b892-f3752f1f5918`, PIDs 24756 and 20332. Chrome queued dark mode while the initial Builder call was held, then the Builder checkpoint assigned it to `instruction-10`. After restart the same queue item and pending question appeared. A Chrome answer resumed the same request at `instruction-10`; the previously finished `item-2` did not rerun. The Tester ran two local assertions including the theme CSS, and the simulated independent Reviewer received that file and the fresh test output. The queue changed to Completed and the run reached Awaiting Owner. Edit, cancel, stale edit and deduplication are covered by the existing integration tests, separately from this browser path.

## Scope and unsupported cases

- Existing local fixtures cover duplicate and stale answers, wrong conversation and changed checkpoint checks, competing resume, interrupted safe checkpoints, Reviewer corrections, test failure and correction, confirmed eligible provider fallback, malformed response handling, and unknown outcomes without duplicate dispatch.
- The supported question panel currently receives Builder, Tester and Reviewer questions. Other coordinator-specific question producers, generalized instruction classification, targeted conflict questions, and late-stage automatic queue adoption remain implementation gaps.
- Failed dependency operations, context exhaustion and interrupted tools do not have a verified end-to-end automatic recovery path. A bounded restart-safe continuation for those cases would need named failure state, verified termination or a known provider outcome, scoped authority, and fresh tests and review when files change.
- No provider-backed pilot ran. Activation requires explicit idle restart authorization and a separate owner-approved live pilot.

## Regular backend

The port 3000 listener is PID 16108. Its healthy fingerprint is `136b9a1aeadca0fbc1d704ec96b2cf255b6997f268c8a7115f536b58498da719`. The current files calculate `00ee325ab81f2f3885efdde632123e45939f8be308a952ac952405028d69472d`. Startup with those files was exercised through the disposable processes. The regular backend was left running.

Restart plan after explicit approval: recheck the listener and runtime lease, all running or stopping executions, pending writes and workspace claims. Run the supported online backup and check its integrity and foreign keys. Stop only the verified backend using the documented idle maintenance procedure, start `node --use-system-ca src/server.js` once from the repository, and compare the new health fingerprint. Recheck production database integrity, project and history counts, pending questions, queues and unknown reservations. Keep unknown outcomes paused.


## Adversarial verification matrix

| Scenario | Status | Evidence |
| --- | --- | --- |
| Duplicate or stale owner answer | PASS | Studio methods fixtures reject repeats and stale or forged IDs before dispatch. |
| Concurrent Resume | PASS | Studio methods checkpoint test invokes Resume twice and checks for one dispatch. |
| Browser refresh or backend restart while paused | PASS | Chrome and two separate processes, evidence above. |
| Interrupted Builder at a safe checkpoint | PASS | The process restart fixture and queue Chrome case preserve the completed batch. |
| Reviewer rejection or failed tests | PASS | Existing correction and missing-evidence fixtures send specific findings back and require fresh verification. |
| Failed dependency operation | NOT IMPLEMENTED | No verified autonomous dependency-failure recovery loop. Existing tool authorization and command restrictions still apply. |
| Malformed provider output | PASS for bounded handling | Repair-council tests cover a named malformed Builder reply and a fallback offer after a second malformed reply. General repair across all roles remains unverified. |
| Context exhaustion | NOT IMPLEMENTED | On-demand reads are bounded. A durable automatic context-exhaustion recovery loop is still missing. |
| Tool interruption | NOT VERIFIED | The tool boundary is tested. This pass did not demonstrate automatic continuation of an interrupted tool. |
| Provider unavailable | PASS | Failover fixtures cover eligible confirmed usage, auth and outage failures, and disabled fallback. |
| Unknown provider outcome | PASS | Interrupted simulated stream retains its reservation and does not dispatch a replacement. |

The security fixtures cover access-token and origin checks, cross-chat queue edits, approval expiry, workspace claims, links outside the workspace, stale checkpoint and evidence binding, and fake credential exclusion in provider inputs and records. The live Chrome queue run also passed through the existing independent-test and review gates. These checks do not establish behavior of a real provider.

Production read-only baseline and recheck matched at 39 projects, 10,482 history events and 11 unknown reservations, with no active chats or workspace claims. SQLite integrity was OK and foreign-key violations were zero. The root-level run-scope copy's SHA-256 remained `024c10486310667ca720779191cc195dc4e156e97eb8280b5f52c1d6ca160ae5`.

The separate Chrome controls run verified editing the first queued instruction from light mode to dark mode and cancelling a second instruction while the Builder remained active. After PIDs 24076 and 30924, request ec8cfc92-b72f-49a4-84b3-4e005c678991 had the first entry at version 1 Completed and the second at version 1 Cancelled. Two actual local tests passed. Evidence and screenshots: C:/Users/barri/AppData/Local/Temp/DevSquadAI-restart-chrome-fZcL8U. The temporary reproducible browser harnesses are devsquad-chrome-restart-20261111.mjs, devsquad-queue-restart-20261111.mjs and devsquad-queue-controls-20261111.mjs in the same Temp directory.
## Full-suite outcome

The complete Windows run finished with **891 tests, 890 passed, 1 failed, 0 skipped, 0 cancelled**, exit code 1. Node reported 1,360,795.4322 ms. The outer command took 1,364.0743154 seconds (22 min 44 sec). The failed test was `tests/studio-owner-test-command.test.js:58`, “real Windows MXC executes npm test with installed dependencies, then requires the independent tests.”

The observed failure was `code: timeout`, `stopped: false`, “Isolated test process termination is unknown; no pass was recorded.” The runner timed out and did not establish that the isolated process and its known descendants had stopped. It correctly did not create passing evidence. The output does not identify which inner command exceeded its deadline or why. An earlier full run documented in LONG_PROMPT_AND_DRAFT_HANDOFF.md failed the same test and it passed alone. That history is evidence the failure predates this verification, not proof of the exact cause of today's process timeout. There was no confirmed application defect to repair in this pass.
The focused rerun `node --max-old-space-size=128 --test --test-concurrency=1 tests/studio-owner-test-command.test.js` passed **3/3**, zero failures or skips, exit 0, 17.530 seconds. The real MXC case took 17.146 seconds and exercised the deliberate failing fixture, passing fixture plus independent test, changed test-copy rejection, and missing executable rejection. Its log is C:/Users/barri/AppData/Local/Temp/DevSquadAI-verification-mxc-20261111.log. The full-suite failure remains open. Before a live pilot, isolate which nested command times out in the full suite and verify shutdown evidence, then obtain a clean serial run. Do not relax the termination or test evidence gate.
