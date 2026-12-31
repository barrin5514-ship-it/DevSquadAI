# See my page: apps that refuse to be framed (2026-12-31)

A finished app with strict safety headers could not be shown. Five causes, all in Dev Squad:

- The preview obeyed `X-Frame-Options` and `frame-ancestors`, even for an app Dev Squad itself had started. Those two are now lifted for that case only, inside the preview. The project's files and its other security rules are unchanged. A server the owner connects by hand still keeps its own rules.
- The preview passed on its own address as the `Origin`, so an app that checks it would refuse bookings. It now passes the app's address.
- The new-tab arrow looked like a visit from another site. An app that refuses those is opened through the preview address instead.
- **Connect**, with the address of the app already running, stopped that app first. It now keeps it.
- "Are you sure?" pop-ups were blocked, so buttons that ask first did nothing.

Pages served without `.html` (such as `/owner`) are now in the page list.

## Checks
- `node --test tests/preview-app.test.js tests/workspace-preview.test.js tests/right-panel.test.js`: 34 of 34. The four new tests failed first with the messages the owner reported.
- Real Chrome 159 (headless, blank profile) with a copy of the finished groomer app: shown in the panel, page switched, a visit booked, seen on the owner page and cancelled through the pop-up, Connect, new tab and reload.
- Full test run: 2,223 of 2,223 passed, in three parallel groups.
