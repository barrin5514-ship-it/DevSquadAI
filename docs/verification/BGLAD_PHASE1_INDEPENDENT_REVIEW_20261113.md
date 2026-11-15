# BGLAD Phase 1 — Retry-Contract Review (same-context audit)

Filename is mandated as "INDEPENDENT_REVIEW". **This review is not independent.** It was performed in the same DeepSeek Harness session that implemented the Phase 1 corrections. No separate Codex context, separate model, or separate provider was used. Findings are therefore vulnerable to confirmation bias and must be read with that limitation (F8).

## A. Review identity and scope

- **Reviewer context:** DeepSeek Harness Web session, same conversation/context that authored the Phase 1 test changes.
- **Independence classification:** same-context / self-review. Not independent.
- **Date:** 2026-11-13 (America/New_York). **Environment:** Windows, Node v26.13.0, npm 11.20.0, local SQLite fixtures only.
- **Repository:** `C:\Users\barri\OneDrive\Desktop\Next Chapter Projects\DevSquadAI`
- **Branch / HEAD:** `feature/workspace-ui-redesign` / `5790f5c6184ac0fd999325b7aa40166996b4d9a9`
- **Index:** empty. **Tree at review start:** 62 modified, 32 untracked entries. Unchanged from the Phase 1 report (verified by hash and status counts).
- **Reviewed files:**
  - `tests/reviewer-capture.test.js` (SHA-256 prefix `2212113DB67BD838`)
  - `tests/studio-retry-delete.test.js` (`D87D78C4A8F1EF22`)
  - `src/services/project-studio.js`, `studio-recovery.js`, `studio-executions.js`, `studio-run-scope.js`, `studio-failover.js`, `demo-cli-transport.js`, `studio-workers.js`, `studio-npm-runner.js`, `native-process-observer.js`, `windows-process-observer.cs`, `demo-isolation.js`
  - `tests/helpers/workflow-debug-fixture.js`, `tests/studio-package-scope.test.js`, `tests/studio-worker-recovery.test.js`, `tests/studio-recovery-availability.test.js`
  - `docs/BGLAD_CURRENT_STATE_HANDOFF.md`, `AGENTS.md`
  - Historical logs: `%TEMP%\devsquad-bglad-full-serial-20261113.log` (original 908-test run), rerun 1 (909/1), rerun 2 (910/0).
- **Method/limits:** read-only Git diff against HEAD (no index changes), source tracing, log analysis, one fresh targeted run of the two test files (12/12). No full-suite rerun was performed, so 910/910 is corroborated from logs, not independently reproduced. No live/UI verification.

## B. Original five failures — independent re-analysis

Established facts: `git show HEAD:src/services/studio-recovery.js` contains **zero** `unknownOutcome` occurrences; the replay fence exists only in the uncommitted working tree (`studio-recovery.js:70`). Both test files were unmodified from HEAD before Phase 1, and their last committed change (`d4d0ef5`) predates the local fence. The failures therefore reflect tests written to an older contract, not a code regression introduced by the fence.

| # | Test / original assertion | Original fixture | Updated assertion/fixture | Production behaviour | Justified? | Coverage | Finding |
|---|---|---|---|---|---|---|---|
| 1 | `reviewer-capture:26` expected `resume.phase==='reviewer'`, `available===true` | `output_limit, stopped:false, writeAccessEnded:true` | `stopped:true` fixture; resume assertions unchanged | `stopped:false` ⇒ `unknown=true` ⇒ fence refuses; phase undefined | **Yes** — fixture asserted retry without verified termination | Positive path + new negative (L64) | Correct, but no execution-record assertion (F3) |
| 2 | `reviewer-capture:57` (findings) expected retry `202` | same `stopped:false` | `stopped:true`; fallback disabled until retry, then enabled | same fence refusal | **Yes** | verifies reviewer-only, no role swap | Bounded-fallback assertion now genuinely exercised |
| 3 | `reviewer-capture:57` (usage_limit) expected retry `202` + `bounded_run_disallows_fallback` | same `stopped:false` | `stopped:true`; policy enabled before retry | same fence refusal | **Yes** | exact branch exercised (`studio-failover.js:48`) | Good |
| 4 | `studio-retry-delete:25` expected Retry to proceed | `connection_error, stopped:true, unknownOutcome:true` | `stopped:true` only (known failure); old execution asserted `failed` | unknown outcome ⇒ 409 by design | **Yes** — the original test contradicted itself | positive + new negative (L36) | Correct |
| 5 | `studio-retry-delete:33` Edit & Retry proceeds | same `unknownOutcome:true` | same safe failure | same 409 | **Yes** | same | Correct |

