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

## The bike shop again, 30 December

**Why every Retry stopped:** the app still running was the version from before these fixes. Two AIs named the same bug
and the same fix (`owner.js`: the first date has index 0, which was read as "missing"), but the third could not answer,
so that version paused without repairing.

Real AIs, copies of the project as it stood:

| Start | Code | Result after one Retry |
|---|---|---|
| Normal | commit 4cbfe21 | Ready for the owner in 157 s; its 12 tests pass |
| Free | commit 4cbfe21 | Repaired, 12 tests pass, then paused: the free Reviewer left its decision empty twice |
| Free, same copy | with the first fix below | Ready for the owner in 12 s |

Three more faults, found by those runs and by 40 new strict tests from Codex (`tests/strict/codex4-*`, simulated
workers; 37 passed at first, 40 now):

- The free Reviewer took old chat lines ("only the plan, no code") as its orders and left its decision empty. The shared
  rules now say those lines are done with, and a second ask only accepts a form that contains a decision.
  Tried live with the free model: 2 of 2 usable, against 0 of 1 with the old form.
- Group rounds from before a Retry still counted, so after eight of them every Retry would have stopped at once.
  Only rounds since the last Retry count now.
- When the Reviewer could not answer, two matching diagnoses were repaired but recorded as "did not agree".

DeepSeek reviewed the repair group, Retry and the Reviewer change. Its concerns did not hold when traced in the code.

A full run with these fixes had 2,100 passes and 2 failures. Both came from the third fix going too far: it also counted
a garbled reply, or a Reviewer that answered without a plan, as agreement. It now only covers a failing test or review
where the Reviewer sent no usable vote.

A church library built from scratch on this code was sent back by the Reviewer four times, and three of those only asked for
stricter tests. The Reviewer is now told to list everything at once, and not to send work back over a test
that passes but could be stricter.

That library build then stopped for another reason. Claude ran out of time, Codex took over, and it needed to read three
test files of about 9 KB. Dev Squad gave out 5,000 characters of each per turn and allowed two turns, so the step was
refused twice and paused. A turn now gives 30,000 bytes instead of 20,000, short files leave their room to long ones,
and there are three turns per step.

With more room to read, that library went on to "ready for the owner", but the result was wrong. Codex reported BLOCKED
and changed nothing, and another Reviewer approved the same files that the first Reviewer had sent back. The pause had
replaced the problem list, so Retry told the Builder only about the reading limit. Two corrections: Retry now repeats the
Reviewer's open request to the Builder, and a Builder that changes nothing while such a request is open is asked once
more. If it still changes nothing, the Reviewer decides, with its request in view.

## The bike shop from an empty folder, 30 December

With real workers and the normal start it reached "ready for the owner" in 430 seconds without a Retry; its own 14 tests
passed. Reading the finished files showed a fault that no test or Reviewer stopped: the database location was the text
"[path removed]". The repair plan had said ../data/bookings.sqlite, Dev Squad's cleaning blanked it, and the Builder copied
the blank. Repair plans now keep the project's own relative paths, and a file that newly contains one of Dev Squad's
blanks is sent back once with the reason. Folders on the laptop are still hidden.

## Why the library kept asking for files

The third reading turn did not help: the library is about 98 KB, a packet could hold 128 KB, and only 48 KB of files came
with the first message. Each read made the packet too big, so files already shown were dropped and the worker asked for
those. The first message now holds up to 96 KB of files and a packet up to 240 KB, enough for all allowed reads together.
The instructions told workers to ask again so that Dev Squad would pause; they now say to finish at zero turns left. A
command sent as one phrase, such as "npm test", was refused although it was on the list; it is now read correctly.

## Second bike shop from an empty folder, all fixes above

Real workers, normal start: ready for the owner in 413 seconds without a Retry, 27 of 27 tests in its own suite. Used in
the browser: a booking saved with the server's price, the same slot refused (409), Sunday and 9:30 refused (400), and the
owner page listed it. The library replay no longer got a false approval: the Reviewer asked for the change again. It then
stopped because Claude reached the five-minute limit on a large rewrite. A step may now take ten minutes; a worker that
is silent for three is still stopped. Workers also could not start npm on Windows (spawn npm ENOENT) and gave up. They
are now told to carry on, because Dev Squad runs the tests itself. Starting npm for them was left off on purpose: it
would run worker-written code outside the isolated test copy. That is the owner's decision.

## Where this stands, 30 December

- Full suite (npm test, serial): tests 2174, pass 2174, fail 0.
- Bike shop from an empty folder: finished without a Retry in both runs. Those builds ran before the last two changes
  (ten-minute limit, clearer reply when a command cannot run).
- Church library: NOT finished. Claude was still writing when ten minutes ran out, and Codex was out of credits. The
  whole sign-in rewrite is asked for in one answer. Proposed, not built: treat a timeout while output is still arriving
  like a reply that was too long, and ask for one part at a time.
- Status: PARTIALLY VERIFIED. Nothing here is committed.
