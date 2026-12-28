# Break-it fixes and the sign-out sheet (December 27, 2026)

Status: PARTIALLY VERIFIED. The new code passed automated tests and SIMULATED
worker runs. No real AI build has run on it yet. Final acceptance is the owner's.

## Break-it findings

Codex wrote 27 tests in a separate copy. 10 failed, and all 10 were real problems.

| Problem | Now |
|---|---|
| A failed save could empty an existing file | New text goes to a hidden temporary file, then replaces the real one |
| A step could be left half saved | The whole step is undone, with a plain message; Retry works |
| The Builder could weaken a failing check | A check-only change is not saved. If the Builder insists, the owner decides |
| One browser tab could erase another tab's newer draft | A tab only clears the draft it stored |
| The blueprint check missed 4 kinds of broken link between files | Found |
| The blueprint check rejected 2 kinds of correct code | Accepted |

When a check and app code change together after a failure, the work is saved and
the Tester and Reviewer are shown which checks changed. Detection looks for
removed or altered `assert`/`expect` lines and added skips. It can miss a check
weakened in another way, such as changed test data.

## Sign-out sheet

One AI tool per project folder. The entry is `.devsquad-sign-out/` in the folder.
Git ignores it.

    node scripts/sign-out.js take --folder . --who "Codex" --task "what it will do"
    node scripts/sign-out.js check --folder .
    node scripts/sign-out.js done --folder . --id <ticket>

- Dev Squad signs a project folder out while it works and back in when it stops.
- It will not start in a folder another tool has, and says which tool that is.
- The conversation screen shows the entry, with a confirmed Clear sign-out button.
- Entries never expire. Only the owner clears one left behind.

Limits: it only stops tools that check it. `AGENTS.md` here tells tools to do so;
other projects have no such rule yet. It covers the exact folder, not its parents.

## Checks run

- New tests: files 3, wiring 8, screen 3, engine 17, sign-out 8. All pass.
- Full suite: 1,053 tests, 1,051 pass, 2 fail. The same two failed before this work:
  "displayed team proposal requires no second consent control..." and
  "real Windows MXC executes npm test with installed dependencies...".
- The sign-out notice's styling changed after that run; the screen tests were rerun.
- Blueprint check over 119 projects: only known broken builds and a stray root file
  (`studio-run-scope.js`) were flagged.
- SIMULATED screen: the notice was first hidden in a closed menu. Fixed and rechecked.
- SIMULATED fault scoreboard, 274 cases: 150 finished, 101 needed Retry, 21 needed
  Rebuild, 2 left the folder locked, 0 broke a rule. Same totals as before.
- Server restarted on port 3000 after a verified backup; the page loads with no failed requests.

## Live bike shop build

A Retry started from the Dev Squad screen finished this build on December 27, on the
version before these fixes. It reached awaiting owner after 7 recorded repairs, with
independent tests passed and review approved. A copy was then used in a browser with
made-up details: request a repair, refuse a wrong password, sign in, mark contacted,
reload, sign out. All worked. The app needs REYNAS_STAFF_USERNAME and
REYNAS_STAFF_PASSWORD set before staff can sign in.
