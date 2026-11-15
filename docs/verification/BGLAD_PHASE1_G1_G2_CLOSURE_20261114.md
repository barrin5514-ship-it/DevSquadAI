# BGLAD Phase 1 — G-1/G-2 Targeted Repair and Independent Closure Review

## A. Baseline

- **Repository:** `C:\Users\barri\OneDrive\Desktop\Next Chapter Projects\DevSquadAI`
- **Branch / HEAD:** `feature/workspace-ui-redesign` / `5790f5c6184ac0fd999325b7aa40166996b4d9a9`; empty index.
- **Starting worktree:** 63 modified tracked files, 37 untracked entries (all preserved).
- **Target baselines:** `project-studio.js` `A59F83FB…`, `studio-recovery-availability.test.js` `305F608A…`.
- **Production state:** backend PID 29168 on :3000 untouched; production SQLite last write 2026-11-13 17:40:48, unchanged throughout; all tests used disposable temp fixtures.
- **Scope:** only the three post-response Reviewer-decision throws (G-1) and the dispatch-evidence test (G-2). No reset/clean/stash/checkout.

## B. G-1 — Reviewer decision failure classification

**Three throws confirmed at `project-studio.js:399`** (single dense line):
1. `Independent review does not match the current files and test evidence`
2. `Project changed during review`
3. `Review cannot approve work without passing independent Tester evidence`

**Lifecycle boundary verified:** each is reachable only after `response = await this.workers.call(...)` resolves successfully, and after the shape check at `:347` has passed. For `phase==='reviewer'`, `:347` records `status:'completed'` before control reaches `:399`. If the worker call throws, control goes to the inner catch (`:283`) and never reaches `:399`. These are therefore local post-response validation failures on a fully received reply.

**Original classification:** plain `Error` → outer catch (`:405`) saw `dispatchStarted=true` (completed execution evidence) and `stopped` undefined → `unknownTermination=true`, recording a deterministic failure as `unknown` and blocking `resumePlan`.

**Corrected classification:** all three now throw `Object.assign(Error(...),{stopped:true})`. `unknownTermination` is false (the `unknownOutcome===true` disjunct would still win if set), the execution records `failed`/`terminated`, and `writeAccess.unknownOutcome` stays false so an authorized retry remains possible.

**Why safe:** no files were applied before these checks; no process/remote ambiguity exists (the reply completed); `stopped:true` is exactly the completed-boundary signal already used for the envelope checks at `:347`, `:349`, `:368`. Locks, checkpoints, independence and acceptance gates are untouched.

## C. G-2 — Dispatch-evidence test quality

**Original deficiency:** the Tester test returned `{files:[]}` without emitting any `onEvent` evidence, so `dispatchStarted` was false regardless of the `{stopped:true}` annotation — the test could pass even if the post-dispatch tag were reverted.

**Correction:** the fixture now emits trusted dispatch evidence through the real callback:
`rest[2].onEvent({status:'running',pid:4321,birth:'fixture-birth',launchAcknowledged:true})` before returning the invalid reply. `rest[2]` is the production `options` object whose `onEvent` writes the execution record — not a fabricated reply field.

**Assertions now:** `failed` status, `terminated` outcome, `evidence.launchAcknowledged===true`, `evidence.pid===4321`, `writeAccess.unknownOutcome===false`, `resume.available===true`, exactly one Tester execution.

**New direct G-1 test:** a dispatched Reviewer reply with a mismatched `artifactHash` now asserts the same known-failure classification (`failed`/`terminated`, `launchAcknowledged`, `unknownOutcome:false`, resume available, exactly one Reviewer execution). Removing the `{stopped:true}` tags flips execution status to `unknown` and `unknownOutcome` to true, failing both tests on multiple asserted fields.

## D. Code changes

| File | Change |
|---|---|
| `src/services/project-studio.js` | Three `throw Error(...)` at line 399 wrapped with `Object.assign(...,{stopped:true})`. No other logic changed. |
| `tests/studio-recovery-availability.test.js` | Tester test strengthened with `onEvent` dispatch evidence + extra assertions; new Reviewer binding-failure test at line 129. |

Final hashes: `project-studio.js` `5D559303…`, `studio-recovery-availability.test.js` `3C673EF6…`. All other local work preserved (63 modified / 37 untracked before the report; 38 untracked after).

## E. Tests

| Command | Result |
|---|---|
| `node --test` availability + reviewer-capture + retry-delete + repair-council + project-studio | **68/68 pass**, 0 fail, exit 0, 83.3 s |
| `node --test tests/studio-recovery-availability.test.js` | **10/10 pass**, exit 0, 11.4 s (includes both new tests) |
| `node --test --test-concurrency=1` 12-file recovery/reviewer regression set | **135/135 pass**, 0 fail, exit 0, 218.1 s |
| `npm test` (serial runner, 128 MiB heap) | **920 tests, 920 passed, 0 failed, 0 skipped, 0 cancelled, exit 0, 596.3 s** |

Node v26.13.0. No Windows MXC termination failure recurred; no F1 diagnostic predicate was triggered.

