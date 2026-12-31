# Which model each AI uses (2026-12-31)

The Team tab shows the exact model under each AI, and says when a newer one of the same kind is out. A dot on the tab marks it.

- **Claude Code**: the model it reported in its last turn. Until a turn has run with this version, it says so. It also shows when a Claude Code update is ready.
- **Codex**: the first model in the list Codex saves for the account, which is the one it starts with.
- **DeepSeek and Nemotron**: the model set in Dev Squad. `deepseek-flash` points to DeepSeek's newest Flash, so the current version is shown beside it.

Newest models come from two public lists, read at most once a day or when "Check again" is pressed: `openrouter.ai/api/v1/models` and the npm page for Claude Code. No key, account or project detail is sent. If they cannot be reached, the last saved list is used and the page says so.

Dev Squad does not switch models or install updates by itself.

## Checks
- `node --test tests/model-watch.test.js tests/right-panel.test.js`
- Real lists read, and the page checked at 1250x760 and 390x800, in a separate copy with sample data.
- One real Claude Code "hello" in each output format: both reported `claude-opus-5-5`.

## Limits
Kinds are compared by name and number (Opus with Opus), so a new family is not flagged. Codex does not report its model per turn, so its line is the default, not proof from a run.

## Full test run
2,219 of 2,219 passed, in three parallel groups.
