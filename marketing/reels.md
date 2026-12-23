# Instagram Reels (drafts)

Start new narrated reels with the [production template](reels-template.md) and [reel design guide](reels-design.md).
The [Sight Reading with grading storyboard](reels-sight-reading-storyboard.md) is the next recording brief.
The [worksheet reel review](reels-worksheet-review.md) records Logan’s feedback
and the revision plan. The formats below describe their individual drafts.

Eight vertical Reels (1080×1920, about 15–29 seconds each), recorded from the real app in Local Preview (`?demo=1`), so every name, class and score on screen is made-up sample data. Nothing has been posted.

The videos are in `marketing/reels/` (gitignored, never commit them):

| Reel | File | Length | Theme |
|---|---|---|---|
| 1 | `marketing/reels/homework.mp4` | 20.8 s | Online Homework follow-up |
| 2 | `marketing/reels/present.mp4` | 23.4 s | The class screen runs itself |
| 3 | `marketing/reels/practice.mp4` | 27.9 s | Sight reading that grades itself, and score practice |
| 4 | `marketing/reels/sightsing.mp4` | 29.3 s | Sight-singing examples made and edited in seconds, compared with the usual ways (no grading shown) |
| 5 | `marketing/reels/subplan.mp4` | 14.6 s | A sub plan for every period, in one click |
| 6 | `marketing/reels/warmups.mp4` | 18.1 s | The classroom piano runs the choir warm-up |
| 7 | `marketing/reels/worksheet.mp4` | 16.5 s | Theory worksheets with A and B versions and an answer key |
| 10 | `marketing/reels/sectionals.mp4` | 16.7 s | Sectionals with score practice: focus a part, loop it, speed it up |

Reels 5, 6, 7 and 10 come from the plans in `marketing/reels-next.md` (the other six are still plans). They're cut faster than Reels 1–4: a new caption every 1.5–3 seconds, with the longer holds on shots that move.

Homework goes first: usage shows almost no homework turned in yet, so following up on homework is the message that matters most right now.

## Live reels (newest: post these first)

The same six homepage problems, remade after feedback that the problem reels felt frantic: **one feature per reel**, shown longer, recorded as real-time video (`marketing/reels-live.mjs`). Playheads, the metronome and scrolling move at the app's real, steady speed, and the app's sound is recorded with them. The app fills most of the frame (a 960×1200 page shown at 1040×1300, caption above). The camera only eases to a slightly closer view between steps, then holds still. Each reel opens on its best moment (a few seconds taken from later in the recording) under the teacher's problem, then shows the steps.

| File | Length | Sound | Opens with | Shows |
|---|---|---|---|---|
| `live-sectionals.mp4` | 51.8 s | app (score) | Stuck plunking parts at the piano? | Turn up the altos, solfege, pick the tricky bars, loop, speed up each time, then it plays |
| `live-worksheet.mp4` | 40.9 s | none | An hour on one worksheet? Try one minute. | A starter worksheet, a new set with ledger lines, print Versions A and B with the answer key |
| `live-bells.mp4` | 32.0 s | none | Five minutes between classes? Let the screen switch itself. | Band ends, the passing-period countdown, Orchestra comes up by itself with its own agenda |
| `live-apps.mp4` | 44.6 s | app (drone, metronome) | Jumping between four apps to run rehearsal? | Tuner and drone, metronome, recorder, tiled on one screen, a hand-drawn circle with Annotate |
| `live-home.mp4` | 35.8 s | app (practice track) | Practicing the wrong notes at home? | A student opens a practice track, picks Bass, plays it, slows it down |
| `live-grading.mp4` | 30.8 s | none | Grading 100 recordings all weekend? | A sung submission scored for rhythm and pitch, next student, a tapped rhythm note by note, a teacher override |

**Music (chosen: "Carefree"):** only on the three reels without app sound: `live-worksheet-carefree.mp4`, `live-bells-carefree.mp4` and `live-grading-carefree.mp4`, with Kevin MacLeod's "Carefree" underneath (fades in at the start, out at the end). The reels with app sound (sectionals, apps, home) have no music: post `live-sectionals.mp4`, `live-apps.mp4` and `live-home.mp4` as they are. **Put this credit in the caption of each Carefree reel** (the track is free under CC BY 4.0, which requires it):

