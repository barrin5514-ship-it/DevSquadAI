# Character swap and attached files on the Ask page

Status: PARTIALLY VERIFIED. The checks below passed; the limits of those checks are listed with them. Owner acceptance is still open.

## Character swap
- In the editor, paint over a person and choose a character from the strip. Three versions are made on this computer.
- `src/services/pictures.js` uses the already installed IPAdapter add-on: one model for the outfit, one for the face. Only that add-on is switched on, and only when its files exist.
- The character must be a picture Ask made from a description. The engine writes how it made each picture into the file, and `madeFrom` reads that. Uploads and edited pictures are refused, because they may show a real person. Anyone who can change files on this computer could get around this.
- The new character looks similar, not identical.

## The block on nude edits
- Commit 9e04ff1 says such edits are refused, but the block had been taken out of the code before that commit. It is now back, with its test.
- `NUDE_EDIT` is the word list, `acceptEdit` refuses (also for a character whose own description matches), and `editRecipe` steers every edit away from nudity. Making new pictures has no word check.
- It is a simple English word check. It can miss wordings and can refuse a harmless one.

## Attached files
- `src/dashboard/attachments.js`: choose, drop or paste pictures, videos, sound and text files, or choose or drop a folder. Everything is read in the page and kept in this browser, and goes only to the local model.
- A video becomes six still pictures plus the words heard in its first three minutes. A picture is shrunk to 1024 pixels.
- From a folder: up to 200 files listed, text files read, up to 4 pictures. Hidden files such as `.env`, and `node_modules`, `dist`, `build`, `coverage` and `__pycache__`, are left out.
- A web search never gets the contents of attached files. A follow-up search can still contain words from the chat itself.
- Deleting a chat also deletes its attached files.

## Checks
- `tests/ask-files.test.js` (6 tests) and 4 new swap tests in `tests/ask-pictures.test.js`, plus the restored block test. The picture engine and model replies in these tests are SIMULATIONS. The new behavior was watched failing first.
- Real page, real engine and real local model, with made-up people: a man swapped for a woman Ask had made, three versions, room kept; a nude request and an edited picture used as the character were both refused.
- Real page and real local model: an MP4 with speech (both people described, words quoted correctly, about 40 seconds); a folder, a pasted picture and an unreadable PDF; a follow-up question after a reload; phone width; deleting a chat removed its files.
- Limits of those checks: the folder and the pasted picture were handed to the page by a script, not through the Windows folder window or a real Ctrl+V. Dropping files, sound-only files and pasting a video were not tried.

- `npm test`: 1239 tests pass, none fail.

## Limits
- PDF, Word and Excel files can not be read yet.
- The model has room for roughly 12 pages of text at once with my-ai-fast. Longer files are cut, and the reply says so.
- It sees six moments of a video, so quick events can be missed.
