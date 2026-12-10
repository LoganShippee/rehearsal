# Instagram Reels: plans for 10 more

Reels 5, 6, 7 and 10 are now made (videos in `marketing/reels/`, final scripts and captions in `marketing/reels.md`); the other six are still plans. Nothing is posted. They follow the same format as the four finished reels in `marketing/reels.md`. Each one is vertical (1080×1920), 20–28 seconds long, and about one feature. The hook caption is on screen from the first frame. The "Built for music teachers" badge stays at the top. The reel ends on the 3-second card with the gold **rehearsalmusic.com/ig** button, and the captions carry the message with the sound off.

Each plan can be recorded with `marketing/reels-record.mjs` in Local Preview (`?demo=1`), so every name and class on screen is sample data. Add a function to `REELS` and use the same `Reel` helpers (`caption`, `click`, `burst`, `htmlCard`, `finish`).

## Posting order

| # | Reel | Feature | Who it's for | Why this spot |
|---|---|---|---|---|
| 5 | "Sick tomorrow?" | One-click sub plan | Every music teacher | Fixes a problem teachers dread, and it's quick to understand |
| 6 | "Warm-ups, hands-free" | Classroom piano + warm-up sequencer | Choir | You can teach while it plays |
| 7 | "Theory worksheet, answer key included" | Worksheet builder, print A and B | Everyone | Saves real planning time |
| 8 | "Play it back to them" | Recorder: mark, loop, slow down, A/B | Band, orchestra, choir | Shows a rehearsal habit, not just a tool |
| 9 | "Tune the whole band from the projector" | Tuner (transposing) + drone | Band, orchestra | Quick visual payoff |
| 10 | "Altos, your part only" | Score practice for sectionals | Choir | Goes deeper than Reel 3 |
| 11 | "Can they hear it before they see it?" | Solfege board + Mystery echo | Elementary, choir | Shows a game the class plays together |
| 12 | "Your screen said 'Pack up'. You didn't." | Automations and daily routines | Everyone | A follow-up to Reel 2 (the class screen runs itself) |
| 13 | "How close is the concert?" | Calendar + Progress tracker | Ensemble directors | Good to post a few weeks before concert season |
| 14 | "Rhythm practice they ask to play" | Rhythm Rush | Elementary, middle school | Ends the set on something fun |

Space them 2–3 days apart, and post Online Homework (Reel 1) again between them when there's news about it.

---

## Reel 5: "Sick tomorrow?" (one-click sub plan)

**Made:** `marketing/reels/subplan.mp4` (14.6 s). The final cut skips the "usual way" card to keep it fast; see `marketing/reels.md`.

**Hook (0–2 s):** a phone alarm style card: *5:45 AM. You're sick.*, then a cut to the app.

| Time | Shot | On-screen caption |
|---|---|---|
| 0–2 s | Full-screen card, dark: *5:45 AM. You're sick.* | (on the card) |
| 2–4.5 s | Card: the usual way: *Type up every class. The schedule. Who's in each one. Where the music is.* | The usual way: **an hour of typing** |
| 4.5–8 s | App settings → Planning → **Notes & print**: today's class notes already filled in | Your class notes are **already here** |
| 8–10 s | Pick tomorrow's date next to **Sub plan for**, click **Print sub plan** | Pick the day. **One click.** |
| 10–17 s | The print preview scrolls down slowly: date and bell schedule, Today (events), Schedule, then each period's warm-up, agenda with minutes, plan notes and roster | Every period: **warm-up, agenda, notes, roster** |
| 17–20 s | "Save as PDF" in the print window | Print it, or **save a PDF to email** |
| 20–23 s | End card | — |

**End card:** A sub plan for every period, in one click. · Free for your classroom · works in the browser · **rehearsalmusic.com/ig**

**Post caption:**
> Sick at 5:45 in the morning, and the sub plan isn't written.
> In Rehearsal, your class notes, agendas and warm-ups are already there. Pick the day and click Print sub plan: the bell schedule, today's events, and every period's warm-up, agenda, notes and roster, ready to print or save as a PDF.
> Built for music teachers. Free for your classroom. Link in bio: rehearsalmusic.com/ig

**Hashtags:** #musicteacher #subplans #substituteteacher #teachertips #musiced #choirdirector #banddirector #teacherlife #teachersofinstagram #teacherhacks

