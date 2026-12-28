# Character swap and attached files on the Ask page

Status: PARTIALLY VERIFIED. The checks below passed; the limits of those checks are listed with them. Owner acceptance is still open.

## Character swap
- In the editor, paint over a person and choose a character from the strip. Three versions are made on this computer.
- `src/services/pictures.js` uses the already installed IPAdapter add-on: one model for the outfit, one for the face. Only that add-on is switched on, and only when its files exist.
- Characters can be selected from Ask pictures stored in the pictures folder. When a selected Ask-made picture has a recorded prompt, that prompt is included with the edit prompt.
- The new character looks similar, not identical.

## Picture edits
- Picture edits are not filtered by an edit-specific nude word list or a nude-content negative prompt.

## Attached files
- `src/dashboard/attachments.js`: choose, drop or paste pictures, videos, sound and text files, or choose or drop a folder. Everything is read in the page and kept in this browser, and goes only to the local model.
- A video becomes six still pictures plus the words heard in its first three minutes. A picture is shrunk to 1024 pixels.
- From a folder, files are listed without a 200-file folder limit. Every hidden file/folder (names starting with `.`), plus `node_modules`, `dist`, `build`, `coverage` and `__pycache__`, is skipped and never read or sent. Text files are read and up to 4 folder pictures are included.
- A web search never gets the contents of attached files. A follow-up search can still contain words from the chat itself.
- Deleting a chat also deletes its attached files.

## Checks
- `tests/ask-files.test.js` and `tests/ask-pictures.test.js`. The picture engine and model replies in these tests are SIMULATIONS. The new behavior was watched failing first.
- Real page, real engine and real local model checks remain separate and are not claimed unless run.
- Real page and real local model: an MP4 with speech (both people described, words quoted correctly, about 40 seconds); a folder, a pasted picture and an unreadable PDF; a follow-up question after a reload; phone width; deleting a chat removed its files.
- Limits of those checks: the folder and the pasted picture were handed to the page by a script, not through the Windows folder window or a real Ctrl+V. Dropping files, sound-only files and pasting a video were not tried.

- `npm test`: 1239 tests pass, none fail.

## Limits
- PDF, Word and Excel files can not be read yet.
- The model has room for roughly 12 pages of text at once with my-ai-fast. Longer files are cut, and the reply says so.
- It sees six moments of a video, so quick events can be missed.
