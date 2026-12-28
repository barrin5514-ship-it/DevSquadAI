# Break It R2 · SIMULATED · PARTIALLY VERIFIED

**Undo overwrote a good file with corrupt revision text.** A failed backup also left a normal-looking SQLite file behind. Both required damaged data in disposable fixtures. Neither demonstrates spontaneous corruption.

Two consecutive runs of the final files agreed on all 50 outcomes. **28 passed and 22 failed** with no skips or cancellations. Failures include usability expectations and deliberately abnormal inputs. Severity estimates reflect potential owner impact.

## Findings in priority order

### 1. Undo overwrites current work with damaged text (High)

Seed a revision whose original hash describes “original” but whose saved text is “corrupt”. Confirm Undo on the unchanged latest file. The file becomes “corrupt”. The current hash is checked but the restore bytes are not.

Test `r2-followups-queue.test.js` — `Undo refuses corrupted prior content and keeps the current file`

Likely location `src/services/project-studio.js:236`

### 2. A rejected backup still looks usable (High)

Insert an orphaned chat reference in a temporary database and request a backup. The foreign-key check rejects it, but a normal backup-*.sqlite remains in the destination. A person choosing the newest file could pick it. No automated restore was tested.

Test `r2-locks-recovery.test.js` — `failed integrity check leaves no normal-looking restore candidate`

Likely location `src/database/index.js:20–28`

### 3. A finished plan survives into the next task (Medium)

Complete the multi-step simulation. Save a different follow-up in the same chat. Read the ready chat before another run. Its active plan still equals the entire previous plan. No later execution of those steps was established.

Test `r2-followups-queue.test.js` — `finished task plan is retired before a new follow-up`

Likely location `src/services/studio-conversations.js:49–56`

### 4. A partial ticket releases a folder (Medium)

Use the service to take a temporary folder with a custom 101-character ticket. Return only the first 100 characters. The service releases the claim because it shortens the stored ID when reading. Ordinary CLI-generated UUIDs are shorter.

Test `r2-locks-recovery.test.js` — `long ticket cannot be released with only its first hundred characters`

Likely location `src/services/sign-out.js:22,41`

### 5. A picture is accepted as a movie (Medium)

Save a real PNG in references. Send its exact path and hash with movie name, kind and MIME type. The message service accepts the conflicting metadata. No media reader ran.

Test `r2-attachments-preview.test.js` — `video metadata cannot relabel a saved PNG as a movie`

Likely location `src/services/studio-conversations.js:14–18`

### 6. A damaged text reference slips into the message (Medium)

Write bytes C3 28 to brief.txt and reference it in a message. The service accepts the lossy UTF-8 decoding. This goes through prompt references, separate from the R1 viewer.

Test `r2-attachments-preview.test.js` — `invalid UTF-8 in a project reference cannot enter the saved prompt`

Likely location `src/services/studio-conversations.js:42`

### 7. Fallback reports a sign-in from configuration alone (Medium)

Use the simulated key and model with an unavailable worker check. Read fallback status. DeepSeek says “signed in” based on the two settings without verifying the account.

Test `r2-team-roles.test.js` — `a configured simulated API key alone is not a verified sign-in`

Likely location `src/services/studio-failover.js:23`

### 8. Late start information erases known token counts (Medium)

Record usage of 70 input and 30 output tokens. Append a late request-start event for the same execution. The input summary drops to zero. This requires out-of-order records.

Test `r2-attachments-preview.test.js` — `late request receipt does not erase already recorded usage`

Likely location `src/services/studio-usage.js:19`

### 9. A bad historical cost cancels real usage in the total (Medium)

Seed two historical reports with estimates of $1 and −$1. Read the summary. Known estimated cost becomes $0. This tests malformed records, without any charges.

Test `r2-attachments-preview.test.js` — `historical negative cost cannot reduce known spending`

Likely location `src/services/studio-usage.js:19`

### 10. An instruction can disappear visually (Medium)

Queue “Add dark mode” during testing. Edit it to a single zero-width space. The edit succeeds instead of keeping the visible request.

Test `r2-followups-queue.test.js` — `an invisible queue edit cannot erase the instruction`

Likely location `src/services/studio-conversations.js:96–99`

### 11. The folder holder can have no visible name (Medium)

Run take in a fresh temporary folder with U+200B as the holder and a normal task. It exits successfully and leaves an unreadable holder name.

Test `r2-locks-recovery.test.js` — `CLI refuses an invisible holder name`

Likely location `src/services/sign-out.js:10,27–28`

### 12. Malformed card order passes validation (Low)

Save the Builder card name inside a one-element array beside two ordinary role names. The save succeeds because joining the array conceals the extra nesting. This requires a malformed client request.

Test `r2-team-roles.test.js` — `nested card labels cannot replace role names in saved settings`

Likely location `src/services/studio-roles.js:22–23`

### 13. A blank preview is called ready (Low)

Create an empty index.html and start static preview. It reports ready despite having no page content. This is a usability expectation about readiness.

Test `r2-attachments-preview.test.js` — `zero-byte HTML does not promise a ready preview`

Likely location `src/services/workspace-preview.js:73–74`

### 14. An empty attachment is accepted (Low)

Attach an empty brief.md to a valid message. It saves without warning. The test expects a prompt to select a nonempty file.

Test `r2-attachments-preview.test.js` — `empty text attachment cannot silently accompany the message`

Likely location `src/services/studio-conversations.js:22`