**Recording notes:** viewport 1100×860. In Local Preview, write short plan notes for each class first (they print as "(none)" when empty), using `page.evaluate` on `S.classes[i].notes[key]`, or by typing into Notes & print so it shows on screen. The print window opens a new page: catch it with `context.waitForEvent('page')` and screenshot that page in a few steps while scrolling. The "Save as PDF" shot depends on the system print dialog, which Playwright can't show, so cover it with the caption on the preview instead. Check that the sample roster names are clearly made up before recording.

---

## Reel 6: "Warm-ups, hands-free" (classroom piano)

**Made:** `marketing/reels/warmups.mp4` (17.2 s). There are 26 warm-ups now, not 12; the final captions in `marketing/reels.md` say 26.

**Hook (0–2 s):** the warm-up sequencer already playing, the staff moving up a half step, captioned *Your choir warm-up. Hands-free.*

| Time | Shot | On-screen caption |
|---|---|---|
| 0–2.5 s | Piano window, sequencer running: keys light up, staff moves to the next key | Your choir warm-up. **Hands-free.** |
| 2.5–5.5 s | Open the warm-up list: 5-note scale, Rossini 9-note scale, thirds, Zing-a-Mama, staccato triad, siren… | **26 warm-ups** ready to go |
| 5.5–10 s | Pick one, press Start: the V7 → I chords play between keys, keys light up | It **moves up a key by itself**, chords and all |
| 10–13 s | Zoom on the staff: notes with solfege under them | The notes and **solfege on screen** |
| 13–17 s | Click **Keys**, then play a I–IV–V with the quick chord buttons | Or play it yourself: **chords in any key** |
| 17–20 s | Click 📌 to pin the piano as a class tab | **Pin it** to the class |
| 20–23 s | End card | — |

**End card:** A classroom piano that runs your warm-up for you. · Free for your classroom · works in the browser · **rehearsalmusic.com/ig**

**Post caption:**
> Lead the warm-up from the front of the room, not from behind the piano.
> Rehearsal's classroom piano has 26 choir warm-ups (5-note scale, Rossini, thirds, Zing-a-Mama, sirens and more). Press Start and it plays each one, moves up a key with the chords in between, and shows the notes with solfege for everyone to see.
> Built for music teachers. Free for your classroom. Link in bio: rehearsalmusic.com/ig

**Hashtags:** #choirdirector #choirteacher #vocalwarmup #choirwarmups #musicteacher #musiced #solfege #choir #singing #teachersofinstagram

**Recording notes:** ＋ Open → **Piano** (`web/tools.js`, "Warm-up sequencer"). Viewport 1100×860. While the sequencer runs, use `burst()` for 6–8 seconds so the moving staff and lit keys look smooth. The video is silent, so the post should use the piano's own audio added afterwards (record it from the app on the Mac with QuickTime) or a quiet track.

---

## Reel 7: "Theory worksheet, answer key included" (worksheet builder)

**Made:** `marketing/reels/worksheet.mp4` (16.5 s). The final cut has no symbol bank or online-assign shot; see `marketing/reels.md`.

**Hook (0–2 s):** a printed worksheet page sliding in next to its answer key, captioned *A theory worksheet. Answer key included. 30 seconds.*

| Time | Shot | On-screen caption |
|---|---|---|
| 0–2.5 s | Print preview: worksheet page and answer key page side by side | A theory worksheet. **Answer key included.** |
| 2.5–5 s | Card, the usual way: *Copy last year's sheet. White-out the answers. Retype it for 2nd period.* | (on the card) |
| 5–9 s | `worksheet-builder.html`: open **Notes and keys**, add *Note names (treble)* and *Key signatures* | Pick a topic, **the questions are made for you** |
| 9–14 s | **Your own question** → type "What does *forte* mean?", then **Fill in wrong answers**: piano, mezzo forte, fortissimo appear | Your own question? **It fills in the wrong answers** |
| 14–16 s | **+ Add a symbol**, search "fermata", click it: it appears under the question | Any symbol, **search by name** |
| 16–21 s | Print: tick *Versions A and B* and *Answer key page*, the preview shows Version A, Version B, key | **A and B versions** so no one copies |
| 21–24 s | (optional) *Assign online* button, if Online Homework is on | Or assign it online: **it grades itself** |
| 24–27 s | End card | — |

