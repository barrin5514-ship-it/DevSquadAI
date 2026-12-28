# Codex independent review and remaining repairs — handoff

Date: 2026-11-10. Local code, local tests, simulated providers only. No live restart, push, deployment or paid provider call.

## Baseline rechecked

- Branch `feature/workspace-ui-redesign`, HEAD `ceaa0a7`, **1 commit ahead** of origin.
- Working tree remains uncommitted with the pre-existing adaptive/method/privacy changes plus this review's changes.
- Live backend: **PID 33364**, started 2026-11-09 20:54:37 ET.
- Live health: `{"data":{"status":"ok"}}`; no build fingerprint. The live process is **not** running the reviewed code.
- Database: migrations **22**, locks **0**, running/stopping **0**, paused **23**, awaiting owner **13**.
- Do not restart while reviewing. No owner work was touched.

## Independent review findings

### Confirmed working

- Adaptive DeepSeek stream code exists and passes 12 focused tests.
- Existing Builder → Tester → Reviewer → owner gate and revision/test evidence checks remain intact.
- Local handoff/restart tests remain green.
- Tool allowlist is shell-free, cwd-bound and owner-capable.
- Portfolio readiness shell builds and renders the approved bedroom image.
- Full pre-review suite was 858/858.

### Defects found and repaired

1. **Plan ceiling of eight**
   - `builderMethodEvidence` rejected more than eight steps. Raised the bounded limit to **32** and added a ten-item service test plus an end-to-end ten-batch test.
   - Each item still gets its own patch, checkpoint hash and execution ID.
   - 32 remains a safety bound; a project requiring more needs hierarchical/segmented planning, not an unbounded call loop.

2. **No real process-restart proof**
   - Added `tests/studio-plan-process-restart.test.js`: a child Node process reopens the same SQLite workspace, reads the paused plan, and reports the next incomplete item and resume phase. This is a real process boundary test, not in-process reconstruction.

3. **Package installation was not expressible**
   - The old allowlist only accepted bare `npm install --ignore-scripts`; it could not install a named missing dependency.
   - Added validated actions `npm install --ignore-scripts <trusted-package>` with a strict package/version name shape, no URLs/colon/file paths, and no arbitrary shell.
   - Added `npm ls --depth=0` and retained `npm ci --ignore-scripts`, build/test, Vite/tsc, Playwright, node and git status.
   - No package install through an agent was executed; this remains a test/authorization gap.

4. **Tool continuation was unnecessarily short**
   - Raised Builder tool requests from 3 per turn/2 rounds to **6 per turn/4 rounds**. This is still bounded; it prevents unbounded tool loops while allowing normal discovery/install/build/repair sequences.
   - Tool requests require `files:[]`, `review:null`, no method evidence and no concurrent question.

5. **No owner question/answer workflow**
   - Added `ownerQuestion` to the worker schema/instruction.
   - A question pauses the run with the question, reason, choices, agent and phase in `state.ownerQuestion`.
   - `POST /studio/chats/:id/answer` validates the current question ID and owner answer, records `owner_answer`, clears the question and resumes the same phase.
   - Scope continuation is allowed only for the recorded `owner_question` execution and same agent/phase.
   - Added a visible workspace panel with answer choices and a text answer control.
   - Simulated test covers Builder question → answer → Awaiting Owner. Tester/Reviewer question phases use the same code but are not separately exercised.

6. **No safe revision rollback**
   - Added owner-confirmed `POST /studio/chats/:id/rollback`.
   - Refuses active sessions, active writers, locks, missing files and symlinked files.
   - Requires the current content hash to equal the saved revision's `next_hash`; otherwise it refuses rather than overwriting unrelated owner work.
   - Restores only the one saved path; records `lastRollback` and a checkpoint fingerprint.
   - Test covers restore plus refusal after an unrelated edit. No dashboard button was added.

7. **No explicit Definition of Done state**
   - Added `src/services/studio-delivery.js` and `detail.delivery` with PLANNED, IN_PROGRESS, IMPLEMENTED, TESTED, REVIEWED, AWAITING_OWNER, ACCEPTED and BLOCKED semantics, plus plan/test/review flags.
   - Owner acceptance is never synthesized by this state.

8. **Council missing-quorum path had no dedicated all-invalid test**
   - Added all-invalid diagnosis regression. It now records `missing_quorum`, no correction and no revisions.
   - Routine corrections still use the normal path when council is not explicitly enabled.

9. **Dashboard lacked plan progress**
   - Added a compact plan-progress block to the conversation panel: total/current batch, current acceptance criterion and item states.
   - Owner-question panel is visible in the same workspace.

10. **Live streaming activation**
    - `/api/health` now has build fingerprint/features, but the live PID predates the code.
    - A maintenance restart is still required; none was performed.

## Test results

- Final full serial suite: **866/866 passed, 0 failed**, 706.5 s.
  - Log: `docs/verification/autonomous-20261110/full-serial-review-final.txt`.
