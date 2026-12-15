# Rehearsal interface critique: student and teacher homework

## What was reviewed

I captured six screens from the public Rehearsal site and its Local Preview demo. The homework pages use synthetic sample names and scores. No class recordings were included.

- [Public homepage screenshot](/Users/loganshippee/.t3/userdata/browser-artifacts/browser-screenshot-rehearsalmusic-com-mxo022am-17ac88c2.png)
- [Classroom app screenshot](/Users/loganshippee/.t3/userdata/browser-artifacts/browser-screenshot-app-rehearsalmusic-com-mxo021xe-590bd7ce.png)
- [Student assignment list screenshot](/Users/loganshippee/.t3/userdata/browser-artifacts/browser-screenshot-app-rehearsalmusic-com-mxo03c3i-9617eb09.png)
- [Student assignment attempt screenshot](/Users/loganshippee/.t3/userdata/browser-artifacts/browser-screenshot-app-rehearsalmusic-com-mxo09erj-ceecfdf7.png)
- [Teacher assignment list and progress screenshot](/Users/loganshippee/.t3/userdata/browser-artifacts/browser-screenshot-app-rehearsalmusic-com-mxo0e7e5-d4803428.png)
- [Teacher assignment detail and submission progress screenshot](/Users/loganshippee/.t3/userdata/browser-artifacts/browser-screenshot-app-rehearsalmusic-com-mxo0eean-69faf770.png)

I also sent Gemini four sanitized HTML captures of the student assignment list, student attempt page, teacher assignment list, and teacher progress detail. They contain rendered page structure and labels, with scripts, audio, and event handlers removed. They do not include the site's external CSS.

## What the screens already communicate

- The student dashboard puts one due assignment under **Next up**, with a clear **Start** button. Later assignments are grouped under **Also due** with **Open** buttons.
- The student attempt page says **0 of 3 tries used**, gives the practice instruction, shows the microphone level, and has a **Start recording** button. The footer says recordings auto-delete after 90 days.
- The teacher's assignment detail shows **2 of 4 turned in**, **2 not turned in yet**, **1 to grade**, and **Average 95%**, followed by roster rows with a status and an **Open** action.
- The teacher assignment list also shows assignment due dates, submission counts, average scores, and a **1 to grade** callout for the audio assignment.
- In the screenshots I checked, the student pages use a dark navy header, light background, white cards, and a blue primary action. The teacher page uses a light background and blue selected/action controls. The overall palette is restrained and readable; keep that calm base.

## Highest-value improvements

1. **Make teacher progress a clear roll call.** The two students who turned work in are split between one that still needs grading and one that already has a score. Show the non-overlapping groups as **Needs grading (1)**, **Graded (1)**, and **Not turned in (2)**. Keep the average as separate context, labeled **Average of graded work** and paired with how many scores it includes. This tells the teacher what needs their ear without mental arithmetic. Keep the existing **Grade 1** action easy to find.
2. **Show each student's homework state on the assignment card.** The sample list has a next-up card and clear buttons, but the other cards do not say whether the student has started, saved a take, turned it in, or received feedback. Add a short text status and one matching action, such as **Not started · Start**, **Saved · Continue**, **Turned in · View take**, or **Graded · View feedback**. Keep due dates secondary.
3. **Make the assignment instructions match on both sides.** In the demo, the teacher detail says to sing *do-re-mi-fa-sol* after the count-in. The student attempt page asks for an ascending and descending five-note scale and does not mention the count-in. Confirm which exercise is intended, then use the same instruction and count-in wording in both places.
4. **Explain when a recording becomes a submitted attempt.** Before the student presses Record, say whether recording itself uses a try or whether the try is used on Turn in. After recording, show clear **Listen**, **Turn in**, and **Try again** choices, plus visible upload progress, success, and retry states. Keep the current “0 of 3 tries used” and microphone check; make the transition after recording just as clear.
5. **Keep secondary material from competing with homework.** The student home page includes an “Our class” practice leaderboard below the assignments, and the teacher assignment view includes a practice-track upload card with technical file types. Keep these available, but consider making them secondary or collapsible so the first screen stays focused on assigned work, submission status, and grading. Use the actual recording-retention wording near the microphone rather than promising who can listen unless the privacy policy confirms it.

## Gemini's research and guidance

Gemini Neon High could not read the PNG screenshots. After receiving the HTML, it gave a detailed page-specific critique, including the teacher-status overlap, the student's missing per-card status, the mismatch between teacher and student instructions, and the extra material competing with homework. It also suggested status filters, explicit draft-versus-submitted states, and clear upload confirmation.

Gemini reported accessing the following public sources on December 14, 2026. The links were present in its response; I have not independently checked each product claim.

