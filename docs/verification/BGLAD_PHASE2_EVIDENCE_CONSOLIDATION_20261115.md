# BGLAD Phase 2 — Evidence Consolidation (documentation checkpoint)

Generated 2026-11-15 by the DeepSeek Harness coordinator. **Documentation only:** no application/test code, databases, Git history, branches, worktrees, or services were changed.

## A. Executive summary

- **Phase 1:** accepted by the owner as a supervised reliability milestone with six documented limitations (recorded in `BGLAD_PHASE1_ACCEPTANCE_RECORD_20261114.md`).
- **Gate 2A:** operational baseline completed in-session with disposition **READY WITH LIMITATIONS**. No persisted Gate 2A report exists. The regular backend is stale relative to source; production metadata was preserved; isolation design was verified but no committed launcher exists.
- **Gate 2B scenarios 1–6:** all six isolated, simulated-worker scenarios passed (29/29 harness assertions). Initial disposition was **PARTIALLY VERIFIED** because scenario 3 exposed G2B-1 and scenario 4 lacked an explicit lock assertion.
- **G2B-1:** a completed Tester returning no independent test files was misclassified `unknown` with a retained lock. The defect was reproduced, repaired at the completed boundary in `project-studio.js`, covered by two regression tests, and reverified: **925/925** full serial suite, isolated scenarios 3/4 **20/20**, fresh Claude Code **static PASS**.
- **Current gate status:** Gate 2B scenarios 1–6 may be closed with limitations. Gate 2C/2D/2E are not started. Phase 2 overall is **in progress**, not accepted.
- **Current authorized scope:** documentation only; no checkpoint commit, branch, worktree, restart, or further testing is authorized by this record.

## B. Evidence inventory

| ID | Evidence | Location | Revision / hashes | Reported result | Directly inspected? | Classification |
|---|---|---|---|---|---|---|
| E1 | Phase 1 reports (7 files) | `docs/verification/BGLAD_PHASE1_*.md` | Uncommitted working tree | Mixed; final G-1b report | Yes (presence; key content read) | DIRECTLY INSPECTED |
| E2 | Phase 1 923-test serial log | `%TEMP%/devsquad-bglad-g1b-full-serial-20261114.log` | Source then: `project-studio.js 4C38734C…`, pre-G2B-1 | **923/923, 0 fail, exit 0, 1077.4 s** | Yes (parsed counts/exit) | DIRECTLY INSPECTED |
| E3 | Gate 2A report | Conversation only; no repository file | HEAD `5790f5c` + uncommitted tree | READY WITH LIMITATIONS | No persisted artifact | REPORTED ONLY |
| E4 | Gate 2B scenarios 1–6 raw evidence | `%TEMP%/ds-gate2b-evidence-20261114.json` | Same tree | **6/6 PASS, 29 checks, 0 failed** | Yes (parsed JSON) | DIRECTLY INSPECTED |
| E5 | Gate 2B session narrative | Conversation only | — | PASS with G2B-1 caveat | No persisted artifact | REPORTED ONLY (corroborated by E4) |
| E6 | G2B-1 raw recheck evidence | `%TEMP%/ds-g2b1-evidence-20261115.json` | Post-fix tree | **S3/S4 PASS, 20 checks, 0 failed** | Yes (parsed JSON) | DIRECTLY INSPECTED |
| E7 | G2B-1 source/test change | `src/services/project-studio.js`, `tests/studio-recovery-availability.test.js` | `9A871B3A…D3AF`, `B1DF66F1…5075` | Tester no-tests → failed/terminated, lock 0 | Yes (hash/source inspected) | DIRECTLY INSPECTED |
| E8 | Final 925-test serial log | `%TEMP%/devsquad-bglad-g2b1-full-serial-20261115.log` | Post-fix tree | **925/925, 0 fail, exit 0, 640.3 s** | Yes (parsed counts/exit) | DIRECTLY INSPECTED |
| E9 | Claude Code reviews (Phase 1 and G2B-1) | Conversation only; no transcript files | — | Phase 1 PASS WITH CONCERNS; G2B-1 PASS (static) | No durable artifact | REPORTED ONLY |
| E10 | Owner Phase 1 acceptance | Conversation; transcribed in acceptance record | — | Accepted with limitations | Decision text available in conversation | REPORTED ONLY (transcribed) |
| E11 | Runtime/production metadata | Live read-only inspection | PID 29168; DB/WAL/SHM | See §C/§H | Yes | DIRECTLY INSPECTED |
| E12 | Full-tree hash manifest | `docs/verification/BGLAD_PHASE2_SOURCE_MANIFEST_20261115.json` | Current post-test tree | 269 files hashed | Yes (generated/verified) | DIRECTLY INSPECTED (post-test) |

## C. Gate 2A record

