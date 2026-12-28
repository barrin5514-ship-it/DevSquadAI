> Current policy (2026-11-02): Big Three roles rotate per job. Default: DeepSeek Builder, Codex Tester, Claude Code Reviewer. Builders cannot review their own step. Other providers are parked; older assignments below are historical. See docs/BIG_THREE_PLAN.md.

# Dev Squad AI — Interactive Mission Control

A local development workspace with an interactive browser dashboard, interchangeable AI providers, reviewed code drafts, and learning memory. Open http://127.0.0.1:3000/team to create projects, manage plans and assignments, authorize requests, and record reviews. Generated code is never automatically executed.

## Install and run

Requires Node.js 24 or newer (the built-in SQLite module avoids another database dependency).

1. Open a terminal in this folder.
2. Run `npm install`.
3. Copy `.env.example` to `.env` and adjust the storage locations if needed.
4. Run `npm start`.
5. Open http://127.0.0.1:3000/team. See [Dashboard guide](DASHBOARD_GUIDE.md). Health remains available at http://127.0.0.1:3000/api/health.

The default server listens only on your own computer. This checkpoint has no authentication or multi-user authorization. Do not expose it to a network; network deployment requires authentication and access controls. Use one backend process per database. Request bodies are limited to 32 KB.

If your managed Windows machine uses a system certificate authority, Node may need `NODE_OPTIONS=--use-system-ca` for npm. Do not disable certificate verification.

## Ask: local chat

Open http://127.0.0.1:3000/ask, or choose Ask in the sidebar, for plain questions. It uses the Ollama models `my-ai-fast` or `my-ai` on this computer, so it is free and works offline. Ollama must be running. Ask has no tools and no access to projects or files, never calls a paid provider, and never starts a Studio worker. Chats are saved in the browser, not in the Dev Squad database. Use the Workspace (Build) for project work.

Tick **Search the web** (off by default) to answer from live pages, with links. Ask for pictures or videos and they are shown too; videos open on YouTube. Dev Squad sends the search words to the free Exa and Parallel services, without an account or key. A follow-up question may include names from the chat. Pictures load from their own websites. If no search works, Ask says so instead of guessing. For a higher limit, put a free Exa key in `.env` as `EXA_API_KEY` and restart. It is sent only to Exa.

## Configuration

Required: `DATABASE_PATH`, `WORKSPACE_DIR`, `BACKUP_DIR`. Relative paths resolve from the terminal's current directory. Database and backups must be outside the workspace, and the database must be outside the backup folder. An external drive can be configured later by using an absolute workspace path; no particular drive is assumed. Startup fails safely if storage cannot be opened.

Optional: `PORT` (3000), `HOST` (127.0.0.1), `REQUEST_TIMEOUT_MS` (30000), `TOKEN_LIMIT` (4096), `LOG_LEVEL` (info, error, silent), `AI_PROVIDER` and `AI_MODEL` (none), and `AI_API_KEY_ENV` (the name of a future key variable, not its value). Legacy AI_PROVIDER, AI_MODEL and AI_API_KEY_ENV remain compatible configuration fields; Checkpoint 2 uses per-provider settings in PROVIDER_SETUP.md. Request timeout also bounds provider calls. Logs contain fixed operational messages, never request bodies, credentials, or stack traces. Fatal CLI failures still print a safe error even in silent mode.

Never put secrets in project descriptions, context, provider metadata, or prompts. Keys belong only in environment variables; `.env` and local databases are ignored by Git.

## API

Successful responses use `{"data": ...}`. Errors use `{"error":{"message":"..."}}`. Creation returns 201, bad input 400, missing resources 404, and unexpected failures 500 with a generic message.

Trusted local clients must send the current `X-Dashboard-Token` on legacy project, AI, and team API requests. Fetch it from `GET /api/console/session` over loopback and fetch it again after a backend restart. Keep the token in memory. `GET /api/health` remains available for health checks. This is a local access boundary for a single-owner app.

