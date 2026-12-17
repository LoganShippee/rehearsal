# Rehearsal first-use review

Teacher and student experience · v1.4.65 · 17 December 2026

**Fix the student upload message first. Then let teachers make one useful change to their own screen before teaching them how the rest of the app works.** A new teacher can already put a warm-up on the projector, and a student can already see what’s due next. The biggest problems occur when the next screen contradicts the last one.

## Where people lose the thread

**A general music teacher with five minutes before class.** I picked General music and Start empty. The next screen said Concert Band, Sample Class, and taught me about bell schedules in step 1 of 10. Closing it brought back my empty General Music class. No data was lost. The route to a useful screen was already there under Agenda → Edit → Add step or Notes on screen. That’s the part I’d teach first.

**A teacher assigning work for the first time.** The welcome card promises three steps and emphasizes printing codes. Creating a class changes that to “1 of 4 done.” A second “Ready for students?” list repeats Add students. Meanwhile, a student who types the Class Code can pick a name and end up waiting for device approval. The teacher needs to know about that possibility before putting the code on the board.

**A student finishing at home.** In a simulated offline state, the same screen said “1 recording saved on this device, not turned in yet” and “Nice work. Everything is turned in.” The assignment appeared under Completed. A student could reasonably close the device and assume the teacher received the work.

## Easy changes

These are wording or presentation changes using information the screen already has. Order within each group reflects expected benefit. Effort is relative, not a delivery estimate.

| Priority | Screen and problem | Recommended change | How to tell it worked |
|---|---|---|---|
| 1 · Incorrect | Student → Also due. Rhythm Tap Drill says “play or sing” even though the exercise uses Space or tap. | Derive the sentence from the same input mode as the exercise. For this drill use “Tap the rhythm on screen or press Space.” Keep the teacher’s full instructions inside. | The list, microphone hint and first exercise control agree for tap, voice and instrument work. |
| 2 · Incorrect | Teacher web sign-in promises backup. Welcome says “Everything stays in this browser.” | In the signed-in browser say “Your classes and settings are backed up. Library files stay on this device.” Keep separate wording for local use and optional desktop backup. | A teacher can predict whether a class and an imported PDF will follow them to another computer. |
| 3 · Confusing | Homework → first class. The empty screen has two create actions, a time promise and a different step count from the checklist. | Keep one prominent “Create a homework class.” Replace the numbered pitch with “Already have a class in Rehearsal? You can copy its roster.” Let the existing checklist own progress. | A teacher sees one way forward and understands the roster is a copy. |
| 4 · Confusing | Student → one-try sight reading. “Start” opens instructions. “Show the music” starts the timed sequence after setup. | Use “View instructions” first. At the consequential button say “Show music and start study time.” Put the actual duration and what happens next beside it, e.g. “Study for 30 seconds. Recording starts automatically, then sends to your teacher.” Adapt for tapping. | A student can point to the action that starts the clock before pressing it. |
| 5 · Polish | Present → blank agenda. “No agenda yet” leaves the nearby Edit button to explain itself. | Use “Add first step” in place of the empty message, opening the existing agenda editor. Keep ordinary Edit once populated. Keep setup advice off the projected screen after editing. | A teacher can put “Warm-up · 5 min” on the board without opening Setup. |

## Medium changes

These touch conditions or navigation across screens. **Do the first one before any copy polish.**

1. **Broken · Give unsent work its own state.** Keep the existing Retry upload action. Put the affected assignment under “Waiting to send” with “Saved on this device.” Suppress “Everything is turned in” while any upload is outstanding. If a previous take was received, say “Earlier take turned in. New take waiting to send.” Leave completed practice goals separate from submissions. Test one pending item, mixed work, a failed retry and a confirmed retry. A pending upload should never invite a second one-try performance.
2. **Confusing · Respect Start empty.** Open the selected class in the existing editor with the cursor in Notes on screen and Add step visible. Keep private notes hidden. Offer the full tour through Help & Tutorials. For sample users, start with changing the projected prompt, then offer the schedule when they add a period. Rename the welcome close action or explain that closing keeps all four examples. Test General Music, Band and Escape on fresh profiles, then reload.
3. **Confusing · Show one homework checklist at a time.** While Getting started is visible, omit the overlapping Ready for students block. After adding a roster, put “Show Class Code” beside a short explanation of the configured sign-in method. When approvals are required, show where to approve devices and surface a waiting request immediately. Keep reset, archive and delete in Class settings. A teacher should be able to admit the first student without reading device policy or account controls.
4. **Confusing · Match the teacher’s directions to student sign-in.** For name-based classes, project “Enter the Class Code, then choose your name. Keep this page open if asked to wait.” For slips, show “Enter the Class Code first, then choose ‘I have a student code.’” For links with the class already supplied, skip the typing instruction. Only mention Google when enabled. Label “Just practice” with “Homework won’t appear here.” Never project private codes or approval details. Test a shared Chromebook and a student absent on setup day.
5. **Polish · Make the result of a take easier to scan.** After a rhythm take I saw a score, feedback, two turn-in controls, My takes and grading actions. Keep the useful “Why” and “Try this” feedback. Lead with “Saved · Not turned in” and one prominent “Turn in this take.” Put other takes and timing details behind their existing controls. After confirmation lead with “Turned in” and make another try secondary. Check that a student can distinguish practice from submission without scrolling on a phone.

