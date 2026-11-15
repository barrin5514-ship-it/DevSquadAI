# BGLAD Phase 1 — F-1 Repair Council Termination-Classification Correction

## 1. Baseline

- **Repository:** `C:\Users\barri\OneDrive\Desktop\Next Chapter Projects\DevSquadAI`
- **Branch / HEAD:** `feature/workspace-ui-redesign` / `5790f5c6184ac0fd999325b7aa40166996b4d9a9`; empty index.
- **Working tree at start:** 63 modified tracked files, 35 untracked entries; all preserved.
- **Production state:** regular backend PID 29168 on 127.0.0.1:3000, observed only; production SQLite last written 2026-11-13 17:40:48, untouched throughout.
- **F-1 confirmed before editing:** `studio-repair-council.js:99` held `const unknown=error?.unknownOutcome===true||error?.stopped===false;` — the pre-F2 classifier — while `project-studio.js:405` already used the evidence-based `dispatchStarted` rule.
- **Focused test environment:** disposable temp databases/workspaces, fixture workers, no providers, serial execution.

## 2. Root-cause findings and dispatch-evidence analysis

The council's `call()` already creates an execution and wires `onEvent`/`onFailure` into it (`studio-repair-council.js:81-107`), so it has the same verified dispatch evidence as the main loop. It simply never consulted that evidence when classifying a thrown error: any error without `stopped` (notably a future malformed or unclassified post-dispatch failure) was treated as `failed`/terminated, which could let `unknownCall` stay false and permit `startCorrection()` from an unresolved call.

A second, adjacent defect was independently identified by the separate-context reviewer and confirmed in source: `project-studio.js:347` recorded `status:'completed'` for Tester/Reviewer **before** validating the response envelope. A resolved-but-malformed reply therefore threw a plain `Error`, the catch re-read `status:'completed'`, set `dispatchStarted=true`, and downgraded the completed reply to `unknown` — suppressing normal correction/failover and showing a misleading unknown-outcome alert. This is the same class of bug the F-1 repair fixes in the council path.

## 3. Source files changed

1. **`src/services/studio-repair-council.js`** — `call()` now tracks `completed=true` immediately after `s.workers.call` resolves (line 94), and the catch classifies:
   `dispatched` = execution evidence has a stage status, `launchAcknowledged`, a PID, or a recorded DeepSeek/native response;
   `unknown = !completed && (unknownOutcome===true || stopped===false || (stopped!==true && dispatched))` (line 102).
   A resolved reply that then fails `parseReport` is therefore a known failed call; a started worker with missing termination evidence is unknown and fenced.
2. **`src/services/project-studio.js:347`** — Tester/Reviewer envelope validation now throws `{stopped:true}` (a completed boundary), and `status:'completed'` is recorded only after the envelope and content-safety checks pass. `:349` (Builder empty workspace) and `:368` (Builder no files for a saved plan item) also throw `{stopped:true}` because the worker reply had completed.

No other provider, phase, schema, or permission behavior was changed.

## 4. Test files changed

1. **`tests/studio-repair-council.test.js`** — three new tests:
   - line 300: started council voter fails with missing `stopped` → execution `unknown`, outcome `advice_only`, no `correction_started`, alert says the response could not be confirmed;
   - line 316: resolved reply with an unusable envelope → executions `failed`/`terminated`, outcome `missing_quorum` (not `advice_only`), no correction;
   - line 332: pre-dispatch failure without `stopped` → execution `failed`/`terminated`, council still agrees, `corrections===1`, correction starts.
2. **`tests/studio-recovery-availability.test.js:119`** — resolved Tester reply with an invalid envelope → execution `failed`/`terminated`, `writeAccess.unknownOutcome===false`, retry remains available (main-loop completed boundary).

## 5. Original versus corrected behavior

| Situation | Before | After |
|---|---|---|
| Council worker started, error without `stopped` | treated as known `failed`; could allow a correction | `unknown`; `advice_only`; no correction, no fallback call |
| Council reply resolved, then local envelope parse fails | `failed` (accidentally correct, for the wrong reason) | `failed` by explicit completed-boundary rule |
| Council worker fails before any dispatch evidence | `failed` | unchanged: `failed`, recoverable |
| `stopped:false` / `unknownOutcome:true` | `unknown` | unchanged: `unknown` |
| `stopped:true` | known | unchanged |
| Main-loop Tester/Reviewer resolved but malformed envelope | recorded `completed`, then downgraded to `unknown`; correction suppressed | `failed`/`terminated`, verified checkpoint, retry available |
| Main-loop Builder empty workspace / empty saved-plan item | plain `Error` → potential `unknown` | `stopped:true` known failure |

## 6. Classification of completed responses and parsing errors

