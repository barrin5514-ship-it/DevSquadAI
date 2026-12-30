# Why the bike shop build kept stopping, and the third break-it round (29 December 2026)

Simulated runs are marked as simulated. "Real replay" means real Codex, Claude and Nemotron calls on a
disposable copy of the paused project, started with the same settings as `Dev Squad Free.cmd`.

## What stopped the owner's build

| # | Cause | Where | Now |
|---|---|---|---|
| 1 | Good tests were refused because "Basic tune-up" looked like a sign-in code | `studio-privacy.js` | Only text that decodes to a name and password counts |
| 2 | An AI that could not be reached froze the repair group although the other two agreed | `studio-repair-council.js`, `adapter.js` | A call that never left the PC is not "unknown"; one lost member does not stop the rest |
| 3 | A correct answer with one extra label was thrown away | `demo-workers.js`, `reply-text.js` | The label is dropped, the work is kept |
| 4 | A Tester that failed twice in two different ways crashed the takeover ("could not continue safely") | `project-studio.js` `redo` | The problem list changes only after the handover was checked |
| 5 | A second Tester agreed with the first Tester's tests and was refused | `studio-independence.js` | Allowed when neither of them built the work |
| 6 | After a lost answer the replacement was chosen and then not allowed to start | `studio-run-scope.js` | Allowed for workers that only send text |
| 7 | Retry was refused after the free reviewer lost its answer | `studio-recovery.js` | Allowed for the free worker only |
| 8 | The Free start file also blocks the free backup reviewer: it allows one free model, the backup is another | `BoloApps/free-router.cjs`, outside this repository | Not changed. Only proven on a copy |

Cause 8 matters most in Free mode. DeepSeek is blocked there on purpose, so without the backup only two
AIs are left, and three different ones are needed to build, test and review.

## Real replay of the stuck build

1. First run: the app bug was repaired and the tests passed, then the review stopped (cause 8).
2. Second run: found causes 3, 4 and 5.
3. Third run: repaired, 8 of 8 tests passed, the review stopped again (cause 8) and Retry was refused (cause 7).
4. With causes 7 and 8 corrected on the copy, Retry finished the review: `awaiting_owner`, 8 of 8 tests passed.
5. Clean replay from the paused state with the final code: one Retry, 215 seconds, `awaiting_owner`. DeepSeek was blocked,
   Claude built, Codex tested and the free Nemotron worker reviewed. All 12 tests in the finished folder pass.

The app bug itself was in `public/owner.js`: two bookings on the first date made two groups.

## Kept on purpose

A paid DeepSeek call that goes silent still pauses the build, and Retry stays refused after a lost paid
answer, because it could be charged twice. Existing tests state this. Rebuild is the way on.

## Third break-it round (simulated workers, real app code)

The files live in `tests/strict/` as `codex3-*` and `deepseek3-*` and run with every `npm test`.

| Set | Tests | First run | Now |
|---|---|---|---|
| Codex, 60 new tests | 60 | 53 passed | 60 passed |
| DeepSeek, 60 new tests | 59 kept | many failed, mostly wrong expectations of its own | 59 passed |
| Codex checking this change | 30 | 15 passed | 30 passed |

DeepSeek also reviewed the change in four parts. It listed 20-odd concerns. Three were real and are fixed: a withdrawal
written in an extra field, a long key packed as a Basic code, and the order in which codes are hidden. The rest did
not hold when traced in the code.

One DeepSeek test was left out: it only checked what its own simulated group member said.
Its other wrong expectations were corrected against how the app is meant to work. For example, it expected a
finish with two of the three needed AIs down for good. The corrected test expects a clear stop and a working way on.

### Real faults found and fixed

- A right answer with a sentence, a heading, another kind of fence or a missing last bracket was refused, for
  Codex, Claude and the free worker. All of them are now read by one reader, `src/services/reply-text.js`.
- An answer with a very long summary was thrown away. The summary is now shortened.
- A Builder that listed the same file twice was asked again and again although another AI was free
  (`project-studio.js` `apply`). It now counts as a bad answer and the step moves on.
- An approval that was cut off, contradicted or taken back in the same answer could count as an approval. It is
  now refused and asked for again. Part of this weakness was older than this change.
- Very short sign-in codes, odd capitals and a code on the line after the word "Basic" were not hidden. Now they are.
- "Basic MarketingTraining" was taken for a sign-in code. Now it is not.
- After tests were handed from one Tester to the next, only the last one was on record. Now the first author stays on record.

## New real builds and the team picker

Real Codex, Claude, DeepSeek and Nemotron, in separate copies. "Free" is the start that blocks DeepSeek.
The Free start was tested with a changed copy of its router that also allows the free reviewer's model.

| Build | Start | Result |
|---|---|---|
| Hot sauce shop | Free | Finished without Retry in 858 s; its 12 tests pass |
| Sales charts | Free | Review cut off, first Retry refused; after the fixes one Retry finished it in 12 s |
| Church library | Normal | Stopped as STUCK; one Retry with the new code changed the Tester and finished it in 524 s; its 11 tests pass |
| Quiz game | Normal | Stopped as STUCK over proof only a person can give; one Retry with the new rule finished it in 42 s; its 28 tests pass |

The shop, and the first runs of the other three, used the code from before the four fixes below. No build has yet run
from start to finish on the final code.

These builds showed four more faults, all fixed:

- **Retry of a review could never work above 24 KB of project files**, for any Reviewer. The review-only run lost the
  larger reading allowance of the first run. It keeps it now, and reading a file first no longer uses up its one call.
- **The free reviewer was cut off after 60 seconds.** It gets 150 now, and one second try after a lost answer.
- **The same worker was asked again and again.** After two repairs that did not help, another AI takes over that job,
  once per Send or Retry, and gets one full repair: the Tester when it was correcting its own checks, otherwise the Builder. The free helper is
  never given that job, nobody reviews their own work, and with no one free the same team goes on.
- **A Reviewer asked for a real laptop restart.** The rulebook now rules out proof that only a person can give.

`src/services/team-picker.js` picks who builds, tests and reviews. It is a scorecard, not a trained model: kind of job,
difficulty, what each AI is good at (opinions to start from), the first test run after each save on this computer, and
recent outages. The owner's own choice always wins. The plan page shows the pick and the reason, and the Build page has
"Let Dev Squad pick". Checked in the running page with fake keys: small job, hard job, own choice kept, pick restored.

Limits: it reads the plan by key words, so it can misjudge a job. Building in parallel is not part of this.

### Full test run

The first full run on this code had 2,052 passes and 9 failures. Six were faults of this change and were fixed: the new
worker got too many turns, and the Reviewer had more rules than the limit. One timed-out test was part of the first.
Three tests expected the old behavior and now expect the new one exactly: a free reviewer is asked twice, the first
author of handed-on tests stays on record, and a DeepSeek 5xx answer is a known failure (its reserved cost is still kept).

The second full run, after those fixes: 2061 passes, 0 failures.