## Harder changes worth prototyping

**Give teachers a short route for each immediate goal.** The Classroom and Homework setup guides already exist behind the Test app or `?guides=1`. Evaluate them before building more onboarding. Offer “Put today’s plan on screen” from an empty class and “Give my first assignment” from empty Homework. Let each route end as soon as the teacher has a usable result. Offer schedules, appearance, automation and a full tour on demand. Preserve direct access for experienced teachers. Test leaving midway, returning, and completing setup without duplicating classes or restarting a tour.

**Carry the chosen class through the first assignment.** The current checklist totals progress across active classes, while its actions can target the selected class. A roster in Choir can satisfy the student step while Band is empty. Show “Setting up Band” with progress for that class, reuse the existing roster import, and finish with a choice between the specific assignment link and the general class link. Explain where each lands. Keep teacher-only previews separate from real submissions. Test with two periods, an existing roster and a worksheet. Switching periods must never silently change who receives work.

## What to preserve

- The subject choices give teachers a useful starting point. The live preview and hidden private notes make experimenting safer on a projector.
- The student’s single Class Code field, explicit waiting message and due-first Next up card already answer useful questions in order. Keep games and rankings below the work.
- Keep the distinction between a saved take and a turned-in take. Carry that distinction through the assignment list, retry and confirmation.

## Three short usability sessions

Use fake classes and sample work. Ask people to think aloud without naming the buttons. Record time to the outcome, wrong turns, requests for help and what they believe happened. These are proposed tests, not measured results.

1. **Teacher alone.** “You teach general music. Put a five-minute rhythm warm-up on screen and leave yourself a private reminder.” Check the right class is visible, the reminder stays hidden and the teacher can return tomorrow.
2. **Teacher and student.** “Give Band a rhythm exercise and help one student open it on a new device.” Watch which code gets shared, where the teacher looks for approval and whether the student knows to tap before opening the exercise.
3. **Student alone.** “Finish this exercise and tell me when your teacher has it.” Interrupt the upload in a test environment, then restore it. Success means the student recognizes the pending state, retries without recording again and identifies confirmation.

## Evidence and limits

Local WebKit walkthrough at 1280×800 and 900×700 for teachers and 390×844 for students. Checked the forced web sign-in screen separately, fresh sample and empty starts, dismissing Welcome, Present editing, empty Local Preview Homework and class creation. Checked student code entry, name selection and waiting, then used a demo student shortcut for assignment work. Opened a one-try exercise and completed a separate rhythm take through submission and return to Completed. The queued case used a simulated in-memory pending take with the real list and banner renderers. No real upload was interrupted.

Student checks produced no page errors. The local teacher server returned 404 for the release version file. No live accounts, real classroom observations, production uploads, physical touch devices, native apps, screen readers or microphones were tested. The guide availability and cross-class progress findings come from source inspection. Priorities reflect likely consequences, not measured frequency.

**Reuse checked** — existing agenda editor, setup guides, checklist, roster import, class projection, assignment links, device approval, student input hints and upload retry.

| Evidence | Source locations |
|---|---|
| Welcome, backup and tour | [Welcome](../web/first-run.js#L35), [web sign-in](../web/hw-sync.js#L331), [tour fallback](../web/app.js#L3656), [guide availability](../web/editor.js#L1086) |
| Teacher setup and sharing | [Empty class](../web/hw-teacher.js#L1280), [checklist](../web/hw-teacher-start.js#L12), [second checklist](../web/hw-teacher-nav.js#L39), [links](../web/hw-teacher-api.js#L214) |
| Student sign-in and performance | [Name and approval](../web/hw-join.js#L98), [input mode](../web/hw-student-home.js#L38), [summary](../web/hw-student-home.js#L108), [timed start](../web/hw-student.js#L2608) |
| Submission status | [Offline banner](../web/hw-student.js#L865), [assignment rows](../web/hw-student.js#L1563), [queued classification](../web/hw-student-home.js#L93), [all caught up](../web/hw-student-home.js#L172) |
