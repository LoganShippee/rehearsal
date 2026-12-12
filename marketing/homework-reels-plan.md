# Online Homework reels: quality materials, easy to make, easy to grade (plan)

What teachers care about (from the owner): **good materials, and how little effort it takes to create and grade them.** Not turn-in counts. So every reel shows one of two things:

- **MAKE:** a real, good-looking assignment appears in seconds, and you can change it.
- **GRADE:** the work is already scored, and you can check and fix it in a click.

Format rules from earlier feedback: one feature per reel, hold each click long enough to follow, real-time recording, payoff first, sample data only. No result numbers in the hook. (One real-class number, 36 of 41 on a worksheet, can sit in a caption as small proof, never as the headline.)

**Needs fixing first:** `marketing/reels-live.mjs` (`liveGrading`) clicks the old Assignments cards that the redesign removed, so it fails and would show old screens. The new reels need new steps.

## MAKE: what you can create, and why it's quality

| Assignment | Easy to create because | Quality because | Reel hook (first 3 s) |
|---|---|---|---|
| **Theory worksheet** | 25 starter worksheets (5 for choir) or build your own in a few clicks; click to place notes or symbols and wrong answers fill in on their own | Proper notation, ledger lines, Version A and B so nobody copies, answer key made for you; assign it online and it grades itself | "An hour on one worksheet? Try one minute." (the existing worksheet reel, re-cut for homework) |
| **Sight reading** | One click makes a fresh example, every time; edit it or make a new one | Real notation with a click track, counts or solfege shown under the notes, in the key and range you pick | "A new sight-reading example. Every time." then "Assign" |
| **Percussion and rudiments** | Pick a lesson; sticking is built in | Correct rudiment notation with sticking, no engraving | "Rudiment lessons with the sticking already on the page." |
| **Score practice** | Drop in a MusicXML file; the parts are found for you | Your own piece, any part louder, loop and slow down | "Your repertoire, as homework." |
| **Audio recording** | Write a prompt and pick the due date | Students record the real passage | "A playing test without 30 one-on-one slots." |
| **Practice tracks and games** | Upload once; set Game Hours | Their own part loud, the rest soft | "Hear their part, not just a recording." |

## GRADE: why it's easy

- **Worksheets grade themselves.** Show the score and tries arriving with no teacher action.
- **Sight reading is scored for you:** pitch and rhythm separately, with sliders for how strict to be.
- **Listen back lined up with the beat**, see every note early, on time or late.
- **You always have the final word:** type a score, add a note, save and go to the next student in one click.
- **One grid** for the whole class: scores, who's missing, copy for your gradebook, export CSV.

## Reels to make (in order)

1. **MAKE: "A theory worksheet in a minute, ready to assign."** Starter set, click to place notes, preview it, A/B plus answer key, then **Assign** to the class. (Re-cut of `live-worksheet` that ends in assigning, not printing.)
2. **GRADE: "Grading 30 recordings in minutes."** The new review dialog: big score, listen back, adjust, **Save and go to next student**. Covers sight reading.
3. **MAKE: "Fresh sight reading, assigned in two clicks."** Generate, tweak range and key, **Assign**, show what the student sees.
4. **GRADE: "The whole class in one grid."** Every score at once, filter to missing, copy for your gradebook.
5. **MAKE: "Your own piece as homework."** Score practice from a MusicXML file.
6. **MAKE: "Rudiment lessons with sticking built in."**
7. **GRADE: "You're always in control."** Override, comment, which try counts (best, last or average).

## Before filming each

- Local Preview (`?demo=1`): all names, scores and codes are sample data.
- Check each claim against the app first. I wrote the score practice and audio recording rows from code and site copy only, so watch what the teacher actually sees before filming them.
- Keep the camera still while zoomed, and give each caption 2.5 to 3 seconds.
