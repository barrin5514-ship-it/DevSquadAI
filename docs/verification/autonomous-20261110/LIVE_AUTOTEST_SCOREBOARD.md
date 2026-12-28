# End-to-end AutoTest scoreboard — rounds 1–3

Date: 2026-11-11. Live gate **NOT MET**; 100 simulated two-build cycles passed; final full suite 870/870.

## Starting state

- Branch `feature/workspace-ui-redesign`, HEAD `ceaa0a7`, uncommitted work preserved.
- No owner project, Demo 5 assignment or Batcave work was touched.
- Live work used disposable AutoTest projects only.

## Live attempts

### Attempt 1 — existing AutoTest project

- Chat `10b02334-37bd-4795-8066-b591f00415d8`.
- Build 1: DeepSeek Builder completed; Codex Personal Tester incomplete; fallback Codex School/Claude failed. Build 2 not sent.
- Result: **0/2 live builds**.

### Attempt 2 — clean isolated project

- Project `AutoTest Live 2026-11-11` (`53b56cdb-fd83-4a92-88dd-87634f79f233`).
- Chat `3eea80fd-b992-40b0-9756-e66224dfe38c`.
- Build 1: DeepSeek Builder saved a clean `index.html`; Codex Personal Tester incomplete; Codex School incomplete; Claude failed even with 262,144-byte Tester capture. Build 2 not sent.
- Result: **0/2 live builds**.

### Attempt 3 — role rotation in the clean project

- Chat `8e46d0dc-393f-4b47-ba4d-27353d963cae`.
- Tried Codex Personal Builder / DeepSeek Tester / Nemotron Reviewer.
- Codex Personal Builder incomplete; Codex School incomplete; Claude Builder exceeded capture. After all-native capture was raised to 262,144, Claude still failed; Codex School incomplete again.
- No Tester, Reviewer, or owner state was reached.
- Result: **0/2 live builds**.

## Exact prompts

Build 1:

> Build a tiny browser page with exactly one button labeled Change color. Clicking it changes the background color. Use one index.html with inline CSS and JavaScript, no packages or network. Keep implementation under 1000 characters. The independent Tester must supply small compatible node:test tests that exercise the actual implementation with a small DOM fixture. Keep test source under 1800 characters. The Reviewer must review the implementation and actual test evidence. Return for owner acceptance. Keep the button label exactly Change color.

Build 2 (prepared; never sent):

> Update this existing tiny page: change the button label to Try me, and make clicking it set the background to blue. Preserve the existing app, use no packages or network. Keep implementation under 1000 characters. Independent Tester: update small node:test tests against the actual implementation for both the label and the blue click behavior, using a small DOM fixture. Keep test source under 1800 characters. Reviewer: inspect the updated implementation and actual test evidence. Return for owner acceptance.

## Bugs repaired from live evidence

1. **Incomplete native CLI output was treated as `worker_error`**
   - `native-diagnostics.js` now returns `code:'incomplete'`, `reason:'incomplete_response'`, `stage:'parsing'`.
   - `studio-failover.js` allows native incomplete failures with diagnostics to fall back; generic fixture-only `incomplete` stays blocked.
   - Live fallback decisions now attempt independent alternatives.

2. **Native capture bound too low**
   - Tester capture raised to 262,144 bytes, then all Studio native roles raised to 262,144; Builder/Reviewer explicit 65,536 test paths remain unchanged.
   - Provider output still fails, so live completion is not proven.

3. **Build fingerprint coverage**
   - `build-info.js` includes native diagnostics, failover and CLI transport.
   - Current fingerprint: `315a395bba661911933550eea4ef5cdc23c6ca3b35c88cb439bf25403f9d8e43`.

## 100 simulated cycles — PASS

`scripts/autotest-100-simulated.mjs`: 100 isolated two-build same-chat cycles.

```json
{"requested":100,"passed":100,"failed":0,"failures":[]}
```

Evidence: `docs/verification/autonomous-20261110/autotest-100-simulated-run4.txt`.

Simulation only; not live AI evidence.

## Tests

- **Full serial suite: 870/870 passed**, 0 failed, 653 s.
  - `docs/verification/autonomous-20261110/full-serial-autotest-round3.txt`
- Focused native/fallback/capture checks: 48/48, 13/13, 11/11.
- Live: 0/2 builds; no Tester evidence, Reviewer decision or owner acceptance.

## Current state

- Backend PID **19560**; health **ok**.
- Build fingerprint `315a395bba661911933550eea4ef5cdc23c6ca3b35c88cb439bf25403f9d8e43`.
- Adaptive streaming, plan batches, checkpoint recovery: **true**.
- Migrations **23**; paused **28**; awaiting owner **13**; running/stopping **0**; locks **0**; active executions **0**; SQLite integrity **ok**.
- Failed disposable AutoTest chats remain paused and were not accepted or deleted.
- Latest backup: `backups/backup-1794383723877-3f3a0765-25a1-4fb3-a0cd-77f44940d0d1.sqlite`.

