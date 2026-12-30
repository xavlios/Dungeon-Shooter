// New art, drawing of the new things, the HUD, and how js/main.js wires it all together.
(function () {
  'use strict';
  const { test, assert, D, arena, miniMap, go } = Harness;
  const frames = (name, n) => Array.from({ length: n }, (_, i) => name + i);
  const SMALL = ['slime', 'bat', 'skeletonDown', 'skeletonUp', 'skeletonSide'];
  const LARGE = ['bossDown', 'bossUp', 'bossSide'];
  const OTHER = ['enemyBullet', ...frames('poof', 3), 'heart', 'heartEmpty', 'key', 'doorH', 'doorV', 'stairs'];
  const ZERO = { x: 0, y: 0 };
  let baked = null;
  const sprites = () => baked || (baked = D.bakeSprites());

  // ---- pictures ----
  function canvasOf(w, h) {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingEnabled = false;
    return ctx;
  }
  const read = (ctx) => ctx.getImageData(0, 0, ctx.canvas.width, ctx.canvas.height);
  // Pixels that differ inside a rectangle (default: everywhere).
  function diff(a, b, x0 = 0, y0 = 0, w = a.width, h = a.height) {
    let n = 0;
    for (let y = Math.max(0, y0); y < Math.min(a.height, y0 + h); y++) {
      for (let x = Math.max(0, x0); x < Math.min(a.width, x0 + w); x++) {
        const i = (y * a.width + x) * 4;
        if ([0, 1, 2, 3].some((c) => a.data[i + c] !== b.data[i + c])) n++;
      }
    }
    return n;
  }

  // ---- sprites ----
  test('sprites: every new name exists at its size', () => {
    const missing = [...SMALL, ...LARGE].flatMap((n) => frames(n, 4)).concat(OTHER).filter((n) => !D.SPRITES[n]);
    assert.same(missing, [], 'missing sprites');
    for (const [names, size] of [[SMALL, 16], [LARGE, 32]]) {
      for (const name of names.flatMap((n) => frames(n, 4))) {
        assert.same([D.SPRITES[name][0].length, D.SPRITES[name].length], [size, size], name);
      }
    }
  });

  test('sprites: enemies animate, and each view looks different', () => {
    const look = (n) => (D.SPRITES[n] || []).join('\n');
    for (const name of [...SMALL, ...LARGE]) {
      assert.ok(new Set(frames(name, 4).map(look)).size >= 2, `${name} frames are all the same`);
    }
    for (const type of ['skeleton', 'boss']) {
      assert.eq(new Set(['Down', 'Up', 'Side'].map((v) => look(`${type}${v}0`))).size, 3, `${type} views`);
    }
    for (const [a, b] of [['heart', 'heartEmpty'], ['doorH', 'doorV'], ['bullet', 'enemyBullet']]) {
      assert.ok(look(a) && look(a) !== look(b), `${a} and ${b} look the same`);
    }
  });

  // ---- renderer ----
  // Room of 20x12 tiles (320x192), player at 72,88.
  function scene(change) {
    const s = arena(20, 12, 4, 5);
    if (change) change(s);
    return s;
  }
  function paint(s, renderer) {
    const ctx = canvasOf(320, 192);
    (renderer || D.createRenderer(s, sprites())).draw(ctx, s, ZERO, 320, 192, { x: 3, y: 3 });
    return read(ctx);
  }
  const foe = (type, props) => (s) => { D.spawnEnemy(s, type, 200, 100, Object.assign({ awake: true }, props)); };
  const near = (a, b) => diff(a, b, 176, 72, 48, 48);

  test('draw: every enemy shows, asleep and awake, facing any way', () => {
    const base = paint(scene());
    for (const type of ['slime', 'skeleton', 'bat', 'boss']) {
      for (const awake of [true, false]) {
        for (const angle of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
          const n = near(base, paint(scene(foe(type, { awake, angle, moving: awake, walkTime: 0.3 }))));
          assert.ok(n >= 25, `${type}, awake ${awake}, angle ${angle}: only ${n} pixels`);
        }
      }
      assert.ok(near(paint(scene(foe(type))), paint(scene(foe(type, { awake: false })))) > 0, `a sleeping ${type} looks awake`);
    }
    for (const type of ['skeleton', 'boss']) {
      const views = [0, Math.PI / 2, Math.PI, -Math.PI / 2].map((angle) => paint(scene(foe(type, { angle }))));
      for (let i = 0; i < 4; i++) for (let j = 0; j < i; j++) assert.ok(near(views[i], views[j]) > 0, `${type} views ${i} and ${j}`);
    }
  });

  test('draw: enemies flash when hit', () => {
    const s = scene(foe('boss'));
    D.damageEnemy(s, s.enemies[0], 1);
    const { hurt } = s.enemies[0]; // as long as a real flash
    for (const type of ['slime', 'skeleton', 'bat', 'boss']) {
      const n = near(paint(scene(foe(type))), paint(scene(foe(type, { hurt }))));
      assert.ok(n >= 15, `${type}: only ${n} pixels change`);
    }
  });

  test('draw: the boss looks different in windup and when casting', () => {
    const picture = (mode) => paint(scene(foe('boss', { mode, modeTime: 0.3, angle: Math.PI / 2 })));
    const [walk, windup, cast] = ['walk', 'windup', 'cast'].map(picture);
    picture('charge');
    assert.ok(near(walk, windup) > 0, 'windup looks like walk');
    assert.ok(near(walk, cast) > 0, 'cast looks like walk');
    assert.ok(near(windup, cast) > 0, 'cast looks like windup');
  });

  test('draw: enemy bullets, poofs, pickups and stairs show', () => {
    const base = paint(scene());
    const shot = { x: 200, y: 100, vx: 110, vy: 0, life: 2 };
    const theirs = paint(scene((s) => { s.enemyBullets = [shot]; }));
    assert.ok(near(base, theirs) > 0, 'enemy bullet');
    const ours = paint(scene((s) => { s.bullets = [Object.assign({}, shot, { vx: 260, life: 1 })]; }));
    assert.ok(near(ours, theirs) > 0, 'both bullets look the same');
    for (const age of [0, 0.1, 0.2, 0.34, 0.35]) {
      const s = scene((q) => { q.effects = [{ type: 'poof', x: 200, y: 100, angle: 0, age, life: 0.35 }]; });
      assert.ok(near(base, paint(s)) > 0, `poof at ${age} s`);
    }
    const pickups = ['heart', 'key'].map((type) => paint(scene((s) => { s.pickups = [{ type, x: 200, y: 100 }]; })));
    pickups.forEach((p, i) => assert.ok(near(base, p) >= 10, ['heart', 'key'][i]));
    assert.ok(near(pickups[0], pickups[1]) > 0, 'heart and key look the same');
    assert.ok(near(base, paint(scene((s) => { s.stairs = { x: 200, y: 100 }; }))) >= 40, 'stairs');
  });

  test('draw: closed doors show, open ones vanish, and they can shut again', () => {
    for (const door of [{ x: 10, y: 5, w: 1, h: 2 }, { x: 10, y: 5, w: 2, h: 1 }]) {
      const s = scene((q) => { q.doors = [Object.assign({ open: false }, door)]; });
      const renderer = D.createRenderer(s, sprites());
      const shut = paint(s, renderer);
      s.doors[0].open = true;
      const open = paint(s, renderer);
      for (let i = 0; i < 2; i++) {
        const n = diff(shut, open, (door.x + (door.w > 1 ? i : 0)) * 16, (door.y + (door.h > 1 ? i : 0)) * 16, 16, 16);
        assert.ok(n >= 60, `door ${door.w}x${door.h} tile ${i}: only ${n} pixels change`);
      }
      assert.eq(diff(open, paint(scene())), 0, 'an open door leaves something behind');
      s.doors[0].open = false;
      assert.eq(diff(shut, paint(s, renderer)), 0, 'shut again');
    }
  });

  test('draw: actors overlap by their feet, not by their order in the list', () => {
    const pair = (flip) => paint(scene((s) => {
      D.spawnEnemy(s, 'slime', 200, 96, { awake: true });
      D.spawnEnemy(s, 'skeleton', 203, 102, { awake: true });
      if (flip) s.enemies.reverse();
    }));
    assert.eq(diff(pair(false), pair(true)), 0, 'pixels that depend on the order');
  });

  test('draw: the player blinks while safe', () => {
    const s = scene();
    const renderer = D.createRenderer(s, sprites());
    const picture = (hurt, time) => { s.player.hurt = hurt; s.time = time; return paint(s, renderer); };
    let changed = 0;
    for (let i = 0; i < 20; i++) {
      if (diff(picture(0, 2 + i / 20), picture(1 - i / 20, 2 + i / 20), 60, 70, 24, 30) > 0) changed++;
    }
    assert.between(changed, 1, 19, 'moments out of 20 at which the player looks different');
  });

  test('draw: a full run draws everywhere without changing the state', () => {
    const s = D.createRun({ seed: 2 });
    s.enemies.forEach((e) => { e.awake = true; });
    go(s, 1);
    const renderer = D.createRenderer(s, sprites());
    const hud = D.createHud(sprites());
    const ctx = canvasOf(426, 240);
    const before = JSON.stringify(s);
    for (const r of s.map.rooms) {
      const camera = { x: Math.max(0, r.x * 16 - 60), y: Math.max(0, r.y * 16 - 40) };
      renderer.draw(ctx, s, camera, 426, 240, ZERO);
      hud.draw(ctx, s, 426, 240);
    }
    assert.eq(JSON.stringify(s), before, 'state');
    assert.same([ctx.imageSmoothingEnabled, ctx.globalAlpha, ctx.globalCompositeOperation], [false, 1, 'source-over']);
  });

  // ---- text ----
  const CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-!.:';
  const write = (text, colour = '#ffffff') => {
    const ctx = canvasOf(260, 40);
    D.drawText(ctx, text, 20, 15, colour);
    return read(ctx);
  };
  const blank = () => read(canvasOf(260, 40));

  test('text: every character draws hard-edged pixels, nearly all distinct', () => {
    const looks = new Set();
    for (const c of CHARS) {
      const img = write(c);
      assert.ok(diff(img, blank()) >= 1, `'${c}' is blank`);
      for (let i = 3; i < img.data.length; i += 4) assert.ok(img.data[i] === 0 || img.data[i] === 255, `'${c}' has soft edges`);
      looks.add(img.data.join());
    }
    assert.ok(looks.size >= CHARS.length - 4, `only ${looks.size} different characters`); // O and 0 may match
    assert.eq(diff(write(' '), blank()), 0, 'a space');
    assert.eq(diff(write(''), blank()), 0, 'nothing');
  });

  test('text: uses the colour asked for', () => {
    const has = (img, rgb) => {
      for (let i = 0; i < img.data.length; i += 4) {
        if (img.data[i + 3] && rgb.every((v, c) => img.data[i + c] === v)) return true;
      }
      return false;
    };
    assert.ok(has(write('HI', '#d4552c'), [0xd4, 0x55, 0x2c]), 'orange');
    assert.ok(has(write('HI', '#a5afb8'), [0xa5, 0xaf, 0xb8]), 'grey');
  });

  test('text: textWidth covers what is drawn and grows with the text', () => {
    let last = 0;
    for (const text of ['F', 'FL', 'FLO', 'FLOOR', 'FLOOR 1', 'FLOOR 12', 'FLOOR 12!']) {
      const w = D.textWidth(text);
      assert.ok(Number.isInteger(w) && w > last, `'${text}' is ${w} px after ${last}`);
      last = w;
      const img = write(text);
      const inside = diff(img, blank(), 20, 0, w + 1, 40); // one more for a shadow or outline
      assert.eq(diff(img, blank(), 19, 0, w + 2, 40) >= inside, true);
      assert.eq(diff(img, blank()) - diff(img, blank(), 19, 0, w + 2, 40), 0, `'${text}': pixels outside its width`);
    }
    assert.between(D.textWidth(''), 0, 1, 'empty text');
  });

  test('text: every HUD line fits a 200 px wide view', () => {
    for (const text of ['FLOOR 999', 'LOCKED - FIND THE KEY', 'SPACE - GO DOWN', 'YOU DIED',
      'ESC - MENU', 'THIS DELETES YOUR SAVE', 'UNSAVED PROGRESS IS LOST', 'COULD NOT SAVE', 'PRESS ANY KEY']) {
      assert.between(D.textWidth(text), 8, 196, `'${text}' width`);
    }
  });

  test('text: unknown characters do not throw', () => {
    for (const text of ['a?', '\u00e9\ud83d\udd11', '__proto__']) {
      write(text);
      assert.ok(Number.isFinite(D.textWidth(text)), `width of ${text}`);
    }
  });

  // ---- HUD ----
  const W = 200;
  const H = 120;
  function hudOf(change, w = W, h = H) {
    const s = D.createState(miniMap());
    s.doors = s.map.doors.map((d) => Object.assign({}, d, { open: false }));
    if (change) change(s);
    const ctx = canvasOf(w, h);
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, w, h);
    const before = JSON.stringify(s);
    D.createHud(sprites()).draw(ctx, s, w, h);
    assert.eq(JSON.stringify(s), before, 'state');
    assert.same([ctx.globalAlpha, ctx.globalCompositeOperation, ctx.imageSmoothingEnabled], [1, 'source-over', false], 'context');
    return read(ctx);
  }
  const byDoor = (s) => { s.player.x = 394; s.player.y = 112; };

  test('hud: hearts sit top left and follow health', () => {
    const pictures = [6, 5, 4, 3, 2, 1].map((hp) => hudOf((s) => { s.player.hp = hp; }));
    for (let i = 1; i < pictures.length; i++) {
      const n = diff(pictures[i - 1], pictures[i]);
      assert.ok(n > 0, `${7 - i} and ${6 - i} hearts look the same`);
      assert.eq(diff(pictures[i - 1], pictures[i], 0, 0, W / 2 + 20, H / 3), n, 'something else changed with health');
    }
  });

  test('hud: shows the key and the floor number', () => {
    const base = hudOf();
    assert.ok(diff(base, hudOf((s) => { s.hasKey = true; })) >= 10, 'key');
    assert.ok(diff(base, hudOf((s) => { s.floor = 2; })) > 0, 'floor 2');
    assert.ok(diff(hudOf((s) => { s.floor = 12; }), hudOf((s) => { s.floor = 2; })) > 0, 'floor 12');
  });

  test('hud: the boss bar appears once it is awake, shrinks with its health and ignores others', () => {
    const boss = (awake, hp) => hudOf((s) => D.spawnEnemy(s, 'boss', 500, 100, { awake, hp }));
    const base = hudOf();
    assert.eq(diff(base, boss(false, 40)), 0, 'asleep');
    assert.ok(diff(base, boss(true, 40)) >= 40, 'awake');
    assert.ok(diff(boss(true, 40), boss(true, 20)) > diff(boss(true, 40), boss(true, 34)), 'half health and nearly full');
    assert.ok(diff(boss(true, 40), boss(true, 34)) > 0, 'a few hits');
    assert.eq(diff(base, hudOf((s) => D.spawnEnemy(s, 'slime', 300, 100, { awake: true }))), 0, 'a slime');
  });

  test('hud: a closed door asks for the key, only up close and only without it', () => {
    const base = hudOf();
    const locked = hudOf(byDoor);
    assert.ok(diff(base, locked) >= 100, 'no prompt at the door');
    assert.eq(diff(base, locked, 0, 0, 1, H) + diff(base, locked, W - 1, 0, 1, H), 0, 'the prompt touches the edge of a 200 px view');
    const key = hudOf((s) => { s.hasKey = true; });
    assert.eq(diff(key, hudOf((s) => { s.hasKey = true; byDoor(s); })), 0, 'prompt with the key');
    assert.eq(diff(base, hudOf((s) => { byDoor(s); s.doors[0].open = true; })), 0, 'prompt at an open door');
  });

  test('hud: death dims the view and says so', () => {
    const base = hudOf((s) => { s.player.hp = 0; });
    const dead = hudOf((s) => { s.player.hp = 0; s.mode = 'dead'; s.deadTime = 2; });
    const darker = (x, y) => {
      const i = (y * W + x) * 4;
      return dead.data[i] + dead.data[i + 1] + dead.data[i + 2] < base.data[i] + base.data[i + 1] + base.data[i + 2];
    };
    for (const [x, y] of [[2, H - 2], [W - 2, H - 2], [2, H - 30], [W - 2, H - 30]]) assert.ok(darker(x, y), `not dimmed at ${x},${y}`);
    let bright = 0;
    for (let i = 0; i < dead.data.length; i += 4) if (dead.data[i] > 0x80) bright++;
    assert.ok(bright >= 40, 'no text');
  });

  test('hud: draws in any view size', () => {
    for (const [w, h] of [[1, 1], [60, 30], [200, 120], [427, 240], [1200, 700]]) {
      hudOf(null, w, h);
      hudOf((s) => { byDoor(s); D.spawnEnemy(s, 'boss', 500, 100, { awake: true }); s.floor = 123; }, w, h);
      hudOf((s) => { s.mode = 'dead'; s.player.hp = 0; }, w, h);
    }
  });

  // ---- main.js ----
  test('main: starts a populated run from a random seed', async () => {
    const contents = [];
    const page = await Harness.sharedPage();
    for (let i = 0; i < 2; i++) {
      const s = page.newRun();
      assert.ok(s.enemies.length >= 8, `${s.enemies.length} enemies`);
      assert.between(s.doors.length, 1, 2, 'doors');
      contents.push(JSON.stringify([s.map.grid, s.enemies.length]));
    }
    assert.ok(contents[0] !== contents[1], 'two starts gave the same floor');
  });

  test('main: Space restarts after death, on a fresh press only, in the same state object', async () => {
    const page = await Harness.sharedPage();
    const s = page.calm();
    page.key('keydown', 'Space');
    s.player.hurt = 0;
    D.damagePlayer(s, 99);
    for (let i = 0; i < 90; i++) {
      page.key('keydown', 'Space', { repeat: true });
      page.frame();
    }
    assert.eq(s.mode, 'dead', 'mode while Space is held');
    page.key('keyup', 'Space');
    page.key('keydown', 'Space');
    page.frame();
    page.key('keyup', 'Space');
    assert.same([s.mode, s.player.hp, s.floor], ['play', 6, 1]);
    assert.eq(page.running.state, s, 'state object');
    page.settle();
    assert.same([page.saved(), page.sound.last('music')], [false, 'floor'], 'save and music');
    const y = s.player.y;
    page.key('keydown', 'KeyW');
    page.frames(10);
    page.key('keyup', 'KeyW');
    assert.ok(s.player.y < y - 5, 'the restarted player does not move');
  });

  test('main: Space goes down the stairs, one floor for each press however long it is held', async () => {
    const page = await Harness.sharedPage();
    const s = page.newRun();
    const onStairs = () => {
      s.enemies = [];
      s.pickups = [];
      s.stairs = { x: s.player.x, y: s.player.y };
    };
    s.player.hp = 3;
    onStairs();
    page.frames(10);
    assert.eq(s.floor, 1, 'floor without Space');
    page.key('keydown', 'Space');
    page.frame();
    assert.same([s.floor, s.player.hp, s.stairs], [2, 5, null], 'pressed: floor, health, stairs');
    page.settle();
    onStairs();
    for (let i = 0; i < 30; i++) {
      page.key('keydown', 'Space', { repeat: true });
      page.frame();
    }
    assert.eq(s.floor, 2, 'floor while Space is held');
    page.key('keyup', 'Space');
    page.key('keydown', 'Space');
    page.frame();
    page.key('keyup', 'Space');
    assert.eq(s.floor, 3, 'floor after a new press');
  });
})();
