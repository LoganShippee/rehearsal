# Plan: Scan & Fix in the browser

**Status:** December 21, 2026. Logan approved the laptop part of step 1. Nothing is built into the app.

**Goal:** a teacher opens Rehearsal in a browser, picks a PDF and fixes the result. They install nothing, and Logan runs no scan server.

## The short version

- **It looks possible on ordinary laptops.** Several small public projects already run homr, the music reader in our scan prototype, entirely in a browser.
- **It can't be promised yet on weak Chromebooks or iPads.** Reading a page takes about 1.6 to 2 GB of memory, and we found no published test on either kind of device.
- **Scanned lyrics are the weakest part.** The prototype reads them with Apple Vision, which web pages can't use.
- **Start with a small throwaway test on real devices.** Its results decide whether we build the rest.

## What "no download" and "no hosting" mean here

| Wish | What really happens |
|---|---|
| No download | Nothing to install. The browser does fetch about 130 to 190 MB the first time a teacher scans, then keeps it. It may need fetching again if the browser clears its storage. |
| No hosting | No scan server to run or pay for by the page. The reader's files still sit on Cloudflare Pages as ordinary website files, like the rest of the app. |

One clear benefit is that the music never leaves the teacher's computer.

## How it would work

1. The teacher opens Scan & Fix and picks pages, using the PDF preview we already have.
2. The first time only, a progress bar shows the reader being fetched, with its size stated beforehand.
3. homr reads the notes one page at a time, in the background.
4. Lyrics come from the PDF's own text when it has any. Otherwise a lyric reader looks at the picture.
5. Our code joins the pages, sorts the voices and attaches the lyrics.
6. The current Fix screen opens. Everything from this point on already runs in the browser.

## What we reuse and what is new

| Part | Today | In the browser | Work |
|---|---|---|---|
| PDF preview, fixing, flags, playback, export | Browser code | The same code | None expected |
| Reading notes | homr in Python | homr's models through ONNX Runtime Web | Adapt an existing port |
| Finding staves | homr with OpenCV | Included in the port | Check it against our scores |
| Joining pages, voices, lyric matching | About 3,700 lines of our Python | See decision 2 | **The largest piece** |
| Lyrics in digital PDFs | pypdfium2 | pdf.js, already in the app | Small |
| Lyrics in scans | Apple Vision | See decision 1 | Medium, uncertain quality |

