'use strict';
/* Student sign-in, Class Code first.
   Step 1: type the Class Code (the teacher puts it on the board; this device remembers it).
   Step 2: pick your own name from the class list. Under the names sit the other ways in: Google, a student code,
   or just practicing. A new device may have to wait for the teacher to approve it (Setup > Homework).
   The same "Which one are you?" picker is used after Google sign-in when the class has names nobody has claimed.
   Uses hw-student.js helpers ($, esc, QS, HW_API, hwEnterAuthenticated, hwFormatCodeInputValue) and
   hw-guest.js (hwEnterGuest). Styles: hw-join.css. */

const HW_JOIN = { joinCode: '', className: '', idToken: '', gen: 0, canEnroll: false };
const HW_JOIN_POLL_MS = 4000;
const HW_JOIN_LAST_KEY = 'rehearsal-hw-last-class';

function hwJoinPanel() { return $('#hw-join-panel'); }

function hwJoinShow(html) {
  const box = hwJoinPanel();
  if (box) box.innerHTML = html;
}

function hwJoinErr(msg) {
  const box = $('#hw-join-err');
  if (!box) return;
  box.hidden = !msg;
  box.textContent = msg || '';
}

// The "other ways" block (Google, student code, practice) only shows once the Class Code was accepted.
function hwJoinMore(show) {
  const more = $('#hw-auth-more');
  if (more) more.hidden = !show;
  const hidden = $('#hw-in-joincode');
  if (hidden) hidden.value = show ? HW_JOIN.joinCode : '';
  if (!show) { HW_STATE.codeOpen = false; hwApplyCodeOpen(); }
  const sub = $('#hw-auth-sub');
  if (sub) sub.textContent = show ? 'Tap your name to sign in.' : 'Enter the Class Code from your teacher.';
  hwShowAuthError('');
}

function hwJoinRemember(code) {
  try { localStorage.setItem(HW_JOIN_LAST_KEY, code); } catch { }
}
function hwJoinRemembered() {
  try { return localStorage.getItem(HW_JOIN_LAST_KEY) || ''; } catch { return ''; }
}

// Back to the first step. Also bumps `gen` so any waiting poll stops.
function hwJoinReset() {
  HW_JOIN.gen++;
  HW_JOIN.idToken = '';
  hwJoinMore(false);
  const keep = HW_JOIN.joinCode || hwJoinRemembered();
  hwJoinShow(`
    <form id="hw-join-form" class="hw-join-form" autocomplete="off">
      <label class="hw-field">
        <span>Class Code</span>
        <div class="hw-guest-line">
          <input type="text" class="hw-code-input" id="hw-join-code" placeholder="K7M-4P2" maxlength="7" autocomplete="off" autocapitalize="characters" spellcheck="false" required>
          <button type="submit" class="hw-btn primary" id="hw-join-find">Next</button>
        </div>
      </label>
      <div class="hw-auth-err" id="hw-join-err" hidden role="alert"></div>
    </form>`);
  const input = $('#hw-join-code');
  if (keep) input.value = hwFormatCodeInputValue(keep);
  input.addEventListener('input', () => {
    const f = hwFormatCodeInputValue(input.value);
    if (input.value !== f) input.value = f;
  });
  $('#hw-join-form').onsubmit = hwJoinFind;
}

// Fill in a Class Code and go straight to step 2 (printed slip links, "Sign in for homework" after practicing).
function hwJoinStart(code) {
  hwJoinReset();
  const input = $('#hw-join-code');
  if (!input || !code) return;
  input.value = hwFormatCodeInputValue(code);
  $('#hw-join-form').requestSubmit();
}

async function hwJoinFind(e) {
  e.preventDefault();
  hwJoinErr('');
  const btn = $('#hw-join-find');
  const joinCode = $('#hw-join-code').value;
  btn.disabled = true; btn.textContent = 'Looking…';
  const res = await HW_API.rosterList({ joinCode });
  btn.disabled = false; btn.textContent = 'Next';
  if (!res.ok) return hwJoinErr(res.error || 'Could not find that class. Check the Class Code and try again.');
  HW_JOIN.joinCode = joinCode;
  HW_JOIN.className = res.className || '';
  HW_JOIN.canEnroll = false;
  hwJoinRemember(joinCode);
  hwJoinPick(res.students || [], '');
}

