# Engineering handoff — autonomous development repairs

Date: 2026-11-10. Local implementation only. No restart, push, deployment, or paid provider call.

## Status at handoff

- Branch: `feature/workspace-ui-redesign`
- HEAD: `ceaa0a7`; **1 commit ahead of origin**
- Working tree: **uncommitted**, includes 45 pre-existing modified paths plus this implementation's new/modified files.
- Live backend: **PID 33364**, started 2026-11-09 20:54:37 ET.
- Live health: `{"data":{"status":"ok"}}` — **no build fingerprint**, so the live process has not loaded this work.
- Database: migrations **22**, folder locks **0**, running/stopping **0**, paused **23**, awaiting owner **13**.
- Full serial suite: **858/858 passed**, exit 0, 670 s.
- Focused implementation tests: **15/15** (plan/tools/build), **49/49** (streaming/plan/council/handoff), **48/48** (scope/correction), **12/12** streaming.
- Windows package-scope runner: **3/3** focused; the historical intermittent exit-observation issue did not reproduce.

## Phase 1 — adaptive streaming

The adaptive streaming implementation already existed in the uncommitted tree. I preserved it and added loaded-build identity:

- `src/services/build-info.js` hashes the adaptive stream, adapter, worker, Studio, plan and run-scope sources.
- `GET /api/health` now returns `build.fingerprint` and feature flags.
- `tests/build-info.test.js` and `tests/build-info-health.test.js` pass.
- Adaptive stream tests: 12/12, including >2 MB envelope overhead, oversized answer/data/wire limits, fragmented UTF-8, duration and bounded memory.

**Not activated live.** PID 33364 predates the code and returns no `build` object. A controlled idle restart is required to make the running backend use it. No restart was performed.

## Phase 2 — durable multi-batch planning

New `src/services/studio-plan.js` and integration in `src/services/project-studio.js`:

- BMAD Builder evidence supplies requirements, acceptance criteria and 1–8 steps.
- The first Builder response creates `state.plan` with stable item IDs and acceptance criteria.
- Every Builder batch writes its patch through the existing validated `apply` path, records a checkpoint hash and execution ID, and completes one item.
- The run loop automatically continues to the next incomplete item; no second owner Send.
- `plan_created`, `plan_item_completed` and `plan_state` events are recorded; `state.plan` is durable SQLite JSON state.
- Final batch proceeds through independent Tester, Reviewer and owner acceptance.
- `src/services/studio-run-scope.js` permits the bounded next Builder batch only when the last completed plan item's execution ID/checkpoint matches, without broadening to arbitrary calls.
- New build resets the plan; same-task Retry/resume retains it.
- `tests/studio-methods.test.js`:
  - **one Send saves every durable plan item and automatically continues the Builder batches**
  - **a paused plan resumes at the next incomplete item without redoing the saved batch**
  - **one assignment completes plan batches, a correction, independent retest and owner review**

Caveat: the restart test reconstructs paused state in the same process, not a full OS process restart. The state is SQLite-backed and `resumePlan` is used, but a process-level restart should be repeated in review.

## Phase 3 — project tools

New `src/services/studio-tools.js`:

- Owner endpoint `GET/POST /studio/projects/:id/tools`.
- Owner confirmation required for direct runs.
- Shell false, cwd-bound, sanitized environment, timeout and 256 KiB output cap.
- Allowlist: `npm install --ignore-scripts`, `npm ci --ignore-scripts`, `npm run build`, `npm run test`, `npm test`, `npx vite build`, `npx tsc --noEmit`, `npx playwright test`, `node --version`, `git status --short`.
- Builder `toolRequests` are accepted in `studio-worker.schema.json`; up to three per turn and two rounds. Results return to the same Builder before files are accepted.
- `tests/studio-tools.test.js` and the Builder tool-request test pass.