- **SmartMusic / MakeMusic:** browser practice and recording tools, teacher gradebook, and privacy messaging: [Power Your School Year with SmartMusic](https://www.makemusic.com/blog/power-your-school-year-with-smartmusic/) and [Why SmartMusic (PDF)](https://www.makemusic.com/wp-content/uploads/2020/06/Why-SmartMusic-this-Fall_June-2022.pdf). The PDF is older, so recheck its claims before using them.
- **Sight Reading Factory:** student assignment launch and post-recording choices, plus teacher controls: [Student assignment guide](https://www.sightreadingfactory.com/focus/assignmentsForStudents) and [Educator assignment guide](https://www.sightreadingfactory.com/focus/assignmentsForEducators).
- **MusicFirst Classroom:** LMS integration and class/assignment organization: [MusicFirst Classroom](https://www.musicfirst.com/software/musicfirst-classroom) and [LTI information](https://www.musicfirst.com/learn_about_lti).
- **Google Classroom:** countable teacher work states and draft-until-returned grading: [Grade and return an assignment — desktop](https://support.google.com/edu/classroom/answer/6020294?hl=en&co=GENIE.Platform%3DDesktop) and [Android](https://support.google.com/edu/classroom/answer/6020294?hl=en&co=GENIE.Platform%3DAndroid).
- **Canvas / SpeedGrader:** consistent submission labels and submission details: [Change a submission status](https://community.instructure.com/en/en/kb/articles/664281-how-do-i-change-the-status-of-a-submission-in-speedgrader) and [View submission details](https://community.instructure.com/en/en/kb/articles/664275-how-do-i-view-the-details-of-a-submission-for-a-student-in-speedgrader).

Use these as workflow examples, not templates to copy: clear status buckets, a plain choice after recording, and visible confirmation are useful patterns for music homework too.

## Gemini Neon High rerun

I reran the review with the **Gemini Neon High** mode. It again described the PNGs as corrupted collages, although the local screenshots open normally. Do not use its image descriptions or treat this as a visual critique. It could inspect the four HTML files and clearly separated those observations from styling judgments it could not make.

Its strongest additional findings from the HTML were:

- **Teacher progress counts overlap.** “2 of 4 turned in” includes both the one submission waiting for a grade and the one already graded. It also shows an average of 95% without saying how many graded submissions are included. Suggested display: mutually exclusive **Needs grading (1)**, **Not turned in (2)**, and **Graded (1)** filters, with **Average 95% (1 graded)** shown separately. Keep **Grade 1** prominent.
- **Student assignment cards lack progress state.** The cards show titles, dates, and **Open**, but not whether work is not started, saved, turned in, or graded. Add a compact status and matching next action, and include the due time shown on the teacher side.
- **The assignment wording does not match across views.** The teacher description asks for an ascending five-note phrase after the count-in; the student runner asks for an ascending and descending phrase and omits the count-in. The student card also says “sing or play,” while the runner says to sing. Confirm the intended exercise and use one source of truth for its title, instructions, count-in, and deadline.
- **The sample teacher and student dashboards do not show matching progress.** The teacher Local Preview shows completed work, while the student Local Preview shows a fresh assignment and zero tries. These may be separate synthetic demo datasets; verify the linked student experience before treating this as a production data bug.
- **The first recording action needs a clear promise.** Before **Start recording**, say exactly when a try is used and whether the student can listen before turning in. After recording, show clear **Listen**, **Turn in**, and **Try again** actions plus saved/uploading/submitted states.
- **Keep the main homework path quiet.** Consider moving the teacher practice-track uploader and the student practice leaderboard into a secondary or optional area. Retain the **Next up** spotlight, **Grade 1** entry point, vocal-part labels, **0 of 3 tries used**, and the mic-level meter.
- **Check accessibility and mobile behavior.** The HTML has a fixed-size 900-pixel recording canvas, repeated **Open** buttons, and roster/table structure worth checking for small screens and screen readers. Confirm responsive scaling, descriptive button labels, table headers, and announced recording/upload states before changing them.

Gemini Neon High reported accessing these additional official sources on December 14, 2026. I have not independently checked each product claim:

- [MakeMusic Help: Audio/video recording assignments](https://help.makemusic.com/hc/en-us/articles/36337540284311-Creating-an-Assignment-Audio-Video-Recording-Non-assessment), [Saving a take in MakeMusic Cloud](https://help.makemusic.com/hc/en-us/articles/19940176926487-Saving-a-Take-in-MakeMusic-Cloud), and [MakeMusic Cloud privacy policy](https://www.makemusic.com/makemusic-cloud-privacy).
- [Sight Reading Factory: student assignments](https://www.sightreadingfactory.com/focus/assignmentsForStudents) and [educator assignments](https://www.sightreadingfactory.com/focus/assignmentsForEducators).
- [MusicFirst Classroom](https://www.musicfirst.com/software/musicfirst-classroom) and [MusicFirst recent updates](https://www.musicfirst.com/recent-musicfirst-updates).
- [Google Classroom grading and return](https://support.google.com/edu/classroom/answer/6020294?hl=en&co=GENIE.Platform%3DDesktop).
- Canvas SpeedGrader: [student submission list](https://community.instructure.com/en/en/kb/articles/664273-how-do-i-use-the-student-list-to-view-student-submissions-in-speedgrader), [submission status](https://community.instructure.com/en/en/kb/articles/664281-how-do-i-change-the-status-of-a-submission-in-speedgrader), and [submission details](https://community.instructure.com/en/en/kb/articles/664275-how-do-i-view-the-details-of-a-submission-for-a-student-in-speedgrader).

Questions Neon High flagged for teacher or product confirmation: when a try is counted; whether grades are drafts or immediately shared; whether late work is accepted; what the privacy policy says about access and uploads beyond the 90-day deletion note; whether the leaderboard should be on by default; and whether **Teacher Setup** is hidden in live student sessions.

## Limits and corrections

- Three Gemini screenshot-reading passes (Neon, Hydrogen, and Neon High) described the PNGs as corrupted collages. I checked the local PNGs directly; the student assignment list and teacher progress screenshots display as normal, readable pages. Gemini's visual critique is unavailable; the useful critique here comes from the HTML and the text details supplied in the prompt.
- The HTML contains hidden demo elements as well as visible content. The earlier Hydrogen pass treated the offline warning as if it were currently displayed. In the captured HTML, `#hw-offline-banner` has the `hidden` attribute, so it is not part of the screenshot's visible state. Neon High correctly excluded hidden elements.
- An earlier Gemini answer suggested wording that promises only the teacher can hear a recording. That promise is not established by the pages reviewed. Use only privacy wording confirmed by Rehearsal's policy.

No code changes were made from this review. The competitor research and recommendations are input for teacher/student design review, not an implementation approval.
