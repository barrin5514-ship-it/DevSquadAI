# Interactive recovery and instruction queue

November 11, 2026 ET. Readiness remains **ready for supervised development**. The locally implemented slice passed the disposable acceptance scenarios below. Live-provider verification and broader blocker routing remain open.

## Baseline and root causes

The repository is `C:/Users/barri/OneDrive/Desktop/Next Chapter Projects/DevSquadAI`, branch `feature/workspace-ui-redesign`, with pre-existing uncommitted work. The established backend was PID 16108. It had 39 projects, 10,482 events, zero active chats or locks and 11 unknown reservations. Read-only SQLite verification returned integrity OK and zero foreign-key violations at the end. The extra root-level studio-run-scope.js copy retained its checksum. The active dashboard still uses the previous build. The current local working tree fingerprint is `00ee325ab81f2f3885efdde632123e45939f8be308a952ac952405028d69472d`.

The previous owner-question panel only offered text or single selections. The dispatch guard recognized any prior owner answer for the latest question turn. The startup recovery path had no way to recognize the window after a valid answer was saved and before its next turn was reserved. The old message queue appended instructions on an explicit later Send and had no editable projection or automatic plan checkpoint.

## Implementation

- Question types, recommendations, multiple selections and custom answers use the existing question panel and reply endpoint. Builder, Tester and Reviewer prompts describe the contract. Replies bind to the actual waiting execution, request, project root and saved revision. The existing expiry, workspace claim, role, credential and write checks still apply.
- Startup can resume a saved answer before the next dispatch when the latest execution is still the question turn and the scope and checkpoint match. A newer execution record precludes this continuation. Ambiguous provider outcomes retain the existing reconciliation rules.
- Queue entries, edits, cancellations, plan application and reviewed completion are durable events. The UI shows the queue in the original conversation. Edits use versions and are scoped to the owning chat. Existing duplicate-message checks remain in force.
- At a saved Builder boundary in an approved plan, supported appearance additions become new pending batches. The integration retains the existing approval expiry and worker limits and leaves room for Tester and Reviewer turns. It binds the applied instruction to the scope input hash and invalidates older test and review state. An instruction becomes complete after the matching plan batch and independent review.
- Explicit Pause after this batch saves the active Builder batch and releases its workspace claim. Resume project checks the saved execution, request, revision, permission and approval before taking the same next batch. Immediate Stop remains available through the existing control.
- Existing bounded correction and provider fallback paths were exercised. No new provider spending authority was added.

No schema migration. The implementation uses existing chat state, event records, execution records and workspace claims.

Changed application files: `src/dashboard/conversations.js`, `src/routes/console.js`, `src/services/project-studio.js`, `src/services/studio-conversations.js`, `src/services/studio-handoffs.js`, `src/services/studio-run-scope.js`, `src/services/studio-worker.schema.json`, `src/services/studio-workers.js`. New and extended regressions are in `tests/studio-methods.test.js`. The prompt log and this report record the work.

## Verification

- Final focused Windows run **79/79**, zero failures or skips. `node --test --test-concurrency=1 tests/studio-methods.test.js tests/conversation-ui.test.js tests/studio-handoffs.test.js`
- Earlier integrated Windows run **126/126**, zero failures or skips. `node --test --test-concurrency=1 tests/studio-methods.test.js tests/conversation-ui.test.js tests/studio-handoffs.test.js tests/studio-failover.test.js tests/studio-correction.test.js tests/studio-privacy.test.js tests/studio-plan-process-restart.test.js tests/workflow-debug-pipeline.test.js`. This run preceded the final checkpoint-pause additions and strengthened subprocess scenario. The historical 884-test full suite was not rerun for these changes.
- **A. Real Chrome, simulated providers.** A Reviewer question survived refresh. The answer resumed only the Reviewer under the same request with the same files and independently executed test results. It reached Awaiting Owner. Evidence: `C:/Users/barri/AppData/Local/Temp/DevSquadAI-owner-resume-browser-YKwCCJ`, including `paused-after-refresh.png`, `awaiting-owner.png` and `result.json`.
- **B. Real Chrome, simulated providers.** Held a Builder turn, submitted “Also add dark mode,” refreshed, and saw the saved queue entry before releasing the turn. The same request ran three Builder batches, Tester and Reviewer. Two actual local fixture tests passed, including a check of the dark-mode CSS. The independent simulated Reviewer received the CSS and test evidence. The queue showed completed and the chat reached Awaiting Owner. Evidence: `C:/Users/barri/AppData/Local/Temp/DevSquadAI-instruction-browser-HaEOUd`, including `queued-after-refresh.png`, `instruction-completed.png` and `result.json`.
- **C. Real Node process reopen, simulated workers and test runner.** A saved first batch, queued instruction and waiting question were read by a fresh backend process. No work scheduled before the answer. The original request resumed once at batch two. Its role sequence was batch two, batch three, instruction batch, Tester and Reviewer. The first checkpoint remained intact and the chat reached Awaiting Owner. This scenario used the integration fixture interface. A single Chrome session across that process boundary was not exercised.
- Security cases cover stale and duplicate answers, changed checkpoint, expired approval, competing claim, stale instruction edit, another conversation's instruction ID, and existing secret, unverified termination and unknown provider outcome protections.

Initial Chrome harness runs needed corrections. One tried to queue while the initial Send was still busy. Another used an existing lightweight goal instead of starting a planned assignment. A third supplied incomplete method evidence for a simulated Builder batch. The final A/B harnesses exited cleanly. They did not contact live providers.

## Remaining gaps and proposed pilot

Automatic queue application covers a conservative set of explicit dark, light, or high-contrast additions during a planned Builder run. Suspected conflicts, architecture changes, references or attachments, and insufficient remaining turns stay pending or need clarification. The queue gives an edit/cancel path. General classification, a targeted question with safe conflict resolution, late Tester/Reviewer submissions, queue adoption across separately authorized retry requests, and arbitrary plan changes remain open. Planner, Council, provider, dependency and recovery-specific interactive question producers are also outstanding. Existing routine correction and eligible fallback are tested. New recovery for every malformed response, missing dependency, context exhaustion and tool interruption is outside this verified slice.

Suggested live pilot after a separately authorized activation and provider run: use a disposable two-batch calculator. Pause on one clear appearance question, answer it, queue “Also add dark mode” while a Builder batch is active, and require the same request, local arithmetic and appearance checks, independent review of the new revision, and Awaiting Owner. Confirm role eligibility and the exact call budget before requesting paid approval.

Automatic approval review rejected a proposed patch that would have removed the scope input-hash recalculation on queue application, citing risk of authorization bypass. The final implementation retains recalculation and includes the applied instruction in the bound input.

