# Strict exams round 2, real builds and who decides, December 29, 2026

Status: PARTIALLY VERIFIED. All automated tests pass and every real test build finished. The bike shop project of the owner has not been retried on this code.

## What went wrong in the real bike shop build

The build paused at the Tester. Two workers were out of usage, one of those messages was not recognised, and the weak backup worker was first in line and cannot test. When workers disagreed, nobody had the last word.

## Real builds

Real workers (DeepSeek, Codex, Claude) on separate test projects, never on the owner's own. Each finished app was then tried by hand or by script against its request.

| Build | Before the fixes | After the fixes | Checked against the request |
|---|---|---|---|
| Expenses for two | finished | not rerun | sums, split, edit, delete, CSV, restart: right |
| Bike shop | stuck | finished, 6 min | all rules right; the page did not show taken times (see below) |
| Sales charts from a CSV | stuck | finished, 7 min | 20,000 rows, filters, bad rows, broken files: right |
| File tidier | stuck | finished, 5 min | dry run, name clashes, undo, wrong path: right |
| Hot sauce shop | stuck | finished, 6 min | stock, discount, shipping, 15 buyers at once, restart: right. An unknown code is ignored, which the request does not cover |
| Maths quiz | stuck | finished, 13 min | full round, bonus, missed questions, best score: right |
| Library | stuck | finished after three Retries | 32 checks: sign-in, limits, copies, fees day by day up to $5, lockout for 15 minutes, restart: right |
| Follow-up change (bike shop) | not tried | finished, 4 min | taken times shown and freed after a cancel, exact service names, old rules kept |
| Bug fix (sales page) | not tried | finished, 8 min | only the reported fault changed |
| Stop twice, then Retry (plants) | not tried | finished | resumed both times; add, due today, Watered, reload: right |

## Faults found by the real builds, now fixed

1. **Exact problems from the Reviewer were thrown away.** Claude lists findings as objects. Only plain text was read, so the Reviewer was told it had named no problem and to approve if there was none. Every build that finished before this fix was affected.
2. A wrong check was sent to the Builder. It now goes to the Tester who wrote it, as does a test file that cannot load and a review that only asks for better tests. The app is not rebuilt. At most twice in a row, then the repair group meets.
3. The repair group could not see the owner's request or the failing check. It now gets both.
4. "Basic tune-up" was taken for a sign-in secret, so the Builder had to misspell it.
5. A refused file name was blanked out of the message, so nobody could tell which name to change.
6. A command that is not allowed ended the run. The Builder now gets the list of allowed commands and goes on.
7. A Builder that kept sending nothing was asked again and again. After three tries another worker takes over.
8. Ask said "Ollama is not running" when the computer was only busy. It now waits up to 20 seconds and says so.
9. The Builder was not told which files the owner changed by hand.
10. The repair group saw only the start of a long check. It now sees the lines around the one that failed.
11. In a project too big for one look, a worker ran out of reading turns, was asked again, and had to start over. Files it asked for before, and the failing test, now come first.
12. After a takeover that left no repair group, nobody asked the Tester about its own wrong check. The Tester now judges it, with the Builder's reason in front of it, at most twice.

## Who decides

1. The owner's words, newest first. 2. The confirmed plan. 3. The Reviewer's latest request. 4. Older checks and repair plans.

When the repair group disagrees, the Reviewer decides, else the Tester, never the worker whose own step failed. Strong workers change seats before the weak backup is asked to build or test. "The Reviewer must quote the owner or the plan" is a written rule; Dev Squad does not refuse a review without a quote, because that could block a real bug report.

## Strict exams

| Exam | Tests | First score | Now |
|---|---|---|---|
| Codex 2 | 120 | not recorded | 120 |
| DeepSeek 2 | 120 | not recorded | 120 |

Workers in these exams are simulations. Many first failures were mistakes in the tests; each went back to its writer with the reason. Two last lines (F032 and F071) were corrected by hand: one test read a file that its own setup never made, the other read a note that is cleared after approval. F029, F080 and D50 were real faults.

One older test (`the owner decides when the Builder insists the check is wrong`) was changed on purpose: the repair group now looks once before the owner is asked, so the Builder gets seven turns instead of six. A check for the two group meetings was added.

## Commands

- `npm test` from PowerShell: 1,832 tests, 1,832 passed, 0 failed, 0 skipped, 37 minutes
- `npm run exam -- codex2`, `npm run exam -- deepseek2`

## Cost

DeepSeek, estimated from recorded tokens: about $1.55 for all real builds since yesterday and about $0.50 for writing the exam. Codex and Claude ran on subscriptions.

## Limits

- Each app was built once after the fixes. That shows it can finish, not that it always will.
- The library paused three times on the way: once because Claude and Codex were out of usage, once on fault 11, once on fault 12. It was resumed on the fixed code each time, never started again from nothing after the last fixes. Its last review was done by the weak backup, because no strong worker was free.
- A test file that cannot load, and requests marked for the Tester, were proven by simulation only.
- One start of Dev Squad was refused with "Another backend process may still own this task database" although the old one had ended. It worked seconds later. The cause was not proven.
- The page buttons were not clicked for these builds; the same requests the page sends were used.
- Three tests fail when many files are run in one process. `npm test` runs each file alone.
