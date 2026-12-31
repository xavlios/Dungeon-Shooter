// The best runs: what a run is worth, the board that keeps them, the menu that lists them and
// what the death screen says. Pages are read as in menu.test.js, so where things stand is free.
(function () {
  'use strict';
  const { test, assert, D, rng, input, arena, miniMap, go, goSafe, openPage, sharedPage, fakeStorage, SAVE_KEY } = Harness;
  const KEY = 'dungeon-shooter.best';
  const GOLD = '#ffd768';
  const DT = 1 / 60;
  const run = (floor, kills, time) => ({ floor, kills, time });
  const flat = (runs) => runs.map((r) => [r.floor, r.kills, r.time]);
  const assertRuns = (actual, expected, where) => assert.same(flat(actual), flat(expected), where);
  const textOf = (runs) => JSON.stringify({ version: 1, runs });

  // ---- kills ----
  const den = () => arena(24, 14, 4, 6);
  const foe = (s, props, type = 'slime', dx = 60) => Object.assign(D.spawnEnemy(s, type, s.player.x + dx, s.player.y), props);

  test('best: a kill counts whatever it comes from: a bullet, an explosion, fire, poison; a king too', () => {
    const cases = {
      bullet: [1, (s) => { foe(s, { hp: 1 }); }, 1],
      explosion: [2, (s) => { s.upgrades = ['boom']; foe(s, { hp: 0.3 }); foe(s, { hp: 0.3 }, 'slime', 72); }, 1],
      fire: [1, (s) => { foe(s, { hp: 0.3, burn: 2 }, 'slime', 200); }, 0],
      poison: [1, (s) => { foe(s, { hp: 0.05, poison: 4, poisonStacks: 1 }, 'slime', 200); }, 0],
      king: [1, (s) => { foe(s, { hp: 0.5 }, 'boss'); }, 1],
    };
    for (const [name, [kills, prepare, shots]] of Object.entries(cases)) {
      const s = den();
      prepare(s);
      s.player.hurt = 1;
      D.step(s, input(s, { shots }), DT);
      goSafe(s, 1);
      assert.eq(s.enemies.length, 0, `${name}: enemies left`);
      assert.eq(s.kills, kills, `${name}: kills`);
    }
  });

  test('best: one enemy is one kill, though bullets, fire and poison all end it in the same step', () => {
    for (const upgrades of [[], ['fire', 'poison', 'chain', 'boom', 'pierce']]) {
      for (const bullets of [0, 1, 3]) {
        const s = den();
        s.upgrades = upgrades;
        const e = foe(s, { hp: 0.01, burn: 1, burnClock: 0.499, poison: 1, poisonClock: 0.499, poisonStacks: 5 });
        s.bullets = Array.from({ length: bullets }, () => ({ x: e.x - 3, y: e.y, vx: 260, vy: 0, life: 1 }));
        D.step(s, input(s), DT);
        assert.eq(s.enemies.length, 0, 'enemies left after the step');
        D.damageEnemy(s, e, 5);
        goSafe(s, 1);
        assert.eq(s.kills, 1, `kills with ${bullets} bullets and ${upgrades.length} upgrades`);
      }
    }
    const s = den();
    const e = foe(s, { hp: 3 });
    for (const amount of [1, 0, -5, NaN]) D.damageEnemy(s, e, amount);
    assert.eq(s.kills, 0, 'kills after a wound');
  });

  test('best: summoned enemies never count: shot, burned, gone with their king, or shut out', () => {
    const s = den();
    const king = foe(s, {}, 'boss', 200);
    const minions = [0, 1, 2, 3].map((i) => foe(s, { summoned: true }, 'bat', 100 + i * 20));
    D.damageEnemy(s, minions[0], 1e9);
    Object.assign(minions[1], { hp: 0.01, burn: 1, burnClock: 0.499 });
    s.player.hurt = 1;
    D.step(s, input(s), DT);
    assert.eq(s.enemies.length, 3, 'the king and two minions');
    assert.eq(s.kills, 0, 'kills after two minions');
    D.damageEnemy(s, king, 1e9);
    assert.eq(s.enemies.length, 0, 'enemies after the king');
    assert.eq(s.kills, 1, 'kills after the king: he alone');

    const q = D.createRun({ seed: 3, map: miniMap() });
    q.enemies = q.enemies.filter((e) => e.type === 'boss');
    D.spawnEnemy(q, 'bat', 250, 40, { summoned: true });
    for (const d of q.doors) d.open = true;
    Object.assign(q.player, { x: 440, y: 40, hurt: 1 });
    D.step(q, input(q), DT);
    assert.same([q.doors[0].sealed, q.enemies.length], [true, 1], 'sealed, and only the king left');
    assert.eq(q.kills, 0, 'kills after one was shut out');
  });

  test('best: through a whole fight the kills are the enemies that fell, minions left out', () => {
    const s = arena(30, 18, 4, 8);
    s.upgrades = D.UPGRADES.map((u) => u.id).filter((id) => id !== 'big');
    const king = D.spawnEnemy(s, 'boss', 360, 140, { king: 'caller', awake: true });
    Object.assign(king, { hp: 1e6, maxHp: 1e6 });
    const r = rng(4);
    for (let i = 0; i < 12; i++) D.spawnEnemy(s, ['slime', 'bat', 'skeleton'][i % 3], 200 + r() * 200, 40 + r() * 200, { awake: true });
    let [fallen, minions] = [0, 0];
    let before = s.enemies;
    for (let i = 0; i < 480; i++) {
      s.player.hurt = 1;
      const at = s.enemies.find((e) => e !== king) || king;
      D.step(s, input(s, { aimX: at.x, aimY: at.y, shots: i % 12 ? 0 : 1 }), DT);
      const gone = before.filter((e) => !s.enemies.includes(e));
      minions += gone.filter((e) => e.summoned).length;
      fallen += gone.filter((e) => !e.summoned).length;
      before = s.enemies;
    }
    assert.ok(fallen >= 8 && minions > 0, `the test saw only ${fallen} enemies and ${minions} minions fall`);
    assert.eq(s.kills, fallen, 'kills');
    D.damageEnemy(s, king, 1e9);
    assert.eq(s.kills, fallen + 1, 'kills with the king');
  });

  // ---- the run ----
  test('best: kills and the start of the run go down the stairs, and begin anew after a death', () => {
    const s = D.createRun({ seed: 7, map: miniMap() });
    assert.same([s.kills, s.began], [0, 0], 'kills and began of a new run');
    go(s, 0.5);
    s.enemies = [];
    s.kills = 5;
    s.stairs = { x: s.player.x, y: s.player.y };
    D.step(s, input(s, { action: true }), DT);
    assert.same([s.floor, s.kills, s.began], [2, 5, 0], 'floor, kills and began down the stairs');
    s.enemies = [];
    s.player.hurt = 0;
    D.damagePlayer(s, 99);
    go(s, 1);
    assert.same([s.mode, s.kills, s.began], ['dead', 5, 0], 'mode, kills and began while dead');
    D.step(s, input(s, { action: true }), DT);
    const { time } = s;
    assert.ok(time > 1.5, 'the time goes on over a restart');
    assert.same([s.mode, s.floor, s.kills, s.began], ['play', 1, 0, time], 'mode, floor, kills and began after the restart');
    s.enemies = [];
    go(s, 1);
    assert.near(D.runOf(s).time, 1, 0.001, 'the time of the second run');
    D.newRun(s, 8);
    assert.same([s.kills, s.began, s.time], [0, 0, 0], 'kills, began and time of a new game');
  });

  test('best: runOf tells floor, kills and seconds since the start, never below 0', () => {
    const s = D.createRun({ seed: 7, map: miniMap() });
    Object.assign(s, { floor: 3, kills: 4, time: 100, began: 40.5 });
    const before = JSON.stringify(s);
    assertRuns([D.runOf(s)], [run(3, 4, 59.5)], 'run');
    assert.same(Object.keys(D.runOf(s)).sort(), ['floor', 'kills', 'time'], 'fields');
    assert.eq(JSON.stringify(s), before, 'state');
    s.began = 101;
    assert.eq(D.runOf(s).time, 0, 'time of a run from the future');
  });

  // ---- saves ----
  // The object in the save that has this field.
  function holderOf(data, key) {
    if (!data || typeof data !== 'object') return null;
    if (Object.hasOwn(data, key)) return data;
    return Object.values(data).map((v) => holderOf(v, key)).find(Boolean) || null;
  }
  // Without the two fields: what the version before this one wrote.
  function asBefore(data) {
    for (const key of ['kills', 'began']) {
      const holder = holderOf(data, key);
      assert.ok(holder, `'${key}' is not in the save`);
      delete holder[key];
    }
    return data;
  }
  function savedRun() {
    const s = D.createRun({ seed: 5, floor: 2 });
    Object.assign(s, { kills: 12, time: 90, began: 30 });
    return s;
  }
  const saveOf = (s) => JSON.parse(JSON.stringify(D.snapshot(s)));

  test('best: a save keeps kills and began, and one from before they existed still loads', () => {
    const data = saveOf(savedRun());
    assert.eq(data.version, 1, 'version');
    const into = D.createState(D.createMap());
    assert.eq(D.restore(into, data), true, 'restore');
    assert.same([into.kills, into.began, into.time], [12, 30, 90], 'kills, began and time');
    assert.eq(D.restore(into, asBefore(data)), true, 'restore of a save of the live version');
    assert.same([into.kills, into.began, into.time, into.floor], [0, 0, 90, 2], 'kills, began, time and floor from it');
    assertRuns([D.runOf(into)], [run(2, 0, 90)], 'what that run is worth');
  });

  test('best: a save with bad kills or a bad began is refused, and changes nothing', () => {
    const into = savedRun();
    const before = JSON.stringify(D.snapshot(into));
    const cases = {
      kills: [[0, 1e9], [-1, 0.5, 1e9 + 1, NaN, Infinity, '3', null, true, [], {}]],
      began: [[0, 45.5, 90], [-1, 90.5, 1e9, NaN, Infinity, '0', null, false, [], {}]],
    };
    for (const [key, [good, bad]] of Object.entries(cases)) {
      const data = saveOf(savedRun());
      const holder = holderOf(data, key);
      assert.ok(holder, `'${key}' is not in the save`);
      for (const v of bad) {
        holder[key] = v;
        assert.eq(D.restore(into, data), false, `restore with ${key} ${JSON.stringify(v)} (${String(v)})`);
        assert.eq(JSON.stringify(D.snapshot(into)), before, `the state after ${key} ${String(v)}`);
      }
      for (const v of good) {
        holder[key] = v;
        const other = D.createState(D.createMap());
        assert.same([D.restore(other, data), other[key]], [true, v], `restore with ${key} ${v}`);
      }
    }
  });

  // ---- order and time ----
  test('best: a higher floor is better, then more kills, then less time', () => {
    const order = [run(10, 0, 900), run(9, 100, 500), run(9, 20, 10), run(9, 20, 10.5), run(9, 3, 1), run(1, 200, 5), run(1, 0, 0)];
    order.forEach((a, i) => order.forEach((b, j) => {
      const got = D.compareRuns({ ...a }, { ...b });
      assert.ok(i === j ? got === 0 : Math.sign(got) === Math.sign(i - j), `${JSON.stringify(a)} and ${JSON.stringify(b)}: ${got}`);
    }));
  });

  test('best: clockText gives minutes and seconds, and hours when there are any, rounded down', () => {
    const cases = [[0, '0:00'], [5, '0:05'], [5.99, '0:05'], [59.999, '0:59'], [60, '1:00'], [754, '12:34'], [3599.9, '59:59'],
      [3600, '1:00:00'], [3723, '1:02:03'], [36610, '10:10:10'], [1e9, '277777:46:40']];
    for (const [seconds, text] of cases) assert.eq(D.clockText(seconds), text, `${seconds} s`);
  });

  // ---- the board ----
  const SIX = [run(9, 40, 550), run(7, 50, 400), run(7, 30, 300), run(7, 30, 301), run(2, 0, 20), run(1, 1, 5)];

  test('best: the board keeps the five best, best first, and tells the place of each', () => {
    const storage = fakeStorage();
    const board = D.createBoard(storage);
    assert.same(board.list(), [], 'the list at first');
    for (const [i, place] of [[4, 1], [2, 1], [5, 3], [0, 1], [3, 3], [1, 2]]) {
      assert.eq(board.add(SIX[i]), place, `place of ${JSON.stringify(SIX[i])}`);
    }
    assertRuns(board.list(), SIX.slice(0, 5), 'the list');
    assert.eq(board.add(SIX[5]), null, 'the place of a sixth');
    assertRuns(board.list(), SIX.slice(0, 5), 'the list after a sixth');
    assert.same([...storage.items.keys()], [KEY], 'keys in the storage');
    const data = JSON.parse(storage.getItem(KEY));
    assert.eq(data.version, 1, 'version');
    assertRuns(data.runs, SIX.slice(0, 5), 'the runs in the storage');
    for (const r of data.runs) assert.same(Object.keys(r).sort(), ['floor', 'kills', 'time'], 'fields in the storage');
    assertRuns(D.createBoard(storage).list(), SIX.slice(0, 5), 'the next visit');
  });

  test('best: a run equal to an older one goes below it, and off a board full of its equals', () => {
    const board = D.createBoard(fakeStorage());
    board.add(run(3, 3, 3));
    board.add(run(2, 2, 2));
    assert.same([2, 3, 4, 5, null].map(() => board.add(run(3, 3, 3))), [2, 3, 4, 5, null], 'places of equal runs');
    assertRuns(board.list(), Array(5).fill(run(3, 3, 3)), 'the list');
  });

  test('best: a run without a kill on floor 1 is not kept, nor one that cannot be', () => {
    const storage = fakeStorage();
    const board = D.createBoard(storage);
    const good = run(3, 3, 3);
    const bad = [run(1, 0, 60), undefined, null, 7, 'run', [], {}];
    for (const v of [NaN, Infinity, -1, '3', null, undefined, [3]]) for (const key of ['floor', 'kills', 'time']) bad.push({ ...good, [key]: v });
    bad.push(run(0, 3, 3), run(1.5, 3, 3), run(1e6 + 1, 3, 3), run(3, 0.5, 3), run(3, 1e9 + 1, 3), run(3, 3, 1e9 + 1));
    for (const r of bad) assert.eq(board.add(r), null, `add of ${JSON.stringify(r)}`);
    assert.same(board.list(), [], 'the list');
    assert.same([run(2, 0, 9), run(1, 1, 0), run(1e6, 1e9, 1e9)].map((r) => board.add(r)), [1, 2, 1], 'places of the least and the most');
    assertRuns(board.list(), [run(1e6, 1e9, 1e9), run(2, 0, 9), run(1, 1, 0)], 'the list of those');
  });

  test('best: whatever the storage holds, good entries are read and the rest is left out', () => {
    const storage = fakeStorage();
    const board = D.createBoard(storage);
    const junk = ['', '{', 'null', '[]', '7', '"x"', '{}', '{"version":1}', '{"version":1,"runs":null}', '{"version":1,"runs":{"length":3}}',
      '{"version":1,"runs":"abc"}', '{"version":1,"runs":[null,7,"x",[],{}]}', '['.repeat(1e5)];
    for (const text of junk) {
      storage.items.set(KEY, text);
      assert.same(board.list(), [], `the list from ${text.slice(0, 40)}`);
      assert.eq(board.add(run(2, 2, 2)), 1, `add over ${text.slice(0, 40)}`);
      assertRuns(D.createBoard(storage).list(), [run(2, 2, 2)], `what is kept over ${text.slice(0, 40)}`);
    }
    // Out of order, too many, and spoiled in between.
    const spoiled = [null, 3, run(0, 1, 1), run(99.5, 1, 1), run(1e6 + 1, 1, 1), run('99', 1, 1), run(99, -1, 1), run(99, 1e9 + 1, 1), run(99, 1, -1),
      run(99, 1, null), { floor: 99, kills: 5 }];
    const mixed = [SIX[3], ...spoiled.slice(0, 5), SIX[5], SIX[0], ...spoiled.slice(5), SIX[4], { ...SIX[2], extra: { a: 1 } }, SIX[1]];
    storage.items.set(KEY, textOf(mixed).replace('"extra"', '"__proto__":{"polluted":1},"extra"').replace('"time":null', '"time":1e999'));
    assertRuns(board.list(), SIX.slice(0, 5), 'the good ones, sorted and cut');
    assert.eq(board.add(run(8, 1, 1)), 2, 'a place among them');
    assertRuns(D.createBoard(storage).list(), [SIX[0], run(8, 1, 1), ...SIX.slice(1, 4)], 'afterwards');
    assert.eq({}.polluted, undefined, 'Object.prototype');
  });

  test('best: an endless list is read in good time and not written back', () => {
    const storage = fakeStorage();
    const runs = Array.from({ length: 2e5 }, (_, i) => run(1 + ((i * 7919) % 200000), i, i));
    storage.items.set(KEY, textOf(runs));
    const board = D.createBoard(storage);
    const began = performance.now();
    assert.same(board.list().map((r) => r.floor), [200000, 199999, 199998, 199997, 199996], 'floors');
    assert.eq(board.add(run(1e6, 1, 1)), 1, 'place');
    assert.ok(performance.now() - began < 1500, `took ${Math.round(performance.now() - began)} ms`);
    assert.eq(JSON.parse(storage.getItem(KEY)).runs.length, 5, 'runs written');
  });

  test('best: two tabs share one board', () => {
    const storage = fakeStorage();
    const [a, b] = [D.createBoard(storage), D.createBoard(storage)];
    const places = [a.add(run(4, 1, 1)), b.add(run(6, 1, 1)), a.add(run(5, 1, 1)), b.add(run(3, 1, 1))];
    assert.same(places, [1, 1, 2, 4], 'places');
    for (const board of [a, b, a]) assertRuns(board.list(), [6, 5, 4, 3].map((f) => run(f, 1, 1)), 'the list');
  });

  test('best: without a storage that works the board goes on in memory, and nothing throws', () => {
    const blocked = fakeStorage();
    Object.assign(blocked.fail, { set: true, get: true, remove: true });
    const odd = { getItem: () => ({ runs: 1 }), setItem() { throw new Error('no'); } };
    const full = fakeStorage();
    full.fail.set = true;
    for (const [name, storage] of Object.entries({ null: null, undefined, empty: {}, blocked, odd, full })) {
      const board = D.createBoard(storage);
      assert.same(board.list(), [], `${name}: the list at first`);
      assert.same(SIX.map((r) => board.add(r)), [1, 2, 3, 4, 5, null], `${name}: places`);
      assertRuns(board.list(), SIX.slice(0, 5), `${name}: the list`);
    }
  });

  test('best: runs from while the storage was full are merged once it takes them, none twice', () => {
    const storage = fakeStorage();
    const [a, other] = [D.createBoard(storage), D.createBoard(storage)];
    a.add(run(5, 5, 5));
    const text = storage.getItem(KEY);
    storage.fail.set = true;
    // Two runs that are alike are still two.
    assert.same([a.add(run(6, 6, 6)), a.add(run(4, 4, 4)), a.add(run(4, 4, 4))], [1, 3, 4], 'places while it is full');
    assertRuns(a.list(), [run(6, 6, 6), run(5, 5, 5), run(4, 4, 4), run(4, 4, 4)], 'the list while it is full');
    assert.eq(storage.getItem(KEY), text, 'the storage while it is full');
    storage.fail.set = false;
    other.add(run(7, 7, 7));
    const merged = [run(7, 7, 7), run(6, 6, 6), run(5, 5, 5), run(4, 4, 4), run(4, 4, 4)];
    assertRuns(a.list(), merged, 'the list with one from another tab');
    assert.eq(a.add(run(3, 3, 3)), null, 'the place of a sixth');
    assert.eq(a.add(run(4, 5, 4)), 4, 'the next place');
    const after = [...merged.slice(0, 3), run(4, 5, 4), run(4, 4, 4)];
    for (const board of [a, other, D.createBoard(storage)]) assertRuns(board.list(), after, 'the list everywhere');
    a.add(run(8, 8, 8));
    for (const board of [a, D.createBoard(storage)]) assertRuns(board.list(), [run(8, 8, 8), ...after.slice(0, 4)], 'one more');
  });

  test('best: lists are copies, and a run that was added is not held on to', () => {
    for (const storage of [fakeStorage(), null]) {
      const board = D.createBoard(storage);
      const mine = run(5, 5, 5);
      board.add(mine);
      board.add(run(4, 4, 4));
      mine.floor = 1;
      const list = board.list();
      list[0].floor = 99;
      list.pop();
      assertRuns(board.list(), [run(5, 5, 5), run(4, 4, 4)], `the list, storage ${storage ? 'there' : 'missing'}`);
    }
  });

  // ---- on the page ----
  const SIZES = [[400, 240], [426, 250], [500, 900], [854, 480], [1300, 500]]; // as in menu.test.js
  const WIDE = [1278, 720]; // 426x240: room for all the words
  const MAX = [0, 1, 2, 3, 4].map((i) => run(1e6 - i, 1e9 - i, 1e9 - i));

  // Leaves the shared page as other tests know it, whatever happens here.
  const pageTest = (name, fn) => test(name, async () => {
    const page = await sharedPage();
    try {
      await fn(page);
    } finally {
      page.reset();
      if (page.running.menu.screen === 'best') page.tap('Escape');
    }
  });
  const resize = (page, [width, height]) => {
    Object.assign(page, { width, height });
    page.frames(2);
  };
  const fill = (page, runs) => page.storage.items.set(KEY, textOf(runs));
  const kept = (page) => D.createBoard(page.storage).list();
  const assertShows = (page, words, where) => assert.ok(page.shows(words), `${where}: no '${words}' on the screen, which says: ${page.screen()}`);
  const inGold = (page, words) => page.texts().some((t) => t.text.includes(words) && t.colour.toLowerCase() === GOLD);
  // A number by itself, not a part of a longer one.
  const assertNumber = (page, n, where) => assert.ok(new RegExp(`(^|[^0-9:])${n}([^0-9:]|$)`).test(page.screen()), `${where}: no ${n} on the screen, which says: ${page.screen()}`);
  // Without dashes: a line that is broken in two may lose one.
  const noDashes = (text) => text.replace(/-/g, ' ').replace(/ +/g, ' ');
  const assertSays = (page, words, where) => assert.ok(noDashes(page.screen()).includes(noDashes(words)), `${where}: no '${words}' on the screen, which says: ${page.screen()}`);

  function boxes(page) {
    const out = [];
    for (const t of page.texts()) {
      if (!t.text.trim() || t.text === 'DUNGEON' || t.text === 'SHOOTER') continue; // behind the panel
      const box = { text: t.text, x: t.x, y: t.y, r: t.x + D.textWidth(t.text) * t.scale, b: t.y + 5 * t.scale };
      // Drawn several times over, as for an outline.
      if (!out.some((o) => o.text === box.text && Math.abs(o.x - box.x) <= 2 && Math.abs(o.y - box.y) <= 2)) out.push(box);
    }
    return out;
  }
  // Every word is in the view, and none lies on another.
  function assertReadable(page, where) {
    const { w, h } = page.view();
    const all = boxes(page);
    all.forEach((a, i) => {
      assert.ok(a.x >= 0 && a.y >= 0 && a.r <= w && a.b <= h, `${where}: '${a.text}' at ${a.x},${a.y} leaves the view of ${w}x${h}`);
      for (const b of all.slice(i + 1)) {
        assert.ok(a.r <= b.x || b.r <= a.x || a.b <= b.y || b.b <= a.y, `${where}, ${w}x${h}: '${a.text}' and '${b.text}' lie on each other`);
      }
    });
  }
  // The lines on the screen from top to bottom, each read from left to right.
  function lines(page) {
    const rows = [];
    for (const box of boxes(page).sort((a, b) => a.y + a.b - b.y - b.b)) {
      const middle = (box.y + box.b) / 2;
      const row = rows[rows.length - 1];
      if (row && middle - row.middle <= 4) row.all.push(box);
      else rows.push({ middle, all: [box] });
    }
    return rows.map((row) => row.all.sort((a, b) => a.x - b.x).map((b) => b.text.trim()).join(' '));
  }

  // ---- menu ----
  function openBoard(page, runs) {
    fill(page, runs);
    page.toMainMenu();
    page.choose('BEST RUNS');
    assert.eq(page.running.menu.screen, 'best', 'the screen after BEST RUNS');
  }

  pageTest('best: the main menu has BEST RUNS below NEW GAME, the pause menu has not', (page) => {
    page.pause();
    assert.ok(!page.shows('BEST RUNS'), 'BEST RUNS in the pause menu');
    page.running.store.clear();
    page.toMainMenu();
    const { menu } = page.running;
    assert.same(menu.items(), ['load', 'new', 'best', 'music', 'effects'], 'items');
    assert.eq(menu.enabled('best'), true, 'enabled without a save');
    page.hover('NEW GAME');
    page.tap('ArrowDown');
    assert.eq(menu.choice, 'best', 'down from NEW GAME');
    for (const size of SIZES) {
      resize(page, size);
      const ys = ['LOAD GAME', 'NEW GAME', 'BEST RUNS', 'MUSIC', 'SOUNDS'].map((label) => page.at(label).y);
      assert.ok(ys.every((y, i) => i === 0 || y > ys[i - 1]), `the order from top to bottom at ${size}: ${ys}`);
      assertReadable(page, 'main menu');
    }
  });

  pageTest('best: the board shows place, floor, kills and time of each run, the first in gold', (page) => {
    resize(page, WIDE);
    openBoard(page, [run(40, 370, 754.9), run(22, 1, 65), run(17, 0, 3723)]);
    assert.eq(page.sound.last('music'), 'menu', 'music');
    for (const words of ['BEST RUNS', 'BACK']) assertShows(page, words, 'the board');
    assert.ok(!page.shows('NO RUNS YET') && !page.shows('NEW GAME'), `more than the board: ${page.screen()}`);
    const rows = lines(page);
    for (const wanted of [/^1\W+FLOOR 40\W+370 KILLS\W+12:34$/, /^2\W+FLOOR 22\W+1 KILL\W+1:05$/, /^3\W+FLOOR 17\W+0 KILLS\W+1:02:03$/]) {
      assert.ok(rows.some((row) => wanted.test(row)), `no line like ${wanted} in: ${rows.join(' / ')}`);
    }
    assert.ok(inGold(page, 'FLOOR 40'), 'the first is not in gold');
    assert.ok(!inGold(page, 'FLOOR 22') && !inGold(page, 'FLOOR 17'), 'another is in gold');
  });

  pageTest('best: Esc, Enter, Space and a click on BACK lead back to BEST RUNS; run and save are left alone', (page) => {
    const s = page.calm();
    const { menu, store } = page.running;
    store.save(s);
    page.frames(5); // progress
    page.toMainMenu();
    const look = () => JSON.stringify([D.snapshot(s), page.storage.getItem(SAVE_KEY), flat(kept(page))]);
    fill(page, SIX.slice(0, 2));
    const before = look();
    const ways = { Escape: () => page.tap('Escape'), Enter: () => page.tap('Enter'), Space: () => page.tap('Space'), BACK: () => page.choose('BACK') };
    for (const [name, back] of Object.entries(ways)) {
      page.hover('BEST RUNS');
      page.tap(name === 'Space' ? 'Space' : 'Enter');
      assert.eq(menu.screen, 'best', `opened by a key, before ${name}`);
      assert.ok(!page.inQuestion(), 'a question');
      page.tap('KeyP');
      page.tap('ArrowDown');
      page.tap('ArrowLeft');
      assert.eq(menu.screen, 'best', 'after P and arrows');
      back();
      assert.same([menu.screen, menu.choice], ['main', 'best'], `after ${name}`);
      assertShows(page, 'NEW GAME', `after ${name}`);
    }
    assert.eq(look(), before, 'the run, the save and the board');
  });

  pageTest('best: without runs it says NO RUNS YET, and a run of another tab appears by itself', (page) => {
    openBoard(page, []);
    for (const size of SIZES) {
      resize(page, size);
      for (const words of ['BEST RUNS', 'NO RUNS YET', 'BACK']) assertShows(page, words, `empty at ${size}`);
      assertReadable(page, 'the empty board');
    }
    resize(page, WIDE);
    D.createBoard(page.storage).add(run(6, 70, 80));
    page.send('storage', {});
    page.frame();
    assert.ok(!page.shows('NO RUNS YET'), 'still no runs');
    for (const words of ['FLOOR 6', '70 KILLS', '1:20', 'BACK']) assertShows(page, words, 'after the other tab');
    page.tap('Escape');
    // Nor does it show an old list when it opens.
    D.createBoard(page.storage).add(run(8, 90, 100));
    page.choose('BEST RUNS');
    assertShows(page, 'FLOOR 8', 'opened again');
  });

  pageTest('best: the longest entries can be read at every size, and BACK can be clicked there', (page) => {
    openBoard(page, MAX);
    for (const size of SIZES) {
      resize(page, size);
      const where = `the longest at ${size}`;
      for (const r of MAX) for (const n of [r.floor, r.kills, D.clockText(r.time)]) assertNumber(page, n, where);
      for (const words of ['BEST RUNS', 'BACK']) assertShows(page, words, where);
      assertReadable(page, where);
      page.choose('BACK');
      assert.eq(page.running.menu.screen, 'main', `${where}: after BACK`);
      page.choose('BEST RUNS');
    }
  });

  pageTest('best: a double click on BEST RUNS does not shut the board at once', (page) => {
    page.toMainMenu();
    const { menu } = page.running;
    for (const runs of [[], SIX.slice(0, 1), MAX]) {
      fill(page, runs);
      for (const size of SIZES) {
        menu.open('main');
        resize(page, size);
        const label = page.at('BEST RUNS');
        const { w } = page.view();
        let opened = 0;
        for (const x of [label.x, w / 2, w * 0.75]) {
          for (let y = label.y - 9; y <= label.y + 9; y++) {
            menu.open('main');
            page.mouse('move', x, y);
            if (menu.choice !== 'best') continue; // another item, or beside them
            page.mouse('down', x, y);
            page.mouse('up', x, y);
            assert.eq(menu.screen, 'best', `${size}: the first click`);
            opened++;
            page.mouse('down', x, y);
            page.mouse('up', x, y);
            assert.eq(menu.screen, 'best', `${size}, ${runs.length} runs: a second click at ${x},${y}`);
          }
        }
        assert.ok(opened >= 5, `${size}: BEST RUNS was hit only ${opened} times`);
      }
    }
    menu.open('main');
    page.frame();
  });

  // ---- death ----
  const slay = (s, n) => { for (let i = 0; i < n; i++) D.damageEnemy(s, D.spawnEnemy(s, 'slime', s.player.x, s.player.y), 1e9); };
  // Dies in the next frame, of a bullet.
  function die(page) {
    const s = page.running.state;
    Object.assign(s.player, { hp: 1, hurt: 0 });
    s.enemyBullets = [{ x: s.player.x, y: s.player.y, vx: 1, vy: 0, life: 1 }];
    page.frame();
    assert.eq(s.mode, 'dead', 'mode');
  }
  // Ends a run worth this, on a board with these.
  function end(page, { floor, kills, time }, runs) {
    const s = page.calm();
    fill(page, runs);
    Object.assign(s, { floor, kills, time: time + 100.3, began: 100 });
    die(page);
    return s;
  }

  pageTest('best: the death screen tells what the run was worth, once SPACE - TRY AGAIN shows, and it stays so', (page) => {
    resize(page, WIDE);
    const s = end(page, run(3, 24, 332), [run(2, 90, 10)]);
    const LINE = 'FLOOR 3 - 24 KILLS - 5:32';
    const list = flat(kept(page));
    assert.same([list.length, ...list[0].slice(0, 2)], [2, 3, 24], 'on the board in the frame of the death');
    assert.near(list[0][2], 332.3, 0.1, 'its time');
    let waited = 0;
    for (let i = 0; i < 90; i++) {
      const ready = page.shows('TRY AGAIN');
      if (!ready) waited++;
      assert.same([page.shows('NEW BEST!'), page.shows('24 KILLS')], [ready, ready], `frame ${i}, TRY AGAIN ${ready ? 'shows' : 'does not show'}: message and run`);
      page.frame();
    }
    assert.between(waited, 20, 80, 'frames before it shows');
    assertShows(page, LINE, 'the run');
    assert.ok(inGold(page, 'NEW BEST!'), 'NEW BEST! is not in gold');
    slay(s, 2); // a bullet that was still flying
    page.frames(40, 50);
    assertShows(page, LINE, 'two seconds later');
    assert.same(flat(kept(page)), list, 'the board two seconds later');
  });

  pageTest('best: a worse run gets its number, or the best to compare with, or nothing', (page) => {
    resize(page, WIDE);
    const cases = [
      [run(3, 24, 332), SIX.slice(0, 2), 'NUMBER 3 OF YOUR BEST'],
      [run(3, 24, 332), [9, 8, 7, 6, 3].map((f) => run(f, 40, 550)), 'BEST: FLOOR 9 - 40 KILLS - 9:10'],
      [run(1, 0, 4), [run(5, 40, 550)], 'BEST: FLOOR 5 - 40 KILLS - 9:10'],
      [run(1, 0, 4), [], null],
    ];
    const ALL = ['NEW BEST!', 'OF YOUR BEST', 'BEST:'];
    for (const [mine, runs, message] of cases) {
      end(page, mine, runs);
      page.frames(25, 50);
      const where = `${JSON.stringify(mine)} after ${runs.length}`;
      assertShows(page, `FLOOR ${mine.floor} - ${mine.kills} KILLS - ${D.clockText(mine.time)}`, where);
      if (message) assertShows(page, message, where);
      for (const other of ALL) assert.eq(page.shows(other), !!message && message.includes(other), `${where}: '${other}' on the screen`);
      if (message !== 'NUMBER 3 OF YOUR BEST') assertRuns(kept(page), runs, `${where}: the board`);
    }
  });

  pageTest('best: the death screen fits every size with the longest numbers, below what stood there', (page) => {
    const long = run(1e6 - 9, 1e9 - 9, 999990000);
    const cases = [
      [[], ['NEW BEST!']],
      [MAX.slice(0, 4), ['NUMBER 5 OF YOUR BEST']],
      [MAX, ['BEST:', MAX[0].floor, MAX[0].kills, D.clockText(MAX[0].time)]],
    ];
    for (const [runs, message] of cases) {
      const s = end(page, long, runs);
      s.upgrades = D.UPGRADES.map((u) => u.id);
      page.frames(25, 50);
      for (const size of SIZES) {
        resize(page, size);
        const where = `death, ${message[0]}, at ${size}`;
        for (const words of ['YOU DIED', 'SPACE - TRY AGAIN', 'ESC - MAIN MENU', ...message]) assertSays(page, String(words), where);
        for (const n of [long.floor, long.kills, D.clockText(long.time)]) assertNumber(page, n, where);
        assertReadable(page, where);
        const under = page.at('ESC - MAIN MENU').y;
        for (const words of [String(long.kills), message[0].split(' ')[0]]) {
          assert.ok(page.at(words).y > under, `${where}: '${words}' is not below ESC - MAIN MENU`);
        }
      }
      page.reset();
    }
  });

  test('best: without a run to tell of the death screen is as before, and no view is too small', () => {
    const hud = D.createHud(D.bakeSprites());
    const s = D.createState(miniMap());
    Object.assign(s, { mode: 'dead', floor: 3 });
    s.player.hp = 0;
    const paint = (w, h, deadTime, ...ended) => {
      const canvas = document.createElement('canvas');
      Object.assign(canvas, { width: w, height: h });
      s.deadTime = deadTime;
      const before = JSON.stringify([s, ended]);
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      hud.draw(ctx, s, w, h, ...ended);
      assert.eq(JSON.stringify([s, ended]), before, 'state and run');
      return ctx.getImageData(0, 0, w, h).data.join();
    };
    const ended = { run: run(3, 24, 332), place: null, best: run(5, 40, 550) };
    assert.ok(paint(426, 240, 2, ended) !== paint(426, 240, 2), 'the run does not show');
    assert.eq(paint(426, 240, 0.3, ended), paint(426, 240, 0.3), 'before SPACE - TRY AGAIN shows');
    assert.eq(paint(426, 240, 2, null), paint(426, 240, 2), 'null for the run');
    for (const [w, h] of [[1, 1], [60, 30], [200, 120], [1200, 700]]) {
      for (const [place, best] of [[1, ended.run], [5, ended.best], [null, ended.best], [null, null]]) paint(w, h, 2, { ...ended, place, best });
    }
  });

  // ---- when it is written ----
  pageTest('best: dying, Space, dying again are two runs, each with its own kills and time', (page) => {
    resize(page, WIDE);
    page.newRun();
    const s = page.calm();
    fill(page, []);
    slay(s, 3);
    s.time += 200;
    const long = s.time - s.began;
    die(page);
    page.frames(60, 50); // once for a death, however long it lasts
    page.tap('Space');
    page.calm();
    slay(s, 1);
    page.frames(30);
    die(page);
    page.frames(25, 50);
    const runs = kept(page);
    assert.same(runs.map((r) => [r.floor, r.kills]), [[1, 3], [1, 1]], 'floor and kills of both');
    assert.near(runs[0].time, long, 0.1, 'time of the first');
    assert.between(runs[1].time, 0.5, 5, 'time of the second');
    assertShows(page, 'NUMBER 2 OF YOUR BEST', 'the second death');
    assertShows(page, 'FLOOR 1 - 1 KILL', 'the second death');
    assertRuns(page.running.board.list(), runs, 'DS.running.board');
  });

  pageTest('best: after loading, kills and time include what came before the save; one of the live version counts too', (page) => {
    for (const old of [false, true]) {
      page.newRun();
      const s = page.calm();
      fill(page, []);
      slay(s, 2);
      s.time += 60;
      assert.eq(page.running.store.save(s), true, 'save');
      const { time } = s;
      if (old) page.storage.items.set(SAVE_KEY, JSON.stringify(asBefore(JSON.parse(page.storage.getItem(SAVE_KEY)))));
      slay(s, 5); // lost by loading
      page.frames(5);
      page.toMainMenu();
      page.choose('LOAD GAME');
      page.settle();
      slay(s, 1);
      page.frames(30);
      die(page);
      const runs = kept(page);
      assert.same(runs.map((r) => [r.floor, r.kills]), [[1, old ? 1 : 3]], `floor and kills, ${old ? 'live' : 'new'} version`);
      assert.between(runs[0].time, time, time + 5, 'time');
    }
  });

  pageTest('best: saving, loading, leaving and new games write nothing and leave the board as it is', (page) => {
    const s = page.calm();
    Object.assign(s, { floor: 3, kills: 30 });
    fill(page, SIX.slice(0, 2));
    const text = page.storage.getItem(KEY);
    const same = (where) => assert.eq(page.storage.getItem(KEY), text, `the board after ${where}`);
    page.tap('Escape');
    page.choose('SAVE GAME');
    same('saving');
    page.choose('LOAD GAME');
    page.settle();
    page.frames(5);
    same('loading');
    page.tap('Escape');
    page.choose('MAIN MENU');
    page.choose('YES');
    same('leaving');
    page.choose('NEW GAME');
    page.choose('YES');
    page.settle();
    same('a new game');
    page.running.store.clear();
    same('clearing the save');
    page.calm();
    s.kills = 0;
    die(page); // on floor 1 without a kill
    assertRuns(kept(page), SIX.slice(0, 2), 'the board after a death that is worth nothing');
  });

  test('best: with the storage blocked the game goes on, and the board lasts for the visit', async () => {
    const page = await openPage({ storage: new DOMException('blocked', 'SecurityError'), width: WIDE[0], height: WIDE[1] });
    page.newRun();
    const s = page.calm();
    slay(s, 4);
    die(page);
    page.frames(25, 50);
    for (const words of ['4 KILLS', 'NEW BEST!']) assertShows(page, words, 'the death screen');
    page.tap('Escape');
    page.choose('BEST RUNS');
    for (const words of ['FLOOR 1', '4 KILLS']) assertShows(page, words, 'the board');
    page.tap('Escape');
    page.choose('NEW GAME');
    page.settle();
    assert.eq(s.mode, 'play', 'mode of a new game');
  });
})();
