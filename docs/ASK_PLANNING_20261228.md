# Ask plans correctly, December 28, 2026

Status: **PARTIALLY VERIFIED**. Ask and the plan screen were used for real with the local model in a practice copy. The team that received the plan was SIMULATED.

## What went wrong

The owner planned a bike shop page in Ask and needed three rounds. Replayed on the old version, the same first message again gave browser storage, weekday names instead of dates, technical questions, and a plan mixed with questions. Ask gave its model no planning instructions at all. The step that writes the project plan could also turn a rule around ("only two people can book the same slot").

## What changed

- A chat about making software gets planning rules. Everyday questions stay as they were.
- Dev Squad, not the model, decides: a bare idea gets at most three questions, everything else gets the whole plan.
- Booking ideas also get the rules for real dates, past times and double bookings.
- The project step copies rules instead of rewording them, and keeps the rules from the latest plan.
- Checks with clock times the person never gave are left out, as was already done for amounts.
- The team also gets the owner's own words, shown on the plan screen. They win over the written plan. Lines the owner changes there win over both.

## Checks

Windows 11, model my-ai-fast (4B), one laptop.

- `npm test`, one file at a time: 1,506 tests, 1,506 passed, including both 100-point exams.
- First bike shop message, final wording: 13 of 13 scored replies had everything on the checklist (one plan, no questions, prices, server, real dates, restart, name and phone).
- A bare idea (dog walking) asked questions in 4 of 4 replies and made up nothing. A tip calculator was planned without a server, and a shared chore list with one.
- In the browser: message, plan, Turn into a project, a changed line, Build it. The simulated team received the rules, the owner's words and the changed line.

## Limits

- A small model still varies. The plan screen is there to be read before Build it.
- Checks can still be odd. Rules and the owner's words come first.
- The planning rules are in English and are switched on by English words.