**End card:** Theory worksheets in seconds, with A and B versions and an answer key. · Free for your classroom · works in the browser · **rehearsalmusic.com/ig**

**Post caption:**
> Still whiting out last year's answers?
> Rehearsal's worksheet builder makes note names, key signatures, intervals, rhythm, terms and more, with new questions every time. Add your own question and it fills in believable wrong answers for you. Print A and B versions with an answer key, or assign it online and let it grade itself.
> Built for music teachers. Free for your classroom. Link in bio: rehearsalmusic.com/ig

**Hashtags:** #musictheory #musicteacher #musiced #theoryworksheets #bandteacher #choirteacher #musiceducation #middleschoolmusic #teacherresources #teachersofinstagram

**Recording notes:** open `http://localhost:8765/worksheet-builder.html` in its own page (viewport 1100×900). The print options are in `web/ws-print.js` (versions, answer key, name line). Check the exact labels on screen before writing the selectors. "Fill in wrong answers" works with no internet, so the result is the same every run. Say "it grades itself" only if Online Homework is shown: printed sheets aren't graded.

---

## Reel 8: "Play it back to them" (recorder)

**Hook (0–2 s):** a waveform with a few markers on it and one section looping, captioned *"We sounded fine." Play it back to them.*

| Time | Shot | On-screen caption |
|---|---|---|
| 0–2.5 s | Recorder player: waveform with markers, a looped section highlighted | "We sounded fine." **Play it back to them.** |
| 2.5–5 s | Recorder window: mic level meter, choose *Count-in + click* | Count them in, **with a click if you want** |
| 5–9 s | Recording: live waveform grows, press **Mark** twice (markers drop in) | Press **M** to mark the spots you'll fix |
| 9–12 s | Stop: *Keep this recording?* | — |
| 12–16 s | Drag across the waveform to loop measures, set speed **0.75×** | **Loop it. Slow it down.** |
| 16–20 s | Saved recordings: pick two takes, **A/B** | Today vs. last week: **A/B** |
| 20–23 s | End card | — |

**End card:** Record, mark, loop and compare, right from the class screen. · Free for your classroom · works in the browser · **rehearsalmusic.com/ig**

**Post caption:**
> "We sounded fine." Play it back to them.
> Rehearsal's recorder counts your group in (with a click if you want), lets you press M to mark the spots to fix, then loops any section at 0.75× or 0.5×. Compare two takes with A/B to hear how much they've improved.
> Built for music teachers. Free for your classroom. Link in bio: rehearsalmusic.com/ig

**Hashtags:** #banddirector #orchestrateacher #choirdirector #musicteacher #musiced #rehearsaltips #recordyourself #musicpractice #teachersofinstagram #musiceducation

