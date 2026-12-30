// QA stress tests for the random floors: checked without the generator's own helpers.
(function () {
  'use strict';
  const { test, assert, D, rng, input, dist } = Harness;
  const SOLID = new Set('#TPCB~ ');
  const STEP = 4; // px between the places looked at
  const bossOf = (s) => s.enemies.find((e) => e.type === 'boss');

  // Every place that the player's real box, 10 px wide, can be pushed to from the spawn.
  function walkable(map, doorsShut) {
    const { cols, rows, grid } = map;
    const solid = Array.from({ length: rows }, (_, y) => Array.from({ length: cols }, (__, x) => SOLID.has(grid[y][x])
      || (doorsShut && map.doors.some((d) => x >= d.x && x < d.x + d.w && y >= d.y && y < d.y + d.h))));
    const [w, h] = [(cols * 16) / STEP, (rows * 16) / STEP];
    const edges = (i) => [Math.floor((i * STEP - 4.999) / 16), Math.floor((i * STEP + 4.999) / 16)];
    const fits = (i, j) => edges(i).every((x) => edges(j).every((y) => solid[y] && solid[y][x] === false));
    const seen = new Uint8Array(w * h);
    const queue = [];
    const visit = (i, j) => {
      if (i < 0 || j < 0 || i >= w || j >= h || seen[j * w + i] || !fits(i, j)) return;
      seen[j * w + i] = 1;
      queue.push([i, j]);
    };
    visit(map.spawn.x / STEP, map.spawn.y / STEP);
    for (let n = 0; n < queue.length; n++) {
      const [i, j] = queue[n];
      visit(i + 1, j);
      visit(i - 1, j);
      visit(i, j + 1);
      visit(i, j - 1);
    }
    // Can the player get within `reach` px of a place?
    return (p, reach) => {
      const n = Math.ceil(reach / STEP);
      const [ci, cj] = [Math.round(p.x / STEP), Math.round(p.y / STEP)];
      for (let j = cj - n; j <= cj + n; j++) {
        for (let i = ci - n; i <= ci + n; i++) if (seen[j * w + i] && Math.hypot(i * STEP - p.x, j * STEP - p.y) <= reach) return true;
      }
      return false;
    };
  }

  // Everything that a floor needs to be finished.
  function assertSound(map, where) {
    const [shut, open] = [walkable(map, true), walkable(map, false)];
    assert.ok(open(map.stairs, 8), `${where}: stairs out of reach`);
    for (const room of map.rooms) {
      for (let y = room.y; y < room.y + room.h; y++) {
        for (let x = room.x; x < room.x + room.w; x++) {
          const to = room.name === map.boss ? open : shut;
          if (!SOLID.has(map.grid[y][x])) assert.ok(to({ x: x * 16 + 8, y: y * 16 + 8 }, 2), `${where}: ${room.name} tile ${x},${y} out of reach`);
        }
      }
    }
    for (const d of map.doors) assert.ok(shut({ x: (d.x + d.w / 2) * 16, y: (d.y + d.h / 2) * 16 }, 24), `${where}: a door out of reach`);
    return shut;
  }

  test('floors: with the real box of the player, key, upgrades, their drops, doors and rooms are in reach', () => {
    for (let seed = 0; seed < 50; seed++) {
      const s = D.createRun({ seed: seed + 9000, floor: 1 + (seed % 8) });
      const at = `seed ${seed + 9000}`;
      const shut = assertSound(s.map, at);
      const others = s.enemies.filter((e) => e.type !== 'boss');
      assert.same([others.filter((e) => e.hasKey).length, others.filter((e) => e.upgrade).length], [1, 3], `${at}: carriers`);
      for (const e of others) {
        assert.ok(shut(e, 6), `${at}: ${e.type} out of reach`);
        D.damageEnemy(s, e, 1e9);
      }
      for (const p of s.pickups) assert.ok(shut(p, 12), `${at}: ${p.type} out of reach`);
    }
  });

  test('floors: the plain layout, for when luck runs out, can be finished too', () => {
    let plain = 0;
    for (let seed = 0; seed < 25; seed++) {
      // The same few numbers over and over: every try goes wrong in the same way.
      const few = Array.from({ length: 2 + (seed % 5) }, rng(seed));
      let i = 0;
      const map = D.createFloor(() => few[i++ % few.length]);
      if (map.cols === 54 && map.rows === 40) plain++;
      assertSound(map, `run ${seed}`);
    }
    assert.ok(plain > 0, 'the plain layout never came up');
  });

  // DEFECT: two side by side before a gap one tile wide push each other away from it for ever.
  test('ways: two enemies that arrive at a narrow gap together both get through', () => {
    const lost = [];
    for (const [seed, x, y] of [[20904, 872, 312], [20501, 88, 664], [20747, 648, 552]]) {
      const s = D.createRun({ seed, floor: 1 + ((seed - 20000) % 8) });
      s.enemies = s.enemies.filter((e) => e.type !== 'boss');
      for (const e of s.enemies) e.awake = true;
      Object.assign(s.player, { x, y });
      const late = new Set(s.enemies);
      for (let i = 0; i < 100 * 30 && late.size > 0; i++) {
        s.player.hurt = 1;
        D.step(s, input(s), 1 / 30);
        for (const e of late) if (dist(e, s.player) < 110 && D.sim.lineClear(s, e, s.player)) late.delete(e);
      }
      for (const e of late) lost.push(`seed ${seed}: ${e.type} at ${Math.round(e.x)},${Math.round(e.y)}`);
    }
    assert.same(lost, [], 'stuck on the way for 100 s');
  });

  test('seal: whoever stands in any of the doors when they shut is put on open floor', () => {
    for (let seed = 0; seed < 100; seed++) {
      const s = D.createRun({ seed: seed + 40000, floor: 1 + (seed % 8) });
      const at = `seed ${seed + 40000}`;
      const r = rng(seed);
      const { map } = s;
      s.enemies = [bossOf(s)];
      for (const d of s.doors) {
        d.open = true;
        for (const type of ['slime', 'bat', 'skeleton']) {
          D.spawnEnemy(s, type, (d.x + 0.35 + r() * (d.w - 0.7)) * 16, (d.y + 0.35 + r() * (d.h - 0.7)) * 16, { awake: true });
        }
      }
      const lair = map.rooms.find((q) => q.name === map.boss);
      const d = s.doors[seed % s.doors.length];
      const [i, j] = d.h > d.w ? [d.x < lair.x ? 1 : -1, 0] : [0, d.y < lair.y ? 1 : -1];
      Object.assign(s.player, { x: (d.x + d.w / 2) * 16 + i * 18, y: (d.y + d.h / 2) * 16 + j * 18, hurt: 1 });
      D.step(s, input(s), 1 / 60);
      assert.ok(s.doors.every((q) => q.sealed), `${at}: not sealed`);
      Harness.assertEnemiesClear(s, at);
      const [inside, outside] = [s.player, map.spawn].map((p) => Harness.flood(s, p));
      for (const e of s.enemies) assert.ok(Harness.reaches(s, inside, e) || Harness.reaches(s, outside, e), `${at}: ${e.type} walled in`);
    }
  });

  test('safe spots: none in random crypts either', () => {
    const calm = [];
    for (let n = 0; n < 15; n++) {
      const [seed, floor] = [60000 + n, 1 + (n % 5)];
      const { map } = D.createRun({ seed, floor });
      const lair = map.rooms.find((q) => q.name === map.boss);
      for (let k = n % 7; k < lair.w * lair.h; k += 13) {
        const s = D.createRun({ seed, floor });
        Object.assign(s.player, { x: (lair.x + (k % lair.w)) * 16 + 8, y: (lair.y + Math.floor(k / lair.w)) * 16 + 8 });
        if (D.sim.boxBlocked(s, s.player.x, s.player.y, { half: 5, kind: 'player' })) continue;
        s.enemies = [bossOf(s)];
        s.enemies[0].awake = true;
        for (const d of s.doors) d.sealed = true;
        for (let i = 0; i < 20 * 30 && s.player.hp === 6; i++) D.step(s, input(s), 1 / 30);
        if (s.player.hp === 6) calm.push(`seed ${seed}: ${s.player.x},${s.player.y}`);
      }
    }
    assert.same(calm, [], 'places with no hit in 20 s');
  });
})();