No assertion was found that passes without exercising its claimed protection: the new negative tests would fail (retry would dispatch) if the fence were removed, and the positive tests would fail (409) if the fence were over-broad.

## C. Unknown-outcome and recovery safety findings

- **Confirmed terminated failure:** allowed. `resumePlan` (`studio-recovery.js:67-74`) requires paused/stopped, no unknown flag, matching checkpoint, valid evidence. Verified by tests 1–5 and code tracing.
- **Termination confirmed, outcome unknown (`unknownOutcome:true`):** blocked. `writeAccess.unknownOutcome` is persisted by `releaseWrite` (`project-studio.js:418`) and checked at `studio-recovery.js:70`; retry throws 409 before any record/dispatch. Verified by new negative tests and existing `studio-recovery-availability.test.js:88`.
- **Unverified termination (`stopped:false`):** classified unknown, blocked; lock retained unless `writeEnded` proves the writer gone. Fixture tests confirm 409 and no dispatch.
- **Released write access ≠ known outcome:** `releaseWrite` records `unknownOutcome` independently of `verifiedCheckpoint`; negative tests show write release does not authorize replay.
- **Reviewer-only retry:** scope is rebuilt as `reviewOnly, maxCalls:1` (`project-studio.js:86`); tests assert roles unchanged, exactly one extra Reviewer call, one provider body, tests/checkpoint unchanged, duplicate 409.
- **Same-chat retry:** same chat id, project id and workspace root; attempt=2; one `retry_started`; prior execution preserved; stale write rejected (`stale worker write`); no second execution on refusal.
- **Changed workspace:** retry 409 with no dispatch; request id unchanged; tested checkpoint preserved (test L73–78).
- **Intentional conservative restrictions (not defects):** remote (DeepSeek/Nemotron) unknown outcomes cannot be reconciled via process evidence (`studio-executions.js:33-34`); missing PID/birth evidence keeps the lock. These block recovery by design.

## D. Test-quality review

**Strong**
- Negatives assert state, not just codes: `resume.available===false`, reason match, call count, provider-body count, tests JSON and checkpoint equality, `writeAccess.unknownOutcome`, execution `status/evidence.outcome`, zero `studio_retry_requests` rows.
- Positive reviewer test asserts testedRevisionHash binding, saved-file packaging, no Builder/Tester recall, and post-completion duplicate 409.
- Retry-delete asserts prior file content, stale-write rejection, attempt counter, retry event count, and old execution `failed`.

**Weak / missing**
- Group A never asserts the failed Reviewer execution row (status/checkpoint) is preserved (F3).
- Duplicate protection is proven via chat status/active guard, not retry-request idempotency (F4).
- Changed-workspace test does not assert the refusal names changed files (F5).
- New request-id binding is not asserted in retry-delete (only attempt/event counts).
- No restart-between-failure-and-retry case for these two paths (restart coverage exists elsewhere).
- Fixtures stub `workers.call`, so provider/transport classification (including remote ambiguity) is not exercised here (F7).

**Would they catch the regressions?** Removing the fence → negatives fail (dispatch). Over-broad fence → positives fail (409). Duplicate Reviewer dispatch → phase-count assertions fail. Stale evidence reuse → changed-workspace test fails. Missing prior-record preservation → not caught (F3).

## E. Windows MXC analysis

