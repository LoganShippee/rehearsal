'use strict';
/* Rehearsal Scan & Fix — asks about it when the pages hold more staves than the teacher counted.
   The scan keeps every staff; the answer says whether the extra one sings or plays.
   Pure helpers first (no DOM), then the question row. Uses scan-lines.js and scan-preflight.js. */

// The staves above the piano on one read page. A lone treble and bass at the bottom is a piano without its brace.
function sfPageLineCount(model, expectsPiano) {
  const parts = (model && model.parts) || [];
  const singles = parts.filter(sfLineIsSingle);
  const clef = part => part.measures?.[0]?.clefs?.[0]?.sign;
  const last = singles.slice(-2);
  const pianoPair = expectsPiano && singles.length === parts.length && last.length === 2 &&
    clef(last[0]) === 'G' && clef(last[1]) === 'F';
  return singles.slice(0, pianoPair ? -2 : undefined)
    .filter(part => part.measures.some(sfBarHasNotes)).length;
}

// While scanning: the first page with more staves than asked for. pages: [{ page, model }].
// Said to have an instrument or percussion line too, only the finished scan can tell those apart.
function sfLiveLineIssue(pages, hints) {
  const { voiceCount: asked, otherLines, setup } = sfNormalizeScanHints(hints);
  if (!asked || !['auto', 'none'].includes(otherLines)) return null;
  for (const { page, model } of pages) {
    const found = sfPageLineCount(model, setup === 'choir-piano');
    if (found > asked) return { asked, found, page };
  }
  return null;
}

// After scanning: what the scanner reported, or, for scans made before it did, staves it read but left out.
function sfFinishedLineIssue(job, model, pageNumber = page => page) {
  if (!job || job.correctedMusicxml) return null;
  if (job.lineCheck) {
    const first = (job.lineCheck.pages || []).find(p => p.found > job.lineCheck.asked);
    return first ? { asked: job.lineCheck.asked, found: first.found, page: first.page } : null;
  }
  const asked = model.parts.filter(sfLineIsSingle).length;
  const isPiano = name => /piano/i.test(name);
  for (const p of job.partialPages || []) {
    const names = p.parts || [];
    if (!names.some(isPiano)) continue;   // its piano may have been read as two loose staves
    const found = names.filter(name => !isPiano(name)).length;
    if (found > asked) return { asked, found, page: pageNumber(p.page) };
  }
  return null;
}

// The scan settings after the teacher says what the extra staff is.
function sfAnswerLineIssue(hints, issue, role) {
  const next = sfNormalizeScanHints(hints);
  next.voiceCount = role === 'voice' ? issue.found : issue.asked;
  if (role !== 'voice') {
    const other = role === 'instrument' ? 'percussion' : 'instrument';
    next.otherLines = [other, 'both'].includes(next.otherLines) ? 'both' : role;
  }
  return next;
}

function sfLineIssueText({ asked, found, page }) {
  const extra = found - asked;
  return `You set ${asked} choir ${asked === 1 ? 'staff' : 'staves'}, but page ${page} has ${found}. ` +
    (extra === 1 ? 'What is the extra one?' : `What are the ${extra} extra ones?`);
}

// Fills a row with the question. Returns false, leaving the row alone, when there is nothing to ask.
function sfRenderLineIssue(slot, issue, { onAnswer, onSkip, btn = 'sf-ebtn', text = 'sf-line-ask-text' }) {
  if (!slot || !issue) return false;
  const key = `lines|${issue.asked}|${issue.found}|${issue.page}`;
  if (slot.dataset.sfLineIssue === key && slot.querySelector('[data-sf-extra]')) return true;
  slot.dataset.sfLineIssue = key;
  slot.hidden = false;
  slot.setAttribute('role', 'group');
  slot.setAttribute('aria-label', 'Question about the staves in this scan');
  const words = sfDefaultEsc(sfLineIssueText(issue));
  slot.innerHTML = `<div class="${text}" title="${words}">${words}</div>
    <div class="sf-qc-batch-acts">${Object.keys(SF_LINE_ROLES).map(role =>
      `<button type="button" class="${btn}" data-sf-extra="${role}">${SF_LINE_ROLES[role]}</button>`).join('')}
    ${onSkip ? `<button type="button" class="${btn}" data-sf-extra-skip>Leave as is</button>` : ''}</div>`;
  slot.querySelectorAll('[data-sf-extra]').forEach(b => { b.onclick = () => onAnswer(issue, b.dataset.sfExtra); });
  const skip = slot.querySelector('[data-sf-extra-skip]');
  if (skip) skip.onclick = onSkip;
  return true;
}