> Music: "Carefree" by Kevin MacLeod (incompetech.com), licensed under Creative Commons: By Attribution 4.0, https://creativecommons.org/licenses/by/4.0/

The MP3 is in `marketing/reels/music/` (gitignored). To redo the mix: `swiftc -O marketing/reels-music.swift -o marketing/reels/music-mix`, then `marketing/reels/music-mix marketing/reels/live-<name>.mp4 marketing/reels/music/Carefree.mp3 marketing/reels/live-<name>-carefree.mp4`. The files without `-carefree` have no music, in case you'd rather add it in Instagram. Post captions and hashtags: use the matching problem reel's below. Remake: `node marketing/reels-live.mjs [live-sectionals …]` with the local web server running.

## Problem reels (older, faster cut)

Six reels, one for each "Everyday headaches, solved" item on the homepage (`site/index.html`). Each opens on a 3-second card with the teacher's problem ("Sound familiar?"), then shows Rehearsal fixing it. They're paced to follow: every caption stays up about 2.5–3 seconds, and the result of each click stays on screen before the next one.

**Music:** none is baked in. When posting, add a track from Instagram's own music (business accounts get Meta's royalty-free Sound Collection) and turn it down under the original audio. On the reels marked "app sound", keep the original audio up: you hear the app itself (the score playing, the warm-up, the drone, the metronome).

| File | Length | Sound | Problem on the site |
|---|---|---|---|
| `problem-worksheet.mp4` | 25.8 s | none | Tired of spending an hour making a music worksheet? |
| `problem-bells.mp4` | 22.1 s | none | Five minutes between classes isn't enough to reset your screen. |
| `problem-parts.mp4` | 29.5 s | app sound | Hard to listen when you're stuck plunking parts at the piano? |
| `problem-apps.mp4` | 27.2 s | app sound | Stop jumping between four apps just to run rehearsal. |
| `problem-home.mp4` | 21.1 s | app sound | Hard to get students practicing the right notes at home? |
| `problem-grading.mp4` | 23.9 s | none | Grading 100 recordings shouldn't take your whole weekend. |

**problem-worksheet.** Hook: *Spending an hour making one music worksheet?* Captions: Start from 25 ready-made worksheets · Open one. Every answer is already made. · Your own question? It fills in the wrong answers. · Print Versions A and B, answer key included. End card: Music worksheets in minutes, not an hour: A and B versions and an answer key.
Post caption: *An hour on one worksheet? Start from 25 ready-made ones (5 for choir), or type your own question and let it fill in the wrong answers. Print Versions A and B with the answer key already made. Free for your classroom: rehearsalmusic.com/ig*
Hashtags: #musictheory #musicteacher #musiced #theoryworksheets #choirteacher #bandteacher #middleschoolmusic #teacherresources #teachersofinstagram #musiceducation

**problem-bells.** Hook: *Five minutes between classes isn't enough to reset your screen?* Captions: Enter your bell schedule once… · …at the bell, a calm countdown to the next class · Then it switches classes by itself, all set up · Out sick? Your sub plan prints in one click. · Every period: agenda, notes and roster. End card: Your bell schedule runs the screen, and the sub plan writes itself.
Post caption: *Enter your bell schedule once. At the bell your screen counts down to the next class, then switches to it with the agenda, timer and slides ready. Out sick? Print a sub plan for every period in one click. Free: rehearsalmusic.com/ig*
Hashtags: #musicteacher #musicclassroom #banddirector #choirdirector #orchestrateacher #subplans #teacherhacks #classroomsetup #teachersofinstagram #musiced

