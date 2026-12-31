# See my page, for apps with their own server (30 December 2026)

**Problem.** "See my page" opened a finished booking app as a plain white page, or
asked for an HTML file. The app has two pages and its own server. Shown as a loose
file, its styles, scripts and data all answered 404.

**Change.** When a project starts with `node <file>.js`, Dev Squad starts the app and
shows it (`src/services/app-runner.js`, `src/services/workspace-preview.js`,
`src/routes/console.js`). It runs from a temporary copy, so trying it out does not
change the project. Node's permission mode limits file access to that copy, it listens
on this computer only, and it gets no keys. It stops when the preview is closed or
revoked, or after an hour. A crash is shown as a message.

**Checked**
- `node --test tests/preview-app.test.js` and the other preview tests: 20 of 20 passed.
- In the browser, on a separate copy of Dev Squad: a real two-page booking app opened
  with its styles, a test booking was saved, and it showed on the owner page.
- Full suite: 2,186 of 2,186 passed, run in three groups side by side.

**Limits**
- Only apps started with `node <file>.js`. Other start commands still need the
  "Authorize application server" button.
- The app may use the network. Bookings made in the preview are lost when it closes.
