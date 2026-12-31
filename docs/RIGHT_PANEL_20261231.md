# Right panel with five tabs (2026-12-31)

The panel beside the chat shows one thing at a time: Preview, Changes, Files, Team, Activity.

- **Preview** fills the panel. It has refresh, a page switcher, open in a new tab, and settings underneath.
- **Changes** lists each file the latest request changed, with added and removed lines. Retrying the same request continues the same list. Private or very large files are named but not shown.
- **Files** shows the project's files, and one open file at a time.
- **Team** shows who builds, tests and reviews, and where each stands in the saved run. Settings and other chats sit below.
- **Activity** shows live work, output, and ways to restart stopped work.

Stop buttons for other running chats stay above the tabs. The panel can be dragged from 300 to 1000 pixels wide and always leaves the chat 380 pixels. The chosen tab and width are remembered. Older links into the panel open the matching tab.

## New server reads
- `GET /api/console/studio/chats/:id/changes`: files changed by the latest request.
- Preview status adds `pages`. The frame and external links accept `page`, only from that list.

## Checks
- `node --test tests/right-panel.test.js tests/preview-app.test.js`
- Real browser at 1500x900, 1250x760, 800x900 and 390x800, in a separate copy with a seeded sample project: every tab, page switching, dragging, and keyboard keys.
- Faults found and fixed this way: the reader's place was lost on redraw, paused work showed "Ready", and line counts were too high for edits far apart in a long file.

## Limits
The browser check used saved sample data. No paid worker ran, so a live build has not been watched in the new panel yet.

## Full test run
2,209 of 2,209 passed, in three parallel groups.
