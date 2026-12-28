# Automatic development methods and local verification

The changes are local on `feature/workspace-ui-redesign`. The earlier verified Windows audit and larger-project repairs were checkpointed at `ceaa0a78df82746bd03a5af9349ad2d4bcb5717e`. The new feature is uncommitted. The owner's application database and live projects were excluded from testing.

## Verification status

The final full Windows suite passed 841/841 with exit code 0, zero failures, zero skipped tests and a clean exit. Playwright Chrome passed 9/9. These results verify the local workflow with simulated providers. Live provider and portfolio-build readiness remain unverified.

## Method selection

| Method | Selection | What the roles receive |
| --- | --- | --- |
| BMAD-style | A substantial new application or work spanning several project areas | Builder requirements, bounded acceptance criteria and implementation steps. Tester and Reviewer receive those same criteria. |
| Systematic debugging | The primary goal reports a defect or incorrect behavior | Builder reproduction steps and provisional diagnosis. The Tester names a regression. When feasible, the local runner executes it against the saved pre-fix files and the corrected files. Blocked or inconclusive reproduction remains provisional. |
| Lightweight build-and-test | A small edit or an actionable request without a strong signal for the other methods | A targeted Builder edit, independent tests and review within the existing workflow. No separate planning call. |

An explicitly stated primary goal wins for mixed requests. Otherwise the first stated goal drives the rule. The default and its reason are recorded. A goal-less request such as “Fix it” asks for the desired outcome locally and starts no worker. Renaming an Error label is a lightweight edit, while fixing a crash during a rename remains debugging.

The selection, original goal and evidence are stored in the task and immutable events. Same-task retry, fallback, corrections and resume retain the method. A new task after review gets a fresh selection. Historical attempts without method metadata retain their earlier contract.

BMAD-style supports requirements, acceptance criteria, implementation steps, independent verification and owner review. No installed BMAD runtime was found wired into Studio. This feature does not invoke an external BMAD agent or plugin.

## Verification and owner review

Every new method-routed run requires a named Builder main-workflow check and a named independent failure check. The Builder's existing or supplied compatible test files run in the existing isolated runner. The Tester supplies its own test files and plan from the original goal and acceptance criteria. The owner-configured project suite still runs at the Tester stage.

The request, changed paths and Builder declaration identify relevant access boundaries. A security-sensitive change requires a stated boundary and a separate independent test that tries to cross it using disposable data. A successful test-process exit alone does not satisfy a named check.

The Reviewer receives the implementation, criteria, bounded actual Builder and Tester output, revision bindings and explicit verification gaps. A Reviewer can return specific findings for correction. An approving review cannot bypass missing required verification. Acceptance rechecks the current source, installed dependency evidence, independent Tester provenance and review bindings.

## Local handoffs and restart

Studio handoffs always use the local database. Configured Zapier credentials cannot activate the retired sender. The callback endpoint returns HTTP 410. Existing handoff rows and events remain available.

The saved handoff, settled write lease and next role transition are committed atomically. Startup can resume an unchanged local handoff under the original valid Send scope when no later execution was reserved. A prior dispatch or legacy delivery with an unconfirmed outcome pauses. Local Retry continues only after the existing checkpoint, termination, scope and independence checks permit it.

The HTTP restart fixtures reconstruct the exact captured durable handoff state to represent a crash cut. They verify zero duplicate next-role dispatches. Chrome separately verifies that completed evidence and owner-review state survive closing and reopening the disposable backend.

## Privacy

Synthetic credential fixtures cover text attachments, project references, initial context, on-demand search and reads, actual DeepSeek request serialization through a mock transport, simulated native role packets, explicit Retry, Tester fallback, diagnostics, visible failed replies and retained records. Both configured credentials and supported encoded forms are withheld or redacted. Credential-shaped text is checked before a media transcription is formatted or stored, and before a second reader or Builder starts.

The tests recorded zero outbound Zapier handoff requests with credentials configured and with them absent. No live model request was made.

The privacy integration captured four serialized DeepSeek POST bodies through a fake transport and inspected simulated native worker packets across Retry and Personal-to-School fallback. Existing isolated adapter tests cover the Nemotron request contract and shared packet guards. The native Codex and Claude processes, an authenticated Nemotron request and parked provider routes were not exercised live. No new connection or quota verification is claimed for those paths.

