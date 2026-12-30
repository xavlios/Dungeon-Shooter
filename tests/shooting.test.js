(function () {
  'use strict';
  const { test, assert, D, rng, room, input, start, ofType, assertPlayerClear } = Harness;
  const open = () => start(room(41, 41, 20, 20)); // player at 328,328
  // A shot with dt = 0 shows exactly where a bullet starts.
  const fire = (s, over) => D.step(s, input(s, Object.assign({ shots: 1 }, over)), 0);
  const wait = (s, dt, n) => { for (let i = 0; i < (n || 1); i++) D.step(s, input(s), dt); };
  function assertPuffClear(s, where) {
    for (const p of ofType(s, 'puff')) {
      const ch = D.tileAt(s.map, p.x, p.y);
      assert.ok(!D.blocksBullet(ch), `${where || ''} puff at (${p.x}, ${p.y}) is inside '${ch}'`);
    }
  }

  test('shoot: the bullet starts at the muzzle along the angle at 260 px/s', () => {
    for (const a of [0, Math.PI / 2, Math.PI, -Math.PI / 2, Math.PI / 4, 2.5, -0.7]) {
      const s = open();
      fire(s, { aimX: 328 + Math.cos(a) * 100, aimY: 328 + Math.sin(a) * 100 });
      assert.eq(s.bullets.length, 1, 'bullets');
      const b = s.bullets[0];
      assert.near(b.x, 328 + Math.cos(a) * 11, 1e-6, `x at angle ${a}`);
      assert.near(b.y, 328 + Math.sin(a) * 11, 1e-6, `y at angle ${a}`);
      assert.near(b.vx, Math.cos(a) * 260, 1e-6, `vx at angle ${a}`);
      assert.near(b.vy, Math.sin(a) * 260, 1e-6, `vy at angle ${a}`);
    }
  });

  test('shoot: a shot adds one flash and no puff', () => {
    const s = open();
    fire(s);
    assert.eq(ofType(s, 'flash').length, 1, 'flashes');
    assert.eq(ofType(s, 'puff').length, 0, 'puffs');
    const f = ofType(s, 'flash')[0];
    for (const key of ['x', 'y', 'angle', 'age', 'life']) assert.ok(Number.isFinite(f[key]), `flash.${key}`);
    assert.near(f.age, 0, 1e-9, 'age');
    assert.near(f.life, 0.06, 1e-9, 'life');
  });

  test('shoot: no shots, no bullets', () => {
    const s = open();
    wait(s, 0.05, 5);
    assert.same([s.bullets, s.effects], [[], []]);
  });

  test('shoot: every click between frames fires', () => {
    for (const shots of [2, 3, 25]) {
      const s = open();
      D.step(s, input(s, { shots }), 1 / 60);
      assert.eq(s.bullets.length, shots, 'bullets');
      assert.eq(ofType(s, 'flash').length, shots, 'flashes');
    }
  });

  test('shoot: aiming at the player centre fires along the previous angle', () => {
    const s = open();
    D.step(s, input(s, { aimX: 328, aimY: 100 }), 0);
    fire(s, { aimX: 328, aimY: 328 });
    assert.eq(s.bullets.length, 1, 'bullets');
    assert.near(s.bullets[0].vx, 0, 1e-6, 'vx');
    assert.near(s.bullets[0].vy, -260, 1e-6, 'vy');
  });

  test('bullet: flies straight at a steady speed', () => {
    const s = open();
    fire(s);
    wait(s, 0.05, 2);
    wait(s, 0.1);
    assert.near(s.bullets[0].x, 391, 1e-6, 'x'); // 339 + 260 * 0.2
    assert.near(s.bullets[0].y, 328, 1e-6, 'y');
  });

  test('bullet: ignores later player movement and aim', () => {
    const s = open();
    fire(s);
    D.step(s, input(s, { up: true, aimX: 0, aimY: 0 }), 0.1);
    assert.near(s.bullets[0].x, 365, 1e-6, 'x');
    assert.near(s.bullets[0].y, 328, 1e-6, 'y');
  });

  test('bullet: a long pause moves it by maxDt only, and bad dt not at all', () => {
    for (const [dt, x] of [[30, 365], [0, 339], [-1, 339], [NaN, 339]]) {
      const s = open();
      fire(s);
      wait(s, dt);
      assert.eq(s.bullets.length, 1, `bullets for dt ${dt}`);
      assert.near(s.bullets[0].x, x, 1e-6, `x for dt ${dt}`);
    }
  });

  test('bullet: expires silently after bulletLife', () => {
    const s = start(room(80, 3, 1, 1)); // the wall is far beyond the 520 px range
    fire(s);
    wait(s, 0.05, 38); // 1.9 s
    assert.eq(s.bullets.length, 1, 'bullets after 1.9 s');
    assert.near(s.bullets[0].x, 529, 1e-6, 'x'); // 35 + 494
    wait(s, 0.05, 4); // 2.1 s
    assert.eq(s.bullets.length, 0, 'bullets after 2.1 s');
    assert.eq(s.effects.length, 0, 'effects');
  });

  for (const ch of ['#', 'T', 'P', 'C', 'B', ' ']) {
    test(`bullet: '${ch}' stops it and leaves one puff in front`, () => {
      for (const dt of [1 / 240, 1 / 60, 0.03, 0.1]) {
        const s = start(['###########', `#S....${ch}...#`, '###########']); // blocker spans x 96..112
        fire(s);
        for (let i = 0; i < 200 && s.bullets.length; i++) {
          wait(s, dt);
          for (const b of s.bullets) assert.ok(b.x < 96, `bullet at x ${b.x}, dt ${dt}`);
        }
        assert.eq(s.bullets.length, 0, 'bullets');
        const puffs = ofType(s, 'puff');
        assert.eq(puffs.length, 1, `puffs, dt ${dt}`);
        assert.between(puffs[0].x, 91.999, 96, `puff x, dt ${dt}`); // sub-steps are at most 4 px
        assert.near(puffs[0].y, 24, 1e-6, 'puff y');
        assertPuffClear(s);
      }
    });
  }

  for (const ch of ['~', '.', ',', 'm', 'b', 'r', '=']) {
    test(`bullet: flies over '${ch}'`, () => {
      const s = start(['###########', `#S....${ch}...#`, '###########']);
      fire(s);
      wait(s, 0.1, 4);
      assert.eq(s.bullets.length, 1, 'bullets');
      assert.near(s.bullets[0].x, 139, 1e-6, 'x'); // 35 + 104
    });
  }

  test('bullet: hits walls in every direction', () => {
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const s = start(room(9, 9, 4, 4)); // player 72,72; walls 56 px away
      fire(s, { aimX: 72 + dx * 50, aimY: 72 + dy * 50 });
      assert.eq(s.bullets.length, 1, 'bullets');
      wait(s, 0.1, 2);
      assert.eq(s.bullets.length, 0, 'bullets');
      const p = ofType(s, 'puff');
      assert.eq(p.length, 1, 'puffs');
      assert.between((p[0].x - 72) * dx + (p[0].y - 72) * dy, 51.999, 56.001, `puff distance ${dx},${dy}`);
      assertPuffClear(s);
    }
  });

  test('bullet: leaving an open-edged map counts as a hit', () => {
    const s = start(['S...']);
    fire(s);
    wait(s, 0.1, 3);
    assert.eq(s.bullets.length, 0, 'bullets');
    assert.eq(ofType(s, 'puff').length, 1, 'puffs');
    assertPuffClear(s);
  });

  test('bullet: several bullets are handled independently', () => {
    const s = start(['###########', '#S........#', '###########']); // wall at x 160
    fire(s);
    wait(s, 0.1, 2);
    fire(s);
    assert.eq(s.bullets.length, 2, 'bullets');
    wait(s, 0.1, 3); // first bullet would be at 165, second at 113
    assert.eq(s.bullets.length, 1, 'bullets after the first hit');
    assert.near(s.bullets[0].x, 113, 1e-6, 'second bullet');
    assert.eq(ofType(s, 'puff').length, 1, 'puffs');
  });

  test('bullet: simultaneous hits each leave a puff', () => {
    const s = start(['######', '#S...#', '######']);
    fire(s, { shots: 5 });
    wait(s, 0.1, 2);
    assert.eq(s.bullets.length, 0, 'bullets');
    assert.eq(ofType(s, 'puff').length, 5, 'puffs');
  });

  // ---- effects ----
  test('effects: a flash ages and lasts flashLife', () => {
    const s = open();
    fire(s);
    wait(s, 0.05);
    assert.eq(ofType(s, 'flash').length, 1, 'flashes at 0.05 s');
    assert.near(ofType(s, 'flash')[0].age, 0.05, 1e-9, 'age');
    wait(s, 0.02);
    assert.eq(ofType(s, 'flash').length, 0, 'flashes at 0.07 s');
  });

  test('effects: a puff lasts puffLife', () => {
    const s = start(['####', '#S##', '####']);
    fire(s);
    assert.eq(ofType(s, 'puff').length, 1, 'puffs');
    assert.near(ofType(s, 'puff')[0].life, 0.25, 1e-9, 'life');
    wait(s, 0.1, 2);
    assert.eq(ofType(s, 'puff').length, 1, 'puffs at 0.2 s');
    wait(s, 0.1);
    assert.eq(ofType(s, 'puff').length, 0, 'puffs at 0.3 s');
  });

  // ---- gun against a wall ----
  test('muzzle: inside a wall gives a flash and a puff but no bullet', () => {
    for (const ch of ['#', 'T', 'P', 'C', 'B', ' ']) {
      const s = start(['######', `#S${ch}..#`, '######']); // blocker x 32..48, muzzle at 35
      fire(s);
      assert.eq(s.bullets.length, 0, `bullets at '${ch}'`);
      assert.eq(ofType(s, 'flash').length, 1, 'flashes');
      const p = ofType(s, 'puff');
      assert.eq(p.length, 1, 'puffs');
      assert.between(p[0].x, 23.999, 32, 'puff x');
      assert.near(p[0].y, 24, 1e-6, 'puff y');
      assertPuffClear(s);
    }
  });

  test('muzzle: over water still fires', () => {
    const s = start(['######', '#S~..#', '######']);
    fire(s);
    assert.eq(s.bullets.length, 1, 'bullets');
    assert.eq(ofType(s, 'puff').length, 0, 'puffs');
  });

  test('muzzle: a wall corner between centre and muzzle stops the shot', () => {
    // Wall tile x 32..48, y 32..48. From 27,39.5 aiming up-right the line is inside it
    // from 7.1 to 10.6 px, and the muzzle at 11 px is clear again.
    const s = start(['#####', '#S..#', '#.#.#', '#...#', '#####']);
    s.player.x = 27;
    s.player.y = 39.5;
    fire(s, { aimX: 127, aimY: -60.5 });
    assert.eq(s.bullets.length, 0, 'bullets');
    assert.eq(ofType(s, 'puff').length, 1, 'puffs');
    assertPuffClear(s);
  });

  test('muzzle: pushing into a wall and firing puts nothing on the far side', () => {
    const rows = ['#######', '#.....#', '#.....#', '#######', '#.....#', '#..S..#', '#.....#', '#######',
      '#.....#', '#.....#', '#######'];
    for (const [key, dy] of [['up', -1], ['down', 1]]) {
      const s = start(rows); // inner walls span y 48..64 and 112..128
      for (let i = 0; i < 120; i++) {
        D.step(s, input(s, { [key]: true, shots: i % 2, aimX: s.player.x + 3, aimY: s.player.y + dy * 40 }), 1 / 60);
        assertPlayerClear(s);
        for (const o of [...s.bullets, ...s.effects.filter((e) => e.type === 'puff')]) {
          assert.ok(o.y >= 63.999 && o.y <= 112.001, `${key}: something at y ${o.y}`);
        }
      }
    }
  });

  test('bullet: random fire in the dungeon never enters or crosses a wall', () => {
    const s = start();
    const rand = rng(11);
    let keys = {};
    for (let i = 0; i < 1500; i++) {
      if (i % 15 === 0) keys = { up: rand() < 0.5, down: rand() < 0.5, left: rand() < 0.5, right: rand() < 0.5 };
      const a = rand() * Math.PI * 2;
      const dt = rand() < 0.1 ? 2 : rand() * 0.1;
      const old = s.bullets.map((b) => ({ b, x: b.x, y: b.y }));
      D.step(s, input(s, Object.assign({}, keys, {
        shots: rand() < 0.4 ? 1 : 0, aimX: s.player.x + Math.cos(a) * 90, aimY: s.player.y + Math.sin(a) * 90,
      })), dt);
      for (const b of s.bullets) {
        const ch = D.tileAt(s.map, b.x, b.y);
        assert.ok(!D.blocksBullet(ch), `step ${i}: bullet inside '${ch}' at ${b.x},${b.y}`);
      }
      assertPuffClear(s, `step ${i}:`);
      // A surviving bullet may only have clipped less than one 4 px sub-step of a corner.
      for (const o of old) {
        if (!s.bullets.includes(o.b)) continue;
        const len = Math.hypot(o.b.x - o.x, o.b.y - o.y);
        let inside = 0;
        for (let d = 0; d <= len; d += 0.25) {
          const ch = D.tileAt(s.map, o.x + (o.b.x - o.x) * d / len, o.y + (o.b.y - o.y) * d / len);
          inside = D.blocksBullet(ch) ? inside + 0.25 : 0;
          assert.ok(inside <= 4.5, `step ${i}: bullet crossed '${ch}'`);
        }
      }
    }
  });
})();
