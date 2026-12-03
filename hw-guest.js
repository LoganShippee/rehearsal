'use strict';
/* Student homework page: practice with just the Class Code (a "guest").
   Guests get the Practice buttons (sight reading, games, practice tracks) but no homework: those cards
   ask them to sign in with their own code or Google. Nothing about a guest is saved on the server.
   Uses hw-student.js helpers ($, esc, toast, HW_STATE, HW_API, hwSetView, hwRenderAuthScreen, ...). */

function hwIsGuest() {
  return !!HW_STATE.session?.guest;
}

async function hwEnterGuest(res) {
  HW_STATE.session = {
    guest: true,
    authMethod: 'guest',
    student: { id: 'guest', displayName: 'Practice only' },
    class: { ...(res.class || {}) },
  };
  HW_STATE.assignments = [];
  HW_STATE.worksheets = [];
  await hwRefreshAssignments();
  hwRenderAssignmentList();
  hwSetView('list');
}

// Called by hwBoot when the kept token is a guest token. Returns true when the guest is back in.
async function hwGuestResume() {
  const res = await HW_API.getGuestMe();
  if (!res.ok) {
    // say why on the sign-in screen (hwBoot shows it next); a plain expired token needs no message
    if (res.code === 'GUEST_OFF' || res.code === 'GUEST_CLASS_FULL') setTimeout(() => hwGuestErr(res.error), 0);
    return false;
  }
  await hwEnterGuest(res);
  return true;
}

// The "Homework" area for a guest: one card that leads to the real sign-in, Class Code already filled in.
function hwGuestHomeworkCard(grid) {
  grid.innerHTML = `
    <article class="hw-asgn-card hw-guest-card">
      <div>
        <strong>Sign in to do homework</strong>
        <div class="hw-submeta">You're practicing with just the Class Code. To see and turn in homework, sign in with your Student Code or school Google account.</div>
      </div>
      <button type="button" class="hw-btn primary" id="hw-guest-signin">Sign in for homework</button>
    </article>`;
  $('#hw-guest-signin').onclick = hwGuestToSignIn;
}

async function hwGuestToSignIn() {
  const joinCode = HW_STATE.session?.class?.joinCode || '';
  await HW_API.logout();
  HW_STATE.session = null;
  HW_STATE.practiceTracks = [];
  HW_STATE.codeOpen = true;
  const jc = $('#hw-in-joincode');
  if (jc && joinCode) jc.value = hwFormatCodeInputValue(joinCode);
  hwRenderAuthScreen();
  hwRenderHeaderChips();
  $('#hw-in-stucode')?.focus();
}

// Its own message line: the main one sits inside the student-code form, which is often folded away.
function hwGuestErr(msg) {
  const box = $('#hw-guest-err');
  if (!box) return;
  box.hidden = !msg;
  box.textContent = msg || '';
}

async function hwHandleGuestSubmit(e) {
  e.preventDefault();
  hwGuestErr('');
  const btn = $('#hw-guest-submit');
  const joinCode = $('#hw-in-guestcode')?.value || '';
  if (btn) { btn.disabled = true; btn.textContent = 'Opening…'; }
  const res = await HW_API.joinAsGuest({ joinCode });
  if (btn) { btn.disabled = false; btn.textContent = 'Practice'; }
  if (!res.ok) {
    hwGuestErr(res.error || 'Could not open practice. Check the Class Code and try again.');
    return;
  }
  await hwEnterGuest(res);
  hwRenderHeaderChips();
}

document.addEventListener('DOMContentLoaded', () => {
  const form = $('#hw-guest-form'), input = $('#hw-in-guestcode');
  if (form) form.onsubmit = hwHandleGuestSubmit;
  if (input) {
    const urlCode = QS.get('code');
    if (urlCode && !input.value) input.value = hwFormatCodeInputValue(urlCode);
    input.addEventListener('input', () => {
      const formatted = hwFormatCodeInputValue(input.value);
      if (input.value !== formatted) input.value = formatted;
    });
  }
});