**Recording notes:** the headless browser has no microphone. Before the page loads, `page.addInitScript` can replace `navigator.mediaDevices.getUserMedia` with a stream from an `AudioContext` (an oscillator with a changing volume through a `MediaStreamDestination`). That way the meter and waveform move like a real group is playing, and the app itself is unchanged. This hasn't been tried yet, so test it first. If it doesn't work, record this reel on the Mac with QuickTime screen recording and a real group (with permission, and no students' faces or names). Make the A/B shot with two saved takes recorded one after the other.

---

## Reel 9: "Tune the whole band from the projector" (tuner and drone)

**Hook (0–2 s):** the full-screen tuner needle settling into green with the ✓ glow, captioned *Tune the whole band from the projector.*

| Time | Shot | On-screen caption |
|---|---|---|
| 0–2.5 s | Full-screen tuner: needle slides to center, turns green, locks with ✓ | Tune the whole band **from the projector** |
| 2.5–6 s | Needle sharp (red/yellow), then in tune (green); the pitch trace below | **Green means in tune.** Everyone can see it. |
| 6–10 s | Settings: switch **Concert → B♭**: the note name changes for the same pitch | Shows the note **your instrument reads**: B♭, E♭, F |
| 10–15 s | Drone: one-octave keyboard, pick a chord button, chord notes light up | A drone, a 5th, or **the whole chord** |
| 15–18 s | Change the sound: organ → strings, turn on *pure intervals* | Tune to **pure intervals** |
| 18–21 s | End card | — |

**End card:** A tuner the back row can read, and a drone to tune chords to. · Free for your classroom · works in the browser · **rehearsalmusic.com/ig**

**Post caption:**
> A tuner the back row can actually see.
> Rehearsal's tuner goes full screen, turns green and locks in when the note is in tune, and shows names for concert pitch, B♭, E♭ and F instruments. The drone plays one note, a 5th or a whole chord, with pure intervals if you want them.
> Built for music teachers. Free for your classroom. Link in bio: rehearsalmusic.com/ig

**Hashtags:** #banddirector #orchestrateacher #tuning #intonation #musicteacher #musiced #bandteacher #highschoolband #middleschoolband #teachersofinstagram

**Recording notes:** this uses the same fake microphone as Reel 8. Here it's a steady oscillator that glides from about +30 cents to 0 at A4 (440 Hz), so the needle settles and locks. Use `burst()` while the needle moves. Check that the full-screen button works in the headless page; if it doesn't, maximize the window instead. Only a pure sine tone has been tried with `grade.js`'s pitch detection, so check the tuner reads it before the full recording.

---

## Reel 10: "Altos, your part only" (score practice for sectionals)

**Made:** `marketing/reels/sectionals.mp4` (15.7 s) with `marketing/sample-chorale.musicxml`, an original SATB chorale. It loops measures 3–6 (the first line of music once solfege is on); see `marketing/reels.md`.

**Hook (0–2 s):** a choral score with one part loud and the others faded, captioned *Altos, this one's for you.*

| Time | Shot | On-screen caption |
|---|---|---|
| 0–2.5 s | A four-part score, **Focus** on Alto | Altos, **this one's for you.** |
| 2.5–5.5 s | 🔔 Starting pitches: each section's first note plays, low to high | **Starting pitches** for every section |
| 5.5–9 s | Click measure 5, shift-click measure 8: highlighted in blue, press 🔁 Loop | Drill **just measures 5–8** |
| 9–13 s | Loop runs; tempo stepper shows 80% | Start **slow**… |
| 13–17 s | Turn on *speed up each repeat*: the % climbs 80 → 85 → 90 | …and it **speeds up each time** |
| 17–20 s | **Solfege** on: syllables under the alto line | Solfege or counts, **written in for you** |
| 20–23 s | 🗂 Classes: tick Choir: a 🎹 Scores tab appears | Keep it **on your class screen** |
| 23–26 s | End card | — |

**End card:** Sectionals without the piano: focus a part, loop it, speed it up. · Free for your classroom · works in the browser · **rehearsalmusic.com/ig**

**Post caption:**
> Running sectionals without an accompanist?
> Open your concert music in Rehearsal (MusicXML or MuseScore), focus one part so the others play softly, and give every section its starting pitch. Loop any measures, start slow and let it speed up a little each time. Solfege and counts can be written in for you.
> Built for music teachers. Free for your classroom. Link in bio: rehearsalmusic.com/ig

**Hashtags:** #choirdirector #choirteacher #sectionals #choirrehearsal #musicteacher #musiced #solfege #choir #satb #teachersofinstagram

**Recording notes:** needs a four-part SATB MusicXML that is public domain or one we wrote ourselves (not the Ode to Joy melody sample). Put it in the scratchpad and load it through the file input; don't add it to `web/demo/` unless asked. Use the persistent profile, as Reel 3 does, because saving the file needs IndexedDB. Selectors: `[data-sp="focus"]:visible`, Loop and tempo in `web/score.js`. "MuseScore files" works only in the Mac app, so the caption says "MusicXML or MuseScore" and the video shows MusicXML.

---

## Reel 11: "Can they hear it before they see it?" (Solfege board)

**Hook (0–2 s):** Mystery echo: the board plays a hidden pattern, the cells show "?", captioned *Can they sing it back before they see it?*

| Time | Shot | On-screen caption |
|---|---|---|
| 0–2.5 s | Solfege board, Mystery echo: hidden pattern plays, "?" marks | Can they sing it back **before they see it?** |
| 2.5–4.5 s | Click to reveal: *do mi sol mi do* lights up with hand signs | Click: **the answer appears** |
| 4.5–8 s | Pitch ladder with all the **Curwen hand signs** | Every **Curwen hand sign**, big on the screen |
| 8–11 s | Switch scale: Major → Minor → Pentatonic | Major, minor, **pentatonic**, chromatic |
| 11–14 s | Keyboard play `1–8`: do re mi up the ladder, each lights up with its color | Play it from your **computer keyboard** |
| 14–17 s | Recent echo trail: click one to replay it | **Replay** any pattern in one click |
| 17–20 s | Grid view with Boomwhacker colors | Boomwhacker colors, or **plain** |
| 20–23 s | End card | — |

**End card:** A projectable solfege ladder with hand signs and a mystery echo game. · Free for your classroom · works in the browser · **rehearsalmusic.com/ig**

**Post caption:**
> Echo games, but they can't peek.
> Rehearsal's Solfege board plays a hidden pattern for your class to sing back, then shows the answer with Curwen hand signs. Switch between major, minor, pentatonic and chromatic, play it from your keyboard, and replay any recent pattern in one click.
> Built for music teachers. Free for your classroom. Link in bio: rehearsalmusic.com/ig

**Hashtags:** #kodaly #solfege #curwenhandsigns #elementarymusic #generalmusic #musicteacher #musiced #choirteacher #boomwhackers #teachersofinstagram

**Recording notes:** ＋ Open → **Solfege board** (`web/tools.js`, "Mystery echo"). Use the toolbar's ＋ Open menu the same way Reel 2 does, then maximize the window. Find the exact data attributes for scale, Mystery echo and reveal before recording. Use `page.keyboard.press('1')…('8')` for the keyboard shot.

---

## Reel 12: "Your screen said 'Pack up'. You didn't." (automations)

**Hook (0–2 s):** the class screen shows a big *Pack up* message and a 3-minute timer that started on its own, captioned *Your screen said "Pack up." You didn't touch it.*

| Time | Shot | On-screen caption |
|---|---|---|
| 0–2.5 s | Present screen at 3 minutes before the bell: the message and timer appear by themselves | Your screen said "Pack up." **You didn't touch it.** |
| 2.5–6 s | Edit class → ⚡ Automations: the list *2 min after start: show warm-up · 3 min before end: message "Pack up" + 3-minute timer* | Set it once **for each class** |
| 6–10 s | Add one: *5 min after start → switch to the Slides tab* | Switch tabs, start a timer, **play a sound** |
| 10–14 s | Clock jumps to 5 minutes after start: the tab switches itself | — |
| 14–18 s | App settings → Daily routines: *8:00 AM, Mon–Fri: play morning music* | Or at a set time **every day** |
| 18–21 s | Calendar day set to *Early release*: the bell schedule changes | Early release? **The schedule changes too.** |
| 21–24 s | End card | — |

**End card:** Set it once, and the class screen keeps the routine for you. · Free for your classroom · works in the browser · **rehearsalmusic.com/ig**

**Post caption:**
> Set your routine once, and the class screen runs it.
> Rehearsal's automations happen a set number of minutes after class starts or before it ends: show a message, start a timer, play a sound, switch to your slides, or move the agenda forward. Daily routines run at a set time on the days you pick, and special days like early release change the bell schedule.
> Built for music teachers. Free for your classroom. Link in bio: rehearsalmusic.com/ig

**Hashtags:** #musicteacher #classroommanagement #classroomroutines #teacherhacks #musiced #banddirector #choirdirector #teachertips #classroomsetup #teachersofinstagram

**Recording notes:** set the time with `page.clock.setSystemTime` on a school day (Tue 2026-12-08), as Reel 2 does, starting just before "3 minutes before end". Add the automations on screen through Edit class → ⚡ Automations (that's the shot), then move the clock forward and wait for `tick()`. Check whether the demo data already has automations first, so the list isn't cluttered.

---

## Reel 13: "How close is the concert?" (Calendar and Progress tracker)

**Hook (0–2 s):** the Progress tracker with three pieces: one red, one yellow, one green, captioned *How close is your concert, really?*

| Time | Shot | On-screen caption |
|---|---|---|
| 0–2.5 s | Progress tracker: red / yellow / green lights for three pieces | How close is your concert, **really?** |
| 2.5–6 s | Check off steps on a yellow piece: the bar fills, it offers green | Check off steps, **watch it fill** |
| 6–9 s | Rename the labels: *Not yet / Getting there / Concert ready* | Red, yellow, green: **your words** |
| 9–13 s | Calendar: the concert date in gold, labeled *Concert*, days off greyed | **The whole month** on one screen |
| 13–17 s | Click a day: set a special bell schedule, add a note "Dress rehearsal 6pm" | Click a day to **change its schedule** |
| 17–20 s | 📌 pin the tracker to the class: it shows as a tab during rehearsal | **Show it to the class** |
| 20–23 s | End card | — |

**End card:** Concert prep they can see: a progress tracker and calendar on your class screen. · Free for your classroom · works in the browser · **rehearsalmusic.com/ig**

**Post caption:**
> Is the spring concert going to be ready? Put it on the screen.
> Rehearsal's progress tracker gives every piece a light: red if you haven't started, yellow if you're still working, green when it's concert ready. Check off steps and watch it fill. The calendar shows concert days, special schedules and days off.
> Built for music teachers. Free for your classroom. Link in bio: rehearsalmusic.com/ig

**Hashtags:** #concertseason #banddirector #choirdirector #orchestrateacher #musicteacher #musiced #springconcert #winterconcert #rehearsal #teachersofinstagram

**Recording notes:** ＋ Window → Progress tracker and Calendar (or ⋯ in the toolbar). Add three pieces with public-domain titles (*Ode to Joy*, *Simple Gifts*, *Shenandoah*) on screen, or beforehand with `page.evaluate` so the first shot is ready. Set the clock 2–3 weeks before a made-up concert date. Post it in late October or late March.

---

## Reel 14: "Rhythm practice they ask to play" (Rhythm Rush)

**Hook (0–2 s):** a fast cut of Rhythm Rush mid-game, beat dots lighting up, captioned *Rhythm practice they'll ask to play.*

| Time | Shot | On-screen caption |
|---|---|---|
| 0–2.5 s | Game in progress: written rhythm, beat dots lighting up, a hit lands | Rhythm practice **they'll ask to play** |
| 2.5–6 s | World menu: the 8 worlds | **8 worlds** to work through |
| 6–10 s | Pick a groove style; the round starts with a count-in | Real grooves, **not just a click** |
| 10–15 s | Taps land: most on time, one late; score climbs | Tap it, or use the **keyboard** |
| 15–18 s | Round result | — |
| 18–21 s | Student homework page, **Practice** → Rhythm Rush | Students can play it **at home** too |
| 21–24 s | End card | — |

**End card:** A rhythm reading game for your students, free in the browser. · **rehearsalmusic.com/ig**

**Post caption:**
> Rhythm reading practice your students will ask to play.
> Rhythm Rush is a reading game in Rehearsal: 8 worlds, simple and compound meters, real groove styles, and a beat you can see under the music. It works with a tap or a keyboard, on a projector or at home.
> Built for music teachers. Free in the browser. Link in bio: rehearsalmusic.com/ig

**Hashtags:** #elementarymusic #generalmusic #rhythm #musicgames #musicteacher #musiced #middleschoolmusic #kodaly #musiceducation #teachersofinstagram

**Recording notes:** open `http://localhost:8765/rhythm-rush.html` directly (viewport 960×900). It's in ＋ Open only in the web version; the Mac and Windows apps link to the web version, so "free in the browser" is accurate. Send the taps the same way as the Tap shot in Reel 3: scheduled keydown events in the page, with one a little late. Check the exact wording of the worlds and groove menus on screen before writing captions.

---

## Notes for all ten

- **Claims:** every caption describes something in the app today (checked against the README and the code). Don't add numbers that aren't there. If a feature changes before recording, fix the caption first.
- **No competitor names.** The "usual way" cards (Reels 5 and 7) compare with habits, not products, as Reel 4 does.
- **Microphone reels (8 and 9):** test the fake-microphone trick first. If it doesn't work, these two should be screen recordings from the Mac app instead.
- **Sound:** all ten are silent from the recorder. Reels 6, 9 and 11 are much better with the app's own sound, so add it afterwards or record those three on the Mac.
- **Students:** only made-up sample names. Any real classroom footage needs permission and no faces or names.
