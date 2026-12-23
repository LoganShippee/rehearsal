# Scan & Fix agent plan

**Goal:** A choir teacher can choose a four-page SATB PDF with lyrics and piano accompaniment, correct it, download editable MusicXML and open an accurate full score in MuseScore Studio within **10 minutes**.

**Start with musical accuracy and export fidelity.** The highest priority is finding musical errors that reach the teacher without a warning. A fast export with incorrect music fails.

## Working agreement

- This document describes desired behavior and future assignments. It contains no test results. Begin with investigation only when assigned. Obtain a separate go-ahead before implementation.
- Read [AGENTS.md](../AGENTS.md), [CLAUDE.md](../CLAUDE.md) and, for UI work, [UI conventions](ui-conventions.md). Check the working tree and recent commits. Preserve unrelated edits.
- Use the orange **Rehearsal Test** Mac app, disposable data and MuseScore Studio. Record both app versions, macOS version, repository commit and relevant local changes. Establish whether the installed build matches the checkout before attributing behavior to source code.
- Use authorized materials. Follow the [OMR improvement process](omr-improvement-process.md). Keep private scores, exports and screenshots containing copyrighted music outside Git. Refer to them by fixture ID in reports.
- Report missing capabilities as findings. If a step is blocked, record where and why. Keep any workaround timings separate from the acceptance trial.

## Agreed teacher experience

1. **Choose music.** Select pages, with optional ensemble, voice, key, meter and pickup hints. Keep the default path short.
2. **Scan.** Show page progress. Identify missing selected pages, systems or vocal staves and offer a retry. Until restored, allow only an explicitly incomplete draft export that identifies the omission.
3. **Start review.** Open the first serious issue with the matching original line visible. If there are no serious issues, open the first line.
4. **Compare and listen.** Let teachers switch between flagged issues and an optional guided pass through every system. Align the original and recognized music and allow solo playback of each voice. Show independent counts such as “8 of 12 flagged measures reviewed” and “3 of 16 systems reviewed.” Never imply every note was checked because the flags are cleared.
5. **Correct.** Explain the problem in musical terms. Let the teacher preview or hear suggested changes to notes, rhythms, lyrics or parts before approving them. Support manual edits and undo. Preserve decisions made during scanning.
6. **Pause and resume.** Autosave a private local draft containing the original, scan settings, recognized music, edits, review decisions, selected part and position. Support offline correction, reopening and visible draft deletion. Keep drafts private from students.
7. **Download MusicXML.** Make direct download the primary action. Library saving is optional. Preserve all vocal lines, piano, lyrics, expression markings and repeats. MuseScore may reflow spacing, lines and pages.

| Export condition | What the teacher sees |
|---|---|
| Missing musical material, regardless of flag status | Retry or download an **incomplete draft** with specific omissions identified |
| Complete material with unresolved flags | Clearly labeled **draft** download |
| Complete material with all flags reviewed | Normal download with flag and full-score review progress shown separately |

## Shared acceptance trial

Run the same procedure on a clean PDF and an ordinary photocopy of the same four pages. Report each result separately. Use a manually checked reference score and keep it out of view during the timed task.

1. Start timing when the teacher chooses the PDF. Include setup, recognition, review, corrections, download and opening the downloaded file in MuseScore Studio. Stop when the editable score appears. Record elapsed time, hands-on time, waiting time and any assistance. Avoid counting overlapping review and recognition twice.
2. After timing, compare the reopened file with the reference by part and measure. Check page and system coverage by musical content, voice assignments, clefs, octaves, accidentals, durations, rests, ties, meter, pickups, lyric syllables and verses, piano alignment, dynamics, articulations, repeats and endings. Ignore harmless reflow.
3. Record whether each discrepancy was present in initial recognition, introduced during repair or editing, or first appeared after export. Mark unknown origins explicitly. Record whether the teacher received a useful warning before correction.
4. A pass requires an accurate, complete, editable score within **10 minutes**. A draft, omitted music or an inaccurate export cannot pass. Report review coverage independently. The guided pass remains optional.

### Additional fixtures

| Fixture | What it isolates |
|---|---|
| Two-part and SAB pieces | Simple workflow and voice identification |
| SATB with divisi or shared staves | Voice separation and part-specific playback |
| Multiple verses and melismas | Syllable placement and verse preservation |
| Dense piano accompaniment | Independent rhythms and alignment with singers |
| Pickups, tuplets, meter changes, repeats and endings | Measure structure and playback order |
| Crooked or faded photocopy | Recognition quality and recovery guidance |
| Known missing page or staff | Detection, retry and incomplete draft labeling |
| Correct score and a copy with known errors | Unnecessary warnings and missed errors |