**problem-parts** (app sound: the chorale with the altos turned up, looping and speeding up; then the warm-up piano). Hook: *Stuck plunking parts at the piano?* Captions: Drop in your score. Turn up the altos. · Solfege right under their notes · Loop just the tricky bars · Press play. It speeds up each time through. · You walk the room and listen · Warm-ups that play themselves · …and move up a key on their own. End card: Sectionals and warm-ups without an accompanist: you get to listen. The chorale is `marketing/sample-chorale.musicxml`, written for these reels.
Post caption: *No accompanist for sectionals? Drop in your score, turn up one part while the others play softly, loop the tricky bars and let it speed up each time. You get to walk the room and listen. Free: rehearsalmusic.com/ig*
Hashtags: #choirdirector #choirteacher #sectionals #musicteacher #musiced #solfege #vocalwarmup #choir #banddirector #teachersofinstagram

**problem-apps** (app sound: the drone, then the metronome). Hook: *Jumping between four apps just to run rehearsal?* Captions: Tuner and drone, one click · A metronome the back row can see · A recorder and a music-staff board · All on one screen · And draw right on top of it (a hand-drawn circle around the tempo). End card: Tuner, drone, metronome, recorder and board in one free screen.
Post caption: *Tuner, drone, metronome, recorder and a music-staff board, all on one screen, and you can draw right on top. One free tab instead of four apps: rehearsalmusic.com/ig*
Hashtags: #musicteacher #banddirector #orchestrateacher #choirdirector #tuner #metronome #musicclassroom #musiced #teachertips #teachersofinstagram

