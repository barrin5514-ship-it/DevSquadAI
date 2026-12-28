# Idle maintenance restart — 2026-11-11

## Authorization and scope

Owner-authorized, idle-only maintenance restart. No feature work, paid provider call, push, deployment, merge, commit, or database reset.

## Baseline

- Branch `feature/workspace-ui-redesign`, HEAD `ceaa0a7`, 1 commit ahead of origin.
- Working tree uncommitted; preserved without reset or commit.
- Database: `C:\Users\barri\OneDrive\Desktop\Next Chapter Projects\DevSquadAI\data\dev-squad.sqlite`
- Backups: `C:\Users\barri\OneDrive\Desktop\Next Chapter Projects\DevSquadAI\backups`
- Old backend: **PID 33364**, started 2026-11-09 20:54:37 ET, listening on 127.0.0.1:3000, command `node --use-system-ca src/server.js`.
- Baseline migrations **22**; paused **23**; awaiting owner **13**; running/stopping **0**; locks **0**; active executions **0**; owner questions **0**; plans **0**.

## Verified backup

`backups\backup-1794375598332-172bc6ab-759d-4dc1-bcfc-3b64538421f1.sqlite`

- SQLite integrity: **ok**
- Foreign-key violations: **0**
- Migrations: **22**
- Paused: **23**, awaiting owner: **13**, locks: **0**, chats: **49**, events: **8553**
- SHA-256: `944980372F6277E0A4263FDB8C9C79589B2F7EB6A445D7D046181A84D0F29682`

The backup was created with the repository’s `npm run backup` path, which uses SQLite’s online backup API and verifies integrity/foreign keys.

## Pre-restart checks

- `node --check` passed for `build-info.js`, `studio-plan.js`, `studio-tools.js`, `project-studio.js`, `console.js`.
- Focused checks passed: **4/4** (`build-info.test.js`, `build-info-health.test.js`, `studio-plan-process-restart.test.js`, `studio-tools.test.js`).
- No active running/stopping chat, active execution, or lock.
- Port 3000 was owned by PID 33364 only.
- No restart was attempted until these checks passed.

## Restart

- Old process was stopped without `-Force`; it exited within the wait window and port 3000 closed.
- New backend started with the existing startup method:
  `node --use-system-ca src/server.js`, working directory the repository.
- New PID: **40952**
- Listening: 127.0.0.1:3000
- Health:

```json
{"data":{"status":"ok","build":{"fingerprint":"87852b00a10061bd1b896c45f059201d1acae4d6e020df0fdcd2e206d379a91c","features":{"adaptiveDeepSeekStreaming":true,"durablePlanBatches":true,"planCheckpointRecovery":true}}}}
```

The fingerprint matches the intended source fingerprint recorded before restart. Adaptive streaming, durable plan batches and plan checkpoint recovery are reported active.

## Post-restart state

| Item | Before | After |
|---|---:|---:|
| Migrations | 22 | **23** |
| Paused | 23 | **23** |
| Awaiting owner | 13 | **13** |
| Running/stopping | 0 | **0** |
| Locks | 0 | **0** |
| Active executions | 0 | **0** |
| Chats | 49 | **49** |
| Owner questions | 0 | **0** |
| Plans | 0 | **0** |
| Events | 8553 | **8554** |

Migration 23 is `023_project_test_settings.sql`, creating the project-scoped test settings table. Startup applied it successfully. Integrity check **ok**, foreign-key violations **0**.

One paused legacy handoff chat (`116b5ce3-7586-419d-aeaf-8ad37ab9d19c`) received the expected startup recovery event `handoff_paused` and alert explaining that a legacy Zapier handoff outcome could not be confirmed. Its status remains **paused**, phase **tester**; no worker started. This is a new audit event, not a deletion or reset. The pre-restart backup preserves the prior state.

Startup logs:

- stdout: `Dev Squad AI listening on port 3000`
- stderr: empty
- No startup exception.

## Restrictions honored

- No paid AI provider calls.
- No live development pilot.
- No push, deployment, merge, or commit.
- No database reset or destructive cleanup.
- Uncommitted working tree preserved.
- No unrelated feature work.

## Remaining blockers/limitations

- The restart verifies the build fingerprint and persisted counts; it does not prove live-provider readiness.
- The legacy handoff chat now has a recovery alert; its checkpoint remains intact and no retry was started.
- Full serial suite was previously **866/866** on this tree; maintenance focused checks were 4/4. A fresh full-suite maintenance run was not performed.
- The historical Windows test-runner process-exit issue remains unresolved.
