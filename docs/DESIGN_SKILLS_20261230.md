# Design skills (30 December 2026)

**Problem.** Pages came out looking like a basic template. Nothing told the AIs what a
good page looks like: the seven built-in skills cover how things work, not how they look.

**Change.** Two built-in skills, "Pages that look designed" and "Screens that are easy
to use" (`src/services/studio-skills-ready.js`). They are sent to the Builder, Tester
and Reviewer when the request is about a screen, or when the project already has pages
at the start of the Builder's turn. They come on top of the three skills picked by
topic. The chat says when they are used. The owner can change them or switch them off
on the Skills page. The owner's request always outranks them.

**Checked**
- `node --test tests/design-skills.test.js tests/studio-skills.test.js tests/strict/*skill*.test.js`: 44 of 44 passed. Workers there are simulations.
- Real DeepSeek Flash, called directly with two made-up briefs (a bakery site and a
  repair shop dashboard), without the skills and with three versions of them. The
  pages were opened at 1280 and 360 pixels wide.
  - First version: only a little better, and the dashboard was worse. Rewritten.
  - Second: clearly better, with three flaws (invented facts, headings over the wrong
    columns, an empty message bar). A line was added for each.
  - Third: none of the three flaws, and nothing scrolled sideways on a phone.
- Regressions: the full suite, 2,192 of 2,192 passed. The Skills page of a separate copy lists both skills, switched on.

**Limits**
- PARTIALLY VERIFIED: no complete Dev Squad build with real workers has used them yet.
- Two briefs and one model are a small sample. Results differ from run to run.
- They add about 1,000 tokens to each step, and DeepSeek wrote about twice as much
  (roughly 5,000 to 11,000 tokens a page), about one extra cent per page.