## Pass gate

**Not met.** No live build reached Awaiting Owner. The common blocker is native CLI structured output from Codex Personal/School/Claude in either Builder or Tester; capture increases and fallback repairs did not produce a complete role response.

## Remaining unproven / next action

- Live Tester/Builder completion for the exact prompts.
- Live build 2 in the same chat.
- Live browser verification.
- Live Reviewer decision and Awaiting Owner.
- Diagnose the malformed CLI payload shape with a scoped, privacy-preserving fixture before another live retry.
- No commit, push, deployment, owner acceptance, Demo 5 or Batcave work.
- Working tree remains uncommitted.

**Goal remains active; live pass gate is not met.**
\n\n### Attempt 4 — Nemotron Tester (round 5)\n\n- Chat `edad5cf1-c84a-4cea-a1ec-67f7f54d769c` in the clean project; Builder DeepSeek, Tester Nemotron, Reviewer Codex Personal.\n- Builder completed; the runner completed; Nemotron Tester returned **no independent tests**. The run paused at Tester.\n- Result: **0/2 live builds**. No Reviewer or owner state.\n\n\n### Attempt 5 — fresh project after restart (round 7)\n\n- Backend had gone down overnight; restarted cleanly as PID 19560, health ok.\n- New clean project `AutoTest Live Round 7` (`6e674801-5c6a-4e55-83a6-90e6cb87fc84`), chat `846f89f7-23ee-43d0-a348-09c3dcdb83e0`.\n- Default roles DeepSeek Builder / Codex Personal Tester / Nemotron Reviewer.\n- DeepSeek Builder completed; Codex Personal and Codex School Tester responses were incomplete structured output. Run paused at Tester; build 2 not sent.\n- Result: **0/2 live builds**.\n\n\n## Round 8 — real Codex schema defect fixed\n\n- Direct probe with `--output-schema` produced a Codex `turn.failed`; without the schema Codex returned a valid JSON `agent_message`.\n- Root cause: Studio passed the full `studio-worker.schema.json` to Codex; the CLI rejected it, causing `incomplete` Tester/Reviewer failures. The model contract itself was not the only blocker.\n- Fix: Studio Codex dispatch no longer passes `--output-schema`; parser validation remains. Regression test added in `tests/studio-protocol.test.js`; transport-level explicit-schema test remains.\n- Live proof: after restart, a build reached **Tester completed** with 3 independent tests, then **Reviewer Claude failed**; a later clean chat reached **Tester completed** with 3 tests, and Nemotron Reviewer failed. Build 1 still did not reach Awaiting Owner because of the Reviewer and Builder evidence gaps.\n- Full serial suite after the schema fix: **871/871 passed** (`full-serial-schema-omit.txt`).\n- Backend: PID **22124**, fingerprint `cab9422dff05c07f46538ca1ee164acbae84acf0a69f5b418fcfb149cfa1841a`; paused **29**, awaiting **13**, running **0**, locks **0**.\n\n\n## Round 10 — Codex schema and Builder evidence repairs\n\n- Confirmed the Studio Codex `--output-schema` causes a native `turn.failed`; removed it from Studio dispatch. Parser validation remains. Regression: `tests/studio-protocol.test.js`.\n- Live testers then completed: 3–4 independent tests passed in multiple runs. The remaining pause moved to Reviewer failures and Builder smoke-name mismatches.\n- Builder evidence now resolves one named test embedded in a descriptive `mainCheck`, recovers names from TAP when the runner omitted `names`, and safely rejects null/ambiguous checks. Regression: `tests/studio-verification.test.js` (5 tests).\n- Full serial suite after these repairs: **876/876 passed**, 0 failed (`full-serial-builder-fix.txt`).\n- Live gate still not met: no live build reached Awaiting Owner; Build 2 not sent.\n- Backend PID **16380**, fingerprint `0c46c38ba605c800cf28b4c65900e0e2993e055dd126f1269bbc1ea06675a947`; paused **31**, awaiting **13**, running **0**, locks **0**.\n\n\n### Attempt 8 — Reviewer approved, Builder evidence still missing (round 11)\n\n- Chat `66d01909-8514-4014-8c4c-cb806971b765` in the clean project.\n- Codex School Builder completed; DeepSeek Tester completed with 2 passing tests; Nemotron Reviewer **approved** the tested revision.\n- Paused at Builder because the Builder returned no `mainCheck` (`check:null`), even though its own smoke test file and TAP output passed. Build 2 not sent.\n- Result: **0/2 live builds**. This is the closest live result so far: independent tests and an independent approving Reviewer both succeeded.\n\n\n### Attempt 9 — Codex Personal Builder unavailable (round 12)\n\n- Chat `008674b7-fd44-4024-b8e9-b5a13297d9c7`.\n- Codex Personal Builder failed before any files with `workspace routing discovery timed out`; no Tester/Reviewer dispatch.\n- This confirms the provider failure is not limited to Tester; the Codex Personal profile is currently unreliable at startup.\n- Build 2 not sent. Result: **0/2 live builds**.\n\n\n### Attempt 10 — inferred Builder name still not applied live (round 13)\n\n- Chat `f53e345b-b10b-441c-8f71-05cbdfa2164d`; Codex School Builder, DeepSeek Tester (2 passing tests), Nemotron Reviewer unknown.\n- Builder `mainCheck` was still null in the persisted verification despite the inference unit tests; the live Builder/verification object did not select the TAP `mainCheck`.\n- Result: **0/2 live builds**; Build 2 not sent.\n- Current backend PID 16788; paused 34; awaiting 13; locks 0.\n\n\n### Attempt 11 — provider routing failure (round 15)\n\n- Chat `ed674579-e936-4e7e-9770-b7c529a08e05`; Codex School Builder failed with `workspace routing discovery timed out` before any file.\n- The just-added string-name/TAP normalization has focused coverage **7/7**, but no new live Tester/Reviewer was reached.\n- Result: **0/2 live builds**; Build 2 not sent.\n- Backend PID **11880**; fingerprint `a111a2e782099dbbc4df135da79cdfc735385119e59ed4d9b4e1d508d4e66225`; paused **36**; awaiting **13**; locks **0**.\n\n\n### Attempt 12 — Builder verification passed; Reviewer unavailable (round 16)\n\n- Chat `7618b100-ab6d-41d5-81bd-0cb153452aee`.\n- Codex School Builder completed and its `builderVerification` **passed** (`mainCheck` matched, 8 builder smoke tests).\n- DeepSeek Tester completed with **5 independent passing tests**.\n- Nemotron Reviewer failed, then returned an unknown outcome on retry; Claude Reviewer also failed with an unreadable response.\n- Result: **0/2 live builds**. Build 1 still did not reach Awaiting Owner; Build 2 not sent.\n- This is the first live run with Builder verification, independent tests and review phase all exercised; the remaining live blocker is the Reviewer provider response.\n\n\n### Attempt 13 — Nemotron Builder unknown (round 17)\n\n- Chat `3f5976e2-0c4e-41be-ae64-71a0c90aa3ca`; Nemotron Builder returned an unknown outcome before Tester/Reviewer.\n- Result: **0/2 live builds**; Build 2 not sent.\n- Backend PID 11880; paused 37; awaiting 13; locks 0.\n\n\n## Round 18 — final code suite green; live gate remains unmet\n\n- Full serial suite after all Builder verification normalizations: **878/878 passed**, 0 failed (`full-serial-final-round18.txt`).\n- 100 simulated two-build cycles: **100/100 passed**.\n- Live builds completed: **0/2**. Closest live run had Builder verification passed, **5 independent tests passed**, but the Reviewer failed (Nemotron unknown/Claude unreadable); Build 2 was not sent.\n- Current backend PID 11880; paused 37; awaiting 13; locks 0; active 0.\n- No commit, push, deployment, owner acceptance, Demo 5 or Batcave work.\n\n\n## Owner-directed reviewer repair — final mission status\n\n- Root causes confirmed: Codex rejected `--output-schema`; Claude returned valid JSON inside one Markdown code fence; Builder smoke names were descriptive/TAP-only; Tester plan/failure metadata was absent despite named tests.\n- Repairs: no Codex schema; fenced-JSON parsing; Builder name/TAP/string/null handling; independent plan/failure derivation; Reviewer fallback/unknown protections remain.\n- Focused tests: **880/880 full suite**, **100/100 simulated**, fenced JSON and verification tests pass.\n- Live: **0/2 builds**. Closest run had Builder verification pass, 5 independent tests, and a valid Claude Reviewer response (changes_requested); no build reached Awaiting Owner. Later fresh runs could not dispatch because Codex returned `workspace routing discovery timed out` / HTTP 522.\n- No browser verification; Build 2 not sent.\n- Reservation-ledger total across AutoTest projects: **$0.1283892 completed**, **$0.022052 unknown**; these are local estimates, not provider invoices.\n\n\n## Owner-directed reviewer repair — final code evidence\n\n- Claude Reviewer fenced-JSON parsing repaired; a live Claude Reviewer response parsed as a genuine `changes_requested` review with specific findings.\n- Builder and Tester evidence normalization repaired; independent plan/failure bindings derive from named TAP tests.\n- Full serial suite: **880/880 passed** (`full-serial-final-mission.txt`).\n- 100 simulated cycles: **100/100 passed**.\n- Live builds: **0/2**. Closest run: Builder verification passed, 5 independent tests passed, Claude Reviewer returned a valid changes_requested review. No build reached Awaiting Owner because the requested correction required a Builder turn not authorized by that step-specific run scope. Later fresh runs were blocked by Codex `workspace routing discovery timed out` / HTTP 522.\n- Current backend PID 8100; paused 43; awaiting 13; locks 0; active 0.\n