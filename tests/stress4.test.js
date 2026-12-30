// QA stress tests for the kings, the sealed room and the drops around it.
(function () {
  'use strict';
  const {
    test, assert, D, rng, input, dist, flood, reaches, assertEnemiesClear, assertPlayerClear,
  } = Harness;
  const DT = 1 / 60;
  const WAYS = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
  const KINGS = ['skeleton', 'archer', 'caller', 'storm', 'inferno'];
  const bossOf = (s) => s.enemies.find((e) => e.type === 'boss');
  const walk = ([x, y], more) => ({ right: x > 0, left: x < 0, down: y > 0, up: y < 0, ...more });
  const inLair = (s, p) => D.roomAt(s.map, p.x, p.y) === s.map.boss;
  const step = (s, over, dt = DT) => D.step(s, input(s, over), dt);

  // The boss awake on a floor with nobody else about; the player at a place, or where at(state)
  // says. Without a map given it is the hand-made dungeon, with null a random floor.
  function fight(floor, seed, at, sealed = true, map = D.createMap()) {
    const s = D.createRun(map ? { seed, floor, map } : { seed, floor });
    s.enemies = [bossOf(s)];
    s.enemies[0].awake = true;
    for (const d of s.doors) Object.assign(d, { open: !sealed, sealed });
    Object.assign(s.player, typeof at === 'function' ? at(s) : at);
    return s;
  }
  // One of the crypt's doors: `into` is the way in, at(deep, side) a place that many px further in
  // than the middle of the door, and to the side of it.
  function gate(s, n) {
    const d = s.doors[n % s.doors.length];
    const lair = s.map.rooms.find((r) => r.name === s.map.boss);
    const [i, j] = d.w === 1 ? [d.x < lair.x ? 1 : -1, 0] : [0, d.y < lair.y ? 1 : -1];
    const [x, y] = [(d.x + d.w / 2) * 16, (d.y + d.h / 2) * 16];
    return { into: [i, j], at: (deep, side = 0) => ({ x: x + i * deep + (i ? 0 : side), y: y + j * deep + (j ? 0 : side) }) };
  }

  // A state that plays on by itself, with random numbers of its own.
  function copy(s, seed) {
    const twin = new Map(s.enemies.map((e) => [e, {
      ...e, body: { ...e.body }, goal: e.goal && { ...e.goal }, plan: e.plan && { ...e.plan },
    }]));
    const each = (list) => list.map((i) => ({ ...i }));
    return {
      ...s,
      player: { ...s.player },
      enemies: [...twin.values()],
      doors: each(s.doors),
      enemyBullets: each(s.enemyBullets),
      hazards: each(s.hazards),
      pickups: each(s.pickups),
      volleys: each(s.volleys),
      upgrades: s.upgrades.slice(),
      bullets: [],
      effects: [],
      random: rng(seed),
    };
  }

  // Can a player get through the next seconds unhurt? Tries many ways at once, a new
  // direction every 0.1 s, and keeps up to `width` of them that ended in different places.
  function canDodge(from, seconds, width, r) {
    let front = [from];
    for (let i = 0; i < Math.round(seconds * 10); i++) {
      const places = new Map();
      for (const s of front) {
        for (const way of WAYS) {
          const next = copy(s, i);
          for (let j = 0; j < 3 && next.player.hp === 6; j++) step(next, walk(way), 1 / 30);
          if (next.player.hp === 6) places.set(`${Math.floor(next.player.x / 9)},${Math.floor(next.player.y / 9)}`, next);
        }
      }
      if (places.size === 0) return false;
      front = [...places.values()].map((s) => [r(), s]).sort((a, b) => a[0] - b[0]).slice(0, width).map((n) => n[1]);
    }
    return true;
  }

  test('fair: a player in a corner who sees a move coming can get away unhurt', () => {
    const TIME = { charge: 1.6, ring: 1.8, volley: 2.6, dash: 1.8, summon: 1.6, spiral: 3.2, strikes: 2.8, blink: 2, slam: 2.4, wave: 3 };
    const MODE = { charge: 'windup', ring: 'cast' };
    const hopeless = [];
    KINGS.forEach((king, k) => {
      D.KINGS[k].moves.forEach((move, n) => {
        const s = fight(k + 1, 5 + n, [{ x: 24, y: 168 }, { x: 230, y: 168 }][n]);
        const boss = bossOf(s);
        Object.assign(boss, { x: 128, y: 104, hp: n ? boss.maxHp / 2 : boss.maxHp, move, mode: MODE[move] || 'tell', modeTime: 0 });
        for (let i = 0; i < 6; i++) step(s, {}, 1 / 30); // before they react
        if (![8, 60].some((width) => canDodge(s, TIME[move], width, rng(n)))) hopeless.push(`${king} ${move}`);
      });
    });
    assert.same(hopeless, [], 'moves without a way out');
  });

  test('safe spots: no king leaves a player alone who stands anywhere in the crypt', () => {
    const calm = [];
    KINGS.forEach((king, k) => {
      for (let y = 24 + k * 4; y < 192; y += 40) {
        for (let x = 24 + k * 4; x < 240; x += 40) {
          const s = fight(k + 1, x + y, { x, y });
          if (!inLair(s, s.player) || D.sim.boxBlocked(s, x, y, { half: 5, kind: 'player' })) continue;
          for (let i = 0; i < 15 * 30 && s.player.hp === 6; i++) step(s, {}, 1 / 30);
          if (s.player.hp === 6) calm.push(`${king} at ${x},${y}`);
        }
      }
    });
    assert.same(calm, [], 'places with no hit in 15 s');
  });

  test('seal: random fights never lock anyone in or out, and leave nothing behind', () => {
    const seen = { sealed: 0, won: 0, lost: 0 };
    for (let n = 0; n < 24; n++) {
      const r = rng(n + 400);
      const floor = 1 + (n % 8);
      const s = fight(floor, n, (q) => gate(q, n).at(0), false, null);
      s.upgrades = D.UPGRADES.map((u) => u.id).filter(() => r() < 0.4);
      for (let i = 0; i < 3; i++) { // some who came along
        const at = gate(s, n).at(20 - i * 14, i * 5 - 4);
        D.spawnEnemy(s, ['slime', 'bat', 'skeleton'][i], at.x, at.y, { awake: true, upgrade: null });
      }
      let way = gate(s, n).into;
      for (let i = 0; i < 500; i++) {
        const boss = bossOf(s);
        if (i > 30 && r() < 0.06) way = WAYS[Math.floor(r() * 9)];
        if (s.player.hp < 6 && r() < 0.5) s.player.hp = 6;
        if (boss && i > 200 && r() < 0.01) D.damageEnemy(s, boss, 1e9);
        if (r() < 0.001) D.damagePlayer(s, 99);
        const foe = boss || s.player;
        step(s, walk(way, { aimX: foe.x, aimY: foe.y + 1, shots: r() < 0.1 ? 1 : 0 }), [1 / 144, DT, 1 / 30, 0.1][Math.floor(r() * 4)]);
        const at = `run ${n} step ${i}`;
        assert.eq(s.floor, floor, `${at}: floor, without Space`);
        const sealed = s.doors.filter((d) => d.sealed).length;
        const alive = !!bossOf(s);
        assertPlayerClear(s, at);
        assertEnemiesClear(s, at);
        assert.ok(sealed === 0 || sealed === s.doors.length, `${at}: one door sealed, one not`);
        if (sealed) assert.ok(alive && s.mode === 'play' && inLair(s, s.player), `${at}: sealed for nothing`);
        else assert.ok(s.doors.every((d) => d.open), `${at}: shut for good`);
        if (!alive) {
          assert.ok(s.stairs, `${at}: no stairs`);
          assert.same([s.hazards.length, s.enemies.filter((e) => e.summoned).length], [0, 0], `${at}: left behind`);
        }
        if (sealed) seen.sealed++;
        if (!alive) seen.won++;
        if (s.mode === 'dead') {
          seen.lost++;
          assert.same(s.hazards, [], `${at}: marks after death`);
          break;
        }
      }
    }
    assert.ok(seen.sealed > 500 && seen.won > 100 && seen.lost > 0, `too little happened: ${JSON.stringify(seen)}`);
  });

  test('drops: what carriers in, at and outside the closing door leave can all be taken afterwards', () => {
    for (let n = 0; n < 40; n++) {
      const r = rng(n + 70);
      const s = fight(1 + (n % 5), n, (q) => gate(q, n).at(17), false, null);
      const ids = ['big', 'fast', 'heavy'];
      ids.forEach((upgrade, i) => {
        const along = [-14, 4, 20][i] + r() * 10; // from inside the room to the corridor
        const at = gate(s, n).at(8 - along, r() * 16 - 8);
        D.spawnEnemy(s, 'slime', at.x, at.y, { upgrade, awake: true });
      });
      step(s, {});
      assert.ok(s.doors.every((d) => d.sealed), `run ${n}: not sealed`);
      for (const id of ids) D.damageEnemy(s, s.enemies.find((e) => e.upgrade === id), 1e9);
      D.damageEnemy(s, bossOf(s), 1e9);
      const field = flood(s, s.player);
      for (const id of ids) {
        const drop = s.pickups.find((p) => p.id === id);
        assert.ok(drop && reaches(s, field, drop), `run ${n}: ${id} is out of reach`);
        Object.assign(s.player, { x: drop.x, y: drop.y, hurt: 1 });
        step(s, { action: true });
      }
      assert.same(s.upgrades.slice().sort(), ids.slice().sort(), `run ${n}: taken`);
    }
  });

  // DEFECT: a carrier that dies in the middle of the crypt drops its upgrade where the stairs appear.
  test('drops: an upgrade dropped where the stairs appear can be taken before going down', () => {
    const lost = [];
    for (let n = 0; n < 8; n++) {
      const s = fight(2, n, { x: 40, y: 150 });
      const carrier = D.spawnEnemy(s, 'slime', s.map.stairs.x + (n % 3) * 2, s.map.stairs.y, { upgrade: 'big' });
      D.damageEnemy(s, carrier, 1e9);
      D.damageEnemy(s, bossOf(s), 1e9);
      const drop = s.pickups.find((p) => p.type === 'upgrade');
      // They come from the side of the stairs that it lies on, never across them.
      const { stairs } = s.map;
      const angle = Math.atan2(drop.y - stairs.y, drop.x - stairs.x) + ((n - 3.5) * Math.PI) / 12;
      Object.assign(s.player, { x: drop.x + 26 * Math.cos(angle), y: drop.y + 26 * Math.sin(angle) });
      let seen = null; // when the prompt came up
      for (let i = 0; i < 120 && s.floor === 2 && s.upgrades.length === 0; i++) {
        if (seen === null && D.nearUpgrade(s)) seen = s.time;
        const to = (a, b) => (Math.abs(a - b) > 1 ? Math.sign(a - b) : 0);
        step(s, walk([to(drop.x, s.player.x), to(drop.y, s.player.y)], { action: seen !== null && s.time - seen >= 0.3 }));
      }
      if (!s.upgrades.includes('big')) lost.push(`${(n % 3) * 2} px off`);
    }
    assert.same(lost, [], 'drops lost by a player who presses Space 0.3 s after the prompt');
  });

  // DEFECT: those that followed the player out before the room sealed count towards the limit for ever.
  test('summon: enemies shut out of the room do not keep the king from raising more', () => {
    const s = fight(3, 1, { x: 60, y: 150 }, false); // the doors shut on the first step
    for (let i = 0; i < 4; i++) D.spawnEnemy(s, 'skeleton', 300 + i * 20, 96, { awake: true, summoned: true });
    let raised = 0;
    for (let i = 0; i < 12 * 60; i++) {
      s.player.hurt = 1;
      step(s, {});
      raised = Math.max(raised, s.enemies.filter((e) => e.summoned && inLair(s, e)).length);
    }
    assert.ok(raised > 0, 'nobody raised in 12 s with four summoned enemies outside the sealed doors');
  });

  // ---- stairs and Space ----

  // Direction keys that lead along the shortest way to a place, for a player on foot.
  let route = { to: null, key: null, field: null }; // the last way asked for: a search in every step is slow
  function wayTo(s, to) {
    const { cols } = s.map;
    const p = s.player;
    const tile = (at) => Math.floor(at.y / 16) * cols + Math.floor(at.x / 16);
    // Only the key opens doors on the way; without it the way must not lead through the crypt.
    if (route.to !== to || route.key !== s.hasKey) route = { to, key: s.hasKey, field: flood(s, to, s.hasKey) };
    const { field } = route;
    const here = tile(p);
    let aim = to;
    if (here !== tile(to)) {
      const next = [here + 1, here - 1, here + cols, here - cols].find((i) => field[i] >= 0 && field[i] < field[here]);
      assert.ok(next !== undefined, `floor ${s.floor}: no way from ${p.x},${p.y} to ${to.x},${to.y}`);
      aim = { x: ((next % cols) + 0.5) * 16, y: (Math.floor(next / cols) + 0.5) * 16 };
      // Along the middle of the tiles, so that no corner is in the way.
      const now = { x: ((here % cols) + 0.5) * 16, y: (Math.floor(here / cols) + 0.5) * 16 };
      if (aim.x === now.x && Math.abs(p.x - now.x) > 2) aim = { x: now.x, y: p.y };
      else if (aim.y === now.y && Math.abs(p.y - now.y) > 2) aim = { x: p.x, y: now.y };
    }
    const sign = (d) => (Math.abs(d) > 1 ? Math.sign(d) : 0);
    return [sign(aim.x - p.x), sign(aim.y - p.y)];
  }

  test('stairs: whole floors 1 to 8 on foot, taking everything and going down with Space', () => {
    for (let seed = 0; seed < 4; seed++) {
      const r = rng(seed + 900);
      const s = D.createRun({ seed });
      // Walks until done() holds, unhurt; Space only where asked.
      const walkUntil = (to, done, what) => {
        for (let i = 0; !done(); i++) {
          assert.ok(i < 4000, `seed ${seed} floor ${s.floor}: never got to ${what}`);
          s.player.hurt = 1;
          step(s, walk(wayTo(s, to)), [DT, DT, 1 / 30, 1 / 144][Math.floor(r() * 4)]);
        }
      };
      for (let floor = 1; floor <= 8; floor++) {
        const at = `seed ${seed} floor ${floor}`;
        for (const e of s.enemies.filter((o) => o.type !== 'boss')) D.damageEnemy(s, e, 1e9);
        const key = s.pickups.find((p) => p.type === 'key');
        walkUntil(key, () => s.hasKey, 'the key');
        walkUntil(s.map.stairs, () => s.doors.every((d) => d.sealed), 'the crypt');
        D.damageEnemy(s, bossOf(s), 1e9);
        for (let drop; (drop = s.pickups.find((p) => p.type === 'upgrade'));) {
          walkUntil(drop, () => D.nearUpgrade(s) === drop, drop.id);
          const owned = s.upgrades.length;
          s.player.hurt = 1;
          step(s, { action: true });
          assert.same([s.floor, s.upgrades.length], [floor, owned + 1], `${at}: Space at ${drop.id}`);
        }
        walkUntil(s.stairs, () => D.nearStairs(s), 'the stairs');
        assert.eq(s.floor, floor, `${at}: went down without Space`);
        step(s, { action: true });
        assert.eq(s.floor, floor + 1, `${at}: Space at the stairs`);
        assert.eq(s.stairs, null, `${at}: stairs carried over`);
      }
      assert.eq(new Set(s.upgrades).size, D.UPGRADES.length, `seed ${seed}: upgrades owned after floor 8`);
      assert.eq(s.upgrades.length, D.UPGRADES.length, `seed ${seed}: taken twice`);
    }
  });

  test('stairs: a press meant for an upgrade that just went out of reach does not go down', () => {
    // Walks right, past an upgrade left of the stairs, and presses Space this long after losing it.
    const pass = (late, dt) => {
      const s = D.createRun({ seed: 1, map: D.createMap() });
      s.enemies = [];
      s.stairs = { ...s.map.stairs };
      const item = { type: 'upgrade', id: 'double', x: s.stairs.x - 24, y: s.stairs.y };
      s.pickups = [item];
      Object.assign(s.player, { x: item.x + 10, y: item.y });
      while (D.nearUpgrade(s)) step(s, { right: true }, dt);
      for (let t = dt; t < late - 1e-9; t += dt) step(s, {}, dt);
      const shown = D.nearStairs(s);
      step(s, { action: true }, dt);
      return [shown, s.floor, s.upgrades.length];
    };
    for (const dt of [1 / 144, 1 / 60, 0.05]) {
      for (const late of [0, 0.15, 0.3]) assert.same(pass(late, dt), [false, 1, 0], `${late} s late, steps of ${dt}`);
      assert.same(pass(0.55, dt), [true, 2, 0], `a press of its own, steps of ${dt}`);
    }
  });

  test('stairs: whatever lies there, each Space does one thing and the last one goes down', () => {
    const all = D.UPGRADES.map((u) => u.id);
    const dungeon = D.createMap();
    for (let n = 0; n < 200; n++) {
      const r = rng(n + 1300);
      const s = D.createRun({ seed: n, floor: 1 + (n % 8), map: dungeon });
      const { floor } = s;
      s.upgrades = n % 3 ? all.filter(() => r() < 0.5) : all.slice();
      s.enemies = [];
      const { stairs } = s.map;
      s.stairs = { ...stairs };
      Object.assign(s.player, { x: stairs.x + r() * 24 - 12, y: stairs.y + r() * 24 - 12, hp: 1 });
      const spot = { x: s.player.x + r() * 20 - 10, y: s.player.y + r() * 20 - 10 };
      const count = Math.floor(r() * 5);
      for (let i = 0; i < count; i++) { // owned ones, twice the same, unknown ones, on one spot
        s.pickups.push({ type: 'upgrade', id: [all[n % 20], all[i], 'nonsense', undefined][Math.floor(r() * 4)], ...spot });
      }
      for (let left = count; left > 0; left--) {
        step(s, { action: true });
        assert.same([s.floor, s.pickups.length], [floor, left - 1], `run ${n}: Space with ${left} there`);
        step(s, {});
        assert.same([s.floor, s.pickups.length], [floor, left - 1], `run ${n}: nothing without Space`);
      }
      // A hit, a mark and a shot that would all land on this very step do not follow them down.
      s.enemyBullets.push({ x: s.player.x, y: s.player.y, vx: 0, vy: 0, life: 1 });
      s.hazards.push({ type: 'slam', x: s.player.x, y: s.player.y, radius: 20, age: 1, delay: 1 });
      step(s, { action: true, shots: 3 });
      assert.same([s.floor, s.mode, s.player.hp, s.stairs], [floor + 1, 'play', 3, null], `run ${n}: going down`);
      assert.same([s.enemyBullets, s.hazards, s.volleys, s.bullets], [[], [], [], []], `run ${n}: carried over`);
      step(s, { action: true });
      assert.eq(s.floor, floor + 1, `run ${n}: a second press right after`);
    }
  });
})();
