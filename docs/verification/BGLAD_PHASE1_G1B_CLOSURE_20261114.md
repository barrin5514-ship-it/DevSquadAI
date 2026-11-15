# BGLAD Phase 1 — G-1b Closure: Post-Response Classification, Owner Stop, Bounded Audit

## A. Baseline

- **Repository:** `C:\Users\barri\OneDrive\Desktop\Next Chapter Projects\DevSquadAI`
- **Branch / HEAD:** `feature/workspace-ui-redesign` / `5790f5c6184ac0fd999325b7aa40166996b4d9a9`; empty index.
- **Starting worktree:** 63 modified tracked files, 38 untracked entries (all preserved). Ending: 63 modified, 39 untracked (this report only).
- **Starting target hashes:** `project-studio.js` `5D559303…`, `studio-recovery-availability.test.js` `305F608A…`.
- **Ending target hashes:** `project-studio.js` `4C38734C…`, `studio-recovery-availability.test.js` `1B3E18CD…`.
- **Production state:** backend PID 29168 on :3000 observed only; production SQLite last write 2026-11-13 17:40:48, untouched; all tests used disposable temp databases/workspaces with fixture providers.
- G-1/G-2 changes from the prior assignment verified present before editing.

## B. The three findings

### G-1b-A — `apply()` fingerprint mismatch (`project-studio.js:241`)

- **Actual location:** `apply(id,agent,files,expectedHash,executionId)` throws when `repo.fingerprint()!==expectedHash`.
- **Call sites:** only `:368` (Builder) and `:387` (Tester), both strictly after `response = await workers.call(...)` resolves and after envelope validation; no worker can be in flight because the awaited call has returned.
- **Original behavior:** plain `Error`; outer catch saw `dispatchStarted=true` (worker lifecycle evidence) and `stopped` undefined → `unknownTermination=true`, recording a deterministic local race as `unknown` and blocking resume.
- **Correction:** `throw Object.assign(Error('Project changed outside this run; no worker patch was applied'),{stopped:true})`.
- **Safety:** the fingerprint rejection itself is unchanged and still prevents any write; `resumePlan` independently detects the changed checkpoint and reports the changed files, so classification `failed` does not authorize a stale retry. The test confirms the user's edit is preserved, no worker file is applied, and `resume.available=false` naming `intruder.txt`.

### G-1b-B — `current()` owner Stop (`project-studio.js:238`)

- **Call sites:** `:244` (media prepare, before dispatch), `:261` (initial and after failover prepare), `:305` (immediately after a worker response), `:347` (after response processing), `:365` (after the isolated test runner returns), `:423` (before a handoff; `handoffs.advance` is synchronous).
- **Execution-state analysis:** `current()` is synchronous and is only reached between `await`s; a Stop arriving *during* a worker call is handled by the worker signal path (`owner_stop`, already `stopped:true`). A `current()` throw therefore means the abort was observed at a boundary where the previous awaited operation had returned.
- **Correction:** `{ownerStop:true,stopped:true}` — preserves the owner Stop signal and records a cancelled boundary instead of an unknown remote outcome.
- **Safety:** it does not convert the Stop *request* into evidence of a live worker's termination; it asserts only that no worker call is in flight at that boundary. Test: abort after the Builder returns → job `stopped`, Builder execution `cancelled`, `writeAccess.unknownOutcome=false`, no files applied, resume available.

### G-1b-C — `current()` folder change (`project-studio.js:238`)

- **Trigger:** `this.root(project_id).root !== j.state.pinnedRoot`.
- **Correction:** `throw Object.assign(Error('Selected project folder changed'),{stopped:true})`.
- **Safety:** the rejection remains unconditional; classification does not re-point the workspace. `resumePlan` retains its own pinned-root check, and `claimWorkspace` still validates the canonical root, so a changed root cannot authorize cross-root writes. Test: pinned root changed after the Builder response → paused, Builder `failed`/`terminated`, `unknownOutcome=false`, no `app.mjs` written.

## C. Owner Stop analysis

| Concept | Evidence | Result |
|---|---|---|
| Stop requested | `controller.signal.aborted` at a `current()` boundary | preserved as `ownerStop:true` |
| Stop acknowledged at a boundary | no worker call in flight (single-threaded awaits) | recorded `cancelled`/`stopped` |
| Worker terminated during a call | transport `owner_stop` error, already `stopped:true` | unchanged |
| Remote outcome resolved | completed response / `unknownOutcome` absent | known failure |
| Remote outcome unresolved | `unknownOutcome:true` | still wins; unknown |
| Retry authorized | only after `resumePlan` + checkpoint/scope checks | unchanged |

A Stop is **not** treated as proof that a live worker stopped. The new tag applies only where the code is provably between operations.

## D. Bounded classification audit