A resolved `s.workers.call` means the worker delivered a complete reply (native transports resolve on child `close`; DeepSeek resolves after the full HTTP body). For council calls, `completed` captures exactly that boundary: `parseReport` failure is a local envelope problem on a finished operation and is recorded `failed`/`terminated`, not `unknown`. For the main loop, the same rule is now expressed by tagging the post-response validation errors `{stopped:true}` and recording `completed` only after validation. Missing `stopped` on a started worker still defaults to uncertainty; pre-dispatch errors still default to a recoverable known failure.

## 7. Unknown-outcome and termination-safety evidence

- `unknownCall` remains a sticky accumulator (`||=`) gating both `startCorrection` (`discuss:196`) and `fallbackOffer` (`:199`); the new test asserts no correction event and no fallback dispatch.
- Execution evidence is server-generated by transport callbacks, not worker-supplied packet data, so `dispatched` cannot be spoofed through a reply.
- Failover still refuses anything but `stopped===true` (`studio-failover.js:48`); recovery still refuses `writeAccess.unknownOutcome`; locks remain retained for unknown outcomes.
- Explicit `stopped:true`/`stopped:false`/`unknownOutcome` paths and pre-dispatch recovery are unchanged.

## 8. Targeted test results

| Command | Result |
|---|---|
| `node --test tests/studio-repair-council.test.js` | **24/24 pass**, 0 fail, exit 0, 33.2 s (includes 3 new) |
| `node --test tests/studio-recovery-availability.test.js` | **9/9 pass**, 0 fail, exit 0, 10.9 s (includes 1 new) |
| `node --test --test-concurrency=1` 8-file set (council, availability, project-studio, worker-recovery, plan, workflow pipeline, media, handoffs) | **111/111 pass**, 0 fail, exit 0, 116.4 s |
| `node --test --test-concurrency=1` 10-file Stage B set (recovery, failover, executions, reviewer/retry, package scope, project-studio, handoffs, team budget, worker recovery, availability) | **116/116 pass**, 0 fail, exit 0, 95.4 s |

## 9. Full Windows serial suite

`npm test` (existing `scripts/test-serial.js`, `--test-concurrency=1`, 128 MiB heap), Node v26.13.0:

- **919 tests, 919 passed, 0 failed, 0 skipped, 0 cancelled, exit 0, duration 685.3 s.**
- No MXC termination failure occurred in this run; the F1 diagnostic predicate was therefore not triggered and nothing needed preserving.
- Historical runs for context: 908/903/5 (original), 910/910/0, 915/904/11, 915/913/2, 915/915/0. The 919 total reflects the 4 added tests.

## 10. Remaining F1/MXC risks

- The Windows MXC intermittent termination-predicate failure remains **unresolved**; only diagnostics exist (no reinspection). This repair did not touch it.
- The 28 s MXC npm timeout under serial load and the 1200 ms owner-stop fixture race remain open and untested here.
- No live/browser verification was performed; all evidence is fixture-based.

## 11. Reviewer identity and independence

A focused **Claude Code** subagent was launched through the harness's native integration in a separate context. It read the actual local files (council, project-studio, executions, failover, workers, transport, both test files), had no shell access so could not run `git`/tests, and returned **PASS WITH CONCERNS** with no defect in the council repair itself. Its one substantive finding — the main-loop completed-before-validation misclassification — was independently confirmed by the coordinator in source and fixed here. This is genuine separate-context review of the council fix; the subsequent project-studio edit has not been re-reviewed by Claude. Codex was not used (its integration failed twice in the previous assignment; no new diagnostic evidence justified retrying it).

## 12. Unrelated work preservation

- Working tree before: 63 modified / 35 untracked; after this report: 63 modified / 36 untracked.
- Changed-file hashes after work: `studio-repair-council.js` `74DD336E…`, `project-studio.js` `A59F83FB…`, `studio-repair-council.test.js` `D9167E19…`, `studio-recovery-availability.test.js` `305F608A…`.
- No reset/clean/stash/rebase; no unrelated file edited.

## 13. Restrictions

No commits, pushes, merges, rebases, deployments, live Dev Squad provider calls, credential changes, production DB/workspace writes, lock releases, or backend restarts. Backend PID 29168 and production DB mtime unchanged. Only disposable fixtures were used.

## 14. Final status and next step

**VERIFIED — for this F-1 repair.**

The inconsistency is corrected at its smallest coherent location, missing termination evidence after dispatch can no longer authorize a council correction, pre-dispatch failures remain recoverable, completed worker replies are no longer misclassified, targeted and full serial suites pass, and existing work is intact. This does **not** complete BGLAD Phase 1: the MXC intermittent (F1) and the live functional evidence gap remain open.

**Recommended next step:** owner review of this diff; then, for Phase 1 closure, capture the F1 termination predicate if the MXC intermittent recurs (diagnostics are in place) and perform the remaining independent test-quality review when the Codex integration is functional. Do not start Phase 2.
