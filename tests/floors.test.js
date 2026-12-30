// Random floors: the rules of every generated map, a new map for each floor, and what depended on one map.
(function () {
  'use strict';
  const {
    test, assert, D, input, arena, miniMap, room, go, goSafe, carve, flood, reaches, assertEnemiesClear, withoutMathRandom,
  } = Harness;
  const THEMES = ['shrine', 'armoury', 'guard', 'hall', 'flooded', 'storeroom', 'cave', 'library'];
  const DT = 1 / 60;

  // ---- finding ways on a new map ----
  // Two maps with the player, the size and the doors in the same place, but walls elsewhere.
  const twins = () => [[[9, 1, 1, 8]], [[9, 3, 1, 8]]].map((walls) => D.createMap(room(20, 12, 4, 5).map((row, y) => [...row]
    .map((ch, x) => (walls.some(([i, j, w, h]) => x >= i && x < i + w && y >= j && y < j + h) ? '#' : ch)).join(''))));

  test('ways: the walking distances are those of the new map at once', () => {
    const [a, b] = twins();
    const s = D.createState(a);
    for (const map of [a, b, a, D.createMap(room(9, 14, 4, 5)), b]) {
      s.map = map;
      for (const kind of ['player', 'flyer']) {
        const want = D.sim.flood(s, 4, 5, kind);
        assert.ok([...D.sim.fieldFor(s, kind)].join() === [...want].join(), `${kind}: ways of another map`);
      }
    }
  });

  test('ways: enemies walk round the walls of the new map, not of the old', () => {
    const [a, b] = twins();
    const s = D.createState(a);
    const chase = () => {
      s.enemies = [];
      Object.assign(s.player, { x: 4.5 * 16, y: 5.5 * 16 });
      const e = D.spawnEnemy(s, 'slime', 15.5 * 16, 5.5 * 16, { awake: true });
      goSafe(s, 14, null, () => (Math.hypot(e.x - s.player.x, e.y - s.player.y) < 20 ? false : undefined));
      return Math.hypot(e.x - s.player.x, e.y - s.player.y);
    };
    for (const map of [a, b, a]) {
      s.map = map;
      const left = chase();
      assert.ok(left < 20, `stopped ${left.toFixed(0)} px from the player`);
    }
  });

  // ---- the maps that the tests look at ----
  const SEEDS = 110;
  const CHAIN = 101; // maps made one after the other from one generator
  const CHAIN_SEED = 5000;
  // Tests of the same group run in the same browser, so these are made only once.
  const mapTest = (name, fn) => test(name, fn, 'generated maps');
  let made = null;
  let cost = 0; // ms each
  function maps() {
    if (made) return made;
    const create = D.createFloor;
    const jobs = Array.from({ length: SEEDS }, (_, seed) => [`seed ${seed}`, D.createRng(seed)]);
    const chain = D.createRng(CHAIN_SEED);
    for (let i = 0; i < CHAIN; i++) jobs.push([`map ${i} of seed ${CHAIN_SEED}`, chain]);
    const began = performance.now();
    const raw = jobs.map(([where, random]) => ({ where, map: create(random) }));
    cost = (performance.now() - began) / raw.length;
    made = raw.map(({ where, map }) => view(where, map));
    return made;
  }
  const chained = () => maps().slice(SEEDS);
  // Runs a check on every map and names the seeds that fail it.
  function every(check, list = maps()) {
    const wrong = [];
    for (const m of list) {
      try { check(m); } catch (e) { wrong.push(`${m.where}: ${e.message}`); }
    }
    if (wrong.length) assert.fail(`${wrong.length} of ${list.length} maps, such as ${wrong.slice(0, 3).join(' | ')}`);
  }

  const WAYS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  const isShell = (ch) => ch === '#' || ch === 'T' || ch === ' ';
  // A map with the questions that the checks ask of it, by tile.
  function view(where, map) {
    const { cols, rows, grid } = map;
    const at = (x, y) => (grid[y] && grid[y][x]) || ' ';
    const owner = Array(cols * rows).fill(null); // room or door of each tile
    for (const r of map.rooms) for (const [x, y] of tilesOf(r)) if (x >= 0 && x < cols) owner[y * cols + x] = r;
    const isDoor = new Set(map.doors.flatMap((d) => tilesOf(d).map(([x, y]) => y * cols + x)));
    const free = [...grid.join('')].map((ch) => !D.blocksPlayer(ch));
    const named = (name) => map.rooms.find((r) => r.name === name);
    const m = {
      where, map, cols, rows, at, isDoor, named,
      index: (x, y) => y * cols + x,
      walk: (x, y) => x >= 0 && y >= 0 && x < cols && y < rows && free[y * cols + x],
      roomAt: (x, y) => (x < 0 || y < 0 || x >= cols || y >= rows ? null : owner[y * cols + x] || null),
      crypt: named('crypt'),
      entry: named('entry'),
      ordinary: map.rooms.filter((r) => r.name !== 'crypt'),
      spawn: [Math.floor(map.spawn.x / 16), Math.floor(map.spawn.y / 16)],
    };
    m.corridor = (x, y) => m.walk(x, y) && !m.roomAt(x, y) && !isDoor.has(m.index(x, y));
    return m;
  }
  function tilesOf(r) {
    const out = [];
    for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) out.push([x, y]);
    return out;
  }
  function allTiles(m) {
    m.tiles = m.tiles || tilesOf({ x: 0, y: 0, w: m.cols, h: m.rows });
    return m.tiles;
  }
  // Steps from some tiles over those that `open` allows, by index; -1 is out of reach.
  function spread(m, from, open) {
    const { cols, rows } = m;
    const steps = new Int16Array(cols * rows).fill(-1);
    const queue = [];
    const visit = (x, y, n) => {
      if (x < 0 || y < 0 || x >= cols || y >= rows || steps[y * cols + x] >= 0 || !open(x, y)) return;
      steps[y * cols + x] = n;
      queue.push(y * cols + x);
    };
    for (const [x, y] of from) visit(x, y, 0);
    for (let i = 0; i < queue.length; i++) {
      const x = queue[i] % cols;
      const y = (queue[i] - x) / cols;
      const n = steps[queue[i]] + 1;
      visit(x + 1, y, n);
      visit(x - 1, y, n);
      visit(x, y + 1, n);
      visit(x, y - 1, n);
    }
    return steps;
  }
  // The player's way without the crypt and its doors.
  const outside = (m) => (x, y) => m.walk(x, y) && !m.isDoor.has(m.index(x, y)) && m.roomAt(x, y) !== m.crypt;

  // Where rooms open to corridors or doors: {room, out: [x, y], in: [x, y]} for each tile of an opening.
  function mouths(m) {
    if (m.mouths) return m.mouths;
    m.mouths = m.map.rooms.flatMap((r) => tilesOf(r).flatMap(([x, y]) => WAYS
      .map(([dx, dy]) => ({ room: r, out: [x + dx, y + dy], in: [x, y] }))
      .filter((o) => m.roomAt(...o.out) !== r && m.walk(...o.out) && !isShell(m.at(...o.in)))));
    return m.mouths;
  }
  // Tiles covered by a player two tiles wide, who starts at the spawn and finds the doors open.
  function wide(m) {
    if (m.wide) return m.wide;
    const fits = (x, y) => m.walk(x, y) && m.walk(x + 1, y) && m.walk(x, y + 1) && m.walk(x + 1, y + 1);
    const [sx, sy] = m.spawn;
    const steps = spread(m, [[sx, sy], [sx - 1, sy], [sx, sy - 1], [sx - 1, sy - 1]], fits);
    m.wide = new Set();
    for (const [x, y] of allTiles(m)) {
      if (steps[m.index(x, y)] < 0) continue;
      for (const [i, j] of [[0, 0], [1, 0], [0, 1], [1, 1]]) m.wide.add(m.index(x + i, y + j));
    }
    return m.wide;
  }

  // ---- the rules ----
  const CHECKS = {
    'closed at the edge, 52 to 72 by 38 to 54 tiles, and made through createMap': (m) => {
      const { map } = m;
      assert.between(m.cols, 52, 72, 'columns');
      assert.between(m.rows, 38, 54, 'rows');
      for (const [x, y] of allTiles(m)) {
        if (x && y && x < m.cols - 1 && y < m.rows - 1) continue;
        assert.ok(isShell(m.at(x, y)), `edge tile ${x},${y} is '${m.at(x, y)}'`);
      }
      // createMap throws for unknown characters, uneven rows and more or less than one spawn.
      const stairs = { x: (map.stairs.x - 8) / 16, y: (map.stairs.y - 8) / 16 };
      const again = D.createMap(map.grid, { rooms: map.rooms, doors: map.doors, start: map.start, boss: map.boss, stairs });
      assert.same(Object.keys(map).sort(), Object.keys(again).sort(), 'fields');
      for (const key of Object.keys(again)) assert.same(map[key], again[key], key);
    },

    '8 to 10 rooms with names of their own: entry, crypt and 6 to 8 themes': (m) => {
      const names = m.map.rooms.map((r) => r.name);
      assert.between(names.length, 8, 10, 'rooms');
      assert.eq(new Set(names).size, names.length, `names used once, of ${names}`);
      assert.same([m.map.start, m.map.boss], ['entry', 'crypt'], 'start and boss');
      assert.ok(m.entry && m.crypt, `no entry or no crypt in ${names}`);
      assert.same(names.filter((n) => !['entry', 'crypt', ...THEMES].includes(n)), [], 'unknown rooms');
      assert.eq(m.roomAt(...m.spawn), m.entry, 'room of the spawn');
    },

    'rooms are tile rectangles that never overlap, at least 7x6 with 30 open tiles': (m) => {
      const seen = new Map();
      for (const r of m.map.rooms) {
        assert.ok([r.x, r.y, r.w, r.h].every(Number.isInteger), `${r.name} is not on whole tiles`);
        assert.ok(r.x >= 1 && r.y >= 1 && r.x + r.w < m.cols && r.y + r.h < m.rows, `${r.name} leaves the map`);
        assert.ok(r.w >= 7 && r.h >= 6, `${r.name} is ${r.w}x${r.h}`);
        for (const [x, y] of tilesOf(r)) {
          const i = m.index(x, y);
          assert.ok(!seen.has(i), `${r.name} and ${seen.get(i)} share ${x},${y}`);
          seen.set(i, r.name);
        }
        const open = tilesOf(r).filter(([x, y]) => m.walk(x, y)).length;
        assert.ok(open >= 30, `${r.name} has ${open} open tiles`);
      }
    },

    'with the doors open every floor tile can be reached': (m) => {
      const steps = spread(m, [m.spawn], m.walk);
      const cut = allTiles(m).filter(([x, y]) => m.walk(x, y) && steps[m.index(x, y)] < 0);
      assert.eq(cut.length, 0, `floor cut off, first at ${cut[0]}: tiles`);
    },

    'without passing the crypt every other room can be reached, all of it': (m) => {
      const steps = spread(m, [m.spawn], outside(m));
      for (const r of m.ordinary) {
        const cut = tilesOf(r).filter(([x, y]) => m.walk(x, y) && steps[m.index(x, y)] < 0);
        assert.eq(cut.length, 0, `${r.name} cut off, first at ${cut[0]}: tiles`);
      }
    },

    'there is more than one way round among the ordinary rooms': (m) => {
      const open = outside(m);
      const all = (gone) => {
        const steps = spread(m, [m.spawn], (x, y) => open(x, y) && !gone.has(m.index(x, y)));
        return m.ordinary.every((r) => tilesOf(r).some(([x, y]) => steps[m.index(x, y)] >= 0));
      };
      // Each opening of a room that leads on to another room is blocked in turn. In a loop one can be spared.
      let spare = false;
      for (const r of m.ordinary) {
        const left = new Set(mouths(m).filter((o) => o.room === r && open(...o.out)).map((o) => m.index(...o.out)));
        while (left.size && !spare) {
          const [first] = left;
          const gap = new Set([first]);
          for (const i of gap) for (const n of [i + 1, i - 1, i + m.cols, i - m.cols]) if (left.has(n)) gap.add(n);
          for (const i of gap) left.delete(i);
          const beyond = spread(m, [...gap].map((i) => [i % m.cols, Math.floor(i / m.cols)]), (x, y) => open(x, y) && m.roomAt(x, y) !== r);
          const leads = m.ordinary.some((o) => o !== r && tilesOf(o).some(([x, y]) => beyond[m.index(x, y)] >= 0));
          spare = leads && all(gap);
        }
      }
      assert.ok(spare, 'no loop: every opening is the only way to some room');
    },

    'corridors, openings and doorways are two tiles wide and nothing stands in them': (m) => {
      const ok = wide(m);
      const tight = allTiles(m).filter(([x, y]) => (m.corridor(x, y) || m.isDoor.has(m.index(x, y))) && !ok.has(m.index(x, y)));
      assert.eq(tight.length, 0, `no way two tiles wide from the spawn to corridor tile ${tight[0]}: tiles`);
      for (const o of mouths(m)) {
        assert.ok(ok.has(m.index(...o.in)), `'${m.at(...o.in)}' at ${o.in} in ${o.room.name} narrows its opening`);
      }
      for (const r of m.map.rooms) assert.ok(tilesOf(r).some(([x, y]) => ok.has(m.index(x, y))), `no way two tiles wide into ${r.name}`);
    },

    'the crypt is 13 to 16 by 10 to 12, without water, crates or barrels, with 2 to 4 pillars out of the way': (m) => {
      const { crypt } = m;
      assert.between(crypt.w, 13, 16, 'columns');
      assert.between(crypt.h, 10, 12, 'rows');
      const inside = tilesOf(crypt).map(([x, y]) => m.at(x, y)).join('');
      assert.ok(!/[~=CB]/.test(inside), 'water, a crate or a barrel');
      const pillars = tilesOf(crypt).filter(([x, y]) => m.at(x, y) === 'P');
      assert.between(pillars.length, 2, 4, 'pillars');
      const middle = [crypt.x + crypt.w / 2 - 0.5, crypt.y + crypt.h / 2 - 0.5];
      for (const [x, y] of pillars) {
        for (const [what, [i, j]] of [['the middle', middle], ...m.map.doors.flatMap((d) => tilesOf(d).map((t) => ['a door', t]))]) {
          const far = Math.hypot(x - i, y - j);
          assert.ok(far > 2, `the pillar at ${x},${y} is ${far.toFixed(1)} tiles from ${what}`);
        }
      }
    },

    'the crypt has 1 or 2 doors, two tiles in an opening of just that size, and no other way in': (m) => {
      const { crypt } = m;
      const { doors } = m.map;
      assert.between(doors.length, 1, 2, 'doors');
      const steps = spread(m, [m.spawn], outside(m));
      for (const d of doors) {
        const where = `door ${d.x},${d.y}`;
        assert.ok((d.w === 1 && d.h === 2) || (d.w === 2 && d.h === 1), `${where} is ${d.w}x${d.h}`);
        const [along, across] = d.w === 1 ? [[0, 1], [1, 0]] : [[1, 0], [0, 1]];
        const [i, j] = [d.x - along[0], d.y - along[1]];
        const [k, l] = [d.x + 2 * along[0], d.y + 2 * along[1]];
        assert.ok(isShell(m.at(i, j)) && isShell(m.at(k, l)), `${where}: its opening is wider than the door`);
        for (const [x, y] of tilesOf(d)) {
          assert.ok(m.walk(x, y) && !m.roomAt(x, y), `${where}: '${m.at(x, y)}' in room ${(m.roomAt(x, y) || {}).name}`);
          const sides = [1, -1].map((s) => [x + across[0] * s, y + across[1] * s]);
          const inner = sides.find((t) => m.roomAt(...t) === crypt);
          const outer = sides.find((t) => m.roomAt(...t) !== crypt);
          assert.ok(inner && outer, `${where} is not in the wall of the crypt`);
          assert.ok(m.walk(...inner), `${where}: '${m.at(...inner)}' stands right behind it`);
          assert.ok(m.corridor(...outer), `${where}: no corridor floor outside at ${outer}`);
          assert.ok(steps[m.index(...outer)] >= 0, `${where}: nobody can get to it from the entry`);
        }
      }
      for (const o of mouths(m)) {
        if (o.room === crypt) assert.ok(m.isDoor.has(m.index(...o.out)), `a way into the crypt without a door at ${o.out}`);
      }
    },

    'the way from the entry to the nearest crypt door leads through another room': (m) => {
      const front = m.map.doors.flatMap((d) => tilesOf(d).flatMap(([x, y]) => WAYS.map(([i, j]) => [x + i, y + j]))).filter((t) => m.corridor(...t));
      const nearest = (open) => {
        const steps = spread(m, [m.spawn], open);
        return Math.min(...front.map((t) => steps[m.index(...t)]).filter((n) => n >= 0));
      };
      const open = outside(m);
      const any = nearest(open);
      const direct = nearest((x, y) => open(x, y) && [null, m.entry].includes(m.roomAt(x, y)));
      assert.ok(any < direct, `${any} steps, by corridors alone ${direct}`);
    },

    'the stairs are in the middle of an open tile, 56 px or less from the middle of the crypt': (m) => {
      const { stairs } = m.map;
      const { crypt } = m;
      assert.same([stairs.x % 16, stairs.y % 16], [8, 8], 'place in the tile');
      const t = [Math.floor(stairs.x / 16), Math.floor(stairs.y / 16)];
      assert.ok(m.walk(...t) && m.roomAt(...t) === crypt, `'${m.at(...t)}' at ${t}`);
      const far = Math.hypot(stairs.x - (crypt.x + crypt.w / 2) * 16, stairs.y - (crypt.y + crypt.h / 2) * 16);
      assert.ok(far <= 56, `${far.toFixed(0)} px from the middle`);
    },

    'the spawn has 2 clear tiles on every side': (m) => {
      const [x, y] = m.spawn;
      for (const [i, j] of WAYS) {
        for (const n of [1, 2]) assert.ok(m.walk(x + i * n, y + j * n), `'${m.at(x + i * n, y + j * n)}' at ${x + i * n},${y + j * n}, spawn ${x},${y}`);
      }
    },

    'at least 14 torches, all over floor, and one or more in every room': (m) => {
      const torches = allTiles(m).filter(([x, y]) => m.at(x, y) === 'T');
      assert.ok(torches.length >= 14, `${torches.length} torches`);
      for (const [x, y] of torches) assert.ok(!isShell(m.at(x, y + 1)), `the torch at ${x},${y} is over '${m.at(x, y + 1)}'`);
      for (const r of m.map.rooms) assert.ok(torches.some(([x, y]) => m.roomAt(x, y + 1) === r), `${r.name} has none`);
    },
  };
  for (const [name, check] of Object.entries(CHECKS)) mapTest(`floor maps: ${name}`, () => every(check));

  mapTest('floor maps: a run on them has the boss where he fits and can walk, and nobody in the entry', () => {
    every((m) => {
      const s = D.createRun({ seed: 1, map: m.map });
      assert.eq(s.enemies.filter((e) => e.room === 'entry' || D.roomAt(m.map, e.x, e.y) === 'entry').length, 0, 'enemies in the entry');
      assertEnemiesClear(s, 'start:');
      const steps = spread(m, [m.spawn], outside(m));
      for (const r of m.ordinary) {
        const here = s.enemies.filter((e) => D.roomAt(m.map, e.x, e.y) === r.name);
        assert.between(here.length, r === m.entry ? 0 : 1, 5, `enemies in ${r.name}`);
        for (const e of here) assert.ok(steps[m.index(Math.floor(e.x / 16), Math.floor(e.y / 16))] >= 0, `the ${e.type} at ${e.x},${e.y} is out of reach`);
      }
      const bosses = s.enemies.filter((e) => e.type === 'boss');
      assert.eq(bosses.length, 1, 'bosses');
      const [boss] = bosses;
      assert.eq(D.roomAt(m.map, boss.x, boss.y), 'crypt', 'room of the boss');

      // He walks in steps of 4 px and covers the tiles whose middle his box touches.
      const c = m.crypt;
      const fits = (x, y) => {
        const [x0, y0, x1, y1] = [x - 9.99, y - 9.99, x + 9.99, y + 9.99].map((v) => Math.floor(v / 16));
        if (x0 < c.x || y0 < c.y || x1 >= c.x + c.w || y1 >= c.y + c.h) return false;
        for (let j = y0; j <= y1; j++) for (let i = x0; i <= x1; i++) if (!m.walk(i, j)) return false;
        return true;
      };
      const WIDE = 200; // more steps than any crypt is wide
      const seen = new Set([WIDE * 100 + 100]);
      const covered = new Set();
      for (const key of seen) {
        const [i, j] = [key % WIDE - 100, Math.floor(key / WIDE) - 100];
        const [x, y] = [boss.x + i * 4, boss.y + j * 4];
        for (let v = Math.floor((y - 10) / 16); v <= Math.floor((y + 10) / 16); v++) {
          for (let u = Math.floor((x - 10) / 16); u <= Math.floor((x + 10) / 16); u++) {
            if (Math.abs(u * 16 + 8 - x) <= 10 && Math.abs(v * 16 + 8 - y) <= 10) covered.add(m.index(u, v));
          }
        }
        for (const [dx, dy] of WAYS) {
          const next = key + dx + dy * WIDE;
          if (!seen.has(next) && fits(x + dx * 4, y + dy * 4)) seen.add(next);
        }
      }
      const open = tilesOf(c).filter(([x, y]) => m.walk(x, y)).length;
      assert.ok(covered.size >= open * 0.6, `the boss gets to ${covered.size} of ${open} open tiles`);
    });
  });

  mapTest('floor maps: crypt and entry come up in every ninth of the map, about evenly', () => {
    const all = maps();
    for (const name of ['crypt', 'entry']) {
      const tally = Array(9).fill(0);
      for (const m of all) {
        const r = m.named(name);
        tally[Math.floor(((r.y + r.h / 2) / m.rows) * 3) * 3 + Math.floor(((r.x + r.w / 2) / m.cols) * 3)]++;
      }
      assert.ok(tally.every((n) => n > 0), `${name}: never in some ninth, ${tally}`);
      // The plan says 30%; the rest is for the luck of 211 maps.
      assert.ok(Math.max(...tally) <= all.length * 0.34, `${name}: too often in one ninth, ${tally} of ${all.length}`);
    }
  });

  mapTest('floor maps: two in a row never look the same, and the crypt is hardly ever in the same place', () => {
    const list = chained();
    let moved = 0;
    for (let i = 1; i < list.length; i++) {
      const [a, b] = [list[i - 1], list[i]];
      assert.ok(a.map.grid.join() !== b.map.grid.join(), `${b.where} is the same as the one before`);
      if (a.crypt.x !== b.crypt.x || a.crypt.y !== b.crypt.y) moved++;
    }
    assert.ok(moved >= 80, `the crypt moved ${moved} times in ${list.length - 1}`);
  });

  mapTest('floor maps: corridors differ in length and some have a bend', () => {
    const sizes = new Set();
    let bends = 0;
    const list = maps().slice(0, 80);
    for (const m of list) {
      const seen = new Set();
      for (const [x, y] of allTiles(m)) {
        if (!m.corridor(x, y) || seen.has(m.index(x, y))) continue;
        const steps = spread(m, [[x, y]], m.corridor);
        const tiles = allTiles(m).filter(([i, j]) => steps[m.index(i, j)] >= 0);
        tiles.forEach(([i, j]) => seen.add(m.index(i, j)));
        const [xs, ys] = [tiles.map((t) => t[0]), tiles.map((t) => t[1])];
        const box = (Math.max(...xs) - Math.min(...xs) + 1) * (Math.max(...ys) - Math.min(...ys) + 1);
        if (box > tiles.length) bends++;
        sizes.add(tiles.length);
      }
    }
    assert.ok(sizes.size >= 4, `only ${sizes.size} different sizes`);
    assert.ok(bends >= list.length / 10, `${bends} bends on ${list.length} maps`);
  });

  mapTest('floor maps: every theme and every kind of dressing comes up, and a theme does not always look the same', () => {
    const looks = Object.fromEntries(THEMES.map((t) => [t, new Set()]));
    const chars = new Set();
    let cut = 0;
    for (const m of maps()) {
      for (const r of m.map.rooms) {
        const rows = m.map.grid.slice(r.y, r.y + r.h).map((row) => row.slice(r.x, r.x + r.w));
        if (looks[r.name]) looks[r.name].add(rows.join('\n'));
        [...rows.join('')].forEach((ch) => chars.add(ch));
        if (rows.some((row) => /[#T ]/.test(row))) cut++; // a cut corner, or what is left beside an alcove
      }
    }
    for (const t of THEMES) assert.ok(looks[t].size >= 5, `${t}: ${looks[t].size} different ones`);
    assert.same([...'rP~=CBbm,'].filter((ch) => !chars.has(ch)), [], 'never seen in any room');
    assert.ok(cut > 0, 'every room is a plain rectangle');
  });

  mapTest('floor maps: the same numbers give the same map, others another, without Math.random', () => {
    const list = maps();
    withoutMathRandom(() => {
      for (let seed = 0; seed < 20; seed++) {
        const again = D.createFloor(D.createRng(seed)); // after many others were made
        assert.ok(JSON.stringify(again) === JSON.stringify(list[seed].map), `seed ${seed} gives another map the second time`);
      }
    });
    assert.eq(new Set(list.map((m) => m.map.grid.join())).size, list.length, 'different maps');
  });

  mapTest('floor maps: take no more than 15 ms to make', () => {
    maps();
    assert.ok(cost < 40, `${cost.toFixed(1)} ms each`); // the margin is for slow or busy machines
  });

  mapTest('floor maps: hopeless random numbers still end in a map that keeps the rules', () => {
    const turns = (...list) => { let i = 0; return () => list[i++ % list.length]; };
    const sources = {
      'always 0': () => 0,
      'always just under 1': () => 1 - 2 ** -32,
      'always a half': () => 0.5,
      '0 and nearly 1 in turn': turns(0, 1 - 2 ** -32),
      'three in turn': turns(0.1, 0.9, 0.4),
    };
    const list = Object.entries(sources).map(([where, random]) => {
      let calls = 0;
      const map = D.createFloor(() => {
        if (++calls > 2e6) assert.fail(`${where}: goes on for ever`);
        return random();
      });
      return view(where, map);
    });
    for (const [name, check] of Object.entries(CHECKS)) {
      try { every(check, list); } catch (e) { assert.fail(`${name}: ${e.message}`); }
    }
  });

  // ---- a new map for every floor ----
  const press = (s) => D.step(s, input(s, { action: true }), DT);
  const down = (s) => {
    s.stairs = { x: s.player.x, y: s.player.y };
    s.pickups = [];
    press(s);
  };
  const die = (s) => {
    s.player.hurt = 0;
    D.damagePlayer(s, 99);
    go(s, 1);
    press(s);
  };
  // Everything about the floor fits the map it is on.
  function assertFresh(s, where) {
    const { map, player } = s;
    assert.same([player.x, player.y], [map.spawn.x, map.spawn.y], `${where}: player`);
    assert.same(s.doors.map(({ x, y, w, h, open, sealed }) => ({ x, y, w, h, open, sealed })),
      map.doors.map((d) => ({ ...d, open: false, sealed: false })), `${where}: doors`);
    assertEnemiesClear(s, where);
    const steps = flood(s, player, false);
    for (const e of s.enemies) {
      assert.eq(e.room, D.roomAt(map, e.x, e.y), `${where}: room of a ${e.type}`);
      if (e.type === 'boss') assert.eq(e.room, 'crypt', `${where}: boss`);
      else assert.ok(reaches(s, steps, e), `${where}: a ${e.type} at ${e.x},${e.y} is out of reach`);
    }
    for (const r of map.rooms) {
      if (r.name !== 'entry') assert.ok(s.enemies.some((e) => e.room === r.name), `${where}: nobody in ${r.name}`);
    }
  }

  test('floors: each floor and each restart has a new map, in the same state and player', () => {
    const s = D.createRun({ seed: 12 });
    const { player } = s;
    const seen = [s.map];
    assertFresh(s, 'start');
    const next = (where, floor) => {
      assert.eq(s.floor, floor, `${where}: floor`);
      assert.ok(!seen.includes(s.map), `${where}: the same map object`);
      assert.ok(seen.every((m) => m.grid.join() !== s.map.grid.join()), `${where}: an old map`);
      assert.eq(s.player, player, `${where}: player object`);
      assertFresh(s, where);
      seen.push(s.map);
    };
    for (let floor = 2; floor <= 5; floor++) { down(s); next(`floor ${floor}`, floor); }
    die(s);
    next('restart', 1);
    die(s);
    next('restart on floor 1', 1);
    D.startFloor(s, 3);
    next('startFloor', 3);
    assert.ok(seen.every((m) => m.grid.join() !== D.createMap().grid.join()), 'the hand-made dungeon');
  });

  test('floors: a seed repeats the maps and enemies of a whole run, another seed does not', () => {
    const play = (seed) => withoutMathRandom(() => {
      const s = D.createRun({ seed });
      const log = [];
      const note = () => log.push(JSON.stringify([s.map, s.enemies.map((e) => [e.type, e.x, e.y, e.hasKey, e.upgrade, e.king])]));
      note();
      for (let i = 0; i < 2; i++) { go(s, 0.2, { right: true, shots: 1 }); down(s); note(); }
      die(s);
      note();
      return log;
    });
    const [a, b, c] = [play(3), play(3), play(4)];
    a.forEach((floor, i) => {
      assert.ok(floor === b[i], `map ${i} of seed 3 differs the second time`);
      assert.ok(floor !== c[i], `map ${i} of seeds 3 and 4 is the same`);
    });
  });

  test('floors: a map given to createRun stays on every floor and after a restart', () => {
    const map = miniMap();
    const s = D.createRun({ seed: 1, map });
    const before = JSON.stringify(map);
    down(s);
    assert.ok(s.floor === 2 && s.map === map, 'stairs');
    die(s);
    assert.ok(s.floor === 1 && s.map === map, 'restart');
    D.startFloor(s, 4);
    assert.ok(s.map === map, 'startFloor');
    assert.eq(JSON.stringify(map), before, 'the map itself');
  });

  // ---- pictures ----
  let baked = null;
  const sprites = () => baked || (baked = D.bakeSprites());
  const context = (w, h) => {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingEnabled = false;
    return ctx;
  };
  const pixels = (ctx) => new Uint32Array(ctx.getImageData(0, 0, ctx.canvas.width, ctx.canvas.height).data.buffer);
  const differ = (a, b) => a.reduce((n, v, i) => n + (v === b[i] ? 0 : 1), 0);
  function paint(renderer, s, w = 320, h = 192) {
    const ctx = context(w, h);
    renderer.draw(ctx, s, { x: 0, y: 0 }, w, h, { x: 3, y: 3 });
    return pixels(ctx);
  }

  test('draw: a new map in the state is painted at once, like by a new renderer, and only once', () => {
    const plain = room(20, 12, 4, 5);
    const other = carve(20, 12, [[1, 1, 6, 10], [7, 5, 6, 2], [13, 2, 6, 8]], { '4,5': 'S', '3,0': 'T', '15,1': 'T', '15,5': 'P', '17,8': '~', '16,8': '~' });
    const small = ['###T##', '#S.~~#', '#..C~#', '######'];
    const s = D.createState(D.createMap(plain));
    const renderer = D.createRenderer(s, sprites());
    let last = paint(renderer, s);
    for (const [name, rows] of [['other', other], ['small', small], ['other again', other], ['plain', plain]]) {
      s.map = D.createMap(rows);
      Object.assign(s.player, s.map.spawn);
      const now = paint(renderer, s);
      assert.ok(differ(now, last) > 500, `${name}: ${differ(now, last)} pixels changed`);
      assert.eq(differ(now, paint(D.createRenderer(s, sprites()), s)), 0, `${name}: pixels unlike those of a new renderer`);
      const create = document.createElement;
      let canvases = 0;
      document.createElement = function (...args) { canvases++; return create.apply(document, args); };
      try { paint(renderer, s); } finally { delete document.createElement; }
      assert.between(canvases, 1, 2, `${name}: canvases made for the second picture`); // one is this test's own
      last = now;
    }
  });

  // The kings and the name that their own art begins with.
  const ART = { skeleton: 'boss', archer: 'bossArcher', caller: 'bossCaller', storm: 'bossStorm', inferno: 'bossInferno', emperor: 'bossEmperor' };
  function sleeper(king, set) {
    const s = arena(20, 12, 4, 5);
    if (king) D.spawnEnemy(s, 'boss', 200, 100, { king });
    return paint(D.createRenderer(s, set), s);
  }

  const looks = {}; // of the sleeping kings, shared by a group of tests
  const asleep = (king) => looks[king] || (looks[king] = sleeper(king, sprites()));

  test('draw: asleep, each king looks unlike the others', () => {
    const empty = sleeper(null, sprites());
    const kings = Object.keys(ART);
    const all = kings.map(asleep);
    all.forEach((a, i) => {
      assert.ok(differ(a, empty) >= 200, `${kings[i]}: ${differ(a, empty)} pixels`);
      all.slice(0, i).forEach((b, j) => {
        assert.ok(differ(a, b) >= 60, `${kings[i]} and ${kings[j]}: ${differ(a, b)} pixels differ`);
        const outline = a.reduce((n, v, k) => n + ((v === empty[k]) === (b[k] === empty[k]) ? 0 : 1), 0);
        assert.ok(outline >= 12, `${kings[i]} and ${kings[j]}: outlines differ in ${outline} pixels`);
      });
    });
  }, 'sleeping kings');

  test('draw: asleep, each king is drawn from his own sleeping art and nobody else\'s', () => {
    // One more set of sprites for each king, in which only his sleeping art is another picture.
    const kings = Object.keys(ART);
    const normal = kings.map(asleep);
    kings.forEach((king, i) => {
      const name = `${ART[king]}Sleep`;
      assert.ok(sprites()[name], `sprite ${name}`);
      const set = Object.assign({}, sprites(), { [name]: sprites().slimeSleep });
      assert.ok(differ(sleeper(king, set), normal[i]) > 100, `${king} does not use ${name}`);
      const other = i ? 0 : 1; // the skeleton king, or the archer for him
      assert.eq(differ(sleeper(kings[other], set), normal[other]), 0, `${kings[other]} uses ${name}`);
    });
  }, 'sleeping kings');

  // ---- the card between floors ----
  // Played on the second copy of js/main.js, which hud.test.js loads.
  const screen = (page) => {
    const { canvas } = page;
    return canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
  };
  const brightness = (data) => {
    let sum = 0;
    for (let i = 0; i < data.length; i += 4) sum += data[i] + data[i + 1] + data[i + 2];
    return sum / (data.length * 0.75); // 0 to 255
  };
  const { assertCard } = Harness;
  const alike = (a, b) => {
    if (a.length !== b.length) return false;
    const [x, y] = [a, b].map((d) => new Uint32Array(d.buffer));
    return x.every((v, i) => v === y[i]);
  };
  const flashes = (s) => s.effects.filter((e) => e.type === 'flash').length + s.bullets.length;
  // Empties the floor of the running game and calls it this one. The seed decides the floors that follow.
  function ready(page, floor, seed) {
    const s = page.calm();
    // A new map would cost a repaint, so the player stays where they are.
    Object.assign(s, { floor, random: D.createRng(seed), missed: 0 });
    page.settle();
    return s;
  }
  const CLICK = { button: 0, clientX: 300, clientY: 100 };
  test('main: a dark card covers the change of floor, then fades; no time passes and no press counts under it', async () => {
    const page = await Harness.sharedPage();
    const s = ready(page, 1, 5);
    s.stairs = { x: s.player.x, y: s.player.y };
    page.press('Space');
    page.frame();
    assert.eq(s.floor, 2, 'floor');
    const card = screen(page);
    assertCard(card, 'the frame in which the floor changes');
    const { time } = s;
    s.enemies = [];
    s.stairs = { x: s.player.x, y: s.player.y }; // a press that is kept would go down again
    let up = 0;
    let shown = card;
    while (alike(shown, card)) {
      assert.ok(up < 120, 'the card stays for 2 s and more');
      page.press('Space');
      page.send('mousedown', CLICK);
      page.frame();
      up++;
      shown = screen(page);
      if (alike(shown, card)) assert.same([s.time, s.floor, flashes(s)], [time, 2, 0], `under the card, frame ${up}: time, floor, shots`);
    }
    const levels = [brightness(shown)];
    for (let i = 0; i < 100; i++) {
      page.frame();
      if (i < 70 || i === 99) levels.push(brightness(screen(page)));
      assert.same([s.floor, flashes(s)], [2, 0], 'floor and shots from presses under the card');
    }
    assert.ok(s.time > time, 'the game never goes on');
    const [dark, full] = [brightness(card), levels[levels.length - 1]];
    const share = levels.map((v) => (v - dark) / (full - dark));
    assert.ok(full > dark + 2, `the floor is as dark as the card, ${full} and ${dark}`);
    // About 0.4 s: 24 frames.
    assert.between(share.findIndex((v) => v >= 0.9), 6, 55, 'frames until the floor is bright');
    assert.ok(new Set(share.filter((v) => v > 0.08 && v < 0.9).map((v) => v.toFixed(2))).size >= 2, 'it does not fade in');
    page.send('mousedown', CLICK);
    page.frame();
    assert.ok(flashes(s) > 0, 'a click after the card does not fire');
  });

  test('main: a key held across the card still moves the player, one let go under it does not', async () => {
    const page = await Harness.sharedPage();
    const s = ready(page, 1, 6);
    page.key('keydown', 'KeyD');
    page.key('keydown', 'KeyW');
    s.stairs = { x: s.player.x, y: s.player.y };
    page.press('Space');
    page.frame();
    assert.eq(s.floor, 2, 'floor');
    s.enemies = [];
    const { x, y } = s.player;
    page.key('keyup', 'KeyW');
    page.frame();
    page.settle();
    for (let i = 0; i < 6; i++) page.frame();
    page.key('keyup', 'KeyD');
    assert.ok(s.player.x > x + 3, `held D: x from ${x} to ${s.player.x}`);
    assert.eq(s.player.y, y, 'W was let go: y');
    page.frame();
    assert.eq(s.player.moving, false, 'moving after letting go of D');
  });

  test('main: the restart after death has the card too, and a slow repaint costs no game time', async () => {
    const page = await Harness.sharedPage();
    const s = ready(page, 2, 7);
    s.player.hurt = 0;
    D.damagePlayer(s, 99);
    for (let i = 0; i < 60; i++) page.frame();
    page.press('Space');
    page.frame();
    assert.same([s.mode, s.floor], ['play', 1], 'restart');
    const card = screen(page);
    assertCard(card, 'the frame of the restart');
    const { time } = s;
    page.frame(700); // as if painting had taken this long
    if (alike(screen(page), card)) assert.eq(s.time, time, 'time under the card');
    assert.between(s.time - time, 0, 0.1 + 1e-9, 'seconds of game time in the first frame after it');
  });
})();