## Investigation assignments

Agree on fixture IDs and reference copies first. Start with agents 1 and 2. Other assignments can proceed independently against the same baseline. Each agent returns evidence and recommendations without editing the app.

| Agent | Assignment | Deliverable |
|---|---|---|
| 1. Musical accuracy | Compare raw recognition, automatic repairs and displayed music. Count missed errors by type and voice, useful flags and unnecessary warnings. Prioritize plausible wrong notes and rhythms. | Ranked error report with measure-level examples |
| 2. Export compatibility | Compare the corrected model, downloaded MusicXML and reopened MuseScore score. Check editability, full musical content and all three export conditions. | Preservation matrix showing where discrepancies first appear |
| 3. Teacher experience | Walk through first use and returning use on a small laptop. Inspect setup, alignment, flag navigation, guided review, keyboard access, progress, warnings and completion. | Annotated screen audit with the ten most valuable changes |
| 4. Corrections and playback | Seed pitch, duration, rest, missing note, accidental, lyric, octave, measure, voice and repeat errors. Record clicks, time, assistance, solo playback, undo and exported result. Investigate the Fix card revert in commit 4d4fdae before recommending similar changes. | Correction difficulty matrix |
| 5. Reliability | Interrupt scanning and review separately. Disconnect internet during correction, quit and reopen, retry failed pages, simulate failed saves and check draft deletion. Verify edits, decisions and position after recovery. | Recovery matrix with any lost work identified |
| 6. Performance | Run the shared timed trial. Separate teacher effort from recognition time. Record delays by stage and compare clean and photocopied versions. | Timing breakdown and largest bottlenecks |

### Report format

- **Environment and evidence** — Build, fixture ID, page, system, measure, voice and reproduction steps.
- **Expected and observed behavior** — Separate direct observations from hypotheses. State what was blocked or untested.
- **Teacher impact** — Explain the musical consequence, lost work or time cost. Include frequency and sample size.
- **Recommendation** — Smallest useful change, likely files, dependencies, effort and a repeatable acceptance check.

## Coordinator handoff

Combine duplicate findings and identify dependencies. Escalate silent musical corruption, missing material and lost teacher work immediately. Rank remaining findings by risk of incorrect music (35%), teacher time saved (25%), frequency (20%), risk of lost work (15%) and ease of implementation (5%). These weights are a proposed planning aid.

### Proposed targets to validate against the baseline

The four-page, ten-minute trial is agreed. The following additional targets are proposals for evaluation.

- Zero silently omitted pages or staves, lost corrections, unapproved musical edits or corrected errors reintroduced by export.
- Common pitch correction within 10 seconds and rhythm correction within 15 seconds, measured from locating the error.
- Resume an unfinished review within 5 seconds.
- Reduce unnecessary flags by 50% without increasing missed errors on the same fixtures.

### Implementation sequence after approval

1. **Musical correctness.** Lock in regression examples, then address missed notes and rhythms, voice separation, omissions, lyric alignment, piano synchronization, teacher approval and export fidelity.
2. **Teacher efficiency.** Prioritize aligned review, solo playback, fast reversible corrections, flag triage, direct downloads and local recovery according to findings. Move confirmed data loss ahead of routine improvements.
3. **Interface refinement.** Simplify setup, toolbars, progress and recovery messages. Check smaller displays and keyboard use.
4. **Independent acceptance.** Have a reviewer who did not implement the changes repeat the shared trial and interruption scenarios. Compare with the baseline and document remaining limitations.

Keep changes in small, independently reviewable packages. Assign one owner at a time to shared files, especially scan-ui.js. Follow repository approval, regression review and verification rules. Defer band and orchestra workflows, other notation editors, Windows, browser and phone-photo optimization until the Mac choir workflow is established.

## Source map

| Area | Starting points |
|---|---|
| Review, editing and layout | [scan-ui.js](../web/scan-ui.js), [scan.css](../web/scan.css) |
| Setup and scan communication | [scan-preflight.js](../web/scan-preflight.js), [scan-client.js](../web/scan-client.js) |
| Music representation and export | [scan-model.js](../web/scan-model.js) |
| Flags and recognition agreement | [scan-flags.js](../web/scan-flags.js), [scan-consensus.js](../web/scan-consensus.js) |
| Recognition and benchmarks | [OMR service](../tools/omr-service/), [benchmark tools](../tools/omr-bench/) |
| Library and regression coverage | [resources.js](../web/resources.js), [scan tests](../tests/scan-test.js) |
