// Saves: a run goes on exactly where it was saved, damaged data is refused, storage may fail.
// And state.sounds: what could be heard in a step.
(function () {
  'use strict';
  const { test, assert, D, rng, input, arena, miniMap, go, fakeStorage, SAVE_KEY } = Harness;
  const SETTINGS_KEY = 'dungeon-shooter.settings';
  const DT = 1 / 60;
  const plain = (v) => JSON.parse(JSON.stringify(v));

  // ---- comparing two states ----
  const LEFT_OUT = new Set(['fields', 'effects', 'sounds', 'from', 'random']);
  // Everything that decides how a run goes on, as text. Null and missing count as the same, and
  // so do -0 and 0.
  function look(state, withMap = true) {
    const alive = new Set(state.enemies);
    const write = (v, key) => {
      if (key === 'struck') return `${v.length}:${v.filter((e) => alive.has(e)).map((e) => e.id).sort()}`;
      if (key === 'goal') return `${v.x},${v.y},${!!v.stay}`;
      if (key === 'map') return withMap ? write(plain(v)) : '';
      if (Array.isArray(v)) return `[${v.map((x) => write(x)).join()}]`;
      if (v && typeof v === 'object') {
        return `{${Object.keys(v).sort().filter((k) => !LEFT_OUT.has(k) && v[k] !== null && v[k] !== undefined)
          .map((k) => `${k}:${write(v[k], k)}`).join()}}`;
      }
      return typeof v === 'string' ? `'${v}'` : String(v === 0 ? 0 : v);
    };
    return `${write(state)}|random ${state.random.seed()}`;
  }
  function assertAlike(a, b, where, withMap = true) {
    const [x, y] = [look(a, withMap), look(b, withMap)];
    if (x === y) return;
    let i = 0;
    while (x[i] === y[i]) i++;
    assert.fail(`${where}: the loaded run differs: expected ...${x.slice(Math.max(0, i - 60), i + 40)}, got ...${y.slice(Math.max(0, i - 60), i + 40)}`);
  }

  // ---- runs to save ----
  const ids = () => D.UPGRADES.map((u) => u.id);
  const fits = (s, x, y) => !D.sim.boxBlocked(s, x, y, { half: 5, kind: 'player' });
  // Puts the player on open floor in a room, away from its middle.
  function enter(s, room, random) {
    for (let i = 0; i < 400; i++) {
      const [x, y] = [(room.x + 1 + random() * (room.w - 2)) * 16, (room.y + 1 + random() * (room.h - 2)) * 16];
      const middle = Math.hypot(x - (room.x + room.w / 2) * 16, y - (room.y + room.h / 2) * 16);
      if (!fits(s, x, y) || middle < 36) continue;
      Object.assign(s.player, { x, y });
      return;
    }
    assert.fail(`no place in ${room.name}`);
  }
  const lairOf = (s) => s.map.rooms.find((r) => r.name === s.map.boss);
  const bossOf = (s) => s.enemies.find((e) => e.type === 'boss');
  // The player stands in the king's room; the next step shuts the doors.
  function duel(seed, floor, upgrades = []) {
    const s = D.createRun({ seed, floor });
    s.upgrades = upgrades.slice();
    for (const d of s.doors) d.open = true;
    enter(s, lairOf(s), rng(seed));
    return s;
  }
  // Presses keys like someone in a hurry.
  function player(seed) {
    const random = rng(seed);
    let keys = {};
    return (s) => {
      if (random() < 0.05) keys = { up: random() < 0.4, down: random() < 0.4, left: random() < 0.4, right: random() < 0.4 };
      const at = s.enemies.find((e) => e.awake) || s.player;
      return {
        up: false, down: false, left: false, right: false, ...keys,
        aimX: at.x + random() * 30, aimY: at.y + random() * 30, shots: random() < 0.12 ? 1 : 0, action: random() < 0.03,
      };
    };
  }
  const blank = () => D.createState(D.createMap()); // cheaper to make than a run
  const load = (data, into = blank()) => {
    assert.eq(D.restore(into, data), true, 'restore of a good save');
    return into;
  };
  const viaText = (s) => {
    const data = D.snapshot(s);
    assert.ok(data && typeof data === 'object', 'no snapshot');
    return JSON.parse(JSON.stringify(data));
  };

  // Plays on for some seconds. Every few steps the run is saved and loaded, and by the next time
  // the loaded one, given the same input, must have come to the same. meet(s) runs before each save.
  function follow(s, seconds, seed, where, { every = 20, meet, onSave } = {}) {
    const press = player(seed);
    const copy = D.createRun({ seed: seed + 1, floor: 2 });
    for (let i = 0; i < seconds * 60; i++) {
      if (i % every === 0) {
        if (i > 0) assertAlike(s, copy, `${where}, ${every} steps after the save at step ${i - every}`, i % 100 === 0);
        if (meet) meet(s, i);
        if (onSave) onSave(s);
        load(viaText(s), copy);
      }
      // Both live on, whatever hits them.
      for (const q of [s, copy]) if (q.player.hp < 3) q.player.hp = 6;
      const keys = press(s);
      const dt = [DT, DT, 1 / 30, 0.004][i % 4];
      D.step(s, keys, dt);
      D.step(copy, keys, dt);
    }
    assertAlike(s, copy, `${where}, at the end`);
  }

  // ---- random numbers ----
  test('save: a generator tells the seed with which another goes on', () => {
    for (const seed of [0, 1, 12345, 4294967295]) {
      const a = D.createRng(seed);
      const same = D.createRng(seed);
      for (let i = 0; i < 40; i++) {
        const at = a.seed();
        assert.ok(Number.isFinite(at) && at === JSON.parse(JSON.stringify(at)), 'the seed is a plain number');
        const b = D.createRng(at);
        const next = [b(), b(), b()];
        const c = D.createRng(a.seed());
        assert.same([c(), c(), c()], next, 'asking for the seed changes nothing');
        const v = a();
        assert.eq(v, next[0], `seed ${seed}, number ${i}`);
        assert.eq(v, same(), 'the numbers themselves');
      }
    }
  });

  // ---- going on exactly ----
  test('save: a loaded run goes on step for step: rooms full of enemies, many seeds and floors', () => {
    for (let n = 0; n < 5; n++) {
      const [seed, floor] = [300 + n, 1 + 2 * n];
      const s = D.createRun({ seed, floor });
      const random = rng(seed);
      s.upgrades = ids().filter(() => random() < n / 5);
      const rooms = s.map.rooms.filter((r) => r.name !== s.map.boss);
      follow(s, 3, seed, `seed ${seed}, floor ${floor}`, {
        every: 30,
        meet(q, i) { if (i % 60 === 0) enter(q, rooms[(i / 60) % rooms.length], random); },
      });
    }
  });

  test('save: a loaded fight goes on step for step: every king, in every part of every move', () => {
    const seen = new Set();
    let inAir = 0;
    let marks = 0;
    for (let n = 0; n < 8; n++) {
      const [seed, floor] = [500 + n, 1 + Math.min(n, 5)];
      const s = duel(seed, floor);
      const boss = bossOf(s);
      follow(s, n < 5 ? 6.5 : 9, seed, `seed ${seed}, floor ${floor}`, {
        every: 17,
        meet(q, i) { if (boss.hp > 0) boss.hp = boss.maxHp * (i > 200 ? 0.4 : 1); }, // angry later on
        onSave(q) {
          if (boss.mode !== 'walk') seen.add(`${boss.move} ${boss.mode}`);
          if (Harness.airborne(q, boss)) inAir++;
          marks += q.hazards.length;
        },
      });
    }
    for (const id of D.KINGS[5].moves) {
      const modes = [...seen].filter((k) => k.startsWith(`${id} `));
      // The ring is over at once, so it is only ever seen being announced.
      assert.ok(modes.length >= (id === 'ring' ? 1 : 2), `the test never saved during ${id}: ${[...seen].join()}`);
    }
    assert.ok(inAir > 0 && marks > 0, 'the test never saved during a leap, or with a mark on the ground');
  });

  test('save: with any number of upgrades, in the middle of bursts and with bullets that have hit', () => {
    const all = ids();
    let waiting = 0;
    let struck = 0;
    for (let n = 0; n <= 20; n += 4) {
      const s = D.createRun({ seed: 700 + n, floor: 3 });
      s.upgrades = all.slice(20 - n);
      if (n === 8) s.upgrades = ['pierce', 'bounce', 'burst', 'spread', 'rear', 'side', 'poison', 'fire'];
      const random = rng(n);
      follow(s, 1.5, 700 + n, `${n} upgrades`, {
        every: 7,
        meet(q, i) {
          if (i % 90 === 0) enter(q, q.map.rooms[0].name === q.map.boss ? q.map.rooms[1] : q.map.rooms[0], random);
          for (const e of q.enemies) if (e.type !== 'boss') e.awake = true;
        },
        onSave(q) {
          waiting += q.volleys.length;
          struck += q.bullets.filter((b) => b.struck.length > 0).length;
        },
      });
    }
    assert.ok(waiting > 0 && struck > 0, `the test never saved during a burst (${waiting}) or behind an enemy (${struck})`);
  });

  test('save: a bullet that has gone through an enemy which died of it still counts that one', () => {
    const s = arenaRun();
    s.upgrades = ['pierce'];
    const { x, y } = s.player;
    for (const [i, hp] of [[40, 1], [70, 1], [100, 1], [130, 1]]) Object.assign(D.spawnEnemy(s, 'slime', x + i, y), { hp, maxHp: 3 });
    D.step(s, input(s, { shots: 1 }), DT);
    let copy = null;
    for (let i = 0; i < 40; i++) {
      if (s.enemies.length === 2 && !copy) copy = load(viaText(s));
      D.step(s, input(s), DT);
      if (copy) D.step(copy, input(copy), DT);
    }
    assert.ok(copy, 'the second slime never died alone');
    assert.same([s.enemies.length, copy.enemies.length], [1, 1], 'slimes left: three of four are shot, in the loaded run too');
  });

  // A real floor with nobody on it, the player in the largest free stretch to the right.
  function arenaRun() {
    const s = D.createRun({ seed: 4, map: D.createMap() });
    s.enemies = [];
    s.pickups = [];
    Object.assign(s.player, { x: 21 * 16, y: 28 * 16 - 24 });
    for (let y = 17; y < 27; y++) {
      if ([...s.map.grid[y].slice(20, 31)].every((c) => !D.blocksPlayer(c))) s.player.y = y * 16 + 8;
    }
    return s;
  }

  test('save: the way to the next floor is the same: loaded beside the stairs, by the door, while it seals', () => {
    for (let n = 0; n < 4; n++) {
      const s = D.createRun({ seed: 900 + n, floor: 1 + n * 2 });
      const check = (where, steps, over) => {
        const copy = load(viaText(s));
        assertAlike(s, copy, `${where}, just loaded`);
        for (let i = 0; i < steps; i++) for (const q of [s, copy]) D.step(q, input(q, over), DT);
        assertAlike(s, copy, where);
      };
      const d = s.doors[0];
      s.hasKey = true;
      check('with the key', 10);
      const lair = lairOf(s);
      const [i, j] = d.h > d.w ? [d.x < lair.x ? -1 : 1, 0] : [0, d.y < lair.y ? -1 : 1];
      Object.assign(s.player, { x: (d.x + d.w / 2) * 16 + i * 14, y: (d.y + d.h / 2) * 16 + j * 14 });
      check('at the locked door', 5);
      assert.ok(s.doors.every((q) => q.open), 'the door never opened');
      Object.assign(s.player, { x: (d.x + d.w / 2) * 16 - i * 18, y: (d.y + d.h / 2) * 16 - j * 18, hurt: 1 });
      check('the step in which the room seals', 1);
      assert.ok(s.doors.every((q) => q.sealed), 'the room never sealed');
      check('sealed', 20);
      D.damageEnemy(s, bossOf(s), 1e9);
      check('after the king', 20);
      Object.assign(s.player, { x: s.stairs.x + 10, y: s.stairs.y, hp: 3 });
      s.pickups = [{ type: 'upgrade', id: 'pierce', x: s.stairs.x, y: s.stairs.y }];
      check('at the stairs with an upgrade', 3);
      s.pickups = [];
      const { floor } = s;
      check('the stairs, just after walking off', 1, { action: true });
      assert.eq(s.floor, floor, 'floor: Space so soon was meant for the upgrade');
      go(s, 0.6);
      check('down the stairs', 60, { action: true });
      assert.eq(s.floor, floor + 1, 'floor');
    }
  });

  test('save: a run on a map of its own goes on too, and keeps that map', () => {
    const s = D.createRun({ seed: 9, map: D.createMap() });
    follow(s, 3, 9, 'the hand-made dungeon');
    const copy = load(viaText(s));
    for (const q of [s, copy]) {
      Object.assign(q, { stairs: { x: q.player.x, y: q.player.y }, pickups: [], missed: 0 });
      D.step(q, input(q, { action: true }), DT);
    }
    assert.eq(copy.floor, 2, 'floor');
    assertAlike(s, copy, 'the next floor');
  });

  // ---- what a snapshot is ----
  test('save: a snapshot is plain data of version 1, and taking it changes nothing', () => {
    const s = duel(41, 4, ids());
    go(s, 3, { shots: 0 });
    s.player.hp = 6;
    s.mode = 'play';
    const before = look(s);
    const data = D.snapshot(s);
    assert.eq(look(s), before, 'the state after a snapshot');
    assert.eq(data.version, 1, 'version');
    const walk = (v, path) => {
      if (v === null || typeof v === 'string' || typeof v === 'boolean') return;
      if (typeof v === 'number') {
        assert.ok(Number.isFinite(v), `${path} is ${v}`);
        return;
      }
      const proto = v && typeof v === 'object' && Object.getPrototypeOf(v);
      assert.ok(proto === Object.prototype || proto === Array.prototype, `${path} is not plain data`);
      for (const k of Object.keys(v)) walk(v[k], `${path}.${k}`);
    };
    walk(data, 'data');
    const text = JSON.stringify(data);
    assert.ok(text.length < 200000, `a save of ${text.length} characters`);
    go(s, 1, { shots: 1 });
    assert.eq(JSON.stringify(data), text, 'the snapshot after the run went on');
    const copy = load(data);
    go(copy, 1, { shots: 1 });
    assert.eq(JSON.stringify(data), text, 'the snapshot after a loaded run went on');
  });

  test('save: loading fills the same objects, and nothing of the run before is left', () => {
    const good = D.createRun({ seed: 8, floor: 2 });
    const into = duel(9, 5, ids());
    go(into, 1.5, { shots: 1 });
    into.player.hurt = 0;
    D.damagePlayer(into, 99);
    go(into, 0.2);
    const { player: body } = into;
    load(viaText(good), into);
    assert.eq(into.player, body, 'player object');
    assert.same([into.effects, into.sounds, into.mode, into.deadTime], [[], [], 'play', 0], 'effects, sounds, mode, deadTime');
    assertAlike(good, into, 'loaded over a lost fight');
    for (const e of into.enemies) if (e.body.bounds) assert.ok(e.body.bounds.name === into.map.boss, 'the room of the king');
    for (const q of [good, into]) go(q, 1);
    assertAlike(good, into, 'a second later');
  });

  test('save: there is none of a dead player', () => {
    const s = D.createRun({ seed: 3 });
    D.damagePlayer(s, 99);
    assert.eq(D.snapshot(s), null, 'at once');
    go(s, 0.5);
    assert.eq(D.snapshot(s), null, 'later');
  });

  test('save: a new run is a fresh floor 1 in the same objects', () => {
    for (const [seed, dirty] of [[1, duel(5, 6, ids())], [2, D.createRun({ seed: 6 })], [4294967295, duel(8, 2)]]) {
      go(dirty, 2, { shots: 1 });
      if (seed === 2) D.damagePlayer(dirty, 99);
      const { player: body } = dirty;
      D.newRun(dirty, seed);
      assert.eq(dirty.player, body, 'player object');
      const fresh = D.createRun({ seed });
      assertAlike(fresh, dirty, `new run ${seed}`);
      assert.same([dirty.effects, dirty.sounds, dirty.floor, dirty.upgrades], [[], [], 1, []], 'effects, sounds, floor, upgrades');
      for (const q of [fresh, dirty]) go(q, 1, { shots: 1, right: true });
      assertAlike(fresh, dirty, `new run ${seed}, a second later`);
    }
  });

  // ---- damaged data ----
  // A busy moment: something in every list.
  function busy() {
    const s = duel(61, 5, ['pierce', 'burst', 'fire', 'poison']);
    go(s, 0.3, { shots: 0 });
    const boss = bossOf(s);
    s.enemies = [boss, ...s.enemies.filter((e) => e.type !== 'boss').slice(0, 6)];
    D.step(s, input(s, { shots: 1, aimX: boss.x, aimY: boss.y }), DT);
    const { x, y } = s.player;
    s.enemyBullets = [{ x: x + 30, y, vx: 0, vy: 50, life: 2 }, { x: x + 34, y, vx: 0, vy: 50, life: 2 }];
    s.pickups = [{ type: 'heart', x, y }, { type: 'upgrade', id: 'boom', x, y }, { type: 'key', x, y }];
    s.hazards = [{ type: 'strike', x, y, radius: 20, age: 0.1, delay: 0.6 }, { type: 'slam', x, y, radius: 34, age: 0.1, delay: 0.8 }];
    s.stairs = { ...s.map.stairs };
    s.player.hurt = 0.5;
    s.player.hp = 5;
    return s;
  }

  // Refuses it: false, no error, and not a thing changed in a state that holds another run.
  let victim = null;
  let victimData = null;
  let untouched = '';
  function outcome(data, where) {
    if (!victim) {
      victimData = victimData || viaText(D.createRun({ seed: 12, floor: 3 }));
      victim = load(victimData);
      victim.enemies.splice(3);
      victim.effects.push({ type: 'puff', x: 1, y: 1, angle: 0, age: 0, life: 1 });
      untouched = look(victim, false);
    }
    const { map, player: body, enemies, effects, random } = victim;
    let answer;
    try { answer = D.restore(victim, data); } catch (e) { assert.fail(`${where}: restore threw ${e.message}`); }
    assert.ok(answer === true || answer === false, `${where}: restore answered ${answer}`);
    if (answer) {
      const taken = victim;
      victim = null;
      return taken;
    }
    assert.ok(victim.map === map && victim.player === body && victim.enemies === enemies && victim.effects === effects
      && victim.effects.length === 1 && victim.random === random && look(victim, false) === untouched,
    `${where}: refused, but the state has changed`);
    return null;
  }
  function assertRefused(data, where) {
    assert.eq(outcome(data, where), null, `${where}: accepted, though it should be refused; the state`);
  }
  // Whatever is accepted has to be a run that can be played.
  function assertPlayable(s, where) {
    const known = { enemies: Object.keys(D.CFG.enemies), ups: ids(), kings: D.KINGS.map((k) => k.id) };
    try {
      assert.ok(s.enemies.every((e) => known.enemies.includes(e.type) && (!e.upgrade || known.ups.includes(e.upgrade))), 'unknown enemy');
      assert.ok(s.enemies.every((e) => e.type !== 'boss' || known.kings.includes(e.king)), 'unknown king');
      assert.ok(s.upgrades.every((id) => known.ups.includes(id)), 'unknown upgrade');
      for (let i = 0; i < 15; i++) {
        s.player.hurt = 1;
        D.step(s, input(s, { shots: i % 9 === 0 ? 1 : 0, right: true }), 1 / 30);
      }
      for (const p of [s.player, ...s.enemies, ...s.bullets, ...s.enemyBullets, ...s.pickups]) {
        assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y), 'a position is not a number');
      }
      assert.ok(Number.isFinite(s.player.hp) && s.enemies.every((e) => Number.isFinite(e.hp)), 'health is not a number');
    } catch (e) {
      assert.fail(`${where}: accepted, and then: ${e.message}`);
    }
  }

  // Calls fn(holder, key, path) for every value in the data, but for only the first and the last
  // entry of each list, and only two of the same path otherwise.
  function eachValue(data, fn) {
    const times = new Map();
    const visit = (holder, key, path) => {
      const n = (times.get(path) || 0) + 1;
      times.set(path, n);
      if (n > 2) return;
      fn(holder, key, path);
      const v = holder[key];
      if (Array.isArray(v)) [...new Set([0, v.length - 1])].filter((i) => i in v).forEach((i) => visit(v, i, `${path}[]`));
      else if (v && typeof v === 'object') for (const k of Object.keys(v)) visit(v, k, `${path}.${k}`);
    };
    for (const k of Object.keys(data)) visit(data, k, k);
  }
  const kindOf = (v) => (v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v);

  test('save: data that is no save at all is refused', () => {
    const good = viaText(busy());
    assertPlayable(load(good), 'the good save');
    for (const data of [undefined, null, 0, 1, NaN, '', 'save', JSON.stringify(good), true, false, [], [good], {}, () => good, Symbol('x')]) {
      assertRefused(data, `restore of ${typeof data} ${String(data).slice(0, 20)}`);
    }
    for (const version of [0, 2, 99, -1, 1.5, '1', null, true, [1], NaN]) assertRefused({ ...good, version }, `version ${version}`);
    const { version, ...rest } = good;
    assertRefused(rest, 'no version');
  });

  test('save: a value of the wrong kind anywhere is refused, and so is one left out', () => {
    const data = viaText(busy());
    let tried = 0;
    eachValue(data, (holder, key, path) => {
      const was = holder[key];
      const kind = kindOf(was);
      if (kind === 'null') return; // what else may stand there is not known here
      const wrong = {
        number: ['1', NaN, Infinity, -Infinity, null, true, [], {}],
        string: [7, true, [], {}, [was]],
        boolean: ['true', 1, 'x', {}],
        array: [{}, 'x', 3, true, { length: 1 }],
        object: ['x', 3, true, []],
      }[kind];
      for (const v of wrong) {
        holder[key] = v;
        assertRefused(data, `${path}: ${kindOf(v)} ${String(v)} for a ${kind}`);
        tried++;
      }
      if (kind !== 'boolean' && !Array.isArray(holder)) {
        delete holder[key];
        const taken = outcome(data, `${path} left out`);
        if (taken) assertPlayable(taken, `${path} left out`);
        // What is left out may be made up again, but numbers never by chance.
        assert.ok(!taken || kind !== 'number', `${path}: a number left out was accepted`);
      }
      holder[key] = was;
    });
    assert.ok(tried > 200, `only ${tried} values tried`);
    assertPlayable(load(data), 'the save put together again');
  });

  test('save: numbers, words and lists that make no sense are refused or do no harm', () => {
    const data = viaText(busy());
    eachValue(data, (holder, key, path) => {
      const was = holder[key];
      const kind = kindOf(was);
      let tries = [];
      if (kind === 'number') tries = [-1, 0.5, 1e9, -1e9, 1e300];
      if (kind === 'string') tries = ['', '__proto__', 'constructor', 'toString', 'hasOwnProperty', 'nobody', `${was}${was}`];
      if (kind === 'array') tries = [[], [null], [...was, ...was.slice(0, 1)]];
      for (const v of tries) {
        holder[key] = v;
        const where = `${path} = ${JSON.stringify(v).slice(0, 40)}`;
        const taken = outcome(data, where);
        if (taken) assertPlayable(taken, where);
      }
      holder[key] = was;
    });
  });

  test('save: unknown ids, enemy types, kings and moves are refused wherever they stand', () => {
    const s = busy();
    const data = viaText(s);
    const known = new Set([...ids(), ...Object.keys(D.CFG.enemies), ...D.KINGS.map((k) => k.id), ...D.KINGS[5].moves]);
    const found = new Set();
    eachValue(data, (holder, key, path) => {
      const was = holder[key];
      if (typeof was !== 'string' || !known.has(was)) return;
      found.add(was);
      for (const v of ['dragon', '__proto__', 'constructor', 'toString', '', was.toUpperCase()]) {
        holder[key] = v;
        assertRefused(data, `${path}: '${v}' for '${was}'`);
      }
      holder[key] = was;
    });
    assert.ok(found.size >= 3, `only ${[...found]} found in the save`);
  });

  test('save: tiles that do not exist, and rows that do not fit, are refused', () => {
    const data = viaText(busy());
    let rows = 0;
    eachValue(data, (holder, key, path) => {
      const was = holder[key];
      if (typeof was !== 'string' || !was.includes('##') || rows > 2) return;
      rows++;
      const middle = Math.floor(was.length / 2);
      for (const c of ['X', 'S', '\u0000', '\ud83d']) {
        // A second place to start from is as bad as an unknown tile.
        holder[key] = was.slice(0, middle) + c + was.slice(middle + 1);
        assertRefused(data, `${path}: a tile '${c}'`);
      }
      for (const [v, what] of [[was.slice(1), 'shorter'], [`${was}#`, 'longer'], ['', 'empty'], [was.repeat(5000), 'endless']]) {
        holder[key] = v;
        assertRefused(data, `${path}: ${what}`);
      }
      holder[key] = was;
    });
  });

  test('save: a state that cannot be is refused when it comes back', () => {
    const wrong = {
      'player far right': (s) => { s.player.x = 1e6; },
      'player above the map': (s) => { s.player.y = -40; },
      'player nowhere': (s) => { s.player.x = NaN; },
      'player without health': (s) => { s.player.hp = 0; },
      'negative health': (s) => { s.player.hp = -3; },
      'more health than there is room for': (s) => { s.player.hp = s.player.maxHp + 1; },
      'a million hearts': (s) => { s.player.hp = 1e6; s.player.maxHp = 1e6; },
      'floor 0': (s) => { s.floor = 0; },
      'floor -2': (s) => { s.floor = -2; },
      'floor 1.5': (s) => { s.floor = 1.5; },
      'an enemy outside': (s) => { s.enemies[1].x = 1e5; },
      'an enemy with no position': (s) => { s.enemies[1].y = Infinity; },
      'an enemy of no kind': (s) => { s.enemies[1].type = 'dragon'; },
      'a dead enemy': (s) => { s.enemies[1].hp = -1; },
      'a king of nowhere': (s) => { bossOf(s).king = 'nobody'; },
      'a move of nobody': (s) => { bossOf(s).moves = ['charge', 'dance']; },
      'a drop outside': (s) => { s.pickups[0].x = -500; },
      'a drop of no kind': (s) => { s.pickups[0].type = 'bomb'; },
      'an unknown upgrade': (s) => { s.upgrades.push('laser'); },
      'an unknown upgrade on the ground': (s) => { s.pickups[1].id = 'laser'; },
      'stairs outside': (s) => { s.stairs.x = 1e5; },
      'a mark of no kind': (s) => { s.hazards[0].type = 'flood'; },
      'a door outside': (s) => { s.doors[0].x = 5000; },
      'a room outside': (s) => { s.map.rooms[0].w = 4000; },
      'endless enemies': (s) => { s.enemies = Array.from({ length: 20000 }, () => s.enemies[1]); },
      'endless bullets': (s) => { s.enemyBullets = Array(20000).fill(s.enemyBullets[0]); },
      'endless drops': (s) => { s.pickups = Array(20000).fill(s.pickups[0]); },
      'endless marks': (s) => { s.hazards = Array(20000).fill(s.hazards[0]); },
      'endless bursts': (s) => { s.volleys = Array(20000).fill({ wait: 0.01 }); },
      'endless upgrades': (s) => { s.upgrades = Array(20000).fill('big'); },
    };
    const good = viaText(busy());
    for (const [what, spoil] of Object.entries(wrong)) {
      const s = load(good);
      spoil(s);
      let data;
      try { data = D.snapshot(s); } catch (_) { continue; } // no save of it: as good
      const began = performance.now();
      assertRefused(data && plain(data), what);
      assert.ok(performance.now() - began < 500, `${what}: refusing took ${Math.round(performance.now() - began)} ms`);
    }
  });

  test('save: names from the prototype in a save reach no object', () => {
    const text = JSON.stringify(viaText(busy()));
    const poison = '"__proto__":{"polluted":1,"hp":1},"constructor":{"prototype":{"polluted":1}},';
    const everywhere = JSON.parse(text.replace(/\{(?=")/g, `{${poison}`));
    const atTheTop = JSON.parse(text.replace('{', `{${poison}`));
    try {
      for (const data of [everywhere, atTheTop]) {
        const s = outcome(data, 'a poisoned save');
        assert.eq({}.polluted, undefined, 'Object.prototype');
        if (!s) continue;
        for (const o of [s, s.player, s.map, ...s.enemies, ...s.bullets, ...s.pickups, ...s.doors, ...s.map.rooms]) {
          assert.ok(Object.getPrototypeOf(o) === Object.prototype && o.polluted === undefined, 'an object of the state has a strange prototype');
        }
        assertPlayable(s, 'a poisoned save');
      }
    } finally {
      delete Object.prototype.polluted;
      delete Object.prototype.hp;
    }
  });

  // ---- the store ----
  const INFO = (s) => ({ floor: s.floor, hp: s.player.hp, maxHp: s.player.maxHp, upgrades: s.upgrades.length });
  const sorted = (o) => o && Object.fromEntries(Object.entries(o).sort());

  test('store: saves, tells about it, loads as often as wanted, and clears', () => {
    const storage = fakeStorage();
    const store = D.createStore(storage);
    assert.same([store.info(), storage.items.size], [null, 0], 'info and keys without a save');
    const into = D.createRun({ seed: 20 });
    const before = look(into);
    assert.eq(store.load(into), false, 'load without a save');
    assert.eq(look(into), before, 'the state');
    const s = busy();
    assert.eq(store.save(s), true, 'save');
    assert.same([...storage.items.keys()], [SAVE_KEY], 'keys');
    assert.eq(typeof JSON.parse(storage.getItem(SAVE_KEY)), 'object', 'the text is JSON');
    assert.same(sorted(store.info()), sorted(INFO(s)), 'info');
    for (let i = 0; i < 2; i++) {
      assert.eq(store.load(into), true, `load ${i + 1}`);
      assertAlike(s, into, `load ${i + 1}`);
      go(into, 0.2);
    }
    // Another one, as after closing the page, finds it too.
    assert.same(sorted(D.createStore(storage).info()), sorted(INFO(s)), 'info in a new store');
    const later = D.createRun({ seed: 21, floor: 4 });
    assert.eq(store.save(later), true, 'save again');
    assert.eq(store.info().floor, 4, 'one save: the last');
    store.clear();
    assert.same([store.info(), store.load(into), storage.getItem(SAVE_KEY)], [null, false, null], 'info, load and text after clear');
    store.clear();
  });

  test('store: a dead player cannot be saved', () => {
    const storage = fakeStorage();
    const store = D.createStore(storage);
    const s = D.createRun({ seed: 3 });
    D.damagePlayer(s, 99);
    assert.same([store.save(s), store.info(), storage.getItem(SAVE_KEY)], [false, null, null], 'save, info, text');
  });

  test('store: a damaged save counts as none', () => {
    const storage = fakeStorage();
    const store = D.createStore(storage);
    store.save(busy());
    const text = storage.getItem(SAVE_KEY);
    const into = D.createRun({ seed: 20 });
    const before = look(into);
    for (const bad of ['', '{', 'null', '[]', '1', '"x"', text.slice(0, -1), text.slice(0, text.length / 2), text.replace('"version":1', '"version":2'),
      text.replace(/\d+\.\d+/, '1e999'), text.replaceAll('#', 'X'), '['.repeat(100000)]) {
      storage.items.set(SAVE_KEY, bad);
      assert.same([store.info(), store.load(into)], [null, false], `info and load of ${bad.slice(0, 30)}`);
      assert.eq(look(into), before, 'the state');
    }
    assert.eq(store.save(busy()), true, 'a new save over a damaged one');
    assert.ok(store.info(), 'info');
  });

  test('store: volumes are kept, whole and between 0 and 10, whatever is stored', () => {
    const storage = fakeStorage();
    const store = D.createStore(storage);
    assert.same(sorted(store.settings()), { effects: 8, music: 7 }, 'at first');
    for (const [music, effects] of [[0, 10], [10, 0], [3, 4]]) {
      store.saveSettings({ music, effects });
      assert.same(sorted(store.settings()), { effects, music }, 'kept');
      assert.same(sorted(D.createStore(storage).settings()), { effects, music }, 'kept for the next visit');
    }
    assert.same([...storage.items.keys()], [SETTINGS_KEY], 'keys');
    store.save(busy());
    store.clear();
    assert.same(sorted(store.settings()), { effects: 4, music: 3 }, 'after the save was cleared');
    const whole = (v, where) => assert.ok(Number.isInteger(v) && v >= 0 && v <= 10, `${where}: ${v}`);
    for (const bad of ['', '{', 'null', '[]', '7', '"x"', '{}', '{"music":null,"effects":"loud"}']) {
      storage.items.set(SETTINGS_KEY, bad);
      assert.same(sorted(store.settings()), { effects: 8, music: 7 }, `settings from ${bad}`);
    }
    for (const bad of ['{"music":99,"effects":-4}', '{"music":2.5,"effects":1e999}', '{"music":[1],"effects":{}}', '{"__proto__":{"music":99}}']) {
      storage.items.set(SETTINGS_KEY, bad);
      const got = store.settings();
      whole(got.music, `music from ${bad}`);
      whole(got.effects, `effects from ${bad}`);
    }
    for (const v of [{ music: 99, effects: -1 }, { music: 2.4, effects: NaN }, { music: '5', effects: null }, {}, null, undefined]) {
      store.saveSettings(v);
      const got = store.settings();
      whole(got.music, `music after ${JSON.stringify(v)}`);
      whole(got.effects, `effects after ${JSON.stringify(v)}`);
    }
  });

  test('store: storage that is missing, blocked or full breaks nothing', () => {
    const s = D.createRun({ seed: 3 });
    const before = look(s);
    const tryAll = (storage, where) => {
      const store = D.createStore(storage);
      assert.same([store.save(s), store.info(), store.load(s)], [false, null, false], `${where}: save, info, load`);
      store.clear();
      assert.same(sorted(store.settings()), { effects: 8, music: 7 }, `${where}: settings`);
      store.saveSettings({ music: 1, effects: 2 });
      store.settings();
      assert.eq(look(s), before, `${where}: the state`);
    };
    tryAll(null, 'null');
    tryAll(undefined, 'undefined');
    tryAll({}, 'an empty object');
    const blocked = fakeStorage();
    Object.assign(blocked.fail, { set: true, get: true, remove: true });
    tryAll(blocked, 'blocked');

    const full = fakeStorage();
    const store = D.createStore(full);
    assert.eq(store.save(s), true, 'save while there is room');
    const text = full.getItem(SAVE_KEY);
    full.fail.set = true;
    assert.eq(store.save(D.createRun({ seed: 4, floor: 2 })), false, 'save into full storage');
    assert.eq(full.getItem(SAVE_KEY), text, 'the save from before');
    assert.eq(store.info().floor, 1, 'its floor');
    store.clear();
    assert.eq(store.info(), null, 'cleared although full');
  });

  // ---- what can be heard ----
  const NAMES = ['shoot', 'enemyShoot', 'hit', 'kill', 'hurt', 'die', 'heart', 'key', 'upgrade', 'door', 'seal', 'unseal', 'stairs',
    'boom', 'zap', 'tell', 'strike', 'slam', 'blink', 'summon', 'bossDie'];
  function assertList(s, where) {
    assert.ok(Array.isArray(s.sounds), `${where}: state.sounds is no list`);
    assert.eq(new Set(s.sounds).size, s.sounds.length, `${where}: twice in ${s.sounds}`);
    const strange = s.sounds.filter((n) => !NAMES.includes(n));
    assert.same(strange, [], `${where}: unknown names`);
  }
  // One step, and what it sounds like.
  function hear(s, over, dt = DT) {
    D.step(s, input(s, over), dt);
    assertList(s, 'step');
    return s.sounds;
  }
  function assertHeard(s, names, over, where) {
    const heard = hear(s, over).slice();
    for (const n of names) assert.ok(heard.includes(n), `${where || n}: '${n}' is not in [${heard}]`);
    return heard;
  }
  const assertSilent = (s, where) => assert.same(hear(s), [], `${where}: heard`);

  test('sounds: nothing at first and nothing when nothing happens', () => {
    const s = arena(30, 12, 4, 5);
    assert.same(s.sounds, [], 'a new state');
    assert.same(D.createRun({ seed: 1 }).sounds, [], 'a new run');
    assertSilent(s, 'standing');
    assert.same(hear(s, { right: true, action: true }), [], 'walking, and Space at nothing');
  });

  test('sounds: a shot, once for each step however many bullets, and again for each repeat of a burst', () => {
    const s = arena(30, 12, 4, 5);
    assert.same(assertHeard(s, ['shoot'], { shots: 1 }), ['shoot'], 'one shot');
    assertSilent(s, 'the step after a shot');
    assert.same(assertHeard(s, ['shoot'], { shots: 5 }), ['shoot'], 'five shots');
    s.upgrades = ['burst', 'spread', 'double'];
    let n = 0;
    for (let i = 0; i < 20; i++) n += hear(s, { shots: i === 0 ? 1 : 0 }).filter((x) => x === 'shoot').length;
    assert.eq(n, 3, 'a burst of three');
  });

  test('sounds: enemies shooting, being hit and dying, and nothing from a shot that does not get through', () => {
    const s = arena(30, 12, 4, 5);
    D.spawnEnemy(s, 'skeleton', s.player.x + 100, s.player.y, { awake: true });
    let shots = 0;
    for (let i = 0; i < 240; i++) {
      s.player.hurt = 1;
      const was = new Set(s.enemyBullets);
      const heard = hear(s);
      const fired = s.enemyBullets.some((b) => !was.has(b));
      shots += fired ? 1 : 0;
      assert.eq(heard.includes('enemyShoot'), fired, `step ${i}: 'enemyShoot' heard, compared with a new bullet`);
    }
    assert.ok(shots >= 2, 'the skeleton never shot');

    const t = arena(30, 12, 4, 5);
    const slime = D.spawnEnemy(t, 'slime', t.player.x + 24, t.player.y, { hp: 2 });
    const until = (name, where) => {
      const heard = [];
      hear(t, { shots: 1 });
      for (let i = 0; i < 15 && !t.sounds.includes(name); i++) {
        hear(t);
        heard.push(...t.sounds);
      }
      assert.ok(t.sounds.includes(name), `${where}: no '${name}' in [${heard}]`);
      return t.sounds.slice();
    };
    slime.awake = false;
    assert.ok(!until('hit', 'the first bullet').includes('kill'), 'killed by the first of two');
    until('kill', 'the second bullet');
    assert.eq(t.enemies.length, 0, 'enemies left');

    const shut = duel(12, 1);
    for (const d of shut.doors) d.open = true;
    const boss = bossOf(shut);
    const d = shut.doors[0];
    Object.assign(shut.player, { x: (d.x + d.w / 2) * 16, y: (d.y + d.h / 2) * 16 });
    const { hp } = boss;
    for (let i = 0; i < 60; i++) {
      shut.enemyBullets = [];
      const heard = hear(shut, { shots: 1, aimX: boss.x, aimY: boss.y });
      if (boss.hp === hp) assert.ok(!heard.includes('hit'), 'a shot at a shielded king sounds like a hit');
    }
  });

  test('sounds: the player hurt, and dying, each only in its own step', () => {
    const s = arena(30, 12, 4, 5);
    const bullet = () => s.enemyBullets.push({ x: s.player.x, y: s.player.y, vx: 1, vy: 0, life: 1 });
    bullet();
    assert.ok(!assertHeard(s, ['hurt']).includes('die'), 'dies of one hit');
    bullet();
    assert.ok(!hear(s).includes('hurt'), 'hurt while safe');
    s.player.hurt = 0;
    s.player.hp = 1;
    bullet();
    assertHeard(s, ['die']);
    for (let i = 0; i < 5; i++) assert.ok(!hear(s).includes('die'), 'still dying');
    assertSilent(s, 'dead');
  });

  test('sounds: hearts, keys and upgrades when they are taken, not when they stay', () => {
    const s = arena(30, 12, 4, 5);
    const lay = (item) => { s.pickups = [{ ...item, x: s.player.x, y: s.player.y }]; };
    lay({ type: 'heart' });
    assertSilent(s, 'a heart at full health');
    s.player.hp = 4;
    assertHeard(s, ['heart']);
    lay({ type: 'key' });
    assertHeard(s, ['key']);
    lay({ type: 'upgrade', id: 'big' });
    assertSilent(s, 'an upgrade before Space');
    assertHeard(s, ['upgrade'], { action: true });
    assertSilent(s, 'with everything taken');
  });

  test('sounds: the door, the seal, the king falling and the stairs', () => {
    const s = D.createState(miniMap());
    s.doors = s.map.doors.map((d) => ({ ...d, open: false, sealed: false }));
    const boss = D.spawnEnemy(s, 'boss', 33 * 16, 6 * 16, { king: 'skeleton' });
    s.hasKey = true;
    assertSilent(s, 'far from the door');
    Object.assign(s.player, { x: 24 * 16 + 9, y: 7 * 16 });
    assertHeard(s, ['door']);
    assertSilent(s, 'beside the open door');
    Object.assign(s.player, { x: 27 * 16 + 4, y: 7 * 16 });
    assertHeard(s, ['seal']);
    assert.ok(!hear(s).includes('seal'), 'sealing twice');
    boss.hp = 0.5;
    s.enemyBullets = [];
    s.bullets.push({ x: boss.x - 14, y: boss.y, vx: 260, vy: 0, life: 1 });
    // The doors open in the same step, or in the next, which finds the king gone.
    const heard = [...assertHeard(s, ['bossDie']), ...hear(s)];
    assert.ok(heard.includes('unseal'), `no 'unseal' in [${heard}]`);
    Object.assign(s.player, { x: s.stairs.x, y: s.stairs.y });
    assertSilent(s, 'on the stairs');
    assertHeard(s, ['stairs'], { action: true });
    assert.eq(s.floor, 2, 'floor');
  });

  test('sounds: explosions and lightning', () => {
    for (const [id, name] of [['boom', 'boom'], ['chain', 'zap']]) {
      const s = arena(30, 12, 4, 5);
      s.upgrades = [id];
      for (const dy of [0, 20]) D.spawnEnemy(s, 'slime', s.player.x + 40, s.player.y + dy, { hp: 50, maxHp: 50 });
      let n = 0;
      for (let i = 0; i < 20; i++) {
        const before = new Set(s.effects);
        const heard = hear(s, { shots: i === 0 ? 1 : 0 });
        const made = s.effects.some((e) => e.type === (id === 'boom' ? 'blast' : 'arc') && !before.has(e));
        assert.eq(heard.includes(name), made, `${name} in step ${i}, compared with its picture`);
        n += made ? 1 : 0;
      }
      assert.eq(n, 1, `steps with ${name}`);
    }
  });

  test('sounds: every king announces each move once, and what it does is heard as it is seen', () => {
    const SEEN = { bolt: 'strike', shock: 'slam', smoke: 'blink', rise: 'summon' };
    const count = {};
    let tells = 0;
    for (let n = 0; n < 7; n++) {
      const s = duel(800 + n, 1 + Math.min(n, 5));
      const boss = bossOf(s);
      for (let i = 0; i < (n < 5 ? 540 : 900); i++) {
        Object.assign(s.player, { hurt: 1, hp: 6 });
        const { mode } = boss;
        const before = new Set(s.effects);
        const flying = new Set(s.enemyBullets);
        const heard = hear(s);
        const where = `floor ${s.floor}, step ${i}, ${boss.move} ${boss.mode}`;
        const announced = mode === 'walk' && boss.mode !== 'walk';
        tells += announced ? 1 : 0;
        assert.eq(heard.includes('tell'), announced, `${where}: 'tell', compared with a move that begins`);
        for (const [effect, name] of Object.entries(SEEN)) {
          if (!s.effects.some((e) => e.type === effect && !before.has(e))) continue;
          count[name] = (count[name] || 0) + 1;
          assert.ok(heard.includes(name), `${where}: a ${effect} without '${name}' in [${heard}]`);
        }
        if (s.enemyBullets.some((b) => !flying.has(b))) assert.ok(heard.includes('enemyShoot'), `${where}: bullets without a sound`);
      }
    }
    assert.ok(tells > 15, `${tells} moves`);
    for (const name of Object.values(SEEN)) assert.ok(count[name] > 0, `the test never saw a ${name}`);
  });

  // What these runs came to before there were sounds. If the rules of the game are changed on
  // purpose, take the new numbers from the message of this test.
  const CAME_TO = ['65269.686', '89838.273', '85398.633', '69084.674', '109425.831', '68309.807'];
  test('sounds: listing them has changed nothing in the simulation or its random numbers', () => {
    const got = [0, 1, 2, 3, 4, 5].map((n) => {
      const s = duel(150 + n, 1 + n, ids().filter((_, i) => i % 6 === n));
      const press = player(n);
      for (let i = 0; i < 600; i++) {
        if (s.player.hp < 3) s.player.hp = 6;
        const { action, ...keys } = press(s);
        D.step(s, keys, DT);
      }
      const list = [s.random(), s.player.x, s.player.y, s.player.hp, s.enemies.length, s.nextId, s.bullets.length, s.enemyBullets.length,
        ...s.enemies.flatMap((e) => [e.x, e.y, e.hp])];
      return list.reduce((sum, v, i) => sum + v * (1 + (i % 7)), 0).toFixed(3);
    });
    assert.same(got, CAME_TO, 'sums over six fights');
  });
})();