Limits:
- No general local-server lifecycle, browser navigation/screenshot tool, or arbitrary asset import is wired into agents yet.
- Dependency installation is available to the Builder via the allowlist but has only been exercised against a disposable fixture (`node --version`); no real package install was run through an agent.
- Portfolio browser verification was performed externally in Chrome, not through an agent tool.

## Phase 4 — coordination

The existing Builder → Tester → Reviewer → owner gate is preserved. Plan batches are all applied and checkpointed before independent tests start. The final Reviewer sees the last revision and independent evidence; corrections and retests use the existing path. Revision identity remains checked in `apply`, `hasIndependentTests`, review binding and acceptance. The multi-batch correction demo reaches Awaiting Owner.

## Phase 5 — council classification

`src/services/studio-repair-council.js` now records `missing_quorum` when fewer than two independent usable diagnoses (or no Reviewer diagnosis) are available, distinct from `disagreement`, `advice_only`, and `agreed`. The alert and timeline summary say quorum was not reached and routine findings remain available to the normal correction path. Existing council tests remain green; no dedicated all-invalid-quorum test was added.

## Phase 6 — restrictions

No arbitrary removal was made. Adaptive stream limits are now configurable and separate answer/payload/wire/frame/event/duration limits; existing owner Send authorization, reviewer independence, unknown-outcome, path and tool allowlists remain. The 8,192-token DeepSeek output bound and 2,048-token Nemotron bound remain intentionally. No provider-limit change was made.

## Phase 7 — portfolio readiness

New `pilot-prep/portfolio-readiness`:

- React 19.1.1, React DOM 19.1.1, TypeScript 5.9.2, Vite 7.1.3, `@vitejs/plugin-react` 5.0.1.
- `package-lock.json` generated locally; 69 packages installed.
- Approved bedroom artwork copied to `public/bedroom-reference.png`; SHA-256 `a8415f86d2b089bf019ed2eec9da92e47ac10c38022bebb108dde47ead3672b0`, 1672×941, 2,463,789 bytes.
- `DESIGN_REFERENCE.md` records palette, composition, accessibility and hotspot direction.
- `npm run build` passes; `npm run check` passes.
- Chrome 1440×1000 and 390×844 screenshots rendered the artwork, responsive layout and design-reference button; image natural size 1672×941. No full portfolio was built.

## Phase 8 — verification

- Focused suite totals above.
- Full serial: **858 passed, 0 failed**, 670 s.
- `tests/studio-package-scope.test.js` focused: 3/3. Historical Windows runner exit-observation issue remains unresolved as a root cause; it did not reproduce.
- Evidence: `docs/verification/autonomous-20261110/` (focused logs, full log, portfolio screenshots).

## Phase 9 — final demonstration

`tests/studio-methods.test.js` **“one assignment completes plan batches, a correction, independent retest and owner review”** uses simulated providers and a disposable workspace. One Send creates three durable plan items, saves three different checkpoints, completes a Builder batch each time, enters independent testing, receives a specific Reviewer finding, performs one correction, retests independently, reviews the final revision and reaches **Awaiting Owner**. This is simulated-provider evidence, not live-provider readiness.

## Owner authorization required

1. **Idle maintenance restart** of PID 33364 to load this code. There are zero running/stopping chats and zero lock rows; paused/awaiting records must remain untouched. After restart, verify `GET /api/health` returns the build fingerprint and adaptive/plan feature flags.
2. Separate approval for any live-provider portfolio pilot and any paid calls.
3. Local-only changes are not committed or pushed. No push/deploy was performed.

## Codex review focus

- Plan continuation authorization in `studio-run-scope.js` (plan checks are intentionally narrow; verify no arbitrary repeated Builder calls).
- `StudioTools` allowlist and environment isolation; test `npm ci --ignore-scripts` and `npm run build` against a disposable project before agent use.
- Plan state durability across a real backend restart; repeat the paused-plan test with a reconstructed app.
- Council `missing_quorum` path and normal-correction routing.
- Portfolio dependency versions/lockfile and artwork authorization.
