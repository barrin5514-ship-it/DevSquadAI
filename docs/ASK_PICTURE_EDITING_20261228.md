# Paint-over picture editing on the Ask page

Status: VERIFIED for the checks below, on the owner's Windows 11 laptop (6 GB graphics card). Owner acceptance is still open.

## What changed
- `src/dashboard/picture-editor.js`: opens a picture, lets the owner paint over the part to change, Undo, Clear, brush size.
- `src/dashboard/ask.{html,js,css}`: "Edit a picture" for a file, "Edit" on every made picture. On a narrow window the picture fills the page.
- `src/services/ask-chat.js`: `POST /api/ask/edits`. `src/services/pictures.js`: checks the request and makes three versions with the installed inpainting model.
- Only the painted part is put back into the picture. The original is never changed.

## The block on nude edits
- Agreed with the owner before building. It covers edits only. New pictures have no word check.
- Where: `NUDE_EDIT` in `src/services/pictures.js` is the word list, `acceptEdit` uses it to refuse, and `editRecipe` tells the model to avoid nudity in every edit. It was missing from commit 9e04ff1 and was put back afterwards.
- It is a simple English word check. It can miss other wordings and can refuse a harmless one. It does not look at the picture.

## Good to know
- Large pictures are shrunk to about one megapixel before editing.
- The copy sent to the picture engine is removed when the edit ends, fails or is stopped. If Dev Squad is killed mid-edit, that one copy can stay in `data/pictures/engine/input`.
- Finished versions are kept in `data/pictures`, like other made pictures.

## Checks
- `tests/ask-pictures.test.js`: 5 new tests (the engine is a SIMULATION). 4 were watched failing first; the fifth passed too early, so it now also counts the pictures.
- Real page and real engine, with a made-up person: apron changed to a leather jacket, three versions. Pixels well away from the paint were identical to the original in all of them.
- Also on the real page: a nude request was refused with the painting kept; sending with nothing painted; a 3000 x 4000 JPG chosen from the computer; Undo; Stop after the first version; phone width; a normal chat straight afterwards.

- `npm test`: 1229 tests pass, none fail.

## Limits
- Results vary between versions. In the jacket test two versions had short or missing jacket sleeves and invented a shirt logo.
- Large painted areas can change arms and hands.
- Swapping in a character: see ASK_FILES_AND_SWAP_20261228.md.
