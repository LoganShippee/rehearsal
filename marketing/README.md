# Rehearsal social media kit (draft)

Everything here is a draft for you to review and post yourself. Nothing has been posted.

- `README.md` (this file): the plan.
- `captions.md`: ready-to-post captions for YouTube, TikTok, Instagram, Facebook and Reddit.
- `storyboards.md`: five short videos (15 to 45 seconds), shot by shot.
- `posts/posts.html`: the image designs. Open it in a browser to see all of them.
- `images/`: the same designs as PNG files at each platform's size, ready to upload.
- `screens/`: fresh screenshots of the current app that the designs use.

To refresh after the app changes (both use Playwright from `tools/ui-tests`):

```bash
python3 -m http.server 8765 -d web
```

```bash
node marketing/capture.mjs
```

```bash
node marketing/render.mjs
```

`capture.mjs` takes new screenshots from the local web version (each shot in a clean browser profile, first-run tour closed), and `render.mjs` re-exports every card in `posts.html` to `images/`.

## Who we're talking to

Music teachers: choir, band and orchestra directors, and general music teachers, mostly K–12 in the US. They teach five or six classes a day, have a few minutes between periods, and are tired of juggling a tuner app, a metronome app, slides, YouTube and a timer on one projector.

What they care about, in their words:
- "I don't have time to set this up." → It switches classes by bell schedule on its own.
- "Is it free? Will my district let me?" → Classroom tools are free. No student email. No ads, no tracking.
- "Does it work on my school laptop / Chromebook / iPad?" → Browser, Mac and Windows.
- "Will it actually help rehearsal?" → Score player with one part louder, loops, tuner, warm-ups, sight reading with grading.

## The message

Lead with: **Built for music teachers.** Then: **Your whole rehearsal room on one free screen.**

"Built for music teachers" goes on every image (the badge at the top), in every bio, and in the first line or sign-off of every caption and video end card. It's what sets Rehearsal apart from general classroom-screen tools: those have a timer, but no transposing tuner, score player, choir warm-ups or theory worksheets. Say "music teachers" or name the room (choir, band, orchestra, general music), never just "teachers".

Three proof points, rotated through every post:
1. **It runs itself.** Bell schedule in once; classes, agendas, timers and tabs switch on their own.
2. **Everything music class needs in one place.** Tuner and drone, big metronome, recorder, score player, warm-ups, Solfege Board, worksheets.
3. **Free and school-safe.** Free for your classroom, works in the browser, no student email, no ads or tracking.

Tone: one teacher talking to another. Short sentences, plain words, a little humor about real classroom moments (the 4-minute passing period, the kid who asks for the tuning note again). No "revolutionary", "AI-powered", "game-changer" or app jargon.

## Platforms and links

Always use the short link that matches the platform, so visits are counted by source on our own server (no pixels or tracking scripts):

| Platform | Link | What works there | Role |
|---|---|---|---|
| YouTube | `rehearsalmusic.com/yt` | 2–5 min how-to videos, Shorts | Search: "classroom timer for band", "choir sight reading app". Long shelf life. |
| TikTok | `rehearsalmusic.com/tiktok` | 15–45 s screen + classroom clips | Reach new teachers. Link goes in bio. |
| Instagram | `rehearsalmusic.com/ig` | Reels (reuse TikToks), carousels, stories | Teachers save and share carousels. Link in bio + story link sticker. |
| Facebook | `rehearsalmusic.com/fb` | Posts in your own page; share in teacher groups only where the group's rules allow it | Choir/band director groups are where teachers ask "what app do you use for…?" |
| Reddit | `rehearsalmusic.com/reddit` | Honest "I built this" text posts and helpful comments | r/MusicEd, r/Choir, r/band, r/Teachers. Read each sub's self-promotion rules first; lead with the problem, admit it's yours. |

## Cadence (one person, about 2 hours a week)

| | Mon | Tue | Wed | Thu | Fri |
|---|---|---|---|---|---|
| TikTok + Reels (same video) | | ✓ | | ✓ | |
| Instagram post / carousel | ✓ | | | | |
| Facebook page post | | | ✓ | | |
| YouTube | Short every week (reuse the TikTok); one longer how-to every 2 weeks | | | | |
| Reddit | At most once a month per subreddit; answer questions any time | | | | |

Timing: teachers scroll before school (6–7:30am), at lunch, and in the evening (7–9pm). Sunday evenings are good for "get ready for the week" posts. Plan around the school year:
- **Late July – August:** back-to-school setup (bell schedules, sub plans). Biggest push of the year.
- **September – October:** first concerts, sight-reading, tuning.
- **November – December:** concert season, sub plans for winter break.
- **January:** "new semester, new setup".
- **March – May:** festival / contest prep, sight-reading, recordings.

Batch it: film 4 short videos in one sitting (screen recordings in Rehearsal plus a few phone clips of a projector), and schedule them with each app's own scheduler.

## What to measure

Counts only, from what we already have: the per-source visit counts behind the short links (`tools/metrics.sh` / the monitor dashboard), plus each platform's own view and follower numbers. Check once a month: which link brings visits, which topic (schedule, tuner, score player, worksheets) gets saved and shared, then make more of that.

## Before posting

- Screenshots in `screens/` are fresh captures of the current web version with its built-in sample class only. If you film new clips, use the demo classes and Test Student; never show real student names, codes or recordings.
- Install-warning wording: until the Mac and Windows apps are signed, lead with the browser version (app.rehearsalmusic.com, nothing to install) and don't promise "no warnings" on the downloads.
- Prices: say "free for your classroom" and "Online Homework is free during launch". Don't quote the later price in ads unless you want to.