function hwJoinPick(students, title) {
  HW_JOIN.students = students; HW_JOIN.pickTitle = title;   // so a failed wait can come back to the names
  const googlePick = !!HW_JOIN.idToken;
  const none = googlePick && HW_JOIN.canEnroll
    ? `<button type="button" class="hw-btn hw-join-none" data-hwj="none">None of these</button>` : '';
  const heading = title || (students.length ? 'Which one are you?' : 'How do you want to sign in?');
  hwJoinShow(`
    <div class="hw-join-pick">
      ${!googlePick && HW_JOIN.className ? `<div class="hw-join-class">${esc(HW_JOIN.className)}</div>` : ''}
      <strong>${esc(heading)}</strong>
      <div class="hw-join-names">
        ${students.map(s => `<button type="button" class="hw-btn hw-join-name" data-hwj="${esc(s.id)}">${esc(s.name)}</button>`).join('')}
        ${none}
      </div>
      <div class="hw-auth-err" id="hw-join-err" hidden role="alert"></div>
      <button type="button" class="hw-code-toggle" data-hwj-back>${googlePick ? 'Back' : 'Use a different Class Code'}</button>
    </div>`);
  hwJoinPanel().querySelectorAll('[data-hwj]').forEach(b => { b.onclick = () => hwJoinClaim(b.dataset.hwj); });
  hwJoinPanel().querySelector('[data-hwj-back]').onclick = hwJoinReset;
  hwJoinMore(!googlePick);
}

// One tap on a name. Both the roster and the Google flow come through here and answer the same way:
// signed in, or "pending" (wait for the teacher and ask again every few seconds).
async function hwJoinClaim(studentId) {
  const gen = ++HW_JOIN.gen;
  const { joinCode, idToken } = HW_JOIN;
  const ask = () => idToken
    ? HW_API.googleClaim({ idToken, joinCode, studentId })
    : HW_API.rosterClaim({ joinCode, studentId });
  hwJoinErr('');
  let res = await ask();
  if (gen !== HW_JOIN.gen) return;
  if (res.ok && res.pending) return hwJoinWait(gen, ask);
  if (!res.ok) return hwJoinErr(res.error || 'Could not sign you in. Try again.');
  hwJoinDone(res);
}

function hwJoinWait(gen, ask) {
  hwJoinMore(false);
  const sub = $('#hw-auth-sub');
  if (sub) sub.textContent = 'Almost there.';
  hwJoinShow(`
    <div class="hw-join-wait" role="status">
      <div class="hw-join-spin" aria-hidden="true"></div>
      <strong>Waiting for your teacher to approve this device</strong>
      <span class="hw-submeta">Keep this page open. You will go in as soon as your teacher says yes.</span>
      <div class="hw-auth-err" id="hw-join-err" hidden role="alert"></div>
      <button type="button" class="hw-code-toggle" data-hwj-cancel>Cancel</button>
    </div>`);
  hwJoinPanel().querySelector('[data-hwj-cancel]').onclick = hwJoinReset;
  const poll = async () => {
    if (gen !== HW_JOIN.gen) return;
    const res = await ask();
    if (gen !== HW_JOIN.gen) return;
    if (res.ok && !res.pending) return hwJoinDone(res);
    if (!res.ok && !res.networkError) {   // denied or otherwise refused: stop waiting and show the names again
      HW_JOIN.gen++;
      hwJoinPick(HW_JOIN.students || [], HW_JOIN.pickTitle || '');
      return hwJoinErr(res.error || 'Could not sign you in.');
    }
    setTimeout(poll, HW_JOIN_POLL_MS);
  };
  setTimeout(poll, HW_JOIN_POLL_MS);
}

async function hwJoinDone(res) {
  hwJoinReset();
  await hwEnterAuthenticated(res);
}

// "Just practice": the Class Code alone opens the practice tools (no homework). See hw-guest.js.
async function hwJoinPractice() {
  const btn = $('#hw-practice-btn');
  if (btn) btn.disabled = true;
  const res = await HW_API.joinAsGuest({ joinCode: HW_JOIN.joinCode });
  if (btn) btn.disabled = false;
  if (!res.ok) return hwShowAuthError(res.error || 'Could not open practice. Try again or ask your teacher.');
  hwJoinReset();
  await hwEnterGuest(res);
  hwRenderHeaderChips();
}

// Called by hw-student.js when Google sign-in finds unclaimed names in the class.
function hwJoinGooglePick(res, idToken, joinCode) {
  HW_JOIN.joinCode = joinCode;
  HW_JOIN.idToken = idToken;
  HW_JOIN.canEnroll = !!res.canEnroll;
  hwJoinPick(res.students || [], 'Which one are you?');
  hwJoinPanel()?.scrollIntoView({ block: 'nearest' });
}

document.addEventListener('DOMContentLoaded', () => {
  if (!hwJoinPanel()) return;
  $('#hw-practice-btn')?.addEventListener('click', hwJoinPractice);
  const urlCode = QS.get('code');
  if (urlCode) hwJoinStart(urlCode);   // a printed slip's link: skip straight to the names
  else hwJoinReset();
});
