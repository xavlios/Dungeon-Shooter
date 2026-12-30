// Rooms, doors, floors, key, pickups, stairs, death and the whole floor loop.
(function () {
  'use strict';
  const { test, assert, D, room, input, start, ofType, assertPlayerClear, carve, arena, miniMap, MINI_META,
    go, goSafe, dist, tileOf, assertEnemyClear, assertEnemiesClear, flood, reaches, withoutMathRandom } = Harness;
  const ROOMS = ['crypt', 'shrine', 'armoury', 'guard', 'hall', 'flooded', 'storeroom', 'entry', 'cave'];
  const copy = (v) => JSON.parse(JSON.stringify(v));
  const mini = (seed = 1, floor) => D.createRun(Object.assign({ seed, map: miniMap() }, floor && { floor }));
  // A mini run with nobody in it.
  const empty = (seed) => { const s = mini(seed); s.enemies = []; return s; };
  const keys = (s) => s.pickups.filter((p) => p.type === 'key');
  const hearts = (s) => s.pickups.filter((p) => p.type === 'heart');
  const carrier = (s) => s.enemies.find((e) => e.hasKey);
  const contents = (s) => s.enemies.map((e) => [e.type, e.room, e.x, e.y, e.hasKey]);
  const at = (s, x, y) => { s.player.x = x; s.player.y = y; };
  let shared = null;
  const dungeon = () => shared || (shared = D.createMap());

  // ---- map ----
  test('map: the dungeon has the nine named rooms, two crypt doors, start and boss', () => {
    const map = dungeon();
    assert.same(map.rooms.map((r) => r.name).sort(), ROOMS.slice().sort(), 'rooms');
    const byX = (a, b) => a.x - b.x;
    assert.same(map.doors.map(({ x, y, w, h }) => ({ x, y, w, h })).sort(byX),
      [{ x: 6, y: 12, w: 2, h: 1 }, { x: 15, y: 5, w: 1, h: 2 }], 'doors');
    assert.same([map.start, map.boss], ['entry', 'crypt']);
  });

  test('map: rooms are whole tile rectangles inside the map that never overlap', () => {
    const map = dungeon();
    const owner = new Map();
    for (const r of map.rooms) {
      assert.ok([r.x, r.y, r.w, r.h].every(Number.isInteger) && r.w > 0 && r.h > 0, `${r.name} is not a tile rectangle`);
      assert.ok(r.x >= 0 && r.y >= 0 && r.x + r.w <= map.cols && r.y + r.h <= map.rows, `${r.name} leaves the map`);
      let open = 0;
      for (let y = r.y; y < r.y + r.h; y++) {
        for (let x = r.x; x < r.x + r.w; x++) {
          assert.ok(!owner.has(`${x},${y}`), `${r.name} overlaps ${owner.get(`${x},${y}`)} at ${x},${y}`);
          owner.set(`${x},${y}`, r.name);
          if (!D.blocksPlayer(map.grid[y][x])) open++;
        }
      }
      assert.ok(open >= 30, `${r.name} has only ${open} open tiles`);
    }
    for (const d of map.doors) {
      for (let y = d.y; y < d.y + d.h; y++) {
        for (let x = d.x; x < d.x + d.w; x++) {
          assert.ok(!D.blocksPlayer(map.grid[y][x]), `door tile ${x},${y} is solid`);
          assert.ok(!owner.has(`${x},${y}`), `door tile ${x},${y} is inside ${owner.get(`${x},${y}`)}`);
        }
      }
    }
  });

  test('roomAt: finds each room and no room in corridors', () => {
    const map = dungeon();
    const name = (x, y) => D.roomAt(map, x * 16 + 8, y * 16 + 8);
    for (const [want, x, y] of [['crypt', 7, 5], ['shrine', 29, 5], ['armoury', 51, 6], ['guard', 6, 20], ['hall', 28, 20],
      ['flooded', 51, 21], ['storeroom', 7, 37], ['entry', 28, 37], ['cave', 48, 37]]) {
      assert.eq(name(x, y), want, `tile ${x},${y}`);
    }
    for (const [x, y] of [[20, 5], [41, 4], [7, 14], [29, 12], [56, 11], [15, 21], [41, 21], [6, 28], [28, 29], [56, 29],
      [17, 36], [39, 37]]) {
      assert.eq(name(x, y), null, `corridor tile ${x},${y}`);
    }
    assert.eq(D.roomAt(map, map.spawn.x, map.spawn.y), 'entry', 'spawn');
  });

  test('roomAt: edges belong to the room they start, and nowhere is null', () => {
    const map = miniMap(); // den is tiles 13..24 by 1..12
    for (const [x, y, want] of [[208, 16, 'den'], [207.99, 16, null], [399.99, 207.99, 'den'], [400, 100, null],
      [300, 15.99, null], [300, 208, null], [-5, -5, null], [1e6, 1e6, null], [NaN, 50, null]]) {
      assert.eq(D.roomAt(map, x, y), want, `at ${x},${y}`);
    }
    assert.eq(D.roomAt(D.createMap(room(6, 6, 2, 2)), 40, 40), null, 'map without rooms');
  });

  test('map: the crypt is only reachable through its doors', () => {
    const s = D.createState(dungeon());
    s.doors = dungeon().doors.map((d) => Object.assign({}, d, { open: false }));
    const closed = flood(s, s.player);
    const crypt = dungeon().rooms.find((r) => r.name === 'crypt');
    for (let y = crypt.y; y < crypt.y + crypt.h; y++) {
      for (let x = crypt.x; x < crypt.x + crypt.w; x++) assert.eq(closed[y * s.map.cols + x], -1, `tile ${x},${y}`);
    }
    for (const r of dungeon().rooms) {
      if (r.name === 'crypt') continue;
      let found = false;
      for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) found = found || closed[y * s.map.cols + x] >= 0;
      assert.ok(found, `${r.name} is cut off`);
    }
    assert.ok(reaches(s, flood(s, s.player, true), s.map.stairs), 'stairs are out of reach');
  });

  test('map: stairs are the pixel centre of an open crypt tile near its middle', () => {
    const map = dungeon();
    const { x, y } = map.stairs;
    assert.same([x % 16, y % 16], [8, 8], 'offset in the tile');
    assert.eq(D.roomAt(map, x, y), 'crypt');
    assert.ok(!D.blocksPlayer(D.tileAt(map, x, y)), 'stairs are in something solid');
    const r = map.rooms.find((q) => q.name === 'crypt');
    assert.ok(dist({ x, y }, { x: (r.x + r.w / 2) * 16, y: (r.y + r.h / 2) * 16 }) <= 56, 'far from the middle');
  });

  test('map: custom rows take their meta, with stairs turned into pixels', () => {
    const map = miniMap();
    assert.same(map.rooms.map(({ name, x, y, w, h }) => ({ name, x, y, w, h })), MINI_META.rooms, 'rooms');
    assert.same(map.doors.map(({ x, y, w, h }) => ({ x, y, w, h })), MINI_META.doors, 'doors');
    assert.same([map.start, map.boss], ['home', 'lair']);
    assert.same([map.stairs.x, map.stairs.y], [536, 104], 'stairs');
  });

  test('map: custom rows without meta have no rooms or doors', () => {
    const map = D.createMap(room(6, 6, 2, 2));
    assert.same([map.rooms, map.doors, map.start, map.boss, map.stairs], [[], [], null, null, null]);
  });

  // ---- tuning and state ----
  test('tuning: the new numbers match the plan and the old ones are unchanged', () => {
    const want = {
      playerHp: 6, hurtTime: 1, bulletDamage: 1, heartChance: 0.15, stairsHeal: 2, stairsReach: 20, enemyBulletSpeed: 110,
      enemyBulletLife: 3, poofLife: 0.35, restartDelay: 0.8,
      playerSpeed: 80, playerHalf: 5, bulletSpeed: 260, bulletLife: 2, muzzle: 11, flashLife: 0.06, puffLife: 0.25, maxDt: 0.1,
    };
    for (const [k, v] of Object.entries(want)) assert.eq(D.CFG[k], v, k);
    const table = { slime: [3, 34, 5, 6], skeleton: [3, 28, 5, 6], bat: [1, 70, 4, 5], boss: [60, 26, 10, 12] };
    assert.ok(D.CFG.enemies, 'CFG.enemies is missing');
    for (const [type, row] of Object.entries(table)) {
      const e = D.CFG.enemies[type];
      assert.ok(e, `CFG.enemies.${type} is missing`);
      assert.same([e.hp, e.speed, e.half, e.radius], row, type);
    }
  });

  test('createState: an empty sandbox with a healthy player, even in the dungeon', () => {
    for (const map of [dungeon(), D.createMap(room(6, 6, 2, 2)), miniMap()]) {
      const s = D.createState(map);
      assert.same([s.floor, s.mode, s.deadTime, s.hasKey, s.doors, s.enemies, s.enemyBullets, s.pickups, s.stairs],
        [1, 'play', 0, false, [], [], [], [], null]);
      assert.same([s.player.hp, s.player.maxHp, s.player.hurt], [6, 6, 0]);
    }
  });

  test('solidAt: tiles stop players, bullets and flyers by kind', () => {
    const chars = '#TPCB~ .,mbr=S';
    const s = D.createState(D.createMap([chars]));
    [...chars].forEach((ch, i) => {
      const solid = (kind) => D.solidAt(s, i * 16 + 8, 8, kind);
      const wall = '#TPCB '.includes(ch);
      assert.same([solid('player'), solid('bullet'), solid('flyer')], [wall || ch === '~', wall, wall], `'${ch}'`);
    });
    for (const kind of ['player', 'bullet', 'flyer']) assert.eq(D.solidAt(s, -1, 8, kind), true, `${kind} outside the map`);
  });

  test('solidAt: closed doors stop everyone, open ones nobody', () => {
    const s = arena(12, 8, 2, 2);
    s.doors = [{ x: 5, y: 3, w: 1, h: 2, open: false }];
    for (const kind of ['player', 'bullet', 'flyer']) {
      for (const [x, y, want] of [[80, 48, true], [95.9, 79.9, true], [79.9, 60, false], [96, 60, false], [88, 47.9, false], [88, 80, false]]) {
        assert.eq(D.solidAt(s, x, y, kind), want, `${kind} at ${x},${y}`);
      }
      s.doors[0].open = true;
      assert.eq(D.solidAt(s, 88, 64, kind), false, `${kind} in an open door`);
      s.doors[0].open = false;
    }
  });

  // ---- random numbers ----
  test('createRng: repeatable, in range, spread out and different per seed', () => {
    const take = (seed, n) => { const r = D.createRng(seed); return Array.from({ length: n }, () => r()); };
    for (const seed of [0, 1, -7, 123456789, 2 ** 32 + 5]) {
      const a = take(seed, 4000);
      assert.same(a.slice(0, 50), take(seed, 50), `seed ${seed}`);
      assert.ok(a.every((v) => v >= 0 && v < 1), `seed ${seed} leaves [0, 1)`);
      const tenths = Array(10).fill(0);
      a.forEach((v) => tenths[Math.floor(v * 10)]++);
      for (const n of tenths) assert.between(n, 280, 520, `seed ${seed}: values per tenth`);
    }
    assert.ok(take(1, 5).join() !== take(2, 5).join(), 'seeds 1 and 2 agree');
  });

  test('createRng: generators do not share state', () => {
    const a = D.createRng(9);
    const b = D.createRng(9);
    const first = [a(), a(), a()];
    assert.same([b(), b(), b()], first);
  });

  // ---- population ----
  const SEEDS = 250;
  let runs = null;
  const allRuns = () => runs || (runs = Array.from({ length: SEEDS }, (_, seed) => D.createRun({ seed, map: dungeon() })));

  test('run: starts on floor 1 at spawn with closed doors, no key and nothing lying about', () => {
    const s = D.createRun({ seed: 4, map: dungeon() });
    assert.same([s.floor, s.mode, s.deadTime, s.hasKey, s.enemyBullets, s.pickups, s.stairs, s.bullets, s.effects],
      [1, 'play', 0, false, [], [], null, [], []]);
    assert.same([s.player.x, s.player.y, s.player.hp, s.player.hurt], [s.map.spawn.x, s.map.spawn.y, 6, 0]);
    assert.eq(s.doors.length, 2, 'doors');
    for (const d of s.doors) assert.eq(d.open, false, 'open');
    assert.eq(s.map.rooms.length, 9, 'rooms');
  });

  test('run: every other room has 1 to 5 enemies, about equally often', () => {
    const tally = [0, 0, 0, 0, 0, 0];
    allRuns().forEach((s, seed) => {
      for (const name of ROOMS) {
        const here = s.enemies.filter((e) => D.roomAt(s.map, e.x, e.y) === name);
        const where = `seed ${seed} ${name}`;
        assert.ok(here.every((e) => e.room === name), `${where}: enemy.room is wrong`);
        if (name === 'entry') assert.eq(here.length, 0, where);
        else if (name === 'crypt') assert.same(here.map((e) => e.type), ['boss'], where);
        else {
          assert.between(here.length, 1, 5, where);
          assert.ok(here.every((e) => ['slime', 'skeleton', 'bat'].includes(e.type)), `${where}: odd type`);
          tally[here.length]++;
        }
      }
      assert.ok(s.enemies.every((e) => ROOMS.includes(e.room)), `seed ${seed}: enemy outside the rooms`);
    });
    for (let n = 1; n <= 5; n++) assert.between(tally[n] / (SEEDS * 7), 0.14, 0.26, `share of rooms with ${n}`);
  });

  test('run: all three types occur', () => {
    const seen = new Set(allRuns().flatMap((s) => s.enemies.map((e) => e.type)));
    assert.same([...seen].sort(), ['bat', 'boss', 'skeleton', 'slime']);
  });

  test('run: enemies start asleep, one per tile, clear of solids', () => {
    allRuns().forEach((s, seed) => {
      assertEnemiesClear(s, `seed ${seed}`);
      const tiles = s.enemies.map((e) => JSON.stringify(tileOf(e)));
      assert.eq(new Set(tiles).size, tiles.length, `seed ${seed}: enemies on their own tile`);
      assert.eq(new Set(s.enemies.map((e) => e.id)).size, s.enemies.length, `seed ${seed}: different ids`);
      assert.ok(s.enemies.every((e) => e.awake === false && e.hp === e.maxHp), `seed ${seed}: awake or hurt`);
    });
  });

  test('run: exactly one ordinary enemy has the key, in varying rooms', () => {
    const rooms = new Set();
    allRuns().forEach((s, seed) => {
      const holders = s.enemies.filter((e) => e.hasKey);
      assert.eq(holders.length, 1, `seed ${seed}: key carriers`);
      assert.ok(holders[0].type !== 'boss', `seed ${seed}: the boss has the key`);
      rooms.add(holders[0].room);
    });
    assert.eq(rooms.size, 7, 'rooms that ever hold the key');
  });

  test('run: a floor number toughens the enemies', () => {
    const s = D.createRun({ seed: 3, floor: 3 });
    assert.eq(s.floor, 3);
    for (const e of s.enemies) assert.eq(e.maxHp, { slime: 9, skeleton: 9, bat: 3, boss: 217 }[e.type], e.type);
  });

  test('run: a custom map uses its own rooms, and one without rooms stays empty', () => {
    for (let seed = 0; seed < 20; seed++) {
      const s = mini(seed);
      const count = (name) => s.enemies.filter((e) => e.room === name).length;
      assert.between(count('den'), 1, 5, 'den');
      assert.same([count('home'), count('lair'), s.doors.length], [0, 1, 1]);
    }
    const bare = D.createRun({ seed: 1, map: D.createMap(room(8, 8, 3, 3)) });
    assert.same([bare.enemies, bare.doors], [[], []]);
    go(bare, 0.2);
  });

  test('run: the same seed plays the same, seeds differ, and Math.random is never used', () => {
    const play = (seed) => withoutMathRandom(() => {
      const s = D.createRun({ seed, map: dungeon() });
      s.enemies.forEach((e) => { e.awake = true; });
      go(s, 6, (q) => ({ up: true, shots: 1, aimX: q.player.x + Math.cos(q.time * 3), aimY: q.player.y + Math.sin(q.time * 3) }), null, 0.04);
      for (const e of s.enemies.slice(0, 8)) D.damageEnemy(s, e, 99);
      go(s, 1);
      return JSON.stringify([contents(s), s.player, s.enemyBullets, s.pickups, s.bullets]);
    });
    assert.ok(play(5) === play(5), 'seed 5 played out differently the second time');
    assert.ok(play(5) !== play(6), 'seeds 5 and 6 agree');
  });

  test('run: a sandbox without a generator also avoids Math.random', () => withoutMathRandom(() => {
    const s = arena(12, 12, 5, 5);
    for (let i = 0; i < 40; i++) D.damageEnemy(s, D.spawnEnemy(s, 'bat', 40, 40), 5);
    go(s, 0.2);
  }));

  // ---- key ----
  test('key: killing the carrier always leaves one key the player can walk to', () => {
    allRuns().slice(0, 80).forEach((_, seed) => {
      const s = D.createRun({ seed, map: dungeon() });
      const e = carrier(s);
      D.damageEnemy(s, e, 999);
      assert.eq(keys(s).length, 1, `seed ${seed}: keys`);
      assert.ok(reaches(s, flood(s, s.player), keys(s)[0]), `seed ${seed}: key at ${keys(s)[0].x},${keys(s)[0].y} is out of reach`);
      assert.ok(dist(keys(s)[0], e) < 100, `seed ${seed}: key landed far away`);
      const t = tileOf(keys(s)[0]);
      at(s, t.x * 16 + 8, t.y * 16 + 8);
      D.step(s, input(s), 0);
      assert.eq(s.hasKey, true, `seed ${seed}: not collected`);
    });
  });

  test('key: a bat killed anywhere over the flooded chamber cannot lose it', () => {
    const map = dungeon();
    const r = map.rooms.find((q) => q.name === 'flooded');
    const base = D.createRun({ seed: 1, map });
    const field = flood(base, base.player);
    for (let y = r.y; y < r.y + r.h; y++) {
      for (let x = r.x; x < r.x + r.w; x++) {
        if (map.grid[y][x] !== '~') continue;
        base.pickups = [];
        const bat = D.spawnEnemy(base, 'bat', x * 16 + 8, y * 16 + 8, { hasKey: true, awake: true });
        D.damageEnemy(base, bat, 1);
        assert.eq(keys(base).length, 1, `tile ${x},${y}: keys`);
        assert.ok(reaches(base, field, keys(base)[0]), `tile ${x},${y}: key out of reach`);
      }
    }
  });

  test('key: it skips nearer ground that the player cannot reach, and lands on the nearest that they can', () => {
    // Water from column 5 on, with an island at 8,3 and dry ground again behind a closed door.
    const marks = { '2,3': 'S' };
    for (let y = 1; y < 6; y++) for (let x = 5; x < 14; x++) marks[`${x},${y}`] = '~';
    marks['8,3'] = '.';
    const s = D.createState(D.createMap(carve(20, 7, [[1, 1, 18, 5]], marks)));
    s.doors = [{ x: 14, y: 1, w: 1, h: 5, open: false }];
    for (const [x, name] of [[8, 'over the island'], [9, 'beside the island'], [12, 'near the far bank']]) {
      s.pickups = [];
      D.damageEnemy(s, D.spawnEnemy(s, 'bat', x * 16 + 8, 56, { hasKey: true }), 1);
      assert.eq(keys(s).length, 1, `${name}: keys`);
      assert.same(tileOf(keys(s)[0]), { x: 4, y: 3 }, `${name}: tile`);
    }
  });

  test('key: only the carrier drops it, once', () => {
    const s = mini(2);
    D.damageEnemy(s, D.spawnEnemy(s, 'slime', 300, 100), 99);
    assert.eq(keys(s).length, 0, 'keys from another enemy');
    const e = carrier(s);
    D.damageEnemy(s, e, 99);
    D.damageEnemy(s, e, 99);
    assert.eq(keys(s).length, 1, 'keys');
  });

  // ---- hearts and touch ----
  test('hearts: about 15% of ordinary enemies drop one, within reach', () => {
    const s = empty(8);
    let dropped = 0;
    for (let i = 0; i < 1500; i++) {
      s.pickups = [];
      D.damageEnemy(s, D.spawnEnemy(s, ['slime', 'skeleton', 'bat'][i % 3], 300, 100), 99);
      dropped += hearts(s).length;
      for (const h of hearts(s)) assert.ok(dist(h, { x: 300, y: 100 }) < 16, 'heart landed elsewhere');
    }
    assert.between(dropped / 1500, 0.1, 0.2, 'share');
    s.pickups = [];
    for (let i = 0; i < 40; i++) D.damageEnemy(s, D.spawnEnemy(s, 'boss', 500, 100), 999);
    assert.eq(hearts(s).length, 0, 'hearts from bosses');
  });

  test('pickups: collected within 12 px, not beyond', () => {
    for (const [d, taken] of [[0, true], [11, true], [13, false]]) {
      const s = empty();
      s.pickups = [{ type: 'key', x: 72 + d, y: 104 }];
      D.step(s, input(s), 1 / 60);
      assert.same([s.hasKey, s.pickups.length], [taken, taken ? 0 : 1], `${d} px away`);
    }
  });

  test('pickups: a heart heals 1 and stays put at full health', () => {
    const s = empty();
    s.pickups = [{ type: 'heart', x: 72, y: 104 }];
    go(s, 0.2);
    assert.same([s.player.hp, s.pickups.length], [6, 1], 'at full health');
    s.player.hp = 4;
    go(s, 0.2);
    assert.same([s.player.hp, s.pickups.length], [5, 0], 'hurt');
    s.pickups = [{ type: 'heart', x: 72, y: 104 }, { type: 'heart', x: 74, y: 104 }];
    go(s, 0.2);
    assert.same([s.player.hp, s.pickups.length], [6, 1], 'two hearts, one wound');
  });

  // ---- doors ----
  test('doors: without the key they stay shut and hold the player at any frame rate', () => {
    for (const dt of [1 / 240, 1 / 60, 0.1, 5]) {
      const s = D.createRun({ seed: 1, map: dungeon() });
      s.enemies = [];
      at(s, 280, 96); // right of the door at tiles 15,5 and 15,6
      go(s, 40 * dt + 1, { left: true, down: true }, (q) => {
        assertPlayerClear(q);
        assert.ok(q.player.x - 5 >= 256 - 1e-3, `player got to ${q.player.x}`);
      }, dt);
      assert.near(s.player.x, 261, 0.01, 'flush against the door');
      assert.ok(s.doors.every((d) => !d.open), 'a door opened');
    }
  });

  test('doors: with the key, coming within 2 px opens both and uses it up', () => {
    const s = D.createRun({ seed: 1, map: dungeon() });
    s.enemies = [];
    s.hasKey = true;
    at(s, 256 + 5 + 3, 96);
    D.step(s, input(s), 1 / 60);
    assert.same([s.hasKey, s.doors.map((d) => d.open)], [true, [false, false]], '3 px away');
    at(s, 256 + 5 + 1.5, 96);
    D.step(s, input(s), 1 / 60);
    assert.same([s.hasKey, s.doors.map((d) => d.open)], [false, [true, true]], '1.5 px away');
    go(s, 1, { left: true });
    assert.ok(s.player.x < 240, 'the way in is still blocked');
  });

  test('doors: the lower crypt door works too, and being level with a door but past its end does not', () => {
    const s = D.createRun({ seed: 1, map: dungeon() });
    s.enemies = [];
    s.hasKey = true;
    at(s, 112, 12 * 16 + 16 + 5 + 1); // just below tiles 6,12 and 7,12
    D.step(s, input(s), 1 / 60);
    assert.ok(s.doors.every((d) => d.open), 'still shut');
    const t = empty();
    t.hasKey = true;
    at(t, 394, 60); // beside the wall, well above the door at y 96
    D.step(t, input(t), 1 / 60);
    assert.eq(t.doors[0].open, false, 'opened from a distance');
  });

  test('doors: closed ones stop both kinds of bullet, even from right against them', () => {
    for (const x of [300, 394.9]) {
      const s = empty();
      at(s, x, 112);
      go(s, 1.5, (q) => ({ shots: q.time < 0.1 ? 1 : 0 }), (q) => {
        for (const b of q.bullets) assert.ok(b.x <= 400, 'bullet passed the door');
        for (const p of ofType(q, 'puff')) assert.ok(p.x <= 400, 'puff behind the door');
      });
      assert.eq(s.bullets.length, 0, 'bullets left');
    }
    const s = empty();
    s.enemyBullets = [{ x: 440, y: 112, vx: -110, vy: 0, life: 3 }];
    go(s, 1.5, null, (q) => q.enemyBullets.forEach((b) => assert.ok(b.x >= 416, 'enemy bullet passed the door')));
    assert.eq(s.enemyBullets.length, 0, 'enemy bullets left');
  });

  // ---- stairs ----
  const space = (s, over) => D.step(s, input(s, Object.assign({ action: true }, over)), 0);
  test('stairs: walking over them, shooting and standing on them does nothing', () => {
    const s = empty();
    const stairs = { x: 100, y: 104 };
    s.stairs = copy(stairs);
    const still = (where) => assert.same([s.floor, s.stairs], [1, stairs], where);
    go(s, 1, { right: true, shots: 1 }, () => still('on the way over'));
    assert.ok(s.player.x > 125, 'never got across');
    go(s, 1, { left: true }, () => still('on the way back'));
    assert.ok(s.player.x < 80, 'never got back');
    at(s, 100, 104);
    go(s, 2, null, () => still('standing on them'));
  });

  test('stairs: nearStairs reaches 20 px in every direction, for a living player', () => {
    const s = empty();
    assert.eq(D.nearStairs(s), false, 'before there are any');
    s.stairs = { x: 100, y: 104 };
    for (const [dx, dy, want] of [[0, 0, true], [20, 0, true], [0, -20, true], [-12, 16, true], [16, 12, true],
      [20.01, 0, false], [0, 20.01, false], [15, 15, false], [-60, 0, false]]) {
      at(s, 100 + dx, 104 + dy);
      assert.eq(D.nearStairs(s), want, `${dx},${dy} away`);
    }
    at(s, 100, 104);
    s.mode = 'dead';
    assert.eq(D.nearStairs(s), false, 'dead');
  });

  test('stairs: Space goes down from 20 px, and does nothing farther off or before they appear', () => {
    const s = empty();
    s.player.hp = 3;
    at(s, s.map.stairs.x, s.map.stairs.y);
    space(s);
    assert.same([s.floor, s.stairs, s.player.hp], [1, null, 3], 'before they appear');
    s.stairs = { x: 100, y: 104 };
    for (const x of [79.5, 120.5, 300]) {
      at(s, x, 104);
      space(s);
      assert.same([s.floor, s.stairs, s.player.hp], [1, { x: 100, y: 104 }, 3], `at ${x}`);
    }
    at(s, 120, 104);
    space(s);
    assert.same([s.floor, s.stairs, s.player.hp], [2, null, 5], '20 px away');
  });

  test('stairs: one press does one thing, upgrades within reach first', () => {
    const s = empty();
    s.player.hp = 3;
    at(s, 100, 104);
    s.stairs = { x: 100, y: 104 };
    s.pickups = [['fire', 118], ['boom', 85], ['frost', 121]].map(([id, x]) => ({ type: 'upgrade', id, x, y: 104 }));
    for (const owned of [['boom'], ['boom', 'fire']]) {
      space(s);
      assert.same([s.upgrades, s.floor, s.player.hp, s.stairs], [owned, 1, 3, { x: 100, y: 104 }], `press ${owned.length}`);
    }
    space(s); // the third upgrade is out of reach
    assert.same([s.upgrades, s.floor, s.player.hp, s.stairs], [['boom', 'fire'], 2, 5, null], 'press 3');
  });

  test('stairs: beside them the dead only restart, after the usual wait', () => {
    const s = mini(5, 4);
    die(s);
    s.stairs = { x: s.player.x, y: s.player.y };
    go(s, 0.5);
    space(s);
    assert.same([s.mode, s.floor, s.player.hp], ['dead', 4, 0], 'an early press');
    go(s, 0.5);
    space(s);
    assert.same([s.mode, s.floor, s.player.hp, s.stairs], ['play', 1, 6, null], 'restart');
  });

  // Presses Space on the stairs, with things left over from the fight.
  function descend(s, over) {
    s.stairs = { x: 536, y: 104 };
    s.doors.forEach((d) => { d.open = true; });
    at(s, 536, 104);
    s.pickups = [{ type: 'heart', x: 300, y: 100 }];
    s.bullets = [{ x: 500, y: 60, vx: 260, vy: 0, life: 1 }];
    s.effects = [{ type: 'puff', x: 500, y: 60, angle: 0, age: 0, life: 0.25 }];
    s.enemyBullets = [[-3, 0], [3, 0], [0, 3]].map(([x, y]) => ({ x: s.map.spawn.x + x, y: s.map.spawn.y + y, vx: 0, vy: 1, life: 3 }));
    D.step(s, input(s, Object.assign({ action: true }, over)), 1 / 60);
  }

  test('stairs: the next floor is refilled in place, tougher, shut and clean', () => {
    const s = mini(5);
    const player = s.player;
    const before = JSON.stringify(contents(s));
    s.player.hp = 3;
    descend(s);
    assert.same([s.floor, s.mode, s.hasKey, s.bullets, s.enemyBullets, s.effects, s.pickups, s.stairs],
      [2, 'play', false, [], [], [], [], null]);
    assert.same([s.player.x, s.player.y, s.player.hp], [72, 104, 5], 'player');
    assert.eq(s.player, player, 'same player object');
    assert.ok(s.doors.length === 1 && !s.doors[0].open, 'the door is not shut');
    assert.ok(JSON.stringify(contents(s)) !== before, 'same contents');
    assert.eq(s.enemies.filter((e) => e.hasKey).length, 1, 'key carriers');
    for (const e of s.enemies) assert.eq(e.hp, { slime: 5, skeleton: 5, bat: 2, boss: 114 }[e.type], `${e.type} hp`);
    assert.ok(s.enemies.every((e) => !e.awake), 'someone is awake');
  });

  test('stairs: healing stops at full health', () => {
    for (const [hp, want] of [[1, 3], [4, 6], [5, 6], [6, 6]]) {
      const s = mini(5);
      s.player.hp = hp;
      descend(s);
      assert.eq(s.player.hp, want, `from ${hp}`);
    }
  });

  test('stairs: leaving while firing under fire carries nothing over', () => {
    const s = mini(5);
    s.player.hp = 3;
    descend(s, { shots: 4, right: true });
    assert.same([s.floor, s.bullets.length, s.enemyBullets.length], [2, 0, 0]);
    go(s, 0.5);
    assert.eq(s.player.hp, 5, 'health afterwards');
  });

  test('stairs: many floors in a row keep working', () => {
    const s = mini(11);
    for (let floor = 2; floor <= 12; floor++) {
      descend(s);
      assert.eq(s.floor, floor);
      assert.eq(s.enemies.filter((e) => e.hasKey).length, 1, `floor ${floor}: key carriers`);
      assertEnemiesClear(s, `floor ${floor}`);
    }
  });

  // ---- death ----
  function die(s) {
    s.player.hp = 1;
    s.player.hurt = 0;
    D.damagePlayer(s, 1);
    D.step(s, input(s), 0);
    assert.same([s.player.hp, s.mode], [0, 'dead']);
  }

  test('death: the player cannot move, aim or shoot, and enemies stop', () => {
    const s = empty();
    const foes = [['slime', 130, 100], ['bat', 40, 40], ['skeleton', 130, 160]].map(([t, x, y]) => D.spawnEnemy(s, t, x, y, { awake: true }));
    die(s);
    const before = copy([s.player.x, s.player.y, s.player.angle]);
    const spots = copy(foes.map((e) => [e.x, e.y]));
    go(s, 2, { up: true, right: true, shots: 1, aimX: 0, aimY: 0 });
    assert.same([s.player.x, s.player.y, s.player.angle], before, 'player');
    assert.same(foes.map((e) => [e.x, e.y]), spots, 'enemies');
    assert.same([s.bullets.length, s.enemyBullets.length, ofType(s, 'flash').length], [0, 0, 0], 'shots');
    assert.same([s.mode, s.player.hp], ['dead', 0]);
    assert.near(s.deadTime, 2, 0.05, 'deadTime');
  });

  test('death: bullets and effects in flight finish', () => {
    const s = empty();
    s.bullets = [{ x: 60, y: 40, vx: 0, vy: 260, life: 0.2 }];
    s.enemyBullets = [{ x: 30, y: 40, vx: 0, vy: 110, life: 0.5 }];
    s.effects = [{ type: 'poof', x: 50, y: 50, angle: 0, age: 0, life: 0.35 }];
    die(s);
    go(s, 0.1);
    assert.between(s.bullets[0].y, 50, 75, 'bullet y');
    assert.between(s.enemyBullets[0].y, 45, 60, 'enemy bullet y');
    go(s, 1);
    assert.same([s.bullets.length, s.enemyBullets.length, s.effects.length], [0, 0, 0]);
  });

  test('death: Space restarts in place at floor 1, but only after 0.8 s', () => {
    const s = mini(5, 4);
    const was = { state: s, player: s.player, contents: JSON.stringify(contents(s)) };
    s.hasKey = true;
    s.doors[0].open = true;
    s.stairs = { x: 536, y: 104 };
    s.pickups = [{ type: 'heart', x: 300, y: 100 }];
    s.enemyBullets = [{ x: 300, y: 40, vx: 1, vy: 0, life: 3 }];
    die(s);
    go(s, 0.7);
    D.step(s, input(s, { action: true }), 1 / 60);
    go(s, 0.5);
    assert.eq(s.mode, 'dead', 'mode after an early press');
    D.step(s, input(s, { action: true }), 1 / 60);
    assert.same([s.mode, s.floor, s.deadTime, s.hasKey, s.stairs, s.pickups, s.enemyBullets, s.bullets],
      ['play', 1, 0, false, null, [], [], []]);
    assert.same([s.player.x, s.player.y, s.player.hp, s.player.hurt], [72, 104, 6, 0], 'player');
    assert.eq(s.player, was.player, 'same player object');
    assert.eq(s.doors[0].open, false, 'door open');
    assert.ok(JSON.stringify(contents(s)) !== was.contents, 'same contents');
    for (const e of s.enemies) assert.eq(e.maxHp, { slime: 3, skeleton: 3, bat: 1, boss: 60 }[e.type], `${e.type} hp`);
    go(s, 0.5, { right: true });
    assert.ok(s.player.x > 100, 'the player cannot move after a restart');
  });

  test('death: without Space nothing restarts, and Space while playing does nothing', () => {
    const s = empty();
    go(s, 0.5, { action: true });
    assert.same([s.mode, s.floor, s.time > 0.4], ['play', 1, true]);
    die(s);
    go(s, 5);
    assert.eq(s.mode, 'dead');
  });

  test('death: several hits in one step still kill only once and leave no debt', () => {
    const s = empty();
    s.player.hp = 1;
    D.spawnEnemy(s, 'slime', 76, 104, { awake: true });
    D.spawnEnemy(s, 'bat', 70, 104, { awake: true });
    s.enemyBullets = [0, 1, 2].map((i) => ({ x: 70 + i, y: 104, vx: 110, vy: 0, life: 3 }));
    D.step(s, input(s, { shots: 3, right: true }), 0.1);
    assert.same([s.mode, s.player.hp], ['dead', 0]);
    go(s, 1);
    D.step(s, input(s, { action: true }), 1 / 60);
    go(s, 0.5);
    assert.same([s.mode, s.player.hp], ['play', 6], 'after the restart');
  });

  test('death: a sandbox without rooms can die and restart too', () => {
    const s = start(room(8, 8, 3, 3));
    die(s);
    go(s, 1);
    D.step(s, input(s, { action: true }), 1 / 60);
    assert.same([s.mode, s.player.hp], ['play', 6]);
  });

  // ---- Space ----
  // keyDown's return value for Space is left open: input.test.js says it is not handled, the plan says it is.
  const ORIGIN = { x: 0, y: 0 };
  test('input: Space gives one action per press, ignoring key repeat', () => {
    const inp = D.createInput();
    const action = () => inp.take(ORIGIN).action;
    assert.eq(action(), false, 'before');
    inp.keyDown('Space');
    assert.eq(action(), true, 'pressed');
    assert.eq(action(), false, 'taken');
    for (let i = 0; i < 5; i++) inp.keyDown('Space');
    assert.eq(action(), false, 'repeating');
    inp.keyUp('Space');
    assert.eq(action(), false, 'released');
    inp.keyDown('Space');
    inp.keyUp('Space');
    assert.eq(action(), true, 'pressed and released between frames');
  });

  test('input: blur drops a waiting Space, and other keys are no action', () => {
    const inp = D.createInput();
    inp.keyDown('Space');
    inp.blur();
    assert.eq(inp.take(ORIGIN).action, false, 'after blur');
    inp.keyDown('KeyW');
    inp.keyDown('Enter');
    inp.mouseDown(0);
    const got = inp.take(ORIGIN);
    assert.same([got.action, got.up, got.shots], [false, true, 1]);
    inp.keyUp('Space');
    inp.keyDown('Space');
    assert.eq(inp.take(ORIGIN).action, true, 'a new press after blur');
  });

  test('input: Space held across death does not restart until pressed again', () => {
    const s = empty();
    const inp = D.createInput();
    const frame = () => D.step(s, inp.take(ORIGIN), 1 / 60);
    inp.keyDown('Space');
    frame();
    die(s);
    for (let i = 0; i < 90; i++) { inp.keyDown('Space'); frame(); }
    assert.eq(s.mode, 'dead', 'mode while held');
    inp.keyUp('Space');
    inp.keyDown('Space');
    frame();
    assert.eq(s.mode, 'play', 'mode after a new press');
  });

  // ---- the whole loop ----
  // The last few floods, since goals rarely change from step to step.
  let floods = [];
  function route(s, from, throughDoors) {
    const t = tileOf(from);
    const key = [t.x, t.y, !!throughDoors, s.doors.map((d) => d.open)].join();
    let hit = floods.find((f) => f.map === s.map && f.key === key);
    if (!hit) {
      hit = { map: s.map, key, field: flood(s, from, throughDoors) };
      floods = [hit, ...floods.slice(0, 7)];
    }
    return hit.field;
  }
  // Arrow keys that walk the shortest way to a pixel position.
  function walkTo(s, goal, throughDoors) {
    const p = s.player;
    const { cols } = s.map;
    const field = route(s, goal, throughDoors);
    const t = tileOf(p);
    let next = goal;
    const here = field[t.y * cols + t.x];
    for (const [dx, dy] of here > 0 ? [[1, 0], [-1, 0], [0, 1], [0, -1]] : []) {
      if (field[(t.y + dy) * cols + t.x + dx] === here - 1) next = { x: (t.x + dx) * 16 + 8, y: (t.y + dy) * 16 + 8 };
    }
    return { right: next.x > p.x + 1.5, left: next.x < p.x - 1.5, down: next.y > p.y + 1.5, up: next.y < p.y - 1.5 };
  }
  function clearShot(s, e) {
    const n = Math.ceil(dist(s.player, e) / 4);
    for (let i = 1; i <= n; i++) {
      if (D.solidAt(s, s.player.x + (e.x - s.player.x) * i / n, s.player.y + (e.y - s.player.y) * i / n, 'bullet')) return false;
    }
    return true;
  }
  // Closest place to stand to a position, as a pixel centre.
  function standNear(s, e) {
    const field = route(s, s.player);
    let best = null;
    field.forEach((d, i) => {
      if (d < 0) return;
      const c = { x: (i % s.map.cols) * 16 + 8, y: Math.floor(i / s.map.cols) * 16 + 8 };
      if (!best || dist(c, e) < dist(best, e)) best = c;
    });
    return best;
  }

  test('loop: carrier, key, door, boss, stairs, floor 2, with real input in the dungeon', () => {
    for (const seed of [1, 2]) {
      const s = D.createRun({ seed, map: dungeon() });
      let shot = 0;
      // Plays until done(), walking and shooting as plan() says.
      const until = (name, seconds, plan, done) => {
        goSafe(s, seconds, () => {
          const { goal, foe, through, action } = plan();
          const over = Object.assign(walkTo(s, goal, through), action && { action });
          if (foe && dist(foe, s.player) < 200 && clearShot(s, foe) && shot++ % 6 === 0) over.shots = 1;
          if (foe) Object.assign(over, { aimX: foe.x, aimY: foe.y });
          return over;
        }, () => (done() ? false : undefined), 1 / 30);
        assert.ok(done(), `seed ${seed}: ${name} took more than ${seconds} s`);
      };
      const boss = s.enemies.find((e) => e.type === 'boss');
      const holder = carrier(s);
      until('killing the carrier', 180, () => ({ goal: standNear(s, holder), foe: holder }), () => !s.enemies.includes(holder));
      until('taking the key', 60, () => ({ goal: keys(s)[0] || s.player }), () => s.hasKey);
      assert.eq(boss.awake, false, `seed ${seed}: boss awake behind its door`);
      until('opening the door', 90, () => ({ goal: s.map.stairs, through: true }), () => s.doors.every((d) => d.open));
      until('killing the boss', 180, () => ({ goal: standNear(s, boss), foe: boss }), () => !s.enemies.includes(boss));
      assert.ok(s.stairs, `seed ${seed}: no stairs`);
      until('taking the stairs', 60, () => ({ goal: s.map.stairs, action: D.nearStairs(s) }), () => s.floor === 2);
      assert.same([s.player.x, s.player.y, s.hasKey, s.stairs, s.mode], [s.map.spawn.x, s.map.spawn.y, false, null, 'play']);
      assert.ok(s.doors.every((d) => !d.open), `seed ${seed}: doors open on floor 2`);
      assert.ok(s.enemies.length >= 8, `seed ${seed}: floor 2 is empty`);
    }
  });
})();