## F. Independent Claude Code review

**Context:** a fresh Claude Code subagent (`claude-g1g2-review`) was launched after the edits and completed with an inline report; it had no continuity with implementation. It read the final `project-studio.js` (lines 230–429), `studio-executions.js`, `studio-recovery.js`, `studio-independence.js`, `studio-failover.js` (partial), and the final availability test in full; it grepped the supporting tests.

**Access limitations (disclosed):** shell/git and test execution were denied in its sandbox; it could not run `git diff` or the tests and could not mechanically confirm HEAD. Its verification is static only. It did read the final post-edit code, so its review covers the delivered diff.

**Findings:**
- **A–D confirmed:** the three throws are genuinely post-response; `{stopped:true}` is correct; `unknownOutcome:true` would still override; both new tests are regression-sensitive (fail if the tags are removed) and use trusted evidence injection, not fabricated reply fields.
- **E — three adjacent same-class sites remain (outside the authorized G-1 scope):**
  1. **HIGH** `project-studio.js:241` (`apply()`): `throw Error('Project changed outside this run; no worker patch was applied')` — plain, reachable after a completed worker response during builder/tester apply; would be misclassified `unknown` once dispatch evidence exists.
  2. **HIGH/MEDIUM** `project-studio.js:238` (`current()`): `throw Object.assign(Error('Stopped'),{ownerStop:true})` lacks `stopped:true`, unlike other owner-abort sites; an owner Stop between worker calls would be recorded `unknown` instead of a clean cancellation.
  3. **MEDIUM** `project-studio.js:238` (`current()`): `throw Error('Selected project folder changed')` — same untagged defect.
- **F — diff boundary:** could not be mechanically confirmed without git; direct inspection found no unrelated edits in the two files.

**Decision: PASS WITH CONCERNS.** It judged the submitted diff correct, safe, and well-tested, but withheld plain PASS because the G-1 *class* is not fully closed: identical untagged post-response throws survive in `apply()` and `current()`.

**Coordinator scope decision:** those sites are outside the owner-authorized "three Reviewer decision errors" scope, and the assignment requires reporting an expansion before implementing it. **They were deliberately not modified.** They are recorded below for a follow-up patch.

## G. Safety gates

| Control | Result | Evidence |
|---|---|---|
| Unknown outcome | PASS | `unknownOutcome:true` first disjunct; tests + source |
| Missing termination evidence | PASS | classifier requires stopped or evidence; tests |
| Worker/descendant termination | PASS | unchanged fail-closed observer path |
| Workspace locks | PASS | release only via `writeEnded`; unknown keeps lock |
| Retry idempotency | PASS | unchanged retry/retry-request paths; tests |
| Checkpoint integrity | PASS | unchanged fingerprint checks; tests |
| Recovery after interruption | PASS | `resumePlan` unchanged; tests |
| Provider authorization | PASS | no provider/policy changes; fixture-only |
| Independent Tester evidence | PASS | `hasIndependentTests` untouched |
| Independent Reviewer evidence | PASS | reviewer binding checks only gained a classification tag |
| Owner acceptance | PASS | `accept()` untouched |
| User-file preservation | PASS | apply order unchanged; empty-file throws precede writes |
| Project isolation | PASS | pinned-root checks unchanged |
| Failure-history recording | PASS for the six tagged throws; **PARTIAL** for the three adjacent sites (E) |

## H. Remaining issues

1. **G-1b (new, not implemented):** `project-studio.js:241` `apply()` fingerprint throw, `:238` `current()` folder-change throw, and `:238` ownerStop throw need `{stopped:true}` (ownerStop should pair with `stopped:true` per the codebase convention). Without it, deterministic post-dispatch failures — including an owner Stop between stages — are recorded as unknown and block retry. Fails safe, but recovery friction and misleading alerts.
2. **MXC intermittent:** still unresolved; diagnostics in place; fail-closed; no recurrence in this run.
3. **Independent review limitation:** Claude could not run git/tests; its verdict is static-only. No Codex review exists.
4. Full-suite evidence is coordinator-run; the independent reviewer did not reproduce it.

## I. Final status

**PARTIALLY VERIFIED.**

G-1 (the three authorized Reviewer-decision throws) and G-2 (dispatch-evidence test) are corrected and independently confirmed by the fresh Claude review, with targeted and full regression suites green (920/920, exit 0). The final status is not VERIFIED because that same review found three adjacent, same-class, untested misclassification sites that remain open, and because the independent review was static-only (no git/test execution).

**Overall Phase 1 acceptance recommendation:** **do not accept yet.** Authorize one small G-1b patch (four tags: the three sites above, with ownerStop paired) plus two focused tests, then re-run the targeted suites and obtain a brief re-review of that delta. The MXC intermittent may remain a tracked, fail-closed risk and need not block acceptance by itself. Phase 2 stays blocked until G-1b is closed or explicitly waived.

No commits, pushes, merges, deploys, live Dev Squad provider calls, credential changes, production database/workspace writes, lock releases, or backend restarts occurred. The only persistent write is this report.
