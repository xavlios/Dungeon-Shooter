// Upgrades that drop from enemies, and how they, the kings, hazards and sealed doors look, HUD included.
(function () {
  'use strict';
  const { test, assert, D, input, start, ofType, carve, arena, miniMap, room, go, goSafe, dist, flood, reaches,
    withoutMathRandom, assertEnemiesClear } = Harness;
  const DT = 1 / 60;
  const IDS = ['double', 'spread', 'rear', 'side', 'burst', 'big', 'fast', 'pierce', 'bounce', 'homing', 'heavy', 'crit',
    'close', 'sniper', 'last', 'fire', 'frost', 'poison', 'chain', 'boom'];
  const KINGS = ['skeleton', 'archer', 'caller', 'storm', 'inferno', 'emperor'];
  const open = () => arena(41, 41, 20, 20); // player at 328,328
  const lying = (id, x, y) => ({ type: 'upgrade', id, x, y });
  const press = (s, over) => D.step(s, input(s, Object.assign({ action: true }, over)), 0);
  const ups = (s) => s.pickups.filter((p) => p.type === 'upgrade');
  const carriers = (s) => s.enemies.filter((e) => e.upgrade);
  // Presses Space on stairs that lie under the player.
  const down = (s) => {
    s.stairs = { x: s.player.x, y: s.player.y };
    press(s);
  };
  let shared = null;
  const dungeon = () => shared || (shared = D.createMap());

  // ---- who carries them ----
  test('drops: the pedestals are gone', () => {
    const s = D.createRun({ seed: 1 });
    assert.eq(s.pedestals, undefined, 'state.pedestals');
    assert.eq(window.DS.nearPedestal, undefined, 'DS.nearPedestal');
    assert.eq(D.CFG.pedestalReach, undefined, 'CFG.pedestalReach');
    assert.eq(D.CFG.upgradeReach, 20, 'CFG.upgradeReach');
    assert.same(Object.keys(D.SPRITES).filter((n) => n.startsWith('pedestal')), [], 'sprites');
  });

  test('drops: an enemy carries nothing unless told to', () => {
    const s = open();
    for (const type of ['slime', 'skeleton', 'bat', 'boss']) assert.eq(D.spawnEnemy(s, type, 100, 100).upgrade, null, type);
    assert.eq(D.spawnEnemy(s, 'slime', 100, 100, { upgrade: 'fire' }).upgrade, 'fire');
  });

  let runs = null;
  const allRuns = () => runs || (runs = Array.from({ length: 200 }, (_, seed) => D.createRun({ seed, map: dungeon() })));
  test('carriers: 3 ordinary enemies with 3 different upgrades, never the one with the key', () => {
    allRuns().forEach((s, seed) => {
      const all = carriers(s);
      assert.eq(all.length, 3, `seed ${seed}: carriers`);
      assert.eq(new Set(all.map((e) => e.upgrade)).size, 3, `seed ${seed}: different upgrades`);
      for (const e of all) {
        assert.ok(IDS.includes(e.upgrade) && e.type !== 'boss' && !e.hasKey, `seed ${seed}: a ${e.type} with ${e.upgrade}, key ${e.hasKey}`);
      }
      assert.ok(s.enemies.every((e) => all.includes(e) || e.upgrade === null), `seed ${seed}: others have null`);
      assert.eq(s.enemies.filter((e) => e.hasKey).length, 1, `seed ${seed}: keys`);
      assert.same([s.upgrades, s.pickups], [[], []], `seed ${seed}: owned and lying about`);
    });
  });

  test('carriers: every upgrade and room comes up about equally often', () => {
    const ids = {};
    const rooms = {};
    const types = new Set();
    for (const e of allRuns().flatMap(carriers)) {
      ids[e.upgrade] = (ids[e.upgrade] || 0) + 1;
      rooms[e.room] = (rooms[e.room] || 0) + 1;
      types.add(e.type);
    }
    for (const id of IDS) assert.between(ids[id] || 0, 9, 60, `${id} in 200 runs`); // 30 expected
    assert.eq(Object.keys(rooms).length, 7, 'rooms');
    for (const [name, n] of Object.entries(rooms)) assert.between(n, 45, 130, `${name} in 200 runs`); // 86 expected
    assert.eq(types.size, 3, 'types');
  });

  test('carriers: come from the run\'s generator alone', () => {
    const of = (seed) => withoutMathRandom(() => D.createRun({ seed, map: dungeon() }).enemies.map((e) => e.upgrade).join());
    assert.eq(of(7), of(7), 'the same seed');
    assert.ok(new Set([1, 2, 3, 4, 5].map(of)).size > 1, 'different seeds');
  });

  test('carriers: with few enemies as many as fit beside the key', () => {
    const counts = new Set();
    for (let seed = 0; seed < 40; seed++) {
      const s = D.createRun({ seed, map: miniMap() });
      const den = s.enemies.filter((e) => e.type !== 'boss');
      counts.add(den.length);
      assert.eq(carriers(s).length, Math.min(3, den.length - 1), `${den.length} enemies`);
      assert.eq(den.filter((e) => e.hasKey && !e.upgrade).length, 1, 'key');
    }
    assert.ok(counts.has(1) && counts.has(5), 'the test needs more seeds');
  });

  test('carriers: 3 a floor until 20 are owned, never one twice', () => {
    const s = D.createRun({ seed: 11, map: dungeon() });
    for (const n of [3, 3, 3, 3, 3, 3, 2, 0]) {
      const { floor } = s;
      const all = carriers(s);
      assert.eq(all.length, n, `carriers on floor ${floor}`);
      assert.ok(all.every((e) => !s.upgrades.includes(e.upgrade)), `floor ${floor} offers an owned one`);
      const before = s.upgrades.slice();
      s.enemies = all;
      for (const e of all) D.damageEnemy(s, e, 1e9);
      assert.same(ups(s).map((p) => p.id), all.map((e) => e.upgrade), `floor ${floor}: drops`);
      for (const p of ups(s)) {
        Object.assign(s.player, { x: p.x, y: p.y });
        press(s);
      }
      assert.same(s.upgrades, [...before, ...all.map((e) => e.upgrade)], `upgrades after floor ${floor}`);
      down(s);
      assert.eq(s.floor, floor + 1, 'floor');
    }
    assert.same(s.upgrades.slice().sort(), IDS.slice().sort(), 'all of them');
  });

  test('carriers: junk and repeats among the owned do not count, and those left behind may return', () => {
    const s = D.createRun({ seed: 3, map: dungeon() });
    s.upgrades = [...IDS.slice(0, 18), 'double', 'double', 'nonsense', '__proto__'];
    down(s);
    assert.same(carriers(s).map((e) => e.upgrade).sort(), ['boom', 'chain'], 'what is left');
    let returned = 0;
    for (let seed = 0; seed < 30; seed++) {
      const q = D.createRun({ seed, map: dungeon() });
      const ids = carriers(q).map((e) => e.upgrade);
      q.pickups = [lying(ids[0], 400, 600)];
      down(q);
      assert.same(q.pickups, [], 'lying about on the next floor');
      if (carriers(q).some((e) => ids.includes(e.upgrade))) returned++;
    }
    assert.between(returned, 3, 25, 'floors out of 30 that offer one again'); // 12 expected
  });

  // ---- dropping ----
  test('dropping: a carrier leaves its upgrade where it died, and nothing else, once', () => {
    const s = open();
    for (let i = 0; i < 90; i++) {
      s.pickups = [];
      const id = IDS[i % 20];
      const e = D.spawnEnemy(s, ['slime', 'skeleton', 'bat'][i % 3], 100 + i * 5, 203, { upgrade: id });
      D.damageEnemy(s, e, 99);
      D.damageEnemy(s, e, 99);
      assert.eq(s.pickups.length, 1, `${e.type}: drops`);
      const [p] = s.pickups;
      assert.same([p.type, p.id, p.x, p.y], ['upgrade', id, e.x, e.y], e.type);
    }
    D.damageEnemy(s, D.spawnEnemy(s, 'boss', 300, 300), 1e9);
    assert.eq(ups(s).length, 1, 'after a boss');
  });

  test('dropping: every carrier of many floors leaves it within reach', () => {
    for (let seed = 0; seed < 60; seed++) {
      const s = D.createRun({ seed, map: dungeon() });
      const field = flood(s, s.player);
      for (const e of [...carriers(s), s.enemies.find((q) => q.hasKey)]) D.damageEnemy(s, e, 1e9);
      assert.eq(s.pickups.length, 4, `seed ${seed}: drops`);
      for (const p of s.pickups) assert.ok(reaches(s, field, p), `seed ${seed}: ${p.id || p.type} at ${p.x},${p.y} is out of reach`);
    }
  });

  test('dropping: over water, by any effect, it lands once on ground that can be reached', () => {
    for (const how of ['fire', 'poison', 'chain', 'boom']) {
      const marks = { '2,4': 'S' };
      for (let y = 1; y < 8; y++) for (let x = 8; x < 13; x++) marks[`${x},${y}`] = '~';
      const s = start(carve(20, 9, [[1, 1, 18, 7]], marks));
      s.upgrades = [how];
      const ail = how === 'fire' || how === 'poison';
      D.spawnEnemy(s, 'bat', 168, ail ? 72 : 88, { hp: ail ? 1.05 : 0.3, maxHp: 2, upgrade: 'rear', room: 'a', speed: 0 });
      if (!ail) D.spawnEnemy(s, 'bat', 168, 72, { hp: 50, maxHp: 50, room: 'b', speed: 0 });
      D.step(s, input(s, { shots: 1 }), 0);
      go(s, 2);
      assert.same(s.pickups.map((p) => [p.type, p.id]), [['upgrade', 'rear']], how);
      assert.ok(reaches(s, flood(s, s.player), s.pickups[0]), `${how}: out of reach`);
    }
  });

  // Closest pair in which at least one is a key or an upgrade.
  function closest(s) {
    let best = Infinity;
    s.pickups.forEach((a, i) => s.pickups.slice(0, i).forEach((b) => {
      if (a.type !== 'heart' || b.type !== 'heart') best = Math.min(best, dist(a, b));
    }));
    return best;
  }
  test('dropping: nothing lands within 14 px of a key or upgrade that lies there already', () => {
    for (const [x, y] of [[200, 200], [22, 22], [328, 328]]) {
      const s = open();
      for (const props of [{ upgrade: 'fire' }, { hasKey: true }, { upgrade: 'frost' }, { upgrade: 'boom' }]) {
        D.damageEnemy(s, D.spawnEnemy(s, 'slime', x, y, props), 99);
      }
      assert.eq(s.pickups.length, 4, 'drops');
      for (let i = 0; i < 60; i++) D.damageEnemy(s, D.spawnEnemy(s, 'bat', x + i % 5, y, {}), 99);
      assert.ok(s.pickups.length > 4, 'no hearts to test with');
      assert.ok(closest(s) >= 14 - 1e-6, `at ${x},${y}: ${closest(s)} px apart`);
      for (const p of s.pickups) {
        assert.ok(dist(p, { x, y }) < 70, `at ${x},${y}: a ${p.type} landed ${dist(p, { x, y })} px away`);
        assert.ok(reaches(s, flood(s, s.player), p), `at ${x},${y}: a ${p.type} is out of reach`);
      }
    }
  });

  test('dropping: where there is no room for more, it still lands within reach', () => {
    const s = start(carve(4, 3, [[1, 1, 2, 1]], { '1,1': 'S' }));
    for (const id of IDS.slice(0, 5)) D.damageEnemy(s, D.spawnEnemy(s, 'bat', 40, 24, { upgrade: id }), 99);
    assert.same(ups(s).map((p) => p.id), IDS.slice(0, 5));
    for (const p of ups(s)) assert.ok(reaches(s, flood(s, s.player), p), `${p.id} is out of reach`);
  });

  // ---- taking ----
  test('taking: Space within 20 px, once; touching does nothing', () => {
    const s = open();
    s.player.hp = 3;
    s.pickups = [lying('fire', 328 + 20.1, 328)];
    press(s);
    assert.same([s.upgrades, D.nearUpgrade(s)], [[], null], 'at 20.1 px');
    s.pickups[0].x = 328 + 19.9;
    assert.eq(D.nearUpgrade(s), s.pickups[0], 'nearUpgrade');
    go(s, 0.5);
    s.player.x = s.pickups[0].x;
    go(s, 0.5, { shots: 1 });
    assert.same([s.upgrades, s.pickups.length, s.player.hp, s.hasKey], [[], 1, 3, false], 'without Space');
    press(s);
    assert.same([s.upgrades, s.pickups, D.nearUpgrade(s)], [['fire'], [], null], 'with Space');
    press(s);
    assert.same(s.upgrades, ['fire'], 'Space again');
  });

  test('taking: one press takes the nearest one only, whatever else lies there', () => {
    const s = open();
    s.pickups = [lying('fire', 328, 328 + 17), lying('frost', 328 - 15, 328), { type: 'heart', x: 328, y: 332 }];
    assert.eq(D.nearUpgrade(s).id, 'frost', 'nearUpgrade');
    press(s);
    go(s, 0.2);
    assert.same([s.upgrades, s.pickups.map((p) => p.id || p.type)], [['frost'], ['fire', 'heart']], 'first press');
    press(s);
    assert.same([s.upgrades, s.pickups.map((p) => p.type)], [['frost', 'fire'], ['heart']], 'second press');
    press(s);
    assert.same([D.nearUpgrade(s), s.upgrades.length, s.pickups.length], [null, 2, 1], 'only a heart');
  });

  test('taking: works through the real input, and the next shot has the upgrade', () => {
    const s = open();
    s.pickups = [lying('rear', 328, 335), lying('side', 328, 314)];
    const keys = D.createInput();
    const step = () => D.step(s, Object.assign(keys.take({ x: 0, y: 0 }), { aimX: 900, aimY: 328 }), DT);
    for (let i = 0; i < 20; i++) { keys.keyDown('Space'); step(); } // held down
    assert.same(s.upgrades, ['rear'], 'held Space');
    keys.mouseDown(0);
    step();
    assert.eq(s.bullets.length, 2, 'bullets');
  });

  test('taking: the dead take nothing', () => {
    const s = open();
    s.pickups = [lying('fire', 330, 328)];
    D.damagePlayer(s, 99);
    assert.eq(D.nearUpgrade(s), null, 'nearUpgrade');
    press(s);
    assert.same([s.upgrades, s.pickups.length], [[], 1]);
  });

  test('a dropped upgrade blocks neither player, enemies nor bullets', () => {
    const s = open();
    s.pickups = [lying('fire', 368, 328), lying('frost', 288, 328)];
    const e = D.spawnEnemy(s, 'slime', 228, 328, { awake: true });
    D.step(s, input(s, { shots: 1 }), 0);
    const [b] = s.bullets;
    goSafe(s, 1, { right: true });
    assert.near(s.player.x, 408, 1e-6, 'player');
    assert.near(b.x, 339 + 260, 1e-6, 'bullet');
    goSafe(s, 2);
    assert.ok(e.x > 292, `slime only came to ${e.x}`);
    assertEnemiesClear(s);
    assert.eq(s.pickups.length, 2, 'still there');
  });

  // ---- pictures ----
  let baked = null;
  const sprites = () => baked || (baked = D.bakeSprites());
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
  const around = (at, r) => (x, y) => Math.abs(x - at.x) <= r && Math.abs(y - at.y) <= r;
  const overlap = (a, b) => a.n > 0 && b.n > 0 && a.x0 <= b.x1 && b.x0 <= a.x1 && a.y0 <= b.y1 && b.y0 <= a.y1;

  // Draws a state and checks that this changes neither it nor the context.
  function draw(renderer, ctx, s) {
    const before = JSON.stringify(s);
    renderer.draw(ctx, s, { x: 0, y: 0 }, ctx.canvas.width, ctx.canvas.height, { x: 3, y: 3 });
    assert.eq(JSON.stringify(s), before, 'drawing changed the state');
    assert.same([ctx.globalAlpha, ctx.globalCompositeOperation, ctx.imageSmoothingEnabled], [1, 'source-over', false], 'context');
    return read(ctx);
  }
  // One renderer for a room of 20x12 tiles with a torch top left, as making one is slow. The player is at 72,168.
  let stage = null;
  function paint(change, time = 1) {
    if (!stage) {
      const rows = room(20, 12, 4, 10);
      rows[0] = `##T${rows[0].slice(3)}`;
      const s = start(rows);
      stage = { s, renderer: D.createRenderer(s, sprites()), ctx: canvasOf(320, 192) };
    }
    const { s, renderer, ctx } = stage;
    Object.assign(s, { time, nextId: 1, bullets: [], effects: [], enemies: [], enemyBullets: [], pickups: [], hazards: [], doors: [], upgrades: [] });
    draw(renderer, ctx, s); // whatever the renderer remembers of the last picture ends here
    s.time = time += 5;
    if (change) change(s);
    return draw(renderer, ctx, s);
  }
  const HERE = { x: 200, y: 104 };
  const king = (id, props) => paint((s) => {
    D.spawnEnemy(s, 'boss', 200, 104, Object.assign({ awake: true, king: id, angle: Math.PI / 2 }, id === 'emperor' && { moves: ['volley', 'slam', 'wave', 'blink'] }, props));
  });

  test('draw: a dropped upgrade shows its icon, floats, and is bigger than a heart', () => {
    const at = (item, time) => paint((s) => { s.pickups = [Object.assign({ x: 200, y: 104 }, item)]; }, time);
    const base = paint();
    // Pixels that change a lot: the glow on the floor around it does not count.
    const size = (img) => {
      let n = 0;
      base.px.forEach((v, i) => {
        if ([0, 8, 16].some((bits) => Math.abs(((v >> bits) & 255) - ((img.px[i] >> bits) & 255)) >= 40)) n++;
      });
      return n;
    };
    const heart = size(at({ type: 'heart' }));
    const looks = IDS.map((id) => at({ type: 'upgrade', id }));
    looks.forEach((p, i) => {
      const n = size(p);
      assert.ok(n >= 60 && n > heart, `${IDS[i]} covers ${n} pixels, a heart ${heart}`);
      if (i) assert.ok(diff(looks[i - 1], p).n >= 10, `${IDS[i - 1]} and ${IDS[i]} look the same`);
    });
    const moves = [0.2, 0.4, 0.6, 0.8, 1, 1.2, 1.4].some((t) => (
      diff(at({ type: 'upgrade', id: 'fire' }, t), at({ type: 'upgrade', id: 'fire' }, 0)).n > diff(paint(null, t), paint(null, 0)).n));
    assert.ok(moves, 'it never moves');
  });

  test('draw: marks of strikes and slams are plain on dark and lit floors, and fill up', () => {
    const base = paint();
    for (const [type, radius, delay, wide] of [['strike', 14, 0.8, 20], ['slam', 34, 0.7, 48]]) {
      for (const at of [{ x: 48, y: 56 }, { x: 260, y: 130 }]) {
        const mark = (share) => paint((s) => { s.hazards = [{ type, x: at.x, y: at.y, radius, age: delay * share, delay }]; });
        for (const share of [0, 0.5, 0.999, 1, 1.2]) mark(share);
        const [early, late] = [0.15, 0.9].map(mark);
        const where = `${type} at ${at.x},${at.y}`;
        const shown = diff(base, late);
        assert.ok(diff(base, early).n >= 25 && shown.n >= 40, `${where}: ${diff(base, early).n} and ${shown.n} pixels`);
        assert.ok(shown.x1 - shown.x0 >= wide, `${where}: only ${shown.x1 - shown.x0} px wide`);
        assert.ok(diff(early, late).n >= 15, `${where}: does not fill up`);
      }
    }
  });

  test('draw: the kings differ in outline and colour, from every side', () => {
    const base = paint();
    for (const angle of [Math.PI / 2, -Math.PI / 2, 0]) {
      const looks = KINGS.map((id) => king(id, { angle }));
      const masks = looks.map((p) => p.px.map((v, i) => (v === base.px[i] ? 0 : 1)));
      looks.forEach((a, i) => looks.slice(0, i).forEach((b, j) => {
        const names = `${KINGS[i]} and ${KINGS[j]} at angle ${angle.toFixed(1)}`;
        assert.ok(diff(a, b, around(HERE, 40)).n >= 60, `${names}: nearly the same`);
        const outline = masks[i].filter((v, k) => v !== masks[j][k]).length;
        assert.ok(outline >= 12, `${names}: outlines differ in ${outline} pixels`);
      }));
    }
  });

  test('draw: every king is drawn asleep, walking, hit, dying and in every mode', () => {
    const base = paint();
    for (const id of KINGS) {
      for (const props of [{ awake: false }, { moving: true, walkTime: 0.4 }, { hurt: 0.1 }, { hp: 1 }, { burn: 1, frost: 1, poison: 1, poisonStacks: 2 },
        { mode: 'windup', modeTime: 0.3 }, { mode: 'cast', move: 'ring', modeTime: 0.3 }, { mode: 'charge', modeTime: 0.3 }]) {
        assert.ok(diff(base, king(id, props), around(HERE, 40)).n >= 200, `${id} with ${JSON.stringify(props)}`);
      }
    }
  });

  test('draw: every move of every king has a tell that can be seen', () => {
    const TELL = { volley: 0.5, dash: 0.3, summon: 0.8, spiral: 0.5, strikes: 0.4, blink: 0.4, slam: 0.5, wave: 0.6, charge: 0.6, ring: 0.5 };
    const own = { skeleton: ['charge', 'ring'], archer: ['volley', 'dash'], caller: ['summon', 'spiral'], storm: ['strikes', 'blink'], inferno: ['slam', 'wave'], emperor: Object.keys(TELL) };
    for (const id of KINGS) {
      const walk = king(id, { mode: 'walk' });
      for (const move of own[id]) {
        const mode = { charge: 'windup', ring: 'cast' }[move] || 'tell';
        const props = id === 'emperor' ? { moves: [move, ...own.emperor.filter((m) => m !== move).slice(0, 3)] } : {};
        const seen = [0.3, 0.6, 0.9].map((share) => diff(walk, king(id, Object.assign({ mode, move, modeTime: TELL[move] * share }, props))).n);
        assert.ok(seen.filter((n) => n >= 20).length >= 2, `${id}, ${move}: ${seen} pixels differ from walking`);
      }
    }
  });

  // A fight that is really played, with its own renderer, in a room of 30x20 tiles. The player is at 300,250.
  function scene(props) {
    const s = arena(30, 20, 5, 5);
    Object.assign(s.player, { x: 300, y: 250 });
    const boss = D.spawnEnemy(s, 'boss', 80, 80, Object.assign({ awake: true }, props));
    const [renderer, plain] = [0, 1].map(() => D.createRenderer(s, sprites()));
    const [ctx, other] = [0, 1].map(() => canvasOf(480, 320));
    return {
      s,
      boss,
      next() {
        goSafe(s, DT);
        return draw(renderer, ctx, s);
      },
      // The same moment without these.
      without: (over) => draw(plain, other, Object.assign({}, s, over)),
    };
  }
  test('draw: a leaping boss rises from the ground and comes down', () => {
    const { s, boss, next, without } = scene({ king: 'inferno', move: 'slam', mode: 'tell', x: 80, y: 250 });
    const tops = [];
    for (let i = 0; i < 90 && boss.mode !== 'walk'; i++) {
      const img = next();
      if (boss.mode !== 'act' && i !== 3) continue;
      if (boss.mode === 'act' && Math.abs(boss.modeTime - 0.35) > 0.009) continue;
      const box = diff(without({ enemies: [], effects: [], enemyBullets: [] }), img, (x) => Math.abs(x - boss.x) < 30);
      tops.push(box.y0 - boss.y);
    }
    assert.ok(tops.length >= 2, `${tops.length} pictures`);
    assert.ok(tops[1] <= tops[0] - 8, `the top is at ${tops[0]} on the ground and at ${tops[1]} in the air`);
    assert.ok(s.time > 1, 'too short');
  });

  test('draw: a blink leaves smoke behind', () => {
    const { boss, next, without } = scene({ king: 'storm', move: 'blink', mode: 'tell' });
    let img = null;
    for (let i = 0; i < 60 && dist(boss, { x: 80, y: 80 }) < 1; i++) img = next();
    assert.ok(dist(boss, { x: 80, y: 80 }) > 60, 'it did not blink');
    let most = 0;
    for (let i = 0; i < 6; i++) {
      most = Math.max(most, diff(without({ effects: [], enemies: [], enemyBullets: [] }), img, around({ x: 80, y: 76 }, 20)).n);
      img = next();
    }
    assert.ok(most >= 10, `${most} pixels of smoke`);
  });

  test('draw: a strike or slam that hits shows a bolt or shock ring, for a moment', () => {
    for (const [type, radius, delay] of [['strike', 14, 0.8], ['slam', 34, 0.7]]) {
      const { s, next, without } = scene({ awake: false, room: 'elsewhere' });
      s.hazards = [{ type, x: 200, y: 160, radius, age: delay - 0.1, delay }];
      let img = next();
      while (s.hazards.length && s.time < 1) img = next();
      assert.eq(s.hazards.length, 0, `${type} never hits`);
      const left = () => diff(without({ effects: [], hazards: [] }), img, around({ x: 200, y: 160 }, 40)).n;
      let most = 0;
      for (let i = 0; i < 6; i++) { most = Math.max(most, left()); img = next(); }
      assert.ok(most >= 10, `${type}: ${most} pixels`);
      for (let i = 0; i < 90; i++) goSafe(s, DT);
      next();
      img = next();
      assert.eq(left(), 0, `${type}: still there after 1.5 s`);
    }
  });

  test('draw: a sealed door looks different from a locked one, both ways round', () => {
    for (const door of [{ x: 10, y: 5, w: 1, h: 2 }, { x: 10, y: 5, w: 2, h: 1 }]) {
      const picture = (state) => paint((s) => { s.doors = [Object.assign({}, door, state)]; });
      const [locked, sealed, open] = [{ open: false, sealed: false }, { open: false, sealed: true }, { open: true, sealed: false }].map(picture);
      for (let i = 0; i < 2; i++) {
        const x0 = (door.x + (door.w > 1 ? i : 0)) * 16;
        const y0 = (door.y + (door.h > 1 ? i : 0)) * 16;
        const tile = (x, y) => x >= x0 && x < x0 + 16 && y >= y0 && y < y0 + 16;
        assert.ok(diff(locked, sealed, tile).n >= 25, `door ${door.w}x${door.h} tile ${i}: like a locked one`);
        assert.ok(diff(open, sealed, tile).n >= 25, `door ${door.w}x${door.h} tile ${i}: like an open one`);
      }
      assert.eq(diff(open, paint()).n, 0, 'an open door shows');
    }
  });

  test('draw: a crowded fight with unknown names does not fail', () => {
    paint((s) => {
      s.pickups = [lying('nonsense', 100, 60), lying('__proto__', 60, 60), lying('fire', 80, 60), { type: 'key', x: 90, y: 90 }];
      s.doors = [{ x: 10, y: 5, w: 1, h: 2, open: false, sealed: true }];
      s.hazards = [0, 0.4, 0.8].flatMap((age) => [{ type: 'strike', x: 60, y: 60, radius: 14, age, delay: 0.8 }, { type: 'slam', x: 300, y: 10, radius: 34, age, delay: 0.7 }]);
      KINGS.forEach((id, i) => D.spawnEnemy(s, 'boss', 60 + i * 30, 100, { king: id, awake: true, moves: ['ring', 'charge', 'slam', 'wave'] }));
      D.spawnEnemy(s, 'skeleton', 200, 60, { awake: true, summoned: true });
    });
  });

  // ---- HUD ----
  const W = 200;
  const H = 120;
  const state = (change) => {
    const s = D.createState(miniMap());
    s.time = 5;
    s.doors = s.map.doors.map((d) => Object.assign({}, d, { open: false, sealed: false }));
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
  const both = (...changes) => (s) => changes.forEach((c) => c(s));
  const bossIs = (id) => (s) => { D.spawnEnemy(s, 'boss', 500, 100, { awake: true, king: id, moves: ['ring', 'slam', 'wave', 'dash'] }); };
  const sealedDoor = (s) => {
    s.doors[0].sealed = true;
    Object.assign(s.player, { x: 426, y: 112 });
  };

  // Is this word somewhere in the picture, in one colour, in the HUD's font?
  function shows(img, word) {
    const w = D.textWidth(word);
    const ctx = canvasOf(w, 5);
    D.drawText(ctx, word, 0, 0, '#ffffff', null);
    const ink = [];
    const gaps = [];
    read(ctx).px.forEach((v, i) => (v ? ink : gaps).push([i % w, Math.floor(i / w)]));
    for (let y = 0; y + 5 <= img.height; y++) {
      for (let x = 0; x + w <= img.width; x++) {
        const at = ([i, j]) => img.px[(y + j) * img.width + x + i];
        const colour = at(ink[0]);
        if (ink.every((p) => at(p) === colour) && gaps.every((p) => at(p) !== colour)) return true;
      }
    }
    return false;
  }

  test('hud: the boss bar shows the name of the king', () => {
    const names = D.KINGS.map((k) => k.name.split(' '));
    KINGS.forEach((id, i) => {
      const img = hudOf(bossIs(id));
      for (const word of names[i]) assert.ok(shows(img, word), `${id}: '${word}' is not shown`);
      const wrong = id === 'skeleton' ? 'EMPEROR' : 'SKELETON';
      assert.ok(!shows(img, wrong), `${id}: '${wrong}' is shown`);
    });
  });

  test('hud: the panel of a dropped upgrade stays clear of the boss bar and the sealed prompt', () => {
    const base = hudOf();
    const change = both(sealedDoor, bossIs('emperor'));
    const shown = hudOf(change);
    for (const id of ['homing', 'chain']) {
      const panel = diff(shown, hudOf(both(change, (s) => { s.pickups = [lying(id, 430, 112)]; })));
      assert.ok(panel.n >= 100, 'no panel');
      const covered = diff(base, shown, (x, y) => y > H / 3); // hearts and floor number aside
      assert.ok(!overlap(panel, covered), `${id}: the panel covers the bar or the prompt`);
    }
  });

  test('hud: near a sealed door it says so, with or without a key, and never asks for the key', () => {
    assert.between(D.textWidth('SEALED - DEFEAT THE BOSS'), 8, 196, 'width of the prompt');
    const far = (s) => { sealedDoor(s); s.player.x = 520; };
    for (const key of [false, true]) {
      const holding = (s) => { s.hasKey = key; };
      const img = hudOf(both(holding, sealedDoor));
      for (const word of ['SEALED', 'DEFEAT', 'BOSS']) assert.ok(shows(img, word), `key ${key}: '${word}' is not shown`);
      for (const word of ['LOCKED', 'FIND']) assert.ok(!shows(img, word), `key ${key}: '${word}' is shown`);
      assert.eq(diff(hudOf(holding), img, (x) => x === 0 || x === W - 1).n, 0, 'the prompt touches the edge of a 200 px view');
      assert.ok(!shows(hudOf(both(holding, far)), 'SEALED'), 'the prompt shows far from the door');
    }
    const locked = hudOf((s) => { Object.assign(s.player, { x: 394, y: 112 }); });
    assert.same([shows(locked, 'LOCKED'), shows(locked, 'SEALED')], [true, false], 'a locked door');
  });

  test('hud: the king\'s name appears large for about 2 s when the room seals', () => {
    const picture = (id, after) => {
      const s = state((q) => {
        q.doors[0].open = true;
        D.spawnEnemy(q, 'boss', 560, 104, { king: id, awake: true, moves: ['ring', 'slam', 'wave', 'dash'] });
        Object.assign(q.player, { x: 408, y: 112 });
      });
      const hud = D.createHud(sprites());
      hudDraw(hud, s, 427, 240);
      goSafe(s, DT);
      hudDraw(hud, s, 427, 240);
      s.player.x = 520;
      goSafe(s, DT);
      assert.eq(s.doors[0].sealed, true, 'the room did not seal');
      s.enemies.forEach((e) => { e.hurt = 0; });
      hudDraw(hud, s, 427, 240);
      let img = null;
      for (let t = 0; t < after - 1e-9; t += 0.1) { s.time += 0.1; img = hudDraw(hud, s, 427, 240); }
      return img;
    };
    const gone = picture('storm', 4);
    const name = diff(gone, picture('storm', 1));
    assert.ok(name.n >= 100, `only ${name.n} pixels`);
    assert.ok(name.y1 - name.y0 >= 8 && name.x1 - name.x0 >= 60, `only ${name.x1 - name.x0}x${name.y1 - name.y0} px`);
    assert.ok(name.x0 > 0 && name.x1 < 426, 'it touches the edge');
    assert.eq(diff(gone, picture('storm', 5)).n, 0, 'still changing after 4 s');
    assert.ok(diff(picture('inferno', 1), picture('storm', 1), (x, y) => y >= name.y0 && y <= name.y1).n >= 40, 'two kings have the same name');
  });

  const stairsAt = (d) => (s) => { s.stairs = { x: s.player.x + d, y: s.player.y }; };
  test('hud: near the stairs a prompt says to press Space, and only there', () => {
    const base = hudOf();
    for (const d of [0, 20]) {
      const img = hudOf(stairsAt(d));
      for (const word of ['SPACE', '-', 'GO', 'DOWN']) assert.ok(shows(img, word), `${d} px away: '${word}' is not shown`);
    }
    assert.eq(diff(base, hudOf(stairsAt(20.5))).n, 0, 'pixels that change 20.5 px away');
  });

  test('hud: the stairs prompt is hidden by an upgrade panel and by death', () => {
    assert.ok(shows(hudOf(stairsAt(5)), 'DOWN'), 'no prompt to hide');
    const offer = (s) => { s.pickups = [lying('fire', s.player.x - 18, s.player.y)]; };
    const dead = (s) => Object.assign(s, { mode: 'dead', deadTime: 2, player: Object.assign(s.player, { hp: 0 }) });
    for (const [name, change] of [['panel', offer], ['death', dead]]) {
      assert.eq(diff(hudOf(change), hudOf(both(change, stairsAt(5)))).n, 0, `${name}: pixels that the stairs change`);
    }
  });

  test('hud: the stairs prompt fits a 200 px view, clear of hearts, key, floor, icons and boss bar', () => {
    const full = (s) => { s.hasKey = true; s.floor = 888; s.upgrades = IDS.slice(); bossIs('emperor')(s); };
    const without = {
      hearts: (s) => { s.player.hp = 0; },
      key: (s) => { s.hasKey = false; },
      floor: (s) => { s.floor = 1; },
      icons: (s) => { s.upgrades = []; },
      'boss bar': (s) => { s.enemies = []; },
    };
    for (const [w, h] of [[200, 120], [427, 240]]) {
      const base = hudOf(full, w, h);
      const prompt = diff(base, hudOf(both(full, stairsAt(5)), w, h));
      assert.ok(prompt.n >= 100, `${w}x${h}: no prompt`);
      assert.ok(prompt.x0 > 0 && prompt.x1 < w - 1 && prompt.y1 < h - 1, `${w}x${h}: it touches the edge`);
      for (const [name, change] of Object.entries(without)) {
        const thing = diff(base, hudOf(both(full, change), w, h));
        assert.ok(thing.n > 0, `${name} not found`);
        assert.ok(!overlap(prompt, thing), `${w}x${h}: the prompt covers the ${name}`);
      }
    }
    for (const [w, h] of [[1, 1], [60, 30], [1200, 700]]) hudOf(both(full, stairsAt(5)), w, h); // must not fail
  });

  test('hud: sealed doors, kings and drops in any view size do not fail', () => {
    for (const [w, h] of [[1, 1], [60, 30], [200, 120], [427, 240], [1200, 700]]) {
      for (const id of ['caller', 'emperor', undefined]) {
        hudOf(both(sealedDoor, id ? bossIs(id) : () => {}, (s) => { s.pickups = [lying('sniper', 430, 112), lying('nonsense', 426, 112)]; }), w, h);
      }
    }
  });
})();
