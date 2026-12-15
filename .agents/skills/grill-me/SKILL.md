---
name: grill-me
description: Interview the user in short rounds of plain-language questions, each with a recommended answer, until every decision for a plan or feature is settled. Use when the user says "grill me" or "ask me questions first", or when a Rehearsal feature request is big or ambiguous enough that the Standing Rule 2 plan would otherwise rest on guesses.
---

# Grill me

The user is a teacher, not a coder. The goal is a plan with **no silent assumptions** before any code is written. Questions are about what teachers and students should experience, not about code.

## How it works
1. **Find the facts yourself first.** Read the code, `README.md`, `docs/` and the existing screens to learn how things work today. Never ask the user something you could look up. Only ask for **decisions**: what should happen, for whom, and what matters more.
2. **Map the decisions** as a tree. Some depend on others (no point asking about button wording before deciding whether there's a button at all).
3. **Ask in rounds.** Each round, ask every question whose prerequisites are already settled, numbered, at most about 5. For each:
   - a short **title**,
   - one or two sentences of context in plain words (what happens today, what the choice changes),
   - your **recommended answer**, worded so that replying "yes" accepts it.
   Use `AskUserQuestion` when the choices are clear-cut; otherwise plain numbered text, sent with `send_to_user` if you need it read mid-turn.
4. **Wait for answers**, then work out what's newly unlocked and ask the next round. Questions that depend on unanswered ones wait.
5. **Stop** when every branch is settled. Then write a short summary of the agreed plan: what teachers will see, what's out of scope, and the files you expect to touch (Standing Rule 3).
6. **Don't build anything** until the user confirms the summary and says "go".

## What to make sure gets covered (when relevant)
- Who uses it: teacher on the Present screen, teacher in Setup, students at home.
- Mac app, Windows app, web, iPad, offline: does it need to work in all of them?
- Existing saved data: do current teachers' classes, files or homework need to carry forward?
- Calm UI: where does it live so it doesn't add clutter? Is it the one primary action on that view?
- What "done" looks like, and how the user will check it (the 3-step manual test).
- Anything that would push against the one job in Standing Rule 1 (slower, less reliable, harder offline, more cluttered). Raise it plainly.
