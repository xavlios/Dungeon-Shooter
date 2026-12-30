// Sound: songs and effects are measured, not judged. Two kinds of AudioContext stand in for the
// real one: a fake that writes down what is started when, and the browser's OfflineAudioContext,
// which gives the samples. In both, time and timers run only as a test says.
(function () {
  'use strict';
  const { test, assert, D, realTimer } = Harness;
  const SONGS = ['menu', 'floor', 'boss'];
  const NAMES = ['shoot', 'enemyShoot', 'hit', 'kill', 'hurt', 'die', 'heart', 'key', 'upgrade', 'door', 'seal', 'unseal', 'stairs',
    'boom', 'zap', 'tell', 'strike', 'slam', 'blink', 'summon', 'bossDie', 'move', 'select', 'back', 'save'];
  const FULL = { music: 10, effects: 10 };

  // ---- time ----
  // Clocks and timers of the window that move only when told to. inside(fn) runs fn under them.
  function fakeTime() {
    let now = 5000; // ms
    let nextId = 1;
    const timers = new Map();
    const onStep = [];
    const add = (fn, ms, every, args) => {
      const wait = Math.max(Number(ms) || 0, every ? 4 : 0);
      timers.set(nextId, { at: now + wait, every: every ? wait : 0, fn: () => fn(...args) });
      return nextId++;
    };
    const own = {
      setTimeout: (fn, ms, ...args) => add(fn, ms, false, args),
      setInterval: (fn, ms, ...args) => add(fn, ms, true, args),
      clearTimeout: (id) => timers.delete(id),
      clearInterval: (id) => timers.delete(id),
    };
    const time = {
      timers,
      onStep, // called with the ms that passed, before the timers of that moment
      inside(fn) {
        const real = Object.keys(own).map((k) => [k, window[k]]);
        const { now: clock } = performance;
        const date = Date.now;
        Object.assign(window, own);
        performance.now = () => now;
        Date.now = () => 1.7e12 + now;
        try { return fn(); } finally {
          for (const [k, f] of real) window[k] = f;
          performance.now = clock;
          Date.now = date;
        }
      },
      // Lets time pass, and runs the timers that come due unless they are held up.
      pass(seconds, heldUp = false) {
        const end = now + seconds * 1000;
        time.inside(() => {
          for (;;) {
            let next = null;
            if (!heldUp) for (const [id, t] of timers) if (t.at <= end && (!next || t.at < next[1].at)) next = [id, t];
            const to = next ? Math.max(now, next[1].at) : end;
            const passed = to - now;
            now = to;
            onStep.forEach((fn) => fn(passed));
            if (!next) return;
            const [id, t] = next;
            if (t.every) t.at = Math.max(t.at + t.every, now);
            else timers.delete(id);
            t.fn();
          }
        });
      },
    };
    return time;
  }

  // ---- a context that writes down ----
  // As strict as a real one about numbers, and about starting and stopping.
  function fakeContext(time, { state = 'suspended', refuses = false } = {}) {
    const finite = (...list) => { for (const v of list) if (typeof v !== 'number' || !Number.isFinite(v)) throw new TypeError(`${v} is not a finite number`); };
    const notNegative = (v) => { finite(v); if (v < 0) throw new RangeError(`${v} is negative`); };
    const ctx = { currentTime: 0, sampleRate: 22050, baseLatency: 0.01, outputLatency: 0.02, sources: [], filters: [], nodes: 0, broken: false, onstatechange: null, refuses };
    ctx.state = state;

    function param(value) {
      let v = value;
      const p = { events: [], defaultValue: value, minValue: -3.4e38, maxValue: 3.4e38 };
      Object.defineProperty(p, 'value', { get: () => v, set(x) { finite(x); v = x; p.events.push([ctx.currentTime, x]); } });
      const ramp = (check) => (x, t, ...more) => {
        finite(x, ...more);
        notNegative(t);
        if (check) check(x);
        p.events.push([t, x]);
        return p;
      };
      p.setValueAtTime = ramp();
      p.linearRampToValueAtTime = ramp();
      p.setTargetAtTime = ramp();
      p.exponentialRampToValueAtTime = ramp((x) => { if (x === 0) throw new RangeError('an exponential ramp to 0'); });
      p.setValueCurveAtTime = (curve, t, d) => { finite(...curve, d); notNegative(t); p.events.push([t, curve[curve.length - 1]]); return p; };
      p.cancelScheduledValues = (t) => { notNegative(t); p.events = p.events.filter((e) => e[0] < t); return p; };
      p.cancelAndHoldAtTime = p.cancelScheduledValues;
      // What it is set to at a time, ramps taken as done.
      p.at = (t) => p.events.filter((e) => e[0] <= t + 1e-6).reduce((a, b) => (b[0] >= a[0] ? b : a), [-1, value])[1];
      return p;
    }
    function node(kind, props) {
      if (ctx.broken) throw new Error('the device is gone');
      ctx.nodes++;
      const n = {
        kind, context: ctx, channelCount: 2, channelCountMode: 'max', channelInterpretation: 'speakers', to: new Set(),
        connect(other) {
          if (!other || typeof other !== 'object') throw new TypeError('connect to nothing');
          n.to.add(other);
          return other.kind ? other : undefined;
        },
        disconnect(other) { if (other) n.to.delete(other); else n.to.clear(); },
        ...props,
      };
      const heard = {};
      n.addEventListener = (type, fn) => { (heard[type] = heard[type] || []).push(fn); };
      n.removeEventListener = (type, fn) => { heard[type] = (heard[type] || []).filter((f) => f !== fn); };
      n.tell = (type) => { (heard[type] || []).concat(n[`on${type}`] || []).forEach((fn) => fn.call(n, { type, target: n })); };
      return n;
    }
    function source(kind, props) {
      const n = node(kind, { onended: null, from: null, until: Infinity, ended: false, call: ctx.call, made: ctx.currentTime, ...props });
      n.start = (when = 0, offset = 0, length) => {
        notNegative(when);
        notNegative(offset);
        if (n.from !== null) throw new DOMException('started twice', 'InvalidStateError');
        n.from = Math.max(when, ctx.currentTime);
        if (kind === 'buffer' && n.buffer && !n.loop) n.until = Math.min(n.until, n.from + (n.buffer.duration - offset) / (n.playbackRate.value || 1));
        if (length !== undefined) n.until = Math.min(n.until, n.from + length);
        ctx.sources.push(n);
      };
      n.stop = (when = 0) => {
        notNegative(when);
        if (n.from === null) throw new DOMException('stopped before it started', 'InvalidStateError');
        if (!n.ended) n.until = Math.max(when, ctx.currentTime);
      };
      n.plays = (t) => n.from !== null && n.from <= t && t < n.until;
      return n;
    }
    const buffer = (channels, length, rate) => {
      const data = Array.from({ length: channels }, () => new Float32Array(length));
      return { numberOfChannels: channels, length, sampleRate: rate, duration: length / rate, getChannelData: (i) => data[i], copyToChannel: (from, i) => data[i].set(from) };
    };
    Object.assign(ctx, {
      destination: { kind: 'destination', channelCount: 2, maxChannelCount: 2 },
      createGain: () => node('gain', { gain: param(1) }),
      createOscillator: () => source('oscillator', { type: 'sine', frequency: param(440), detune: param(0), setPeriodicWave() { this.type = 'custom'; } }),
      createBufferSource: () => source('buffer', { buffer: null, loop: false, loopStart: 0, loopEnd: 0, playbackRate: param(1), detune: param(0) }),
      createConstantSource: () => source('constant', { offset: param(1) }),
      createBuffer: buffer,
      createPeriodicWave: () => ({}),
      createBiquadFilter() {
        const n = node('filter', { type: 'lowpass', frequency: param(350), detune: param(0), Q: param(1), gain: param(0), call: ctx.call });
        ctx.filters.push(n);
        return n;
      },
      createDynamicsCompressor: () => node('compressor', { threshold: param(-24), knee: param(30), ratio: param(12), attack: param(0.003), release: param(0.25), reduction: 0 }),
      createWaveShaper: () => node('shaper', { curve: null, oversample: 'none' }),
      createStereoPanner: () => node('panner', { pan: param(0) }),
      createDelay: () => node('delay', { delayTime: param(0) }),
      createConvolver: () => node('convolver', { buffer: null, normalize: true }),
      createAnalyser: () => node('analyser', { fftSize: 2048 }),
      createChannelMerger: () => node('merger', {}),
      createChannelSplitter: () => node('splitter', {}),
      resume() {
        if (ctx.refuses) return Promise.reject(new DOMException('not without a key or click', 'NotAllowedError'));
        ctx.state = 'running';
        return Promise.resolve();
      },
      suspend() { ctx.state = 'suspended'; return Promise.resolve(); },
      close() { ctx.state = 'closed'; return Promise.resolve(); },
      addEventListener() {},
      removeEventListener() {},
    });
    time.onStep.push((ms) => {
      if (ctx.state !== 'running') return;
      ctx.currentTime += ms / 1000;
      for (const n of ctx.sources) {
        if (n.ended || n.until > ctx.currentTime) continue;
        n.ended = true;
        n.tell('ended');
      }
    });
    ctx.playing = (t = ctx.currentTime) => ctx.sources.filter((n) => n.plays(t));
    return ctx;
  }

  // A sound on a fake context. do(fn) calls something on it, and marks the sources made by it.
  function fakeSetup(options) {
    const time = fakeTime();
    const made = [];
    const sound = time.inside(() => D.createSound(() => {
      const ctx = fakeContext(time, options);
      made.push(ctx);
      return ctx;
    }));
    let calls = 0;
    const rig = {
      sound,
      time,
      made,
      get ctx() {
        assert.ok(made.length > 0, 'no context was ever asked for');
        return made[0];
      },
      do(fn) {
        const call = ++calls;
        if (made[0]) made[0].call = call;
        time.inside(() => fn(sound));
        if (made[0]) made[0].call = 0;
        return call;
      },
      pass: time.pass,
    };
    return rig;
  }
  function unlocked(volumes = FULL) {
    const rig = fakeSetup();
    rig.do((s) => { s.unlock(); s.volume(volumes); });
    rig.pass(0.1);
    assert.eq(rig.ctx.state, 'running', 'the context after unlock');
    return rig;
  }

  // How high an oscillator, a buffer or a filter is at a time, detuning included.
  const pitch = (n, t) => (n.playbackRate || n.frequency).at(t) * 2 ** (n.detune.at(t) / 1200);
  // What a source plays when it starts, in short.
  const voice = (n) => (n.kind === 'constant' ? n.kind : `${n.type || 'noise'} ${pitch(n, n.from).toFixed(2)}`);
  // Everything that starts, in order: [[seconds, what]].
  const notes = (ctx, after = 0) => ctx.sources.filter((n) => n.from >= after).map((n) => [n.from, voice(n)])
    .sort((a, b) => Math.round((a[0] - b[0]) * 500) || (a[1] < b[1] ? -1 : 1));

  // ---- samples ----
  const RATE = 22050;
  const TICK = 0.05; // s between looks at the timers: sounds have to be scheduled further ahead
  // Renders some seconds. script is [[time, (sound) => ...]]; unlock comes before all of it.
  async function render(seconds, script, { rate = RATE, volumes = FULL, before = false } = {}) {
    const ctx = new OfflineAudioContext(1, Math.ceil(seconds * rate), rate);
    const { suspend, resume } = OfflineAudioContext.prototype;
    for (const [k, value] of Object.entries({
      state: 'running', resume: () => Promise.resolve(), suspend: () => Promise.resolve(), close: () => Promise.resolve(),
    })) Object.defineProperty(ctx, k, { value, configurable: true });
    const time = fakeTime();
    const sound = time.inside(() => D.createSound(() => ctx));
    const waiting = script.slice();
    let problem = null;
    const at = (t, passed) => {
      try {
        time.pass(passed);
        while (waiting.length > 0 && waiting[0][0] <= t + 1e-6) {
          const act = waiting.shift()[1];
          time.inside(() => act(sound));
        }
      } catch (e) { problem = problem || e; }
    };
    time.inside(() => {
      if (before) sound.volume(volumes);
      sound.unlock();
      if (!before) sound.volume(volumes);
    });
    at(0, 0);
    for (let t = TICK; t < seconds - 0.01; t += TICK) {
      suspend.call(ctx, t).then(() => {
        at(t, TICK);
        resume.call(ctx);
      });
    }
    const samples = (await ctx.startRendering()).getChannelData(0);
    if (problem) throw problem;
    const part = (from, to) => samples.subarray(Math.floor(from * rate), Math.floor(to * rate));
    return {
      samples,
      peak(from = 0, to = seconds) { let p = 0; for (const v of part(from, to)) p = Math.max(p, Math.abs(v)); return p; },
      level(from = 0, to = seconds) { let sum = 0; for (const v of part(from, to)) sum += v * v; return Math.sqrt(sum / part(from, to).length); },
    };
  }

  // ---- the data ----
  test('audio: three songs as plain data, and a recipe for every name', () => {
    assert.same(Object.keys(D.SONGS).sort(), SONGS.slice().sort(), 'songs');
    for (const name of SONGS) {
      const text = JSON.stringify(D.SONGS[name]);
      assert.ok(text && text.length > 100, `${name} is no note data`);
    }
    assert.same(NAMES.filter((n) => !Object.hasOwn(D.EFFECTS, n) || !D.EFFECTS[n]), [], 'names without a recipe');
  });

  // ---- songs ----
  const LONG = 300; // s that a song is followed
  const followed = {};
  function follow(name) {
    if (!followed[name]) {
      const rig = unlocked();
      rig.do((s) => s.music(name));
      rig.pass(LONG);
      const all = notes(rig.ctx).filter((n) => n[0] < LONG);
      // The shortest time after which everything from 100 s on comes again.
      const late = all.filter((n) => n[0] >= 100);
      let again = null;
      for (let k = 1; k < late.length * 0.67 && again === null; k++) {
        const shift = late[k][0] - late[0][0];
        if (shift > 0.5 && late.every((n, i) => i + k >= late.length || (late[i + k][1] === n[1] && Math.abs(late[i + k][0] - n[0] - shift) < 0.004))) again = shift;
      }
      followed[name] = { all, again };
    }
    return followed[name];
  }
  const songTest = (name, fn) => test(name, fn, 'songs');

  songTest('audio: every song repeats exactly, the floor not before 40 s and the boss not before 24 s', () => {
    for (const [name, least] of [['menu', 4], ['floor', 40], ['boss', 24]]) {
      const { all, again } = follow(name);
      assert.ok(all.length > 100, `${name}: ${all.length} notes in ${LONG} s`);
      assert.ok(again !== null, `${name} does not repeat within ${(LONG - 100) * 0.67} s`);
      assert.ok(again >= least - 0.01, `${name} repeats after ${again && again.toFixed(1)} s, sooner than ${least} s`);
      const gaps = all.slice(1).map((n, i) => n[0] - all[i][0]);
      assert.ok(Math.max(...gaps) < 6, `${name}: nothing starts for ${Math.max(...gaps).toFixed(1)} s`);
      assert.ok(new Set(all.map((n) => n[1])).size >= 5, `${name} has hardly any different notes`);
    }
    const start = (name) => follow(name).all.slice(0, 60).map((n) => n[1]).join();
    assert.eq(new Set(SONGS.map(start)).size, 3, 'different songs');
  });

  songTest('audio: every song can be heard all the way through and over the seam, and never clips', async () => {
    for (const name of SONGS) {
      const { again } = follow(name);
      assert.ok(again !== null, `${name} does not repeat`);
      const seconds = Math.min(again, 100) + 4;
      const r = await render(seconds, [[0, (s) => s.music(name)]], { rate: 8000 });
      for (let t = 1.5; t + 1 <= seconds; t += 1) assert.ok(r.level(t, t + 1) > 0.002, `${name}: silent at ${t} s of a loop of ${again.toFixed(1)} s`);
      assert.between(r.peak(), 0.02, 0.8913, `${name}: peak`);
    }
  });

  test('audio: asking for the same song again changes nothing', () => {
    const listen = (again) => {
      const rig = unlocked();
      rig.do((s) => s.music('boss'));
      for (let i = 0; i < 40; i++) {
        rig.pass(0.25);
        if (again) rig.do((s) => s.music('boss'));
      }
      return notes(rig.ctx).filter((n) => n[0] < 10).map(([t, what]) => `${t.toFixed(2)} ${what}`);
    };
    const once = listen(false);
    assert.ok(once.length > 10, 'nothing plays');
    assert.same(listen(true), once, 'notes');
  });

  test('audio: a new song fades in over the old one, which is then gone', () => {
    const fresh = unlocked();
    fresh.do((s) => s.music('boss'));
    fresh.pass(16);
    const rig = unlocked();
    rig.do((s) => s.music('floor'));
    rig.pass(6);
    const old = new Set(rig.ctx.sources);
    assert.ok(old.size > 0, 'the first song never played');
    const change = rig.ctx.currentTime;
    rig.do((s) => s.music('boss'));
    rig.pass(1.7);
    assert.eq(rig.ctx.playing().filter((n) => old.has(n)).length, 0, 'voices of the old song 1.7 s later');
    rig.pass(8);
    // From then on, only what the second song alone would play.
    const own = new Set(notes(fresh.ctx).map((n) => n[1]));
    const later = notes(rig.ctx, change + 1.7).filter((n) => n[0] < change + 9);
    assert.ok(later.length > 5, 'the second song does not play');
    assert.same([...new Set(later.map((n) => n[1]).filter((v) => !own.has(v)))], [], 'notes that are not of the second song');
    assert.ok(later.length <= notes(fresh.ctx).filter((n) => n[0] < 15).length, 'more notes than one song has');
  });

  test('audio: silence fades in as well: not at once, and complete', async () => {
    const [on, off] = await Promise.all([[], [[4, (s) => s.music(null)]]].map((more) => render(7, [[0, (s) => s.music('boss')], ...more])));
    assert.ok(off.level(4, 4.3) > on.level(4, 4.3) * 0.3, 'cut off');
    assert.ok(off.level(4.5, 4.9) < on.level(4.5, 4.9) * 0.9, 'no softer half way');
    assert.ok(on.level(5.5, 7) > 0.002 && off.level(5.5, 7) < 0.0005, `still heard 1.5 s later: ${off.level(5.5, 7)}`);
  });

  test('audio: many changes in a hurry leave one song', () => {
    const count = (hurry) => {
      const rig = unlocked();
      for (let i = 0; i < (hurry ? 60 : 0); i++) {
        rig.do((s) => s.music(['menu', 'floor', 'boss', null][i % 4]));
        rig.pass(i % 3 ? 0.02 : 0.15);
      }
      rig.do((s) => s.music('boss'));
      rig.pass(3);
      const from = rig.ctx.currentTime;
      rig.pass(30);
      return notes(rig.ctx, from).filter((n) => n[0] < from + 28).length;
    };
    const [one, many] = [count(false), count(true)];
    assert.ok(one > 0 && many > one * 0.7 && many < one * 1.3, `${many} notes after the hurry, ${one} without`);
  });

  // ---- effects ----
  test('audio: every effect makes a sound at once, and ends', async () => {
    const SPACE = 1; // s
    const rig = unlocked();
    for (const name of NAMES) {
      const call = rig.do((s) => s.play(name));
      const made = rig.ctx.sources.filter((n) => n.call === call);
      assert.ok(made.length > 0, `${name} starts nothing`);
      assert.ok(made.every((n) => n.until < rig.ctx.currentTime + 6), `${name} does not end within 6 s`);
      rig.pass(7);
      assert.eq(rig.ctx.playing().length, 0, `voices of ${name} left`);
    }
    const r = await render(NAMES.length * SPACE + 0.5, NAMES.map((name, i) => [i * SPACE, (s) => s.play(name)]));
    // Not under the tail of the one before: that one has faded after most of a second.
    NAMES.forEach((name, i) => assert.ok(r.peak(i * SPACE, i * SPACE + 0.4) > 0.02, `${name} cannot be heard`));
  });

  test('audio: shots and hits vary a little in pitch', () => {
    for (const name of ['shoot', 'hit']) {
      const rig = unlocked();
      const all = [];
      for (let i = 0; i < 12; i++) {
        const call = rig.do((s) => s.play(name));
        all.push([...rig.ctx.sources, ...rig.ctx.filters].filter((n) => n.call === call && n.kind !== 'constant')
          .map((n) => pitch(n, rig.ctx.currentTime)));
        rig.pass(0.2);
      }
      assert.ok(new Set(all.map(String)).size >= 4, `${name}: always the same`);
      all[0].forEach((_, k) => {
        const values = all.map((v) => v[k]);
        assert.ok(Math.max(...values) < Math.min(...values) * 1.6, `${name}: varies more than a little: ${values.map(Math.round)}`);
      });
    }
  });

  test('audio: the same effect at most once within 30 ms, and 24 voices at most', () => {
    const rig = unlocked();
    const starts = (name) => {
      const call = rig.do((s) => s.play(name));
      return rig.ctx.sources.some((n) => n.call === call);
    };
    assert.ok(starts('kill'), 'the first');
    assert.ok(!starts('kill'), 'a second at the same time');
    assert.ok(starts('door'), 'another name at the same time');
    rig.pass(0.02);
    assert.ok(!starts('kill'), 'after 20 ms');
    rig.pass(0.02);
    assert.ok(starts('kill'), 'after 40 ms');
    rig.pass(8);

    let most = 0;
    for (let i = 0; i < 40; i++) {
      for (const name of NAMES) rig.do((s) => s.play(name));
      rig.pass(0.033);
      most = Math.max(most, new Set(rig.ctx.playing().map((n) => n.call)).size);
      assert.ok(most <= 24, `${most} effects at once`);
    }
    assert.ok(most >= 12, `only ${most} effects at once`);
    rig.pass(8);
    assert.eq(rig.ctx.playing().length, 0, 'voices left');
    assert.ok(starts('shoot'), 'an effect after the crowd');
  });

  test('audio: with everything playing at full volume the peak stays under -1 dB', async () => {
    const crowd = [];
    for (let i = 0; i < 50; i++) crowd.push([0.5 + i * 0.05, (s) => NAMES.forEach((n) => s.play(n))]);
    const r = await render(4, [[0, (s) => s.music('boss')], ...crowd, [2, (s) => s.music('floor')]], { rate: 44100 });
    assert.between(r.peak(), 0.1, 0.8913, 'peak');
  });

  // ---- volume, pause ----
  test('audio: volumes are squared to gain, each for its own kind, and 0 is silent', async () => {
    const effect = [[0.5, (s) => s.play('key')]];
    const song = [[0, (s) => s.music('boss')]];
    const level = async (script, volumes) => (await render(3, script, { volumes })).level(0.5, 3);
    for (const [kind, other, script] of [['effects', 'music', effect], ['music', 'effects', song]]) {
      const [five, two, none] = await Promise.all([5, 2, 0].map((v) => level(script, { [kind]: v, [other]: 10 })));
      assert.ok(five > 0.0005, `${kind} at 5 cannot be heard: ${five}`);
      assert.near(five / two, 6.25, 1.3, `${kind}: level at 5 compared with 2`);
      assert.ok(none < 1e-5, `${kind} at 0: ${none}`);
      const without = await level(script, { [kind]: 5, [other]: 0 });
      assert.near(without / five, 1, 0.15, `${kind}: level without ${other}`);
    }
  });

  test('audio: a volume changed while a song plays is heard at once', async () => {
    const r = await render(4, [[0, (s) => s.music('boss')], [2, (s) => s.volume({ music: 0, effects: 10 })], [3, (s) => s.volume({ music: 10, effects: 10 })]]);
    assert.ok(r.level(1, 2) > 0.002, 'before');
    assert.ok(r.level(2.4, 3) < 0.0005, 'turned off');
    assert.ok(r.level(3.4, 4) > 0.002, 'turned on again');
  });

  test('audio: the pause menu brings the music down to a third, not the effects', async () => {
    const volumes = { music: 5, effects: 5 };
    const [full, low, back] = await Promise.all([[], [[0, (s) => s.pause(true)]], [[0, (s) => s.pause(true)], [1, (s) => s.pause(false)]]]
      .map((more) => render(5, [[0, (s) => s.music('boss')], ...more], { volumes })));
    assert.near(low.level(2, 5) / full.level(2, 5), 1 / 3, 0.07, 'music while paused');
    assert.near(back.level(2, 5) / full.level(2, 5), 1, 0.1, 'music after the pause');
    const [key, paused] = await Promise.all([[], [[0, (s) => s.pause(true)]]].map((more) => render(2, [...more, [0.6, (s) => s.play('key')]], { volumes })));
    assert.near(paused.level(0.6, 2) / key.level(0.6, 2), 1, 0.15, 'an effect while paused');
  });

  // ---- unlocking and hiding ----
  test('audio: nothing before unlock; then the song that was asked for, with its volume', () => {
    const rig = fakeSetup();
    rig.do((s) => { s.volume({ music: 3, effects: 4 }); s.music('menu'); s.play('shoot'); s.pause(false); });
    rig.pass(3);
    assert.ok(rig.made.every((c) => c.state !== 'running'), 'the context runs before a key or click');
    for (let i = 0; i < 3; i++) rig.do((s) => s.unlock());
    rig.pass(4);
    assert.eq(rig.made.length, 1, 'contexts made');
    assert.eq(rig.ctx.state, 'running', 'state');
    assert.ok(rig.ctx.sources.length > 0, 'the song asked for before does not play');
  });

  test('audio: a volume of 0 set before unlock holds', async () => {
    const r = await render(3, [[0, (s) => s.music('boss')], [1, (s) => s.play('key')]], { volumes: { music: 0, effects: 0 }, before: true });
    assert.ok(r.peak() < 1e-4, `peak ${r.peak()}`);
  });

  test('audio: while the tab is hidden nothing new plays, and afterwards the song goes on', () => {
    const rig = unlocked();
    rig.do((s) => s.music('boss'));
    rig.pass(5);
    rig.do((s) => s.suspend(true));
    rig.pass(2);
    const before = rig.ctx.sources.length;
    rig.pass(60);
    assert.ok(rig.ctx.sources.length - before < 5, `${rig.ctx.sources.length - before} notes in a hidden minute`);
    rig.do((s) => s.suspend(false));
    const from = rig.ctx.currentTime;
    rig.pass(5);
    assert.eq(rig.ctx.state, 'running', 'state');
    assert.between(notes(rig.ctx, from + 1).length, 3, 400, 'notes after coming back');

    const locked = fakeSetup();
    locked.do((s) => { s.suspend(true); s.suspend(false); });
    assert.ok(locked.made.every((c) => c.state !== 'running'), 'coming back to the tab counts as a key or click');
  });

  test('audio: after a long stall the song goes on without a pile of late notes', () => {
    const rig = unlocked();
    rig.do((s) => s.music('boss'));
    rig.pass(10);
    const most = (from, to) => {
      const n = {};
      for (const [t] of notes(rig.ctx).filter((v) => v[0] >= from && v[0] < to)) n[Math.round(t * 20)] = (n[Math.round(t * 20)] || 0) + 1;
      return Math.max(0, ...Object.values(n));
    };
    const usual = most(0, 10);
    rig.pass(6, true); // the timers are held up, the music clock is not
    const from = rig.ctx.currentTime;
    rig.pass(10);
    assert.ok(notes(rig.ctx, from + 2).length > 5, 'the song has stopped');
    assert.ok(most(from - 0.1, from + 8) <= usual * 2 + 2, `${most(from - 0.1, from + 8)} notes at once after the stall, ${usual} before`);
  });

  // ---- a long session ----
  test('audio: nothing piles up in a long session', () => {
    const rig = unlocked();
    const ups = [];
    let most = 0;
    for (let minute = 0; minute < 10; minute++) {
      rig.do((s) => s.music(SONGS[minute % 3]));
      for (let i = 0; i < 120; i++) {
        rig.do((s) => { s.play(NAMES[i % NAMES.length]); s.pause(i % 20 > 15); });
        rig.pass(0.5);
        if (i % 10 === 0) most = Math.max(most, rig.ctx.sources.filter((n) => !n.ended).length);
      }
      ups.push(rig.time.timers.size);
      rig.ctx.sources = rig.ctx.sources.filter((n) => !n.ended); // or the test itself would pile up
    }
    assert.ok(most < 150, `${most} voices playing or waiting`);
    assert.ok(Math.max(...ups) < 60, `${Math.max(...ups)} timers`);
    rig.do((s) => s.music(null));
    rig.pass(10);
    assert.eq(rig.ctx.sources.filter((n) => !n.ended).length, 0, 'voices left in silence');
    const { nodes } = rig.ctx;
    rig.pass(60);
    assert.ok(rig.ctx.nodes - nodes < 5, `${rig.ctx.nodes - nodes} nodes made in a silent minute`);
  });

  // ---- no sound at all ----
  function useAll(s) {
    s.volume({ music: 5, effects: 5 });
    s.music('menu');
    s.play('shoot');
    s.unlock();
    s.music('floor');
    for (const name of [...NAMES, 'nothing', '__proto__', 'constructor', undefined]) s.play(name);
    s.pause(true);
    s.pause(false);
    s.suspend(true);
    s.suspend(false);
    s.music('boss');
    s.music(null);
    s.unlock();
  }
  test('audio: without a context, or with one that fails, there is silence and no error', async () => {
    const wrong = [];
    const note = (e) => { wrong.push(String(e.reason)); e.preventDefault(); };
    window.addEventListener('unhandledrejection', note);
    try {
      for (const [what, make] of [['none', () => null], ['undefined', () => undefined], ['throws', () => { throw new Error('no device'); }]]) {
        const time = fakeTime();
        const s = time.inside(() => D.createSound(make));
        for (let i = 0; i < 3; i++) {
          try { time.inside(() => useAll(s)); time.pass(2); } catch (e) { assert.fail(`${what}: ${e.message}`); }
        }
      }
      // The browser says no to the first tries, or the device goes away later.
      const rig = fakeSetup({ refuses: true });
      rig.do(useAll);
      rig.pass(1);
      rig.made.forEach((c) => { c.refuses = false; });
      rig.do((s) => { s.unlock(); s.music('floor'); });
      rig.pass(3);
      assert.ok(rig.made[rig.made.length - 1].sources.length > 0, 'silent although a later key unlocked it');
      rig.made.forEach((c) => { c.broken = true; });
      rig.do(useAll);
      rig.pass(5);

      const real = Object.getOwnPropertyDescriptor(window, 'AudioContext');
      try {
        for (const value of [undefined, function () { throw new Error('no device'); }]) {
          Object.defineProperty(window, 'AudioContext', { value, configurable: true, writable: true });
          const time = fakeTime();
          time.inside(() => useAll(D.createSound()));
          time.pass(1);
        }
      } finally { Object.defineProperty(window, 'AudioContext', real); }
      await new Promise((resolve) => { realTimer(resolve, 20); });
    } finally { window.removeEventListener('unhandledrejection', note); }
    assert.same(wrong, [], 'promises that failed unnoticed');
  });

  test('audio: names that do not exist play nothing and stop nothing', () => {
    const rig = unlocked();
    for (const name of ['nothing', '', '__proto__', 'constructor', 'toString', null, undefined, 7]) {
      const call = rig.do((s) => s.play(name));
      assert.eq(rig.ctx.sources.filter((n) => n.call === call).length, 0, `sources for ${name}`);
    }
  });
})();
