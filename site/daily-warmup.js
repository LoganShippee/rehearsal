(() => {
  const root = document.querySelector('.dw');
  if (!root) return;
  const $ = (s) => root.querySelector(s);

  const ENSEMBLES = ['band', 'choir', 'orchestra', 'general'];
  const NAMES = { band: 'Band', choir: 'Choir', orchestra: 'Orchestra', general: 'General music' };
  const LEVELS = ['Beginner', 'Intermediate', 'Advanced'];
  const TEMPO = [60, 76, 92];
  const DO = { band: 'play', choir: 'sing', orchestra: 'play', general: 'sing' };

  // Each entry is "Title|What to do|Easier version|Harder version" (the last two are optional).
  const READY = {
    band: [
      'Tall and ready|Sit on the front half of the chair with feet flat. Breathe in for 4 counts and out for 4, twice.',
      'Instrument up|Set up quietly. Check your posture and hand position, then breathe in for 4 counts.',
      'Warm air|Blow warm air onto your hand for 8 counts. Keep the air steady, like fogging a window.',
      'Silent fingers|With no sound, move your fingers or slide through the first five notes of a scale while the room is quiet.',
      'Listen first|Close your eyes for 10 seconds and name three sounds you hear. Then breathe in together.',
      'Breathe and hiss|Breathe in for 4, then hiss on "sss" for 8 counts. Save some air for the end.'
    ],
    choir: [
      'Tall and ready|Stand with feet apart and knees soft. Raise your shoulders, drop them, and breathe in for 4 counts.',
      'Stretch and sigh|Stretch both arms up, then sigh down as you lower them. Repeat twice.',
      'Hand on belly|Put a hand on your belly. Breathe in so the hand moves out, then hiss out for 8 counts.',
      'Face and jaw|Gently massage your cheeks and jaw. Chew silently ten times, then yawn once.',
      'Listen first|Close your eyes for 10 seconds and name three sounds you hear. Then breathe in together.',
      'Sip and hold|Sip air in through a straw shape for 4 counts, hold 2, and release on "sss" for 6.'
    ],
    orchestra: [
      'Tall and ready|Sit tall with feet flat and instrument ready. Breathe in for 4 counts and out for 4.',
      'Shake it out|Shake out your hands and arms for 10 seconds. Then set your hold with loose fingers.',
      'Check your hold|Check your left hand, right hand and posture. Look at a neighbor and fix one thing.',
      'Silent bows|Move your bow slowly through the air as if playing a long note. Keep it straight. Winds finger silently.',
      'Listen first|Close your eyes for 10 seconds and name three sounds you hear. Then breathe in together.',
      'Breathe in time|Breathe in for 2 counts, out for 2. Then 3 and 3, then 4 and 4.'
    ],
    general: [
      'Tall and ready|Stand or sit tall. Breathe in for 4 counts and out for 4, twice.',
      'Stretch and shake|Stretch up high, then shake out your hands, arms and shoulders for 10 seconds.',
      'Listen first|Close your eyes for 10 seconds and name three sounds you hear. Then breathe in together.',
      'Hand on belly|Put a hand on your belly. Breathe in so the hand moves out, then hiss out for 8 counts.',
      'Pat the beat|Pat your knees to a steady beat for 8 counts. Match the person next to you.',
      'Wake up your voice|Hum quietly on a comfortable note for one breath. Feel the buzz in your lips.'
    ]
  };

  const SOUND = {
    band: [
      'Long tones|Play a comfortable note for 8 counts at medium volume. Keep the sound steady.|Hold it for 4 counts.|Hold 16 counts, soft, with no wobble.',
      'Grow and fade|Play one note: grow louder for 4 counts, then softer for 4.|Use 2 counts each way.|Use 8 counts each way.',
      'Slurred pairs|Slur two neighboring notes up and back down. Keep the air moving between them.|Stay inside five notes.|Slur three-note groups up the scale.',
      'Clean starts|Tongue four even notes on one pitch, then hold the fifth. Make every start clear.|Use quarter notes only.|Use eighth notes.',
      'Match the pitch|One student plays a note. Everyone matches it and holds. Listen for wobbles in the sound.|Use a note everyone knows well.|Add the third and fifth above it.',
      'Scale in whole notes|Play a scale up and back down in whole notes. Match the length of every note.|Play only the first five notes.|Play two octaves if you can.',
      'Dynamics ladder|Play one note at p, then mf, then f, then back down. Make each level clearly different.|Use only soft, medium and loud.|Add a crescendo between each level.'
    ],
    choir: [
      'Tall vowel|Sing "ah" on a comfortable note for 8 counts. Keep your mouth tall and relaxed.|Hold it for 4 counts.|Hold 16 counts, soft, with no wobble.',
      'Lip trill|Lip trill gently up and down a five-note pattern. Keep the air steady.|Glide on three notes.|Glide up a full octave.',
      'Hum to open|Hum on "mm", then open to "ah" on the same note. Keep the sound forward.|Use a single note.|Use a five-note pattern.',
      'Siren|Slide low to high and back, like a siren, on "oo". Stay smooth.|Use a small slide.|Use your whole range.',
      'Vowel shapes|Sing one note on ee, eh, ah, oh, oo. Change the shape without changing the pitch.|Use only ah, oh, oo.|Move through the vowels twice as fast.',
      'Sigh and hold|Sigh from high to low on "oo", then sing one long, soft note on "oo".|Hold for 4 counts.|Hold for 12 counts.',
      'Soft to loud|Sing one note softly, grow louder, then fade. Keep the pitch and tone the same.|Use two levels, soft and loud.|Add a smooth change over 8 counts.'
    ],
    orchestra: [
      'Open strings|Play each open string with a full, even bow. Aim for the same sound on every string. Winds hold long tones.|Use half bows.|Use whole bows, 8 counts each.',
      'Bow lanes|Play one note, keeping the bow straight and in one lane between the bridge and fingerboard. Winds keep air steady.|Use slow quarter notes.|Move to a new lane each 4 counts.',
      'Slow bows|Play a long note with a slow, even bow: 8 counts down, 8 up. Winds hold the note for 8 counts.|Use 4 counts each way.|Use 12 counts each way.',
      'Pulse on open strings|Play a steady beat on an open string, softly. Keep the sound clear and even. Winds tongue on one note.|Use pizzicato.|Alternate two strings.',
      'Even bows|Play four even notes on one pitch, down up down up, with the same sound each time. Winds tongue evenly.|Use quarter notes.|Use eighth notes.',
      'Scale in long bows|Play a scale up and back down, one note per bow. Make every note the same length.|Use only the first five notes.|Play two octaves.',
      'Dynamics ladder|Play one note at p, then mf, then f, and back. Change the bow speed, not the pressure.|Use only soft, medium and loud.|Add a crescendo between each level.'
    ],
    general: [
      'Hum a note|Hum a comfortable note for 8 counts. Keep the hum steady and smooth.|Hold for 4 counts.|Hold 12 counts.',
      'Siren|Slide your voice from low to high and back, like a siren, on "oo".|Use a small slide.|Use your whole range.',
      'Sing on "loo"|Sing a simple five-note pattern on "loo". Keep each note smooth and gentle.|Use three notes.|Go up a step each time.',
      'Match the pitch|The leader sings one note. Everyone matches it and holds. Listen for one voice.|Use a note everyone knows.|Add the note a third higher.',
      'Vowel shapes|Sing one note on ee, eh, ah, oh, oo. Change the shape without changing the pitch.|Use only ah, oh, oo.|Move through the vowels twice as fast.',
      'Soft to loud|Sing one note softly, grow louder, then fade. Keep the pitch the same.|Use two levels, soft and loud.|Add a smooth change over 8 counts.',
      'Echo sounds|The leader makes a short sound: hum, buzz, or sigh. Everyone echoes it exactly.|Use one sound.|Link two sounds together.'
    ]
  };

  // Shared "put it together" activities. {do} becomes play or sing.
  const TOGETHER = [
    'Both together|{Do} the notes of the day using the rhythm of the day. Repeat once with a steady beat.|Go slowly and stop after the first bar.|Add a crescendo across the pattern.',
    'Echo the leader|The leader {do}s the pattern one bar at a time. Everyone echoes it exactly.|Echo half a bar at a time.|Echo with your eyes closed.',
    'Pass it down|Each row {do}s the pattern in turn with no gap in the beat. Keep the pulse alive.|Use only the first bar.|Pass it between four small groups.',
    'Two moods|{Do} the pattern loudly, then softly. Same notes, different mood.|Use only soft and loud.|Add smooth and crisp as well.',
    'Eyes up|{Do} the pattern from memory while watching the leader.|Look at the music for the first bar.|Memorize it, then {do} it a step higher.',
    'Plan the breath|Decide where to breathe, then {do} the pattern with everyone breathing together.|Breathe after the first bar.|Breathe only once in the whole pattern.',
    'Smooth, then short|{Do} the pattern smoothly, then short and crisp. Notice the difference.|Use smooth only.|Alternate bar by bar.',
    'Make it musical|{Do} the pattern with one swell in the middle. Agree on the loudest note.|Use one soft ending.|Add a pause on the last note.'
  ];

  const KEYS = {
    band: ['Concert B-flat', 'Concert E-flat', 'Concert F', 'Concert A-flat', 'Concert C', 'Concert G'],
    choir: ['C', 'F', 'G', 'B-flat', 'D', 'E-flat'],
    orchestra: ['D', 'G', 'C', 'A', 'F', 'B-flat'],
    general: ['C', 'G', 'F', 'D', 'B-flat', 'A']
  };
  const SOLFEGE = ['do', 're', 'mi', 'fa', 'sol', 'la', 'ti', 'do'];

  // Rhythm cells: [syllables, beats, level needed to use it].
  const CELLS = [
    ['ta', 1, 0], ['ti-ti', 1, 0], ['sh', 1, 0], ['ta-a', 2, 0],
    ['ti-ka-ti-ka', 1, 1], ['ta-a-a', 3, 1], ['ti-ta-ti', 2, 2], ['ti-ti ta', 2, 2]
  ];

  const state = { ens: 'band', level: 1, offset: 0 };

  // Same seed, same material: no clock and no randomness.
  function rng(seed) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // Whole days since 1970 for the date on this device's calendar.
  function dayNumber(offset) {
    const n = new Date();
    return Math.floor(Date.UTC(n.getFullYear(), n.getMonth(), n.getDate()) / 86400000) + offset;
  }

  function parse(entry) {
    const [title, text, easy, hard] = entry.split('|');
    return { title, text, easy, hard };
  }

  function pick(list, day, step) {
    return parse(list[(((day * step) % list.length) + list.length) % list.length]);
  }

  function withLevel(item, level) {
    const extra = level === 0 ? item.easy : level === 2 ? item.hard : '';
    return item.text + (extra ? ' ' + extra : '');
  }

  function makeRhythm(rand, level) {
    const bars = [];
    for (let b = 0; b < 2; b++) {
      const bar = [];
      let beats = 0;
      while (beats < 4) {
        const room = 4 - beats;
        let options = CELLS.filter((c) => c[2] <= level && c[1] <= room);
        // Rests only in the middle; the last cell should sound.
        if (b === 1 && room <= 2) options = options.filter((c) => c[0] !== 'sh');
        if (bar.length === 0) options = options.filter((c) => c[0] !== 'sh');
        const cell = options[Math.floor(rand() * options.length)];
        bar.push(cell[0]);
        beats += cell[1];
      }
      bars.push(bar.join('  '));
    }
    return bars.join('   |   ');
  }

  function makeNotes(rand, level) {
    const top = level === 0 ? 5 : 8;
    const length = level === 0 ? 5 : level === 1 ? 6 : 7;
    const steps = level === 0 ? [-1, 1] : level === 1 ? [-2, -1, 1, 2] : [-3, -2, -1, 1, 2, 3, 4];
    const notes = [1];
    for (let i = 1; i < length - 1; i++) {
      const last = notes[notes.length - 1];
      const options = steps.map((s) => last + s).filter((n) => n >= 1 && n <= top && n !== last);
      notes.push(options[Math.floor(rand() * options.length)]);
    }
    notes.push(level === 0 ? 1 : rand() < 0.5 ? 1 : 5);
    return notes;
  }

  function buildDay() {
    const day = dayNumber(state.offset);
    const { ens, level } = state;
    const rand = rng(day * 7919 + ENSEMBLES.indexOf(ens) * 131 + level * 17);
    const keys = KEYS[ens];
    const key = keys[((day % keys.length) + keys.length) % keys.length];
    const noteLine = makeNotes(rand, level);
    const rhythm = makeRhythm(rand, level);
    const verb = DO[ens];
    const Verb = verb[0].toUpperCase() + verb.slice(1);
    const sound = pick(SOUND[ens], day, 1);
    const ready = pick(READY[ens], day, 1);
    const together = parse(TOGETHER[((day % TOGETHER.length) + TOGETHER.length) % TOGETHER.length]
      .replace(/\{Do\}/g, Verb).replace(/\{do\}/g, verb));
    const keyWord = key + ' major';
    const notesHow = {
      band: 'Play these scale steps on your instrument in ' + keyWord + '. Transposing instruments play their own matching key.',
      choir: 'Sing the pattern on numbers, then on solfege, starting from do in ' + keyWord + '.',
      orchestra: 'Play the pattern in ' + keyWord + ' with one note per bow, then repeat it with the rhythm.',
      general: 'Sing the pattern on numbers, then solfege. Show the hand signs if you know them.'
    }[ens];
    return {
      day,
      focus: sound.title,
      steps: [
        { kind: 'Get ready', title: ready.title, text: ready.text },
        { kind: 'Sound', title: sound.title, text: withLevel(sound, level) },
        {
          kind: 'Rhythm', title: 'Say it, clap it',
          text: 'Say the rhythm with the syllables, then clap it. Then ' + verb + ' it on one note. Pat the beat the whole time at ' + TEMPO[level] + ' BPM.',
          show: rhythm, note: 'Four beats in each bar. sh = rest.'
        },
        {
          kind: 'Notes', title: key + ' major',
          text: notesHow,
          show: noteLine.join('  '), note: noteLine.map((n) => SOLFEGE[n - 1]).join('  ')
        },
        { kind: 'Put it together', title: together.title, text: withLevel(together, level) }
      ]
    };
  }

  function render() {
    const data = buildDay();
    const d = new Date();
    d.setHours(12, 0, 0, 0);
    d.setDate(d.getDate() + state.offset);
    const label = d.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
    $('.dw-date').textContent = (state.offset === 0 ? 'Today, ' : '') + label;
    $('.dw-focus').textContent = data.focus;
    $('.dw-meta').textContent = '5 minutes · ' + NAMES[state.ens] + ' · ' + LEVELS[state.level];
    const list = $('.dw-steps');
    list.textContent = '';
    data.steps.forEach((s) => {
      const li = document.createElement('li');
      li.className = 'dw-step';
      const time = document.createElement('div');
      time.className = 'dw-time';
      time.textContent = '1 min';
      const body = document.createElement('div');
      const add = (tag, cls, text, parent) => {
        const el = document.createElement(tag);
        el.className = cls;
        el.textContent = text;
        (parent || body).appendChild(el);
        return el;
      };
      add('p', 'dw-kind', s.kind);
      add('h3', 'dw-title', s.title);
      add('p', 'dw-text', s.text);
      if (s.show) {
        const box = document.createElement('div');
        box.className = 'dw-show';
        add('strong', '', s.show, box);
        add('span', '', s.note, box);
        body.appendChild(box);
      }
      li.append(time, body);
      list.appendChild(li);
    });
  }

  function save() {
    try { localStorage.setItem('dw-prefs', JSON.stringify({ ens: state.ens, level: state.level })); } catch (e) { /* private mode */ }
  }

  function load() {
    try {
      const p = JSON.parse(localStorage.getItem('dw-prefs') || '{}');
      if (ENSEMBLES.includes(p.ens)) state.ens = p.ens;
      if ([0, 1, 2].includes(p.level)) state.level = p.level;
    } catch (e) { /* ignore */ }
    root.querySelector('input[value="' + state.ens + '"]').checked = true;
    $('#dw-level').value = String(state.level);
  }

  function setProjector(on) {
    root.classList.toggle('is-projector', on);
    $('.dw-project').setAttribute('aria-pressed', String(on));
    $('.dw-project').textContent = on ? 'Exit projector view' : 'Projector view';
  }

  root.addEventListener('change', (e) => {
    if (e.target.name === 'dw-ensemble') state.ens = e.target.value;
    else if (e.target.id === 'dw-level') state.level = Number(e.target.value);
    else return;
    save();
    render();
  });

  root.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-dw]');
    if (!btn) return;
    const act = btn.dataset.dw;
    if (act === 'prev') state.offset--;
    else if (act === 'next') state.offset++;
    else if (act === 'today') state.offset = 0;
    else if (act === 'print') return window.print();
    else if (act === 'project') {
      const on = !root.classList.contains('is-projector');
      setProjector(on);
      if (on && root.requestFullscreen) root.requestFullscreen().catch(() => {});
      else if (!on && document.fullscreenElement) document.exitFullscreen();
      return;
    }
    render();
  });

  document.addEventListener('fullscreenchange', () => {
    if (!document.fullscreenElement && root.classList.contains('is-projector')) setProjector(false);
  });

  load();
  render();
})();
