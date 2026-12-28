# Long-prompt / draft repair — limits audit

Date: 2026-11-11. Local code inspection and tests only; no paid provider call, push, deployment or commit.

## Root causes

### Prompt truncation

1. The chat composer textarea had `maxLength=4000` in `src/dashboard/conversations.js`. Browsers silently stop accepting pasted characters at that attribute, which explains a prompt stopping near the same place every time.
2. The backend had additional independent 4,000-character checks in `saveMessage`, project task creation and retry in `src/services/studio-conversations.js` and `src/services/project-studio.js`.
3. `express.json({limit:'32kb'})` rejected larger JSON bodies before message validation.
4. A conversation goal was capped at 16,000 characters.
5. A 24,000-byte team-input budget still exists for provider/worker dispatch. It is a dispatch budget, not a database message limit. It was previously easy to confuse with the message cap.

### Draft loss

The composer stored drafts only in the module-level `drafts` `Map`. Nothing wrote the text to `localStorage` or the backend, so a page reload discarded it. The composer also reset `s.studioDraft` on session changes without persisting the in-memory draft.

## Implemented changes

- Composer and owner-answer textareas no longer have a silent `maxLength` attribute.
- Message/task/retry/answer validation raised to **100,000 characters** with an explicit error above that.
- Conversation goal cap raised from 16,000 to **250,000 characters**.
- JSON body parser raised from **32 KiB to 1 MiB**, enough for a 100k prompt plus metadata.
- The draft is stored under `devsquad.composer-draft.v1:<projectId>:<chatId-or-new>` with text, text/code attachments, references, submission ID and minimized state. Media `File` objects are not serialized; their draft text remains.
- Drafts are saved on input, attachment/reference changes, redraw and `beforeunload`.
- Restored drafts are loaded per project and conversation; a new-chat draft moves to the new chat ID after the chat is created.
- A draft is cleared only after a confirmed successful message/send/reply. A failed submission leaves both the visible text and stored draft intact.
- A 24,000-byte provider-input preflight remains and now gives a clear proposal error with the byte count. The full prompt is still stored; it is never silently shortened. This is a dispatch limit, not the database limit.

## Limit classification

| Limit | Value / location | Classification | Action |
|---|---|---|---|
| Composer textarea length | none now; old 4,000 | **4 — unnecessary** | Removed silent truncation |
| Owner message text | 100,000 chars, `studio-conversations.js` | **3 — configurable safeguard** | Raised from 4,000; explicit error |
| Project task / retry | 100,000 chars, `project-studio.js` | **3 — configurable safeguard** | Raised from 4,000 |
| Conversation goal history | 250,000 chars, `studio-conversations.js` | **3 — configurable safeguard** | Raised from 16,000 |
| JSON API body | 1 MiB, `src/app.js` | **3 — operational safeguard** | Raised from 32 KiB |
| Provider team input | 24,000 bytes, `studio-run-scope.js` | **2/3 — dispatch budget** | Preserved; clear preflight error and full stored prompt |
| Project context / attachments context | 16,000 bytes | **3 — bounded worker context** | Preserved; truncation is flagged in UI/state |
| Plan items | 32, `studio-methods.js`/`studio-plan.js` | **3 — bounded safeguard** | Raised from 8; 10-item test; larger projects need hierarchy |
| Builder tool requests | 6 per turn / 4 rounds | **3 — bounded safeguard** | Raised from 3/2; still bounded |
| Tool output/timeout | 256 KiB / 10 min, `studio-tools.js` | **1/2 — safety** | Preserved |
| Adaptive stream answer/payload/wire | 2 MB / 4 MB / 32 MB | **2/3 — transport safety** | Preserved and configurable through existing stream settings |
| Frame/event/duration stream bounds | 131,072 / 131,072 / 600,000 ms | **2 — transport safety** | Preserved |
| Provider output | DeepSeek 8,192; Nemotron 2,048 tokens | **2 — provider/config** | Preserved; not proven provider maxima |
| Patch/workspace | 40 files / 256,000 bytes | **1 — write integrity** | Preserved |
| Attachments | 25 MiB image / 200 MiB video | **2 — media/transport** | Preserved; tested |
| Test runner | bounded time/output/copy | **1/2 — isolation** | Preserved |
| Owner approvals, credentials, paths, reviewer/test/revision gates | existing | **1 — essential** | Preserved |

## What is intentionally not unlimited

- No unbounded prompt or plan loop. 100,000 characters is the storage/message limit; 250,000 is the conversation goal history bound; 24,000 bytes is the current provider/worker dispatch budget.
- The 24,000-byte dispatch budget remains because the provider/model input capacity for every configured model is not established by local evidence. A larger prompt is retained exactly but must be split at a plan boundary or supplied as an approved text brief.
- Plan execution remains bounded at 32 items per plan with automatic item continuation. Projects beyond that require a hierarchical/segmented plan.
- Stream, tool, test, patch and file bounds remain finite to avoid resource exhaustion and partial writes.

## Verification

- Focused prompt/draft tests: **43/43**, including multiline Markdown/Unicode, >40,000-character storage, >100,000 rejection, draft remount, failed submission retention and successful draft clearing.
- Full serial suite planned; result appended in the final report.
- No live provider call was made; provider-context behavior is a deterministic preflight check, not proof of a real provider response.
