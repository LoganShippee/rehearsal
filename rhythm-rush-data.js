'use strict';
/* Rhythm Rush — Static game catalog: speed levels, worlds, skins, trails,
   biomes, default leaderboards, and audio chord progressions. */

window.RR_DATA = {
  SPEED_LEVELS: {
    chill:  { label: 'Andante',    bpm: 72,  inc: 4, max: 144 },
    steady: { label: 'Moderato',   bpm: 86,  inc: 4, max: 154 },
    brisk:  { label: 'Allegretto', bpm: 102, inc: 5, max: 168 },
    hyper:  { label: 'Allegro',    bpm: 118, inc: 6, max: 180 }
  },
  WORLDS: [
    { id: 'w1', num: 1, name: 'Pulse City',          ts: '4/4', bpm: 76,  ties: false, cells: ['q', 'h', 'w', 'qr'],                          biome: 'grid',      hue: 218, gimmick: 'classic',    gimmickLabel: '⚡ Classic Rush',   desc: 'Quarter, half, whole & rest' },
    { id: 'w2', num: 2, name: 'Eighth Alley',        ts: '4/4', bpm: 84,  ties: false, cells: ['q', 'h', 'ee', 'qr', 'hr'],                   biome: 'stage',     hue: 320, gimmick: 'bounce',     gimmickLabel: '🦘 Hyper Bounce',   desc: 'Bouncy jump pads + 8ths' },
    { id: 'w3', num: 3, name: 'Waltz Heights',       ts: '3/4', bpm: 86,  ties: true,  cells: ['q', 'h', 'hd', 'ee', 'qr'],                   biome: 'mountains', hue: 270, gimmick: 'fly',        gimmickLabel: '✈ Sky Ship',        desc: '3/4 flying ship mode & ties' },
    { id: 'w4', num: 4, name: 'Syncopation Station', ts: '4/4', bpm: 88,  ties: false, cells: ['q', 'h', 'ee', 'qr', 'qde', 'er', 'syn'],     biome: 'grid',      hue: 165, gimmick: 'flip',       gimmickLabel: '↕ Gravity Flip',    desc: 'Upside-down ceiling flips each bar' },
    { id: 'w5', num: 5, name: 'Subdivision Lab',     ts: '4/4', bpm: 82,  ties: false, cells: ['q', 'ee', 'ssss', 'ess', 'sse', 'des', 'qr'], biome: 'sonar',     hue: 192, gimmick: 'underwater', gimmickLabel: '🌊 Underwater',     desc: 'Buoyant ocean & sea-mines' },
    { id: 'w6', num: 6, name: 'Triplet Nebula',      ts: '4/4', bpm: 86,  ties: false, cells: ['q', 'h', 'ee', 'trip', 'qr'],                 biome: 'starfield', hue: 255, gimmick: 'wave',       gimmickLabel: '🚀 Zero-G Wave',    desc: 'Space dart wave & triplets' },
    { id: 'w7', num: 7, name: 'Compound Canyon',     ts: '6/8', bpm: 78,  ties: false, cells: ['dq', 'eee', 'qe', 'eq', 'dh', 'dqr', 'desse'],biome: 'mountains', hue: 28,  gimmick: 'canyon',     gimmickLabel: '🏔 Canyon Towers',  desc: 'Tall 6/8 cliffs & rest drops' },
    { id: 'w8', num: 8, name: 'Overdrive Summit',    ts: '4/4', bpm: 94,  ties: true,  cells: ['q', 'ee', 'qde', 'syn', 'ssss', 'trip', 'qr'],biome: 'stage',     hue: 350, gimmick: 'chaos',      gimmickLabel: '🔥 Chaos Gauntlet', desc: 'Rotates Flip, Ship, Ocean & Wave!' }
  ],
  SKINS: [
    { id: 'classic',   name: 'Tempo Bot',       stars: 0,  fill: '#38bdf8' },
    { id: 'treble',    name: 'Treble Visor',    stars: 2,  fill: '#22d3ee' },
    { id: 'metronome', name: 'Metronome Gold',  stars: 5,  fill: '#facc15' },
    { id: 'wireframe', name: 'Neon Wireframe',  stars: 9,  fill: '#c084fc' },
    { id: 'cyber',     name: 'Cyber EQ Synth',  stars: 14, fill: '#f43f5e' },
    { id: 'supernova', name: 'Supernova Crown', stars: 20, fill: '#fbbf24' }
  ],
  TRAILS: [
    { id: 'spark',    name: 'Spark',              stars: 0 },
    { id: 'notes',    name: 'Music Notes ♪',      stars: 3 },
    { id: 'laser',    name: 'Laser Ribbon',       stars: 6 },
    { id: 'prism',    name: 'Prism Rainbow',      stars: 10 },
    { id: 'stardust', name: 'Comet Stardust ✦',   stars: 15 },
    { id: 'nova',     name: 'Supernova Flame 🔥', stars: 21 }
  ],
  BIOMES: ['grid', 'mountains', 'sonar', 'starfield', 'stage'],
  TURBO_SIMPLE_IDS: ['q', 'h', 'ee', 'qr'],
  TURBO_COMP_IDS: ['dq', 'eee', 'qe', 'dqr'],
  PROG_ROOTS: [130.81, 98.0, 110.0, 87.31],
  PROG_CHORDS: [
    [261.63, 329.63, 392.0],
    [196.0,  246.94, 293.66],
    [220.0,  261.63, 329.63],
    [174.61, 220.0,  261.63]
  ],
  ARP_OFFSETS: [2, 2.5, 3, 4, 3, 2.5, 2, 1.5],
  DEFAULT_BOARDS: {
    weekly: [
      { name: 'Maya R.',   animal: 'Neon Otter',   mode: 'pure',   portals: 6, acc: 98, score: 5120 },
      { name: 'Devon K.',  animal: 'Solar Falcon', mode: 'tricks', portals: 5, acc: 94, score: 3680 },
      { name: 'Chloe T.',  animal: 'Pulse Panda',  mode: 'tricks', portals: 4, acc: 91, score: 2940 },
      { name: 'Samir P.',  animal: 'Tempo Lynx',   mode: 'visual', portals: 4, acc: 89, score: 1820 }
    ],
    w1: [
      { name: 'Noah L.',   animal: 'Beat Badger',  mode: 'pure',   portals: 8, acc: 99, score: 4210 },
      { name: 'Ava M.',    animal: 'Echo Finch',   mode: 'tricks', portals: 7, acc: 96, score: 3180 },
      { name: 'Eli C.',    animal: 'Groove Fox',   mode: 'tricks', portals: 5, acc: 92, score: 2450 },
      { name: 'Zoe H.',    animal: 'Pixel Koala',  mode: 'visual', portals: 4, acc: 90, score: 1590 }
    ],
    w2: [
      { name: 'Maya R.',   animal: 'Neon Otter',   mode: 'pure',   portals: 9, acc: 97, score: 4820 },
      { name: 'Devon K.',  animal: 'Solar Falcon', mode: 'tricks', portals: 7, acc: 94, score: 3410 },
      { name: 'Chloe T.',  animal: 'Pulse Panda',  mode: 'tricks', portals: 6, acc: 91, score: 2890 },
      { name: 'Samir P.',  animal: 'Tempo Lynx',   mode: 'visual', portals: 5, acc: 89, score: 1750 }
    ],
    w3: [
      { name: 'Clara B.',  animal: 'Waltz Swan',   mode: 'pure',   portals: 7, acc: 96, score: 4390 },
      { name: 'Lucas D.',  animal: 'Synth Hawk',   mode: 'tricks', portals: 6, acc: 93, score: 3250 },
      { name: 'Priya S.',  animal: 'Rhythm Owl',   mode: 'tricks', portals: 5, acc: 90, score: 2610 },
      { name: 'Ben W.',    animal: 'Metro Wolf',   mode: 'visual', portals: 4, acc: 88, score: 1640 }
    ],
    w4: [
      { name: 'Devon K.',  animal: 'Solar Falcon', mode: 'pure',   portals: 8, acc: 95, score: 5240 },
      { name: 'Maya R.',   animal: 'Neon Otter',   mode: 'tricks', portals: 7, acc: 94, score: 3890 },
      { name: 'Jordan V.', animal: 'Sync Tiger',   mode: 'tricks', portals: 5, acc: 91, score: 2980 },
      { name: 'Tessa N.',  animal: 'Bass Heron',   mode: 'visual', portals: 4, acc: 87, score: 1840 }
    ],
    w5: [
      { name: 'Maya R.',   animal: 'Neon Otter',   mode: 'pure',   portals: 7, acc: 96, score: 5610 },
      { name: 'Liam G.',   animal: 'Turbo Mink',   mode: 'tricks', portals: 6, acc: 93, score: 4120 },
      { name: 'Chloe T.',  animal: 'Pulse Panda',  mode: 'tricks', portals: 5, acc: 90, score: 3190 },
      { name: 'Samir P.',  animal: 'Tempo Lynx',   mode: 'visual', portals: 4, acc: 86, score: 2010 }
    ],
    w6: [
      { name: 'Clara B.',  animal: 'Waltz Swan',   mode: 'pure',   portals: 7, acc: 97, score: 4980 },
      { name: 'Noah L.',   animal: 'Beat Badger',  mode: 'tricks', portals: 6, acc: 92, score: 3560 },
      { name: 'Ava M.',    animal: 'Echo Finch',   mode: 'tricks', portals: 5, acc: 89, score: 2740 },
      { name: 'Eli C.',    animal: 'Groove Fox',   mode: 'visual', portals: 4, acc: 88, score: 1790 }
    ],
    w7: [
      { name: 'Priya S.',  animal: 'Rhythm Owl',   mode: 'pure',   portals: 8, acc: 96, score: 5380 },
      { name: 'Devon K.',  animal: 'Solar Falcon', mode: 'tricks', portals: 6, acc: 93, score: 3790 },
      { name: 'Lucas D.',  animal: 'Synth Hawk',   mode: 'tricks', portals: 5, acc: 91, score: 2960 },
      { name: 'Zoe H.',    animal: 'Pixel Koala',  mode: 'visual', portals: 4, acc: 87, score: 1880 }
    ],
    w8: [
      { name: 'Maya R.',   animal: 'Neon Otter',   mode: 'pure',   portals: 12, acc: 96, score: 7840 },
      { name: 'Liam G.',   animal: 'Turbo Mink',   mode: 'tricks', portals: 9,  acc: 93, score: 5490 },
      { name: 'Devon K.',  animal: 'Solar Falcon', mode: 'tricks', portals: 8,  acc: 91, score: 4620 },
      { name: 'Jordan V.', animal: 'Sync Tiger',   mode: 'visual', portals: 6,  acc: 88, score: 2850 }
    ],
    custom: [
      { name: 'Chloe T.',  animal: 'Pulse Panda',  mode: 'pure',   portals: 7, acc: 95, score: 4480 },
      { name: 'Ben W.',    animal: 'Metro Wolf',   mode: 'tricks', portals: 6, acc: 92, score: 3320 },
      { name: 'Tessa N.',  animal: 'Bass Heron',   mode: 'tricks', portals: 5, acc: 90, score: 2640 },
      { name: 'Samir P.',  animal: 'Tempo Lynx',   mode: 'visual', portals: 4, acc: 89, score: 1710 }
    ]
  }
};