| Method | Path | Purpose/body |
|---|---|---|
| GET | /api/health | Check database connectivity |
| GET | /api/projects | List projects |
| POST | /api/projects | Create with `name`, optional `description` |
| GET | /api/projects/:id | Read project |
| PATCH | /api/projects/:id | Update `name`, `description`, `status` |
| GET | /api/projects/:id/tasks | Read task history |
| POST | /api/projects/:id/tasks | Create with `description`, optional `assigned_agent` |
| GET | /api/tasks/:id | Read task |
| GET | /api/agents | Safe agent registry |
| GET | /api/providers | Safe provider registry, initially empty |

Project statuses: active, paused, completed, archived. Task creation always produces pending work. Unknown fields are rejected. Project names are limited to 200 characters; other text fields to 10,000. Coding submissions use the generation endpoint below. No background execution or automatic resumption exists.

Example in PowerShell:

```powershell
$base = 'http://127.0.0.1:3000'
$headers = @{ 'X-Dashboard-Token' = (Invoke-RestMethod "$base/api/console/session").data.token }
Invoke-RestMethod "$base/api/projects" -Headers $headers -Method Post -ContentType 'application/json' -Body '{"name":"My first project"}'
```

## Persistence and workspace

SQLite is stored on disk and reused on restart. Context, decisions, file tracking, and execution history are available through internal model/service methods; they are not extra REST endpoints in this checkpoint. Running tasks and executions become `requires_review` at startup. Pending tasks remain pending. Nothing runs automatically.

Each project gets a UUID directory. The database stores that relative folder name and relative file names. `ProjectService.writeFile` checks paths, records file locations, and refuses to overwrite unless its caller explicitly passes `{approveOverwrite:true}`. Future callers must obtain human approval before setting that flag. Symlinks/junctions and traversal are rejected. Workspace files must be writable only by trusted local users: checks cannot prevent a hostile local process from replacing directories during a write. Generated code is never executed.

## Tests

Run `npm test`. Tests use temporary directories and isolated databases, including restore tests. No production database is opened by tests.

## Larger projects in Studio

On an ordinary team Send, the Builder, Tester, and Reviewer get a compact project map and starter excerpts. Each role can request up to two follow-up turns, with up to three searches or reads per turn. Searches cover project paths and supported text. They return a cursor when more results may be available. Reads are tied to the saved stage revision and exclude private files, credential text, junctions, and hard links. Each provider packet still has a 24,000-byte limit. Older one-call approvals keep their original limits.

To run an existing Node project's suite, open **Projects → Options for your project → Edit project**, choose **npm test** under **Test command**, and save. Studio binds the saved choice and the package's test script at Send. The Windows runner copies source and already-installed dependencies into its isolated workspace, runs `npm test` offline, then runs the Tester’s independent Node checks. The run reaches owner review only with fresh passing evidence for that revision. The Tests panel shows the saved command result and the independent checks.

Install required dependencies yourself in the selected project before starting. The runner supports the root package's `npm test` with regular files in `node_modules`. It skips pretest/posttest hooks and does not install packages. Linked dependencies, suites that need network services, and suites that change the isolated inputs can be blocked. The copy limits are 20 MB of source and 160 MB of installed dependencies.

### Automatic development method

An ordinary Send records the selected method and why. A reported defect takes the **Systematic debugging** route. A substantial build spanning several areas takes the **BMAD-style** route. Small changes and clear tasks without a strong signal use **Lightweight build-and-test**. For mixed requests, an explicitly named primary goal takes priority, followed by the first stated goal when none is named. A message such as “Fix it” without earlier details or a reference asks what should change and dispatches no worker. Retries, fallback and correction turns retain the method. A new task after review gets a new selection.

BMAD-style covers requirements, acceptance criteria, implementation steps and their handoff to Tester and Reviewer. Studio provides those steps directly. The debugging route records the Builder's reproduction steps and provisional cause. When feasible, Studio runs the Tester's named independent regression against an isolated copy with the Builder's saved pre-fix files restored. It compares that result with the tests of the saved fix. A blocked or inconclusive comparison stays provisional in the review evidence. Lightweight work uses the usual Builder, Tester and Reviewer turns without a planning stage. All three routes still require fresh independent test evidence and final owner acceptance.

