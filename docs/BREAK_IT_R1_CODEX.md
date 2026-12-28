# Break It R1 · SIMULATED · PARTIALLY VERIFIED

The most serious finding is that Ask returns a local image address despite its filter. A deleted project also accepts new messages. Both results repeated, along with ten other failures.

On Windows with PowerShell and Node v26.15.1, both final runs produced **38 passed and 12 failed**. No skips or cancellations. Severity estimates reflect potential impact. The tests for invisible text and actionable errors express usability expectations.

| File in tests/break-it | Passed | Failed |
|---|---:|---:|
| r1-owner-actions.test.js | 9 | 1 |
| r1-projects-files.test.js | 7 | 3 |
| r1-screen.test.js | 8 | 2 |
| r1-ask-search.test.js | 6 | 4 |
| r1-routes-safety.test.js | 8 | 2 |

## Reproduction

Run each command separately from the disposable copy root. Both passes used this sequence. Each file exited with code 1 because its assertions describe the expected behavior. The failing test names matched across passes.

```powershell
node --test --test-reporter=spec tests/break-it/r1-owner-actions.test.js
node --test --test-reporter=spec tests/break-it/r1-projects-files.test.js
node --test --test-reporter=spec tests/break-it/r1-screen.test.js
node --test --test-reporter=spec tests/break-it/r1-ask-search.test.js
node --test --test-reporter=spec tests/break-it/r1-routes-safety.test.js
```

## Findings in priority order

### 1. Ask returns a local image address (High)

Request images. Have the backup return a normal picture and `https://files.localhost./pic.png`. Both survive. The last dot defeats the hostname check. The dashboard assigns the result to an image source, so a browser could try to load it automatically. No load or connection was tested.

Test `r1-ask-search.test.js` — `images exclude misleading addresses while keeping a valid result`

Likely location under `src/` — services/web-search.js:17,69 and dashboard/ask.js:40

### 2. A deleted project still takes new messages (High)

Create a chat, confirm project deletion, then save `New task` with the old chat ID. The service accepts it and the saved history contains the new submission. The project is hidden from the project list. An owner could lose sight of new work.

Test `r1-projects-files.test.js` — `delete prevents stale tabs from adding new messages`

Likely location under `src/` — services/studio-conversations.js:28–39 and services/project-studio.js:186

### 3. Send silently drops a changed instruction on replay (Medium)

Send a welcome page request. Immediately reuse the same request and submission IDs with `Build a calendar`. The service returns normally but history contains only the welcome page. An identical replay should stay safe. A changed request needs a conflict. Ordinary clicks generating distinct IDs were not shown to trigger this.

Test `r1-owner-actions.test.js` — `double Send with changed text cannot silently acknowledge the unsaved edit`

Likely location under `src/` — services/project-studio.js:201

### 4. Ask offers an internal address as a source (Medium)

Request sources. Supply `https://docs.internal./a` alongside a public fixture link. Both appear in the response even though internal names are filtered. This requires a click to follow the source.

Test `r1-ask-search.test.js` — `sources exclude misleading addresses while keeping a valid result`

Likely location under `src/` — services/web-search.js:15–21

### 5. The progress card moves backwards (Medium)

Mount Builder 1 and Reviewer 3. Deliver a snapshot containing the missing Tester 2 between them. The card switches from review to testing because the missing record is appended last.

Test `r1-screen.test.js` — `late Tester event does not rewind the newer review`

Likely location under `src/` — dashboard/conversations.js:530,183–190

### 6. Binary data opens as unreadable text (Medium)

Write 2,048 bytes of `FF` to notes.txt and open the file viewer service. It returns text instead of refusing the binary file. The reader decodes before checking for zero bytes.

Test `r1-projects-files.test.js` — `viewer refuses invalid UTF-8 binary without NUL`

Likely location under `src/` — services/workspace-inspection.js:25–26

### 7. A missing filename triggers a false worker warning (Medium)

Request the file route for a real project without a path. HTTP 403 says a worker tried to use a private file or leave the project. No worker was involved. The response should ask the owner to select a file.

Test `r1-routes-safety.test.js` — `missing file selection tells the owner what to select`

Likely location under `src/` — routes/console.js:115 and services/project-files.js:12

### 8. One event appears twice (Low)

Start with Builder 1. Deliver Tester 2 twice in one live update. Two rows have ID 2. A repeated snapshot sent separately works.

Test `r1-screen.test.js` — `duplicate events in one live update appear once in details`

Likely location under `src/` — dashboard/conversations.js:530

### 9. A project can look unnamed (Low)

Create a project named with two U+200B zero-width spaces. Creation succeeds although the label has no visible characters.

Test `r1-projects-files.test.js` — `create rejects a name consisting entirely of invisible zero width spaces`

Likely location under `src/` — services/project-studio.js:55

### 10. A blank-looking question starts web search (Low)

Send one U+200B character with web enabled. HTTP 200 starts a stream and the simulated backup is called once. Empty questions should stop before search.

Test `r1-ask-search.test.js` — `invisible empty question never starts a search`

Likely location under `src/` — services/ask-chat.js:53

### 11. Ask does not say how much to shorten a question (Low)

Submit 100,001 letters. HTTP 400 correctly blocks it but says it is empty or too long without giving the 100,000 character limit.

Test `r1-ask-search.test.js` — `overlong question tells the owner the actual limit`

Likely location under `src/` — services/ask-chat.js:10,53

### 12. Retry gives no recovery instruction (Low)

Create a chat and post an empty object to Retry. HTTP 400 says `Invalid request fields`. The owner needs a next step such as refreshing and trying again.

Test `r1-routes-safety.test.js` — `an empty Retry body explains what is missing`

Likely location under `src/` — services/project-studio.js:69–71 and middleware/ai-validation.js:3

## What held up

- Repeated Stop at Builder, Tester and Reviewer left no lock or extra worker call. Retry and Accept recorded one action each. Early acceptance was refused. The queued message survived Stop, the other project finished and the owner prompt survived a real child process interruption during simulated review.
- A visible Unicode name survived listing. Protected storage stayed blocked. The viewer rejected oversized text and a binary ending in NUL. The manual edit check found no stale approval. Missing and changed secondary preview pages did not silently switch to index.
- Separate repeated snapshots, Stop, accepted reload, follow-up controls, literal HTML, long text, builder-only progress and stopped retest wording passed in the dashboard script.
- Ask preserved multilingual text, handled unreadable backup results, dropped a misleading video host, blocked search without a model, propagated cancellation and kept simultaneous answers separate.
- The default console router registered 69 writes and 36 reads including Studio. Every write rejected malformed JSON and refused unauthenticated submission, including a retired callback returning 410. All reads rejected a foreign origin. Twenty project and chat read routes returned client errors for unknown IDs. The Studio list omitted the session token and fake provider secret.

## Scope and limits

The fault lab used disposable SQLite databases and files inside this copy. The console used the real app. Ask used its real router on an isolated Express listener. All listeners bound to port 0. Model, worker, test-runner and search responses were simulated. No paid work, real searches, downloaded media or live app sessions were used. The child interruption test terminated its own process. No fault-lab directories remained.

The route sweep checks shared input and access handling across all default routes. Only selected handlers received additional authenticated invalid inputs. Local console GETs intentionally use a different access rule from writes. Optional feature routes, successful external folder connection, real browser layout, browser image loading, live event delivery, real provider behavior and the full suite remain untested. The dashboard used a simulated DOM and injected event sequences. Preview checks used the service and filesystem. No production fixes or existing test changes were made.