**What MXC is here:** the Windows sandbox backend selected explicitly by `isolationArgs` (`demo-isolation.js:12-18`): Codex launcher with permission profile `devsquad_demo`, `windows.sandbox="mxc"`, no network, restricted filesystem; used for generated/npm tests (`studio-npm-runner.js:88,105-127`) and native fixtures.

**Observed failures**
1. Rerun 1: `studio-package-scope` "real Windows MXC loads a manifest-free CommonJS test…" → `code:'test_process_unknown', stopped:false` ("Isolated test process termination is unknown") after 1702 ms; 3/3 green in isolation.
2. Regression group: `studio-worker-recovery` owner-stop case failed with the timeout rejection; 13/13 green in isolation.

**Mechanism:** `StudioWorkers.command` (`studio-workers.js:153-159`) spawns the MXC launcher, captures PID/birth/descendants, and on `close` performs **one** inspection: `stopped` requires `verified && processes.length===0 && childrenGone`. The observer (`native-process-observer.js:19-22`, Toolhelp snapshot in `windows-process-observer.cs`) returns fail-closed `{verified:false}` on any inspection error and enumerates the target plus descendants.

**Evidence for a teardown-observation race:** there is no settle/retry window on normal close; Windows may briefly still expose an exiting process/handle, and descendant teardown can lag the launcher's close. Under serial load this window widens. The failure is fail-closed (no pass recorded), never a false pass. The second flake is a different race: the worker-recovery fixture uses a 1200 ms test timeout while owner-stop depends on `setImmediate` abort ordering (`studio-worker-recovery.test.js:28`), so load can make `timeout` win over `owner_stop`.

**Not established:** which predicate failed (process still visible vs. inspection error) — the rejected error carries no lifecycle details. PID reuse could cause a false rejection but not an unsafe acceptance. Root cause is therefore **unresolved intermittent**, bounded, fail-closed.

**Recommended next diagnostic (not performed):** include the terminal lifecycle event (`terminationVerified`, observed process count, descendants, killConfirmed) in the test failure message; add a bounded (1–2 s) re-inspection grace on normal close before declaring unknown; keep fail-closed afterwards. Separately, decouple the 1200 ms fixture timeout from owner-stop ordering.

## F. Regression evidence

- **Original run (examined):** 908 tests, 903 pass, 5 fail, 0 skip, exit 1; exactly the five failures above (log verified).
- **Rerun 1 (examined):** 910 tests, 909 pass, 1 fail, exit 1, 483.2 s; only the MXC package-scope test.
- **Rerun 2 (examined):** 910 tests, 910 pass, 0 fail, 0 skip, 0 cancelled, exit 0, 491.5 s; serial runner `scripts/test-serial.js`, `--test-concurrency=1`, 128 MiB heap; no provider-request errors in log.
- **Executed during this review:** `node --test tests/reviewer-capture.test.js tests/studio-retry-delete.test.js` → 12 tests, 12 pass, 0 fail, 0 skip, exit 0, 11.9 s (temp fixtures only).
- 910/910 is **corroborated by log**, not independently reproduced (full-suite rerun out of scope). Totals and inventory are consistent (103 `tests/*.test.js` + pilot fixture = 104 runner paths; 910 leaf tests).

## G. Findings and severity

