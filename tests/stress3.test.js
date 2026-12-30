// QA stress tests for the gun upgrades: aim, safe boss kills, mixed sets and floors, odd moments.
(function () {
  'use strict';
  const {
    test, assert, D, rng, input, dist, tileOf, flood, arena, go, goSafe,
  } = Harness;
  const DT = 1 / 60;
  const IDS = () => D.UPGRADES.map((u) => u.id);
  const bossOf = (s) => s.enemies.find((e) => e.type === 'boss');

  // One shot to the right at still, tough slimes at these offsets; returns the damage each took.
  function shootAt(upgrades, offsets) {
    const s = arena(40, 40, 20, 20);
    s.upgrades = upgrades;
    const all = offsets.map(([x, y]) => {
      const e = D.spawnEnemy(s, 'slime', s.player.x + x, s.player.y + y, { hp: 1000, maxHp: 1000, speed: 0 });
      return { e, x: e.x, y: e.y };
    });
    goSafe(s, 2.2, () => ({ shots: s.time === 0 ? 1 : 0 }), () => {
      for (const { e, x, y } of all) Object.assign(e, { x, y });
    });
    return all.map(({ e }) => 1000 - e.hp);
  }

  test('homing: a shot aimed straight at an enemy still hits it when another stands to the side', () => {
    const lost = [];
    for (const far of [45, 60, 80]) {
      for (const side of [20, 30, 40, 60]) {
        const [aimedAt, other] = shootAt(['homing'], [[far, 0], [0, side]]);
        if (aimedAt + other === 0) lost.push(`${far} ahead, ${side} aside`);
      }
    }
    assert.same(lost, [], 'aimed shots that homing made miss everything');
  });

  test('boss: neither bounce nor homing kills it unhurt from the corridor', () => {
    const safe = [];
    // Both together can: with the player outside, the boss makes no move that reaches the corridor.
    for (const upgrades of [['bounce'], ['homing']]) {
      const s = D.createRun({ seed: 3, map: D.createMap() });
      const boss = bossOf(s);
      s.enemies = [boss];
      s.doors.forEach((d) => { d.open = true; });
      boss.awake = true;
      s.upgrades = upgrades;
      Object.assign(s.player, { x: 122, y: 216 });
      let hearts = 0;
      // Four shots a second, swept over the doorway without looking.
      go(s, 60, (st) => {
        const n = Math.round(st.time / DT);
        const a = -Math.PI / 2 + Math.sin(Math.floor(n / 15) * 0.7) * 0.9;
        return { shots: n % 15 ? 0 : 1, aimX: st.player.x + Math.cos(a) * 50, aimY: st.player.y + Math.sin(a) * 50 };
      }, () => {
        hearts += s.player.maxHp - s.player.hp;
        s.player.hp = s.player.maxHp;
        s.mode = 'play';
        return s.enemies.length > 0;
      });
      if (!s.enemies.length && hearts === 0) safe.push(`${upgrades.join('+')} in ${s.time.toFixed(0)} s`);
    }
    assert.same(safe, [], 'sets that beat the boss at no risk');
  });

  test('sets: random upgrades, deaths, stairs and step lengths leave a sound state', () => {
    for (let n = 0; n < 12; n++) {
      const r = rng(n);
      const s = D.createRun({ seed: n, floor: 1 + (n % 7) });
      s.upgrades = IDS().filter(() => r() < 0.5);
      const where = `run ${n}`;
      for (let i = 0; i < 500; i++) {
        if (r() < 0.004) D.damagePlayer(s, 99);
        if (r() < 0.02) { // beside some enemy, the key carrier included
          // Not into the locked room: nobody can fight the boss there with the key still about.
          const e = s.enemies[Math.floor(r() * s.enemies.length)];
          if (e && (e.type !== 'boss' || s.doors.every((d) => d.open || d.sealed)) && !D.sim.boxBlocked(s, e.x + 25, e.y, { half: 5, kind: 'player' })
            && (e.type === 'boss' || D.roomAt(s.map, e.x + 25, e.y) !== s.map.boss)) Object.assign(s.player, { x: e.x + 25, y: e.y });
        }
        const boss = bossOf(s);
        if (boss && r() < 0.003) {
          D.damageEnemy(s, boss, 1e9);
          Object.assign(s.player, { x: s.stairs.x, y: s.stairs.y });
        }
        const { mode, floor } = s;
        const owned = s.upgrades.length;
        const foe = s.enemies.find((e) => dist(e, s.player) < 150) || { x: 0, y: 0 };
        D.step(s, input(s, { aimX: foe.x, aimY: foe.y, shots: r() < 0.2 ? 1 : 0, action: r() < 0.3 }),
          [1 / 240, DT, 1 / 30, 0.1][Math.floor(r() * 4)]);
        const at = `${where} step ${i}`;
        if (mode === 'dead' && s.mode === 'play') {
          assert.same([s.upgrades, s.bullets, s.volleys, s.effects], [[], [], [], []], `${at}: restart`);
        } else if (s.floor !== floor) {
          assert.same([s.upgrades.length, s.bullets, s.volleys], [owned, [], []], `${at}: stairs`);
        }
        if (s.mode === 'dead') assert.same([s.upgrades.length, s.volleys], [owned, []], `${at}: dead`);
        for (const b of s.bullets) assert.ok(!D.solidAt(s, b.x, b.y, 'bullet'), `${at}: bullet in a wall`);
        for (const e of s.enemies) assert.ok(e.hp > 0 && Number.isFinite(e.hp + e.x + e.y), `${at}: ${e.type} with ${e.hp} hp`);
        const keys = s.enemies.filter((e) => e.hasKey).length + s.pickups.filter((p) => p.type === 'key').length
          + (s.hasKey ? 1 : 0) + (s.doors.every((d) => d.open || d.sealed) ? 1 : 0);
        assert.eq(keys, 1, `${at}: keys on the floor, held or used`);
      }
    }
  });

  test('upgrades: over whole runs all can be won from their carriers and taken, down to the last two and none', () => {
    for (let seed = 0; seed < 8; seed++) {
      const s = D.createRun({ seed });
      for (let floor = 1; floor <= 9; floor++) {
        const carriers = s.enemies.filter((e) => e.upgrade);
        assert.eq(carriers.length, Math.min(3, 20 - s.upgrades.length), `seed ${seed} floor ${floor}: carriers`);
        const steps = flood(s, s.map.spawn, false);
        for (const e of carriers) {
          D.damageEnemy(s, e, 1e9);
          const p = s.pickups.find((i) => i.type === 'upgrade');
          assert.ok(p && p.id === e.upgrade, `seed ${seed} floor ${floor}: ${e.upgrade} not dropped`);
          const t = tileOf(p);
          assert.ok(steps[t.y * s.map.cols + t.x] >= 0, `seed ${seed} floor ${floor}: ${p.id} is out of reach`);
          Object.assign(s.player, { x: p.x, y: p.y, hurt: 1, hp: 6 });
          D.step(s, input(s, { action: true }), DT);
          assert.ok(!s.pickups.includes(p) && s.upgrades.includes(e.upgrade), `seed ${seed} floor ${floor}: ${p.id} not taken`);
          Object.assign(s.player, s.map.spawn);
        }
        D.startFloor(s, floor + 1);
      }
      assert.eq(new Set(s.upgrades).size, 20, `seed ${seed}: upgrades`);
    }
  });
})();