### 15. An unknown attachment kind is silently treated as text (Low)

Submit notes.txt with kind audio and text content. The message service accepts it as text. This requires conflicting client fields.

Test `r2-attachments-preview.test.js` — `a text file marked as audio is not silently reclassified`

Likely location `src/services/studio-conversations.js:14–23`

### 16. Unverified generation gets a positive badge (Low)

Pass CATALOG_VERIFIED_GENERATION_UNVERIFIED to the dashboard badge helper. It assigns the good class. This isolates formatting and does not establish a live screen uses that exact input.

Test `r2-small-things.test.js` — `generation unverified never gets the green verified badge`

Likely location `src/dashboard/dashboard.js:10`

### 17. A filtered task list gives no empty message (Low)

Create one task under project B and filter to empty project A. No empty explanation appears because the script counts tasks across projects.

Test `r2-small-things.test.js` — `filtered project with no tasks explains the empty list`

Likely location `src/dashboard/history.js:15`

### 18. Messenger help assumes a token (Low)

Open Plugins & tools with nothing set up. The help describes a locally configured token unconditionally. The test expects conditional setup wording. It does not show any actual connection.

Test `r2-small-things.test.js` — `unconfigured messenger help does not imply a handoff token is installed`

Likely location `src/dashboard/history.js:16`

### 19. Settings displays Invalid Date (Low)

Give Settings a successful saved Codex hello with a damaged timestamp. It prints Invalid Date instead of an unavailable-time label.

Test `r2-small-things.test.js` — `invalid saved hello time gets a readable fallback in Settings`

Likely location `src/dashboard/dashboard.js:11,84`

### 20. One call gets plural labels (Low)

Summarize one call with unknown tokens. The text includes “1 recorded calls” and “1 unknown token totals”.

Test `r2-small-things.test.js` — `one call with unknown tokens uses singular labels`

Likely location `src/dashboard/dashboard.js:74`

### 21. An emoji breaks at the follow-up title boundary (Low)

Finish a task and save 99 letters followed by an emoji and more text. The saved title contains a broken character at position 100.

Test `r2-followups-queue.test.js` — `follow-up title does not split an emoji at character 100`

Likely location `src/services/studio-conversations.js:56`

### 22. The sheet cuts an emoji in half (Low)

Take a disposable folder with 199 letters and an emoji as the task. Read the claim. Its task ends with an unmatched surrogate.

Test `r2-locks-recovery.test.js` — `sheet keeps an emoji intact at the task display boundary`

Likely location `src/services/sign-out.js:10,27`

## Reproduction

Windows PowerShell and Node v26.15.1 in the disposable copy root. Run one command at a time. Each file exited 1 for the assertions above. No application fixes were made.

| File | Passed | Failed |
|---|---:|---:|
| r2-followups-queue.test.js | 6 | 4 |
| r2-team-roles.test.js | 8 | 2 |
| r2-locks-recovery.test.js | 6 | 4 |
| r2-attachments-preview.test.js | 3 | 7 |
| r2-small-things.test.js | 5 | 5 |

```powershell
node --test --test-reporter=spec tests/break-it/r2-followups-queue.test.js
node --test --test-reporter=spec tests/break-it/r2-team-roles.test.js
node --test --test-reporter=spec tests/break-it/r2-locks-recovery.test.js
node --test --test-reporter=spec tests/break-it/r2-attachments-preview.test.js
node --test --test-reporter=spec tests/break-it/r2-small-things.test.js
```

## What held up

- Follow-ups and queue — Cross-chat cancellation failed safely. Cancelled attachments stayed out of context. Editing cleared an old clarification. Stale answers and repeated choices were refused. Undo preserved a previously empty file.
- Roles — The two Codex profiles could not bypass the tested Builder, Tester and Reviewer boundaries. Pending changes survived two rotations and card reordering. Unsettled writes and disabled fallback each blocked a simulated login-expiry handoff. A malformed expiry stopped permission checks.
- Recovery — A damaged date left the holder readable. Missing chats left no sheet. SQLite contention followed by retry saved one message. A second backup left the first readable. After child process interruptions a stale Builder received no review credit and the first module survived a Tester crash.
- Files and preview — The UTF-8 byte limit rejected an oversized message atomically. Restart served replacement HTML over loopback HTTP. A new probe caught a missing entry.
- Dashboard — Long task labels kept their endings. The project toggle received focus in the DOM simulation. Fresh Settings showed three setup labels. A failed hello showed no reply. Zapier showed both missing configuration and disabled delivery.

## Evidence and limits

Real project services, temporary SQLite databases, local files, the sign-out CLI, crash subprocesses and a static preview listener on port 0 ran inside the copy. Tests cleaned up their temporary fixtures. Assertions check service outcomes, persisted state, file bytes, backup listings, rendered text or local HTTP responses. A first plan fixture had no plan, so the final case uses a multi-step run and verifies the prior plan exists.

All worker activity was simulated. Some tests seed specific stages, errors, receipts or damaged rows directly. Authentication loss was supplied to the fallback service. No live login, provider, search, actual spend, messenger delivery or Zapier request was tested. The dashboard tests execute real script functions in a small VM with simulated DOM and API replies. They do not establish browser layout, physical keyboard behavior or full frontend-to-backend navigation. Preview coverage is static HTML, without launching arbitrary project servers or executing page JavaScript. No full suite or live port 3000 was used. Owner acceptance remains open.