| ID | Severity | File:line | Trigger | Evidence | Consequence | Recommendation | Confidence |
|---|---|---|---|---|---|---|---|
| F1 | MEDIUM | `studio-workers.js:156`, `native-process-observer.js:19-22` | Process still visible/exiting at `close`, or inspection error, under load | Rerun-1 failure; single-shot inspection; fail-closed | Intermittent false rejection of valid MXC test runs; gate instability | Bounded re-inspection grace after close; log lifecycle evidence; keep fail-closed | High that mechanism exists; medium that it is the sole cause |
| F2 | MEDIUM | `project-studio.js:405` vs `studio-failover.js:48` | Worker throws without `stopped` | Recovery treats undefined as terminated; failover requires `stopped===true`; such throws exist (pre-dispatch/parse: `studio-workers.js` config, JSON, storage errors) | Potential replay of an ambiguous post-dispatch error if one ever omits `stopped`; asymmetry | Default unknown unless `stopped===true`, or annotate pre-dispatch errors explicitly | Medium; no ambiguous post-dispatch path demonstrated |
| F3 | LOW | `reviewer-capture.test.js:26-33` | Failed Reviewer execution not asserted | Only call/phase counts asserted | Regression in execution evidence/checkpoint binding could pass | Assert failed Reviewer execution status and `checkpoint_hash===testedRevisionHash` | High |
| F4 | LOW | `reviewer-capture.test.js:32`; `studio-retry-delete.test.js:26` | Duplicate request | 409 comes from status/active gate, not `studio_retry_requests` | Idempotency-table regression undetected | Add duplicate-after-accepted-request assertion against retry-request row | High |
| F5 | LOW | `reviewer-capture.test.js:73-78` | Changed workspace | 409 asserted; reason not | Weaker proof that changed files are identified | Assert refusal reason names changed file | High |
| F6 | LOW | `studio-worker-recovery.test.js:28` | 1200 ms timeout vs abort ordering | Rerun-1 failure message | Flaky owner-stop classification | Raise/decouple fixture timeout from abort | Medium |
| F7 | LOW | both test files | Fixtures stub `workers.call` | Diff inspection | Transport/provider classification not covered here (covered elsewhere) | Note scope; no change required | High |
| F8 | LOW (process) | this review | Same-context reviewer | Session identity | Confirmation bias; not independent assurance | Separate-context review before relying on "independent" label | High |

No CRITICAL or HIGH findings. No evidence that the Phase 1 corrections weakened a safety control.

### Safety-control audit

| Control | Result | Evidence |
|---|---|---|
| Unknown outcome no replay | PASS | Negative tests (executed), fence source, existing test |
| Unverified termination no dispatch | PASS | `stopped:false` tests; lock retention source |
| Workspace locks no force release | PASS | Source; tests assert lock counts/`writeAccess` |
| Process identity (PID/birth/descendants) | PASS (fail-closed) | Observer source; MXC failures fail closed |
| Checkpoint integrity | PASS | Changed-workspace test 409 |
| Retry idempotency | PARTIAL | Status/active guards tested; retry-request idempotency not (F4) |
| Provider authorization | PASS (in-scope) | `providerBodies===1`; failover scope checks; no live calls |
| Historical evidence preserved | PARTIAL | Builder asserted; Reviewer record not (F3) |
| Independent testing tied to revision | PASS | `testedRevisionHash`, unchanged tests JSON |
| Independent review / no self-review | PASS (source) | Role/family checks untouched; not re-executed here |
| Final acceptance owner-only | PASS (source) | Acceptance gate unchanged |
| Project isolation | PASS (source) | Root hash/pinned root checks; no cross-project changes |

## H. Final review decision

**PASS WITH CONCERNS.**

- All five Phase 1 corrections are justified: the original fixtures asserted recovery after unverified termination or explicitly unknown outcomes; the fence is correct, pre-existing at the working-tree level, and preserved. The two test files now test safe retry and unsafe-refusal separately, with genuine state assertions.
- Unknown-outcome protections remain intact (executed negatives + source).
- No CRITICAL/HIGH defect found. F1/F2 are MEDIUM follow-ups; F3–F7 are coverage/documentation gaps.
- MXC is an **unresolved intermittent**, fail-closed observation race; a single passing rerun does not prove the underlying probe reliable.
- This is a same-context review (not independent) and provides no live/UI functional evidence.

**Phase 2 recommendation:** accept the Phase 1 code/test corrections with these concerns recorded; authorize a targeted MXC reliability fix (bounded re-inspection + lifecycle evidence) and a genuinely separate-context review before Phase 2 work depends on the serial gate. Do not treat this report as independent verification or as live functional proof.

_Review made no changes to application source or tests. Only this report was created (untracked). No commits, pushes, provider calls, database changes, or backend restarts._
