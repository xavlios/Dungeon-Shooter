// QA stress tests: long seeded runs of the logic and renderer, plus js/main.js itself.
(function () {
  'use strict';
  const { test, assert, D, rng, room, input, start, assertPlayerClear } = Harness;

  // ---- js/main.js, run by page.js ----
  const { sharedPage } = Harness;
  const newShots = (s) => s.effects.filter((e) => e.type === 'flash' && e.age === 0).length;
  const mainTest = (name, fn) => test(name, async () => {
    const page = await sharedPage();
    fn(page, page.calm());
  });

  mainTest('main: exactly one loop runs, and a long pause moves the player at most 8 px', (page, s) => {
    page.frame();
    const { y } = s.player;
    page.key('keydown', 'KeyW');
    assert.eq(page.frame(3600000), 1, 'callbacks per frame');
    page.key('keyup', 'KeyW');
    assert.between(y - s.player.y, 0.1, 8 + 1e-6, 'distance');
    assert.eq(page.frame(), 1, 'callbacks per frame');
  });

  mainTest('main: modifiers never start a move or leave a key stuck', (page, s) => {
    for (const mod of ['ctrlKey', 'altKey', 'metaKey']) {
      assert.ok(!page.key('keydown', 'KeyD', { [mod]: true }).defaultPrevented, `${mod}+D was swallowed`);
      page.frame();
      assert.ok(!s.player.moving, `${mod}+D moves`);
      page.key('keydown', 'KeyD');
      page.frame();
      assert.ok(s.player.moving, 'D does not move');
      page.key('keyup', 'KeyD', { [mod]: true });
      page.frame();
      assert.ok(!s.player.moving, `D released under ${mod} is stuck`);
    }
  });

  mainTest('main: blur drops held keys and waiting shots', (page, s) => {
    page.frames(4, 100);
    page.key('keydown', 'KeyA');
    page.send('mousedown', { button: 0, clientX: 10, clientY: 10 });
    page.blur();
    page.frame();
    // Whether losing the window opens the pause menu is left open.
    assert.ok(!s.player.moving, 'still moving');
    assert.eq(newShots(s), 0, 'shots');
  });

  mainTest('main: every left click between frames fires, other buttons do not', (page, s) => {
    for (const button of [0, 1, 0, 2, 0]) page.send('mousedown', { button, clientX: 40, clientY: 40 });
    page.frame();
    assert.eq(newShots(s), 3, 'shots');
  });

  // ---- logic ----
  const KEYS = ['up', 'down', 'left', 'right'];
  // Holds random directions for random times, like a player would.
  function wanderer(random) {
    let keys = {};
    let left = 0;
    return (s, over) => {
      if (left-- <= 0) {
        left = Math.floor(random() * 60);
        keys = {};
        for (const k of KEYS) keys[k] = random() < 0.4;
      }
      return input(s, Object.assign({}, keys, {
        aimX: s.player.x + random() * 200 - 100, aimY: s.player.y + random() * 200 - 100,
      }, over));
    };
  }

  test('stress: long dungeon walks at mixed frame rates never enter a solid tile', () => {
    for (const seed of [1, 2, 3, 4]) {
      const random = rng(seed);
      const next = wanderer(random);
      const s = D.createState(D.createFloor(rng(seed)));
      const p = s.player;
      for (let i = 0; i < 12000; i++) {
        const dt = [1 / 1000, 1 / 240, 1 / 60, 1 / 30, 0.1, 5][Math.floor(random() * 6)];
        const { x, y } = p;
        D.step(s, next(s), dt);
        assertPlayerClear(s, `seed ${seed} step ${i}`);
        assert.ok(Math.hypot(p.x - x, p.y - y) <= 80 * Math.min(dt, 0.1) + 1e-3, `seed ${seed} step ${i}: jumped`);
      }
    }
  });

  test('stress: the player never enters a random clutter of blocks', () => {
    for (let seed = 10; seed < 40; seed++) {
      const random = rng(seed);
      const rows = room(16, 16, 8, 8).map((row, y) => [...row].map((c, x) => (
        c === '.' && Math.hypot(x - 8, y - 8) > 1.5 && random() < 0.3 ? '#PC~'[Math.floor(random() * 4)] : c)).join(''));
      const s = start(rows);
      const next = wanderer(random);
      for (let i = 0; i < 1500; i++) {
        D.step(s, next(s), random() * 0.1);
        assertPlayerClear(s, `seed ${seed} step ${i}`);
      }
    }
  });

  test('stress: running and firing leaves no shot inside or behind a wall', () => {
    const random = rng(77);
    const next = wanderer(random);
    const s = D.createState(D.createFloor(rng(77)));
    for (let i = 0; i < 6000; i++) {
      const before = new Map(s.bullets.map((b) => [b, { x: b.x, y: b.y }]));
      D.step(s, next(s, { shots: random() < 0.3 ? 2 : 0 }), random() * 0.1);
      for (const b of s.bullets) {
        assert.ok(!D.blocksBullet(D.tileAt(s.map, b.x, b.y)), `step ${i}: bullet inside a block`);
        // Sub-steps of 4 px may clip a corner, but never cross more than that.
        const from = before.get(b) || s.player;
        const n = Math.ceil(Math.hypot(b.x - from.x, b.y - from.y) / 0.25);
        let inside = 0;
        for (let k = 1; k < n; k++) {
          const ch = D.tileAt(s.map, from.x + (b.x - from.x) * k / n, from.y + (b.y - from.y) * k / n);
          inside = D.blocksBullet(ch) ? inside + 0.25 : 0;
          assert.ok(inside <= 4.25, `step ${i}: bullet crossed ${inside} px of '${ch}'`);
        }
      }
      for (const e of s.effects) {
        if (e.type === 'puff') assert.ok(!D.blocksBullet(D.tileAt(s.map, e.x, e.y)), `step ${i}: puff inside a block`);
      }
    }
  });

  test('stress: rapid clicking stays bounded and clears completely', () => {
    const s = start();
    let peak = 0;
    for (let i = 0; i < 1800; i++) {
      const a = i * 0.7;
      D.step(s, input(s, { shots: 5, aimX: s.player.x + Math.cos(a) * 90, aimY: s.player.y + Math.sin(a) * 90 }), 1 / 60);
      peak = Math.max(peak, s.bullets.length + s.effects.length);
    }
    // 300 shots a second, each living at most 2 s with a 0.25 s puff and a 0.06 s flash.
    assert.between(peak, 1, 300 * 2.4, 'peak objects');
    for (let i = 0; i < 25; i++) D.step(s, input(s), 0.1);
    assert.same([s.bullets.length, s.effects.length], [0, 0], 'left over');
  });

  test('stress: random input events match a simple model', () => {
    const random = rng(5);
    const inp = D.createInput();
    const codes = { KeyW: 'up', KeyS: 'down', KeyA: 'left', KeyD: 'right' };
    let held = {};
    let shots = 0;
    let mouse = [0, 0];
    for (let i = 0; i < 20000; i++) {
      const code = Object.keys(codes)[Math.floor(random() * 4)];
      const roll = random();
      if (roll < 0.3) { inp.keyDown(code); held[codes[code]] = true; }
      else if (roll < 0.55) { inp.keyUp(code); held[codes[code]] = false; }
      else if (roll < 0.7) { const b = Math.floor(random() * 3); inp.mouseDown(b); if (b === 0) shots++; }
      else if (roll < 0.8) { mouse = [random() * 400, random() * 200]; inp.mouseMove(...mouse); }
      else if (roll < 0.83) { inp.blur(); held = {}; shots = 0; }
      else {
        const got = inp.take({ x: i, y: -i });
        for (const k of KEYS) assert.eq(got[k], !!held[k], `event ${i} ${k}`);
        assert.eq(got.shots, shots, `event ${i} shots`);
        assert.same([got.aimX, got.aimY], [mouse[0] + i, mouse[1] - i], `event ${i} aim`);
        shots = 0;
      }
    }
  });

  test('stress: names from Object.prototype are not keys or tiles', () => {
    const inp = D.createInput();
    for (const name of ['__proto__', 'constructor', 'toString', 'hasOwnProperty', '', undefined, null]) {
      assert.eq(inp.keyDown(name), false, `keyDown ${name}`);
      assert.eq(inp.keyUp(name), false, `keyUp ${name}`);
      assert.eq(D.blocksPlayer(name), false, `blocksPlayer ${name}`);
      assert.eq(D.blocksBullet(name), false, `blocksBullet ${name}`);
    }
  });

  test('stress: any window size and scaling gives a covering view and an in-range camera', () => {
    const random = rng(9);
    const s = start();
    for (let i = 0; i < 20000; i++) {
      const cssW = Math.floor(random() ** 3 * 8000);
      const cssH = Math.floor(random() ** 3 * 5000);
      const dpr = [0.5, 1, 1.1, 1.25, 1.5, 1.75, 2, 3][Math.floor(random() * 8)];
      const v = D.viewFor(cssW, cssH, dpr);
      const where = `${cssW}x${cssH} at ${dpr}`;
      assert.ok([v.scale, v.w, v.h].every(Number.isInteger) && v.scale >= 2 && v.w >= 1 && v.h >= 1, where);
      // main.js rounds the canvas to whole device pixels.
      assert.ok(v.w * v.scale >= Math.round(cssW * dpr) && v.h * v.scale >= Math.round(cssH * dpr), `${where}: gap`);
      s.player.x = random() * s.map.width;
      s.player.y = random() * s.map.height;
      const c = D.cameraFor(s, v.w, v.h);
      assert.ok(Number.isInteger(c.x) && Number.isInteger(c.y), `${where}: camera is not whole`);
      if (v.w <= s.map.width) assert.between(c.x, 0, s.map.width - v.w, `${where}: camera x`);
      if (v.h <= s.map.height) assert.between(c.y, 0, s.map.height - v.h, `${where}: camera y`);
    }
  });

  test('stress: the same seed plays out exactly the same', () => {
    const play = () => {
      const random = rng(123);
      const next = wanderer(random);
      const s = start();
      for (let i = 0; i < 3000; i++) D.step(s, next(s, { shots: random() < 0.1 ? 1 : 0 }), random() * 0.05);
      return JSON.stringify([s.time, s.player, s.bullets, s.effects]);
    };
    assert.eq(play(), play());
  });

  test('stress: drawing a busy fight changes no state, keeps no canvases and leaves smoothing off', () => {
    const random = rng(31);
    const next = wanderer(random);
    const s = start(room(30, 20, 15, 10));
    const renderer = D.createRenderer(s, D.bakeSprites());
    const target = document.createElement('canvas');
    target.width = 426;
    target.height = 240;
    const ctx = target.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    const create = document.createElement;
    let made = 0;
    document.createElement = function (...args) { made++; return create.apply(document, args); };
    try {
      for (let i = 0; i < 400; i++) {
        D.step(s, next(s, { shots: 3 }), 1 / 60);
        const before = JSON.stringify(s);
        renderer.draw(ctx, s, D.cameraFor(s, 426, 240), 426, 240, { x: random() * 426, y: random() * 240 });
        assert.eq(JSON.stringify(s), before, `state after frame ${i}`);
      }
    } finally {
      delete document.createElement;
    }
    assert.between(made, 0, 1, 'canvases made while drawing');
    assert.same([ctx.imageSmoothingEnabled, ctx.globalAlpha, ctx.globalCompositeOperation], [false, 1, 'source-over']);
  });
})();