**Starting point:** [claudiamatosa/homr-web](https://github.com/claudiamatosa/homr-web). Of the ports checked, it is the one confirmed to keep homr's permission for use inside an app that isn't open source. It is new and barely used, so we would keep our own copy. It also needs updating or checking against homr 1.0.0, the version we use now.

**Also worth studying:** [PartPracticePlayer](https://github.com/ktkwmr/PartPracticePlayer), a choir practice app that runs homr in the browser. It shrank two of the models considerably and reports the same results on its six test scores.

## Decisions the test should settle

**1. Which lyric reader?** Run both on the same scans and compare them with Apple Vision.

| Reader | For | Against |
|---|---|---|
| Tesseract | About 2 MB, proven in browsers, open license | Weak on sung lyrics: 68 to 77% of syllables in one small Audiveris test |
| RapidOCR | Neural reader, already shown running in a browser | About 32 MB more, and unmeasured on lyrics |

If neither is good enough, launch with notes plus lyrics from digital PDFs, and say plainly that scanned lyrics must be typed.

**2. How do we move our own Python?**

- **Run it as is** with Pyodide, which is Python for the browser. There would be one copy to maintain, but a bigger download and more memory. The page-joining file uses only standard Python, so it's a good first trial.
- **Rewrite it in JavaScript.** Lighter for teachers, but slower to build, and two copies could drift apart while the Mac service exists.

Try Pyodide first. Rewrite only if it's too heavy.

## Steps

Each step stops for a go-ahead before the next one starts.

### Step 1. Throwaway test

Build a bare test page outside `web/`, with no design and no changes to the app. Use about 12 scores from the practice library: clean PDFs, real hymn editions, shared-staff SATB, piano accompaniment and photocopies.

Test on a normal teacher laptop, a 4 GB school Chromebook and a school iPad. Record time per page, peak memory, whether the tab reloads, and accuracy.

| Check | Pass |
|---|---|
| Notes and rhythms | Within 2 points of the current homr service on the same scores |
| Speed on a teacher laptop | 60 seconds a page or less |
| Stability | Four pages in a row with no tab reload |
| Chromebook and iPad | Judged separately. Failing means "not supported on this device", not a cancelled project |

These limits are proposals. **If the laptop test fails, stop here.**

**Result on one Mac, December 21, 2026** (M4, 16 GB, 15 scores, 29 pages, notes and rhythms only). A typical teacher laptop, a Chromebook and an iPad are still untested.

| Setup | Average per page | Browser's largest process |
|---|---|---|
| Chrome, graphics chip on | 7.7 s | 1.3 to 2.1 GB |
| Chrome, graphics chip off | 13.1 s | 1.3 to 2.2 GB |
| WebKit, Safari's engine | 14.7 s | 1.0 to 1.9 GB |
| Chrome, one core | 32.1 s, slowest page 42 s | 0.9 to 1.7 GB |

- **Accuracy:** 14 of 15 scores were within 1 point of the current service.
- **The exception:** a five-page Monteverdi score lost silent bars, so its voices drifted apart (notes 80.8 against 96.2). Reading its pages one by one and joining them with `homr_merge.py` matched the service exactly. That join ran in ordinary Python, not in a browser.
- **Stability:** no crashes in 60 reads. One Chrome window closed before its run began, and that run was repeated.
- **Memory:** figures are rough. One later page reached about 2.6 GB.
- **Files:** `~/Rehearsal-Backups/browser-scan-test/`, on this Mac only.

### Step 2. Lyrics and page joining

Settle both decisions above, then compare the full result with today's service. For reference, an unfinished run of the current service averages about 91 out of 100 overall. On real choir editions it averages about 80, with lyrics at about 46.

### Step 3. Build it into the Test app

- Put it on its own page, `scan.html`, loaded only when a teacher scans, so the classroom screen is never slowed down. The faster multi-core mode needs special page settings that would likely break YouTube and Slides windows, which is another reason for a separate page.
- Pass the finished score back to the main app through the browser's own storage.
- Check the device first. If it can't cope, say so before the large download and still allow opening a MusicXML file.
- Save after every page, so a closed tab doesn't lose finished work.
- On iPad, use the slower non-graphics mode. The faster one has crashed tabs on iPadOS 26.

### Step 4. Small beta, then release

Try it with a few teachers on school networks. Keep the current scan service until the browser version matches it. Whether to retire the service is a later decision.

## Where the files go

- Keep the models **out of `web/`**. Otherwise every app update and offline copy would grow by more than 100 MB.
- Put them in a separate Cloudflare Pages project. Files there are limited to 25 MB each, so the larger models must be split and rejoined in the browser.
- Don't serve them from GitHub Pages.
- Store them in their own browser cache, so an app update doesn't trigger another large download.

## Risks

| Risk | What we do |
|---|---|
| Weak devices run out of memory | One page at a time, smaller models, honest device check |
| Slow Chromebooks: perhaps 1 to 5 minutes a page, an estimate only | Measure in step 1 before promising anything |
| School filters block the large files | Serve from a rehearsalmusic.com address and add it to the IT whitelist page |
| Many teachers fetching at once on school Wi-Fi | Let them fetch it ahead of time, and resume after interruptions |
| The port is new and may be abandoned | Keep our own copy and our own accuracy tests |

## Licensing

This is a reading of the terms, not legal advice.

- **homr's code** is AGPL with an added permission for apps like ours. The homr part, including our changes to it, must stay open source, and the app must show a homr credit. Keep it in a separate folder with a clean boundary.
- **Our Python that hooks into homr** may count as part of homr. Plan to publish it too.
- **homr's models** are CC BY-SA 4.0, which requires credit and sharing changed versions, such as shrunken ones, on the same terms.
- **Open question:** homr's own FAQ says it's unsettled whether the non-commercial terms of ImageNet, a training source, carry over to its models. See the next section.

## Charging for it

**Decided December 21, 2026:** Scan & Fix will be a paid feature, included in the same teacher plan as Online Homework.

**What homr allows.** Its [license FAQ](https://github.com/liebharc/homr/blob/main/LICENSE_FAQ.md) says the code can be used commercially and inside a closed app, on the terms above. It leaves the legal questions and risks to the commercial user, and asks people not to email them license questions.

**What a lawyer needs to answer before the first sale:**

1. Do ImageNet's non-commercial terms reach models that started from ImageNet-trained weights? This affects both homr's staff-finding and note-reading models.
2. Is our boundary between homr's code and Rehearsal's own code clean enough for homr's app permission?
3. Do the lyric reader's models allow paid use?

If the answer to 1 is no, the ways out are models retrained without ImageNet weights, or a different reader. Both are large projects, so **ask before step 3**. Step 1 is a private test and can go ahead.

**How to charge**

- **Reuse the existing teacher plan.** Rehearsal already has teacher sign-in, trials, plan status and checkout for Online Homework. Including Scan & Fix there is simpler for teachers than a second subscription.
- **Lock Rehearsal's own scan screen, not the homr files.** The models' license forbids locks such as encryption that stop people using them.
- **Let teachers try it first,** for example a few free pages. That also shows whether their device can cope before they pay.
- **Never lock finished work.** If a plan ends, teachers can still open, fix and export scores they already scanned.
- **Allow offline use** for a set time after the last plan check, since school internet drops.

**Accept some leakage.** Everything runs on the teacher's computer and this repository is public, so a determined person could get around the check. What teachers pay for is the fixing tools and the convenience. Moving the paid code to a private repository would help a little, but the browser still receives it.

## Before starting

- Approve the new libraries for the test: ONNX Runtime Web, the homr port with OpenCV.js, Tesseract, RapidOCR and Pyodide.
- Find one 4 GB school Chromebook and one school iPad.
- [scan-and-fix-agent-plan.md](scan-and-fix-agent-plan.md) puts browser work after the Mac choir workflow. Step 1 can run alongside it because it shares no files. Steps 2 and 3 should wait until the current scan work is committed.

## Not doing

- **Audiveris in the browser.** It's a very large Java desktop program, and the prototype has already replaced it with homr.
- **Phone photos** in the first version.
- **A hosted scanner.** It would help weak devices, but it means running costs and sending scores off the device. Revisit only if step 1 shows Chromebooks can't cope and that matters enough.
