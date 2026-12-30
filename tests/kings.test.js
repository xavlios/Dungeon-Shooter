// A different boss on each floor: the kings, their moves and hazards, and the room that seals. Logic only.
(function () {
  'use strict';
  const { test, assert, D, rng, input, ofType, carve, arena, miniMap, go, goSafe, dist, flood, reaches, airborne,
    assertPlayerClear, assertEnemyClear, assertEnemiesClear, withoutMathRandom } = Harness;
  const DT = 1 / 60;
  const DEG = Math.PI / 180;
  const MOVES = ['charge', 'ring', 'volley', 'dash', 'summon', 'spiral', 'strikes', 'blink', 'slam', 'wave'];
  const TELL = { charge: 0.6, ring: 0.5, volley: 0.5, dash: 0.3, summon: 0.8, spiral: 0.5, strikes: 0.4, blink: 0.4, slam: 0.5, wave: 0.6 };
  const KING_OF = { charge: 'skeleton', ring: 'skeleton', volley: 'archer', dash: 'archer', summon: 'caller', spiral: 'caller',
    strikes: 'storm', blink: 'storm', slam: 'inferno', wave: 'inferno' };
  const tellMode = (move) => ({ charge: 'windup', ring: 'cast' }[move] || 'tell');
  const spot = (e) => ({ x: e.x, y: e.y });
  const heading = (b) => Math.atan2(b.vy, b.vx);
  const turn = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b)); // from b to a, -PI to PI
  const summoned = (s) => s.enemies.filter((e) => e.summoned);

  // A boss about to make this move, in an open room with the player at 328,328.
  function fight(move, props, s = arena(41, 41, 20, 20)) {
    const boss = D.spawnEnemy(s, 'boss', 128, 328, Object.assign({ awake: true, king: KING_OF[move], move, mode: tellMode(move), modeTime: 0 }, props));
    return { s, boss };
  }
  const ANGRY = { hp: 30 }; // of 60

  // Plays on and notes each new bullet and hazard: {t, at: the boss, player, mode before and after, x, y, vx, vy...}.
  function watch(s, boss, seconds, over, each, dt = DT) {
    const seen = new WeakSet([...s.enemyBullets, ...s.hazards]);
    const log = { bullets: [], hazards: [], modes: [{ mode: boss.mode, move: boss.move, t: s.time, at: spot(boss) }] };
    let before = boss.mode;
    goSafe(s, seconds, over, (q, i) => {
      for (const kind of ['bullets', 'hazards']) {
        for (const o of kind === 'bullets' ? s.enemyBullets : s.hazards) {
          if (seen.has(o)) continue;
          seen.add(o);
          log[kind].push(Object.assign({}, o, { t: s.time, at: spot(boss), player: spot(s.player), before, after: boss.mode }));
        }
      }
      const last = log.modes[log.modes.length - 1];
      if (boss.mode !== last.mode) log.modes.push({ mode: boss.mode, move: boss.move, t: s.time, at: spot(boss) });
      const go = each ? each(q, i, log) : undefined;
      before = boss.mode;
      return go;
    }, dt);
    return log;
  }
  // Bullets that appeared together, as lists.
  function volleys(bullets) {
    const out = [];
    for (const b of bullets) {
      if (out.length && Math.abs(out[out.length - 1][0].t - b.t) < 1e-6) out[out.length - 1].push(b);
      else out.push([b]);
    }
    return out;
  }
  // Only until the boss walks again after the move.
  const once = (boss) => () => (boss.mode === 'walk' ? false : undefined);
  const speeds = (bullets, want) => bullets.forEach((b) => assert.near(Math.hypot(b.vx, b.vy), want, 0.5, 'bullet speed'));
  // A fan: this many bullets, 15 degrees apart, the middle one at the player.
  function assertFan(fan, count, where) {
    assert.eq(fan.length, count, `${where}: bullets`);
    const aim = Math.atan2(fan[0].player.y - fan[0].at.y, fan[0].player.x - fan[0].at.x);
    const off = fan.map((b) => turn(heading(b), aim) / DEG).sort((a, b) => a - b);
    return off.forEach((a, i) => assert.near(a, (i - (count - 1) / 2) * 15, 2, `${where}: bullet ${i}, degrees from the player`));
  }
  function assertRing(ring, count, where) {
    assert.eq(ring.length, count, `${where}: bullets`);
    const angles = ring.map(heading).sort((a, b) => a - b);
    angles.forEach((a, i) => assert.near((i + 1 < count ? angles[i + 1] : angles[0] + 2 * Math.PI) - a, 2 * Math.PI / count, 1e-3, `${where}: gap ${i}`));
    ring.forEach((b) => assert.ok(dist(b, b.at) < 30, `${where}: a bullet starts away from the boss`));
    speeds(ring, 110);
  }

  // ---- who they are ----
  test('kings: six of them, in the order of the plan, with their names and moves', () => {
    assert.same(D.KINGS.map((k) => [k.id, k.name]), [['skeleton', 'SKELETON KING'], ['archer', 'BONE ARCHER'], ['caller', 'GRAVE CALLER'],
      ['storm', 'STORM KING'], ['inferno', 'INFERNO KING'], ['emperor', 'BONE EMPEROR']]);
    assert.same(D.KINGS.slice(0, 5).map((k) => k.moves), [['charge', 'ring'], ['volley', 'dash'], ['summon', 'spiral'], ['strikes', 'blink'], ['slam', 'wave']]);
    assert.ok(D.BOSS_CFG && typeof D.BOSS_CFG === 'object', 'BOSS_CFG');
  });

  test('kings: each floor has its own, and the emperor from floor 6 on', () => {
    const want = ['skeleton', 'archer', 'caller', 'storm', 'inferno', 'emperor', 'emperor', 'emperor'];
    [1, 2, 3, 4, 5, 6, 7, 40].forEach((floor, i) => {
      const s = D.createRun({ seed: floor, floor, map: miniMap() });
      assert.eq(D.kingFor(s), want[i], `kingFor on floor ${floor}`);
      const boss = s.enemies.find((e) => e.type === 'boss');
      const king = D.KINGS.find((k) => k.id === want[i]);
      assert.same([boss.king, boss.mode, boss.modeTime], [want[i], 'walk', 0], `floor ${floor}`);
      if (floor < 6) assert.eq(boss.move, king.moves[0], `floor ${floor}: first move`);
      assert.ok(s.enemies.every((e) => e === boss || e.king == null), `floor ${floor}: an ordinary enemy is a king`);
    });
  });

  test('kings: without a king it is the skeleton, and the stats are the same for all', () => {
    const s = arena(12, 12, 5, 5);
    const plain = D.spawnEnemy(s, 'boss', 100, 100);
    assert.same([plain.king, plain.mode, plain.move], ['skeleton', 'walk', 'charge']);
    s.floor = 3;
    for (const { id } of D.KINGS) assert.eq(D.spawnEnemy(s, 'boss', 100, 100, { king: id, moves: ['ring', 'wave', 'slam', 'dash'] }).maxHp, 217, id);
  });

  test('emperor: 4 different moves, never the set of the floor before, all 10 in use', () => {
    const used = new Set();
    const sets = new Set();
    for (let seed = 0; seed < 12; seed++) {
      const s = D.createRun({ seed, floor: 6, map: miniMap() });
      let last = '';
      for (let floor = 6; floor < 30; floor++) {
        const { moves, move } = s.enemies.find((e) => e.type === 'boss');
        const where = `seed ${seed} floor ${floor}`;
        assert.ok(Array.isArray(moves) && moves.length === 4 && new Set(moves).size === 4, `${where}: ${JSON.stringify(moves)}`);
        assert.ok(moves.every((m) => MOVES.includes(m)), `${where}: unknown move in ${moves}`);
        assert.eq(move, moves[0], `${where}: first move`);
        const set = moves.slice().sort().join();
        assert.ok(set !== last, `${where}: ${set} again`);
        last = set;
        sets.add(set);
        moves.forEach((m) => used.add(m));
        s.stairs = { x: s.player.x, y: s.player.y };
        D.step(s, input(s, { action: true }), 0);
        assert.eq(s.floor, floor + 1, `${where}: next floor`);
      }
    }
    assert.eq(used.size, 10, 'moves ever used');
    assert.ok(sets.size > 60, `only ${sets.size} different sets on 288 floors`); // 210 are possible
  });

  test('emperor: its moves come from the run\'s generator', () => {
    const of = (seed) => withoutMathRandom(() => D.createRun({ seed, floor: 8, map: miniMap() }).enemies.find((e) => e.type === 'boss').moves.join());
    assert.eq(of(3), of(3), 'the same seed');
    assert.ok(new Set([1, 2, 3, 4, 5, 6].map(of)).size > 1, 'different seeds give the same');
  });

  // ---- turns and time ----
  // [king, props] for all six, the emperor with these moves.
  const ALL_KINGS = [['skeleton'], ['archer'], ['caller'], ['storm'], ['inferno'], ['emperor', ['wave', 'charge', 'strikes', 'ring']]];
  test('turns: every king walks, tells and acts through its moves over and over', () => {
    for (const [king, own] of ALL_KINGS) {
      const moves = own || D.KINGS.find((k) => k.id === king).moves;
      const { s, boss } = fight('charge', Object.assign({ king, move: moves[0], mode: 'walk', speed: 0 }, own && { moves: own }));
      const log = watch(s, boss, 22, null, (q, i, l) => {
        s.enemies = [boss]; // no summons in the way
        return l.modes.length > 1 + 3 * (moves.length + 1) ? false : undefined;
      });
      const want = [];
      for (let i = 0; i <= moves.length; i++) {
        const m = moves[i % moves.length];
        want.push(['walk', m], [tellMode(m), m], ...(m === 'ring' ? [] : [[m === 'charge' ? 'charge' : 'act', m]]));
      }
      assert.same(log.modes.slice(0, want.length).map((m) => [m.mode, m.move]), want, king);
    }
  });

  // Seconds of the first tell and of the walk after the move.
  function times(move, props) {
    const { s, boss } = fight(move, props);
    const still = spot(boss);
    const log = watch(s, boss, 6.5, null, (q, i, l) => {
      if (l.modes.length === 1) assert.ok(dist(boss, still) < 0.5, `${move}: moved in its tell`);
      return l.modes.length > 1 && l.modes[l.modes.length - 2].mode === 'walk' ? false : undefined;
    });
    const walk = log.modes.findIndex((m) => m.mode === 'walk');
    assert.ok(walk > 0 && log.modes[walk + 1], `${move}: ${log.modes.map((m) => m.mode)}`);
    return { tell: log.modes[1].t - log.modes[0].t, walk: log.modes[walk + 1].t - log.modes[walk].t };
  }
  test('times: tells and walks take as long as the plan says, shorter at half health', () => {
    for (const move of MOVES) {
      for (const [hp, quick, walk] of [[31, 1, 1.6], [30, 0.8, 1]]) {
        const got = times(move, { hp });
        const old = move === 'charge' || move === 'ring';
        assert.near(got.tell, TELL[move] * (old ? 1 : quick), 0.045, `${move} with ${hp} hp: tell`);
        const rest = ['archer', 'caller'].includes(KING_OF[move]) ? 1.5 : 1; // 2.4 s, and 1.5 s when angry
        assert.near(got.walk, walk * rest, 0.06, `${move} with ${hp} hp: walk after it`);
      }
    }
  });

  test('moves: nothing is fired or marked in a tell or a walk', () => {
    for (const move of MOVES) {
      const { s, boss } = fight(move);
      const log = watch(s, boss, 5, null, once(boss));
      for (const o of [...log.bullets, ...log.hazards]) {
        assert.ok(o.before !== o.after || o.before === 'act', `${move}: something appeared in ${o.before}`);
      }
      if (!['charge', 'summon'].includes(move)) assert.ok(log.bullets.length + log.hazards.length > 0, `${move}: nothing happened`);
    }
  });

  test('moves: give the same bullets and marks in the same time at any frame rate', () => {
    const want = { ring: [12, 12, 0], volley: [10, 10, 0], dash: [1, 1, 0], spiral: [14, 16, 0], strikes: [0, 0, 4], blink: [12, 12, 0], slam: [8, 8, 1], wave: [12, 12, 0] };
    for (const [move, [least, most, marks]] of Object.entries(want)) {
      let usual = null; // seconds from the start of the tell to the next walk
      for (const dt of [1 / 240, 0.05, 0.1]) {
        const { s, boss } = fight(move);
        const log = watch(s, boss, 5, null, once(boss), dt);
        assert.between(log.bullets.length, least, most, `${move}, steps of ${dt}: bullets`);
        assert.eq(log.hazards.length, marks, `${move}, steps of ${dt}: marks`);
        const time = log.modes[log.modes.length - 1].t - log.modes[0].t;
        if (usual === null) usual = time;
        assert.near(time, usual, 2 * dt + 0.02, `${move}, steps of ${dt}: seconds`);
      }
    }
  });

  // ---- move by move ----
  test('volley: two fans of 5, 0.7 s apart, each aimed afresh', () => {
    const { s, boss } = fight('volley');
    let clock = 0;
    const log = watch(s, boss, 3, null, () => {
      clock += DT;
      s.player.x = 328 - clock * 90; // walks round the boss
      s.player.y = 328 + clock * 120;
      return once(boss)();
    });
    const fans = volleys(log.bullets);
    assert.eq(fans.length, 2, 'fans');
    fans.forEach((fan, i) => {
      assertFan(fan, 5, `fan ${i}`);
      if (i) assert.near(fan[0].t - fans[i - 1][0].t, 0.7, 0.03, `seconds before fan ${i}`);
    });
    speeds(log.bullets, 110);
  });

  test('dash: 66 px sideways in 0.3 s, then one bullet', () => {
    for (const [x, y] of [[128, 328], [328, 500], [200, 200]]) {
      const { s, boss } = fight('dash', { x, y });
      const aim = Math.atan2(328 - y, 328 - x);
      const log = watch(s, boss, 1.5, null, once(boss));
      const dx = boss.x - x;
      const dy = boss.y - y;
      assert.near(Math.abs(dy * Math.cos(aim) - dx * Math.sin(aim)), 66, 6, `from ${x},${y}: sideways`);
      assert.near(dx * Math.cos(aim) + dy * Math.sin(aim), 0, 12, `from ${x},${y}: towards the player`);
      assert.eq(volleys(log.bullets).length, 1, 'fans');
      assertFan(log.bullets, 1, `from ${x},${y}`);
      assert.near(log.bullets[0].t - log.modes[1].t, 0.3, 0.05, 'seconds of dashing');
      speeds(log.bullets, 110);
    }
  });

  test('dash: goes to the side with more room', () => {
    for (const [x, y, px, py, axis, sign] of [[200, 40, 400, 40, 'y', 1], [200, 616, 400, 616, 'y', -1], [40, 200, 40, 400, 'x', 1], [616, 400, 616, 200, 'x', -1]]) {
      const { s, boss } = fight('dash', { x, y });
      Object.assign(s.player, { x: px, y: py });
      watch(s, boss, 1.5, null, once(boss));
      assert.near((boss[axis] - (axis === 'x' ? x : y)) * sign, 66, 8, `from ${x},${y}: along ${axis}`);
    }
  });

  // The lair of the mini map with this boss in it and the player well inside: sealed at the first step.
  function lair(props, player = { x: 600, y: 104 }, map = miniMap()) {
    const s = D.createState(map);
    s.doors = map.doors.map((d) => Object.assign({}, d, { open: true, sealed: false }));
    Object.assign(s.player, player);
    const boss = D.spawnEnemy(s, 'boss', 520, 104, Object.assign({ awake: true }, props));
    return { s, boss };
  }
  const act = (move, props) => Object.assign({ king: KING_OF[move], move, mode: tellMode(move), modeTime: 0 }, props);

  test('summon: raises 2 skeletons or bats, 3 when angry, awake, at free spots near it', () => {
    const types = {};
    for (let seed = 0; seed < 24; seed++) {
      const angry = seed % 2 === 1;
      const [x, y] = [[426, 104], [520, 104], [630, 198], [426, 26]][seed % 4]; // walls and the den are close
      const { s, boss } = lair(act('summon', Object.assign({ x, y }, angry && ANGRY)), { x: 500, y: 150 });
      s.random = D.createRng(seed);
      goSafe(s, 1.5, null, () => (summoned(s).length ? false : undefined));
      const raised = summoned(s);
      const where = `seed ${seed}, boss at ${x},${y}`;
      assert.eq(raised.length, angry ? 3 : 2, `${where}: raised`);
      for (const e of raised) {
        types[e.type] = true;
        assert.same([e.awake, e.summoned, !!e.hasKey, e.upgrade == null], [true, true, false, true], `${where}: ${e.type}`);
        assert.between(dist(e, boss), 28, 72, `${where}: px from the boss`);
        assert.ok(dist(e, s.player) >= 38, `${where}: ${dist(e, s.player)} px from the player`);
        assertEnemyClear(s, e, where);
        assert.eq(D.roomAt(s.map, e.x, e.y), 'lair', `${where}: room`);
      }
    }
    assert.same(Object.keys(types).sort(), ['bat', 'skeleton'], 'types raised');
  });

  test('summon: never more than 3 alive, and new ones for those that fell', () => {
    for (const [alive, angry, want] of [[0, false, 2], [1, false, 3], [2, true, 3], [3, true, 3]]) {
      const { s, boss } = fight('summon', angry ? ANGRY : {});
      for (let i = 0; i < alive; i++) D.spawnEnemy(s, 'skeleton', 60 + i * 30, 600, { awake: true, summoned: true });
      D.spawnEnemy(s, 'skeleton', 600, 600, { awake: true }); // does not count
      const log = watch(s, boss, 3, null, once(boss));
      assert.eq(summoned(s).length, want, `${alive} alive before: after`);
      assert.eq(log.modes[log.modes.length - 1].mode, 'walk', 'the move ends');
    }
    const { s, boss } = fight('summon', { hp: 20 });
    let most = 0;
    let total = 0;
    const seen = new Set();
    goSafe(s, 40, null, (q, i) => {
      const now = summoned(s);
      most = Math.max(most, now.length);
      now.forEach((e) => seen.add(e.id));
      total = seen.size;
      if (i % 400 === 399 && now.length) D.damageEnemy(s, now[0], 99);
    }, 1 / 30);
    assert.eq(most, 3, 'most alive at once');
    assert.ok(total > 3, 'the fallen are not replaced');
    assert.ok(s.enemies.includes(boss), 'boss');
  });

  test('summon: the summoned drop nothing, ever', () => {
    const s = arena(12, 12, 5, 5);
    for (let i = 0; i < 150; i++) D.damageEnemy(s, D.spawnEnemy(s, i % 2 ? 'bat' : 'skeleton', 40, 40, { summoned: true }), 99);
    assert.same([s.pickups, s.enemies], [[], []]); // 22 hearts otherwise
  });

  test('spiral: 2 s of bullets 0.14 s and 25 degrees apart, two opposite arms when angry', () => {
    for (const arms of [1, 2]) {
      const { s, boss } = fight('spiral', arms === 2 ? ANGRY : {});
      const log = watch(s, boss, 4, null, once(boss));
      const shots = volleys(log.bullets);
      assert.between(shots.length, 14, 16, `${arms} arms: shots`);
      assert.near(shots[shots.length - 1][0].t - shots[0][0].t, 2, 0.1, `${arms} arms: seconds`);
      const turns = new Set();
      shots.forEach((shot, i) => {
        assert.eq(shot.length, arms, `shot ${i}: bullets`);
        if (i) assert.near(shot[0].t - shots[i - 1][0].t, 0.14, DT + 0.002, `seconds before shot ${i}`);
        if (arms === 2) assert.near(Math.abs(turn(heading(shot[0]), heading(shot[1]))), Math.PI, 0.01, `shot ${i}: arms`);
        if (!i) return;
        // With two arms either may come first in the list.
        const by = shots[i - 1].map((b) => turn(heading(shot[0]), heading(b)) / DEG).sort((a, b) => Math.abs(a) - Math.abs(b))[0];
        assert.near(Math.abs(by), 25, 0.5, `shot ${i}: degrees`);
        turns.add(Math.sign(by));
      });
      assert.eq(turns.size, 1, 'it turns back and forth');
      speeds(log.bullets, 100);
    }
  });

  test('strikes: 4 marks, 6 when angry, 0.25 s apart, each where the player is at that moment', () => {
    for (const count of [4, 6]) {
      const { s, boss } = fight('strikes', count === 6 ? ANGRY : {});
      const log = watch(s, boss, 4, { right: true }, once(boss));
      assert.eq(log.hazards.length, count, 'marks');
      log.hazards.forEach((h, i) => {
        assert.same([h.type, h.radius, h.delay], ['strike', 20, 0.6], `mark ${i}`);
        assert.ok(h.age <= DT + 1e-9, `mark ${i}: starts at age ${h.age}`);
        assert.ok(dist(h, h.player) < 2, `mark ${i} is ${dist(h, h.player)} px from the player`);
        if (i) assert.near(h.t - log.hazards[i - 1].t, 0.25, 0.03, `seconds before mark ${i}`);
      });
      goSafe(s, 0.85);
      assert.eq(s.hazards.length, 0, 'marks left over');
    }
  });

  test('strikes: hit a player who stands still, miss one who keeps walking', () => {
    for (const [over, hp] of [[{}, 5], [{ right: true }, 6], [{ up: true, left: true }, 6]]) {
      const { s } = fight('strikes', { x: 60, y: 600 });
      go(s, 2.2, over);
      assert.eq(s.player.hp, hp, JSON.stringify(over));
    }
  });

  // Room of 24x24 tiles with pillars, player in the middle.
  const pillared = () => {
    const marks = { '12,12': 'S' };
    for (const x of [4, 8, 16, 20]) for (const y of [4, 8, 16, 20]) marks[`${x},${y}`] = 'P';
    return D.createState(D.createMap(carve(26, 26, [[1, 1, 24, 24]], marks), { rooms: [{ name: 'den', x: 1, y: 1, w: 24, h: 24 }], doors: [], start: null, boss: null, stairs: null }));
  };
  test('blink: appears at a free spot 60 to 90 px from the player, then after 0.35 s a ring of 12', () => {
    const places = new Set();
    for (let seed = 0; seed < 30; seed++) {
      const { s, boss } = fight('blink', { x: 40, y: 40 }, pillared());
      s.random = D.createRng(seed);
      if (seed % 3 === 1) Object.assign(s.player, { x: 380, y: 380 });
      let last = spot(boss);
      let jumped = null;
      const log = watch(s, boss, 2, null, () => {
        if (boss.mode === 'act' && dist(boss, last) > 1) {
          assert.eq(jumped, null, `seed ${seed}: jumped twice`);
          jumped = s.time;
          assert.between(dist(boss, s.player), 59, 91, `seed ${seed}: px from the player`);
          places.add(`${Math.round(boss.x / 8)},${Math.round(boss.y / 8)}`);
        }
        last = spot(boss);
        assertEnemyClear(s, boss, `seed ${seed}`);
        return once(boss)();
      });
      assert.ok(jumped !== null, `seed ${seed}: never blinked`);
      assertRing(log.bullets, 12, `seed ${seed}`);
      assert.near(log.bullets[0].t - jumped, 0.35, 0.035, `seed ${seed}: seconds to the ring`);
    }
    assert.ok(places.size >= 8, `only ${places.size} different places`);
  });

  test('blink: without any spot the move is skipped and the next one comes', () => {
    const s = arena(5, 5, 1, 1); // nowhere further than 48 px
    const { boss } = fight('blink', { x: 48, y: 48 }, s);
    const log = watch(s, boss, 1.2, null, once(boss));
    assert.same([boss.mode, boss.move, log.bullets.length], ['walk', 'strikes', 0]);
    assert.ok(dist(log.modes[log.modes.length - 1].at, { x: 48, y: 48 }) < 0.5, 'moved');
  });

  test('summon: without any spot the move ends without raising anyone', () => {
    const s = arena(5, 5, 1, 1);
    const { boss } = fight('summon', { x: 40, y: 40 }, s); // the player is within 40 px of nearly everything
    Object.assign(s.player, { x: 40, y: 40 });
    const log = watch(s, boss, 3, null, once(boss));
    assert.ok(summoned(s).every((e) => dist(e, s.player) >= 30), 'raised too close');
    assert.same([log.modes[log.modes.length - 1].mode, boss.move], ['walk', 'spiral']);
  });

  test('slam: leaps in 0.8 s to where the player was, marked from take-off, then a ring of 8', () => {
    const { s, boss } = fight('slam', { x: 178, y: 200 });
    let hit = null;
    const log = watch(s, boss, 3, null, (q, i, l) => {
      if (l.hazards.length) { // gone as soon as it leaves the ground
        s.player.x = 500;
        s.player.y = 500;
      }
      if (l.hazards.length && !s.hazards.length && hit === null) hit = s.time;
      return once(boss)();
    });
    assert.eq(log.hazards.length, 1, 'marks');
    const [mark] = log.hazards;
    assert.same([mark.type, mark.radius], ['slam', 34]);
    assert.near(mark.delay, 0.8, 0.01, 'delay');
    assert.ok(dist(mark, { x: 328, y: 328 }) < 1, `marked at ${mark.x},${mark.y}`);
    assert.near(mark.t - log.modes[1].t, 0, 0.02, 'seconds from the take-off to the mark');
    assert.near(hit - mark.t, 0.8, 0.04, 'seconds from the mark to the blow');
    assertRing(log.bullets, 8, 'landing');
    assert.near(log.bullets[0].t, hit, 0.035, 'time of the ring');
    assert.ok(dist(log.bullets[0].at, { x: 328, y: 328 }) < 2, 'landed elsewhere');
  });

  test('slam: in the air it can neither be shot nor hurt anyone', () => {
    const { s, boss } = fight('slam', { x: 128, y: 200 });
    s.upgrades = ['boom', 'chain', 'pierce'];
    const other = D.spawnEnemy(s, 'slime', 215, 284, { room: 'own', hp: 1000, maxHp: 1000 }); // 24 px beside its way
    let flying = 0;
    go(s, 1.6, null, () => {
      const up = airborne(s, boss) && boss.modeTime > 0.08 && boss.modeTime < 0.55;
      s.bullets = [];
      s.enemyBullets = [];
      if (!up) {
        if (flying) { s.player.x = 600; s.player.y = 60; }
        return;
      }
      flying++;
      assert.eq(boss.hp, 60, 'hp of the boss');
      assert.same([s.player.hp, s.player.hurt], [6, 0], 'player under the boss');
      Object.assign(s.player, spot(boss));
      s.bullets = [{ x: boss.x - 14, y: boss.y, vx: 260, vy: 0, life: 1 }];
      // Explodes on the slime.
      if (dist(other, boss) < 27) s.bullets.push({ x: other.x, y: other.y + 9, vx: 0, vy: -260, life: 1 });
    });
    assert.ok(other.hp < 1000, 'the slime was not hit');
    assert.ok(flying > 20, `only ${flying} steps in the air`);
    assert.eq(boss.hp, 60, 'hp after landing');
  });

  test('slam: the landing costs one heart up close, and a player who runs at once gets away', () => {
    for (const [over, hp] of [[{}, 5], [{ right: true }, 6], [{ left: true }, 6], [{ down: true }, 6]]) {
      const { s, boss } = fight('slam', { x: 328, y: 150 });
      let marked = false;
      go(s, 2, () => (marked ? over : {}), () => {
        if (marked && !s.hazards.length) return false;
        marked = marked || s.hazards.length > 0;
        return undefined;
      });
      assert.eq(s.player.hp, hp, JSON.stringify(over));
      assert.ok(dist(boss, { x: 328, y: 328 }) < 10, 'landed elsewhere'); // a step or two before or after
    }
  });

  test('slam: with the player in a corner or beside a pillar it lands where it fits, on its mark', () => {
    for (const [x, y] of [[21, 21], [395, 395], [21, 200], [85, 72], [120, 150]]) {
      const { s, boss } = fight('slam', { x: 300, y: 216 }, pillared());
      Object.assign(s.player, { x, y });
      assertPlayerClear(s, 'the test itself:');
      const log = watch(s, boss, 3, null, () => {
        assert.eq(D.roomAt(s.map, boss.x, boss.y), 'den', `player at ${x},${y}: room`);
        return once(boss)();
      });
      assertEnemyClear(s, boss, `player at ${x},${y}`);
      const [mark] = log.hazards;
      assert.ok(dist(mark, log.bullets[0].at) < 3, `player at ${x},${y}: landed ${dist(mark, log.bullets[0].at)} px from the mark`);
      assert.ok(dist(mark, s.player) < 39, `player at ${x},${y}: landed out of reach`);
    }
  });

  test('wave: twice a line of 9 bullets 14 px apart with a gap of three, all moving together', () => {
    const gaps = new Set();
    for (let seed = 0; seed < 20; seed++) {
      const { s, boss } = fight('wave', seed % 2 ? { x: 200, y: 160 } : {});
      s.random = D.createRng(seed);
      const log = watch(s, boss, 3, null, once(boss));
      const lines = volleys(log.bullets);
      assert.eq(lines.length, 2, 'lines');
      assert.near(lines[1][0].t - lines[0][0].t, 0.8, 0.03, 'seconds between them');
      for (const line of lines) {
        const { at, player } = line[0];
        const aim = Math.atan2(player.y - at.y, player.x - at.x);
        assert.eq(line.length, 6, 'bullets');
        speeds(line, 90);
        for (const b of line) assert.near(turn(heading(b), aim), 0, 0.03, 'direction');
        const across = line.map((b) => (b.y - at.y) * Math.cos(aim) - (b.x - at.x) * Math.sin(aim));
        const along = line.map((b) => (b.x - at.x) * Math.cos(aim) + (b.y - at.y) * Math.sin(aim));
        assert.ok(Math.max(...along) - Math.min(...along) < 1, 'not side by side');
        const places = across.map((a) => Math.round(a / 14) + 4).sort((a, b) => a - b);
        across.forEach((a) => assert.near(a, Math.round(a / 14) * 14, 1.5, 'spacing'));
        const missing = [0, 1, 2, 3, 4, 5, 6, 7, 8].filter((n) => !places.includes(n));
        assert.ok(new Set(places).size === 6 && missing.length === 3 && missing[2] === missing[0] + 2, `places ${places}`);
        gaps.add(missing[0]);
      }
    }
    assert.ok(gaps.size >= 4, `the gap is only ever at ${[...gaps]}`);
  });

  test('wave: no bullet appears beyond the wall of its room', () => {
    const { s, boss } = lair(act('wave', { x: 426, y: 180 }), { x: 426, y: 40 });
    const log = watch(s, boss, 3, null, once(boss));
    assert.ok(log.bullets.length >= 8, `only ${log.bullets.length} bullets`);
    for (const b of log.bullets) assert.ok(b.x >= 400, `a bullet at ${b.x},${b.y} is in the next room`);
  });

  test('frost: slows the walk and the dash, but no tell, leap or shot', () => {
    const run = (move, frost, props) => {
      const { s, boss } = fight(move, props);
      const from = spot(boss);
      const log = watch(s, boss, 3, null, (q, i, l) => {
        boss.frost = frost;
        return l.modes.length > 2 ? false : undefined;
      });
      return { way: dist(from, log.modes[2].at), tell: log.modes[1].t - log.modes[0].t, act: log.modes[2].t - log.modes[1].t, bullets: log.bullets.length };
    };
    for (const [move, share] of [['dash', 0.8], ['slam', 1], ['volley', 1], ['spiral', 1]]) {
      const [warm, cold] = [0, 1.5].map((frost) => run(move, frost, { frost }));
      if (warm.way > 1) assert.near(cold.way / warm.way, share, 0.05, `${move}: way`);
      assert.near(cold.tell, warm.tell, 0.02, `${move}: tell`);
      assert.near(cold.act, warm.act, 0.04, `${move}: act`);
      assert.eq(cold.bullets, warm.bullets, `${move}: bullets`);
    }
    const [warm, cold] = [0, 1.5].map((frost) => run('volley', frost, { frost, mode: 'walk' }).way);
    assert.ok(warm > 30 && Math.abs(cold / warm - 0.8) < 0.05, `walks ${warm} px, frozen ${cold}`);
  });

  // ---- hazards ----
  // One hazard put down by hand, with a boss asleep far away.
  function hazard(props, player) {
    const { s, boss } = fight('charge', { x: 60, y: 60, awake: false, room: 'elsewhere', mode: 'walk' });
    s.hazards = [Object.assign({ type: 'strike', x: 328, y: 328, radius: 14, age: 0, delay: 0.8 }, props)];
    Object.assign(s.player, player);
    return { s, boss };
  }
  test('hazards: a new state has none', () => {
    assert.same(D.createState(miniMap()).hazards, []);
    assert.same(D.createRun({ seed: 1, map: miniMap() }).hazards, []);
  });

  test('hazards: hurt once when their time comes, within the radius and half the player, and are gone', () => {
    for (const [type, radius, delay] of [['strike', 14, 0.8], ['slam', 34, 0.7]]) {
      for (const [off, hp] of [[0, 5], [radius + 4.5, 5], [radius + 5.5, 6]]) {
        for (const dt of [1 / 240, DT, 0.1]) {
          const { s } = hazard({ type, radius, delay }, { x: 328 + off * Math.cos(1), y: 328 + off * Math.sin(1) });
          const where = `${type}, ${off} px away, steps of ${dt}`;
          go(s, delay - 0.1, null, () => assert.same([s.player.hp, s.hazards.length], [6, 1], `${where}: too early`), dt);
          go(s, 0.2, null, null, dt);
          assert.same([s.player.hp, s.hazards.length], [hp, 0], where);
          s.player.hurt = 0;
          go(s, 0.3, null, null, dt);
          assert.eq(s.player.hp, hp, `${where}: later`);
        }
      }
    }
  });

  test('hazards: do nothing to a player who is safe, to enemies, or to one who stepped out', () => {
    const { s } = hazard({}, {});
    const slime = D.spawnEnemy(s, 'slime', 335, 345, { room: 'own' });
    goSafe(s, 1);
    assert.same([s.player.hp, s.hazards.length, slime.hp], [6, 0, 3], 'safe');
    const { s: t } = hazard({}, {});
    go(t, 0.7);
    t.player.x += 40;
    go(t, 0.3);
    assert.eq(t.player.hp, 6, 'stepped out');
  });

  test('hazards: end with the player, and nothing is left for the next run or floor', () => {
    const { s } = hazard({}, { hp: 1 });
    s.hazards.push({ type: 'strike', x: 328, y: 328, radius: 14, age: 0, delay: 5 });
    go(s, 1);
    assert.same([s.mode, s.hazards], ['dead', []], 'dead');
    for (const how of ['stairs', 'restart']) {
      const t = D.createRun({ seed: 2, map: miniMap(), floor: 4 });
      t.hazards = [{ type: 'strike', x: 72, y: 104, radius: 14, age: 0.7, delay: 0.8 }];
      if (how === 'stairs') {
        t.stairs = { x: 72, y: 104 };
        D.step(t, input(t, { action: true }), DT);
        assert.eq(t.floor, 5, 'floor');
      } else {
        D.damagePlayer(t, 99);
        go(t, 1);
        D.step(t, input(t, { action: true }), DT);
        assert.same([t.mode, t.floor], ['play', 1]);
      }
      assert.same(t.hazards, [], how);
      go(t, 0.5);
      assert.eq(t.player.hp, 6, `${how}: hp`);
    }
  });

  // ---- the sealed room ----
  // The mini map's door is x 400 to 416, y 96 to 128; the lair begins at x 416.
  const door = (s) => [s.doors[0].open, s.doors[0].sealed];
  const inside = { x: 426, y: 112 };
  const kill = (s, boss) => {
    // In mid-leap it may be out of reach: keep trying until it has landed.
    for (let i = 0; i < 90 && s.enemies.includes(boss); i++) {
      D.damageEnemy(s, boss, 1e9);
      if (s.enemies.includes(boss)) goSafe(s, DT);
    }
    assert.ok(!s.enemies.includes(boss), 'the boss cannot be killed');
  };

  test('seal: doors are not sealed on a new floor, nor when the key opens them', () => {
    const s = D.createRun({ seed: 1, map: D.createMap() });
    assert.same(s.doors.map((d) => [d.open, d.sealed]), [[false, false], [false, false]], 'new');
    s.enemies = s.enemies.filter((e) => e.type === 'boss');
    s.hasKey = true;
    Object.assign(s.player, { x: 262, y: 96 });
    go(s, 0.1);
    assert.same([s.hasKey, s.doors.map((d) => [d.open, d.sealed])], [false, [[true, false], [true, false]]], 'opened');
  });

  test('seal: the door shuts once the player is in the room, 4 px clear of it, and wakes the boss', () => {
    for (const [x, y, sealed] of [[408, 112, false], [417, 112, false], [424.9, 112, false], [425.1, 112, true], [600, 40, true],
      [421, 136.5, false], [421, 137.1, true], [380, 112, false]]) {
      const { s, boss } = lair({ awake: false }, { x, y });
      D.step(s, input(s), 0);
      goSafe(s, 0.05);
      assert.same(door(s), sealed ? [false, true] : [true, false], `player at ${x},${y}: open and sealed`);
      if (sealed) assert.ok(boss.awake, `player at ${x},${y}: the boss sleeps`);
    }
  });

  test('seal: both crypt doors shut, whichever way the player came', () => {
    for (const [x, y] of [[225, 96], [112, 170]]) {
      const s = D.createRun({ seed: 1, map: D.createMap() });
      s.doors.forEach((d) => { d.open = true; });
      s.enemies = s.enemies.filter((e) => e.type === 'boss');
      Object.assign(s.player, { x, y });
      goSafe(s, 0.1);
      assert.same(s.doors.map((d) => [d.open, d.sealed]), [[false, true], [false, true]], `player at ${x},${y}`);
      s.enemies.slice().forEach((boss) => kill(s, boss));
      goSafe(s, 0.05);
      assert.same(s.doors.map((d) => [d.open, d.sealed]), [[true, false], [true, false]], 'afterwards');
    }
  });

  test('seal: walking in at any frame rate never leaves the player in the door', () => {
    for (const dt of [1 / 240, DT, 0.1, 5]) {
      const { s } = lair({ x: 600, awake: false }, { x: 385, y: 112 });
      goSafe(s, Math.min(dt, 0.1) === dt ? 1 : 60, { right: true }, () => {
        assertPlayerClear(s, `dt ${dt}`);
        assert.ok(s.doors[0].open || s.player.x - 5 >= 416 + 3.99, `dt ${dt}: shut with the player at ${s.player.x}`);
      }, dt);
      assert.same(door(s), [false, true], `dt ${dt}`);
    }
  });

  test('seal: a sealed door stops everything and opens neither by touch nor with the key', () => {
    const { s } = lair({ x: 620, y: 40, speed: 0 }, inside);
    goSafe(s, 0.05);
    s.hasKey = true;
    goSafe(s, 1, { left: true }, () => {
      assert.same(door(s), [false, true]);
      assert.ok(s.player.x >= 421 - 1e-3, `player at ${s.player.x}`);
    });
    assert.eq(s.hasKey, true, 'the key was used');
    for (const kind of ['player', 'bullet', 'flyer']) assert.eq(D.solidAt(s, 408, 112, kind), true, kind);
    Object.assign(s.player, { x: 394, y: 112 }); // from the other side
    goSafe(s, 0.3, { right: true });
    assert.same([...door(s), s.hasKey], [false, true, true], 'from outside');
  });

  test('seal: every way the boss can die opens the doors for good and leaves the stairs', () => {
    const ways = {
      blow: (s, boss) => D.damageEnemy(s, boss, 999),
      burning: (s, boss) => Object.assign(boss, { hp: 0.1, burn: 2 }),
      poison: (s, boss) => Object.assign(boss, { hp: 0.05, poison: 4, poisonStacks: 5 }),
      shot: (s, boss) => { boss.hp = 1; s.bullets = [{ x: boss.x - 30, y: boss.y, vx: 260, vy: 0, life: 1 }]; },
      blast: (s, boss) => {
        s.upgrades = ['boom'];
        boss.hp = 0.4;
        const e = D.spawnEnemy(s, 'slime', boss.x - 19, boss.y, { hp: 50 });
        s.bullets = [{ x: e.x - 20, y: e.y, vx: 260, vy: 0, life: 1 }];
      },
    };
    for (const [name, way] of Object.entries(ways)) {
      const { s, boss } = lair({ speed: 0 });
      goSafe(s, 0.1);
      assert.same(door(s), [false, true], `${name}: before`);
      way(s, boss);
      goSafe(s, 1);
      assert.ok(!s.enemies.includes(boss), `${name}: the boss lives`);
      assert.same([...door(s), !!s.stairs], [true, false, true], `${name}: open, sealed, stairs`);
      s.player.x = 380;
      goSafe(s, 0.1);
      goSafe(s, 1, { right: true });
      assert.same([...door(s), s.player.x > 425], [true, false, true], `${name}: back in`);
    }
  });

  test('seal: a boss killed before the player is inside seals nothing', () => {
    const { s, boss } = lair({ hp: 1 }, { x: 408, y: 112 });
    goSafe(s, 0.1);
    D.damageEnemy(s, boss, 9);
    goSafe(s, 1, { right: true });
    assert.ok(s.player.x > 440, 'the way in is blocked');
    assert.same([...door(s), !!s.stairs], [true, false, true]);
  });

  test('seal: boss and player dying in the same step leaves a sound state and a clean restart', () => {
    const s = D.createRun({ seed: 3, map: miniMap() });
    s.enemies = s.enemies.filter((e) => e.type === 'boss');
    const [boss] = s.enemies;
    s.doors[0].open = true;
    Object.assign(s.player, { x: 440, y: 40 });
    goSafe(s, 0.05);
    assert.same(door(s), [false, true], 'sealed');
    Object.assign(boss, { hp: 1 });
    Object.assign(s.player, { hp: 1, hurt: 0 });
    s.bullets = [{ x: boss.x - 14, y: boss.y, vx: 260, vy: 0, life: 1 }];
    s.enemyBullets = [{ x: s.player.x, y: s.player.y, vx: 1, vy: 0, life: 1 }];
    s.hazards = [{ type: 'strike', x: s.player.x, y: s.player.y, radius: 14, age: 0.8, delay: 0.8 }];
    go(s, 0.1);
    assert.eq(s.enemies.length, 0, 'enemies');
    assert.same([s.doors[0].sealed, s.hazards, !!s.stairs], [false, [], true], 'after both deaths');
    if (s.mode === 'dead') { // the boss's death may have taken the bullet away in time
      go(s, 1);
      D.step(s, input(s, { action: true }), DT);
      assert.same([s.mode, ...door(s), s.stairs], ['play', false, false, null], 'restart');
    }
  });

  test('seal: death, restart and stairs clear it', () => {
    const { s } = lair({ x: 620, y: 40 }, inside);
    goSafe(s, 0.1);
    assert.eq(s.doors[0].sealed, true, 'before');
    s.player.hurt = 0;
    D.damagePlayer(s, 99);
    go(s, 1);
    assert.same([s.mode, s.doors[0].sealed], ['dead', false], 'dead');
    D.step(s, input(s, { action: true }), DT);
    assert.same([s.mode, ...door(s)], ['play', false, false], 'restart');
    const t = lair({ x: 620, y: 40 }, inside).s;
    goSafe(t, 0.1);
    t.stairs = { x: inside.x, y: inside.y };
    D.step(t, input(t, { action: true }), DT);
    assert.same([t.floor, ...door(t)], [2, false, false], 'stairs');
  });

  test('seal: enemies in the door are put outside, the nearest way, and others stay where they are', () => {
    const { s } = lair({ x: 620, y: 40 }, { x: 600, y: 170 });
    const put = (type, x, y) => {
      const e = D.spawnEnemy(s, type, x, y, { room: 'own' });
      return { e, x, y };
    };
    const caught = [put('slime', 408, 112), put('bat', 408, 101), put('skeleton', 412, 120), put('slime', 419, 112), put('slime', 397, 112), put('bat', 408, 101)];
    const free = [put('slime', 422, 112), put('bat', 394, 112), put('skeleton', 430, 60)];
    D.step(s, input(s), 0);
    assert.same(door(s), [false, true], 'sealed');
    for (const { e, x, y } of caught) {
      const where = `${e.type} from ${x},${y}`;
      assertEnemyClear(s, e, where);
      assert.ok(e.x < 400, `${where}: now at ${e.x},${e.y}`);
      const half = e.type === 'bat' ? 4 : 5;
      assert.near(dist(e, { x, y }), x - (400 - half), 6, `${where}: moved`);
    }
    for (const { e, x, y } of free) assert.same([e.x, e.y], [x, y], 'one that was not in the door');
  });

  test('seal: bullets in the door are removed, others fly on', () => {
    const { s } = lair({ x: 620, y: 40 }, { x: 600, y: 170 });
    const bullet = (x) => ({ x, y: 112, vx: 1, vy: 0, life: 2 });
    s.bullets = [bullet(408), bullet(300), bullet(450)];
    s.enemyBullets = [bullet(402), bullet(300), bullet(450)];
    D.step(s, input(s), 0);
    assert.same([s.bullets.map((b) => b.x), s.enemyBullets.map((b) => b.x)], [[300, 450], [300, 450]]);
  });

  test('seal: those who followed the player in fight on, those outside wait', () => {
    const { s } = lair({ x: 620, y: 40, speed: 0, hp: 1e6, maxHp: 1e6 }, { x: 560, y: 170 });
    const follower = D.spawnEnemy(s, 'slime', 440, 112, { awake: true });
    const waiting = ['slime', 'skeleton', 'bat'].map((type, i) => D.spawnEnemy(s, type, 360, 90 + i * 20, { awake: true }));
    goSafe(s, 5, null, () => {
      assertEnemiesClear(s);
      for (const e of waiting) assert.ok(e.x < 400, `a ${e.type} came through the door`);
      for (const b of s.enemyBullets) assert.ok(b.x < 400 || b.x > 416, 'a bullet in the door');
    });
    assert.ok(s.enemies.includes(follower) && dist(follower, s.player) < 30, `the follower is ${dist(follower, s.player)} px away`);
  });

  test('seal: what drops outside stays outside, on ground that can be reached afterwards', () => {
    // The den's last three columns are water, except in line with the door.
    const rows = miniMap().grid.map((row, y) => (y > 0 && y < 13 && y !== 6 && y !== 7 ? `${row.slice(0, 22)}~~~${row.slice(25)}` : row));
    const meta = JSON.parse(JSON.stringify(Harness.MINI_META));
    for (const props of [{ hasKey: true }, { upgrade: 'fire' }]) {
      for (const [x, y] of [[392, 56], [360, 24], [392, 200], [392, 112], [300, 60]]) {
        const { s, boss } = lair({ x: 620, y: 40 }, { x: 600, y: 170 }, D.createMap(rows, meta));
        const bat = D.spawnEnemy(s, 'bat', x, y, props);
        goSafe(s, 0.05);
        assert.same(door(s), [false, true], 'sealed');
        Object.assign(bat, { x, y });
        D.damageEnemy(s, bat, 99);
        const where = `${JSON.stringify(props)} at ${x},${y}`;
        assert.eq(s.pickups.length, 1, `${where}: drops`);
        assert.eq(D.roomAt(s.map, s.pickups[0].x, s.pickups[0].y), 'den', `${where}: room`);
        kill(s, boss);
        goSafe(s, DT);
        assert.ok(reaches(s, flood(s, s.player), s.pickups[0]), `${where}: out of reach at ${s.pickups[0].x},${s.pickups[0].y}`);
      }
    }
  });

  test('seal: what drops inside, or in the doorway just before, can be reached too', () => {
    const { s } = lair({ x: 620, y: 40 }, { x: 600, y: 170 });
    const e = D.spawnEnemy(s, 'slime', 440, 112, { upgrade: 'fire' });
    goSafe(s, 0.05);
    D.damageEnemy(s, e, 99);
    assert.ok(reaches(s, flood(s, s.player), s.pickups[0]), 'inside, while sealed');
    const { s: t, boss } = lair({ x: 620, y: 40 }, { x: 600, y: 170 });
    D.damageEnemy(t, D.spawnEnemy(t, 'slime', 408, 112, { upgrade: 'fire' }), 99);
    goSafe(t, 0.05);
    kill(t, boss);
    goSafe(t, DT);
    assert.eq(t.pickups.length, 1, 'drops');
    assert.ok(reaches(t, flood(t, t.player), t.pickups[0]), 'from the doorway');
  });

  // ---- the end of a fight ----
  test('death of the boss: in any tell, act, leap or blink nothing is left over', () => {
    const map = miniMap();
    for (const move of MOVES) {
      for (const after of [0.05, 0.35, 0.55, 0.75, 0.95, 1.3, 1.9]) {
        const { s, boss } = lair(act(move), { x: 600, y: 150 }, map);
        const where = `${move} after ${after} s`;
        D.spawnEnemy(s, 'skeleton', 440, 40, { awake: true, summoned: true });
        const stays = D.spawnEnemy(s, 'slime', 440, 190, { awake: true });
        goSafe(s, after);
        const minions = summoned(s);
        const poofs = ofType(s, 'poof').length;
        while (s.enemies.includes(boss) && s.time < after + 1.5) { // it may be out of reach in the air
          D.damageEnemy(s, boss, 1e9);
          if (s.enemies.includes(boss)) goSafe(s, DT);
        }
        assert.same([s.enemies.length, s.enemies[0] === stays], [1, true], `${where}: enemies`);
        assert.ok(minions.length >= 1 && ofType(s, 'poof').length >= Math.min(poofs, 1) + minions.length, `${where}: poofs`);
        goSafe(s, 1.2, null, () => {
          assert.same([s.enemyBullets, s.hazards, summoned(s).length], [[], [], 0], `${where}: left over`);
        }, 0.05);
        assert.same([!!s.stairs, ...door(s), s.pickups], [true, true, false, []], `${where}: stairs, door, drops`);
      }
    }
  });

  test('death of the player: ends the fight in any move without errors', () => {
    const map = miniMap();
    for (const move of MOVES) {
      for (const after of [0.3, 0.7, 1.1]) {
        const { s, boss } = lair(act(move), { x: 600, y: 150 }, map);
        goSafe(s, after);
        s.player.hurt = 0;
        D.damagePlayer(s, 99);
        const count = s.enemies.length;
        go(s, 4, { shots: 1 }, null, 0.05);
        assert.same([s.mode, s.hazards, s.enemyBullets, s.enemies.length], ['dead', [], [], count], `${move} after ${after} s`);
        assert.ok(s.enemies.includes(boss), 'boss');
        D.step(s, input(s, { action: true }), DT);
        assert.same([s.mode, summoned(s).length], ['play', 0], `${move}: restart`);
      }
    }
  });

  // ---- in the room, outside, and everywhere ----
  test('outside: with the player in the corridor any king only hides, comes or charges', () => {
    for (const [king, own] of ALL_KINGS) {
      for (const [x, y] of [[394, 112], [330, 112]]) {
        const moves = own || D.KINGS.find((k) => k.id === king).moves;
        for (const move of moves) {
          const { s, boss } = lair(Object.assign({ king, move, x: 470, y: 112 }, own && { moves: own }), { x, y });
          goSafe(s, 6, null, () => {
            const where = `${king} before ${move}, player at ${x}`;
            assert.ok(['walk', 'windup', 'charge'].includes(boss.mode), `${where}: ${boss.mode}`);
            assert.same([s.enemyBullets.length, s.hazards.length, s.enemies.length], [0, 0, 1], where);
            assert.same(door(s), [true, false], where);
          }, 1 / 30);
          assert.eq(D.roomAt(s.map, boss.x, boss.y), 'lair', `${king}: room`);
        }
      }
    }
  });

  test('outside: an act already begun ends when the player is out of the room, a leap lands first', () => {
    for (const move of MOVES.filter((m) => m !== 'charge' && m !== 'ring')) {
      const { s, boss } = lair(act(move, { x: 470, y: 112, mode: 'act' }), { x: 394, y: 112 });
      goSafe(s, 1.5, null, () => assert.eq(s.enemyBullets.length + (move === 'slam' ? 0 : s.hazards.length), 0, `${move}: shots and marks`));
      assert.ok(boss.mode !== 'act', `${move}: still at it`);
    }
  });

  test('death: a boss in mid-leap comes down where it was going', () => {
    const { s, boss } = fight('slam', { x: 178, y: 200 });
    go(s, 3, null, () => (airborne(s, boss) && boss.modeTime > 0.3 ? false : undefined));
    assert.ok(airborne(s, boss), 'not in the air');
    D.damagePlayer(s, 99);
    go(s, 1);
    assert.eq(s.mode, 'dead');
    assert.ok(!airborne(s, boss), 'hangs in the air');
    assert.ok(dist(boss, { x: 328, y: 328 }) < 2, `came down at ${boss.x},${boss.y}`);
  });

  test('emperor: walks 70% as long between its moves', () => {
    for (const [hp, walk] of [[31, 1.12], [30, 0.7]]) {
      const { s, boss } = fight('ring', { king: 'emperor', moves: ['ring', 'volley', 'wave', 'dash'], hp });
      const log = watch(s, boss, 4, null, (q, i, l) => (l.modes.length > 2 ? false : undefined));
      assert.near(log.modes[2].t - log.modes[1].t, walk, 0.06, `${hp} hp: seconds`);
    }
  });

  test('standing still: every king gets at a player in the open, in a corner and in an alcove', () => {
    const map = D.createMap(carve(26, 18, [[1, 1, 24, 14], [12, 15, 1, 2]], { '12,8': 'S', '6,5': 'P', '18,5': 'P', '6,10': 'P', '18,10': 'P' }), {
      rooms: [{ name: 'den', x: 1, y: 1, w: 24, h: 16 }], doors: [], start: null, boss: null, stairs: null,
    });
    for (const [king, own] of ALL_KINGS) {
      for (const [x, y] of [[200, 136], [21, 21], [200, 266]]) {
        const s = D.createState(map);
        Object.assign(s.player, { x, y });
        const boss = D.spawnEnemy(s, 'boss', 330, 120, Object.assign({ awake: true, king }, own && { moves: own }));
        go(s, 40, null, () => {
          if (!airborne(s, boss)) assertEnemyClear(s, boss, king);
          return s.player.hp === 6 ? undefined : false;
        }, 1 / 30);
        assert.ok(s.player.hp < 6, `${king}: a player at ${x},${y} is never hurt`);
      }
    }
  });

  test('crypt: no king leaves its room or enters solids, and no shot is in a wall, at mixed frame rates', () => {
    for (let floor = 1; floor <= 8; floor++) {
      const random = rng(floor);
      const s = D.createRun({ seed: floor, floor });
      s.doors.forEach((d) => { d.open = true; });
      s.enemies = s.enemies.filter((e) => e.type === 'boss');
      const [boss] = s.enemies;
      if (floor > 4) boss.hp = boss.maxHp / 2; // angry
      const lair = s.map.rooms.find((r) => r.name === s.map.boss);
      Object.assign(s.player, { x: (lair.x + 1.5) * 16, y: (lair.y + lair.h / 2) * 16 });
      let keys = {};
      for (let i = 0; i < 550; i++) {
        if (i % 25 === 0) keys = { up: random() < 0.4, left: random() < 0.4, right: random() < 0.4, down: random() < 0.4 };
        s.player.hurt = 1;
        D.step(s, input(s, keys), [1 / 240, DT, 1 / 30, 0.1][Math.floor(random() * 4)]);
        const where = `floor ${floor} step ${i}`;
        assertPlayerClear(s, where);
        assertEnemiesClear(s, where);
        for (const e of s.enemies) assert.eq(D.roomAt(s.map, e.x, e.y), 'crypt', `${where}: room of the ${e.type}`);
        for (const b of s.enemyBullets) assert.ok(Number.isFinite(b.x + b.y + b.vx + b.vy) && D.roomAt(s.map, b.x, b.y) === 'crypt', `${where}: a bullet at ${b.x},${b.y}`);
        assert.ok(s.hazards.length <= 7 && s.enemies.length <= 5, `${where}: ${s.hazards.length} hazards, ${s.enemies.length} enemies`);
      }
    }
  });

  test('moves: steps of 0, NaN, less than nothing or far too much are safe', () => {
    for (const move of MOVES) {
      for (const dt of [0, NaN, -1, 1e9, Infinity]) {
        const { s, boss } = fight(move, ANGRY);
        for (let i = 0; i < 40; i++) {
          s.player.hurt = 1;
          D.step(s, input(s), i % 3 ? dt : DT);
          for (const o of [boss, ...s.enemies, ...s.enemyBullets, ...s.hazards]) assert.ok(Number.isFinite(o.x + o.y), `${move}, dt ${dt}: position`);
          assert.ok(s.hazards.every((h) => Number.isFinite(h.age)) && Number.isFinite(boss.modeTime), `${move}, dt ${dt}: time`);
        }
        assertEnemiesClear(s, `${move}, dt ${dt}`);
      }
    }
  });

  test('fights: the same seed plays the same on every floor, without Math.random', () => {
    const play = (floor) => withoutMathRandom(() => {
      const s = D.createRun({ seed: 9, floor, map: miniMap() });
      s.doors[0].open = true;
      Object.assign(s.player, { x: 600, y: 60 });
      goSafe(s, 12, (q) => ({ down: q.time % 4 < 2, up: q.time % 4 >= 2, shots: 1 }), null, 0.04);
      return JSON.stringify([s.enemies.map((e) => [e.type, e.x, e.y, e.hp, e.mode, e.move]), s.enemyBullets, s.hazards, s.pickups]);
    });
    for (const floor of [2, 3, 4, 5, 6]) assert.ok(play(floor) === play(floor), `floor ${floor} played out differently`);
  });

  test('all 20 upgrades against a summoner: cheap, and nothing piles up', () => {
    const { s, boss } = lair({ king: 'caller', hp: 4e8, maxHp: 1e9 }, { x: 560, y: 150 });
    s.upgrades = D.UPGRADES.map((u) => u.id);
    let cost = 0;
    let raised = 0;
    let last = 0;
    const steps = 600;
    for (let i = 0; i < steps; i++) {
      s.player.hurt = 1;
      const foe = s.enemies[i % s.enemies.length];
      const began = performance.now();
      D.step(s, input(s, { shots: i % 4 ? 0 : 1, aimX: foe.x, aimY: foe.y }), DT);
      cost += performance.now() - began;
      const now = summoned(s).length;
      raised += Math.max(0, now - last);
      last = now;
      assert.ok(now <= 4 && s.enemies.length <= 5, `${s.enemies.length} enemies`);
    }
    assert.ok(raised >= 3, `only ${raised} raised`);
    assert.same([s.pickups, s.enemies.includes(boss)], [[], true], 'drops, boss');
    // The goal is 4 ms; the margin is for slow or busy machines.
    assert.ok(cost / steps < 12, `${(cost / steps).toFixed(2)} ms per step`);
  });
})();
