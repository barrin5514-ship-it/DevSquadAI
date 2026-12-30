# Update notice and restart button (2026-12-30)

Status: VERIFIED in separate copies on the owner's Windows 11 laptop. Owner acceptance is open.

**Problem:** Dev Squad reads its code only when it starts, so fixes on disk did nothing until a restart, and nothing on screen said so.

**Change:** The page shows "Newest version" or "Older version". When the code on disk is newer, a strip under the top bar offers "Restart to update". `scripts/start.js` starts Dev Squad again when it exits with code 75; `npm start` uses it.

A restart is refused while a build or an Ask reply is running, while the folder is signed out, or when the new code does not load. Started without `scripts/start.js`, the page says to close and reopen Dev Squad instead.

**Checks**
- `node --test tests/update-check.test.js`: 7 of 7, including a real copy that restarts into changed code and refuses broken code.
- Browser, separate copy: the notice appeared, the button restarted it, the page reloaded and showed "Newest version". The notice first covered the message box, so it moved under the top bar.
- Both desktop start files, copied to other ports: started, restarted and stopped correctly.
- Full suite in three parallel groups: 2,181 tests, 2,180 passed. The one failure (`studio-worker-recovery`, process shutdown timing) passed twice when run alone (16 of 16).

**Limit:** the notice is on the Build page only, not on the Ask page.