Images and sampled video frames are intentionally sent to the selected vision reader before transcription. The text filter cannot prove that an image contains no secret. These checks do not provide a universal detector for arbitrary obfuscation. Real native CLI and external model compliance with the extended response contract remain unverified in this task.

## Completed checks

- The initial feature regression failed before implementation. The method-only Windows suite later passed 833/833 with a clean exit before the added handoff and security work.
- Combined focused checks passed 52/52 for methods, handoffs, privacy, project context, media and the ordinary pipeline.
- Compatibility and Builder-output checks passed 52/52, including a regression that first failed because the Reviewer did not receive the Builder's actual smoke output.
- The later recovery and scope group passed 53/53 after updating the simulated workers for the required evidence contract and preserving the older checkpoint recovery behavior.
- Playwright drove installed Chrome on Windows against a disposable database. Nine of nine checks passed with zero browser errors and zero external provider attempts. The tests used simulated workers and actual isolated Windows test processes.
- The Chrome substantial-build case retrieved a source file omitted by the old 24,000-byte snapshot, passed criteria to both independent roles, and ran both the saved `npm test` command and independent checks.
- The debugging case preserved its method through Personal-to-School fallback. The named regression failed before the fix with exit 1 and passed afterward with exit 0.
- The lightweight case answered a clarification in the same chat and reached owner review. The security case first failed a cross-account test, then had a Reviewer request missing evidence, and reached owner review after the required check passed.
- The earlier combined full run reported 829/841 passing and 12 failures. Its outdated simulation fixtures and one smoke-check interaction with historical recovery were corrected and checked in the 53-test group. The separate earlier incomplete run and all logs were retained.

The standard full-suite command is `npm test`, which invokes the repository's serial Node test runner. Focused checks use `node --max-old-space-size=128 --test --test-concurrency=1` followed by the relevant test files.

Evidence is under `C:/Users/barri/AppData/Local/Temp/DevSquadAI-audit-20261109-234659`. Key records are `readiness-focused-corrected.log`, `readiness-compatibility.log`, `readiness-recovery-compatibility.log`, `method-suite/readiness-suite-verified.log` and `method-browser-vzsvh2/browser-results.json`. Chrome screenshots include `02-awaiting-owner.png`, `04-debugging.png`, `07-security.png` and `08-restart.png` in that browser evidence folder.

## Remaining live-build limits

Classification uses deterministic language rules. It cannot infer every request correctly. Context search and reads remain bounded. An essential unavailable read pauses the role. The runner supports the existing isolated Node checks and the owner's saved root `npm test` with installed regular dependencies. It does not install dependencies or enable network services. Existing source, dependency, timeout and cancellation limits remain in effect.

The regular owner backend was not restarted during these disposable checks. Before the live portfolio build, it needs a controlled restart after verifying that no active worker or recoverable live dispatch would be started unintentionally. The portfolio build and real provider responses were not exercised here.

## Changed files

- .env.example
- docs/DEVELOPMENT_METHOD_VERIFICATION_20261110.md
- docs/PROMPT_LOG.md
- docs/zapier-setup.md
- README.md
- src/app.js
- src/config/index.js
- src/dashboard/conversations.js
- src/dashboard/output.js
- src/routes/console.js
- src/services/demo-cli-transport.js
- src/services/demo-workers.js
- src/services/nemotron-worker.js
- src/services/project-studio.js
- src/services/studio-conversations.js
- src/services/studio-failure-evidence.js
- src/services/studio-handoffs.js
- src/services/studio-independence.js
- src/services/studio-media.js
- src/services/studio-methods.js
- src/services/studio-privacy.js
- src/services/studio-recovery.js
- src/services/studio-run-scope.js
- src/services/studio-verification.js
- src/services/studio-worker.schema.json
- src/services/studio-workers.js
- src/services/webhook-out.js
- src/services/workspace-inspection.js
- src/services/workspace-output.js
- tests/codex-hunt-credit-limit.test.js
- tests/codex-hunt-followup.test.js
- tests/conversation-ui.test.js
- tests/helpers/workflow-debug-fixture.js
- tests/studio-correction.test.js
- tests/studio-failover.test.js
- tests/studio-handoffs.test.js
- tests/studio-media.test.js
- tests/studio-methods.test.js
- tests/studio-package-scope.test.js
- tests/studio-privacy.test.js
- tests/studio-project-context.test.js
- tests/studio-run-scope.test.js
- tests/workflow-debug-pipeline.test.js