- Focused review additions: **77/77** (`focused-review-final.txt`).
- New tests:
  - `tests/studio-plan-test.js` — ten items and bounded >8.
  - `tests/studio-plan-process-restart.test.js` — real child-process persistence.
  - `tests/studio-rollback.test.js` — verified rollback and conflict refusal.
  - `tests/studio-delivery.test.js` — explicit states, no automatic acceptance.
  - `tests/studio-tools.test.js` — allowlist, owner confirmation and untrusted package rejection.
  - `tests/studio-repair-council.test.js` — all-invalid quorum.
  - `tests/studio-methods.test.js` — ten batches, tool request, owner question, correction/retest/owner review.
- Windows package-scope focused: 3/3. The historical intermittent process-exit issue was not reproduced; root cause remains unresolved.

## Portfolio readiness

`pilot-prep/portfolio-readiness`:

- React 19.1.1, React DOM 19.1.1, TypeScript 5.9.2, Vite 7.1.3, plugin-react 5.0.1; lockfile present.
- `npm run build` and `npm run check` pass.
- Approved bedroom art: `public/bedroom-reference.png`, SHA-256 `a8415f86d2b089bf019ed2eec9da92e47ac10c38022bebb108dde47ead3672b0`, 1672×941.
- Design reference records Day Mode, composition, keyboard focus, reduced motion and the future computer hotspot/Back to Room behavior.
- Chrome screenshots at 1440×1000 and 390×844:
  `portfolio-readiness-final.png`, `portfolio-readiness-final-mobile.png`.
- The full portfolio is intentionally not built. No Night Mode.

## Remaining limitations and blockers

1. **Live restart not performed.** Live backend PID 33364 is old and health has no build fingerprint. Owner authorization is required.
2. **No general local-server or browser-screenshot tool for agents.** Only allowlisted build/test/Playwright commands; portfolio browser evidence was external Chrome.
3. **No real agent-driven package installation.** The allowlist exists, but only validation/owner-route tests were run; no real installation through a simulated worker was exercised.
4. **Plan ceiling is 32, not unlimited.** A genuinely larger project requires hierarchical/segmented planning. The next action is to design a bounded plan-tree/segment continuation with explicit owner-assigned scope.
5. **Owner question flow tested only in Builder.** Tester/Reviewer use the same generic path but lack dedicated tests.
6. **No approval/denial structured workflow.** An answer is free text or a listed choice; there is no signed approval object with a denial reason and consequence record beyond the answer event.
7. **Rollback has no UI.** It is an owner API only; no rollback button.
8. **No full activity dashboard.** Plan and question panels were added, but provider usage, tool installs, pending questions and all recovery counters are not consolidated into a single status board.
9. **Provider token limits remain unverified.** DeepSeek 8,192 and Nemotron 2,048 are Dev Squad defaults, not proven provider maxima. No paid/live provider test was made.
10. **Windows intermittent process-exit issue** remains unexplained; 3/3 focused pass does not prove it fixed.
11. **Simulated-provider success is not live readiness.** No real provider request or live portfolio build was run.
12. **No push/deploy/commit.** Working tree remains uncommitted for review.

## Files changed by this review

Modified:
`src/controllers/api.js`, `src/dashboard/conversations.js`, `src/dashboard/dashboard.css`, `src/routes/console.js`, `src/services/project-studio.js`, `src/services/studio-methods.js`, `src/services/studio-repair-council.js`, `src/services/studio-run-scope.js`, `src/services/studio-worker.schema.json`, `src/services/studio-workers.js`, `src/services/studio-tools.js`, `.gitignore`, `.env.example`, `README.md`, `docs/*`, existing test fixtures as listed by `git status`.

New:
`src/services/build-info.js`, `src/services/studio-delivery.js`, `src/services/studio-plan.js`, `src/services/studio-tools.js`, `tests/build-info*.test.js`, `tests/studio-delivery.test.js`, `tests/studio-plan*.test.js`, `tests/studio-rollback.test.js`, `tests/studio-tools.test.js`, `pilot-prep/portfolio-readiness/*`, this evidence directory.

## Owner authorization/decisions required

1. **Authorize an idle maintenance restart** of PID 33364 after verifying zero active runs/locks. The current DB has zero running/stopping and zero locks; paused/awaiting records must remain.
2. **Authorize a separate live-provider pilot and any paid calls.** No live provider calls were made.
3. Decide whether to commit/push the uncommitted tree; no push was performed.
4. Decide whether to implement the remaining gaps (general browser/server tool, structured approval objects, plan hierarchy, dashboard consolidation) before the first live portfolio build.

## Recommended next action

Authorize the maintenance restart first. Then verify `/api/health` returns the new build fingerprint and feature flags, run the process-restart test against the live build, and only then consider a small live-provider portfolio pilot. Do not call the full portfolio or Dev Squad fully autonomous until a live run demonstrates tool discovery/install, multiple batches, correction, review and owner acceptance with real provider evidence.