### Local handoffs and verification

Studio saves handoffs in the local database. A restart can continue an unchanged handoff when the saved execution and Send permission show the next role was never dispatched. An ambiguous dispatch or earlier external delivery pauses for inspection and a safe local retry. The old Zapier callback is retired for Studio.

New runs ask the Builder for a named main-workflow smoke check and ask the independent Tester to check a failure case. All new method-routed runs require the named main-workflow and failure checks to pass. For boundary work, the Tester also runs a distinct access-denial check using disposable data. The Reviewer receives the recorded test output and revision evidence. A missing required check blocks owner acceptance even if the Reviewer approves. The owner-configured project suite still runs under the existing test isolation.

## Backup and restore

Run `npm run backup` after configuring `.env`. It opens the existing database and uses SQLite's online backup API, then checks integrity and foreign keys. Timestamp plus UUID names preserve older backups. Failure does not delete data. No automatic retention deletion is implemented.

To restore:

1. Stop the backend. Preserve its current database and any `-wal`/`-shm` files together; do not replace an active database.
2. Choose a verified backup and copy it into a **new empty directory** under a new database filename. Never overwrite an existing database.
3. Set `DATABASE_PATH` in `.env` to this restored copy. Leave `WORKSPACE_DIR` pointing to the corresponding project files.
4. Start the backend, verify health, project and task records, and context. Running work in the snapshot will require review.
5. Retain the original data until you have confirmed the restore.

Database backups do not include generated workspace files. Back those up separately while writes are stopped. Restoration tests demonstrate the same fresh-destination approach using temporary data.

See ARCHITECTURE.md, DATABASE_SCHEMA.md and ORCHESTRATOR_ARCHITECTURE.md for developer details.


## Checkpoint 2 API

See PROVIDER_SETUP.md before making real calls. Existing routes remain available. New routes use the same data/error envelope. Static-output validation failures can trigger bounded fallback; all-provider failure returns 503 with the recorded task ID. No paid provider is automatically used.

| Method | Path | Body or purpose |
|---|---|---|
| GET | /api/providers/availability | Five adapter configuration/cooldown states |
| GET | /api/models | Configured candidate models; not a claim of live verification |
| POST | /api/providers/:id/check | `{}`; check configured model catalog connectivity |
| GET | /api/positions | Five positions and permissions |
| POST | /api/agents/:id/models | providerId, model; add a configured model assignment |
| POST | /api/projects/:id/generate | request; optional category, mode, complexity, agentId, taskId |
| GET | /api/drafts/:id | Retrieve a draft and static checks |
| GET | /api/tasks/:id/drafts | All candidate/revision drafts for a task |
| GET | /api/usage | Optional provider, agent, project, task query filters |
| GET | /api/performance | Recent agent/provider/model/category statistics |
| POST | /api/mistakes | Record a mistake; see LEARNING_MEMORY.md |
| GET | /api/projects/:id/mistakes | Recent mistake history |
| POST | /api/mistakes/:id/corrections | Record correction and manual verification evidence |
| POST | /api/lessons | correctionId, summary, category |
| POST | /api/lessons/:id/approve | approvedBy; enforces verification prerequisite |
| GET | /api/projects/:id/lessons | category query; only verified approved lessons |
| POST | /api/tasks/:id/tests | draftId, passed (boolean), evidence, recordedBy |
| POST | /api/tasks/:id/reviews | draftId, reviewerIdentity, status, findings; requiredCorrections for rejection |
| GET | /api/tasks/:id/reviews | Workflow state, hierarchy and actual review records |
| POST | /api/tasks/:id/approve | draftId, approvedBy; requires tests and senior approval |

Example after configuring a verified free provider:

```powershell
$project = Invoke-RestMethod "$base/api/projects" -Headers $headers -Method Post -ContentType 'application/json' -Body '{"name":"Calculator demo"}'
Invoke-RestMethod "$base/api/projects/$($project.data.id)/generate" -Headers $headers -Method Post -ContentType 'application/json' -Body '{"request":"Create a JavaScript calculator function","mode":"standard"}'
```

