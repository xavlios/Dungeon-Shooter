(function () {
  'use strict';
  const { test, assert, D, rng, room, input, start, assertPlayerClear } = Harness;
  const DIAG = Math.SQRT1_2;
  const DIRS = { right: [1, 0], left: [-1, 0], down: [0, 1], up: [0, -1] };
  const open = () => start(room(41, 41, 20, 20)); // player at 328,328

  test('config: values match the plan', () => {
    for (const [key, value] of Object.entries({
      playerSpeed: 80, playerHalf: 5, bulletSpeed: 260, bulletLife: 2, muzzle: 11,
      flashLife: 0.06, puffLife: 0.25, maxDt: 0.1,
    })) assert.eq(D.CFG[key], value, `CFG.${key}`);
  });

  test('state: starts at spawn, at rest and empty', () => {
    const map = D.createMap(['####', '#.S#', '####']);
    const s = D.createState(map);
    assert.eq(s.map, map, 'map');
    assert.same([s.player.x, s.player.y], [40, 24]);
    assert.eq(s.player.moving, false, 'moving');
    for (const v of [s.time, s.player.angle, s.player.walkTime]) assert.ok(Number.isFinite(v), 'number is not finite');
    assert.same([s.bullets, s.effects], [[], []]);
  });

  test('state: moving the player does not move the map spawn', () => {
    const s = open();
    D.step(s, input(s, { right: true }), 0.1);
    assert.eq(s.map.spawn.x, 328);
  });

  for (const [key, [dx, dy]] of Object.entries(DIRS)) {
    test(`move: ${key} at 80 px/s`, () => {
      const s = open();
      D.step(s, input(s, { [key]: true }), 0.05);
      assert.near(s.player.x, 328 + dx * 4, 1e-6, 'x');
      assert.near(s.player.y, 328 + dy * 4, 1e-6, 'y');
      assert.eq(s.player.moving, true, 'moving');
    });
  }

  test('move: diagonals are normalised', () => {
    for (const h of ['left', 'right']) {
      for (const v of ['up', 'down']) {
        const s = open();
        D.step(s, input(s, { [h]: true, [v]: true }), 0.05);
        assert.near(s.player.x, 328 + DIRS[h][0] * 4 * DIAG, 1e-6, `${h}+${v} x`);
        assert.near(s.player.y, 328 + DIRS[v][1] * 4 * DIAG, 1e-6, `${h}+${v} y`);
      }
    }
  });

  test('move: no keys, and opposite keys, stand still', () => {
    for (const keys of [{}, { left: true, right: true }, { up: true, down: true },
      { left: true, right: true, up: true, down: true }]) {
      const s = open();
      D.step(s, input(s, keys), 0.1);
      assert.same([s.player.x, s.player.y], [328, 328], JSON.stringify(keys));
      assert.eq(s.player.moving, false, 'moving');
    }
  });

  test('move: a cancelled axis does not slow the other one', () => {
    const s = open();
    D.step(s, input(s, { left: true, right: true, up: true }), 0.05);
    assert.near(s.player.x, 328, 1e-6, 'x');
    assert.near(s.player.y, 324, 1e-6, 'y');
  });

  test('move: moving turns off again and walkTime grows while walking', () => {
    const s = open();
    const before = s.player.walkTime;
    D.step(s, input(s, { right: true }), 0.05);
    assert.ok(s.player.walkTime > before, 'walkTime did not grow');
    D.step(s, input(s), 0.05);
    assert.eq(s.player.moving, false, 'moving');
  });

  test('move: distance does not depend on frame rate', () => {
    for (const n of [5, 30, 120]) {
      const s = open();
      for (let i = 0; i < n; i++) D.step(s, input(s, { right: true }), 0.5 / n);
      assert.near(s.player.x, 368, 1e-6, `${n} steps`);
    }
  });

  // ---- time step ----
  test('time: advances by dt', () => {
    const s = open();
    const before = s.time;
    D.step(s, input(s), 0.05);
    assert.near(s.time - before, 0.05, 1e-9);
  });

  test('time: long pauses are clamped to maxDt', () => {
    for (const dt of [0.1, 0.5, 3600, Infinity]) {
      const s = open();
      D.step(s, input(s, { right: true }), dt);
      assert.near(s.player.x, 336, 1e-6, `dt ${dt}`);
    }
  });

  test('time: zero, negative and NaN dt move nothing', () => {
    for (const dt of [0, -0.05, -Infinity, NaN]) {
      const s = open();
      const before = s.time;
      D.step(s, input(s, { right: true, down: true }), dt);
      assert.near(s.player.x, 328, 1e-9, `x for dt ${dt}`);
      assert.near(s.player.y, 328, 1e-9, `y for dt ${dt}`);
      assert.near(s.time, before, 1e-9, `time for dt ${dt}`);
    }
  });

  // ---- walls ----
  test('collision: stops at the wall in every direction', () => {
    // The room's floor spans 16..64 on both axes, so the centre may span 21..59.
    for (const [key, [dx, dy]] of Object.entries(DIRS)) {
      const s = start(room(5, 5, 2, 2));
      for (let i = 0; i < 60; i++) {
        D.step(s, input(s, { [key]: true }), 1 / 60);
        assertPlayerClear(s, key);
      }
      const travelled = (s.player.x - 40) * dx + (s.player.y - 40) * dy;
      assert.between(travelled, 17.5, 19.001, `${key}: distance to the wall`);
    }
  });

  for (const ch of ['#', 'T', 'P', 'C', 'B', '~', ' ']) {
    test(`collision: '${ch}' stops the player`, () => {
      const s = start(['#########', `#S..${ch}...#`, '#########']); // blocker spans x 64..80
      for (let i = 0; i < 120; i++) D.step(s, input(s, { right: true }), 1 / 60);
      assertPlayerClear(s);
      assert.between(s.player.x, 57.5, 59.001, 'x');
    });
  }

  for (const ch of ['.', ',', 'm', 'b', 'r', '=']) {
    test(`collision: '${ch}' can be walked on`, () => {
      const s = start(['#########', `#S..${ch}...#`, '#########']);
      for (let i = 0; i < 60; i++) D.step(s, input(s, { right: true }), 1 / 60);
      assert.near(s.player.x, 104, 1e-6, 'x'); // 24 + 80
    });
  }

  test('collision: the player cannot leave an open-edged map', () => {
    for (const key of Object.keys(DIRS)) {
      const s = start(['S']);
      for (let i = 0; i < 30; i++) D.step(s, input(s, { [key]: true }), 0.1);
      assertPlayerClear(s, key);
    }
  });

  test('collision: slides along walls on both axes', () => {
    // Press diagonally into a long wall: the free axis keeps its diagonal speed.
    const s = start(room(5, 41, 3, 2)); // floor x 16..64, player 56,40
    for (let i = 0; i < 30; i++) D.step(s, input(s, { right: true }), 1 / 60);
    const y0 = s.player.y;
    for (let i = 0; i < 60; i++) {
      D.step(s, input(s, { right: true, down: true }), 1 / 60);
      assertPlayerClear(s, 'vertical wall');
    }
    assert.near(s.player.y - y0, 80 * DIAG, 0.01, 'slide down');

    const t = start(room(41, 5, 2, 3)); // floor y 16..64, player 40,56
    for (let i = 0; i < 30; i++) D.step(t, input(t, { down: true }), 1 / 60);
    const x0 = t.player.x;
    for (let i = 0; i < 60; i++) {
      D.step(t, input(t, { right: true, down: true }), 1 / 60);
      assertPlayerClear(t, 'horizontal wall');
    }
    assert.near(t.player.x - x0, 80 * DIAG, 0.01, 'slide right');
  });

  test('collision: comes to rest in a corner', () => {
    const s = start(room(5, 5, 2, 2));
    for (let i = 0; i < 90; i++) D.step(s, input(s, { left: true, up: true }), 1 / 60);
    assertPlayerClear(s);
    assert.between(s.player.x, 20.999, 22.5, 'x');
    assert.between(s.player.y, 20.999, 22.5, 'y');
  });

  test('collision: resuming after a long pause does not jump a wall', () => {
    const s = start(['#######', '#S.#..#', '#######']); // wall spans x 48..64
    for (let i = 0; i < 20; i++) {
      D.step(s, input(s, { right: true }), 60);
      assertPlayerClear(s);
      assert.ok(s.player.x <= 43.001, `x ${s.player.x}`);
    }
  });

  test('collision: random walking never overlaps a blocking tile', () => {
    const props = ['###########', '#S..C..~..#', '#.P....~..#', '#...B.....#', '#.#..C.P..#',
      '#.........#', '#..~~..#..#', '#.........#', '###########'];
    for (const [name, rows] of [['props', props], ['dungeon', undefined]]) {
      const s = start(rows);
      const rand = rng(7);
      let keys = {};
      for (let i = 0; i < 4000; i++) {
        if (i % 12 === 0) keys = { up: rand() < 0.5, down: rand() < 0.4, left: rand() < 0.5, right: rand() < 0.5 };
        D.step(s, input(s, keys), rand() < 0.05 ? 5 : rand() * 0.1);
        assertPlayerClear(s, `${name} step ${i}:`);
      }
    }
  });

  // ---- aiming ----
  test('aim: angle points from the player to the target', () => {
    for (const [dx, dy, want] of [[50, 0, 0], [0, 50, Math.PI / 2], [-50, 0, Math.PI], [0, -50, -Math.PI / 2],
      [30, 30, Math.PI / 4], [-30, -30, -3 * Math.PI / 4], [40, 30, Math.atan2(30, 40)], [0.5, 0, 0]]) {
      const s = open();
      D.step(s, input(s, { aimX: 328 + dx, aimY: 328 + dy }), 0);
      assert.angle(s.player.angle, want, `aim offset ${dx},${dy}`);
    }
  });

  test('aim: at the centre or a non-finite point keeps the angle', () => {
    for (const [x, y] of [[328, 328], [NaN, 100], [100, NaN], [NaN, NaN], [Infinity, 100], [100, -Infinity]]) {
      const s = open();
      D.step(s, input(s, { aimX: 328, aimY: 400 }), 0);
      D.step(s, input(s, { aimX: x, aimY: y }), 0.05);
      assert.angle(s.player.angle, Math.PI / 2, `aim ${x},${y}`);
    }
  });

  test('step: does not modify the input', () => {
    const s = open();
    const given = input(s, { right: true, up: true, shots: 3, aimX: 10, aimY: 20 });
    const copy = JSON.stringify(given);
    D.step(s, Object.freeze(given), 0.05);
    assert.eq(JSON.stringify(given), copy);
  });
})();
