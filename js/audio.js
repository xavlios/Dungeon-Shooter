// Sound: three songs and all effects, made with Web Audio from the data below. No sound files.
// Needs nothing from the other files. To make a song louder or softer change its gain,
// an effect its gain, a voice in a song the gain of its track.
window.DS = window.DS || {};

(function (DS) {
  'use strict';

  // ---- songs ----
  // chords: name -> 'bass notes | chord notes', low to high.
  // tracks: how each voice sounds, and what its text in the parts means (plays):
  //   notes  the notes themselves, note:beats, r is a rest
  //   bass   steps of `step` beats, numbers pick the chord's bass notes, - rests, _ holds on
  //   tones  the same with the chord notes; past the last they go on an octave higher
  //   pad    numbers of the chord notes held for as long as the chord lasts
  //   A step or note ending in ! is stronger, in ? weaker. Steps start again when used up.
  // parts: the chords (name or name:beats, a bar if not said), a text per track, drums by bar.
  // beats: the drum patterns, 16 steps to a bar, a line for each drum of DRUMS.
  // Everything is played in `order`, then again without a gap.
  const SONGS = {
    // D minor. The bass walks down the whole scale under a tune that leaps up a sixth and sinks back.
    menu: {
      tempo: 76, gain: 0.52, echo: { beats: 1.5, back: 0.35 },
      chords: {
        Dm: 'd3 a2 | a3 d4 f4', 'Am/C': 'c3 a2 | a3 c4 e4', Bb: 'bb2 d3 | bb3 d4 f4', 'F/A': 'a2 c3 | a3 c4 f4',
        Gm: 'g2 bb2 | g3 bb3 d4', 'Dm/F': 'f2 a2 | a3 d4 f4', Eo: 'e2 g2 | g3 bb3 e4', A: 'a2 c#3 | a3 c#4 e4',
        C: 'c3 g2 | g3 c4 e4', Asus: 'a2 e3 | a3 d4 e4',
      },
      tracks: {
        lead: { plays: 'notes', wave: 'flute', gain: 0.3, attack: 0.03, decay: 0.5, sustain: 0.65, release: 0.35, gate: 0.94, vibrato: 7, echo: 0.3 },
        bell: { plays: 'notes', wave: 'bell', gain: 0.2, attack: 0.004, decay: 0.7, sustain: 0.05, release: 0.5, echo: 0.5, pan: 0.35 },
        arp: { plays: 'tones', step: 0.5, wave: 'bell', gain: 0.21, attack: 0.006, decay: 0.5, sustain: 0.1, release: 0.4, echo: 0.3, pan: -0.25 },
        pad: { plays: 'pad', wave: 'soft', gain: 0.065, attack: 0.5, decay: 1, sustain: 0.8, release: 0.7, spread: 9, lowpass: 900, pan: 0.15 },
        bass: { plays: 'bass', step: 1, wave: 'bass', gain: 0.24, attack: 0.02, decay: 0.8, sustain: 0.6, release: 0.25, gate: 0.95, lowpass: 700 },
        drums: { plays: 'drums', gain: 0.35 },
      },
      beats: { heart: { k: 'x...............' }, turn: { k: 'x.......x...x...' } },
      parts: {
        intro: { chords: 'Dm Dm', arp: '0 1 2 3 2 1 2 1', pad: '0 2', bass: '0 _ _ _ | 0 _ _ 1', drums: 'heart -' },
        A: {
          chords: 'Dm Am/C Bb F/A Gm Dm/F Eo:2 A:2 Dm',
          lead: 'd5:1.5 a4:.5 f5:1.5 e5:.5 | e5:1 c5:2 r:1 | d5:1.5 bb4:.5 f5:1.5 d5:.5 | c5:3 r:1 |'
            + 'bb4:1.5 g4:.5 d5:1.5 c5:.5 | a4:2 r:1 a4:1 | g4:1 bb4:1 a4:1 c#5:1 | d5:3 r:1',
          arp: '0 1 2 1 0 1 2 1', pad: '0 1 2', bass: '0 _ _ 1', drums: 'heart - heart - heart - heart turn',
        },
        B: {
          chords: 'Bb F/A Gm Dm Bb C Asus A',
          lead: 'r:1 d5:1 f5:1.5 d5:.5 | c5:3 r:1 | r:1 bb4:1 d5:1.5 bb4:.5 | a4:3 r:1 |'
            + 'r:1 bb4:1 d5:1 f5:1 | g5:2 e5:1 c5:1 | e5:2 d5:2 | c#5:3 r:1',
          arp: '0 - 2 1 3 - 2 1', pad: '0 1 2', bass: '0 _ 1 _', drums: '- heart - heart - heart - turn',
        },
        A2: {
          chords: 'Dm Am/C Bb F/A Gm Dm/F Eo:2 A:2 Dm',
          lead: 'd5:1.5 a4:.5 f5:1.5 e5:.5 | e5:1 c5:2 r:1 | d5:1.5 bb4:.5 f5:1.5 d5:.5 | c5:3 r:1 |'
            + 'bb4:1.5 d5:.5 g5:1.5 f5:.5 | f5:1 d5:2 r:1 | e5:1 d5:1 c#5:1.5 e5:.5 | d5:3 r:1',
          bell: 'r:4 | r:3 a4:.5 e5:.5 | r:4 | r:2.5 f4:.5 a4:.5 c5:.5 | r:4 | r:2.5 f4:.5 a4:.5 d5:.5 | r:4 | r:2 a4:.5 d5:.5 f5:1',
          arp: '0 1 2 3 2 1 2 1', pad: '0 1 2', bass: '0 _ _ 1', drums: 'heart - heart - heart - heart turn',
        },
      },
      order: ['intro', 'A', 'B', 'A2'],
    },

    // E minor, with an F major chord that darkens every close. Phrases with long rests between them.
    floor: {
      tempo: 72, gain: 0.6, echo: { beats: 1.5, back: 0.42 },
      chords: {
        Em: 'e3 b2 | g3 b3 e4', 'Em/D': 'd3 b2 | g3 b3 e4', C: 'c3 g2 | g3 c4 e4', Am: 'a2 e2 | a3 c4 e4', Emlow: 'e2 b2 | g3 b3 e4',
        G: 'g2 d3 | g3 b3 d4', F: 'f2 c3 | a3 c4 f4', Bsus: 'b2 f#2 | f#3 b3 e4', B: 'b2 f#2 | f#3 b3 d#4',
        'C/E': 'e2 g2 | g3 c4 e4', Dm: 'd3 a2 | a3 d4 f4', 'Am/C': 'c3 e3 | a3 c4 e4',
      },
      tracks: {
        lead: { plays: 'notes', wave: 'flute', gain: 0.22, attack: 0.06, decay: 0.7, sustain: 0.6, release: 0.5, gate: 0.95, vibrato: 6, echo: 0.4 },
        bell: { plays: 'notes', wave: 'bell', gain: 0.24, attack: 0.005, decay: 0.8, sustain: 0.05, release: 0.6, echo: 0.6, pan: 0.35 },
        pluck: { plays: 'tones', step: 0.5, wave: 'bell', gain: 0.21, attack: 0.006, decay: 0.45, sustain: 0.05, release: 0.4, echo: 0.55, pan: -0.35 },
        pad: { plays: 'pad', wave: 'soft', gain: 0.07, attack: 0.7, decay: 1.5, sustain: 0.8, release: 0.9, spread: 10, lowpass: 700 },
        bass: { plays: 'bass', step: 0.5, wave: 'bass', gain: 0.24, attack: 0.03, decay: 1, sustain: 0.55, release: 0.35, gate: 0.96, lowpass: 600 },
        drums: { plays: 'drums', gain: 0.35 },
      },
      beats: {
        heart: { k: 'x..x............' },
        walk: { k: 'x.........x.....', b: '....x.......x...' },
        step: { k: 'x.........x.....', b: '....x.......x.x.' },
        turn: { k: 'x...............', t: '..........x.x.x.' },
      },
      parts: {
        A: {
          chords: 'Em Em/D C Am Emlow G F Bsus:2 B:2',
          lead: 'r:1 b4:1.5 a4:.5 g4:1 | e4:2.5 r:1.5 | r:1 g4:1.5 a4:.5 c5:1 | a4:3 r:1 |'
            + 'r:1 b4:1.5 c5:.5 b4:1 | d5:1 b4:2 r:1 | r:1 c5:1 a4:1.5 g4:.5 | f#4:3 r:1',
          pluck: '0 - - - 1 - 2 - | - - - - - - - -', pad: '0 1 2', bass: '0 _ _ _ _ _ 1 _', drums: 'heart - heart - heart - heart -',
        },
        A2: {
          chords: 'Em Em/D C Am Emlow G F Bsus:2 B:2',
          bell: 'r:3 e5:1 | d5:1 b4:1 r:2 | r:3 e5:1 | c5:1 a4:1 r:2 | r:2 g4:1 b4:1 | d5:2 r:2 | r:1 c5:1 f4:1 a4:1 | b4:3 r:1',
          pluck: '0 - 2 - 1 - 2 -', pad: '0 1 2', bass: '0 _ _ _ _ 0? 1 _', drums: 'walk walk walk step walk walk walk turn',
        },
        B: {
          chords: 'Am G F C/E Dm Am/C F Bsus:2 B:2',
          lead: 'e5:2 c5:1 a4:1 | b4:3 r:1 | a4:1 c5:2 a4:1 | g4:3 r:1 |'
            + 'f4:1 a4:1 d5:2 | c5:1.5 b4:.5 a4:1 r:1 | r:1 a4:1 c5:1 a4:1 | b4:2 f#4:1 r:1',
          pluck: '0 1 2 1 3 - 2 -', pad: '0 1 2', bass: '0 _ _ 0? 0 _ 1 _', drums: 'walk step walk step walk step walk turn',
        },
        rest: {
          chords: 'Em C Am Em C Am F Bsus:2 B:2',
          lead: 'r:16 | r:1 e4:1.5 f#4:.5 g4:1 | a4:3 r:1 | r:1 c5:1 a4:1 f4:1 | e4:2 d#4:1 r:1',
          bell: 'r:2 b4:1 e5:1 | r:4 | r:2 c5:1 a4:1 | g4:1 r:3 | r:16',
          pluck: '- - 2 - - - 1 - | - - - - 3 - - -', pad: '0 1 2', bass: '0 _ _ _ _ _ _ _', drums: '- heart - heart - heart - turn',
        },
      },
      order: ['A', 'A2', 'B', 'rest'],
    },

    // C minor. A galloping tune, a singing middle, and a part where the bass climbs by half steps.
    boss: {
      tempo: 152, gain: 0.77, echo: { beats: 0.75, back: 0.25 },
      chords: {
        Cm: 'c2 g2 c3 | g3 c4 eb4', 'Db/C': 'c2 c2 c3 | ab3 db4 f4', Ab: 'ab1 eb2 ab2 | ab3 c4 eb4', G: 'g1 d2 g2 | g3 b3 d4',
        Eb: 'eb2 bb2 eb3 | g3 bb3 eb4', Fm: 'f2 c3 f3 | ab3 c4 f4', Db: 'db2 ab2 db3 | ab3 db4 f4', Do: 'd2 ab2 d3 | ab3 d4 f4',
        Eo: 'e2 bb2 e3 | g3 bb3 e4', 'F#o': 'f#2 c3 f#3 | a3 c4 f#4',
      },
      tracks: {
        lead: { plays: 'notes', wave: 'pulse', gain: 0.25, attack: 0.008, decay: 0.25, sustain: 0.6, release: 0.09, gate: 0.88, vibrato: 9, lowpass: 3200, echo: 0.22 },
        second: { plays: 'notes', wave: 'pulse', gain: 0.19, attack: 0.01, decay: 0.25, sustain: 0.55, release: 0.09, gate: 0.85, lowpass: 2400, pan: 0.4 },
        arp: { plays: 'tones', step: 0.25, wave: 'soft', gain: 0.17, attack: 0.004, decay: 0.12, sustain: 0.2, release: 0.06, gate: 0.7, lowpass: 2200, pan: -0.4 },
        stab: { plays: 'pad', wave: 'soft', gain: 0.085, attack: 0.02, decay: 0.5, sustain: 0.55, release: 0.12, gate: 0.96, spread: 12, lowpass: 1300, pan: 0.2 },
        bass: { plays: 'bass', step: 0.5, wave: 'bass', gain: 0.22, attack: 0.005, decay: 0.2, sustain: 0.6, release: 0.05, gate: 0.8, lowpass: 1500 },
        drums: { plays: 'drums', gain: 0.4 },
      },
      beats: {
        start: { k: 'x...x...x...x...', c: 'x...............', h: '..x...x...x...x.' },
        build: { k: 'x...x...x...x...', h: '..x...x...x...x.' },
        rise: { k: 'x...x...x...x...', s: '........x.x.xxxx', n: 'x...............' },
        first: { k: 'x.....x.x.......', s: '....x.......x...', h: '..x...x...x...x.', c: 'x...............' },
        a: { k: 'x.....x.x.......', s: '....x.......x...', h: 'x.x.x.x.x.x.x.x.' },
        b: { k: 'x..x..x.x.....x.', s: '....x.......x...', h: 'x.x.x.x.x.x.x.x.' },
        fill: { k: 'x.......x.......', s: '....x..xx.x.....', T: '...........xx...', t: '.............xxx' },
        roll: { k: 'x...x...x...x...', s: 'x.x.x.x.xxxxxxxx', n: 'x...............' },
        climb: { k: 'x...x...x...x...', s: '....x.......x..x', h: '..x...x...x...x.' },
      },
      parts: {
        intro: { chords: 'Cm Db/C Cm G', stab: '0 1 2', bass: '0! 0 2 0 0 2 0 2', arp: '- - - - - - - - 0 - 1 - 2 - 1 -', drums: 'start build build rise' },
        A: {
          chords: 'Cm Cm Ab G Cm Eb Fm G',
          lead: 'g4:.5 c5:.5 r:.5 c5:.5 eb5:1! d5:1 | c5:1.5 g4:.5 r:2 | ab4:.5 c5:.5 r:.5 c5:.5 eb5:1! c5:1 | b4:1.5 d5:.5 g4:1 r:1 |'
            + 'g4:.5 c5:.5 r:.5 c5:.5 eb5:1! f5:1 | g5:1.5 eb5:.5 bb4:1 r:1 | ab5:1! g5:.5 f5:.5 c5:1 f5:1 | d5:.5 f5:.5 d5:1 b4:1 r:1',
          stab: '0 1 2', bass: '0! 0 2 0 0 2 0 1', drums: 'first a a b a a b fill',
        },
        B: {
          chords: 'Fm Cm Db Ab Fm Cm Do G',
          lead: 'c5:2 f5:1.5 g5:.5 | g5:2 eb5:1 r:1 | f5:1.5 eb5:.5 db5:1 f5:1 | eb5:3 r:1 |'
            + 'ab4:1 c5:1 f5:1.5 ab5:.5 | g5:3 r:1 | ab5:1! f5:1 d5:1 f5:1 | g5:1.5! f5:.5 d5:1 b4:1',
          arp: '0 1 2 3 2 1 0 1 2 3 2 1 0 1 2 1', stab: '0 1 2', bass: '0! 0 0 2 0 0 1 2', drums: 'first b a b a b a fill',
        },
        A2: {
          chords: 'Cm Cm Ab G Cm Eb Fm G',
          lead: 'g4:.5 c5:.5 r:.5 c5:.5 eb5:1! d5:1 | c5:1.5 g4:.5 r:2 | ab4:.5 c5:.5 r:.5 c5:.5 eb5:1! c5:1 | b4:1.5 d5:.5 g4:1 r:1 |'
            + 'g4:.5 c5:.5 r:.5 c5:.5 eb5:1! f5:1 | g5:1.5 eb5:.5 bb4:1 r:1 | ab5:1! g5:.5 f5:.5 c5:1 f5:1 | d5:.5 f5:.5 d5:1 b4:1 r:1',
          second: 'eb4:.5 g4:.5 r:.5 g4:.5 c5:1 bb4:1 | g4:1.5 eb4:.5 r:2 | eb4:.5 ab4:.5 r:.5 ab4:.5 c5:1 ab4:1 | g4:1.5 b4:.5 d4:1 r:1 |'
            + 'eb4:.5 g4:.5 r:.5 g4:.5 c5:1 d5:1 | eb5:1.5 bb4:.5 g4:1 r:1 | f5:1 eb5:.5 c5:.5 ab4:1 c5:1 | b4:.5 d5:.5 b4:1 g4:1 r:1',
          arp: '- - - - - - - - 3 2 1 2 3 2 1 0', stab: '0 1 2', bass: '0! 0 2 0 0 2 0 1', drums: 'first a a b a a b fill',
        },
        climb: {
          chords: 'Cm Db Do Eb Eo Fm F#o G',
          lead: 'r:.5 g4:.5 c5:1! r:.5 g4:.5 eb5:1 | r:.5 ab4:.5 db5:1! r:.5 ab4:.5 f5:1 | r:.5 ab4:.5 d5:1! r:.5 ab4:.5 f5:1 | r:.5 bb4:.5 eb5:1! r:.5 bb4:.5 g5:1 |'
            + 'r:.5 bb4:.5 e5:1! r:.5 bb4:.5 g5:1 | r:.5 c5:.5 f5:1! r:.5 c5:.5 ab5:1 | r:.5 c5:.5 f#5:1! r:.5 c5:.5 a5:1 | b4:.5 d5:.5 f5:.5 d5:.5 g5:1! r:1',
          arp: '0 1 2 1 0 1 2 1', stab: '0 1 2', bass: '0! 0 0 0 2 0 0 0', drums: 'first climb climb climb climb climb climb roll',
        },
      },
      order: ['intro', 'A', 'B', 'A2', 'climb'],
    },
  };

  // ---- drums and effects ----
  // Each is a list of layers, sounding together. A layer: wave ('noise' or a wave), f: Hz or
  // [from, to], at: s to wait, attack, hold and decay in s, v: how loud, lp / hp / bp: a filter's
  // Hz or [from, to], q, wobble: [times a second, cents].
  const DRUMS = {
    k: [{ wave: 'sine', f: [150, 48], over: 0.09, decay: 0.2, v: 1 }, { wave: 'noise', lp: 1500, decay: 0.015, v: 0.15 }],
    s: [{ wave: 'noise', bp: 1900, q: 0.6, decay: 0.13, v: 0.95 }, { wave: 'triangle', f: [210, 140], decay: 0.08, v: 0.4 }],
    h: [{ wave: 'noise', hp: 6500, decay: 0.035, v: 0.3 }],
    b: [{ wave: 'noise', bp: 2400, q: 0.8, attack: 0.012, decay: 0.09, v: 0.16 }],
    T: [{ wave: 'sine', f: [190, 110], decay: 0.18, v: 0.7 }],
    t: [{ wave: 'sine', f: [130, 70], decay: 0.24, v: 0.8 }],
    c: [{ wave: 'noise', hp: 3500, decay: 0.7, v: 0.3 }],
    n: [{ wave: 'noise', bp: [400, 4000], over: 1.5, q: 1.2, attack: 1.4, decay: 0.12, v: 0.3 }],
  };

  // vary: how far the pitch may be off, each time anew.
  const EFFECTS = {
    shoot: { gain: 1.28, vary: 0.07, layers: [
      { wave: 'triangle', f: [330, 105], over: 0.07, decay: 0.09, v: 0.5 },
      { wave: 'noise', lp: [1500, 350], decay: 0.05, v: 0.4 }] },
    enemyShoot: { gain: 0.65, vary: 0.05, layers: [
      { wave: 'sine', f: [210, 85], over: 0.1, attack: 0.006, decay: 0.12, v: 0.45 },
      { wave: 'noise', lp: 420, attack: 0.006, decay: 0.08, v: 0.35 }] },
    hit: { gain: 1.53, vary: 0.09, layers: [
      { wave: 'noise', bp: 1100, q: 0.9, decay: 0.035, v: 0.5 },
      { wave: 'square', f: [240, 150], lp: 900, decay: 0.05, v: 0.22 }] },
    kill: { gain: 0.86, vary: 0.08, layers: [
      { wave: 'noise', lp: [2200, 200], decay: 0.22, v: 0.5 },
      { wave: 'triangle', f: [300, 55], decay: 0.22, v: 0.5 }] },
    hurt: { gain: 1.2, layers: [
      { wave: 'pulse', f: [415, 392], lp: 2200, hold: 0.05, decay: 0.07, v: 0.4 },
      { wave: 'pulse', f: [294, 262], lp: 2000, at: 0.1, hold: 0.07, decay: 0.16, v: 0.45 },
      { wave: 'sine', f: [140, 55], decay: 0.2, v: 0.6 }] },
    die: { gain: 0.72, layers: [
      { wave: 'sine', f: [120, 40], decay: 0.6, v: 0.6 },
      { wave: 'noise', lp: [1200, 120], decay: 0.5, v: 0.35 },
      { wave: 'pulse', f: 392, lp: 1700, at: 0.05, hold: 0.14, decay: 0.15, v: 0.3 },
      { wave: 'pulse', f: 311, lp: 1600, at: 0.3, hold: 0.14, decay: 0.15, v: 0.3 },
      { wave: 'pulse', f: 277, lp: 1500, at: 0.55, hold: 0.14, decay: 0.2, v: 0.3 },
      { wave: 'pulse', f: [262, 128], over: 1.1, lp: [1400, 300], at: 0.8, hold: 0.3, decay: 0.9, v: 0.34, wobble: [5, 25] }] },
    heart: { gain: 0.53, layers: [
      { wave: 'flute', f: 587, attack: 0.006, hold: 0.04, decay: 0.12, v: 0.4 },
      { wave: 'flute', f: 880, at: 0.09, attack: 0.006, hold: 0.06, decay: 0.24, v: 0.42 }] },
    key: { gain: 0.67, layers: [
      { wave: 'bell', f: 988, decay: 0.12, v: 0.3 },
      { wave: 'bell', f: 740, at: 0.07, decay: 0.12, v: 0.3 },
      { wave: 'bell', f: 1175, at: 0.14, decay: 0.45, v: 0.34 }] },
    upgrade: { gain: 0.82, layers: [
      { wave: 'flute', f: 294, decay: 0.6, v: 0.25 },
      { wave: 'pulse', f: 587, lp: 3000, hold: 0.05, decay: 0.1, v: 0.24 },
      { wave: 'pulse', f: 740, lp: 3000, at: 0.1, hold: 0.05, decay: 0.1, v: 0.24 },
      { wave: 'pulse', f: 880, lp: 3000, at: 0.2, hold: 0.05, decay: 0.1, v: 0.24 },
      { wave: 'pulse', f: 1175, lp: 3000, at: 0.3, hold: 0.14, decay: 0.45, v: 0.26, wobble: [6, 12] },
      { wave: 'flute', f: 740, at: 0.3, hold: 0.14, decay: 0.45, v: 0.2 }] },
    door: { gain: 0.69, vary: 0.04, layers: [
      { wave: 'noise', lp: [260, 420], attack: 0.03, hold: 0.14, decay: 0.12, v: 0.8 },
      { wave: 'triangle', f: [95, 120], wobble: [23, 90], attack: 0.03, hold: 0.1, decay: 0.1, v: 0.25 },
      { wave: 'sine', f: [110, 50], at: 0.22, decay: 0.2, v: 0.7 }] },
    seal: { gain: 0.53, layers: [
      { wave: 'noise', lp: [500, 220], attack: 0.03, hold: 0.22, decay: 0.12, v: 0.8 },
      { wave: 'sine', f: [120, 38], at: 0.32, decay: 0.55, v: 0.9 },
      { wave: 'noise', lp: [1800, 200], at: 0.32, decay: 0.25, v: 0.55 },
      { wave: 'square', f: 131, lp: 1100, at: 0.32, decay: 0.7, v: 0.16 },
      { wave: 'square', f: 185, lp: 1300, at: 0.32, decay: 0.5, v: 0.12 }] },
    unseal: { gain: 0.58, layers: [
      { wave: 'noise', lp: [200, 700], attack: 0.05, hold: 0.3, decay: 0.3, v: 0.7 },
      { wave: 'sine', f: [55, 95], over: 0.4, attack: 0.03, hold: 0.25, decay: 0.2, v: 0.5 },
      { wave: 'flute', f: 294, at: 0.3, attack: 0.02, hold: 0.1, decay: 0.7, v: 0.22 },
      { wave: 'flute', f: 440, at: 0.42, attack: 0.02, hold: 0.1, decay: 0.7, v: 0.22 },
      { wave: 'flute', f: 587, at: 0.54, attack: 0.02, hold: 0.1, decay: 0.8, v: 0.22 }] },
    stairs: { gain: 0.74, layers: [0, 1, 2, 3].flatMap((i) => [
      { wave: 'sine', f: [190 - i * 22, 90 - i * 10], at: i * 0.15, decay: 0.12, v: 0.6 - i * 0.09 },
      { wave: 'noise', lp: 900 - i * 170, at: i * 0.15, decay: 0.06, v: 0.45 - i * 0.07 }]) },
    boom: { gain: 0.56, vary: 0.08, layers: [
      { wave: 'noise', lp: [1800, 110], decay: 0.45, v: 0.8 },
      { wave: 'sine', f: [130, 38], decay: 0.35, v: 0.7 }] },
    zap: { gain: 1.53, vary: 0.08, layers: [
      { wave: 'sawtooth', f: [950, 260], lp: 2600, wobble: [45, 500], decay: 0.12, v: 0.25 },
      { wave: 'noise', bp: [2600, 1200], q: 1.5, decay: 0.08, v: 0.35 }] },
    tell: { gain: 1.14, layers: [
      { wave: 'pulse', f: [208, 220], lp: 1500, attack: 0.012, hold: 0.07, decay: 0.05, v: 0.42 },
      { wave: 'pulse', f: [294, 311], lp: 1800, at: 0.14, attack: 0.012, hold: 0.12, decay: 0.16, v: 0.45, wobble: [11, 30] }] },
    strike: { gain: 0.97, vary: 0.06, layers: [
      { wave: 'noise', hp: 1200, decay: 0.06, v: 0.35 },
      { wave: 'noise', lp: [2600, 160], at: 0.01, decay: 0.45, v: 0.7 },
      { wave: 'noise', lp: 160, at: 0.08, attack: 0.08, hold: 0.25, decay: 0.8, v: 1 },
      { wave: 'sine', f: [95, 36], decay: 0.4, v: 0.5 }] },
    slam: { gain: 0.55, vary: 0.05, layers: [
      { wave: 'sine', f: [135, 36], over: 0.18, decay: 0.4, v: 1 },
      { wave: 'noise', lp: [900, 120], decay: 0.18, v: 0.7 }] },
    blink: { gain: 1.1, vary: 0.05, layers: [
      { wave: 'noise', bp: [450, 2400], over: 0.2, q: 2, attack: 0.09, decay: 0.12, v: 0.7 },
      { wave: 'sine', f: [260, 780], over: 0.2, attack: 0.05, decay: 0.14, v: 0.2 }] },
    summon: { gain: 0.65, layers: [
      { wave: 'soft', f: [131, 196], over: 0.6, lp: 1200, attack: 0.12, hold: 0.3, decay: 0.4, v: 0.35, wobble: [7, 35] },
      { wave: 'soft', f: [185, 277], over: 0.6, lp: 1400, attack: 0.16, hold: 0.3, decay: 0.45, v: 0.3, wobble: [6, 40] },
      { wave: 'noise', bp: [300, 1100], over: 0.6, q: 3, attack: 0.2, hold: 0.2, decay: 0.3, v: 0.5 }] },
    bossDie: { gain: 0.85, layers: [
      ...[0, 0.22, 0.4, 0.75].flatMap((at, i) => [
        { wave: 'noise', lp: [1500 + i * 300, 110], at, decay: 0.35 + i * 0.12, v: 0.55 },
        { wave: 'sine', f: [140 - i * 12, 36], at, decay: 0.3 + i * 0.1, v: 0.6 }]),
      ...[262, 392, 523, 659].map((f, i) => ({ wave: 'pulse', f, lp: 2400, at: 1.05 + i * 0.11, attack: 0.012, hold: 0.55 - i * 0.08, decay: 0.9, v: 0.17 }))] },
    move: { gain: 0.97, layers: [{ wave: 'triangle', f: [370, 330], decay: 0.05, v: 0.4 }] },
    select: { gain: 0.52, layers: [
      { wave: 'triangle', f: 440, hold: 0.02, decay: 0.06, v: 0.4 },
      { wave: 'triangle', f: 659, at: 0.06, hold: 0.02, decay: 0.13, v: 0.4 }] },
    back: { gain: 0.53, layers: [
      { wave: 'triangle', f: 440, hold: 0.02, decay: 0.05, v: 0.4 },
      { wave: 'triangle', f: 294, at: 0.06, hold: 0.02, decay: 0.12, v: 0.42 }] },
    save: { gain: 0.65, layers: [
      { wave: 'bell', f: 587, decay: 0.16, v: 0.34 },
      { wave: 'bell', f: 880, at: 0.1, decay: 0.16, v: 0.34 },
      { wave: 'bell', f: 740, at: 0.2, decay: 0.45, v: 0.34 }] },
  };

  // Waves by the strength of their overtones. The pulse is a quarter wide, its top softened.
  const WAVES = {
    flute: [1, 0.28, 0.14, 0.05, 0.03],
    bell: [1, 0.06, 0.32, 0.02, 0.13, 0.01, 0.06],
    soft: [1, 0.5, 0.33, 0.25, 0.2, 0.16, 0.14, 0.12],
    bass: [1, 0.75, 0.5, 0.28, 0.16, 0.1, 0.06],
    pulse: Array.from({ length: 24 }, (_, i) => Math.sin((i + 1) * Math.PI / 4) / (i + 1) / (1 + ((i + 1) / 12) ** 2)),
  };

  const MAX_EFFECTS = 24;
  const SAME_GAP = 0.0299; // s between two of the same effect
  const FADE_IN = 0.4; // s; the old song takes longer to go than the new one to come
  const FADE_OUT = 0.8;
  const AHEAD = 0.25; // s that notes are scheduled before they sound
  const EVERY = 50; // ms between looks at the notes to come
  const WAKING = 300; // ms after resume() in which effects are taken although it is not running yet
  const PAUSED = 1 / 3;
  const MAKEUP = 1 / 1.561; // measured for the settings of the compressor in build()

  // ---- from song text to notes ----
  const SEMITONES = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 };
  function hertz(name) {
    const [, letter, sign, octave] = /^([a-g])([#b]?)(\d)$/.exec(name);
    const midi = 12 * (Number(octave) + 1) + SEMITONES[letter] + (sign === '#' ? 1 : sign === 'b' ? -1 : 0);
    return 440 * 2 ** ((midi - 69) / 12);
  }
  const words = (text) => text.split(/[\s|]+/).filter(Boolean);
  const strength = (word) => (word.endsWith('!') ? 1.3 : word.endsWith('?') ? 0.65 : 1);

  // { length in s, notes: [{ at, length, track, f, drum, v }] in order }.
  function compile(song) {
    const beat = 60 / song.tempo;
    const chords = {};
    for (const [name, text] of Object.entries(song.chords)) {
      const [bass, tones] = text.split('|').map((half) => words(half).map(hertz));
      chords[name] = { bass, tones };
    }
    const notes = [];
    let start = 0; // beats
    for (const partName of song.order) {
      const part = song.parts[partName];
      let end = start;
      const spans = words(part.chords).map((word) => {
        const [name, beats] = word.split(':');
        const span = { from: end, beats: Number(beats || 4), ...chords[name] };
        end += span.beats;
        return span;
      });
      for (const [track, how] of Object.entries(song.tracks)) {
        const text = part[track];
        if (!text) continue;
        const add = (at, beats, f, v = 1) => notes.push({ at: at * beat, length: beats * beat * (how.gate || 1), track, f, v });
        if (how.plays === 'notes') {
          let at = start;
          for (const word of words(text)) {
            const [name, beats] = word.split(':');
            if (name !== 'r') add(at, parseFloat(beats), hertz(name), strength(word));
            at += parseFloat(beats);
          }
        } else if (how.plays === 'pad') {
          for (const span of spans) for (const i of words(text)) add(span.from, span.beats, span.tones[i]);
        } else if (how.plays === 'drums') {
          words(text).forEach((name, bar) => {
            for (const [drum, line] of Object.entries(song.beats[name] || {})) {
              for (let i = 0; i < line.length; i++) if (line[i] === 'x') notes.push({ at: (start + bar * 4 + i / 4) * beat, length: 0, track, drum, v: 1 });
            }
          });
        } else {
          const steps = words(text);
          const count = Math.round((end - start) / how.step);
          for (let i = 0; i < count; i++) {
            const word = steps[i % steps.length];
            if (word === '-' || word === '_') continue;
            let held = 1;
            while (i + held < count && steps[(i + held) % steps.length] === '_') held++;
            const at = start + i * how.step;
            const from = spans.find((s) => at < s.from + s.beats - 1e-6)[how.plays];
            const n = parseInt(word, 10);
            add(at, held * how.step, from[n % from.length] * 2 ** Math.floor(n / from.length), strength(word));
          }
        }
      }
      start = end;
    }
    notes.sort((a, b) => a.at - b.at);
    return { length: start * beat, notes };
  }
  const compiled = {};
  const scoreOf = (name) => (compiled[name] = compiled[name] || compile(SONGS[name]));

  // ---- the instruments ----
  // Everything that makes nodes on one context.
  function createKit(ctx) {
    const waves = {};
    let noise = null;

    function setWave(osc, name) {
      if (!WAVES[name]) { osc.type = name; return; }
      if (!waves[name]) {
        const list = [0, ...WAVES[name]];
        waves[name] = ctx.createPeriodicWave(new Float32Array(list.length), new Float32Array(list));
      }
      osc.setPeriodicWave(waves[name]);
    }
    function noiseBuffer() {
      if (!noise) {
        noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
        const data = noise.getChannelData(0);
        let seed = 1;
        for (let i = 0; i < data.length; i++) {
          seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
          data[i] = seed / 2147483648;
        }
      }
      return noise;
    }
    const wire = (...nodes) => nodes.reduce((a, b) => { a.connect(b); return b; });
    const gain = (value) => { const g = ctx.createGain(); g.gain.value = value; return g; };
    function filter(type, f, q) {
      const node = ctx.createBiquadFilter();
      node.type = type;
      node.frequency.value = f;
      node.Q.value = q;
      return node;
    }
    // From value to value, or just a value, times rate.
    function glide(param, value, t, over, rate = 1) {
      const [from, to] = Array.isArray(value) ? value : [value, value];
      param.value = from * rate;
      if (to === from) return;
      param.setValueAtTime(from * rate, t);
      param.exponentialRampToValueAtTime(to * rate, t + over);
    }
    function wobble(osc, [speed, cents], t, end, delay = 0) {
      const lfo = ctx.createOscillator();
      const depth = gain(0);
      lfo.frequency.value = speed;
      depth.gain.setValueAtTime(0, t + delay);
      depth.gain.linearRampToValueAtTime(cents, t + delay + 0.05 + delay / 2);
      wire(lfo, depth).connect(osc.detune);
      lfo.start(t);
      lfo.stop(end);
      return lfo;
    }

    // One layer of a drum or an effect. Returns its sources.
    function layer(l, out, t0, rate, offset) {
      const t = t0 + (l.at || 0);
      const { attack = 0.003, hold = 0, decay } = l;
      const over = l.over || attack + hold + decay;
      const fall = t + attack + hold;
      const end = fall + decay * 1.7;
      const isNoise = l.wave === 'noise';
      const source = isNoise ? ctx.createBufferSource() : ctx.createOscillator();
      if (isNoise) {
        source.buffer = noiseBuffer();
        source.loop = true;
        source.playbackRate.value = rate;
      } else {
        setWave(source, l.wave);
        glide(source.frequency, l.f, t, over, rate);
      }
      const chain = [source];
      for (const [key, type] of [['lp', 'lowpass'], ['hp', 'highpass'], ['bp', 'bandpass']]) {
        if (!l[key]) continue;
        const f = filter(type, 1000, l.q || 0.7);
        glide(f.frequency, l[key], t, over, rate);
        chain.push(f);
      }
      const env = gain(0);
      env.gain.setValueAtTime(0, t);
      env.gain.linearRampToValueAtTime(l.v, t + attack);
      env.gain.setTargetAtTime(0, fall, decay / 4);
      wire(...chain, env, out);
      const sources = [source];
      if (l.wobble) sources.push(wobble(source, l.wobble, t, end));
      if (isNoise) source.start(t, offset);
      else source.start(t);
      source.stop(end);
      source.onended = () => env.disconnect();
      return { sources, end };
    }
    function layers(list, out, t, rate = 1, offset = 0) {
      const made = list.map((l) => layer(l, out, t, rate, offset));
      return { sources: made.flatMap((m) => m.sources), end: Math.max(...made.map((m) => m.end)) };
    }

    // One note of a song. Returns its sources.
    function note(how, out, t, length, f, v) {
      const off = t + Math.max(length, how.attack);
      const end = off + how.release * 1.5;
      const env = gain(0);
      env.gain.setValueAtTime(0, t);
      env.gain.linearRampToValueAtTime(v, t + how.attack);
      env.gain.setTargetAtTime(v * how.sustain, t + how.attack, how.decay / 3);
      env.gain.setTargetAtTime(0, off, how.release / 5);
      env.connect(out);
      const sources = [];
      for (const cents of how.spread ? [-how.spread, how.spread] : [0]) {
        const osc = ctx.createOscillator();
        setWave(osc, how.wave);
        osc.frequency.value = f;
        osc.detune.value = cents;
        osc.connect(env);
        if (how.vibrato && length > 0.6) sources.push(wobble(osc, [5.2, how.vibrato], t, end, 0.25));
        osc.start(t);
        osc.stop(end);
        sources.push(osc);
      }
      sources[sources.length - 1].onended = () => env.disconnect();
      return sources;
    }
    return { gain, filter, wire, layers, note };
  }

  // ---- the player ----
  function browserContext() {
    const Context = window.AudioContext || window.webkitAudioContext;
    return Context ? new Context() : null;
  }

  DS.SONGS = SONGS;
  DS.EFFECTS = EFFECTS;

  DS.createSound = function (makeContext = browserContext) {
    let ctx = null;
    let kit = null;
    let musicOut = null;
    let effectsOut = null;
    let song = null; // the one that plays
    let leaving = []; // those that fade out
    let wanted = null; // name of the song asked for
    let timer = null;
    let hidden = false;
    let paused = false;
    let wokenAt = -Infinity;
    let effects = []; // [{ end, stolen, out, sources }]
    let lastPlayed = {};
    const level = { music: 7, effects: 8 };

    const quietly = (fn) => (...args) => { try { fn(...args); } catch (_) { /* silence, never an error */ } };
    const ignore = (promise) => { if (promise && promise.catch) promise.catch(() => {}); };

    const musicGain = () => (level.music / 10) ** 2 * (paused ? PAUSED : 1);
    const effectsGain = () => (level.effects / 10) ** 2;
    function setGain(node, value) {
      node.gain.cancelScheduledValues(ctx.currentTime);
      node.gain.setTargetAtTime(value, ctx.currentTime, 0.015);
    }

    // music and effects -> compressor -> soft clipper -> out. The compressor holds crowds down
    // but is late for sudden peaks; the clipper's curve ends below -1 dB, whatever comes in.
    function build() {
      kit = createKit(ctx);
      musicOut = kit.gain(musicGain());
      effectsOut = kit.gain(effectsGain());
      const press = ctx.createDynamicsCompressor();
      press.threshold.value = -10;
      press.knee.value = 8;
      press.ratio.value = 12;
      press.attack.value = 0.003;
      press.release.value = 0.2;
      const REACH = 4; // the curve covers inputs up to this
      const LINE = 0.6; // unchanged up to here
      const TOP = 0.88;
      const clip = ctx.createWaveShaper();
      clip.curve = Float32Array.from({ length: 8193 }, (_, i) => {
        const x = (i / 4096 - 1) * REACH;
        const a = Math.abs(x);
        return a <= LINE ? x : Math.sign(x) * (LINE + (TOP - LINE) * Math.tanh((a - LINE) / (TOP - LINE)));
      });
      musicOut.connect(press);
      effectsOut.connect(press);
      // Browsers make a compressed sound louder again; MAKEUP takes that back.
      kit.wire(press, kit.gain(MAKEUP / REACH), clip, ctx.destination);
    }

    // ---- songs ----
    function startSong(name) {
      const { tracks, echo, gain, tempo } = SONGS[name];
      const t = ctx.currentTime;
      const out = kit.gain(0);
      const nodes = [out];
      const keep = (node) => { nodes.push(node); return node; };
      out.gain.setValueAtTime(0, t);
      out.gain.linearRampToValueAtTime(gain, t + FADE_IN);
      const delay = keep(ctx.createDelay(2));
      const back = keep(kit.gain(echo.back));
      delay.delayTime.value = echo.beats * 60 / tempo;
      kit.wire(delay, keep(kit.filter('lowpass', 1800, 0.5)), back, delay);
      back.connect(out);
      const inputs = {};
      for (const [track, how] of Object.entries(tracks)) {
        const strip = keep(kit.gain(how.gain));
        let last = strip;
        if (how.lowpass) last = kit.wire(last, keep(kit.filter('lowpass', how.lowpass, 0.5)));
        if (how.echo) kit.wire(last, keep(kit.gain(how.echo)), delay);
        if (how.pan && ctx.createStereoPanner) {
          const pan = keep(ctx.createStereoPanner());
          pan.pan.value = how.pan;
          last = kit.wire(last, pan);
        }
        last.connect(out);
        inputs[track] = strip;
      }
      out.connect(musicOut);
      song = { name, gain, out, nodes, inputs, score: scoreOf(name), from: t, start: t + 0.1, next: 0, voices: new Set(), gone: Infinity };
    }
    function leave() {
      const s = song;
      song = null;
      const t = ctx.currentTime;
      s.gone = t + FADE_OUT;
      leaving.push(s);
      s.out.gain.cancelScheduledValues(t);
      s.out.gain.setValueAtTime(s.gain * Math.min(1, (t - s.from) / FADE_IN), t);
      s.out.gain.linearRampToValueAtTime(0, s.gone);
      for (const v of s.voices) v.stop(s.gone);
    }
    function schedule(s) {
      const now = ctx.currentTime;
      const { notes, length } = s.score;
      for (;;) {
        const n = notes[s.next];
        const t = s.start + n.at;
        if (t > now + AHEAD) return;
        if (++s.next === notes.length) {
          s.next = 0;
          s.start += length;
        }
        if (t < now) continue; // too late, after the timers were held up: left out
        const how = SONGS[s.name].tracks[n.track];
        const sources = n.drum ? kit.layers(DRUMS[n.drum], s.inputs[n.track], t).sources
          : kit.note(how, s.inputs[n.track], t, n.length, n.f, n.v);
        for (const v of sources) {
          s.voices.add(v);
          v.addEventListener('ended', () => s.voices.delete(v));
        }
      }
    }
    const tick = quietly(() => {
      leaving = leaving.filter((s) => {
        if (ctx.currentTime < s.gone + 0.05) return true;
        s.nodes.forEach((n) => n.disconnect());
        return false;
      });
      if (song) schedule(song);
      watch();
    });
    // The timer runs only while there is something for it to do.
    function watch() {
      const needed = Boolean(ctx && !hidden && (song || leaving.length));
      if (needed && timer === null) timer = setInterval(tick, EVERY);
      if (!needed && timer !== null) {
        clearInterval(timer);
        timer = null;
      }
    }
    function follow() {
      if (!ctx || (song ? song.name : null) === wanted) return;
      if (song) leave();
      if (wanted) startSong(wanted);
      watch();
      tick();
    }

    function wake() {
      wokenAt = performance.now();
      ignore(ctx.resume());
    }

    return {
      // From a key or click: browsers allow no sound before one.
      unlock: quietly(() => {
        hidden = false;
        if (ctx && ctx.state === 'closed') {
          ctx = song = null;
          leaving = [];
        }
        if (!ctx) {
          const made = makeContext();
          if (!made) return;
          ctx = made;
          effects = [];
          lastPlayed = {};
          try { build(); } catch (e) { ctx = null; throw e; }
        }
        if (ctx.state !== 'running') wake();
        follow();
        watch();
      }),

      play: quietly((name) => {
        if (!ctx || hidden || level.effects === 0 || !Object.hasOwn(EFFECTS, name)) return;
        if (ctx.state !== 'running' && performance.now() - wokenAt > WAKING) return;
        const now = ctx.currentTime;
        if (now - lastPlayed[name] < SAME_GAP) return;
        let t = now + 0.005;
        effects = effects.filter((e) => {
          if (e.end > now) return true;
          e.out.disconnect();
          return false;
        });
        if (effects.length >= MAX_EFFECTS) {
          // The one that is nearly over makes room.
          const old = effects.filter((e) => !e.stolen).sort((a, b) => a.end - b.end)[0];
          if (!old) return;
          old.stolen = true;
          old.end = now + 0.01;
          old.out.gain.setTargetAtTime(0, now, 0.002);
          old.sources.forEach((s) => s.stop(old.end));
          t = old.end;
        }
        lastPlayed[name] = now;
        const { gain, vary = 0, layers } = EFFECTS[name];
        const out = kit.gain(gain);
        out.connect(effectsOut);
        const rate = 1 + (Math.random() * 2 - 1) * vary;
        const { sources, end } = kit.layers(layers, out, t, rate, Math.random());
        effects.push({ end, stolen: false, out, sources });
      }),

      // null for silence.
      music: quietly((name) => {
        const next = name === undefined ? null : name;
        if (next !== null && !Object.hasOwn(SONGS, next)) return;
        wanted = next;
        follow();
      }),

      volume: quietly((volumes) => {
        for (const kind of ['music', 'effects']) {
          const v = volumes[kind];
          if (typeof v === 'number' && Number.isFinite(v)) level[kind] = Math.min(10, Math.max(0, v));
        }
        if (!ctx) return;
        setGain(musicOut, musicGain());
        setGain(effectsOut, effectsGain());
      }),

      pause: quietly((on) => {
        paused = Boolean(on);
        if (ctx) setGain(musicOut, musicGain());
      }),

      // The tab is hidden: everything stands still until it is seen again.
      suspend: quietly((on) => {
        hidden = Boolean(on);
        if (!ctx) return;
        watch();
        if (hidden) ignore(ctx.suspend());
        else wake(); // even if it runs: it may not have heard of the last suspend() yet
      }),
    };
  };
})(window.DS);