Generation initially supports JavaScript plus JSON/Markdown/text supporting files. Successful syntax checks do not prove behavior. Behavioral tests must be performed separately in an appropriate controlled environment and their real evidence recorded; this application does not execute the draft. No task becomes complete without a senior review and user approval. Manual review identities/evidence are trusted operator attestations, not authenticated claims.

The API is for trusted local clients only and has no user authentication. Browser-origin mutations are rejected, but that is not network authentication. Leave HOST at 127.0.0.1 and do not expose this server. Keys stay in environment configuration, are not put into prompts or persisted, and provider errors are sanitized.

**Provider status:** adapters are mock-tested. Prior live Groq and OpenRouter benchmark evidence is recorded in PROMPT_LOG.md and FREE_MODEL_BENCHMARK.md; it is not a claim of present uptime. Gemini remains excluded from team routing. No live provider requests were made to test the interactive dashboard.

## Team orchestration foundation

The interactive dashboard is at `/team` after starting the backend. See [Dashboard guide](DASHBOARD_GUIDE.md) for browser controls and manual boundaries. See [ORCHESTRATOR_ARCHITECTURE.md](ORCHESTRATOR_ARCHITECTURE.md) for action endpoints, [AGENT_ROLES.md](AGENT_ROLES.md) for the owner/Claude/Codex hierarchy, and [SENIOR_REVIEW_WORKFLOW.md](SENIOR_REVIEW_WORKFLOW.md) for manual evidence handoffs.

The workflow keeps live calls off by default (`TEAM_LIVE_ENABLED=false`). The owner can explicitly enable free-request controls for the current session in Settings, then separately authorize each request. This does not change `.env`, provider free confirmations, or billing. Plans, independent review receipts and owner acceptance are explicit; generated drafts are never automatically applied, tested on the host, deployed or pushed.

Browser writes use the dedicated same-origin `/api/console` boundary with a per-process capability. Legacy API browser-mutation restrictions remain unchanged. This is a trusted localhost application, not a multi-user authenticated service. Run `npm test -- --test-concurrency=1` for the complete mocked suite.


## Multi-model recovery update

Durable hashed checkpoints, explicit free-provider fallback consent, category-based smart assignment and owner-authorized resume are available in the existing /team dashboard. Cerebras trial models and optional prepaid DeepSeek remain disabled; Claude/Codex reviews remain manual. See ORCHESTRATOR_ARCHITECTURE.md, DASHBOARD_GUIDE.md and PROVIDER_SETUP.md for scope, configuration, budgets and current verification limits. Linux/WSL2 automatic review is retired from the active roadmap; historical investigations are preserved.


## Current AI team

Developers: Groq (primary), Poolside Laguna (development/testing), MiniMax (development/debugging). DeepSeek is the Senior Developer and sole lead independent reviewer. Paid usage stays disabled until configured and individually authorized; a paused review is never reported as approval. Claude/Codex manual integrations are retired from the active application and preserved only in audit history. See SENIOR_REVIEW_WORKFLOW.md for the new flow and its self-review/billing limits.

For a static project, open **Live preview** and click **Open in Preview**. Dev Squad uses the optional project-relative `devSquad.previewEntry` setting in `package.json`, then falls back to `index.html` or the sole eligible HTML file. If several eligible files remain, choose one in the preview panel. Use **Authorize application server** for an already-running local app.

Normal Studio Send requests up to 32,768 output tokens for DeepSeek. This is a per-response request value, not a job or spending cap. Explicit bounded approvals and council calls retain their own terms. DeepSeek documents max_tokens as a per-response upper bound and reports length when the response is cut off. See https://api-docs.deepseek.com/api/create-chat-completion/ and https://api-docs.deepseek.com/api/list-models/.

On confirmed truncation, Studio discards the unfinished response and makes one smaller continuation attempt per role, provider and unchanged checkpoint. It uses the original requirements and method. A second cutoff at that checkpoint follows the existing fallback policy. A response with unknown completion or usage is not replayed. Workspace claims, role independence, fresh tests, final owner review, provider limits and bounded input, capture and execution time remain in force.
