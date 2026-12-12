'use strict';
/* Local Preview for leaderboards and the classroom. Answers the same requests the homework server does,
   with believable made-up classes. Loaded only in Local Preview (see hw-leaderboard.js), never on a live server.
   window.HW_DEMO_BOARD.handle(role, method, path, body) -> the same JSON shapes as tools/hw-worker/src/leaderboard.js
   and classroom.js. Data is fake and lives in this browser only. */
(function () {
  const KEY = 'rehearsal-hw-demo-board-v1';
  const CAT = () => window.HW_CLASSROOM_CATALOG || [];
  const cost = (base, students) => window.HW_CLASSROOM_PRICE(base, students);

  const NAMES = ['Maya Lin', 'Jordan Ortiz', 'Priya Patel', 'Devon Brooks', 'Sofia Alvarez', 'Ethan Walker', 'Aaliyah Johnson',
    'Noah Kim', 'Lucia Romero', 'Marcus Reed', 'Zoe Bennett', 'Omar Haddad', 'Chloe Nguyen', 'Eli Foster', 'Hannah Schultz',
    'Isaiah Grant', 'Amara Okafor', 'Theo Larsen', 'Ruby Castillo', 'Dante Rossi'];
  const BOARDS = [
    { key: 'practice', label: 'Practice time', unit: 'min' },
    { key: 'sight', label: 'Sight reading', unit: 'min' },
    { key: 'games', label: 'Games', unit: 'rounds' },
    { key: 'consistency', label: 'Consistency', unit: 'days' },
  ];
  const SCALE = { practice: 210, sight: 80, games: 90, consistency: 5 };

  function hash(s) { let h = 2166136261; for (const ch of String(s)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }
  function unit(s) { return (hash(s) % 1000) / 1000; }

  function load() { try { return JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch { return {}; } }
  function save(db) { try { localStorage.setItem(KEY, JSON.stringify(db)); } catch { } }
  function sessionName() { try { return String(HW_STATE.session?.student?.displayName || ''); } catch { return ''; } }
  function sessionClass() { try { return HW_STATE.session?.class?.id || 'cls_demo_1'; } catch { return 'cls_demo_1'; } }

  function shortName(full) {
    const p = String(full).trim().split(/\s+/);
    return p.length < 2 ? p[0] : `${p[0]} ${p[p.length - 1][0].toUpperCase()}.`;
  }

  // A class starts with a full week of made-up work, some spending and a few things already in the room.
  function seedClass(id) {
    const n = 14 + (hash(id) % 6);
    const people = NAMES.slice(0, n).map((name, i) => ({ id: `d${i}`, name, hidden: false }));
    const earned = 4200 + (hash(id) % 900);
    const place = (itemId, x, y) => ({ id: `ci_${itemId}`, itemId, x, y, placed: true });
    return {
      enabled: true, showFull: true, people, earned,
      spent: 0,
      items: [place('poster-notes', 0.64, 0.38), place('clock', 0.5, 0.22), place('string-lights', 0.5, 0.08),
        place('plant', 0.08, 0.78), place('rug', 0.5, 0.86), place('metronome', 0.88, 0.8)],
    };
  }
  function cls(db, id) {
    db[id] ||= seedClass(id);
    const c = db[id];
    // everything they "bought" so far counts as spent
    c.spent = c.items.reduce((sum, it) => sum + (it.price || cost((CAT().find(x => x.itemId === it.itemId) || {}).base || 0, c.people.length)), 0);
    return c;
  }

  function pointsFor(c, boardKey, person) {
    const base = unit(person.id + boardKey + 'w') ** 0.8;
    return Math.round(SCALE[boardKey] * (0.08 + base * 0.95));
  }

  function shape(def, c, meId, showFull) {
    const rows = c.people.filter(p => !p.hidden).map(p => ({ id: p.id, name: shortName(p.name), points: pointsFor(c, def.key, p) }));
    const ranked = rows.filter(r => r.points > 0).sort((a, b) => b.points - a.points || a.name.localeCompare(b.name));
    const top = ranked.slice(0, 5);
    const ids = new Set(top.map(r => r.id));
    const mark = r => (r.id === meId ? { name: r.name, points: r.points, isMe: true } : { name: r.name, points: r.points });
    const me = rows.find(r => r.id === meId);
    return {
      key: def.key, label: def.label, unit: def.unit,
      top: top.map(mark),
      others: showFull ? rows.filter(r => !ids.has(r.id)).sort((a, b) => a.name.localeCompare(b.name)).map(mark) : [],
      me: me ? { name: me.name, points: me.points } : null,
    };
  }

  function weekRange() {
    const d = new Date(); d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    const e = new Date(d); e.setDate(e.getDate() + 6);
    const f = x => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
    return [f(d), f(e)];
  }

  function classroom(c, canEdit) {
    const cat = CAT().map(x => ({ itemId: x.itemId, name: x.name, price: cost(x.base, c.people.length), art: x.art, zone: x.zone, size: x.size }));
    return {
      ok: true, canEdit, balance: c.earned - c.spent, earnedTotal: c.earned,
      items: c.items.filter(i => i.placed).map(i => ({ id: i.id, itemId: i.itemId, x: i.x, y: i.y })),
      storage: c.items.filter(i => !i.placed).map(i => ({ id: i.id, itemId: i.itemId })),
      catalog: cat,
    };
  }

  function boardsBody(c, meId, isTeacher) {
    const [weekStart, weekEnd] = weekRange();
    const body = {
      ok: true, enabled: c.enabled, showFull: c.showFull, weekStart, weekEnd,
      boards: BOARDS.map(def => shape(def, c, meId, c.showFull)),
    };
    if (isTeacher) {
      body.timezone = 'America/Chicago';
      body.students = c.people.map(p => ({ id: p.id, name: shortName(p.name), hidden: !!p.hidden }));
    }
    return body;
  }

  function handle(role, method, path, body) {
    const db = load();
    const p = String(path).split('?')[0];
    let m;
    if (role === 'student') {
      const id = sessionClass(), c = cls(db, id);
      const mine = sessionName();
      let me = c.people.find(x => x.name.toLowerCase() === mine.toLowerCase());
      if (mine && !me) { me = { id: 'me', name: mine, hidden: false }; c.people.splice(3, 0, me); }
      if (p === '/api/student/leaderboard') {
        if (!c.enabled) return { ok: true, enabled: false, showFull: false, weekStart: '', weekEnd: '', boards: [] };
        return boardsBody(c, me ? me.id : null, false);
      }
      if (p === '/api/student/classroom') return classroom(c, false);
      return { ok: false, status: 404, error: 'Not found' };
    }
    if (!(m = p.match(/^\/api\/classes\/([^/]+)\/(.+)$/))) return { ok: false, status: 404, error: 'Not found' };
    const c = cls(db, decodeURIComponent(m[1]));
    const what = `${method} ${m[2]}`;
    let out;
    if (what === 'GET leaderboard') out = boardsBody(c, null, true);
    else if (what === 'PUT leaderboard-settings') {
      if (body?.enabled !== undefined) c.enabled = !!body.enabled;
      if (body?.showFull !== undefined) c.showFull = !!body.showFull;
      out = { ok: true, enabled: c.enabled, showFull: c.showFull, timezone: 'America/Chicago' };
    } else if (what === 'POST leaderboard/hide') {
      const s = c.people.find(x => x.id === body?.studentId);
      if (!s) return { ok: false, status: 404, error: 'Student not found' };
      s.hidden = !!body.hidden;
      out = { ok: true, studentId: s.id, hidden: s.hidden };
    } else if (what === 'GET classroom') out = classroom(c, true);
    else if (what === 'POST classroom/buy') {
      const item = CAT().find(x => x.itemId === body?.itemId);
      if (!item) return { ok: false, status: 404, error: 'That item is not in the shop.' };
      const cost = classroom(c, true).catalog.find(x => x.itemId === item.itemId).price;
      if (c.earned - c.spent < cost) return { ok: false, status: 400, code: 'NOT_ENOUGH_POINTS', error: 'Not enough class points yet.' };
      const row = { id: `ci_${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`, itemId: item.itemId, x: 0.5, y: 0.5, placed: false, price: cost };
      c.items.push(row);
      out = { ...classroom(c, true), boughtId: row.id };
    } else if (what === 'POST classroom/place') {
      const it = c.items.find(x => x.id === body?.id);
      if (!it) return { ok: false, status: 404, error: 'Item not found.' };
      if (body.remove) it.placed = false;
      else { it.placed = true; it.x = Math.max(0, Math.min(1, Number(body.x))); it.y = Math.max(0, Math.min(1, Number(body.y))); }
      out = classroom(c, true);
    } else return { ok: false, status: 404, error: 'Not found' };
    save(db);
    return out;
  }

  window.HW_DEMO_BOARD = { handle };
})();
