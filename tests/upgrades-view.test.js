// How upgrades look: icons, bullets, ailing enemies, arcs, blasts and the HUD.
(function () {
  'use strict';
  const { test, assert, D, arena, miniMap } = Harness;
  let baked = null;
  const sprites = () => baked || (baked = D.bakeSprites());
  const ids = () => D.UPGRADES.map((u) => u.id);

  // ---- pictures ----
  function canvasOf(w, h) {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingEnabled = false;
    return ctx;
  }
  const read = (ctx) => {
    const { width, height } = ctx.canvas;
    return { width, height, px: new Uint32Array(ctx.getImageData(0, 0, width, height).data.buffer) };
  };
  // What differs between two pictures: how many pixels, and the box around them.
  function diff(a, b, inside = () => true) {
    const d = { n: 0, x0: Infinity, y0: Infinity, x1: -1, y1: -1 };
    for (let i = 0; i < a.px.length; i++) {
      if (a.px[i] === b.px[i]) continue;
      const x = i % a.width;
      const y = (i - x) / a.width;
      if (!inside(x, y)) continue;
      d.n++;
      d.x0 = Math.min(d.x0, x);
      d.x1 = Math.max(d.x1, x);
      d.y0 = Math.min(d.y0, y);
      d.y1 = Math.max(d.y1, y);
    }
    return d;
  }
  const overlap = (a, b) => a.n > 0 && b.n > 0 && a.x0 <= b.x1 && b.x0 <= a.x1 && a.y0 <= b.y1 && b.y0 <= a.y1;

  // ---- sprites ----
  test('sprites: a 12x12 icon for every upgrade', () => {
    for (const id of ids()) {
      const rows = D.SPRITES[`up_${id}`];
      assert.ok(rows, `up_${id} is missing`);
      assert.same([rows[0].length, rows.length], [12, 12], `up_${id}`);
      assert.ok(rows.join('').replace(/\./g, '').length >= 20, `up_${id} is nearly empty`);
    }
  });

  test('sprites: no two icons are nearly alike', () => {
    const icons = ids().map((id) => [id, (D.SPRITES[`up_${id}`] || assert.fail(`up_${id} is missing`)).join('')]);
    icons.forEach(([a, p], i) => icons.slice(0, i).forEach(([b, q]) => {
      const n = [...p].filter((c, k) => c !== q[k]).length;
      assert.ok(n >= 15, `${a} and ${b} differ in only ${n} of 144 pixels`);
    }));
  });

  // ---- renderer ----
  // One renderer for a room of 20x12 tiles, as making one is slow. The player is at 72,88.
  let stage = null;
  function paint(change, time = 1) {
    if (!stage) {
      const s = arena(20, 12, 4, 5);
      stage = { s, renderer: D.createRenderer(s, sprites()), ctx: canvasOf(320, 192) };
    }
    const { s, renderer, ctx } = stage;
    Object.assign(s, { time, nextId: 1, bullets: [], effects: [], enemies: [], pickups: [], upgrades: [], volleys: [] });
    if (change) change(s);
    const before = JSON.stringify(s);
    renderer.draw(ctx, s, { x: 0, y: 0 }, 320, 192, { x: 3, y: 3 });
    assert.eq(JSON.stringify(s), before, 'drawing changed the state');
    assert.same([ctx.globalAlpha, ctx.globalCompositeOperation, ctx.imageSmoothingEnabled], [1, 'source-over', false], 'context');
    return read(ctx);
  }

  test('draw: owning upgrades changes nothing in the room by itself', () => {
    assert.eq(diff(paint(), paint((s) => { s.upgrades = ids(); })).n, 0, 'pixels');
  });

  // A bullet flying right at 200,104, as the game makes it.
  const bullet = (upgrades, props) => paint((s) => {
    s.upgrades = upgrades;
    s.bullets = [Object.assign({ x: 200, y: 104, vx: 260, vy: 0, life: 1, damage: 1, radius: 0, flown: 90, crit: false }, props)];
  });
  test('draw: bullets show big, fast, critical, fire, frost and poison', () => {
    const base = paint();
    const looks = {
      plain: bullet([]), big: bullet(['big'], { radius: 3, damage: 1.25 }), fast: bullet(['fast'], { vx: 416, damage: 1.15 }),
      crit: bullet(['crit'], { crit: true, damage: 3 }), fire: bullet(['fire']), frost: bullet(['frost']), poison: bullet(['poison']),
    };
    const names = Object.keys(looks);
    names.forEach((a, i) => names.slice(0, i).forEach((b) => {
      assert.ok(diff(looks[a], looks[b]).n >= 3, `${a} and ${b} look the same`);
    }));
    // Glowing pixels only: the light around a bullet changes the floor too.
    const glow = (img) => img.px.filter((v, i) => v !== base.px[i] && Math.max(v & 255, (v >> 8) & 255) >= 190).length;
    assert.ok(glow(looks.plain) > 0 && glow(looks.big) > glow(looks.plain), `big glows on ${glow(looks.big)} pixels, plain on ${glow(looks.plain)}`);
    const trail = diff(looks.plain, looks.fast, (x) => x < 200);
    assert.ok(trail.n >= 3, 'fast has no longer trail behind it');
  });

  test('draw: burning, frozen and poisoned enemies can be told from others and each other', () => {
    const ail = { none: {}, burn: { burn: 1 }, frost: { frost: 1 }, poison: { poison: 2, poisonStacks: 3 } };
    for (const type of ['slime', 'skeleton', 'bat', 'boss']) {
      let clear = 0;
      for (const time of [1, 1.15, 1.3, 1.45]) {
        const looks = Object.values(ail).map((props) => paint((s) => {
          D.spawnEnemy(s, type, 200, 104, Object.assign({ awake: true }, props));
        }, time));
        let least = Infinity;
        looks.forEach((a, i) => looks.slice(0, i).forEach((b) => { least = Math.min(least, diff(a, b).n); }));
        if (least >= 5) clear++;
      }
      assert.ok(clear >= 3, `${type}: clear at only ${clear} of 4 moments`);
    }
  });

  const effect = (props) => paint((s) => { s.effects = [Object.assign({ angle: 0, age: 0 }, props)]; });
  test('draw: arcs run from end to end', () => {
    const base = paint();
    for (const [x, y, x2, y2] of [[150, 104, 205, 104], [205, 60, 180, 110], [180, 104, 180, 104]]) {
      const arc = effect({ type: 'arc', x, y, x2, y2, life: 0.12, age: 0.02 });
      if (x === x2) continue; // only must not fail
      for (const k of [0.25, 0.5, 0.75]) {
        const [mx, my] = [x + (x2 - x) * k, y + (y2 - y) * k];
        assert.ok(diff(base, arc, (i, j) => Math.hypot(i - mx, j - my) <= 9).n >= 3, `nothing at ${k} of the way`);
      }
    }
  });

  test('draw: blasts show as a ring, at every age', () => {
    const base = paint();
    const blast = (age) => effect({ type: 'blast', x: 200, y: 104, radius: 28, life: 0.25, age });
    for (const age of [0, 0.05, 0.1, 0.15, 0.2, 0.2499, 0.25]) blast(age);
    const pictures = [0.03, 0.12, 0.2].map(blast);
    assert.ok(pictures.every((p) => diff(base, p).n >= 15), 'a blast hardly shows');
    assert.ok(diff(pictures[0], pictures[1]).n > 0, 'a blast does not change');
    const widest = Math.max(...pictures.map((p) => { const d = diff(base, p); return d.x1 - d.x0; }));
    assert.ok(widest >= 28, `only ${widest} px wide`);
  });

  test('draw: a full volley with all 20, many arcs and blasts and unknown ids does not fail', () => {
    paint((s) => {
      s.upgrades = [...ids(), 'nonsense', '__proto__', 'fire'];
      s.pickups = [{ type: 'upgrade', id: 'nonsense', x: 100, y: 60 }, { type: 'upgrade', id: 'fire', x: 60, y: 60 }];
      D.step(s, Harness.input(s, { shots: 3 }), 0);
      for (let i = 0; i < 40; i++) {
        s.effects.push({ type: 'arc', x: 100, y: 90, x2: 100 + i, y2: 60 + i, angle: 0, age: 0.003 * i, life: 0.12 });
        s.effects.push({ type: 'blast', x: 90 + i, y: 90, radius: 28, angle: 0, age: 0.006 * i, life: 0.25 });
      }
    });
  });

  // ---- HUD ----
  const W = 200;
  const H = 120;
  // A mini run's state without enemies; the player at spawn, far from the door.
  const state = (change) => {
    const s = D.createState(miniMap());
    s.time = 5;
    s.doors = s.map.doors.map((d) => Object.assign({}, d, { open: false }));
    if (change) change(s);
    return s;
  };
  function hudDraw(hud, s, w = W, h = H) {
    const ctx = canvasOf(w, h);
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, w, h);
    const before = JSON.stringify(s);
    hud.draw(ctx, s, w, h);
    assert.eq(JSON.stringify(s), before, 'the HUD changed the state');
    assert.same([ctx.globalAlpha, ctx.globalCompositeOperation, ctx.imageSmoothingEnabled], [1, 'source-over', false], 'context');
    return read(ctx);
  }
  const hudOf = (change, w, h) => hudDraw(D.createHud(sprites()), state(change), w, h);
  const awakeBoss = (s) => { D.spawnEnemy(s, 'boss', 500, 100, { awake: true }); };
  const byDoor = (s) => { s.player.x = 394; s.player.y = 112; };
  const offer = (id) => (s) => { s.pickups = [{ type: 'upgrade', id, x: s.player.x - 6, y: s.player.y }]; };
  const both = (...changes) => (s) => changes.forEach((c) => c(s));

  // Is this word somewhere in the picture, in one colour, in the HUD's font?
  function shows(img, word) {
    const w = D.textWidth(word);
    const ctx = canvasOf(w, 5);
    D.drawText(ctx, word, 0, 0, '#ffffff', null);
    const { px } = read(ctx);
    const ink = [];
    const gaps = [];
    px.forEach((v, i) => (v ? ink : gaps).push([i % w, Math.floor(i / w)]));
    for (let y = 0; y + 5 <= img.height; y++) {
      for (let x = 0; x + w <= img.width; x++) {
        const at = ([i, j]) => img.px[(y + j) * img.width + x + i];
        const colour = at(ink[0]);
        if (ink.every((p) => at(p) === colour) && gaps.every((p) => at(p) !== colour)) return true;
      }
    }
    return false;
  }
  const words = (text) => text.split(' ').filter((t) => t.length > 1);
  const edge = (x, y) => x === 0 || y === 0 || x === W - 1 || y === H - 1;

  test('hud: near a dropped upgrade a panel names the upgrade, what it does and the key to press', () => {
    const base = hudOf();
    for (const { id, name, desc } of D.UPGRADES) {
      const img = hudOf(offer(id));
      for (const word of [...words(name), ...words(desc), 'SPACE', 'TAKE']) assert.ok(shows(img, word), `${id}: '${word}' is not shown`);
      assert.eq(diff(base, img, edge).n, 0, `${id}: the panel touches the edge of a 200 px view`);
    }
  });

  test('hud: no panel far away or when dead', () => {
    const base = hudOf();
    assert.ok(diff(base, hudOf(offer('fire'))).n >= 100, 'no panel up close');
    assert.eq(diff(base, hudOf((s) => { s.pickups = [{ type: 'upgrade', id: 'fire', x: s.player.x + 25, y: s.player.y }]; })).n, 0, 'far away');
    const dead = (s) => { s.mode = 'dead'; s.player.hp = 0; s.deadTime = 2; };
    assert.eq(diff(hudOf(dead), hudOf(both(dead, offer('fire')))).n, 0, 'dead');
  });

  test('hud: the panel stays clear of the boss bar and the locked prompt', () => {
    const base = hudOf();
    for (const [name, change] of [['boss bar', awakeBoss], ['locked prompt', byDoor]]) {
      const shown = hudOf(change);
      const taken = diff(base, shown);
      for (const id of ['homing', 'chain', 'last']) {
        const panel = diff(shown, hudOf(both(change, offer(id))));
        assert.ok(panel.n >= 100, `no panel with the ${name}`);
        assert.ok(!overlap(panel, taken), `${id}: the panel covers the ${name}`);
      }
    }
  });

  test('hud: every owned upgrade has its icon, and 20 fit a 200x120 view', () => {
    const all = ids();
    const row = (list) => hudOf((s) => { s.upgrades = list; });
    let last = row([]);
    all.forEach((id, i) => {
      const next = row(all.slice(0, i + 1));
      assert.ok(diff(last, next).n >= 10, `${id} adds nothing`);
      last = next;
    });
    assert.eq(diff(row([]), last, edge).n, 0, 'the icons touch the edge');
    assert.ok(diff(row(['fire']), row(['frost'])).n >= 10, 'different upgrades look the same');
  });

  test('hud: 20 icons cover neither hearts, key, floor nor boss bar', () => {
    const full = (s) => { s.hasKey = true; s.floor = 888; awakeBoss(s); };
    const base = hudOf(full);
    const without = {
      hearts: (s) => { full(s); s.player.hp = 0; },
      key: (s) => { full(s); s.hasKey = false; },
      floor: (s) => { full(s); s.floor = 1; },
      'boss bar': (s) => { full(s); s.enemies = []; },
    };
    const icons = hudOf(both(full, (s) => { s.upgrades = ids(); }));
    for (const [name, change] of Object.entries(without)) {
      const box = diff(base, hudOf(change));
      assert.ok(box.n > 0, `${name} not found`);
      const n = diff(base, icons, (x, y) => x >= box.x0 && x <= box.x1 && y >= box.y0 && y <= box.y1).n;
      assert.eq(n, 0, `${name}: pixels covered`);
    }
  });

  test('hud: GOT and the name appear for a while after taking one', () => {
    for (const { id, name } of D.UPGRADES) assert.ok(D.textWidth(`GOT ${name}`) <= 196, `${id}: too wide`);
    for (const [before, id, name] of [[[], 'double', 'DOUBLE SHOT'], [['fire', 'boom'], 'chain', 'CHAIN LIGHTNING']]) {
      const hud = D.createHud(sprites());
      const s = state((q) => { q.upgrades = before.slice(); });
      hudDraw(hud, s);
      s.time += 1 / 60;
      assert.ok(!shows(hudDraw(hud, s), 'GOT'), 'a message before taking one');
      s.upgrades.push(id);
      s.time += 1 / 60;
      hudDraw(hud, s);
      s.time += 0.3;
      const img = hudDraw(hud, s);
      for (const word of ['GOT', ...words(name)]) assert.ok(shows(img, word), `'${word}' is not shown`);
      for (let i = 0; i < 60; i++) { s.time += 0.1; hudDraw(hud, s, 60, 30); }
      assert.ok(!shows(hudDraw(hud, s), 'GOT'), 'the message never ends');
      s.upgrades = []; // a restart
      hudDraw(hud, s);
    }
  });

  test('hud: unknown and repeated upgrades and any view size do not fail', () => {
    for (const [w, h] of [[1, 1], [60, 30], [200, 120], [427, 240], [1200, 700]]) {
      hudOf(both(byDoor, awakeBoss, offer('sniper'), (s) => { s.upgrades = [...ids(), 'nonsense', '__proto__', 'fire', '']; }), w, h);
      hudOf((s) => { s.mode = 'dead'; s.player.hp = 0; s.upgrades = ids(); }, w, h);
    }
  });
})();
