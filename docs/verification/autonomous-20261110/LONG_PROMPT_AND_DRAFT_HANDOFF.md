# Long-prompt and draft repair — handoff

Date: 2026-11-11. Local repair; no paid provider call, push, deployment or commit. Demo 5 and Batcave were not started.

## Root causes

### Truncation

- `src/dashboard/conversations.js` set `input.maxLength=4000`. A paste stopped silently at the browser attribute. This is the primary cause of the prompt ending near the same place.
- Independent backend checks in `studio-conversations.js` and `project-studio.js` also rejected text over 4,000 characters.
- `express.json` was capped at 32 KiB, lower than a realistic long assignment with JSON metadata.
- Conversation goal history was capped at 16,000 characters.
- A 24,000-byte team-input budget is a provider/worker dispatch guard, not a storage limit; previously it was not clearly explained.

### Draft loss

- Drafts lived only in the page’s in-memory `Map`. A refresh/reopen discarded them.
- Navigation/session changes did not persist the in-memory draft.

## Changes

- Removed silent `maxLength` from the message and owner-answer textareas.
- Raised stored message/task/retry/answer text limit from 4,000 to **100,000 characters**, with an explicit error above that.
- Raised conversation goal history from 16,000 to **250,000 characters**.
- Raised JSON body limit from **32 KiB to 1 MiB**.
- Added `devsquad.composer-draft.v1:<project>:<chat|new>` localStorage persistence with:
  - complete text (multiline/Markdown/Unicode);
  - text/code attachments and project references;
  - submission ID and minimized state;
  - save on input, attachment/reference redraw and `beforeunload`;
  - per-project/conversation isolation;
  - restore on mount/session switch;
  - clear only after confirmed successful message/send/reply;
  - failed submission leaves visible text and storage intact.
- Media `File` objects are not serialized; the owner’s text and text/code attachments are preserved. Media must be reattached after refresh.
- Added a 100,000-character preflight message and disabled Send above that application limit. No browser silent truncation.
- Added a 24,000-byte provider-input proposal warning. The complete assignment remains stored; it is not silently shortened.
- Audit: `PROMPT_AND_LIMITS_REPAIR.md`.

## Tests

- `tests/prompt-limits.test.js`: exact 40,000+ character multiline Unicode/Markdown storage, 100,001 rejection, 24,000-byte dispatch warning. Passed.
- `tests/conversation-ui.test.js`: draft remount, failed submission retention, successful clear, long prompt, existing composer behavior. Passed.
- `tests/foundation.test.js`: updated 1 MiB body boundary; malformed/40k/1.1MB body behavior. Passed.
- Focused prompt/draft: **43/43**.
- Full serial: **870 tests, 869 passed, 1 failed**.
  - Failure: `tests/studio-owner-test-command.test.js` real Windows MXC npm test exceeded its time/output bound under full serial load after 22.1s.
  - The same test passed alone in **38.4s**. This is the historical Windows runner timing issue; it remains a full-suite flake, not silently marked fixed.
- Full log: `docs/verification/autonomous-20261110/full-serial-prompt-draft-final.txt`.

## Browser verification

Chrome (headless channel) on the live repaired backend:

- 23,799-character multiline Markdown/Unicode prompt entered exactly.
- After full page reload and reopening the same project/conversation, the textarea restored all 23,799 characters exactly.
- Draft key was project/conversation scoped.
- Screenshot: `docs/verification/autonomous-20261110/long-draft-restored.png`.
- This is browser-level verification of the frontend and localStorage path, not a live provider run.

## Restart / state

A safe maintenance restart was performed to load the repaired backend:

- Old PID before repair restart: **40952**
- New PID: **40232**
- Health build fingerprint: `3b0049961e964eca2ba919dcfc753f99060ef158929b82565494b1c0f99fe7bb`
- Feature flags: adaptive streaming, durable plan batches, plan checkpoint recovery = true
- Database migrations: **23**
- Paused: **23**, awaiting owner: **13**, running/stopping: **0**, locks: **0**, active executions: **0**
- SQLite integrity: **ok**
- Pre-restart backup: `backups/backup-1794377622674-7a454167-8dda-48be-9c46-f8ae7bb50e84.sqlite`, SHA-256 `C0EDF3409B1B92552D6FB576C318F03B3CEFDCA2209EF404C3DCED73110E62FC`, integrity ok, 23 paused / 13 awaiting / 0 locks.

## Limits audit summary

- **Removed:** silent 4,000-character composer cap; 4,000 backend message/task cap; 16,000 conversation goal cap; 32 KiB body parser.
- **Raised/configurable:** message/task/retry/answer 100,000 chars; goal 250,000; JSON 1 MiB.
- **Preserved essential:** owner capability/approval, path/workspace isolation, secrets redaction, no-shell tool allowlist, revision/test/review evidence, unknown-outcome handling, owner acceptance.
- **Preserved provider/transport:** 24,000-byte team input dispatch budget, 16,000-byte project context, 8,192 DeepSeek / 2,048 Nemotron output defaults, adaptive stream limits, 32-item plan/6-tool/4-round bounds, timeouts, attachments and runner bounds.
- **Not claimed unlimited:** 100,000-character storage limit and 24,000-byte dispatch limit remain explicit.

## Git and blockers

- No commit, push, deployment or paid provider call.
- Working tree remains uncommitted (existing work preserved).
- Full serial suite is not green because of the isolated Windows runner timeout described above.
- Media attachments are not restored by localStorage; only text/code drafts are.
- A >24,000-byte assignment is stored but requires a split/plan or approved brief for provider dispatch; no silent shortening.
- A prompt above 100,000 characters is explicitly rejected before Send.
