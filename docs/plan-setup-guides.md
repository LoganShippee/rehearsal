# Plan: setup guides (on hold)

Status (2026-12-15): **Changes 1 and 2 are built** (commits fbb0c32 and 70369ea). Only "Later" is still waiting for the user's "go".

**Not released to teachers yet:** both guide buttons in Help & Tutorials show only in the orange Rehearsal Test app (it sets `window.HW_AUTO_SIGNIN`) or in a browser with `?guides=1`. To release them, remove the `guidesOn &&` checks in `helpTutorialsCard()` in `web/editor.js`. The Bell schedules **Paste classes & times** button and the removed outline glow do ship.

## Already shipped (commit 7141211)
- The tour engine is `web/tour-guide.js`. It draws a coach card and an outline, moves on when the teacher does the step, follows popups and never blocks clicks.
- The **Homework Setup Guide** is `web/tour-hw.js`, started from Help & Tutorials. It walks the teacher's real account through these steps:
  1. Sign in
  2. Make a class
  3. Add students
  4. How students sign in
  5. First homework

  It then shows a 12-card look at each Homework page, and ends on "You're all set".

## Change 1: drop the Homework page tour
The user's words: "scrap the tour of the hw page but keep the initial setup guide".
- Changes to `web/tour-hw.js`:
  - Remove the 12 page cards.
  - Remove the `pageStep` and `popupText` helpers.
  - Remove the "Show me how to make a worksheet" button on the end card, which leaves Done only.
  - Keep the 5 setup steps, the popup tracking for the Assign step, and the end card.
- Change the Help & Tutorials button tooltip in `web/editor.js`, which still mentions "a quick look at each Homework page".
- Shorten the README bullet so it no longer mentions the page look and Skip this page.
- Once nothing uses the engine's `page` / **Skip this page** feature, either remove it or keep it for the classroom guide.

## Change 2: Classroom Screen Setup Guide
This uses the same engine, on the teacher's real classes. It has six steps:
1. What you teach
2. Paste classes & times. This uses the paste box from `web/setup-paste.js`.
3. Pick a look
4. Add a tab
5. Today's plan
6. Show it on screen. It then hands off to today's short look-around tour, which stays unchanged.

How each step behaves:
- Each step points at the real button and moves on when the teacher does it. There is always a Next button.
- If the teacher already has classes, step 1 is skipped and the paste box becomes "Add more classes".
- The guide only ever adds. Nothing is removed or changed.
- Files to touch:
  - a new `web/tour-setup.js`, registered in `web/index.html`, `web/sw.js` FILES and the README;
  - a "Classroom Setup Guide" button next to "Homework Setup Guide" in Help & Tutorials (`web/editor.js`);
  - an `A['setup-guide']` action.
- Before building, read `web/first-run.js`, `web/setup-paste.js`, `web/setup-class.js` and the Setup tabs in `web/editor.js` for the real selectors and for how to tell when each step is done.

## Later (needs its own "go")
Ways to start the guides:
- a two-path welcome card in `web/first-run.js`;
- items in the toolbar ⋯ menu (`web/dock.js`);
- cards at the top of Help & Tutorials;
- a What's New note in `web/app.js`.
