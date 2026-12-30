// QA stress tests for enemies, key, boss and floors: whole floors played with real input only,
// and several things happening in the same step.
(function () {
  'use strict';
  const {
    test, assert, D, input, dist, tileOf, flood, go, goSafe, assertPlayerClear, assertEnemiesClear,
  } = Harness;
  const DT = 1 / 60;
  const bossOf = (s) => s.enemies.find((e) => e.type === 'boss');
  const sees = (s, to) => D.sim.lineClear(s, s.player, to);

  // Things that must hold after every step of a run in the dungeon.
  function assertSound(s, where) {
    assertPlayerClear(s, where);
    assertEnemiesClear(s, where);
    const boss = bossOf(s);
    if (boss) assert.eq(D.roomAt(s.map, boss.x, boss.y), 'crypt', `${where}: boss room`);
    else assert.ok(s.stairs, `${where}: neither boss nor stairs`);
    const keys = s.enemies.filter((e) => e.hasKey).length + s.pickups.filter((p) => p.type === 'key').length
      + (s.hasKey ? 1 : 0) + (s.doors.every((d) => d.open || d.sealed) ? 1 : 0); // sealed: used too
    assert.eq(keys, 1, `${where}: keys on the floor, held or used`);
    assert.ok(s.player.hp >= 0 && s.player.hp <= s.player.maxHp, `${where}: hp ${s.player.hp}`);
  }

  // A plain player: walks to what it needs next and shoots four times a second at the
  // nearest enemy in sight. It never dodges.
  function player() {
    const field = { key: '', map: null, steps: null };
    let target = null;
    let wait = 0;
    let hp = 0;
    let idle = 0;
    return (s) => {
      const p = s.player;
      const key = s.pickups.find((i) => i.type === 'key');
      const open = s.doors.every((d) => d.open || d.sealed); // the way to the boss, or in with it
      let goal;
      if (s.stairs) goal = s.stairs;
      else if (open) goal = bossOf(s);
      else if (s.hasKey) goal = s.map.stairs;
      else if (key) goal = key;
      else {
        if (!s.enemies.includes(target)) {
          const steps = flood(s, p, false);
          const far = (e) => {
            const t = tileOf(e);
            const n = steps[t.y * s.map.cols + t.x];
            return n < 0 ? 500 : n; // a bat over water
          };
          [target] = s.enemies.filter((e) => e.type !== 'boss').sort((a, b) => far(a) - far(b) || a.id - b.id);
        }
        goal = target;
      }
      const over = { action: D.nearStairs(s) }; // Space, for the stairs only
      const near = (e) => dist(e, p) < 180 && sees(s, e);
      const [foe] = s.enemies.filter(near).sort((a, b) => dist(a, p) - dist(b, p));
      if (foe) Object.assign(over, { aimX: foe.x, aimY: foe.y });
      if (foe && --wait <= 0) {
        over.shots = 1;
        wait = 15;
      }
      // Close enough to a target in plain sight: stand and shoot, but walk on when that does
      // nothing for 2 s, as a corner may be in the way of the shots.
      if (foe && foe.hp !== hp) [hp, idle] = [foe.hp, 0];
      if (goal === foe && foe && dist(foe, p) < 90 && idle++ < 120) return input(s, over);

      const at = tileOf(goal);
      const name = `${at.x},${at.y},${open},${s.hasKey}`;
      if (field.key !== name || field.map !== s.map) Object.assign(field, { key: name, map: s.map, steps: flood(s, goal, s.hasKey) });
      const here = tileOf(p);
      const steps = field.steps[here.y * s.map.cols + here.x];
      let to = goal;
      if (steps > 0) {
        const [dx, dy] = [[1, 0], [-1, 0], [0, 1], [0, -1]]
          .find(([i, j]) => field.steps[(here.y + j) * s.map.cols + here.x + i] === steps - 1);
        to = { x: (here.x + dx + 0.5) * 16, y: (here.y + dy + 0.5) * 16 };
      }
      return input(s, Object.assign(over, {
        left: to.x < p.x - 1, right: to.x > p.x + 1, up: to.y < p.y - 1, down: to.y > p.y + 1,
      }));
    };
  }

  test('floors: a plain player can finish floors 1 to 5 on every seed tried', () => {
    for (let n = 0; n < 15; n++) {
      const floor = 1 + (n % 5);
      const s = D.createRun({ seed: 900 + n, floor });
      const next = player();
      const where = `seed ${900 + n} floor ${floor}`;
      let i = 0;
      for (; i < 400 * 60 && s.floor === floor; i++) {
        D.step(s, next(s), DT);
        assert.eq(s.mode, 'play', `${where}: mode`);
        s.player.hp = s.player.maxHp; // whether it can be finished, not how hard it is
        if (i % 10 === 0 && s.floor === floor) assertSound(s, `${where} step ${i}`);
      }
      const p = s.player;
      assert.eq(s.floor, floor + 1, `${where}: stuck at ${p.x.toFixed(0)},${p.y.toFixed(0)}, floor`);
    }
  });

  test('session: many deaths, restarts and floors leave nothing piled up', () => {
    const s = D.createRun({ seed: 77 });
    const next = player();
    let deaths = 0;
    let floors = 0;
    let peak = 0;
    const fields = Object.keys(s).length;
    for (let i = 0; i < 10 * 60 * 60; i++) {
      const { floor } = s;
      const over = s.mode === 'dead' ? input(s, { action: true, shots: 1 }) : next(s);
      const wasDead = s.mode === 'dead';
      if (!wasDead && s.upgrades.length === 0) s.upgrades = ['heavy', 'spread', 'crit']; // the bot takes none itself
      if (!wasDead && i % 6000 === 5999) { // now and then a deadly blow
        s.player.hurt = 0;
        D.damagePlayer(s, 99);
      }
      D.step(s, over, DT);
      if (wasDead && s.mode === 'play') {
        deaths++;
        assert.same([s.floor, s.player.hp, s.player.hurt, s.hasKey, s.stairs], [1, 6, 0, false, null], 'restart');
        assert.same([s.bullets, s.enemyBullets, s.effects, s.pickups], [[], [], [], []], 'left over');
      } else if (s.floor > floor) floors++;
      peak = Math.max(peak, s.bullets.length + s.enemyBullets.length + s.effects.length + s.pickups.length + s.enemies.length);
    }
    assert.ok(deaths >= 4 && floors >= 1, `${deaths} deaths, ${floors} floors`);
    assert.between(peak, 1, 150, 'most objects at once');
    assert.eq(Object.keys(s).length, fields, 'fields of the state');
  });

  // ---- the boss and the player outside ----

  // Boss awake, both doors open, nobody else about.
  function siege(floor, x, y) {
    const s = D.createRun({ seed: 3, floor, map: D.createMap() });
    const boss = bossOf(s);
    s.enemies = [boss];
    s.doors.forEach((d) => { d.open = true; });
    boss.awake = true;
    Object.assign(s.player, { x, y });
    return { s, boss };
  }

  // Shoots four times a second at the boss, or at any part of its hit circle in sight.
  function snipe(s, boss, seconds) {
    let wait = 0;
    let hearts = 0;
    go(s, seconds, () => {
      const rim = Array.from({ length: 24 }, (_, k) => ({
        x: boss.x + Math.cos(k * Math.PI / 12) * 11.5, y: boss.y + Math.sin(k * Math.PI / 12) * 11.5,
      }));
      const spot = [boss, ...rim].find((q) => sees(s, q));
      const shots = spot && --wait <= 0 ? 1 : 0;
      if (shots) wait = 15;
      return Object.assign({ shots }, spot && { aimX: spot.x, aimY: spot.y });
    }, () => {
      hearts += s.player.maxHp - s.player.hp;
      s.player.hp = s.player.maxHp;
      s.mode = 'play';
      return s.enemies.length > 0;
    }, DT);
    return hearts;
  }

  test('boss: cannot be shot dead at no risk by a player who stays in the corridor', () => {
    const lost = [];
    for (const [x, y] of [[310, 90], [326, 90], [390, 90], [360, 96], [122, 258], [114, 322]]) {
      const { s, boss } = siege(1, x, y);
      const hearts = snipe(s, boss, 40);
      if (boss.hp < boss.maxHp / 2 && hearts === 0) lost.push(`${x},${y}: ${boss.hp}/${boss.maxHp} hp left after ${s.time.toFixed(0)} s`);
    }
    assert.same(lost, [], 'corridor spots that beat the boss unhurt');
  });

  test('boss: no spot in its room is safe to stand on while shooting it', () => {
    for (const [x, y] of [[40, 24], [216, 24], [43, 37], [24, 72], [40, 168], [200, 168], [128, 160], [72, 72]]) {
      const { s, boss } = siege(3, x, y);
      assert.ok(!D.solidAt(s, x, y, 'player'), `${x},${y} is no place to stand`);
      assert.ok(snipe(s, boss, 60) >= 1, `${x},${y}: unhurt`);
    }
  });

  // ---- several things in one step ----

  test('one step: a deadly bullet while touching the key and the door leaves a clean restart', () => {
    const s = D.createRun({ seed: 5, map: D.createMap() });
    s.enemies.forEach((e) => { e.hasKey = false; });
    const p = s.player;
    Object.assign(p, { x: 263, y: 96, hp: 1 });
    s.pickups.push({ type: 'key', x: p.x, y: p.y });
    s.enemyBullets.push({ x: p.x, y: p.y, vx: 1, vy: 0, life: 1 });
    D.step(s, input(s, { left: true, shots: 3 }), DT);
    assert.same([s.mode, s.hasKey, s.bullets.length], ['dead', false, 0], 'after the hit');
    assert.eq(s.pickups.length, 1, 'the dead collect nothing');
    for (let i = 0; i < 60; i++) D.step(s, input(s), DT);
    D.step(s, input(s, { action: true, shots: 5, left: true }), DT);
    assertSound(s, 'restart');
    assert.same([s.mode, s.floor, s.player.hp, s.bullets.length, s.effects.length], ['play', 1, 6, 0, 0], 'restart');
    assert.ok(s.doors.every((d) => !d.open), 'doors after the restart');
  });

  test('one step: dying as the door opens still shuts it again for the next run', () => {
    const s = D.createRun({ seed: 5, map: D.createMap() });
    s.enemies.forEach((e) => { e.hasKey = false; });
    Object.assign(s.player, { x: 261, y: 96, hp: 1 });
    s.hasKey = true;
    s.enemyBullets.push({ x: 261, y: 96, vx: 1, vy: 0, life: 1 });
    D.step(s, input(s), DT);
    assert.same([s.mode, s.hasKey, s.doors.map((d) => d.open)], ['dead', false, [true, true]]);
    for (let i = 0; i < 60; i++) D.step(s, input(s), DT);
    D.step(s, input(s, { action: true }), DT);
    assertSound(s, 'restart');
    assert.ok(s.doors.every((d) => !d.open), 'doors after the restart');
  });

  test('one step: a boss killed by a shot still flying when the player dies does not outlive the restart', () => {
    const { s, boss } = siege(2, 40, 100);
    boss.hp = 1;
    s.player.hp = 1;
    s.bullets.push({ x: boss.x - 60, y: boss.y, vx: 260, vy: 0, life: 2 });
    D.damagePlayer(s, 1);
    for (let i = 0; i < 60; i++) D.step(s, input(s), DT);
    assert.same([s.mode, s.enemies.length, !!s.stairs], ['dead', 0, true], 'after both deaths');
    D.step(s, input(s, { action: true }), DT);
    assertSound(s, 'restart');
    assert.same([s.floor, s.stairs, s.doors.map((d) => d.open)], [1, null, [false, false]], 'restart');
  });

  test('one step: enemies find new ways as soon as the doors open or a floor starts', () => {
    const s = D.createRun({ seed: 8, map: D.createMap() });
    s.enemies = [];
    const slime = D.spawnEnemy(s, 'slime', 40, 104, { awake: true });
    s.player.x = 262;
    s.player.y = 96;
    s.hasKey = false;
    goSafe(s, 4);
    assert.ok(slime.x < 240, 'through a shut door');
    s.hasKey = true;
    goSafe(s, 12);
    assert.ok(dist(slime, s.player) < 20, `stopped at ${slime.x.toFixed(0)},${slime.y.toFixed(0)}`);
    D.startFloor(s, 2);
    s.enemies = [];
    const again = D.spawnEnemy(s, 'slime', 40, 104, { awake: true });
    s.player.x = 262;
    s.player.y = 96;
    goSafe(s, 6);
    assert.ok(again.x < 240, 'through the door of the new floor');
  });

  // ---- input ----

  test('input: clicks and Space from before or during death do not reach the new run, held keys do', () => {
    const s = D.createRun({ seed: 4 });
    const inp = D.createInput();
    const step = () => D.step(s, inp.take({ x: 0, y: 0 }), DT);
    inp.keyDown('KeyW');
    inp.keyDown('Space');
    inp.mouseDown(0);
    step();
    D.damagePlayer(s, 99);
    for (let i = 0; i < 90; i++) {
      if (i % 5 === 0) inp.mouseDown(0);
      inp.keyDown('Space'); // key repeat
      step();
    }
    assert.eq(s.mode, 'dead', 'mode with Space held');
    inp.blur(); // away and back, Space let go outside
    step();
    assert.eq(s.mode, 'dead', 'mode after coming back');
    inp.keyDown('KeyW');
    inp.mouseDown(0);
    inp.keyDown('Space');
    step();
    assert.same([s.mode, s.bullets.length, s.effects.length], ['play', 0, 0], 'the restarting step');
    const { y } = s.player;
    step();
    assert.ok(s.player.y < y, 'the held key moves the new player');
    assert.eq(s.bullets.length, 0, 'an old click fired');
  });
})();