| Site | Classification | Action |
|---|---|---|
| `project-studio.js:347/349/368/399` (6 throws) | completed worker + local validation | already `{stopped:true}` (prior assignments) |
| `project-studio.js:241` `apply()` fingerprint | completed worker + local state race | **fixed now** |
| `project-studio.js:238` current() Stop | boundary Stop | **fixed now** |
| `project-studio.js:238` folder change | boundary local state | **fixed now** |
| `project-studio.js:267` savedTestsOnly | pre-dispatch (executionId null, no execution created) | correctly left untagged |
| `studio-repair-council.js:27` parseReport | completed boundary (`completed=true`) | correctly left untagged |
| `studio-repair-council.js:72/74` reserve guards | pre-dispatch, thrown before `try`/reserve | correctly left untagged |
| Worker active / termination unverified | transport errors carry `stopped:false`/`unknownOutcome` | unchanged |

No remaining same-class hazard was found in the two orchestration files. Scope was limited to these paths; no architecture or unrelated error-handling changes.

## E. Changes

| File | Change |
|---|---|
| `src/services/project-studio.js` | current(): Stop `{ownerStop:true,stopped:true}`, folder change `{stopped:true}`; apply(): fingerprint `{stopped:true}` |
| `tests/studio-recovery-availability.test.js` | 3 tests: fingerprint mismatch (line 138), between-stage owner Stop (153), changed root (164) |

No other files edited. Unrelated local work preserved.

## F. Verification

| Command | Result |
|---|---|
| `node --test tests/studio-recovery-availability.test.js` | **13/13 pass**, exit 0, 16.7 s |
| 5-file targeted (availability, council, reviewer-capture, retry-delete, project-studio) | **71/71 pass**, exit 0, 115.2 s |
| 12-file Stage B regression (recovery, worker, failover, executions, retry, project-studio, handoffs, media, privacy, budget, correction, availability) | **143/143 pass**, exit 0, 2412 s (ran while a reviewer process was active; no failures) |
| Full `npm test` (serial, 128 MiB) | **923 tests, 923 passed, 0 failed, 0 skipped, 0 cancelled, exit 0, 1077.4 s** |

Node v26.13.0. No Windows MXC failure occurred; no F1 predicate was triggered. All fixtures disposable; production state untouched.

## G. Independent Claude Code review

- **First attempt:** launched fresh; failed before producing findings (`product-error`, invalid-result; unattended tool-permission denial). Not counted as a review.
- **Retry:** launched fresh with a file-read-only brief; **completed with PASS**.
- **Access:** read the final local source and tests directly; shell/git and test execution were disallowed, so its review is **static-only** (no `git diff`, no red/green run). It reviewed the final post-edit code — no changes were made after its review.
- **Findings:** A–G all confirmed. All three tags are at completed boundaries; `ownerStop:true,stopped:true` is correct at `current()`; fingerprint tagging does not weaken the stale-workspace guard (unconditional check plus `resumePlan`); folder-change tagging does not weaken pinned-root rejection; each test fails with 3+ assertions if its tag is removed; the audited untagged sites are correctly left alone; no unrelated behavior change observed.
- **Decision:** **PASS**, with the explicit limitations above.

## H. Safety gates

| Control | Result | Basis |
|---|---|---|
| Termination evidence | PASS | tags only at completed boundaries; live-worker paths unchanged |
| Unknown outcomes | PASS | `unknownOutcome:true` first term still wins; existing tests |
| Owner Stop | PASS | preserved `ownerStop`; boundary-only `stopped`; test |
| Workspace locks | PASS | release only through `writeEnded`; unknown retains lock |
| Checkpoints | PASS | fingerprint rejection unchanged; changed checkpoint blocks retry |
| Retry idempotency | PASS | retry paths untouched; existing tests |
| Independent Tester/Reviewer | PASS | gates untouched; prior suites green |
| Project isolation | PASS | pinned-root check retained and tested |
| Owner acceptance | PASS | `accept()` untouched |

## I. Final disposition

**VERIFIED — for the G-1b scope.**

The three reported sites are corrected with evidence-supported classification, the bounded audit found no remaining same-class hazard in the orchestration files, targeted and full serial suites pass, and a fresh separate-context reviewer (static-only) returned PASS on the final diff. No commit, push, deploy, live provider call, production write, lock release, or backend restart occurred.

**Overall BGLAD Phase 1 recommendation:** suitable to present to the owner for **explicit acceptance**, with these recorded caveats: the independent review was static-only (no shell/tests), the Windows MXC intermittent remains open and tracked (fail-closed, diagnostics in place), and no live/browser functional verification has been performed. Phase 2 remains separately authorized.

**Smallest justified next step:** owner acceptance decision on this record; if accepted, carry the MXC predicate-capture and the missing live functional evidence as Phase 2 prerequisites rather than reopening G-1b.
