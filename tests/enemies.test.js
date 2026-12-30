// Ordinary enemies: stats, waking, moving, shooting, and damage in both directions.
(function () {
  'use strict';
  const { test, assert, D, rng, input, start, ofType, carve, arena, miniMap,
    go, goSafe, dist, assertEnemyClear, assertEnemiesClear } = Harness;
  const TYPES = ['slime', 'skeleton', 'bat'];
  const RADIUS = { slime: 6, skeleton: 6, bat: 5, boss: 12 };
  // Open room, player at 328,328.
  const open = () => arena(41, 41, 20, 20);
  const at = (s, x, y) => { s.player.x = x; s.player.y = y; };
  // An enemy of another room is not woken by a player in 'den'.
  const ASLEEP = { room: 'elsewhere' };
  const spot = (e) => ({ x: e.x, y: e.y });

  // ---- spawning ----
  test('spawnEnemy: complete, added to the state, asleep, with its own id', () => {
    const s = open();
    const all = [...TYPES, 'boss'].map((type) => D.spawnEnemy(s, type, 100, 120));
    assert.eq(s.enemies.length, 4, 'enemies');
    all.forEach((e, i) => {
      assert.ok(s.enemies.includes(e), 'the result is not the enemy in the state');
      const type = [...TYPES, 'boss'][i];
      const hp = { slime: 3, skeleton: 3, bat: 1, boss: 60 }[type];
      assert.same([e.type, e.x, e.y, e.room, e.hp, e.maxHp, e.awake, e.moving, e.walkTime, e.hurt, e.hasKey],
        [type, 100, 120, 'den', hp, hp, false, false, 0, 0, false]);
      assert.ok(Number.isFinite(e.angle), 'angle');
    });
    assert.same([all[3].mode, all[3].modeTime], ['walk', 0], 'boss mode');
    assert.eq(new Set(all.map((e) => e.id)).size, 4, 'different ids');
  });

  test('spawnEnemy: props win over the defaults', () => {
    const e = D.spawnEnemy(open(), 'slime', 100, 100, { awake: true, hp: 1, hasKey: true, angle: 2 });
    assert.same([e.awake, e.hp, e.maxHp, e.hasKey, e.angle], [true, 1, 3, true, 2]);
  });

  test('spawnEnemy: hp grows x1.75 a floor (boss x1.9) to floor 7, then by a fifth, rounded', () => {
    const s = open();
    for (const floor of [1, 2, 3, 4, 7, 20]) {
      s.floor = floor;
      for (const [type, base] of [['slime', 3], ['skeleton', 3], ['bat', 1], ['boss', 60]]) {
        assert.eq(D.spawnEnemy(s, type, 100, 100).maxHp, Math.round(base * (type === 'boss' ? 1.9 : 1.75) ** (Math.min(floor, 7) - 1) * (1 + 0.2 * Math.max(0, floor - 7))), `${type} on floor ${floor}`);
      }
    }
  });

  // ---- waking ----
  test('waking: enemies sleep, still and harmless, until the player enters their room', () => {
    const s = D.createState(miniMap());
    const foes = TYPES.map((type, i) => D.spawnEnemy(s, type, 280 + i * 40, 104));
    const before = foes.map(spot);
    at(s, 190, 112); // in the corridor, in plain view
    go(s, 4, null, (q) => assert.eq(q.enemyBullets.length, 0, 'enemy bullets'));
    assert.same(foes.map(spot), before, 'positions');
    assert.ok(foes.every((e) => !e.awake), 'awake too early');
    at(s, 212, 112);
    go(s, 0.05);
    assert.ok(foes.every((e) => e.awake), 'still asleep');
    at(s, 72, 104);
    go(s, 1);
    assert.ok(foes.every((e) => e.awake), 'fell asleep again');
    assert.ok(foes.every((e, i) => dist(e, before[i]) > 1 || e.type === 'skeleton'), 'awake but not coming');
  });

  test('waking: a hit wakes everyone in that room and nobody else', () => {
    const s = D.createState(miniMap());
    const [a, b, c] = [80, 120, 160].map((y) => D.spawnEnemy(s, 'slime', 330, y));
    const [boss, other] = [['boss', 520], ['slime', 600]].map(([type, x]) => D.spawnEnemy(s, type, x, 150));
    const [lost, alone] = [170, 190].map((x) => D.spawnEnemy(s, 'slime', x, 112)); // in the corridor: no room
    s.bullets = [{ x: 300, y: 120, vx: 260, vy: 0, life: 1 }];
    go(s, 0.3);
    assert.same([a, b, c, boss, other, lost, alone].map((e) => e.awake), [true, true, true, false, false, false, false], 'after a shot');
    D.damageEnemy(s, lost, 1);
    assert.same([lost.awake, alone.awake, boss.awake], [true, false, false], 'after a hit in the corridor');
    D.damageEnemy(s, other, 1);
    assert.ok(boss.awake, 'the boss sleeps on');
  });

  // ---- moving ----
  test('moving: a slime with a clear path goes straight there at its speed', () => {
    const s = open();
    const e = D.spawnEnemy(s, 'slime', 328 - 130, 328 - 75, { awake: true });
    const from = spot(e);
    goSafe(s, 2);
    assert.near(dist(e, from), 68, 5, 'distance in 2 s');
    assert.near(dist(from, s.player) - dist(e, s.player), 68, 6, 'distance gained');
    assert.ok(e.moving && e.walkTime > 0, 'not marked as walking');
    assert.near(e.angle, Math.atan2(75, 130), 0.3, 'angle');
  });

  test('moving: speed grows 6% a floor up to 30%', () => {
    for (const [floor, factor] of [[2, 1.06], [6, 1.3], [30, 1.3]]) {
      const s = open();
      s.floor = floor;
      const e = D.spawnEnemy(s, 'slime', 128, 328, { awake: true });
      goSafe(s, 3);
      assert.near((e.x - 128) / 3, 34 * factor, 1.2, `speed on floor ${floor}`);
    }
  });

  test('moving: a bat closes in quickly and weaves', () => {
    const s = open();
    const e = D.spawnEnemy(s, 'bat', 128, 328, { awake: true });
    let side = 0;
    let closest = 1e9;
    let last = spot(e);
    let travelled = 0;
    goSafe(s, 2, null, () => {
      side = Math.max(side, Math.abs(e.y - 328));
      closest = Math.min(closest, dist(e, s.player));
      travelled += dist(e, last);
      last = spot(e);
    });
    assert.ok(closest < 130, `only came within ${closest} px`);
    assert.ok(side > 1, 'flew dead straight');
    assert.between(travelled / 2, 45, 95, 'speed');
    goSafe(s, 10, null, () => { closest = Math.min(closest, dist(e, s.player)); });
    assert.ok(closest < 12, `never touched the player, closest ${closest} px`);
  });

  test('moving: bats cross water, slimes do not', () => {
    const marks = { '2,4': 'S' };
    for (let y = 1; y < 9; y++) for (let x = 8; x < 13; x++) marks[`${x},${y}`] = '~';
    for (const type of ['bat', 'slime']) {
      const s = start(carve(21, 10, [[1, 1, 19, 8]], marks));
      const e = D.spawnEnemy(s, type, 280, 72, { awake: true });
      let closest = 1e9;
      goSafe(s, 15, null, () => {
        assertEnemyClear(s, e);
        closest = Math.min(closest, dist(e, s.player));
      });
      if (type === 'bat') assert.ok(closest < 15, `bat only came within ${closest} px`);
      else assert.ok(e.x > 208, 'the slime crossed the water');
    }
  });

  // A pocket that opens away from the player.
  const pocket = () => {
    const marks = { '3,8': 'S' };
    for (let y = 5; y <= 11; y++) marks[`10,${y}`] = '#';
    for (let x = 11; x <= 15; x++) { marks[`${x},5`] = 'C'; marks[`${x},11`] = 'P'; }
    return start(carve(24, 17, [[1, 1, 22, 15]], marks));
  };
  test('moving: slimes and skeletons find their way out of a pocket', () => {
    for (const type of ['slime', 'skeleton']) {
      const s = pocket();
      const e = D.spawnEnemy(s, type, 200, 136, { awake: true });
      let arrived = false;
      goSafe(s, 25, null, () => {
        assertEnemyClear(s, e);
        if (dist(e, s.player) < (type === 'slime' ? 13 : 100)) arrived = true;
        return arrived ? false : undefined;
      });
      assert.ok(arrived, `${type} stopped ${dist(e, s.player)} px away`);
    }
  });

  test('moving: slimes from every room reach the player through the corridors', () => {
    const s = start();
    const slimes = s.map.rooms.filter((r) => r.name !== 'entry').map((r) => {
      for (let i = 0; i < r.w * r.h; i++) {
        const x = r.x + i % r.w;
        const y = r.y + (Math.floor(r.h / 2) + Math.floor(i / r.w)) % r.h;
        if (!D.blocksPlayer(s.map.grid[y][x])) return D.spawnEnemy(s, 'slime', x * 16 + 8, y * 16 + 8, { awake: true });
      }
      return assert.fail(`no open tile in ${r.name}`);
    });
    const arrived = new Set();
    goSafe(s, 110, null, () => {
      for (const e of slimes) if (dist(e, s.player) < 45) arrived.add(e.room);
      return arrived.size === slimes.length ? false : undefined;
    }, 0.05);
    assert.same(slimes.map((e) => e.room).filter((r) => !arrived.has(r)), [], 'never arrived from');
  });

  test('moving: a closed door holds every type, and opening it lets them through', () => {
    for (const type of TYPES) {
      const s = D.createState(miniMap());
      s.doors = s.map.doors.map((d) => Object.assign({}, d, { open: false }));
      at(s, 350, 112);
      const e = D.spawnEnemy(s, type, 440, 112, { awake: true });
      goSafe(s, 6, null, () => {
        assertEnemyClear(s, e);
        assert.ok(e.x > 416, `${type} passed the door`);
        assert.eq(s.enemyBullets.length, 0, `${type} shot at a closed door`);
      }, 0.05);
      s.doors[0].open = true;
      at(s, 330, 112);
      let through = false;
      goSafe(s, 10, null, () => {
        assertEnemyClear(s, e);
        through = through || e.x < 400 || s.enemyBullets.length > 0;
      });
      assert.ok(through, `${type} did not notice the open door`);
    }
  });

  test('moving: enemies on one spot push apart, and never into a wall', () => {
    const s = arena(12, 12, 9, 9);
    const foes = [0, 1, 2, 3].map(() => D.spawnEnemy(s, 'slime', 22, 22, { awake: true }));
    goSafe(s, 2.5, null, () => assertEnemiesClear(s));
    foes.forEach((a, i) => foes.slice(i + 1).forEach((b) => assert.ok(dist(a, b) > 4, `two slimes are ${dist(a, b)} px apart`)));
    goSafe(s, 8, null, () => assertEnemiesClear(s));
    foes.forEach((a, i) => foes.slice(i + 1).forEach((b) => assert.ok(dist(a, b) > 4, `at the player, two slimes are ${dist(a, b)} px apart`)));
  });

  test('moving: a crowd in the dungeon never enters solids, at mixed frame rates', () => {
    for (const seed of [1, 2]) {
      const random = rng(seed);
      const s = D.createRun({ seed });
      s.enemies.forEach((e) => { e.awake = true; });
      let keys = {};
      for (let i = 0; i < 1000; i++) {
        if (i % 40 === 0) keys = { up: random() < 0.6, left: random() < 0.4, right: random() < 0.4, down: random() < 0.2 };
        s.player.hurt = 1;
        D.step(s, input(s, keys), [1 / 240, 1 / 60, 0.1, 5][Math.floor(random() * 4)]);
        assertEnemiesClear(s, `seed ${seed} step ${i}`);
      }
      const boss = s.enemies.find((e) => e.type === 'boss');
      assert.eq(D.roomAt(s.map, boss.x, boss.y), 'crypt', 'boss');
    }
  });

  test('moving: dt of 0, NaN, negative or huge is safe', () => {
    for (const [dt, limit] of [[0, 0], [NaN, 0], [-1, 0], [1e9, 7.5], [Infinity, 7.5]]) {
      const s = open();
      const foes = [...TYPES, 'boss'].map((type, i) => D.spawnEnemy(s, type, 180 + i * 90, 200, { awake: true }));
      s.enemyBullets = [{ x: 100, y: 100, vx: 110, vy: 0, life: 3 }];
      const before = foes.map(spot);
      D.step(s, input(s), dt);
      foes.forEach((e, i) => assert.ok(dist(e, before[i]) <= limit * 1.4, `dt ${dt}: ${e.type} moved ${dist(e, before[i])} px`));
      assert.between(s.enemyBullets[0].x, 100, 111.01, `dt ${dt}: enemy bullet x`);
      assert.ok(Number.isFinite(s.time + s.player.hurt + foes[3].modeTime), `dt ${dt}: a time is not finite`);
    }
  });

  // ---- skeletons ----
  test('skeleton: closes to 50-90 px, backs off when crowded', () => {
    for (const from of [200, 25]) {
      const s = open();
      const e = D.spawnEnemy(s, 'skeleton', 328 + from, 328, { awake: true });
      goSafe(s, 6);
      goSafe(s, 3, null, () => assert.between(dist(e, s.player), 44, 96, `distance after starting at ${from}`));
    }
  });

  test('skeleton: first shot after at least 0.6 s, then one every 1.6 s, aimed at the player', () => {
    const s = open();
    const e = D.spawnEnemy(s, 'skeleton', 328 + 50, 328 + 50, { awake: true });
    const seen = new WeakSet();
    const times = [];
    goSafe(s, 10, null, () => {
      for (const b of s.enemyBullets) {
        if (seen.has(b)) continue;
        seen.add(b);
        times.push(s.time);
        assert.near(Math.hypot(b.vx, b.vy), 110, 0.5, 'speed');
        assert.near(b.life, 3, 0.05, 'life');
        assert.ok(dist(b, e) < 20, 'bullet starts away from the skeleton');
        const off = Math.atan2(s.player.y - e.y, s.player.x - e.x) - Math.atan2(b.vy, b.vx);
        assert.ok(Math.abs(Math.atan2(Math.sin(off), Math.cos(off))) < 0.15, 'not aimed at the player');
      }
    });
    assert.between(times[0], 0.59, 2.3, 'first shot');
    assert.ok(times.length >= 5, `only ${times.length} shots in 10 s`);
    for (let i = 1; i < times.length; i++) assert.near(times[i] - times[i - 1], 1.6, 0.06, `gap ${i}`);
  });

  test('skeleton: does not shoot at walls', () => {
    const s = start(carve(20, 9, [[1, 1, 8, 7], [10, 1, 9, 7]], { '4,4': 'S' }));
    const e = D.spawnEnemy(s, 'skeleton', 200, 72, { awake: true });
    goSafe(s, 6, null, () => assert.eq(s.enemyBullets.length, 0, 'enemy bullets'));
    assertEnemyClear(s, e);
  });

  // ---- player bullets ----
  test('hits: a bullet does 1 damage, wakes, leaves one puff and is gone', () => {
    const s = open();
    const e = D.spawnEnemy(s, 'slime', 400, 328);
    D.step(s, input(s, { shots: 1 }), 0);
    let puffs = 0;
    go(s, 0.4, null, (q) => { puffs = Math.max(puffs, ofType(q, 'puff').length); });
    assert.same([e.hp, e.awake, s.bullets.length, puffs], [2, true, 0, 1]);
  });

  test('hits: nothing flies through an enemy at any frame rate or offset', () => {
    for (const type of [...TYPES, 'boss']) {
      for (const dt of [1 / 60, 0.1, 5]) {
        for (let x = 380; x < 410; x += 3) {
          const s = open();
          const e = D.spawnEnemy(s, type, x, 328, ASLEEP); // an awake bat could dodge
          const hp = e.hp;
          D.step(s, input(s, { shots: 1 }), 0);
          for (let i = 0; i < 30; i++) D.step(s, input(s), dt);
          assert.eq(e.hp, hp - 1, `${type} at ${x}, dt ${dt}: hp`);
        }
      }
    }
  });

  test('hits: the hit radius decides', () => {
    for (const type of [...TYPES, 'boss']) {
      for (const [off, hit] of [[RADIUS[type] - 1.5, 1], [RADIUS[type] + 3, 0]]) {
        const s = open();
        const e = D.spawnEnemy(s, type, 400, 328 + off, ASLEEP);
        s.bullets = [{ x: 350, y: 328, vx: 260, vy: 0, life: 0.35 }];
        const hp = e.hp;
        go(s, 0.18);
        assert.eq(hp - e.hp, hit, `${type} ${off} px off the line: damage`);
      }
    }
  });

  test('hits: the nearest enemy along the path is hit first, whatever the order', () => {
    for (const order of [[368, 380], [380, 368], [368, 370], [370, 368]]) {
      for (const dt of [1 / 60, 0.1]) {
        for (let x = 340; x < 345; x += 0.5) { // so that some sub-step reaches both at once
          const s = open();
          const foes = order.map((ex) => D.spawnEnemy(s, 'boss', ex, 328, ASLEEP));
          s.bullets = [{ x, y: 328, vx: 260, vy: 0, life: 1 }];
          for (let i = 0; i < 10; i++) D.step(s, input(s), dt);
          assert.same(order.map((ex, i) => [ex, foes[i].hp]).sort((a, b) => a[0] - b[0]).map((f) => f[1]), [59, 60],
            `enemies at ${order}, bullet from ${x}, dt ${dt}`);
        }
      }
    }
  });

  test('hits: an enemy between the player and the muzzle is hit', () => {
    for (const x of [331, 334, 338]) {
      const s = open();
      const e = D.spawnEnemy(s, 'slime', x, 328);
      D.step(s, input(s, { shots: 1 }), 0);
      assert.same([e.hp, s.bullets.length, ofType(s, 'puff').length, ofType(s, 'flash').length], [2, 0, 1, 1], `enemy at ${x}`);
    }
    // Two of them: the nearer one takes it.
    const s = open();
    const [far, near] = [345, 336].map((x) => D.spawnEnemy(s, 'slime', x, 328));
    D.step(s, input(s, { shots: 1 }), 0);
    assert.same([near.hp, far.hp], [2, 3]);
  });

  test('hits: nothing behind the player or behind a wall is hit', () => {
    const s = start(carve(20, 9, [[1, 1, 8, 7], [10, 1, 9, 7]], { '7,4': 'S' })); // wall at x 144-160
    const behind = D.spawnEnemy(s, 'slime', 80, 72);
    const beyond = D.spawnEnemy(s, 'slime', 168, 72);
    s.player.x = 138.9;
    go(s, 0.5, { shots: 1 });
    assert.same([behind.hp, beyond.hp], [3, 3]);
  });

  test('hits: several shots in one step each count, and spares fly on', () => {
    const s = open();
    D.spawnEnemy(s, 'slime', 336, 328);
    D.step(s, input(s, { shots: 5 }), 0);
    assert.same([s.enemies.length, s.bullets.length, ofType(s, 'puff').length, ofType(s, 'poof').length], [0, 2, 3, 1]);
  });

  test('damageEnemy: hurts, flashes for a moment, and kills once with one poof', () => {
    const s = open();
    const e = D.spawnEnemy(s, 'skeleton', 100, 100);
    D.damageEnemy(s, e, 1);
    assert.eq(e.hp, 2, 'hp');
    assert.ok(e.hurt > 0 && e.hurt <= 1, `hurt is ${e.hurt}`);
    go(s, 1);
    assert.eq(e.hurt, 0, 'hurt after 1 s');
    D.damageEnemy(s, e, 2);
    assert.same([s.enemies.length, ofType(s, 'poof').length], [0, 1], 'killed');
    const poof = ofType(s, 'poof')[0];
    assert.near(poof.life, 0.35, 1e-9, 'poof life');
    assert.ok(dist(poof, e) < 8, 'poof is elsewhere');
    D.damageEnemy(s, e, 2);
    assert.eq(ofType(s, 'poof').length, 1, 'poofs after a second blow');
    go(s, 0.4);
    assert.eq(ofType(s, 'poof').length, 0, 'poof never ends');
  });

  test('damage: zero, negative and NaN amounts change nothing', () => {
    const s = open();
    const e = D.spawnEnemy(s, 'slime', 100, 100);
    s.player.hp = 4;
    for (const amount of [0, -2, NaN, undefined]) {
      D.damageEnemy(s, e, amount);
      D.damagePlayer(s, amount);
      assert.same([e.hp, s.player.hp, s.player.hurt, s.mode], [3, 4, 0, 'play'], `amount ${amount}`);
    }
  });

  // ---- damage to the player ----
  test('damagePlayer: costs hearts, gives 1 s of safety, never goes below 0', () => {
    const s = open();
    D.damagePlayer(s, 1);
    assert.same([s.player.hp, s.player.hurt], [5, 1], 'first hit');
    D.damagePlayer(s, 1);
    assert.eq(s.player.hp, 5, 'while safe');
    go(s, 0.95);
    D.damagePlayer(s, 1);
    assert.eq(s.player.hp, 5, 'after 0.95 s');
    go(s, 0.1);
    assert.eq(s.player.hurt, 0, 'safety left after 1.05 s');
    D.damagePlayer(s, 99);
    go(s, 0.02);
    assert.same([s.player.hp, s.mode], [0, 'dead']);
    D.damagePlayer(s, 1);
    assert.eq(s.player.hp, 0, 'hp when dead');
  });

  test('contact: touching any enemy hurts, even asleep; a near miss does not', () => {
    for (const type of [...TYPES, 'boss']) {
      for (const [gap, hp] of [[RADIUS[type] + 5 - 1, 5], [RADIUS[type] + 5 + 1.5, 6]]) {
        const s = open();
        const e = D.spawnEnemy(s, type, 328, 328 - gap, ASLEEP);
        go(s, 0.1);
        assert.same([e.awake, s.player.hp], [false, hp], `${type} at ${gap} px`);
      }
    }
  });

  test('contact: standing in an enemy costs one heart a second', () => {
    const s = open();
    D.spawnEnemy(s, 'slime', 330, 328, { awake: true });
    go(s, 0.9);
    assert.eq(s.player.hp, 5, 'after 0.9 s');
    go(s, 0.3);
    assert.eq(s.player.hp, 4, 'after 1.2 s');
    go(s, 7);
    assert.same([s.player.hp, s.mode], [0, 'dead']);
  });

  test('enemy bullets: hurt the player once and are gone, also while the player is safe', () => {
    for (const dt of [1 / 60, 0.1, 5]) {
      for (let x = 290; x < 302; x += 2) {
        const s = open();
        s.enemyBullets = [{ x, y: 328, vx: 110, vy: 0, life: 3 }];
        for (let i = 0; i < 30; i++) D.step(s, input(s), dt);
        assert.same([s.player.hp, s.enemyBullets.length], [5, 0], `from ${x}, dt ${dt}`);
      }
    }
    const s = open();
    s.enemyBullets = [{ x: 310, y: 328, vx: 110, vy: 0, life: 3 }];
    goSafe(s, 0.3);
    assert.same([s.player.hp, s.enemyBullets.length], [6, 0], 'while safe');
  });

  test('enemy bullets: a volley in one step costs one heart', () => {
    const s = open();
    s.enemyBullets = [0, 1, 2, 3].map((i) => ({ x: 325 + i, y: 328, vx: 110, vy: 0, life: 3 }));
    go(s, 0.1);
    assert.same([s.player.hp, s.enemyBullets.length], [5, 0]);
  });

  test('enemy bullets: miss a player well clear of their path', () => {
    const s = open();
    s.enemyBullets = [{ x: 290, y: 328 - 14, vx: 110, vy: 0, life: 3 }];
    go(s, 1);
    assert.same([s.player.hp, s.enemyBullets.length], [6, 1]);
  });

  test('enemy bullets: fly over water, stop at walls, end with their life, ignore enemies', () => {
    const s = start(carve(20, 7, [[1, 1, 18, 5]], { '2,5': 'S', '8,2': '~', '9,2': '~', '14,2': 'P' }));
    const e = D.spawnEnemy(s, 'slime', 180, 40, { room: 'elsewhere' });
    s.enemyBullets = [{ x: 100, y: 40, vx: 110, vy: 0, life: 3 }];
    const b = s.enemyBullets[0];
    go(s, 1, null, () => {});
    assert.near(b.x, 210, 3, 'x after water and slime');
    assert.eq(e.hp, 3, 'slime hp');
    go(s, 0.5, null, (q) => q.enemyBullets.forEach((c) => assert.ok(c.x <= 224, 'bullet inside the pillar')), 0.1);
    assert.eq(s.enemyBullets.length, 0, 'bullets after the pillar');
    s.enemyBullets = [{ x: 40, y: 24, vx: 50, vy: 0, life: 0.5 }];
    go(s, 0.4);
    assert.eq(s.enemyBullets.length, 1, 'before its time');
    go(s, 0.2);
    assert.eq(s.enemyBullets.length, 0, 'after its time');
  });

  // ---- cost ----
  test('speed: 30 awake enemies chasing stay cheap', () => {
    const s = D.createRun({ seed: 6 });
    s.enemies = [];
    const rooms = s.map.rooms.filter((r) => !['entry', 'crypt'].includes(r.name));
    for (let i = 0, n = 0; n < 30; i++) {
      const r = rooms[i % rooms.length];
      const x = r.x + (i * 5) % r.w;
      const y = r.y + (i * 3) % r.h;
      if (D.blocksPlayer(s.map.grid[y][x])) continue;
      D.spawnEnemy(s, TYPES[n % 3], x * 16 + 8, y * 16 + 8, { awake: true });
      n++;
    }
    const steps = 600;
    const began = performance.now();
    goSafe(s, steps / 60, (q) => ({ up: q.time % 4 < 2, down: q.time % 4 >= 2, right: q.time % 1 < 0.5, left: q.time % 1 >= 0.5 }));
    const each = (performance.now() - began) / steps;
    // The goal is 2 ms; the margin is for slow or busy machines.
    assert.ok(each < 6, `${each.toFixed(2)} ms per frame`);
  });
})();
