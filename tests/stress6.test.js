// QA stress tests for saves, menus and sound, above all where the three meet.
(function () {
  'use strict';
  const { test, assert, D, rng, input, openPage, sharedPage, fakeStorage, SAVE_KEY } = Harness;
  const pageTest = (name, fn) => test(name, async () => fn(await sharedPage()));
  const bossOf = (s) => s.enemies.find((e) => e.type === 'boss');
  const lairOf = (s) => s.map.rooms.find((r) => r.name === s.map.boss);
  const fits = (s, x, y) => !D.sim.boxBlocked(s, x, y, D.sim.PLAYER_BODY);
  const deadly = (p) => [{ x: p.x, y: p.y, vx: 1, vy: 0, life: 1 }];

  function die(page) {
    const s = page.running.state;
    Object.assign(s.player, { hp: 1, hurt: 0 });
    s.enemyBullets = deadly(s.player);
    page.frame();
    assert.eq(s.mode, 'dead', 'mode');
  }
  // Puts the player in the king's room, away from him, with the doors open: the next step seals it.
  function enterLair(s, random) {
    const [lair, boss] = [lairOf(s), bossOf(s)];
    for (const d of s.doors) d.open = true;
    for (let i = 0; i < 400; i++) {
      const [x, y] = [(lair.x + 1 + random() * (lair.w - 2)) * 16, (lair.y + 1 + random() * (lair.h - 2)) * 16];
      if (!fits(s, x, y) || Math.hypot(x - boss.x, y - boss.y) < 40) continue;
      Object.assign(s.player, { x, y });
      return;
    }
    assert.fail('no place in the lair');
  }

  // ---- saves ----

  // What is left of a run when it is saved and loaded, as text; null if the store will not take it.
  function throughStore(s) {
    const store = D.createStore(fakeStorage());
    if (!store.save(s)) return null;
    const copy = D.createState(s.map);
    return store.load(copy) ? JSON.stringify(D.snapshot(copy)) : null;
  }
  const assertSaves = (s, where) => assert.eq(throughStore(s), JSON.stringify(D.snapshot(s)), `${where}: the run and what comes back`);

  test('stress saves: any moment of a fight can be saved, whatever the upgrades, the floor and the frame rate', () => {
    for (let n = 0; n < 5; n++) {
      const [seed, floor] = [71000 + n, [2, 3, 4, 5, 12][n]];
      const r = rng(seed);
      const s = D.createRun({ seed, floor });
      s.upgrades = D.UPGRADES.map((u) => u.id).slice(0, [0, 20, 7, 13, 3][n]);
      const boss = bossOf(s);
      s.enemies = s.enemies.filter((e) => e === boss || r() < 0.3);
      for (const e of s.enemies) Object.assign(e, { awake: true, upgrade: null });
      boss.hp = boss.maxHp *= 9;
      enterLair(s, r);
      let keys = {};
      for (let i = 0; i < 150; i++) {
        if (i % 12 === 0) keys = { up: r() < 0.4, down: r() < 0.4, left: r() < 0.4, right: r() < 0.4 };
        s.player.hurt = 1;
        D.step(s, input(s, { ...keys, aimX: boss.x, aimY: boss.y, shots: r() < 0.2 ? 1 : 0 }), [1 / 60, 1 / 30, 0.1][n % 3]);
        if (i % 11 === 0) assertSaves(s, `seed ${seed}, step ${i}, ${boss.move} ${boss.mode}`);
      }
    }
  });

  test('stress saves: a crowd in the doors when they seal, drops everywhere, and floor after floor', () => {
    for (let n = 0; n < 5; n++) {
      const seed = 72000 + n;
      const r = rng(seed);
      const s = D.createRun({ seed, floor: 1 + n });
      assertSaves(s, `seed ${seed}, fresh`);
      enterLair(s, r);
      for (const e of s.enemies.filter((q) => q.type !== 'boss')) {
        const d = s.doors[Math.floor(r() * s.doors.length)];
        Object.assign(e, { awake: true, x: (d.x + 0.35 + r() * (d.w - 0.7)) * 16, y: (d.y + 0.35 + r() * (d.h - 0.7)) * 16 });
      }
      for (let i = 0; i < 40; i++) {
        s.player.hurt = 1;
        D.step(s, input(s), 1 / 30);
        if (i % 8 === 0) assertSaves(s, `seed ${seed}, sealed for ${i} steps`);
      }
      for (const e of s.enemies.slice()) D.damageEnemy(s, e, 1e9);
      assertSaves(s, `seed ${seed}, all dead`);
      Object.assign(s, { pickups: [], missed: 0 });
      Object.assign(s.player, s.map.stairs);
      const { floor } = s;
      D.step(s, input(s, { action: true }), 1 / 60);
      assert.eq(s.floor, floor + 1, `seed ${seed}: floor`);
      assertSaves(s, `seed ${seed}, the next floor`);
    }
  });

  test('stress saves: huge and deeply nested ones are turned down in good time', () => {
    const storage = fakeStorage();
    const store = D.createStore(storage);
    const texts = {
      deep: `${'['.repeat(1e5)}${']'.repeat(1e5)}`,
      long: 'x'.repeat(4e6),
      rows: JSON.stringify({ version: 1, seed: 1, map: { grid: Array(1e5).fill('#') }, run: {} }),
      proto: '{"__proto__":{"version":1,"polluted":1},"constructor":{"prototype":{"polluted":1}}}',
    };
    for (const [name, words] of Object.entries(texts)) {
      storage.setItem(SAVE_KEY, words);
      const began = performance.now();
      assert.same([store.info(), store.load(D.createState(D.createMap()))], [null, false], name);
      assert.ok(performance.now() - began < 1500, `${name}: took ${performance.now() - began} ms`);
    }
    assert.eq({}.polluted, undefined, 'prototype');
  });

  // DEFECT: clear() tries removeItem only, so where that fails a dead player keeps the save.
  test('store: a save is gone after clear() even if the storage does not remove it', () => {
    for (const [name, removeItem] of [['throws', () => { throw new Error('no'); }], ['does nothing', () => {}]]) {
      const storage = Object.assign(fakeStorage(), { removeItem });
      const store = D.createStore(storage);
      assert.eq(store.save(D.createRun({ seed: 4 })), true, 'save');
      store.clear();
      assert.eq(D.createStore(storage).info(), null, `removeItem ${name}: the save on the next visit`);
    }
  });

  // ---- who keeps a save ----

  // DEFECT: main.js still thinks of the death before, and takes this one for the same.
  pageTest('death: also wipes the save when it comes in the first step after loading', (page) => {
    page.calm();
    die(page);
    page.frames(20, 50);
    page.tap('Escape');
    // Another tab has saved, one heart left and a bullet on its way.
    const other = D.createRun({ seed: 4, floor: 2 });
    other.player.hp = 1;
    other.enemyBullets = deadly(other.player);
    assert.eq(D.createStore(page.storage).save(other), true, 'save');
    page.send('storage', {});
    page.choose('LOAD GAME');
    const s = page.running.state;
    for (let i = 0; i < 100 && s.mode === 'play'; i++) page.frame(40);
    assert.eq(s.mode, 'dead', 'mode after loading');
    page.frames(3);
    const kept = page.saved();
    page.running.store.clear();
    assert.ok(!kept, 'the save outlives the player');
  });

  // DEFECT: only the time since the last save counts, not whether that save is still there.
  pageTest('menu: MAIN MENU asks first when the save of this run is gone, or is another by now', (page) => {
    const wrong = [];
    const changes = {
      gone: (store) => store.clear(),
      other: (store) => store.save(D.createRun({ seed: 6, floor: 4 })),
    };
    for (const [name, change] of Object.entries(changes)) {
      page.pause();
      page.choose('SAVE GAME');
      change(D.createStore(page.storage)); // by another tab
      page.send('storage', {});
      page.choose('MAIN MENU');
      if (page.inQuestion()) {
        page.tap('Escape');
        continue;
      }
      wrong.push(name);
      break;
    }
    page.play();
    assert.same(wrong, [], 'left without a question, the run lost, though its save was');
  });

  // DEFECT: the question comes up under the mouse, with YES where LOAD GAME was.
  pageTest('menu: a double click on LOAD GAME does not answer its question too', (page) => {
    const lost = [];
    for (const [width, height] of [[640, 400], [400, 240]]) {
      Object.assign(page, { width, height });
      const s = page.calm();
      page.running.store.save(s);
      page.frames(5); // progress
      page.tap('Escape');
      const { time } = s;
      const { x, y } = page.at('LOAD GAME');
      const down = page.view().w >= 300 ? 4 : 2; // the lower edge of the letters
      page.mouse('move', x, y + down);
      for (let i = 0; i < 2; i++) {
        page.mouse('down', x, y + down);
        page.mouse('up', x, y + down);
      }
      if (s.time !== time) lost.push(`${width}x${height}`);
      page.frame();
      if (page.inQuestion()) page.tap('Escape');
    }
    page.reset();
    page.play();
    assert.same(lost, [], 'windows in which the run was thrown away');
  });

  pageTest('death: a save made by another tab afterwards is kept, through a restart too', (page) => {
    page.pause();
    page.choose('SAVE GAME');
    page.tap('Escape');
    die(page);
    assert.ok(!page.saved(), 'the save in the frame of the death');
    D.createStore(page.storage).save(D.createRun({ seed: 4, floor: 2 }));
    page.frames(20, 50);
    page.tap('Space');
    page.settle();
    assert.eq(page.running.state.floor, 1, 'floor after the restart');
    assert.same(page.running.store.info(), { floor: 2, hp: 6, maxHp: 6, upgrades: 0 }, 'the save of the other tab');
    page.tap('Escape');
    page.choose('SAVE GAME');
    page.tap('Escape');
    die(page);
    assert.ok(!page.saved(), 'the second death');
  });

  // ---- input ----

  // DEFECT: with no bar on the screen the drag goes on, at volume 0.
  pageTest('menu: a drag that a question interrupts leaves the volume alone', (page) => {
    page.pause();
    const { menu } = page.running;
    const { y } = page.at('MUSIC');
    let x = 0;
    for (; x < page.view().w && menu.dragging() !== 'music'; x++) {
      page.mouse('up', x, y);
      page.mouse('move', x, y);
      page.mouse('down', x, y);
    }
    assert.eq(menu.dragging(), 'music', 'dragging');
    page.mouse('move', x + 40, y);
    const { music } = menu.volumes;
    assert.ok(music > 0, 'dragged to 0');
    page.tap('Escape');
    page.frames(5);
    page.tap('Escape');
    page.tap('ArrowUp');
    page.tap('Enter');
    assert.ok(page.inQuestion(), `no question: ${page.screen()}`);
    page.mouse('move', x + 41, y);
    const after = menu.volumes.music;
    page.mouse('up', x + 41, y);
    page.tap('Escape');
    page.running.sound.volume({ music, effects: menu.volumes.effects });
    page.running.store.saveSettings({ music });
    menu.volumes.music = music;
    page.play();
    assert.eq(after, music, 'music');
  });

  test('stress menus: whatever is pressed, clicked and resized, saves, music, time and movement stay right', async () => {
    const page = await openPage({ width: 420, height: 260 });
    const { state: s, menu, store } = page.running;
    const r = rng(7);
    const pick = (list) => list[Math.floor(r() * list.length)];
    const CODES = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Enter', 'Space', 'Escape', 'KeyP', 'Tab'];
    const MOVES = CODES.slice(0, 4);
    const down = new Set();
    const own = new Set(); // went down in this spell of play
    const trace = [];
    let clicked = false;
    let asked = null;
    const { clear } = store;
    store.clear = () => {
      assert.ok(s.mode === 'dead' || !page.saved() || asked === 'new', `a save wiped unasked after ${trace.slice(-8)}`);
      clear();
    };
    let deaths = 0;
    for (let i = 0; i < 220; i++) {
      const { screen } = menu;
      ({ asked } = menu);
      const x = r();
      if (x < 0.36) {
        const code = pick(CODES);
        const repeat = down.has(code);
        trace.push(code);
        page.key('keydown', code, { repeat });
        down.add(code);
        if (!repeat && screen === null && menu.screen === null) own.add(code);
      } else if (x < 0.6 && down.size) {
        const code = pick([...down]);
        page.key('keyup', code);
        down.delete(code);
        own.delete(code);
      } else if (x < 0.76) {
        const words = page.texts();
        const t = words.length && r() < 0.8 ? pick(words) : { x: r() * 220, y: r() * 130 };
        trace.push(t.text || 'beside');
        page.mouse('move', t.x + 3, t.y + 2);
        page.mouse('down', t.x + 3, t.y + 2);
        if (screen === null && menu.screen === null) clicked = true;
        page.mouse('up', t.x + 3, t.y + 2);
      } else if (x < 0.78) page.blur();
      else if (x < 0.79) Object.assign(page, { width: 400 + Math.floor(r() * 300), height: 240 + Math.floor(r() * 200) });
      else if (x < 0.83 && s.mode === 'play' && menu.screen === null && s.time > 0.3) {
        Object.assign(s.player, { hp: 1, hurt: 0 });
        s.enemyBullets = deadly(s.player);
      }
      if ((screen === null) !== (menu.screen === null)) {
        own.clear();
        clicked = false;
      }
      const before = { mode: s.mode, time: s.time, map: s.map, x: s.player.x, y: s.player.y, saved: page.saved() };
      page.frame(r() < 0.1 ? 200 : 17);
      const where = `frame ${i}, after ${trace.slice(-8)}`;
      if (before.mode === 'play' && s.mode === 'dead') deaths++;
      assert.ok(s.mode !== 'dead' || !page.saved(), `${where}: dead with a save`);
      assert.ok(s.mode === 'dead' || !before.saved || page.saved(), `${where}: a living player's save is gone`);
      if (menu.screen) assert.eq(s.time, before.time, `${where}: time in a menu`);
      if (s.map === before.map && s.mode === 'play' && !MOVES.some((c) => own.has(c))) {
        assert.same([s.player.x, s.player.y], [before.x, before.y], `${where}: moves by itself`);
      }
      if (s.time !== before.time && s.sounds.includes('shoot')) assert.ok(clicked, `${where}: shoots by itself`);
      if (menu.screen === 'title') continue;
      let song = s.doors.some((d) => d.sealed) && bossOf(s) ? 'boss' : 'floor';
      if (s.mode === 'dead') song = null;
      if (menu.screen === 'main' || menu.screen === 'best') song = 'menu';
      assert.eq(page.sound.last('music'), song, `${where}: music`);
    }
    assert.ok(deaths > 0, 'nobody died');
  });

  // ---- sound ----

  pageTest('music: a save from before the fight, loaded in the middle of it, brings the calm song back', (page) => {
    const s = page.newRun();
    s.enemies = [bossOf(s)];
    page.tap('Escape');
    page.choose('SAVE GAME');
    page.tap('Escape');
    enterLair(s, rng(1));
    s.player.hurt = 1;
    page.frames(2);
    assert.eq(page.sound.last('music'), 'boss', 'in the fight');
    page.tap('Escape');
    page.choose('LOAD GAME');
    page.choose('YES');
    assert.eq(page.sound.last('music'), 'floor', 'under the card');
    page.settle();
    assert.eq(page.sound.last('music'), 'floor', 'after loading');
    page.running.store.clear();
  });

  // A context that only counts: what is connected to what, and what plays.
  function countingContext() {
    const sources = new Set();
    const param = () => new Proxy({ value: 0 }, { get: (o, k) => (k === 'value' ? o.value : () => {}), set: () => true });
    const node = (more) => ({
      to: new Set(),
      connect(o) { this.to.add(o); return o; },
      disconnect() { this.to.clear(); },
      ...Object.fromEntries(['gain', 'frequency', 'detune', 'Q', 'delayTime', 'pan', 'threshold', 'knee', 'ratio', 'attack', 'release', 'playbackRate'].map((k) => [k, param()])),
      ...more,
    });
    const gains = [];
    const source = () => {
      const heard = [];
      const n = node({
        until: Infinity,
        start() { sources.add(n); },
        stop(t) { n.until = t; },
        setPeriodicWave() {},
        addEventListener: (_, fn) => heard.push(fn),
        end() { sources.delete(n); heard.forEach((fn) => fn()); if (n.onended) n.onended(); },
      });
      return n;
    };
    const ctx = {
      currentTime: 0, sampleRate: 8000, state: 'suspended', destination: node(), sources, gains,
      createGain() { const n = node(); gains.push(n); return n; },
      createOscillator: source,
      createBufferSource: source,
      createBuffer: () => ({ getChannelData: () => new Float32Array(8) }),
      createPeriodicWave: () => ({}),
      resume() { ctx.state = 'running'; return Promise.resolve(); },
      suspend() { ctx.state = 'suspended'; return Promise.resolve(); },
    };
    for (const k of ['BiquadFilter', 'DynamicsCompressor', 'WaveShaper', 'StereoPanner', 'Delay']) ctx[`create${k}`] = () => node();
    return ctx;
  }

  test('stress sound: five minutes of songs, pauses and hidden tabs in any order leave nothing behind', () => {
    const real = [window.setInterval, window.clearInterval];
    const timers = new Map();
    let ids = 0;
    window.setInterval = (fn) => { timers.set(++ids, fn); return ids; };
    window.clearInterval = (id) => timers.delete(id);
    try {
      const ctx = countingContext();
      const sound = D.createSound(() => ctx);
      const r = rng(8);
      const names = Object.keys(D.EFFECTS);
      const songs = ['menu', 'floor', 'boss', null];
      sound.unlock();
      const bus = ctx.gains[0]; // music
      let most = 0;
      for (let i = 0; i < 3000; i++) {
        const x = r();
        if (x < 0.02) sound.music(songs[Math.floor(r() * 4)]);
        else if (x < 0.025) for (let k = 0; k < 8; k++) sound.music(songs[k % 4]);
        else if (x < 0.04) sound.pause(r() < 0.5);
        else if (x < 0.05) sound.volume({ music: Math.floor(r() * 11), effects: Math.floor(r() * 11) });
        else if (x < 0.06) sound.suspend(true);
        else if (x < 0.12) sound.suspend(false);
        else if (x < 0.14) sound.unlock();
        else if (x < 0.5) sound.play(names[Math.floor(r() * names.length)]);
        if (ctx.state === 'running') ctx.currentTime += 0.1;
        for (const n of [...ctx.sources]) if (n.until <= ctx.currentTime) n.end();
        for (const fn of [...timers.values()]) fn();
        most = Math.max(most, ctx.sources.size);
        assert.ok(timers.size <= 1, `${timers.size} timers`);
      }
      assert.ok(most < 250, `${most} voices at once`);
      sound.suspend(false);
      sound.music('floor');
      const step = () => {
        ctx.currentTime += 0.1;
        for (const n of [...ctx.sources]) if (n.until <= ctx.currentTime) n.end();
        for (const fn of [...timers.values()]) fn();
      };
      for (let i = 0; i < 40; i++) step();
      assert.eq(ctx.gains.filter((g) => g.to.has(bus)).length, 1, 'songs on the music bus');
      sound.music(null);
      for (let i = 0; i < 40; i++) step();
      assert.same([ctx.sources.size, timers.size, ctx.gains.filter((g) => g.to.has(bus)).length], [0, 0, 0], 'voices, timers and songs in silence');
    } finally { [window.setInterval, window.clearInterval] = real; }
  });
})();
