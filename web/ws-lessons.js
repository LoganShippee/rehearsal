'use strict';
/* Lessons for the starter worksheets (ws-starters.js): the short explanation each part opens with, set out
   like a page of a theory workbook: the idea in a few sentences, a memory trick, and a labeled example.
   WS.LESSONS[key] = { title, text, examples: [{ notation, caption }] }. A teacher can change any of it
   in the builder. Words are plain text: a blank line is a new paragraph, "- " lines are a list. */
var WS = globalThis.WS || (globalThis.WS = {});

WS.LESSONS = (() => {
  // 'E4 G4 C5+E5' -> notes for a staff; '+' stacks a chord. b = flat, # = sharp, bb = double flat.
  const N = s => s.split(' ').map(t => t.split('+').map(x => {
    const m = /^([A-G])(bb|b|#)?(\d)$/.exec(x);
    return { l: m[1], acc: { bb: -2, b: -1, '#': 1 }[m[2]] || 0, oct: Number(m[3]) };
  }));
  const staff = (clef, notes, labels, more) => Object.assign({ clef, notes: N(notes), labels: labels.split(' ') }, more);
  const ex = (notation, caption) => ({ notation, caption });
  const dg = (diagram, caption) => ({ diagram, caption });   // a drawn diagram (ws-diagrams.js) in place of a staff

  const L = {
    treble: { title: 'The treble clef',
      text: 'Music is written on a staff: 5 lines and the 4 spaces between them. The higher a note sits on the staff, the higher it sounds.\n\nThe treble clef is the sign at the start of the staff. It is also called the G clef, because its curl circles the line for G, the second line from the bottom.\n\n- Lines, bottom to top: E G B D F. Remember "Every Good Boy Does Fine."\n- Spaces, bottom to top: F A C E. They spell FACE.',
      examples: [ex(staff('treble', 'E4 F4 G4 A4 B4 C5 D5 E5 F5', 'E F G A B C D E F'), 'Climbing the staff one step at a time, the letters go in order: line, space, line, space. After G, start again at A.'), ex(staff('treble', 'E4 G4 B4 D5 F5', 'E G B D F'), 'Line notes: Every Good Boy Does Fine'), ex(staff('treble', 'F4 A4 C5 E5', 'F A C E'), 'Space notes spell FACE')] },
    bass: { title: 'The bass clef',
      text: 'Low instruments and the left hand on the piano read the bass clef. It is also called the F clef, because its two dots sit on either side of the line for F, the fourth line from the bottom.\n\n- Lines, bottom to top: G B D F A. Remember "Good Boys Do Fine Always."\n- Spaces, bottom to top: A C E G. Remember "All Cows Eat Grass."',
      examples: [ex(staff('bass', 'G2 A2 B2 C3 D3 E3 F3 G3 A3', 'G A B C D E F G A'), 'The letters go in order here too: line, space, line, space. If you know a line note, the space just above it is the next letter.'), ex(staff('bass', 'G2 B2 D3 F3 A3', 'G B D F A'), 'Line notes: Good Boys Do Fine Always'), ex(staff('bass', 'A2 C3 E3 G3', 'A C E G'), 'Space notes: All Cows Eat Grass')] },
    ledger: { title: 'Ledger lines',
      text: 'Ledger lines are short extra lines used for notes above or below the staff. To read one, count letters up or down from a note you know, just as on the staff.',
      examples: [ex(staff('treble', 'F5 G5 A5 B5 C6', 'F G A B C'), 'Counting up from the top line (F): space, ledger line, space, ledger line.'), ex(staff('treble', 'E4 D4 C4 B3 A3', 'E D C B A'), 'Counting down from the bottom line (E): space, ledger line, space, ledger line.')] },
    enharmonic: { title: 'Accidentals and enharmonic notes',
      text: 'Accidentals are signs that raise or lower a note by a half step (the very next key on a piano):\n- Sharp (♯): a half step higher\n- Flat (♭): a half step lower\n- Natural (♮): cancels a sharp or flat\n\nThe sign is written before the note, but said after it: "F sharp."\n\nEnharmonic notes are written differently but sound the same. F# and Gb are one key on the piano.\n- C# = Db, D# = Eb, F# = Gb, G# = Ab, A# = Bb\n- E and F have no black key between them, and neither do B and C. So E# = F, Fb = E, B# = C and Cb = B.',
      examples: [ex(staff('treble', 'F#4 Bb4 C#5 Eb5', 'F# Bb C# Eb'), 'Accidentals sit just before the note they change.'), dg('enharmonicPairs', 'Each pair is one key with two names.'), dg('keyboard', 'E and F, and B and C, are only a half step apart, with no black key between.')] },
    noteValues: { title: 'Note and rest values',
      text: 'A note\'s shape tells you how long it lasts. In 4/4 time the quarter note gets one beat, and the other notes are measured against it.',
      examples: [dg('rhythmTree', 'Each note lasts as long as two of the next shorter note: a whole note is 2 half notes, 4 quarter notes, 8 eighth notes or 16 sixteenth notes.'), dg('restTree', 'Every note has a rest that lasts just as long. A rest is a silence, and it follows the same tree.'), dg('valueSteps', 'A dot adds half a note\'s value. A tie joins two notes of the same pitch into one sound. Syncopation puts notes between the beats. A count in brackets is held, not said.')] },
    counting: { title: 'Counting in 4/4',
      text: 'Count every beat out loud: "1 2 3 4." A note lasts until the next one starts, so keep counting inside long notes. Numbers in brackets are held or silent: think them, but don\'t say them.\n\nA measure is the space between two bar lines. In 4/4, each measure holds exactly 4 beats. To finish a measure, add up the beats that are already there. What is missing is the answer.',
      examples: [dg('countingSteps', 'Each kind of note, with how to count it.')] },
    timeSigs: { title: 'Time signatures',
      text: 'The time signature is the two numbers at the start of the music. It tells you how to count every measure.',
      examples: [dg('timeSigAnatomy', 'What the two numbers mean.'), dg('timeSigGuide', 'The common time signatures, with a measure of each.')] },
    majorKeys: { title: 'Major key signatures',
      text: 'The key signature is the group of sharps or flats at the start of every line. It tells you which notes are always sharp or flat, so the music doesn\'t need a sign on each one.\n\nSharps and flats always come in the same order. The circle of fifths shows it like a clock: going clockwise, each key adds one sharp; going counterclockwise, each key adds one flat.\n\nTwo to remember: C major has no sharps or flats, and F major has one flat (Bb).',
      examples: [dg('orderOfAccidentals', 'Add them in this order, one more for each sharp or flat.'), dg('circleOfFifths', 'The circle of fifths: major keys outside, minor keys inside.'), dg('nameTheKey', 'To name the key, use the last sharp or the second-to-last flat.')] },
    minorKeys: { title: 'Minor keys and relative keys',
      text: 'Every key signature belongs to two keys: a major key and its relative minor. They use the very same notes, but each starts on a different one.',
      examples: [dg('relativeKeys', 'Find the relative minor 3 half steps below do, on la.')] },
    majorScales: { title: 'Major scales',
      text: 'A scale is a row of notes that climbs by step. Every major scale uses the same pattern of whole steps (W) and half steps (H): W W H W W W H.\n\nUse each letter once, in order, so a scale never has both F and F#. The notes are numbered 1 to 8, and singers give them the syllables do re mi fa sol la ti do.',
      examples: [dg('scaleStaffs', 'Two major scales, each step marked W or H.')] },
    intervals: { title: 'Intervals in an octave',
      text: 'An interval is the distance between two notes. It has a number and a kind.\n\nNumber: count the letters from the bottom note to the top note, including both. C up to E is C D E, so it is a 3rd. On the staff, line to the next line is a 3rd, and line to the next space is a 2nd.\n\nKind: imagine the major scale that starts on the bottom note.\n- The 2nd, 3rd, 6th and 7th are Major (M).\n- The unison, 4th, 5th and octave are Perfect (P).\n- One half step smaller than major is minor (m): C to Eb is a minor 3rd.',
      examples: [ex(staff('treble', 'C4 D4 E4', 'C D E'), 'Count the letters, both notes included: C D E is three, so C up to E is a 3rd.'), ex(staff('treble', 'C4+D4 C4+E4 C4+F4 C4+G4 C4+A4 C4+B4 C4+C5', 'M2 M3 P4 P5 M6 M7 P8'), 'Up from C: every note of the C major scale'), ex(staff('treble', 'C4+E4 C4+Eb4 D4+A4 E4+G4', 'M3 m3 P5 m3'), 'A major 3rd made a half step smaller is minor.')] },
    triads: { title: 'Triads',
      text: 'A triad is a chord of three notes stacked in 3rds: the root (the bottom note, which gives the chord its name), the third, and the fifth. In root position the notes sit all on lines or all in spaces.\n\nThe kind of triad depends on its two 3rds:\n- Major: major 3rd, then minor 3rd (C E G)\n- Minor: minor 3rd, then major 3rd (C Eb G)\n- Diminished: two minor 3rds (C Eb Gb)\n- Augmented: two major 3rds (C E G#)',
      examples: [ex(staff('treble', 'C4+E4+G4 C4+Eb4+G4 C4+Eb4+Gb4 C4+E4+G#4', 'C Cm C° C+'), 'C major, C minor, C diminished, C augmented')] },
    inversions: { title: 'Inversions',
      text: 'A triad doesn\'t always have its root on the bottom. Whichever note is lowest decides the position:\n- Root position: the root is lowest\n- 1st inversion: the third is lowest\n- 2nd inversion: the fifth is lowest\n\nTo find the root of any triad, move the notes around until they stack in 3rds. The bottom note of the stack is the root.\n\nFigured bass is a shorthand written under the bass note: 5/3 means root position, 6 means 1st inversion, 6/4 means 2nd inversion.',
      examples: [ex(staff('treble', 'C4+E4+G4 E4+G4+C5 G4+C5+E5', 'Root 1st 2nd'), 'C major in root position, 1st inversion and 2nd inversion')] },
    roman: { title: 'Roman numerals and cadences',
      text: 'Build a triad on each note of a major scale and you get seven chords. Roman numerals name them by their scale number:\n- Capital letters are major: I, IV, V\n- Small letters are minor: ii, iii, vi\n- ° means diminished: vii°\n\nA cadence is the pair of chords at the end of a phrase, like punctuation:\n- Authentic, V to I: sounds finished, like a period\n- Plagal, IV to I: the "Amen" at the end of a hymn\n- Half: ends on V and sounds unfinished, like a question\n- Deceptive: V goes to vi instead of I, a surprise',
      examples: [ex(staff('treble', 'C4+E4+G4 D4+F4+A4 E4+G4+B4 F4+A4+C5 G4+B4+D5 A4+C5+E5 B4+D5+F5', 'I ii iii IV V vi vii°'), 'The chords of C major')] },
    sevenths: { title: 'Seventh chords',
      text: 'Stack one more 3rd on top of a triad and you get a seventh chord: root, third, fifth and seventh.\n\n- Major 7th (Cmaj7): major triad + major 7th: C E G B\n- Dominant 7th (C7): major triad + minor 7th: C E G Bb. It is the V7 chord of a key and wants to move to I.\n- Minor 7th (Cm7): minor triad + minor 7th: C Eb G Bb\n- Half-diminished 7th (Cø7): diminished triad + minor 7th: C Eb Gb Bb\n- Diminished 7th (C°7): diminished triad + diminished 7th: C Eb Gb Bbb',
      examples: [ex(staff('treble', 'C4+E4+G4+B4 C4+E4+G4+Bb4 C4+Eb4+G4+Bb4 C4+Eb4+Gb4+Bb4', 'Cmaj7 C7 Cm7 Cø7'), 'Seventh chords on C')] },
    dynamicsTempo: { title: 'Dynamics and tempo',
      text: 'Dynamics tell you how loud or soft to play. Tempo tells you how fast. These words are Italian, and they are usually shortened to a few letters.\n\nTwo more: sfz (sforzando) is one sudden, strong accent, and fp (fortepiano) is loud, then suddenly soft.',
      examples: [dg('dynamics', 'Dynamics from softest to loudest, and how to get louder or softer.'), dg('tempo', 'Tempo words from slowest to fastest, and words that change the speed.')] },
    articulation: { title: 'Articulation and road signs',
      text: 'Articulations tell you how to play each note. Road signs tell you where to go next in the music.\n\nTwo more you will hear: vibrato is a small, quick variation in pitch. On string instruments, pizzicato (pizz.) means pluck the strings, arco means use the bow, and con sordino means use a mute.',
      examples: [dg('articulations', 'Articulations, drawn the way they appear on a note.'), dg('roadSigns', 'Road signs: where to go next.')] },
    instruments: { title: 'Instrument families',
      text: 'Instruments are grouped into families by how they make their sound.\n- Woodwinds blow air across an edge or through a reed: flute, clarinet, oboe, bassoon, saxophone.\n- Brass buzz their lips into a cup-shaped mouthpiece: trumpet, French horn, trombone, euphonium, tuba.\n- Strings are bowed or plucked: violin, viola, cello, double bass, harp.\n- Percussion is struck, shaken or scraped. Some play pitches (timpani, xylophone, bells); some don\'t (snare drum, cymbals).\n\nIn each family the bigger instrument usually plays lower. High instruments read the treble clef (flute, violin, trumpet); low ones read the bass clef (tuba, trombone, cello, bassoon); the viola reads the alto clef. Trombone, bassoon and cello also use tenor clef for their high notes.',
      examples: [dg('instrumentFamilies', 'The four families and some instruments in each.')] },
    transposing: { title: 'Transposing instruments',
      text: 'Some instruments sound a different note from the one written on their music. The note the audience really hears is called concert pitch. The instrument\'s name (Bb, Eb or F) tells you what sounds when it plays a written C.\n\nTo write a part for one of these instruments, start from the concert pitch and go up by the same distance the instrument sounds lower.',
      examples: [dg('transposingChart', 'What each instrument sounds like, and how to write its part.'), ex(staff('treble', 'C5 Bb4', 'Written Sounds'), 'Bb clarinet or trumpet: written C sounds Bb'), ex(staff('treble', 'C5 F4', 'Written Sounds'), 'French horn: written C sounds F')] },
    reviewPitch: { title: 'Theory review',
      text: 'Quick reminders before you start:\n- Treble lines E G B D F, spaces F A C E. Bass lines G B D F A, spaces A C E G.\n- Sharps go in the order F C G D A E B; flats B E A D G C F.\n- Interval number: count both notes. 2nds, 3rds, 6ths and 7ths are major or minor; unisons, 4ths, 5ths and octaves are perfect.\n- Major triad: major 3rd + minor 3rd. Minor triad: minor 3rd + major 3rd.' },
    reviewRhythm: { title: 'Rhythm review',
      text: 'Quick reminders before you start:\n- In 4/4: whole = 4 beats, half = 2, quarter = 1, eighth = 1/2, sixteenth = 1/4.\n- A dot adds half the note\'s value.\n- Count eighths 1 + 2 +, and sixteenths 1 e + a.\n- Time signature: top = beats in a measure, bottom = the note that gets one beat.' },

    // ---------- Choir: what is special to singers (the Choir starters in ws-starters.js)
    choirScore: { title: 'Reading a choir score',
      text: 'In open score, each voice part has its own staff, stacked from highest to lowest: Soprano, Alto, Tenor, Bass (SATB). Other voices fit in between: mezzo-soprano between soprano and alto, baritone between tenor and bass.\n\nSome music writes the tenors in the bass clef instead. Sometimes two parts share one staff: the higher part\'s stems point up and the lower part\'s stems point down. Closed score (like a hymnal) puts everyone on two staves: soprano and alto share the treble staff, tenor and bass share the bass staff.\n\nTo find your line, find your part\'s staff in the first system, then follow that same staff down every page.',
      examples: [dg('choirScore', 'A choir score with each part labelled.')] },
    solfege: { title: 'Solfège in major keys',
      text: 'Singers give each note of the scale a syllable: do re mi fa sol la ti do. This is movable do: do is always the home note of the key, wherever it sits on the staff. In G major do is G; in F major do is F.\n\nThe syllables stay the same in every key, so a pattern like do–mi–sol always sounds the same, just higher or lower. Once you can hear the syllables, you can sing music you\'ve never seen.\n\n- Do is the home note. Melodies often start and end there.\n- Sol is the 5th note, and the strongest after do.\n- Ti pulls up to do; fa pulls down to mi.',
      examples: [ex(staff('treble', 'C4 D4 E4 F4 G4 A4 B4 C5', 'do re mi fa sol la ti do'), 'C major: do is C'), ex(staff('treble', 'G4 B4 D5 G5', 'do mi sol do', { keySig: 'G' }), 'G major: do is G. Do–mi–sol is the home chord.')] },
    findDo: { title: 'Finding do from the key signature',
      text: 'Before you sing, find do. The key signature tells you where it is.\n\n- Sharps: the last sharp is ti. Go up one step (a half step) to find do. Last sharp F#? Do is G.\n- Flats: the last flat is fa. Count down to do (fa mi re do), or use the shortcut: the second-to-last flat is do. Flats Bb Eb? Do is Bb.\n- No sharps or flats: do is C.\n- One flat (Bb): do is F.\n\nThe name of the major key is the name of do: G major means do is G.',
      examples: [dg('findDoSharps', 'D major: the last sharp, C#, is ti. A half step up is D, so do is D.'), dg('findDoFlats', 'Eb major: the last flat, Ab, is fa. Counting down, fa mi re do, lands on Eb.')] },
    minorLa: { title: 'Minor keys and la',
      text: 'Every key signature belongs to a major key and a minor key that share the same notes. The minor key starts on la, the 6th note of the major scale. It is called the relative minor.',
      examples: [dg('relativeKeys', 'La is 3 half steps below do: do, ti, la. Going up from la, la, ti, do finds the major key.')] },
    choirWords: { title: 'Choir words',
      text: 'Choir music uses some words you won\'t see in band or orchestra music.\n\nThe markings in the score are numbered below. The rest are about how to sing:\n- A cappella: singing with no instruments.\n- Descant: a higher melody sung above the tune.\n- Round: the same melody started at different times.\n- Staggered breathing: singers breathe at different times, so a long note never stops.\n- Diction: saying the words clearly. Blend: voices sounding as one, with no one sticking out.\n- Vibrato: a small, quick wavering of the pitch.\n- Intonation: how well the notes are in tune. Cutoff: the gesture that ends a note together.\n- Harmony: different notes sung together at the same time.',
      examples: [dg('choirMarks', 'A choir score with its markings numbered.')] },
    choirReview: { title: 'Choir review',
      text: 'Quick reminders before you start:\n- SATB: soprano, alto, tenor, bass, highest to lowest. Tenors read treble clef with an 8: an octave lower.\n- In closed score: soprano stems up and alto stems down on the treble staff; tenor up and bass down on the bass staff.\n- Solfège: do re mi fa sol la ti do. Do is the home note.\n- Last sharp is ti; last flat is fa. The key\'s name is do.\n- La-based minor starts on la: la ti do re mi fa sol la.' },
  };
  // The key-signature lesson already covers the order of sharps and flats and the circle of fifths, so those worksheets open with it too.
  L.orderOf = L.circle = L.majorKeys;
  return L;
})();
