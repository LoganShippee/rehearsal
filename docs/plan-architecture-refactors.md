# Plan: architecture refactors (saved for later)

Status (2026-12-15): from an architecture scan. Nothing is built. Each item needs a grill-me round and the user's "go". Teachers would see no change from any of them.

1. **Turn the Homework page's click handler into a lookup table** (Strong, recommended first). `web/hw-teacher.js` `handleClick` is about 820 lines of roughly 170 `act === '…'` checks in a row, and `handleChange` is about 200. Replace them with a name → handler table, like `A[...]` in `web/app.js`. Test: the UI suite (teacher Homework) plus a new check that every `data-hwt` name has a handler.
2. **Move the submission review popup into `web/hw-teacher-review.js`** (Strong). That's about 500 lines of `hw-teacher.js`: the `#hw-sub-modal` section and the "take shown like the student's grade card" section. Test: the UI suite and opening a submission in Local Preview.
3. **Gather the floating-window code into `web/windows.js`** (Worth exploring). The pieces live in three parts of `web/app.js`: the "free windows" section, the 27 `wm-*` actions in the actions section, and `syncNative()` / `cutHoles()`. That would take about 300 lines out of `app.js`. It's a sensitive area (stacking, Mac full-browser windows), so it needs a manual check in the Mac app.
4. **Share small repeated helpers** (Speculative). `escHtml` is in both `hw-activity.js` and `hw-teacher.js`, and `showToast` in both `hw-teacher.js` and `scan-ui.js`.
