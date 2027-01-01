'use strict';
/* Local Preview (demo) versions of the roster-pick join and the teacher's "Devices waiting" panel.
   Loaded after hw-api.js on the student page and after hw-teacher-api.js in Setup, so one browser can play
   both parts: join as a student in one tab, approve the device as the teacher in another.
   The device list lives in localStorage (shared by both tabs); the student session lives in the demo database
   that hw-api.js hands over as `ctx`. Nothing here is used when a real server is set. */

(function () {
  const KEY = 'rehearsal-hw-demo-join';
  const DAY_MS = 24 * 60 * 60 * 1000;
  const DEMO_SUB = 'demo-google-alex';

  function load() {
    try {
      const v = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (v && Array.isArray(v.devices)) return v;
    } catch { }
    return { joinMode: 'approval', devices: [] };
  }
  function save(st) { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch { } }

  // Same rule as the server: "Maya Rivera" or "Rivera, Maya" -> "Maya R."
  const shortName = full => {
    let s = String(full || '').replace(/\s+/g, ' ').trim();
    const comma = s.indexOf(',');
    if (comma > 0) s = `${s.slice(comma + 1).trim()} ${s.slice(0, comma).trim()}`;
    const p = s.split(' ').filter(Boolean);
    return p.length < 2 ? (p[0] || 'Student') : `${p[0]} ${p[p.length - 1][0].toUpperCase()}.`;
  };
  const roster = (db, onlyUnclaimed) => db.students
    .filter(s => !s.isTest && (!onlyUnclaimed || !s.googleSub))
    .map(s => ({ id: s.id, name: shortName(s.displayName) }));

  function badCode(ctx, joinCode) {
    return ctx.formatCode(joinCode) === ctx.db.cls.joinCode ? null
      : ctx.demoErr(401, 'INVALID_CODE', 'That Class Code didn’t match. Check for typos or ask your teacher.');
  }

  // Same rule as the server: approved devices walk in, open classes approve at once, otherwise wait.
  function admit(st, student, deviceKey, classId) {
    let d = st.devices.find(x => x.studentId === student.id && x.deviceKey === deviceKey);
    if (d?.status === 'revoked') return 'denied';
    if (!d) {
      d = { studentId: student.id, classId, deviceKey, name: student.displayName, status: 'pending', firstSeenAt: Date.now() };
      st.devices.push(d);
    }
    if (d.status === 'pending' && st.joinMode === 'open') d.status = 'approved';
    d.lastSeenAt = Date.now();
    save(st);
    return d.status;
  }

  function session(ctx, student, authMethod, shownMethod) {
    const { db } = ctx;
    const token = 'demo_stu_' + Math.random().toString(36).slice(2, 12);
    const expiresAt = Date.now() + 7 * DAY_MS;
    db.sessions[token] = { studentId: student.id, authMethod, expiresAt };
    ctx.save();
    return {
      ok: true, token, expiresAt, authMethod: shownMethod || authMethod,
      student: { id: student.id, displayName: student.displayName, part: student.part || '' },
      class: { id: db.cls.id, name: db.cls.name, joinCode: db.cls.joinCode },
    };
  }

  function denied(ctx, status) {
    return status === 'denied'
      ? ctx.demoErr(403, 'DEVICE_DENIED', 'Your teacher didn’t approve this device. Ask your teacher.') : null;
  }

  const student = {
    rosterList(ctx, { joinCode }) {
      return badCode(ctx, joinCode) || { ok: true, className: ctx.db.cls.name, students: roster(ctx.db, false) };
    },

    rosterClaim(ctx, { joinCode, studentId, deviceId }) {
      const bad = badCode(ctx, joinCode);
      if (bad) return bad;
      const stu = ctx.db.students.find(s => s.id === studentId);
      if (!stu) return ctx.demoErr(404, 'STUDENT_NOT_FOUND', 'That name isn’t on the list any more. Pick again or ask your teacher.');
      const status = admit(load(), stu, String(deviceId).slice(0, 16), ctx.db.cls.id);
      if (status === 'pending') return { ok: true, pending: true };
      return denied(ctx, status) || session(ctx, stu, 'code', 'roster');
    },

    // Returns the "Which one are you?" answer when unclaimed roster students exist, otherwise null.
    googleSelect(ctx) {
      if (ctx.db.students.some(s => s.googleSub === DEMO_SUB)) return null;
      const list = roster(ctx.db, true);
      return list.length ? { ok: true, selectStudent: true, students: list, canEnroll: !ctx.db.cls.locked } : null;
    },

    googleClaim(ctx, { joinCode, studentId, deviceId }) {
      const bad = badCode(ctx, joinCode);
      if (bad) return bad;
      const { db } = ctx;
      let stu = db.students.find(s => s.googleSub === DEMO_SUB);
      if (!stu && studentId === 'none') {
        if (db.cls.locked) return ctx.demoErr(403, 'CLASS_LOCKED', 'This class is locked to new sign-ups. Ask your teacher to unlock it or add you.');
        stu = {
          id: 'stu_alex_google', displayName: 'Alex Rivera', part: 'Alto', email: 'alex.rivera@school.edu',
          googleSub: DEMO_SUB, codeNorm: null, codeDisplay: null, failedAttempts: 0, cooldownUntil: null, hardLocked: false,
        };
        db.students.push(stu);
      } else if (!stu) {
        const pick = db.students.find(s => s.id === studentId && !s.googleSub);
        if (!pick) return ctx.demoErr(409, 'STUDENT_TAKEN', 'That name was already taken or isn’t on the list. Pick again or ask your teacher.');
        const status = admit(load(), pick, String(deviceId).slice(0, 16), db.cls.id);
        if (status === 'pending') return { ok: true, pending: true };
        const no = denied(ctx, status);
        if (no) return no;
        pick.googleSub = DEMO_SUB;
        stu = pick;
      }
      return session(ctx, stu, 'google');
    },
  };

  const teacher = {
    // Only this class's devices (older saved ones with no class are shown everywhere, as before).
    list(classId) {
      const st = load();
      const mine = d => !classId || !d.classId || d.classId === classId;
      const item = d => ({ studentId: d.studentId, deviceKey: d.deviceKey, name: d.name, firstSeenAt: d.firstSeenAt, lastSeenAt: d.lastSeenAt });
      return {
        ok: true,
        joinMode: st.joinMode,
        pending: st.devices.filter(d => mine(d) && d.status === 'pending').map(item),
        approved: st.devices.filter(d => mine(d) && d.status === 'approved').map(item),
      };
    },
    decide({ studentId, deviceKey, action }) {
      const st = load();
      const d = st.devices.find(x => x.studentId === studentId && x.deviceKey === deviceKey);
      if (!d) return { ok: false, status: 404, error: 'That device isn’t in the list any more.' };
      d.status = action === 'approve' ? 'approved' : 'revoked';
      save(st);
      return { ok: true };
    },
    setMode(joinMode) {
      const st = load();
      st.joinMode = joinMode === 'open' ? 'open' : 'approval';
      save(st);
      return { ok: true, joinMode: st.joinMode };
    },
  };

  window.HW_DEMO_JOIN = { ...student, teacher };
})();
