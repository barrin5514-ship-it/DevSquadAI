# BGLAD Phase 1 Follow-up — F1 MXC Reliability + F2 Missing Termination Evidence

## A. Baseline

- **Repository:** `C:\Users\barri\OneDrive\Desktop\Next Chapter Projects\DevSquadAI`
- **Branch / HEAD:** `feature/workspace-ui-redesign` / `5790f5c6184ac0fd999325b7aa40166996b4d9a9`; empty index.
- **Start tree:** 62 modified tracked files, 33 untracked entries (includes the Phase 1 review report). End tree: 63 modified, 34 untracked (this report) — one tracked test file (`tests/studio-worker-recovery.test.js`) moved from clean to modified; all other edits landed in already-modified files.
- **Backend:** regular server PID 29168 listening on 127.0.0.1:3000, observed read-only and never touched. Production SQLite (`data/dev-squad.sqlite*`) last written 17:40:48, before this assignment (started 23:36). No production DB, workspace, lock, reservation, or approval was read-modified.
- **Files examined:** `src/services/studio-workers.js`, `project-studio.js`, `studio-recovery.js`, `studio-executions.js`, `studio-failover.js`, `studio-npm-runner.js`, `native-process-observer.js`, `windows-process-observer.cs`, `demo-isolation.js`, `demo-cli-transport.js`; fixtures and tests listed in §E; Phase 1 report and both Phase 1 test files.
- **Pre-existing local changes preserved:** the 62 originally modified files were not reset, stashed, cleaned, or reverted. My edits are additive inside already-modified files.
- **F1/F2 pre-existing fixes:** none. No reinspection logic and no `stopped`-aware classification existed at start.
- **BMAD:** v6.12.4 is installed for `claude-code`; its `bmad-build` skills are Claude Code instructions and are not executable in this harness. No official Build workflow is claimed.

### Environment

Windows, Node v26.13.0, npm 11.20.0, isolated fixtures only, no network/provider calls, disposable temp databases/workspaces, serial low-memory runner (`scripts/test-serial.js`, `--test-concurrency=1`, 128 MiB heap).

## B. F1 diagnosis — Windows MXC termination observation

**What MXC is (verified):** the project's explicit Windows sandbox mode `windows.sandbox="mxc"` with permission profile `devsquad_demo` (`demo-isolation.js:12-18`), used to launch isolated tests and native fixtures. `studio-npm-runner.js` refuses to run isolated npm tests without Windows MXC.

**Failure path:** `StudioWorkers.command()` (`studio-workers.js:153-159`) spawns the MXC launcher, records PID/birth/descendants on `spawn`, and on `close` performs one inspection. Termination is accepted only when close was observed, the inspector verified the tree, no process remains, recorded descendants are gone, and any requested termination was confirmed/expired. Otherwise it rejects with `test_process_unknown` / `stopped:false` and records no pass (fail-closed).

**Evidence gathered (bounded, disposable):**
- 6 plain short-lived Node children: on `close`, observer returned `verified:true, count:0` every time (first inspection 2430 ms incl. observer compile, then 283–455 ms).
- 3 real MXC launcher runs (`codex.exe sandbox` + `isolationArgs`, 30 ms child): on `close`, observer returned `verified:true, count:0` every time (312–349 ms).
- Therefore the hypothesised "root process still visible immediately after close" was **not reproduced** on an idle machine.

