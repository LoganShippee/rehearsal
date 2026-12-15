---
name: ui-calm-check
description: Review a Rehearsal screen or UI change for generic "AI-looking" design, clutter, broken edge cases, accessibility and needless animation, judged against Rehearsal's own calm-UI conventions. Use after building or restyling any UI in web/ or site/, or when the user asks to "polish", "critique" or "check the design" of a screen.
---

# UI calm check

Rehearsal's look is calm, plain and teacher-friendly, and it has to read from the back of a classroom. The standard is `docs/ui-conventions.md` and CLAUDE.md "Conventions", not general design trends. Review a narrow target (one screen, panel or popover), not the whole app.

## 1. Reuse before new
For anything new in the change (button, popover, list, card, icon, chart, music symbol, help text), check that it reuses what exists: `web/styles.css` / `web/ws.css` classes and tokens, `web/icons.js` (`IC('ico:…')`), `web/notation-glyphs.js`, `web/ws-*.js` helpers, `toast()` / `undoToast()`, and existing wording. A new look-alike component is a finding.

## 2. Generic AI-design tells (flag every one)
- Emojis in UI text or buttons.
- More than one primary (filled accent) button in a view.
- Colored pills or badges on normal values. Color is only for exceptions that need the teacher (Grade, Missing, Waiting).
- Stacked banners, extra sub-bars, or boxed callouts above the main content.
- Cards nested inside cards, a decorative side stripe on cards, big gradients, glow or heavy shadows.
- Hardcoded hex colors where a token fits (`--e-*`, `--bg`, `--text`, `--accent`), so dark mode breaks.
- Decorative fonts, italic display type, and changed letter-spacing outside the established font stacks.
- Marketing-style copy ("Supercharge your rehearsal!"), developer words (error codes, "sync failed: 409"), or vague buttons ("Submit", "OK") where a verb plus object fits ("Assign homework").

## 3. Break it with real classroom data
Check each, in the browser where possible (see the `verify-rehearsal` skill):
- Long class, student and file names. They should wrap or truncate cleanly, not overflow or push buttons off screen.
- Empty states: no classes, no files, no students, no homework turned in. Each should say what to do next.
- Large counts (40 students, 200 files, 3-digit scores) with `tabular-nums` on changing numbers.
- Narrow window under 900px, iPad width with touch (40px controls on coarse pointers), and browser zoom.
- Dark mode, and the Present screen under a few class Look themes (dark Ocean and light Paper at least).
- Offline or browser-only: Mac-only features hide or explain themselves (`IS_NATIVE` / `HAS_SERVER`).

## 4. Accessibility basics
- Everything clickable is a real `button` or link, reachable with Tab, with a visible focus ring.
- Icon-only buttons have an `aria-label` or `title`.
- Text contrast is readable on the projector (body text at least WCAG AA 4.5:1).
- Form inputs have labels. Errors appear next to the field in plain words.

## 5. Motion
Default to none. Keep only motion that shows cause and effect (a panel sliding from the button that opened it), short (about 150–250ms) and interruptible. Remove fade-ins on load, bouncing, and anything animating on the Present screen that would distract a class. Respect `prefers-reduced-motion`.

## 6. Stacking and protected areas
New floating UI on the Present screen must sit in the documented z-index bands (`docs/ui-conventions.md` section 4) and stay clickable during Annotate (`INK_UI` / `placeInkBar`). Don't change zoom, scroll or stacking rules in `tests/protected-zones.json` without approval.

## Report
Rank findings: **Broken** (overflow, unreadable, unreachable), then **Cluttered or off-brand**, then **Polish**. Give each a `file:line` or the screen location and the concrete fix. Say in one line what you searched for reuse. Only fix things if the user asks, and keep fixes inside the change's own files.