**problem-home** (app sound: Ode to Joy, a practice track, with the student's part chosen). Hook: *Students practicing the wrong notes at home?* Captions: Post practice tracks for your class · They pick their part; the rest play softly · …and hear the right notes, every time · Plus fun drills on any phone or Chromebook (Rhythm Rush). End card: Practice tracks and games students can use at home. · Students are always free · no student email needed.
Post caption: *Practice tracks so students hear their own part at home, and games like Rhythm Rush that work on any phone or Chromebook. No student email needed: rehearsalmusic.com/ig*
Hashtags: #musicteacher #practicetracks #musicpractice #banddirector #choirdirector #musiced #rhythm #musiceducation #middleschoolmusic #teachersofinstagram

**problem-grading.** Hook: *Grading 100 recordings all weekend?* Captions: Every recording is scored for you · Rhythm and pitch, scored separately · See every note, on time or not · You always have the final word (a grade of 90 typed in, plus a comment) · Set how strict it is with simple sliders. End card: Online Homework that grades itself. You always have the final word. · Free during launch · no card needed.
Post caption: *Students record or tap their part at home. Rehearsal scores rhythm and pitch separately, shows every note on the music, and you can change any grade. Free during launch, no card needed: rehearsalmusic.com/ig*
Hashtags: #musicteacher #onlinehomework #playingtests #musiced #choirdirector #banddirector #musicassessment #teachertips #gradingsucks #teachersofinstagram

Remake: `node marketing/reels-record.mjs problem-worksheet problem-bells problem-parts problem-apps problem-home problem-grading` (web server on :8765).

**Every reel:** a "Built for music teachers" badge at the top the whole time. The hook caption sits over the footage from the first frame. The footer reads *Rehearsal · rehearsalmusic.com/ig*. Each reel ends on a 3-second card: icon, *Rehearsal · Built for music teachers*, one line about the reel, and a gold **rehearsalmusic.com/ig** button with "Link in bio". The `/ig` short link counts visits from Instagram on our own server, without tracking scripts.

**Sound:** Reels 4, 6 and 10 carry the app's own sound, recorded with the video and in sync with it: the sight-singing example playing, the warm-up piano and chords, and the chorale's starting pitches and loop. Nothing else plays (no music track), so there's no copyright question. Sped-up shots are silent rather than chipmunk-fast. The other five are silent: add a quiet instrumental track from Instagram's library when you post, or leave them silent. Captions carry the whole message, so every reel still works with the sound off.

---

## Reel 1: "Who still hasn't turned it in?" (Online Homework)

**Hook (0–2 s):** close-up of an assignment's **Turned in: 2 of 4**, captioned *Who still hasn't turned it in?*

| Time | Shot | On-screen caption |
|---|---|---|
| 0–3 s | Assignments list, zoomed on **Turned in: 2 of 4**, then out to the whole assignment | Who **still** hasn't turned it in? |
| 3–6 s | Cursor clicks **Who hasn't?**: the Gradebook opens filtered to the 2 missing students | One click: **just the students who are missing** |
| 6–10 s | Back to Assignments, click **Copy link**: "Homework link copied." | Send them a link **straight to it** |
| 10–13 s | Student page from that link: sign in as a sample student and land on *5-Note Major Scale Warm-Up* | They sign in and **land right on it** |
| 13–17.5 s | **+ Theory worksheet** → Starter worksheets → *Treble clef note names* lesson with staff examples | Plus **theory worksheets**, ready to assign |
| 17.5–21 s | End card | — |

**End card:** Online Homework for music class: see who's missing, send the link. · Free during launch · no card needed · **rehearsalmusic.com/ig**

**Post caption:**
> Who still hasn't turned in their homework? 🎶
> Rehearsal shows "Turned in: 2 of 4" on every assignment. Tap "Who hasn't?" to see just the students who are missing, then copy a link that opens that homework for them right after they sign in. Theory worksheets are ready to assign too.
> Built for music teachers. Free during launch, no card needed. Link in bio → rehearsalmusic.com/ig

**Hashtags:** #musicteacher #musiced #choirdirector #banddirector #orchestrateacher #musiceducation #musictheory #teachersofinstagram #teachertips #onlinehomework

---

## Reel 2: "The bell rings…" (the class screen)

**Hook (0–2 s):** Band, period 2, on "Pack up". The bell rings and the screen switches by itself.

| Time | Shot | On-screen caption |
|---|---|---|
| 0–1 s | Band, period 2, agenda on "Pack up" | The bell rings… |
| 1–3.5 s | 9:45: the screen changes by itself to *Passing period · Next: Orchestra* | …and your screen **switches classes by itself** |
| 3.5–6 s | Orchestra, period 3: agenda, warm-up text, tabs | Agenda, timer, slides: **ready for each class** |
| 6–8.5 s | Click **Tuner & drone**: tuner needle and drone keyboard | Tuner and drone, **one click** |
| 8.5–13 s | Click **Metronome**, then Start: the big beat count runs 1-2-3-4 | A metronome **the back row can see** |
| 13–16.5 s | Open Recorder and Board, then **Open → Tile**: four tools on one screen | Board, recorder, **everything**… / …**on one screen** |
| 16.5–20 s | **Annotate**: a red check mark drawn over the tiled windows | And draw right on top of it |
| 20–23.5 s | End card | — |

**End card:** Your bell schedule, tuner, metronome, board and slides in one free screen. · Free for your classroom · works in the browser · **rehearsalmusic.com/ig**

**Post caption:**
> POV: the bell rings and your projector is already on the next class. 🔔
> Put your bell schedule in once. Rehearsal switches the agenda, timer and slides for each class, with a tuner and drone, a big metronome, a recorder and a staff-paper board one click away. Tile them on one screen and draw right on top.
> Built for music teachers. Free for your classroom, works in the browser. Link in bio → rehearsalmusic.com/ig

**Hashtags:** #musicteacher #banddirector #choirdirector #orchestrateacher #musiced #musicclassroom #teachersofinstagram #classroomsetup #teacherhacks #metronome

---

## Reel 3: "A new sight-reading example. Every time." (practice)

**Hook (0–2 s):** **New** clicked three times. Each click puts a fresh example on the staff.

| Time | Shot | On-screen caption |
|---|---|---|
| 0–2.5 s | Sight Reading tab, maximized: **New** clicked three times, a new example each time | A **new** sight-reading example. **Every time.** |
| 2.5–5 s | Click **Syllables**: solfege appears under the notes | Solfege or counts, **right under the notes** |
| 5–13.5 s | **Grade → Tap rhythm**: count-in, then taps land (one a little late) | Students tap it (or sing it)… |
| 13.5–16 s | Result card with a Rhythm score in the 90s: green dots on time, one orange (late) | …and **it's graded right away** |
| 16–18 s | **Score Practice** tab → **Try sample score (Ode to Joy)** | Practice your **concert music** too |
| 18–25 s | **Focus** on the Melody part, then **Play**: the playhead moves through the score | Turn up **one part**, the rest play softly |
| 25–28 s | End card | — |

**End card:** Sight reading with grading, score practice, warm-ups and more. · Free for your classroom · works in the browser · **rehearsalmusic.com/ig**

**Post caption:**
> A new sight-reading example every time, with solfege or counts right under the notes. 🎼
> Students tap the rhythm (or sing it) and it's graded right away: green is on time, orange is a little early or late. Then open your concert music, turn up one part, and practice along.
> Built for music teachers. Free for your classroom. Link in bio → rehearsalmusic.com/ig

**Hashtags:** #sightreading #sightsinging #musicteacher #choirdirector #banddirector #musiced #solfege #musictheory #musiceducation #teachersofinstagram

---

## Reel 4: "Still copying sight-singing from the same book?" (making and editing examples)

**Hook (0–2.4 s):** **New** clicked four times quickly. A fresh solfege example appears each time, under the caption *Still copying sight-singing from the same book?*

The comparison is fair and names no products: a sight-reading book, notation software and the whiteboard each get credit where they do well (a book is ready right away; notation software lets you set the key and edit notes). This reel doesn't show grading; with 2 parts on, the Grade button even turns off on its own.

| Time | Shot | On-screen caption |
|---|---|---|
| 0–2.4 s | Sight Reading tab, solfege showing: **New** ×4, a new example each click | Still copying sight-singing from **the same book**? |
| 2.4–5.7 s | Full-screen card: the usual ways, each with its catch: *A sight-reading book* (the same examples every year), *Notation software* (you write out every one yourself), *The whiteboard* (draw the staff, write it, erase it). Then: "There's a faster way." | (on the card) |
| 5.7–10.5 s | **Settings**: Key → G, Parts → 2 parts, then the two-part example | Pick your key, your range, **up to 3 parts** |
| 10.5–14 s | **Build**: tap do re mi fa sol mi re do and the notes appear | Or write your own: **tap the solfege** |
| 14–16.5 s | Click the 5th note, tap high do: it changes | Change a note? **Click it, pick a new one** |
| 16.5–21.5 s | **Play**: you hear do during the count-in ("hear do · start on do"), then the example plays as the playhead runs | Solfege under the notes. **Press Play and sing.** |
| 21.5–26 s | Full-screen card "How they compare" (table below) | (on the card) |
| 26–29.3 s | End card | — |

**Comparison card:**

| | Book | Notation software | Rehearsal |
|---|---|---|---|
| A new example every time | ✕ | ✕ | ✓ |
| Your key, range and parts | ✕ | ✓ | ✓ |
| Ready in seconds | ✓ | ✕ | ✓ |
| Change any note | ✕ | ✓ | ✓ |
| Solfege under the notes | Some | By hand | ✓ |
| Plays it for your singers | ✕ | ✓ | ✓ |

**End card:** Sight-singing in seconds: make it, change it, sing it. · Free for your classroom · works in the browser · **rehearsalmusic.com/ig**

**Post caption:**
> Still copying sight-singing out of the same book every year?
> In Rehearsal, pick your key, range and up to 3 parts, then click New for a fresh example every time. Want your own? Tap the solfege and the notes appear. Click any note to change it. Solfege shows right under the notes, and Play gives your singers do before they start.
> Built for music teachers. Free for your classroom, in any browser. Link in bio: rehearsalmusic.com/ig

**Hashtags:** #sightsinging #sightreading #choirdirector #choirteacher #solfege #musicteacher #musiced #musiceducation #choir #teachersofinstagram

---

## Reel 5: "Sick tomorrow?" (one-click sub plan)

**Hook (0–2 s):** a full-screen card: *5:45 AM. You're sick. The sub plan isn't written.*

| Time | Shot | On-screen caption |
|---|---|---|
| 0–1.9 s | Card | (on the card) |
| 1.9–3.8 s | App settings → Planning → Notes & print: today's lesson note for Choir is already written | Your lesson notes are **already here** |
| 3.8–5.5 s | Cursor on the **Sub plan for** date, then **Print sub plan** | Pick the day. **One click.** |
| 5.5–9.8 s | The printed sub plan scrolls by: important info, today's announcement, the schedule, then each period's warm-up, agenda, notes and roster | Every period: **warm-up, agenda, notes, roster** |
| 9.8–11.3 s | Back to the top of the page | Print it, or **save a PDF to email** |
| 11.3–14.6 s | End card | — |

**End card:** A sub plan for every period, in one click. · Free for your classroom · works in the browser · **rehearsalmusic.com/ig**

**Post caption:**
> Sick at 5:45 in the morning, and the sub plan isn't written.
> In Rehearsal, your lesson notes, agendas and warm-ups are already there. Pick the day and click Print sub plan: the bell schedule, today's announcements, and every period's warm-up, agenda, notes and roster, ready to print or save as a PDF.
> Built for music teachers. Free for your classroom. Link in bio: rehearsalmusic.com/ig

**Hashtags:** #musicteacher #subplans #substituteteacher #teachertips #musiced #choirdirector #banddirector #teacherlife #teachersofinstagram #teacherhacks

---

## Reel 6: "Your choir warm-up. Hands-free." (classroom piano)

**Hook (0–2.8 s):** **Start warm-up** pressed; the 5-note scale plays on the keys and the staff.

| Time | Shot | On-screen caption |
|---|---|---|
| 0–2.8 s | Piano & Warm-up, close on the keys and staff: Start, keys light up note by note | Your choir warm-up. **Hands-free.** |
| 2.8–5.7 s | It finishes the scale and moves from C to D♭ ("Key 2 of 15") | It **moves up a key** by itself |
| 5.7–9.8 s | Pattern → Rossini 9-Note Scale, then Zing-a-Mama, which plays | **26 warm-ups** to choose from |
| 9.8–13 s | Key → G major, then the I, IV, V7, I chord buttons light up the keys and sound | Or play it yourself: **chords in any key** |
| 13–14.9 s | 📌 pin: "Saved Piano & Warm-up to Choir" | **Pin it** to your class |
| 14.9–18.1 s | End card | — |

**End card:** A classroom piano that runs your choir warm-up for you. · Free for your classroom · works in the browser · **rehearsalmusic.com/ig**

**Post caption:**
> Lead the warm-up from the front of the room, not from behind the piano.
> Rehearsal's classroom piano has 26 choir warm-ups (5-note scales, Rossini, sirens, Zing-a-Mama and more). Press Start and it plays each one, moves up a key by itself, and shows the notes and vowels on the staff for everyone. Or play chords in any key yourself.
> Built for music teachers. Free for your classroom. Link in bio: rehearsalmusic.com/ig

**Hashtags:** #choirdirector #choirteacher #vocalwarmup #choirwarmups #musicteacher #musiced #solfege #choir #singing #teachersofinstagram

---

## Reel 7: "A theory worksheet in seconds" (worksheet builder)

**Hook (0–1.3 s):** the empty worksheet builder; the cursor opens *Notes and keys*.

| Time | Shot | On-screen caption |
|---|---|---|
| 0–1.3 s | Worksheet builder, question sets menu | A theory worksheet in **seconds** |
| 1.3–3.1 s | **+ Note names**: eight questions appear, each with its answer | The questions are made for you, **answers too** |
| 3.1–5.5 s | Tick **Ledger lines**, then **Make a new set** | Ledger lines? New set? **One click.** |
| 5.5–8.6 s | **+ Your own question**: type "Which dynamic means loud?", answer *forte*, then **Fill in wrong answers** | Your own question? **It fills in the wrong answers.** |
| 8.6–13.3 s | **Print / PDF…** → Versions: *A and B*, then Version B and the answer key | **A and B versions**, answer key included |
| 13.3–16.5 s | End card | — |

**End card:** Theory worksheets in seconds, with A and B versions and an answer key. · Free for your classroom · works in the browser · **rehearsalmusic.com/ig**

**Post caption:**
> Still whiting out last year's answers?
> Rehearsal's worksheet builder makes note names, key signatures, intervals, rhythm, terms and more, with the answers filled in. Add your own question and it suggests wrong answers for you. Print A and B versions with an answer key, ready in seconds.
> Built for music teachers. Free for your classroom. Link in bio: rehearsalmusic.com/ig

**Hashtags:** #musictheory #musicteacher #musiced #theoryworksheets #bandteacher #choirteacher #musiceducation #middleschoolmusic #teacherresources #teachersofinstagram

---

## Reel 10: "Altos, this one's for you." (score practice for sectionals)

The score is `marketing/sample-chorale.musicxml`, an original eight-bar SATB chorale written for this reel, so there's no copyright question.

| Time | Shot | On-screen caption |
|---|---|---|
| 0–1.6 s | Score Practice with the four-part chorale: **Focus** on Alto | Altos, **this one's for you.** |
| 1.6–3.2 s | **Solfege**: syllables appear under the alto line only | Solfege for **just their part** |
| 3.2–5 s | **Low → high**: each section's starting pitch | **Starting pitches** for every section |
| 5–7.2 s | Click measure 3, shift-click measure 6, **Loop** | Drill **just measures 3–6** |
| 7.2–13.5 s | Tempo shows **70%→100%** (speed up each repeat), then Play: the loop plays at real speed, close up, with the alto part loudest | Start slow. **It speeds up each time.** |
| 13.5–16.7 s | End card | — |

**End card:** Sectionals without an accompanist: focus a part, loop it, speed it up. · Free for your classroom · works in the browser · **rehearsalmusic.com/ig**

**Post caption:**
> Running sectionals without an accompanist?
> Open your concert music in Rehearsal, turn up one part so the others play softly, and give every section its starting pitch. Loop the measures that need work, start slow, and let it speed up a little each time. Solfege can be written in for just that part.
> Built for music teachers. Free for your classroom. Link in bio: rehearsalmusic.com/ig

**Hashtags:** #choirdirector #choirteacher #sectionals #choirrehearsal #musicteacher #musiced #solfege #choir #satb #teachersofinstagram

---

## Before posting

- **Cover frame:** use the hook frame (Reel 1: "Turned in: 2 of 4"; Reel 2: the passing-period clock; Reel 3: the solfege staff; Reel 5: the 5:45 AM card; Reel 6: the lit keys; Reel 7: the eight note-name questions; Reel 10: the alto line with solfege). Instagram's grid crops covers to 4:5, and the caption and footage fit inside that crop.
- **Pricing:** Reel 1 says "Free during launch · no card needed", matching rehearsalmusic.com/pricing (Online Homework is free during launch, with a 30-day free trial and no card). Don't quote the planned price in posts.
- **Accessibility:** paste the on-screen captions above into Instagram's alt text, and turn on auto-captions if you add a voiceover.

## Remaking the videos

After the app changes, start the local web server, then rebuild one or all reels:

```bash
python3 -m http.server 8765 -d web
```

```bash
node marketing/reels-record.mjs
```

```bash
node marketing/reels-record.mjs homework
```

- `marketing/reels-record.mjs` drives the web app with Playwright (from `tools/ui-tests/`) in Local Preview, on a set school-day time, so the sample bell schedule is running. It takes sharp 2× screenshots at each step, several a second while something moves. It also renders the captions, background and end card as HTML in the site's colors, and the scripts and captions for every reel are written in it.
- `marketing/reels-audio.mjs` records the app's own sound for the reels that play music (4, 6 and 10). Before the page loads, it sends everything the page plays through Web Audio to a recorder as well as the speakers, and stamps each moment of sound with the page clock. The recorder stamps its screenshots and clicks with the same clock, and waits in real time between shots, so the sound can be laid along the video: continuous where the video is, with short fades at cuts, silent on cards and sped-up shots, and evened out to a phone-friendly level. A wait done off camera (like the quiet beats before Reel 4's first note) is cut from the sound too. macOS's `afconvert` makes the AAC track.
- `marketing/reels-compose.swift` turns each recording into the final MP4 with AVFoundation, so no ffmpeg is needed. It adds smooth zooms, a cursor with click ripples, the caption fades and the end card, and puts in the sound track when there is one. The recorder builds it on first run into `marketing/reels/compose`.
- `PREVIEW=1,5,12 node marketing/reels-record.mjs homework` also saves those seconds as PNGs next to the video, so you can check them.