**Conclusion:** the exact failing predicate in the recorded intermittents is **not established**. Candidates remain: transient descendant visibility, inspector failure under load, or a close-path timeout/abort ordering. Evidence did not support adding a bounded reinspection, so none was added (per the assignment's evidence-first rule). Instead the smallest diagnostic improvement was added.

**Diagnostic added (bounded, sanitized):** the terminal lifecycle event and the rejection now carry `termination:{reason, remainingProcesses, descendantsRecorded, descendantsActive, identityCaptured, elapsedMs}`. Reasons: `no_process_identity`, `close_not_observed`, `inspection_unavailable`, `inspection_failed`, `process_tree_visible`, `descendant_visible`, `termination_unconfirmed`, `verified`. No paths, PIDs, credentials, prompts, or environment data are included. Classification is unchanged: inspector failure or surviving processes still reject.

**Known residual:** full-run 2 recorded a separate `studio-owner-test-command` timeout (28.1 s test limit) while the MXC npm suite ran under serial load (`code:timeout, stopped:true`). That is a slow-runner/timeout-margin failure, not a termination-classification failure; it passed in runs 1 and 3.

## C. F2 diagnosis — missing `stopped`

**Producers:** native transport (`demo-cli-transport.js`) always sets `stopped` (`closeObserved&&treeKillConfirmed` or close observation). DeepSeek wrapper sets `unknownOutcome` for ambiguous remote results and emits `status:'waiting'` only after configuration checks. Remaining `throw`s without `stopped` exist in `studio-workers.call` (invalid worker selection, missing DeepSeek settings, completed-response JSON parse, test-storage validation, MXC unavailable) and in pre-dispatch authorization (`runScope`).

**Consumers were inconsistent:** `studio-failover.tryNext` requires `error.stopped===true` (`studio-failover.js:48`), but `project-studio.js` classified `unknown` as `unknownOutcome===true || stopped===false` — i.e., a missing flag was treated as terminated. A post-dispatch error omitting `stopped` could therefore release the write with a verified checkpoint and allow replay.

**Correction:** in `project-studio.js:405`, classification now reads the just-finished execution's evidence:
`dispatchStarted` = evidence has a stage status, `launchAcknowledged`, a PID, or a recorded provider response; `unknownTermination = unknownOutcome===true || stopped===false || (stopped!==true && dispatchStarted)`. Execution status/outcome, failure evidence, write release and retry eligibility all use this one value. Pre-dispatch failures keep `stopped` missing and remain recoverable; started workers without termination proof become `unknown` and are fenced.

**Producer normalization:** `answer_json` (a completed HTTP response that failed JSON parsing) is a verified completed boundary, so it now throws with `{stopped:true}` — `code` deliberately remains undefined to preserve the existing contract asserted by `studio-team-budget.test.js:95`. This was required because F2's stricter rule initially (correctly) fenced these resolved failures and blocked media/council/retry flows (11 test failures). No other producer flag changed.

**Classification contract now:**

| Evidence | Interpretation |
|---|---|
| `stopped===true`, no `unknownOutcome` | known failure; further safe-retry checks apply |
| `stopped===false` | termination unverified; unknown; no dispatch |
| `stopped` missing, worker started | termination not proven; unknown; no dispatch |
| `stopped` missing, no worker started | pre-dispatch failure; recoverable |
| `unknownOutcome===true` | unknown; no replay |
| `writeAccessEnded===true` alone | write ended; does not prove task outcome |

## D. Changes

| File | Change |
|---|---|
| `src/services/studio-workers.js` | (1) F1 terminal diagnostics + `activeDescendants`; same fail-closed predicate. (2) `answer_json` parse failure marked `{stopped:true}` (completed boundary), no `code` added. |
| `src/services/project-studio.js` | F2: `dispatchStarted`/`unknownTermination` classification used for execution record, failure evidence, write release, alert, and retry gating. |
| `tests/studio-worker-recovery.test.js` | `EventEmitter` import; 3 tests: process-still-visible diagnostic, inspection-failure diagnostic, verified-termination diagnostic. No timing change to the real MXC fixture. |
| `tests/studio-recovery-availability.test.js` | 2 tests: started-worker failure without `stopped` is unknown and retry 409 with no dispatch; pre-dispatch failure without `stopped` stays recoverable and completes with two Builder executions. |

Phase 1 files untouched (SHA-256 prefixes still `2212113DB67BD838` / `D87D78C4A8F1EF22`).

**Deliberately rejected:** bounded reinspection (no reproduced transient visibility); weakening `studio-failover`'s `stopped===true` rule; modifying the 1200 ms worker-recovery fixture timeout; changing the `answer_json` code contract; any schema/API/permission change.

## E. Test results

| Command | Result |
|---|---|
| `node --test` 5 relevant files (worker-recovery, recovery-availability, package-scope, reviewer-capture, retry-delete) | **39/39 pass**, 0 fail, 0 skip, exit 0, 22.2 s |
| `node --test --test-concurrency=1` 18-file recovery/fallback/worker regression set | **259/259 pass**, exit 0, 293.7 s |
| `node --test` media + privacy + repair-council (after `answer_json` fix) | **38/38 pass**, exit 0, 70.8 s |
| `node --test` team-budget + worker-recovery (contract check) | **26/26 pass**, exit 0, 22.9 s |
| Full `npm test` run 1 | 915 tests: 904 pass, **11 fail**, 0 skip, exit 1, 1000.5 s — failures were media/privacy/council from F2 fencing resolved `answer_json` failures (fixed at producer) |
| Full `npm test` run 2 | 915: 913 pass, **2 fail**, exit 1, 1094 s — `answer_json` `code` contract mismatch (fixed) + one MXC npm timeout under load |
| Full `npm test` run 3 | **915/915 pass, 0 fail, 0 skip, 0 cancelled, exit 0, 605.6 s** |

Adversarial cases exercised by the executed suites: process visible after close, inspection failure, verified termination, started-without-evidence, pre-dispatch-without-evidence, unknown remote outcome, released write access, duplicate retry, changed workspace/checkpoint, stale independent evidence, interrupted recovery, restart between failure and retry. Negative tests assert no dispatch and preserved state, not just status codes.

Limitations: no live providers, no browser/UI run, no independent review context, and one green full run does not eliminate the documented intermittent.

## F. Safety checklist

| Control | Result |
|---|---|
| Unknown-outcome fence | Intact; negatives pass; `resumePlan` unchanged |
| Termination evidence | Missing evidence now defaults to unknown when started; fail-closed inspection preserved |
| Descendant handling | Recorded descendants re-checked by PID+birth; identity-aware diagnostics only |
| Workspace locks | No force release; unknown outcomes keep locks; tests assert counts |
| Retry idempotency | Active/repeat retries still 409; Phase 1 assertions unchanged |
| Checkpoint integrity | Changed-file retry still 409; tested evidence preserved |
| Reviewer independence | Unchanged; no role-family logic touched |
| Owner acceptance | Unchanged; no acceptance path modified |
| Production data isolation | Temp DB/workspaces only; production DB mtime and backend PID unchanged |

Diagnostics contain counts/booleans only; no credentials, paths, prompts, or process identities.

## G. Unresolved issues

1. **F1 root cause not established.** The 11-vs-2-vs-0 failure history includes one real slow-runner timeout and an earlier termination-classification rejection whose predicate was never captured. Diagnostics are now in place; the next occurrence will name it.
2. **MXC npm timeout margin** (`studio-owner-test-command`, 28.1 s test limit vs MXC npm work) is tight under serial load; a bounded plan is to capture its duration distribution and either raise the test allowance or reduce setup work.
3. **Worker-recovery 1200 ms fixture timeout** can still lose a race to `owner_stop` under heavy load; left unchanged to avoid altering Phase 1 tests.
4. No live/UI functional verification and no independent review; this report is same-context self-review.
5. Non-boolean truthy `stopped` values are not accepted as proof (`===true` required); intentional.

## H. Final status

- **F1: PARTIALLY VERIFIED** — failure mechanism and fail-closed behavior are understood, diagnostics now identify the exact predicate, and no speculative reinspection was added; the root cause of the intermittent remains unresolved and is not claimed fixed.
- **F2: VERIFIED** — missing termination evidence can no longer authorize replay when a worker started; pre-dispatch failures remain recoverable; positive and negative tests pass; the completed `answer_json` boundary is explicitly labeled.
- **Overall: PARTIALLY VERIFIED** — full serial suite passes 915/915 on the final run with zero skips; unknown-outcome and lock/checkpoint/independence controls remain intact; the intermittent Windows MXC reliability issue is narrowed but unresolved.

No commits, pushes, merges, deploys, live-provider calls, production DB/workspace changes, lock releases, or backend restarts occurred. All changes remain local and uncommitted.
