// The boss: its cycle, charge, ring of bullets, room and death.
(function () {
  'use strict';
  const { test, assert, D, input, ofType, carve, arena, miniMap, go, goSafe, dist, assertEnemyClear } = Harness;
  const spot = (e) => ({ x: e.x, y: e.y });
  // Open room with the player in the middle at 328,328.
  function fight(x = 128, y = 328, props) {
    const s = arena(41, 41, 20, 20);
    return { s, boss: D.spawnEnemy(s, 'boss', x, y, Object.assign({ awake: true }, props)) };
  }

  // Plays and returns the modes in order: {mode, time, from, to, bullets fired as it ended}.
  function record(s, boss, seconds, each) {
    const log = [];
    const seen = new WeakSet();
    let now = { mode: boss.mode, start: s.time, from: spot(boss) };
    goSafe(s, seconds, null, () => {
      const fresh = s.enemyBullets.filter((b) => !seen.has(b));
      fresh.forEach((b) => seen.add(b));
      if (boss.mode !== now.mode) {
        log.push({ mode: now.mode, time: s.time - now.start, from: now.from, to: spot(boss), fired: fresh.map((b) => Object.assign({}, b)) });
        now = { mode: boss.mode, start: s.time, from: spot(boss) };
      } else {
        assert.eq(fresh.length, 0, `bullets fired in the middle of ${boss.mode}`);
      }
      if (each) each(now, log);
    });
    return log;
  }
  const CYCLE = ['walk', 'windup', 'charge', 'walk', 'cast', 'walk', 'windup', 'charge', 'walk', 'cast'];

  test('boss: walk, windup, charge, walk, cast, over and over, on time', () => {
    const { s, boss } = fight();
    const log = record(s, boss, 13);
    assert.same(log.slice(0, 10).map((m) => m.mode), CYCLE);
    const time = { walk: 1.6, windup: 0.6, charge: 0.7, cast: 0.5 };
    log.forEach((m, i) => assert.near(m.time, time[m.mode], 0.06, `phase ${i} (${m.mode}) seconds`));
  });

  test('boss: modeTime counts from 0 in each mode', () => {
    const { s, boss } = fight();
    record(s, boss, 5, (now) => assert.near(boss.modeTime, s.time - now.start, 0.04, `modeTime in ${now.mode}`));
  });

  test('boss: a sleeping boss stays in its first walk', () => {
    const { s, boss } = fight(128, 328, { awake: false, room: 'elsewhere' });
    go(s, 3);
    assert.same([boss.mode, boss.x, boss.y, s.enemyBullets.length], ['walk', 128, 328, 0]);
  });

  test('boss: walks towards the player at 26 px/s and stands still to wind up and cast', () => {
    const { s, boss } = fight();
    const log = record(s, boss, 5.4);
    assert.near(log[0].to.x - log[0].from.x, 1.6 * 26, 3, 'first walk');
    assert.near(log[0].to.y, 328, 1, 'first walk y');
    for (const m of log) if (m.mode === 'windup' || m.mode === 'cast') assert.ok(dist(m.from, m.to) < 0.5, `moved during ${m.mode}`);
    assert.eq(log.filter((m) => m.mode === 'cast').length, 1, 'casts');
  });

  test('boss: charges at 190 px/s along the direction fixed as windup ends', () => {
    const { s, boss } = fight(150, 200);
    let aim = null;
    let from = null;
    let to = null;
    goSafe(s, 4, null, () => {
      if (boss.mode === 'windup') { aim = Math.atan2(s.player.y - boss.y, s.player.x - boss.x); from = spot(boss); }
      if (boss.mode === 'charge' && s.player.x === 328) { s.player.x = 100; s.player.y = 560; }
      if (boss.mode === 'charge') to = spot(boss);
      return to && boss.mode !== 'charge' ? false : undefined;
    });
    assert.ok(to, 'never charged');
    assert.near(dist(from, to), 133, 7, 'length');
    assert.near(Math.atan2(to.y - from.y, to.x - from.x), aim, 0.03, 'direction');
  });

  test('boss: the direction is taken at the end of windup, not at its start', () => {
    const { s, boss } = fight(328, 160);
    let from = null;
    let to = null;
    goSafe(s, 4, null, () => {
      if (boss.mode === 'windup' && boss.modeTime > 0.2) { s.player.x = 500; s.player.y = boss.y; from = spot(boss); }
      if (boss.mode === 'charge') to = spot(boss);
    });
    assert.ok(to && to.x - from.x > 100 && Math.abs(to.y - from.y) < 5, 'charged at the old position');
  });

  test('boss: a charge stops at the wall at every frame rate', () => {
    for (const dt of [1 / 240, 1 / 60, 0.1, 5]) {
      const s = arena(20, 12, 18, 5);
      const boss = D.spawnEnemy(s, 'boss', 200, 90, { awake: true });
      let began = null;
      let time = null;
      goSafe(s, Math.ceil(3.4 / Math.min(dt, 0.1)) * dt, null, () => {
        assertEnemyClear(s, boss, `dt ${dt}`);
        if (boss.mode === 'charge' && began === null) began = s.time;
        if (began !== null && time === null && boss.mode !== 'charge') time = s.time - began;
      }, dt);
      assert.ok(time !== null, `dt ${dt}: no finished charge`);
      assert.ok(time < 0.55, `dt ${dt}: kept pushing at the wall for ${time} s`);
    }
  });

  test('boss: a lone pillar, narrower than the boss, stops its charge', () => {
    for (const dt of [1 / 60, 0.1]) {
      const s = D.createState(D.createMap(carve(24, 13, [[1, 1, 22, 11]], { '20,6': 'S', '12,6': 'P' })));
      const boss = D.spawnEnemy(s, 'boss', 130, 104, { awake: true, mode: 'windup' });
      goSafe(s, 2, null, () => assertEnemyClear(s, boss, `dt ${dt}`), dt);
      assert.ok(boss.x > 140, `dt ${dt}: never charged`);
    }
  });

  test('boss: charging through the player hurts at any frame rate', () => {
    for (const dt of [1 / 60, 0.1, 5]) {
      const { s, boss } = fight(228, 328, { mode: 'windup' });
      let hp = 6;
      for (let i = 0; i < 1.4 / Math.min(dt, 0.1); i++) {
        D.step(s, input(s), dt);
        hp = Math.min(hp, s.player.hp);
      }
      assert.ok(boss.x > 300, `dt ${dt}: boss is only at ${boss.x}`);
      assert.eq(hp, 5, `dt ${dt}: hp`);
    }
  });

  test('boss: casting ends in a ring of 12 even bullets, 18 at half health', () => {
    for (const [hp, count] of [[60, 12], [31, 12], [30, 18], [3, 18]]) {
      const { s, boss } = fight(50, 328, { hp }); // far enough not to reach the player first
      const cast = record(s, boss, 5.6).find((m) => m.mode === 'cast');
      assert.ok(cast, `hp ${hp}: no cast`);
      assert.eq(cast.fired.length, count, `hp ${hp}: bullets`);
      const angles = cast.fired.map((b) => Math.atan2(b.vy, b.vx)).sort((a, b) => a - b);
      angles.forEach((a, i) => {
        const next = i + 1 < count ? angles[i + 1] : angles[0] + 2 * Math.PI;
        assert.near(next - a, (2 * Math.PI) / count, 1e-3, `hp ${hp}: gap ${i}`);
      });
      for (const b of cast.fired) {
        assert.near(Math.hypot(b.vx, b.vy), 110, 0.5, 'speed');
        assert.near(b.life, 3, 0.05, 'life');
        assert.ok(dist(b, cast.to) < 30, 'bullet starts away from the boss');
      }
    }
  });

  test('boss: at half health it walks for only 1 s, on tougher floors too', () => {
    for (const [floor, hp, walk] of [[1, 31, 1.6], [1, 30, 1], [2, 58, 1.6], [2, 57, 1]]) { // floor 2 has 114
      const s = arena(41, 41, 20, 20);
      s.floor = floor;
      const boss = D.spawnEnemy(s, 'boss', 128, 328, { awake: true, hp });
      assert.near(record(s, boss, 2.2)[0].time, walk, 0.06, `floor ${floor}, hp ${hp}: walk seconds`);
    }
  });

  test('boss: wakes when the player enters, and never follows them out', () => {
    const s = D.createRun({ seed: 1, map: miniMap() });
    const boss = s.enemies.find((e) => e.type === 'boss');
    s.enemies = [boss];
    s.doors[0].open = true;
    s.player.x = 408; // in the doorway
    s.player.y = 112;
    go(s, 0.2);
    assert.eq(boss.awake, false, 'awake with the player in the doorway');
    s.player.x = 424;
    goSafe(s, 0.1);
    assert.eq(boss.awake, true, 'awake');
    for (const x of [408, 380, 200]) {
      s.player.x = x;
      goSafe(s, 10, null, () => {
        assertEnemyClear(s, boss);
        assert.eq(D.roomAt(s.map, boss.x, boss.y), 'lair', `player at ${x}: boss room`);
      });
    }
  });

  test('boss: its death clears enemy bullets, leaves one poof and creates the stairs', () => {
    const s = D.createRun({ seed: 1, map: miniMap() });
    const boss = s.enemies.find((e) => e.type === 'boss');
    s.enemies = [boss];
    s.enemyBullets = [{ x: 500, y: 60, vx: 1, vy: 0, life: 3 }, { x: 60, y: 60, vx: 1, vy: 0, life: 3 }];
    D.damageEnemy(s, boss, 59);
    assert.same([s.stairs, s.enemyBullets.length], [null, 2], 'before');
    D.damageEnemy(s, boss, 1);
    assert.same([s.enemies.length, s.enemyBullets.length, ofType(s, 'poof').length], [0, 0, 1]);
    assert.same(s.stairs, { x: 536, y: 104 }, 'stairs');
    assert.eq(s.pickups.length, 0, 'pickups');
  });

  test('boss: killed by a shot with its ring in the air, over the stairs, nothing goes wrong', () => {
    const s = D.createRun({ seed: 1, map: miniMap() });
    s.enemies = [];
    s.player.x = 536;
    s.player.y = 104;
    D.spawnEnemy(s, 'boss', 575, 104, { awake: true, hp: 1 });
    s.enemyBullets = Array.from({ length: 12 }, (_, i) => ({ x: 530 + i, y: 104, vx: 110, vy: 0, life: 3 }));
    goSafe(s, 0.3, { shots: 1 });
    assert.same([s.enemies.length, s.enemyBullets.length, s.floor], [0, 0, 1]);
    for (const over of [{}, { left: true }, { right: true }]) {
      go(s, 0.5, over);
      assert.same([s.floor, s.stairs], [1, { x: 536, y: 104 }], `without Space, ${JSON.stringify(over)}`);
    }
    D.step(s, input(s, { action: true }), 1 / 60);
    assert.eq(s.floor, 2, 'floor');
  });

  test('boss: Space on the step in which it dies on top of the player breaks nothing', () => {
    const s = D.createRun({ seed: 1, map: miniMap() });
    s.enemies = [];
    Object.assign(s.player, { x: 536, y: 104, hurt: 1 });
    D.spawnEnemy(s, 'boss', 575, 104, { awake: true, hp: 1 });
    s.bullets = [{ x: 560, y: 104, vx: 260, vy: 0, life: 1 }];
    D.step(s, input(s, { action: true }), 1 / 60);
    // That press may count or not. If it did, the next one is far from any stairs.
    if (s.floor === 1) assert.same([s.enemies.length, s.stairs], [0, { x: 536, y: 104 }], 'still on floor 1');
    D.step(s, input(s, { action: true }), 1 / 60);
    assert.same([s.mode, s.floor, s.stairs, s.bullets, s.enemyBullets], ['play', 2, null, [], []]);
    assert.eq(s.enemies.filter((e) => e.type === 'boss').length, 1, 'bosses on floor 2');
  });

  test('boss: dying on a map without stairs is no error', () => {
    const { s, boss } = fight();
    D.damageEnemy(s, boss, 999);
    go(s, 0.2);
    assert.eq(s.enemies.length, 0);
  });
})();
