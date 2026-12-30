// Gun upgrades and rooms that wake together. Logic only: pictures are in upgrades-view.test.js, and how
// upgrades are found and taken is in drops.test.js.
(function () {
  'use strict';
  const { test, assert, D, rng, input, start, ofType, carve, arena, miniMap, go, goSafe, dist, flood, reaches,
    withoutMathRandom, assertEnemiesClear } = Harness;
  const IDS = ['double', 'spread', 'rear', 'side', 'burst', 'big', 'fast', 'pierce', 'bounce', 'homing', 'heavy', 'crit',
    'close', 'sniper', 'last', 'fire', 'frost', 'poison', 'chain', 'boom'];
  const DEG = Math.PI / 180;
  const have = (s, ...ids) => { s.upgrades = ids; return s; };
  // Open room with the player at 328,328.
  const open = (...ids) => have(arena(41, 41, 20, 20), ...ids);
  // An enemy that is hard to kill, at an offset from 328,328. Each has a room of its own, so it
  // sleeps, still, until something hurts it.
  let rooms = 0;
  const foe = (s, dx, dy = 0, props, type = 'slime') => D.spawnEnemy(s, type, 328 + dx, 328 + dy,
    Object.assign({ hp: 1000, maxHp: 1000, room: `own${rooms++}` }, props));
  const lost = (e) => 1000 - e.hp;
  const near = (actual, want, msg) => assert.near(actual, want, 1e-6, msg);
  // One click, with no time passing.
  const click = (s, over) => D.step(s, input(s, Object.assign({ shots: 1 }, over)), 0);
  // A click to the right, then time for the bullets to land.
  const shoot = (s, seconds = 0.3) => { click(s); go(s, seconds); };
  const heading = (b) => Math.atan2(b.vy, b.vx);
  const off = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
  const dropped = (id, x, y) => ({ type: 'upgrade', id, x, y });
  const press = (s, over) => D.step(s, input(s, Object.assign({ action: true }, over)), 0);
  let shared = null;
  const dungeon = () => shared || (shared = D.createMap());

  // ---- table and state ----
  test('upgrades: 20 in the order of the plan, with names and descriptions the HUD can write', () => {
    assert.same(D.UPGRADES.map((u) => u.id), IDS);
    assert.same(D.UPGRADES.map((u) => u.name), ['DOUBLE SHOT', 'TRIPLE SPREAD', 'REAR SHOT', 'SIDE SHOTS', 'BURST FIRE',
      'BIG BULLETS', 'FAST BULLETS', 'PIERCING', 'BOUNCING', 'HOMING', 'HEAVY ROUNDS', 'CRITICAL HITS', 'POINT BLANK', 'SNIPER',
      'LAST STAND', 'FIRE ROUNDS', 'FROST ROUNDS', 'POISON ROUNDS', 'CHAIN LIGHTNING', 'EXPLOSIVE']);
    for (const { id, desc } of D.UPGRADES) {
      assert.ok(/^[A-Z0-9 \-!.:]{1,28}$/.test(desc) && desc.trim(), `${id}: '${desc}'`);
    }
    assert.ok(D.UPGRADE_CFG && typeof D.UPGRADE_CFG === 'object', 'UPGRADE_CFG');
    assert.eq(D.CFG.upgradeReach, 20, 'upgradeReach');
  });

  test('upgrades: a new state has none, and new fields start at zero', () => {
    const s = open();
    const t = D.createState(D.createMap());
    assert.same([t.upgrades, t.volleys.length], [[], 0]);
    for (const type of ['slime', 'skeleton', 'bat', 'boss']) {
      const e = D.spawnEnemy(s, type, 100, 100);
      assert.same([e.burn, e.frost, e.poison, e.poisonStacks], [0, 0, 0, 0], type);
    }
    click(s);
    const [b] = s.bullets;
    assert.same([b.damage, b.radius, b.flown, b.crit], [1, 0, 0, false], 'bullet');
    go(s, 0.5);
    near(b.flown, 130, 'flown after 0.5 s');
  });

  test('hasUpgrade: only what the state holds', () => {
    const s = open('fire', 'boom');
    assert.same(['fire', 'boom', 'frost', 'constructor', '', undefined].map((id) => !!D.hasUpgrade(s, id)),
      [true, true, false, false, false, false]);
    s.upgrades = [];
    assert.ok(IDS.every((id) => !D.hasUpgrade(s, id)), 'after losing them');
  });

  test('upgrades: with none, shooting is as before and uses no random numbers', () => {
    const s = open();
    const e = foe(s, 60);
    const f = foe(s, 75);
    s.random = () => assert.fail('a random number was used');
    shoot(s);
    assert.same([lost(e), lost(f), s.bullets.length, s.volleys.length], [1, 0, 0, 0]);
    assert.same([e.burn, e.frost, e.poison, e.poisonStacks], [0, 0, 0, 0]);
    assert.eq(ofType(s, 'arc').length + ofType(s, 'blast').length, 0, 'arcs and blasts');
  });

  test('upgrades: unknown and repeated ids do no harm', () => {
    const s = open('double', 'nonsense', 'double', 'heavy', '__proto__', 'constructor', 'heavy', '');
    const e = foe(s, 60);
    click(s);
    assert.same(s.bullets.map((b) => Math.round(b.damage * 1000)), [1050, 1050]);
    go(s, 0.3);
    near(lost(e), 2.1, 'damage');
  });

  // ---- pattern ----
  test('double: two parallel bullets 6 px apart, each x0.7', () => {
    for (const angle of [0, 1, -2.5]) {
      const s = open('double');
      click(s, { aimX: 328 + Math.cos(angle) * 500, aimY: 328 + Math.sin(angle) * 500 });
      assert.eq(s.bullets.length, 2, 'bullets');
      const [a, b] = s.bullets;
      for (const q of [a, b]) {
        assert.angle(heading(q), angle);
        near(Math.hypot(q.vx, q.vy), 260, 'speed');
        near(q.damage, 0.7, 'damage');
      }
      near(dist(a, b), 6, 'distance apart');
      near((a.x + b.x) / 2, 328 + Math.cos(angle) * 11, 'middle x');
      near((a.y + b.y) / 2, 328 + Math.sin(angle) * 11, 'middle y');
    }
  });

  // Direction in whole degrees and damage of each bullet, sorted.
  const pattern = (s) => s.bullets.map((b) => [Math.round(((heading(b) / DEG) % 360 + 360) % 360), +b.damage.toFixed(4)])
    .sort((a, b) => a[0] - b[0] || a[1] - b[1]);

  test('spread, rear and side add bullets at their angles and damage', () => {
    for (const [ids, want] of [
      [['spread'], [[0, 1], [12, 0.5], [348, 0.5]]],
      [['rear'], [[0, 1], [180, 1]]],
      [['side'], [[0, 1], [90, 1], [270, 1]]],
      [['double', 'spread', 'rear', 'side'], [[0, 0.7], [0, 0.7], [12, 0.5], [90, 1], [180, 1], [270, 1], [348, 0.5]]],
    ]) {
      const s = open(...ids);
      click(s);
      assert.same(pattern(s), want, ids.join());
      assert.eq(ofType(s, 'flash').length, 1, `${ids}: flashes`);
      for (const b of s.bullets) {
        const forward = (b.x - 328) * Math.cos(heading(b)) + (b.y - 328) * Math.sin(heading(b));
        near(forward, 11, `${ids}: distance from the player`);
      }
    }
  });

  test('pattern: turns with the aim', () => {
    const s = open('spread', 'rear', 'side');
    click(s, { aimX: 328, aimY: 900 });
    assert.same(pattern(s), [[0, 1], [78, 0.5], [90, 1], [102, 0.5], [180, 1], [270, 1]]);
  });

  test('burst: three patterns 0.07 s apart, all x0.5, and no more', () => {
    const s = open('burst', 'rear');
    click(s);
    const counts = [[0, 2]];
    let clock = 0;
    go(s, 1, null, () => { clock += 0.01; counts.push([clock, s.bullets.length]); }, 0.01);
    for (const [t, n] of counts) {
      if (t < 0.065) assert.eq(n, 2, `bullets at ${t}`);
      if (t > 0.085 && t < 0.135) assert.eq(n, 4, `bullets at ${t}`);
      if (t > 0.155) assert.eq(n, 6, `bullets at ${t}`);
    }
    for (const b of s.bullets) near(b.damage, 0.5, 'damage');
    assert.eq(s.volleys.length, 0, 'volleys left');
  });

  test('burst: later shots use the aim and position of that moment', () => {
    const s = open('burst');
    click(s);
    const old = new Set(s.bullets);
    s.player.x = 200;
    s.player.y = 250;
    go(s, 0.3, { aimX: 200, aimY: 900 });
    const later = s.bullets.filter((b) => !old.has(b));
    assert.eq(later.length, 2, 'later bullets');
    for (const b of later) {
      assert.angle(heading(b), Math.PI / 2);
      assert.near(b.x, 200, 1e-6, 'x');
    }
    assert.angle(heading([...old][0]), 0, 'the first one');
  });

  test('burst: clicks overlap, and long steps lose nothing', () => {
    for (const dt of [0.1, 1 / 240]) {
      const s = open('burst');
      D.step(s, input(s, { shots: 2 }), 0);
      go(s, 0.3, null, null, dt);
      assert.eq(s.bullets.length, 6, `bullets with steps of ${dt}`);
    }
  });

  // ---- bullets ----
  test('big: wider by 3 px and x1.25, but walls still see its centre', () => {
    for (const [ids, side, hit] of [[[], 7.5, 0], [['big'], 7.5, 1.25], [['big'], 10.5, 0]]) {
      const s = open(...ids);
      const e = foe(s, 60, side);
      shoot(s);
      near(lost(e), hit, `${ids} ${side} px off the line`);
    }
    const s = have(start(carve(30, 5, [[1, 1, 28, 3]], { '2,2': 'S' })), 'big');
    s.bullets = [];
    s.player.y = 21; // the wall's edge is at 16
    click(s, { aimY: 21 });
    const [b] = s.bullets;
    near(b.radius, 3, 'radius');
    b.y = 17;
    go(s, 1);
    assert.ok(s.bullets.includes(b) && b.x > 250, 'stopped by a wall it only brushed');
  });

  test('fast and heavy: x1.6 speed with x1.15, and x1.5', () => {
    const s = open('fast');
    click(s);
    near(Math.hypot(s.bullets[0].vx, s.bullets[0].vy), 416, 'speed');
    near(s.bullets[0].damage, 1.15, 'fast');
    have(s, 'heavy');
    s.bullets = [];
    click(s);
    near(s.bullets[0].vx, 260, 'heavy speed');
    near(s.bullets[0].damage, 1.5, 'heavy');
  });

  test('damage: every multiplier known at the shot multiplies together', () => {
    const s = open('double', 'spread', 'burst', 'big', 'fast', 'heavy');
    click(s);
    const all = 0.5 * 1.25 * 1.15 * 1.5;
    const got = s.bullets.map((b) => b.damage).sort();
    [0.5, 0.5, 0.7, 0.7].forEach((k, i) => near(got[i], k * all, `bullet ${i}`));
  });

  test('pierce: hits two, stops in the third, each once, at any frame rate', () => {
    for (const dt of [1 / 240, 1 / 60, 0.1]) {
      const s = open('pierce');
      const foes = [40, 70, 100, 130].map((x) => foe(s, x));
      click(s);
      go(s, 0.6, null, null, dt);
      assert.same(foes.map(lost), [1, 1, 1, 0], `steps of ${dt}`);
      assert.eq(s.bullets.length, 0, 'bullets');
    }
  });

  test('pierce: never hits the same enemy twice, and goes on through the dead', () => {
    const s = open('pierce');
    const boss = foe(s, 60, 0, null, 'boss');
    click(s);
    go(s, 0.4, null, null, 1 / 240);
    assert.same([lost(boss), s.bullets.length], [1, 1], 'boss');
    const t = open('pierce');
    const bats = [40, 60, 80, 100].map((x) => foe(t, x, 0, { hp: 1 }, 'bat'));
    shoot(t, 0.45);
    assert.same([t.enemies.length, bats[3].hp, ofType(t, 'poof').length > 0], [1, 1, true], 'bats');
  });

  // A corridor along x with walls at 16 and 304; the player stands near its left end.
  const corridor = (...ids) => have(start(carve(20, 3, [[1, 1, 18, 1]], { '9,1': 'S' })), ...ids);
  test('bounce: turns back at two walls and ends at the third', () => {
    const s = corridor('bounce');
    click(s);
    const [b] = s.bullets;
    const speeds = [Math.sign(b.vx)];
    go(s, 1.9, null, () => {
      if (!s.bullets.includes(b)) return;
      assert.between(b.x, 16, 304, 'x');
      near(Math.hypot(b.vx, b.vy), 260, 'speed');
      if (Math.sign(b.vx) !== speeds[speeds.length - 1]) speeds.push(Math.sign(b.vx));
    });
    assert.same(speeds.slice(0, 2), [1, -1], 'first bounce');
    const t = corridor('bounce', 'fast'); // fast enough to reach the third wall in its 2 s
    click(t);
    const [c] = t.bullets;
    const turns = [1];
    let gone = 0;
    go(t, 1.95, null, () => {
      if (t.bullets.includes(c)) { if (Math.sign(c.vx) !== turns[turns.length - 1]) turns.push(Math.sign(c.vx)); } else gone = gone || t.time;
    });
    assert.same(turns, [1, -1, 1], 'directions');
    assert.between(gone, 1.6, 1.85, 'time of the third wall'); // 141 + 288 + 288 px at 416 px/s
  });

  test('bounce: a slanted bullet keeps its speed along the wall', () => {
    const s = have(arena(41, 41, 20, 38), 'bounce');
    click(s, { aimX: s.player.x + 100, aimY: s.player.y + 50 });
    const [b] = s.bullets;
    const { vx, vy } = b;
    go(s, 0.5);
    near(b.vx, vx, 'vx');
    near(b.vy, -vy, 'vy');
  });

  test('bounce: may hit again an enemy that it has pierced', () => {
    const s = corridor('bounce', 'pierce');
    s.player.x = 100;
    const e = D.spawnEnemy(s, 'slime', 240, 24, { hp: 1000, maxHp: 1000, speed: 0 });
    shoot(s, 1);
    assert.eq(lost(e), 2, 'damage');
  });

  test('bounce: no bullet is ever inside a wall or a closed door, corners included', () => {
    const random = rng(5);
    const marks = { '3,3': 'S', '9,5': 'P', '10,6': 'C', '6,9': 'P', '14,3': 'B' };
    for (const ids of [['bounce'], ['bounce', 'fast', 'spread', 'side'], ['bounce', 'homing', 'big', 'double']]) {
      const s = have(start(carve(20, 14, [[1, 1, 18, 12]], marks)), ...ids);
      s.doors = [{ x: 12, y: 8, w: 1, h: 2, open: false }];
      s.player.x = s.player.y = 24;
      let turned = 0;
      for (let i = 0; i < 260; i++) {
        const a = i % 4 ? random() * 7 : Math.PI / 4;
        const before = s.bullets.map((b) => [b, b.vx, b.vy]);
        D.step(s, input(s, { shots: 1, right: i % 40 < 20, down: i % 80 > 50, aimX: s.player.x + Math.cos(a) * 99, aimY: s.player.y + Math.sin(a) * 99 }),
          [1 / 60, 0.1, 1 / 240][i % 3]);
        turned += before.filter(([b, x, y]) => b.vx * x < 0 || b.vy * y < 0).length;
        for (const b of s.bullets) assert.ok(!D.solidAt(s, b.x, b.y, 'bullet'), `${ids}: step ${i}: bullet in a wall at ${b.x},${b.y}`);
      }
      assert.ok(turned > 20, `${ids}: only ${turned} bounces`);
    }
  });

  test('homing: bends to an enemy off its line, by at most 4 rad/s, at steady speed', () => {
    for (const [ids, hits] of [[[], 0], [['homing'], 1]]) {
      const s = open(...ids);
      const e = foe(s, 85, 22);
      click(s);
      let last = 0;
      go(s, 0.6, null, () => {
        const [b] = s.bullets;
        if (!b) return;
        assert.ok(off(heading(b), last) <= 4 / 60 + 1e-6, `turned ${off(heading(b), last)} rad in a step`);
        near(Math.hypot(b.vx, b.vy), 260, 'speed');
        last = heading(b);
      });
      assert.eq(lost(e), hits, `${ids}: damage`);
    }
  });

  // Largest turn of a homing bullet that starts at 328,328.
  function turnOf(s, seconds = 0.15) {
    click(s);
    const [b] = s.bullets;
    let most = 0;
    go(s, seconds, null, () => { most = Math.max(most, off(heading(b), 0)); });
    return most;
  }
  test('homing: ignores enemies too far away or behind a wall, and prefers the nearest', () => {
    let s = open('homing');
    foe(s, 40, 125);
    near(turnOf(s), 0, 'far away');
    s = open('homing');
    s.map.grid[22] = '#'.repeat(41);
    foe(s, 60, 60);
    near(turnOf(s), 0, 'behind a wall');
    s = open('homing');
    foe(s, 60, 70);
    foe(s, 60, -40);
    click(s);
    const [b] = s.bullets;
    go(s, 0.05);
    assert.ok(b.vy < 0, 'not towards the nearer one');
  });

  test('homing: a piercing bullet does not turn back to an enemy it has hit', () => {
    const s = open('homing', 'pierce');
    const e = foe(s, 40, 3);
    click(s);
    const [b] = s.bullets;
    while (lost(e) === 0 && s.time < 1) go(s, 1 / 60);
    const angle = heading(b);
    go(s, 0.3);
    assert.eq(lost(e), 1, 'damage');
    assert.ok(off(heading(b), angle) < 0.08, 'it turned');
  });

  test('crit: about a fifth of bullets, x3, from the run\'s generator', () => {
    const s = open('crit', 'double');
    const flags = (seed) => withoutMathRandom(() => {
      s.random = D.createRng(seed);
      const out = [];
      for (let i = 0; i < 100; i++) {
        s.bullets = [];
        D.step(s, input(s, { shots: 10 }), 0);
        out.push(...s.bullets.map((b) => b.crit));
      }
      return out;
    });
    const first = flags(1);
    assert.eq(first.length, 2000, 'bullets');
    assert.between(first.filter(Boolean).length, 320, 480, 'critical bullets out of 2000');
    assert.ok(first.some((c, i) => i % 2 && c !== first[i - 1]), 'a volley is all critical or not at all');
    assert.same(flags(1), first, 'the same seed');
    assert.ok(flags(2).join() !== first.join(), 'another seed gives the same');
    have(s, 'crit');
    for (const want of [true, false]) {
      const e = foe(s, 60);
      do { s.bullets = []; click(s); } while (s.bullets[0].crit !== want);
      go(s, 0.3);
      near(lost(e), want ? 3 : 1, `critical ${want}`);
      s.enemies = [];
    }
  });

  // Damage to an enemy whose edge is this many px from the muzzle.
  function atRange(px, ids, dt = 1 / 60) {
    const s = open(...ids);
    const e = foe(s, 11 + px + 6);
    click(s);
    go(s, 0.8, null, null, dt);
    return lost(e);
  }
  test('close and sniper: x1.75 by the distance flown to the hit, at any frame rate', () => {
    for (const dt of [1 / 60, 0.1]) {
      for (const [px, close, sniper] of [[2, 1.75, 1], [46, 1.75, 1], [54, 1, 1], [66, 1, 1], [74, 1, 1.75], [124, 1, 1.75], [200, 1, 1.75]]) {
        near(atRange(px, ['close'], dt), close, `close at ${px}, steps of ${dt}`);
        near(atRange(px, ['sniper'], dt), sniper, `sniper at ${px}, steps of ${dt}`);
      }
      near(atRange(124, ['sniper', 'fast'], dt), 1.75 * 1.15, `fast sniper, steps of ${dt}`);
    }
    const s = open('close');
    const e = foe(s, 9); // hit before the bullet leaves the muzzle
    click(s);
    near(lost(e), 1.75, 'close at the muzzle');
  });

  test('sniper: a bounce counts the whole way flown', () => {
    const s = corridor('sniper', 'bounce'); // player at 152
    const e = D.spawnEnemy(s, 'slime', 100, 24, { hp: 1000, maxHp: 1000, room: 'own', speed: 0 });
    click(s);
    go(s, 1.6);
    near(lost(e), 1.75, 'damage');
  });

  test('last: x2 with 2 hearts or fewer at the moment of the hit', () => {
    for (const [fired, landed, want] of [[3, 3, 1], [2, 2, 2], [1, 1, 2], [6, 2, 2], [2, 3, 1]]) {
      const s = open('last');
      const e = foe(s, 80);
      s.player.hp = fired;
      click(s);
      s.player.hp = landed;
      go(s, 0.4);
      near(lost(e), want, `${fired} hearts, then ${landed}`);
    }
  });

  // ---- burning, frozen, poisoned ----
  test('fire: burns 0.75 a second for 2 s in ticks of 0.5 s, at any frame rate', () => {
    for (const dt of [1 / 60, 0.05, 0.1]) {
      const s = open('fire');
      const e = foe(s, 9, 0, { speed: 0 });
      click(s);
      assert.near(e.burn, 2, 1e-9, 'burn');
      near(lost(e), 1, 'the hit');
      const drops = [];
      let hp = e.hp;
      go(s, 2.5, null, () => { if (e.hp < hp) { drops.push(hp - e.hp); hp = e.hp; } }, dt);
      assert.eq(drops.length, 4, `ticks with steps of ${dt}`);
      drops.forEach((d) => near(d, 0.375, 'tick'));
      assert.eq(e.burn, 0, 'burn afterwards');
    }
  });

  test('fire: a new hit restarts the burning and does not add to it', () => {
    const s = open('fire');
    const e = foe(s, 9, 0, { speed: 0 });
    click(s);
    go(s, 1.1);
    click(s);
    assert.near(e.burn, 2, 1e-9, 'burn after the second hit');
    go(s, 2.6);
    assert.between(lost(e) - 2, 1.8, 2.7, 'burn damage over 3.1 s'); // 2.3 on average
  });

  test('frost: 1.5 s at 60% speed, the boss at 80%, restarted by a hit', () => {
    const s = open('frost');
    const e = foe(s, 9, 0, { speed: 0 });
    click(s);
    assert.near(e.frost, 1.5, 1e-9, 'frost');
    near(lost(e), 1, 'damage');
    go(s, 1);
    assert.near(e.frost, 0.5, 0.02, 'after 1 s');
    click(s);
    assert.near(e.frost, 1.5, 1e-9, 'after another hit');
    go(s, 1.6);
    assert.eq(e.frost, 0, 'in the end');

    const travelled = (type, frost, props) => {
      const q = open();
      const f = foe(q, -230, 0, Object.assign({ awake: true, frost }, props), type);
      let way = 0;
      let last = { x: f.x, y: f.y };
      goSafe(q, props ? 0.8 : 3, null, () => {
        way += props && f.mode !== 'charge' ? 0 : dist(f, last);
        last = { x: f.x, y: f.y };
        if (frost) f.frost = 1.5;
      });
      return way;
    };
    for (const [type, factor] of [['slime', 0.6], ['bat', 0.6], ['skeleton', 0.6]]) {
      assert.near(travelled(type, 1.5) / travelled(type, 0), factor, 0.05, type);
    }
    const charge = { mode: 'charge', modeTime: 0, angle: 0 };
    assert.near(travelled('boss', 1.5, charge) / travelled('boss', 0, charge), 0.8, 0.05, 'charge');
    const walk = { mode: 'walk', modeTime: 0 };
    const step = (frost) => {
      const q = open();
      const f = foe(q, -230, 0, Object.assign({ awake: true, frost }, walk), 'boss');
      goSafe(q, 1);
      return f.x - 98;
    };
    assert.near(step(1.5) / step(0), 0.8, 0.05, 'boss walking');
  });

  test('frost: does not change when a skeleton shoots', () => {
    const times = [0, 1.5].map((frost) => {
      const s = open();
      const e = foe(s, 60, 0, { awake: true, frost }, 'skeleton');
      const seen = new Set();
      const out = [];
      goSafe(s, 4, null, () => {
        if (frost) e.frost = 1.5;
        for (const b of s.enemyBullets) if (!seen.has(b)) { seen.add(b); out.push(s.time); }
      });
      return out;
    });
    assert.ok(times[0].length >= 2, 'no shots');
    assert.eq(times[1].length, times[0].length, 'shots');
    times[0].forEach((t, i) => assert.near(times[1][i] - times[1][0], t - times[0][0], 0.05, `shot ${i}`));
  });

  test('poison: 0.15 a second for each of up to 5 stacks, for 4 s after the last hit', () => {
    for (const [hits, stacks] of [[1, 1], [3, 3], [5, 5], [7, 5]]) {
      const s = open('poison');
      const e = foe(s, 9, 0, { speed: 0 });
      D.step(s, input(s, { shots: hits }), 0);
      assert.same([e.poisonStacks, e.poison], [stacks, 4], `${hits} hits`);
      go(s, 4.5, null, null, 0.05);
      assert.near(lost(e) - hits, stacks * 0.6, 1e-4, `${hits} hits: poison damage`);
      assert.same([e.poisonStacks, e.poison], [0, 0], 'afterwards');
    }
    const s = open('poison');
    const e = foe(s, 9, 0, { speed: 0 });
    click(s);
    go(s, 3);
    click(s);
    assert.near(e.poison, 4, 1e-9, 'restarted');
    assert.eq(e.poisonStacks, 2, 'stacks');
  });

  test('burning and poison kill, once, with normal drops', () => {
    for (const id of ['fire', 'poison']) {
      const s = open(id);
      const e = foe(s, 60, 0, { hp: 1.05, hasKey: true });
      let poofs = 0;
      let seen = 0;
      click(s);
      go(s, 3, null, () => {
        const n = ofType(s, 'poof').length;
        if (n > seen) poofs += n - seen;
        seen = n;
      });
      assert.same([s.enemies.length, poofs, s.pickups.map((p) => p.type)], [0, 1, ['key']], id);
      assert.ok(e.hp <= 0, 'hp');
    }
  });

  // ---- arcs and blasts ----
  test('chain: arcs to the two nearest others in reach and in sight, for half of the hit', () => {
    const s = open('chain');
    const hit = foe(s, 60);
    const [a, b, c, far] = [[60, 25], [60, -35], [60, 48], [60, -75]].map(([x, y]) => foe(s, x, y));
    click(s);
    while (lost(hit) === 0 && s.time < 1) go(s, 1 / 60);
    assert.same([hit, a, b, c, far].map(lost), [1, 0.5, 0.5, 0, 0], 'damage');
    const arcs = ofType(s, 'arc');
    assert.eq(arcs.length, 2, 'arc effects');
    for (const arc of arcs) {
      assert.near(arc.life, 0.12, 1e-9, 'life');
      const ends = [{ x: arc.x, y: arc.y }, { x: arc.x2, y: arc.y2 }];
      assert.ok(ends.some((p) => dist(p, hit) < 14) && ends.some((p) => dist(p, a) < 14 || dist(p, b) < 14), 'arc ends');
    }
    go(s, 0.2);
    assert.eq(ofType(s, 'arc').length, 0, 'arcs afterwards');
  });

  test('chain: not through walls, takes the bonus of the hit, and works from a kill', () => {
    let s = open('chain');
    s.map.grid[21] = '#'.repeat(41); // y 336 to 352
    let hit = foe(s, 60);
    let other = foe(s, 60, 34);
    shoot(s);
    assert.same([lost(hit), lost(other)], [1, 0], 'behind a wall');
    s = open('chain', 'close', 'heavy');
    hit = foe(s, 40);
    other = foe(s, 40, 30);
    shoot(s);
    near(lost(other), 0.5 * 1.5 * 1.75, 'half of a strengthened hit');
    s = open('chain');
    foe(s, 60, 0, { hp: 1 }, 'bat');
    other = foe(s, 60, 30);
    shoot(s);
    assert.same([s.enemies.length, lost(other)], [1, 0.5], 'after a kill');
  });

  test('boom: half damage to others within 28 px of a hit, not to the one hit, never further', () => {
    const s = open('boom', 'heavy');
    const [hit, beside, far] = [[60, 0], [60, 18], [60, -48]].map(([x, y]) => foe(s, x, y));
    click(s);
    while (lost(hit) === 0 && s.time < 1) go(s, 1 / 60);
    assert.same([hit, beside, far].map(lost), [1.5, 0.75, 0]);
    const [blast] = ofType(s, 'blast');
    assert.ok(blast, 'no blast effect');
    assert.near(blast.life, 0.25, 1e-9, 'life');
    assert.near(blast.radius, 28, 1e-9, 'radius');
    assert.ok(dist(blast, hit) < 14, 'blast is elsewhere');
    go(s, 0.3);
    assert.eq(ofType(s, 'blast').length, 0, 'blasts afterwards');
  });

  test('boom: also at walls, on either side of a muzzle or a wall, and never hurts the player', () => {
    let s = have(arena(12, 9, 3, 4), 'boom'); // right wall at x 176, player at 56,72
    let e = D.spawnEnemy(s, 'slime', 166, 90, { hp: 1000, maxHp: 1000, room: 'own' });
    shoot(s, 0.6);
    near(lost(e), 0.5, 'beside the wall');
    s = have(arena(12, 9, 3, 4), 'boom');
    s.player.x = 170; // the muzzle is in the wall
    e = D.spawnEnemy(s, 'slime', 168, 92, { hp: 1000, maxHp: 1000, room: 'own' });
    click(s);
    assert.same([lost(e), s.bullets.length, ofType(s, 'blast').length, s.player.hp, s.player.hurt], [0.5, 0, 1, 6, 0], 'at the muzzle');
    s = have(start(carve(20, 9, [[1, 1, 8, 7], [10, 1, 9, 7]], { '4,4': 'S' })), 'boom'); // wall at x 144 to 160
    e = D.spawnEnemy(s, 'slime', 166, 72, { hp: 1000, maxHp: 1000 });
    shoot(s, 0.5);
    assert.eq(lost(e), 0, 'through a wall');
  });

  test('arcs, blasts, burning and poison spread nothing further', () => {
    const s = open('chain', 'boom', 'fire', 'frost', 'poison');
    const hit = foe(s, 60, 0, { speed: 0 });
    const second = foe(s, 78, 0, { speed: 0 });
    const third = foe(s, 96, 0, { speed: 0 });
    const fourth = foe(s, 132, 0, { speed: 0 }); // 72 px from the first, 36 from the third
    click(s);
    while (lost(hit) === 0 && s.time < 1) go(s, 1 / 60);
    assert.same([hit, second, third, fourth].map(lost), [1, 1, 0.5, 0]);
    for (const e of [second, third, fourth]) assert.same([e.burn, e.frost, e.poison, e.poisonStacks], [0, 0, 0, 0]);
    const shown = ofType(s, 'arc').length + ofType(s, 'blast').length;
    assert.eq(shown, 3, 'two arcs and a blast');
    go(s, 5, null, () => {
      if (s.time > 0.8) assert.eq(ofType(s, 'arc').length + ofType(s, 'blast').length, 0, 'later arcs and blasts');
    }, 0.05);
    assert.same([second, third, fourth].map(lost), [1, 0.5, 0], 'later damage');
    near(lost(hit), 1 + 1.5 + 0.6, 'burning and poison');
  });

  test('muzzle: each bullet of a volley checks its own line, with its effects', () => {
    const s = open('side', 'rear', 'fire', 'pierce');
    const [left, right, behind] = [[0, -13], [0, 13], [-13, 0]].map(([x, y]) => foe(s, x, y));
    click(s);
    assert.same([left, right, behind].map((e) => [lost(e), e.burn]), [[1, 2], [1, 2], [1, 2]]);
    assert.same([s.bullets.length, ofType(s, 'flash').length], [4, 1], 'pierced bullets and flashes');
    const t = have(arena(12, 9, 3, 4), 'rear');
    t.player.x = 22; // back to the wall
    click(t);
    assert.same([t.bullets.length, t.bullets[0].vx > 0, ofType(t, 'puff').length], [1, true, 1], 'against a wall');
  });

  // ---- health and waking ----
  test('damageEnemy: exact and fractional; at most 1e-6 left is dead', () => {
    const s = have(open(), ...IDS);
    const e = foe(s, 100);
    D.damageEnemy(s, e, 0.25);
    assert.same([e.hp, e.burn, ofType(s, 'arc').length], [999.75, 0, 0]);
    const bat = foe(s, 100, 100, { hp: 1 }, 'bat');
    for (let i = 0; i < 10; i++) {
      assert.ok(s.enemies.includes(bat), `dead after ${i} tenths`);
      D.damageEnemy(s, bat, 0.1);
    }
    assert.ok(!s.enemies.includes(bat), 'alive after ten tenths');
    for (const [left, alive] of [[5e-7, false], [2e-6, true], [0.01, true]]) {
      const f = foe(s, -100, 0, { hp: 3 });
      D.damageEnemy(s, f, 3 - left);
      assert.eq(s.enemies.includes(f), alive, `${left} left`);
    }
  });

  test('waking: arcs, blasts and burning wake the room of whoever they hurt', () => {
    for (const id of ['chain', 'boom']) {
      const s = open(id);
      foe(s, 60);
      foe(s, 60, 18, { room: 'x' });
      const mate = foe(s, 200, 200, { room: 'x' });
      const other = foe(s, 200, -200, { room: 'y' });
      shoot(s);
      assert.same([mate.awake, other.awake], [true, false], id);
    }
    for (const id of ['fire', 'poison']) {
      const s = open(id);
      foe(s, 60, 0, { room: 'x' });
      shoot(s);
      const late = foe(s, 200, 200, { room: 'x' });
      go(s, 0.6);
      assert.ok(late.awake, id);
    }
  });

  test('waking: a shot that hits nobody and damage of nothing wake nobody', () => {
    const s = open();
    const foes = [[60, 20], [80, -20]].map(([x, y]) => foe(s, x, y, { room: 'x' }));
    go(s, 1.5, { shots: 1 });
    for (const amount of [0, -1, NaN]) D.damageEnemy(s, foes[0], amount);
    assert.same(foes.map((e) => e.awake), [false, false]);
  });

  // ---- floors ----
  // Presses Space on stairs that lie under the player.
  const down = (s) => {
    s.stairs = { x: s.player.x, y: s.player.y };
    press(s);
  };

  // ---- keeping and losing ----
  test('upgrades: kept down the stairs, lost on the restart after death', () => {
    const s = D.createRun({ seed: 5, map: dungeon() });
    have(s, 'fire', 'boom');
    down(s);
    assert.same([s.floor, s.upgrades], [2, ['fire', 'boom']], 'next floor');
    D.damagePlayer(s, 99);
    go(s, 1);
    assert.eq(s.mode, 'dead', 'mode');
    press(s);
    assert.same([s.mode, s.floor, s.upgrades, s.pickups], ['play', 1, [], []], 'restart');
  });

  test('burst: waiting shots are dropped by death, stairs and restart', () => {
    for (const how of ['death', 'stairs']) {
      const s = D.createRun({ seed: 5, map: dungeon() });
      s.enemies = [];
      have(s, 'burst');
      click(s);
      assert.ok(s.volleys.length > 0, 'nothing waiting');
      if (how === 'stairs') down(s);
      else D.damagePlayer(s, 99);
      go(s, 1 / 60);
      assert.eq(s.volleys.length, 0, `volleys after ${how}`);
      if (how === 'death') {
        go(s, 0.9);
        assert.eq(ofType(s, 'flash').length + s.volleys.length, 0, 'shots while dead');
        press(s);
      }
      go(s, 0.3, null, () => assert.eq(s.bullets.length + ofType(s, 'flash').length, 0, `bullets after ${how}`));
    }
  });

  test('one step: Space with a deadly hit or the stairs leaves a sound state', () => {
    const s = D.createRun({ seed: 5, map: dungeon() });
    const sound = (where) => {
      assert.ok(new Set(s.upgrades).size === s.upgrades.length && s.upgrades.length <= 1, `${where}: ${s.upgrades}`);
      assert.eq(s.pickups.length, where === 'dying' ? 1 - s.upgrades.length : 0, `${where}: upgrades left lying`);
    };
    s.player.hp = 1;
    s.pickups = [dropped('fire', s.player.x + 5, s.player.y)];
    s.enemyBullets = [{ x: s.player.x, y: s.player.y, vx: 1, vy: 0, life: 1 }];
    press(s);
    assert.eq(s.mode, 'dead', 'mode');
    sound('dying');
    const had = s.upgrades.slice();
    assert.eq(D.nearUpgrade(s), null, 'nearUpgrade when dead');
    press(s);
    assert.same([s.mode, s.upgrades], ['dead', had], 'Space when dead');
    go(s, 1);
    press(s);
    assert.same([s.mode, s.upgrades], ['play', []], 'restart');
    sound('restart');
    s.pickups = [dropped('fire', s.player.x + 5, s.player.y)];
    down(s);
    assert.same([s.floor, s.upgrades], [1, ['fire']], 'Space beside both');
    sound('upgrade');
    down(s);
    assert.same([s.floor, s.upgrades], [2, ['fire']], 'the next press');
    sound('stairs');
    assert.ok(s.enemies.every((e) => !s.upgrades.includes(e.upgrade)), 'the new floor offers an owned one');
  });

  test('one step: the Space that restarts takes nothing, even beside an upgrade', () => {
    const s = D.createRun({ seed: 1, map: miniMap() });
    s.enemies = [];
    s.pickups = [dropped('fire', s.map.spawn.x, s.map.spawn.y)];
    D.damagePlayer(s, 99);
    go(s, 1);
    assert.eq(s.pickups.length, 1, 'upgrades lying there before the restart');
    press(s);
    assert.same([s.mode, s.upgrades, s.pickups], ['play', [], []]);
  });

  // ---- several things at once ----
  test('volley: an enemy killed by one bullet lets the others through, and dies once', () => {
    const s = open('double', 'chain', 'boom', 'fire', 'poison', 'heavy');
    foe(s, 60, 0, { hp: 1 }, 'bat');
    const beyond = foe(s, 160);
    let poofs = 0;
    click(s);
    go(s, 0.7, null, () => { poofs = Math.max(poofs, ofType(s, 'poof').length); });
    assert.same([poofs, s.enemies.length, lost(beyond) > 1.04], [1, 1, true]);
  });

  test('key: a carrier killed by any effect over water drops one reachable key', () => {
    for (const how of ['fire', 'poison', 'chain', 'boom']) {
      const marks = { '2,4': 'S' };
      for (let y = 1; y < 8; y++) for (let x = 8; x < 13; x++) marks[`${x},${y}`] = '~';
      const s = have(start(carve(20, 9, [[1, 1, 18, 7]], marks)), how);
      const ail = how === 'fire' || how === 'poison';
      const hp = ail ? 1.05 : 0.3;
      D.spawnEnemy(s, 'bat', 168, ail ? 72 : 88, { hp, maxHp: 2, hasKey: true, room: 'a', speed: 0 });
      if (!ail) D.spawnEnemy(s, 'bat', 168, 72, { hp: 50, maxHp: 50, room: 'b', speed: 0 });
      let most = 0;
      click(s);
      go(s, 2, null, () => { most = Math.max(most, s.pickups.filter((p) => p.type === 'key').length); });
      const keys = s.pickups.filter((p) => p.type === 'key');
      assert.same([keys.length, most, s.enemies.length], [1, 1, ail ? 0 : 1], how);
      assert.ok(reaches(s, flood(s, s.player), keys[0]), `${how}: key out of reach`);
    }
  });

  test('bullets: at most 300 at once, and the oldest go first', () => {
    const s = open('double', 'spread', 'rear', 'side');
    D.step(s, input(s, { shots: 40 }), 0); // 280
    const first = s.bullets.slice();
    assert.eq(first.length, 280, 'below the limit');
    D.step(s, input(s, { shots: 20 }), 0);
    assert.eq(s.bullets.length, 300, 'bullets');
    assert.eq(s.bullets.filter((b) => first.includes(b)).length, 160, 'old ones left');
    assert.ok(first.slice(-160).every((b) => s.bullets.includes(b)), 'not the oldest went');
    const t = open();
    D.step(t, input(t, { shots: 1000 }), 0);
    assert.eq(t.bullets.length, 300, 'without upgrades');
  });

  test('all 20: bad steps are safe', () => {
    for (const dt of [0, NaN, -1, 1e9, Infinity]) {
      const s = open(...IDS);
      [40, 70, 100].forEach((x) => foe(s, x, 5, { awake: true }));
      for (let i = 0; i < 4; i++) D.step(s, input(s, { shots: 1 }), dt);
      for (const o of [...s.bullets, ...s.enemies, ...s.effects]) assert.ok(Number.isFinite(o.x + o.y), `dt ${dt}: position`);
      for (const b of s.bullets) assert.ok(Number.isFinite(b.vx + b.vy + b.flown + b.damage), `dt ${dt}: bullet`);
      for (const e of s.enemies) assert.ok(Number.isFinite(e.hp + e.burn + e.frost + e.poison), `dt ${dt}: enemy`);
    }
  });

  test('all 20: rapid clicking in a crowd stays cheap and sound', () => {
    const s = D.createRun({ seed: 6, map: dungeon() });
    have(s, ...IDS);
    s.enemies = [];
    s.player.x = 29 * 16;
    s.player.y = 22 * 16; // the pillared hall
    for (let i = 0; i < 30; i++) D.spawnEnemy(s, ['slime', 'skeleton', 'bat'][i % 3], (22 + (i % 8) * 2) * 16, (17 + Math.floor(i / 8) * 3) * 16 + 24, { hp: 1e5, maxHp: 1e5 });
    s.enemies = s.enemies.filter((e) => !D.blocksPlayer(D.tileAt(s.map, e.x, e.y)) && !D.sim.boxBlocked(s, e.x, e.y, { half: 5, kind: 'player' }));
    assert.ok(s.enemies.length >= 20, `only ${s.enemies.length} enemies`);
    let cost = 0;
    const steps = 150;
    for (let i = 0; i < steps; i++) {
      s.player.hurt = 1;
      const over = { shots: i % 3 ? 0 : 1, aimX: s.player.x + Math.cos(i * 0.3) * 90, aimY: s.player.y + Math.sin(i * 0.3) * 90 };
      const began = performance.now();
      D.step(s, input(s, over), 1 / 60);
      cost += performance.now() - began;
      assert.ok(s.bullets.length <= 300, `${s.bullets.length} bullets`);
      if (i % 10 === 0) {
        for (const b of s.bullets) assert.ok(!D.solidAt(s, b.x, b.y, 'bullet'), `step ${i}: bullet in a wall`);
        assertEnemiesClear(s, `step ${i}`);
      }
    }
    // The goal is 4 ms; the margin is for slow or busy machines.
    assert.ok(cost / steps < 12, `${(cost / steps).toFixed(2)} ms per step`);
  });
})();
