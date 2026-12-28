# Strict checklist testing · December 28, 2026

All AI workers here are **SIMULATED**. The real engine, database, project files,
reply readers and routes run; replies, the network and app test results are scripted.
This is not evidence about real AI quality.

## Why the tip calculator got stuck

1. The Builder sent complete files without a summary. The whole reply was thrown away.
2. The Tester named the exact bug (a lost minus sign). The repair group was not given
   the Tester's report or the failing values, so it guessed and disagreed.
3. Disagreement paused the build. The message promised a "normal correction path",
   but that path had never been built.
4. After Retry the Tester kept its own tests and sent no files. That was refused.

Underlying cause: pausing was the default, and older tests graded "stopped safely" as
a pass. The simulator's app tests always passed and its repair group always agreed,
so these paths were never exercised.

## The rule now

If the AI workers eventually behave, the build must finish without the owner.
A stop is right in only two cases: a connection lost mid-answer (never resent blindly),
or a repeating problem (more than 3 repairs of one problem, or 8 repairs without the group agreeing).
Such a stop must say why, keep all work, and finish after one press.

## Lists

Run all: `npm run checklist` (about 6 minutes, no network, no cost).

| List | What | Written by | First score | Final |
|---|---|---|---:|---:|
| 1 | Builds that go wrong | DeepSeek 90, Claude 10 | 42 | 100 |
| 2 | New build problems | DeepSeek, topped up by Claude | 98 | 100 |
| 3 | Every other section | Codex, ten sets of 10 | 66 | 100 |

List 1 grading was corrected once. Fifteen recipes contained a lost connection or one
check failing more than three times, where stopping is right. They must now stop with
the reason **and** finish after one press. The 42 was scored before that correction,
and with a simulator that gave every failure the same cause label (also corrected).

Codex's findings: docs/BREAK_IT_R1_CODEX.md (12) and docs/BREAK_IT_R2_CODEX.md (22). All 34 are fixed.
Regression tests for the build fixes: tests/keeps-going.test.js.

## Behavior changed on purpose

Seven tests in tests/studio-repair-council.test.js expected a pause when the repair group
disagreed or did not answer. They now expect the build to continue from the recorded findings.
Unknown outcomes still never start a repair or a repeat call.

## Limits

- No real AI build was run. Only the owner's Send starts one.
- Real browser layout, real providers and real app test runs are not part of the lists.
- A lost connection still needs one press by the owner.
- `project-studio.js` still holds most of the engine in one file, which makes side effects likelier.

## Results on the final code

- `npm test`: 1,202 tests, 1,202 passed, 0 skipped (Windows, serial). The two long-standing failures are fixed:
  the Send note could break when a field was missing, and a sandbox test accepted only one of the two ways
  Windows blocks a connection. It now also proves that no connection arrived.
- `npm run checklist`: 300 of 300.
- Live app restarted on port 3000. Workspace page and data loaded; no run was started.
- Status: PARTIALLY VERIFIED. A real AI build still has to be sent by the owner.