- **Baseline:** branch `feature/workspace-ui-redesign`, HEAD `5790f5c…`, 63 modified tracked files, 39 untracked entries, no staged changes, 0 conflicts, single worktree.
- **Runtime:** regular backend PID 29168, `node --use-system-ca src/server.js`, listening `127.0.0.1:3000`, started **2026-11-13 17:08:35**. Source edits continued through 2026-11-15 01:13. **The running process predates the accepted/verified source and must not be treated as evidence for it.**
- `buildInfo()` hashes files read from disk at request time (`src/services/build-info.js`), so it cannot prove which code a running process loaded; no health request was used.
- **Production:** main DB 10,715,136 B @ 2026-11-13 17:40:48; SHM 32,768 B @ 17:08:36; WAL 4,132,392 B @ **2026-11-14 09:28:10**. Workspaces: 46 top-level dirs; checkpoints: 45 files. Logical DB state was **not verified** (no safe query performed).
- **Isolation design:** `loadConfig` keys `PORT`, `HOST`, `DATABASE_PATH`, `WORKSPACE_DIR`, `BACKUP_DIR`; distinct-root enforcement; `createApp(config,{fetchImpl,studioOptions})`; temporary roots; `listen(0)`; rejecting outbound transport. **Missing capability:** no committed isolated launcher with simulated workers; Gate 2B used a temporary harness.
- **MXC:** unresolved intermittent; diagnostics only; fail-closed. The “28 s” figure was an observed failure duration, not a configuration value (the npm-runner test uses internal `studioTimeouts.tests=20000` ms inside a 90 s harness timeout); the owner-stop fixture race is a 1200 ms configuration.

## D. Gate 2B initial operational results (scenarios 1–6)

| Scenario | Result | Key evidence (E4) |
|---|---|---|
| 1 Clean isolated startup | PASS | Random loopback port (e.g. 64801), temp DB/workspace/backups, loaded source hashes matched current file, 9/9 checks |
| 2 Graceful shutdown + restart | PASS | New PID/port; synthetic chat persisted `ready`, version unchanged |
| 3 Confirmed Builder failure + authorized retry | PASS | Builder `failed`/`terminated`, `unknownOutcome:false`, locks 0; retry → `awaiting_owner`, exactly 2 Builder attempts |
| 4 Unknown Builder outcome | PASS | `unknown`/`unknown`, retry 409, exactly 1 Builder; lock count was **not asserted** initially |
| 5 Owner Stop during active worker | PASS | Stop 200 → `stopped`, Builder `cancelled`, locks 0, one execution |
| 6 Owner Stop between stages | PASS | Builder `completed`, no Tester/Reviewer dispatch, `stopped`, `unknownOutcome:false`; one auxiliary test-runner record `cancelled` |

**Initial disposition: PARTIALLY VERIFIED** — all scenarios passed, but scenario 3 exposed a deterministic completed-Tester misclassification (G2B-1) and scenario 4 lacked an explicit lock/reservation assertion. All workers were **simulated**; no MXC/native or live-provider execution occurred in Gate 2B.

## E. G2B-1 correction

- **Original failure (reproduced):** completed Tester returned no independently authored test files. `independentTestFiles()` (`studio-independence.js:28`) correctly threw `ApiError 409`, but the plain error was caught after `completed` had been recorded; the classifier saw `dispatchStarted=true`, no `stopped`, and produced `unknownTermination=true`. The execution was recorded `unknown`, `writeAccess.unknownOutcome:true`, locks 1.
- **Boundary proof:** the call site (`project-studio.js` tester branch, ~line 387) runs only after `response = await workers.call(...)` resolved and the envelope check at ~347 passed; the helper is synchronous and performs no I/O.
- **Correction:** wrap that single call site — `try{...}catch(error){throw Object.assign(error,{stopped:true});}` — preserving the rejection and classifying a completed boundary as `failed`/`terminated`. `unknownOutcome:true` still wins in the classifier. The shared helper was not blanket-modified.
- **Tests:** completed Tester no-tests → `failed`/`terminated`, `unknownOutcome:false`, locks **0**, Tester count 1, no Reviewer, resume available; unknown Tester after dispatch (`stopped:false,unknownOutcome:true`) → remains `unknown`, locks **0** for the remote-provider policy, retry **409**, still one Tester.
- **Full serial:** **925/925 passed, 0 failed, 0 skipped, 0 cancelled, exit 0, 640.3 s** (E8).
- **Operational recheck:** scenarios 3/4 **PASS**, 20/20 checks (E6): scenario 3 includes a Tester no-tests failure (`failed`/`terminated`, lock 0), then a valid retry to `awaiting_owner` with builders 2/testers 2; scenario 4 records `unknown`, lock 0, retry 409, one Builder.
- **Lock distinction:** unknown *operation* remains fenced (409/no replay) even when write access verifiably ended and the lock is released; unknown *process termination* would retain the lock. Scenario 4’s 0-lock assertion follows the remote-provider write-release policy, not a claim that the outcome was known.
- **Files affected:** `src/services/project-studio.js`; `tests/studio-recovery-availability.test.js`. No other code changed.

**Scenarios 1–6 closure:** supported to close **with limitations** (simulated workers only; MXC/live/browser not exercised; static-only independent review). This does **not** promote all of Phase 2 to VERIFIED.

## F. Test history (923 vs 925)

