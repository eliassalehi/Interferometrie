# Food and symptom log

A private, single-user IBS diary that runs as a Claude artifact (slug `d8fa2891-f55c-4b80-9992-6c82635bd935`).
Always update that artifact; never create a second one, because the diary's data belongs to it.

- `app/` is exactly what is published: `engine.js` (statistics, prompts, import, CSV), `store.js` (saving), `report.js` (report and PDF), `calories.js` (calories and weight), `app.js` (screens).
- Capabilities: `db`, `user`, `sample`, `downloads`, `ui`. Data lives in `data/users/<id>/ibs` (settings), `/days/<date>`, `/reports/<id>`.

## Rules to keep
- Existing entries must always load. Every record carries `v` (now 1). If the format changes, raise `VERSION` in `engine.js` and convert old records when they are read.
- Saves send only changed fields (`update`), never a whole day over an existing one. Deleting sets `deleted: true`.
- Claude is called only by the "Analyse", "Analyse remaining days" (one request per day, in turn, no automatic retry) and "Create report" buttons. Statistics are computed in `engine.js`, never by Claude.
- The main score is gas, stored under the field name `bloating`. Do not rename the field.
- Lactose counts as eaten only for meals with `lactase: false`. `true` or no answer leaves the meal out of the lactose comparison.
- A blank score is missing, not 0. A logged day runs 06:00 to 06:00.
- Test data stays in `test/`; never write it to the real diary.

## Tests
`node --test test/*.test.js` (needs Playwright with Chromium). Set `JSPDF=<path to jspdf 2.5.2 jspdf.umd.min.js>` to include the PDF test, `OUT=<folder>` to keep screenshots.