| Run | Date/time (ET) | Command | Source state | Result | Exit | Log |
|---|---|---|---|---|---|---|
| Phase 1 final | 2026-11-14 12:41:10 | `npm test` (`scripts/test-serial.js`, serial, 128 MiB) | pre-G2B-1: `project-studio.js 4C38734C…`, test `1B3E18CD…` | **923/923, 0 failed, 0 skipped** | 0 | `%TEMP%/devsquad-bglad-g1b-full-serial-20261114.log`, 1077.4 s |
| G2B-1 final | 2026-11-15 01:20:49 | same | post-G2B-1: `project-studio.js 9A871B3A…`, test `B1DF66F1…` | **925/925, 0 failed, 0 skipped** | 0 | `%TEMP%/devsquad-bglad-g2b1-full-serial-20261115.log`, 640.3 s |

The count rose by two because two regression tests were added. The increase alone does not prove correctness; the added tests and the isolated rechecks support the classification change.

## G. Independent review

- Phase 1 and G2B-1 each received a **separate-context Claude Code** review, reported as PASS / PASS WITH CONCERNS. These reviews were **static-only**: shell/git/test execution was unavailable to the reviewer; it read the live source files directly.
- The durable reviewer transcripts are **not stored** in the repository or in a retained artifact; they exist only in harness conversation history. They are therefore classified REPORTED ONLY, not independently reproducible evidence.
- No separate-model dynamic execution of the suites exists. Codex produced no review (its integration failed previously); no Codex verification of the corrected source is claimed.
- G2B-1’s Claude review included a non-blocking maintainability note: the `{stopped:true}` wrapper is safe because the helper is synchronous/no-I/O; that invariant is implicit.

## H. Production and worktree preservation

- Branch `feature/workspace-ui-redesign`, HEAD `5790f5c…`; 63 modified tracked files, 39 untracked entries, empty index, 0 conflicts; single worktree.
- Regular backend PID 29168, started 2026-11-13 17:08:35; not restarted or used for these results.
- DB/WAL/SHM metadata unchanged: main @ 2026-11-13 17:40:48; WAL @ **2026-11-14 09:28:10**; SHM @ 17:08:36.
- **Corrected WAL chronology:** the 09:28:10 WAL modification **preceded** the final Phase 1 suite at 12:41:10 the same day but **followed** earlier Phase 1 work on 2026-11-13; its cause was not established.
- Workspaces (46 dirs) and checkpoints (45 files) were inventoried by metadata only; contents were not read.
- Metadata evidence does **not** establish full logical database preservation.

## I. Outstanding limitations

1. Windows MXC intermittent termination observation remains unresolved; diagnostics only, fail-closed.
2. No independent **dynamic** execution of the final suite.
3. No full-tree hash manifest captured **at test time**; the current manifest is post-test corroboration.
4. Real-provider builds and cost behavior unverified (Gate 2D unauthorized).
5. Real-browser workflow unverified (Gate 2C not started).
6. Production logical state not cryptographically established.
7. Missing durable artifacts: Gate 2A/2B reports, Claude reviewer transcripts.
8. Gate 2B scenarios 7–14 remain unexecuted (the earlier matrix defined 14 scenarios; only 1–6 ran).
9. Gate 2C/2D/2E not started.
10. Long-standing uncommitted 63-file working tree; no checkpoint commit yet.

## J. BGLAD disposition

| Element | Disposition |
|---|---|
| Phase 1 | **Accepted** by owner as supervised milestone with limitations (recorded separately) |
| Gate 2A | **READY WITH LIMITATIONS** (no persisted report; runtime stale; isolation design verified, launcher uncommitted) |
| Gate 2B scenarios 1–6 | **PASS with limitations**; may be closed as an operational subset |
| G2B-1 follow-up | **VERIFIED in session** (source fix, 925/925, S3/S4 20/20, static Claude PASS) |
| Entire Phase 2 | **IN PROGRESS** — Gate 2C/2D/2E and remaining Gate 2B scenarios outstanding; not accepted |

This disposition is technical; it does **not** constitute owner acceptance of Phase 2.

### Coordination dependencies (no branches/worktrees created)

- **Track A (continue):** persist evidence (this document), checkpoint commit (owner approval), Gate 2C browser verification, remaining Gate 2B scenarios, Codex assignment **only if ownership is confirmed** (no local artifacts exist).
- **Track B (later):** council-disagreement E2E, Retry/Redo dispatch verification, loop detection, progress assessment, alternative strategies, diagnostic subagents, complex-app benchmarks. Must start from a committed checkpoint in a separate worktree.
- **Collision map:** `project-studio.js`, `studio-run-scope.js`, `studio-recovery.js`, `studio-repair-council.js`, `studio-handoffs.js`, `studio-workers.js`, `studio-worker.schema.json` and shared tests. Track B should add new modules and touch `project-studio.js` once.
- **Integration branch:** `master` is the long-standing local branch (currently 34 commits behind the working branch); `main` does not exist locally. Any future merge must target the verified branch state, not the stale `master`.
