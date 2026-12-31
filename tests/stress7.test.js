// QA stress tests for the best runs: every kill once, every death once, and a storage that misbehaves.
(function () {
  'use strict';
  const { test, assert, D, rng, input, arena, openPage, sharedPage, fakeStorage, SAVE_KEY } = Harness;
  const KEY = 'dungeon-shooter.best';
  const run = (floor, kills, time) => ({ floor, kills, time });
  const flat = (runs) => runs.map((r) => [r.floor, r.kills, r.time]);
  const textOf = (runs) => JSON.stringify({ version: 1, runs });
  const OLD = [run(9, 40, 550), run(7, 50, 400), run(5, 5, 50)];
  const pageTest = (name, fn) => test(name, async () => {
    const page = await sharedPage();
    try {
      await fn(page);
    } finally {
      page.reset();
      if (page.running.menu.screen === 'best') page.tap('Escape');
    }
  });

  const deadly = (p) => [{ x: p.x, y: p.y, vx: 1, vy: 0, life: 1 }];
  function doom(s) {
    Object.assign(s.player, { hp: 1, hurt: 0 });
    s.enemyBullets = deadly(s.player);
  }
  function die(page, ms) {
    const s = page.running.state;
    doom(s);
    page.frame(ms);
    assert.eq(s.mode, 'dead', 'mode');
    return s;
  }
  const kept = (page) => D.createBoard(page.storage).list();

  // ---- kills ----

  test('stress kills: crowds that burn, are poisoned, pierced and blown up together count one by one, minions never', () => {
    let [most, fallen, minions, kings] = [0, 0, 0, 0];
    for (let n = 0; n < 10; n++) {
      const r = rng(9100 + n);
      const s = arena(30, 18, 4, 8);
      s.upgrades = D.UPGRADES.map((u) => u.id).filter((id) => id !== 'big' && r() < 0.8);
      const king = D.spawnEnemy(s, 'boss', 300, 140, { king: D.KINGS[n % D.KINGS.length].id, awake: true });
      king.hp = 3;
      for (let i = 0; i < 24; i++) {
        D.spawnEnemy(s, ['slime', 'bat', 'skeleton'][i % 3], 260 + r() * 90, 100 + r() * 90, {
          awake: true, summoned: i % 4 === 0, hp: 0.2 + r() * 2, burn: r() * 2, burnClock: r() * 0.49, poison: r() * 4, poisonClock: r() * 0.49, poisonStacks: 1 + (i % 5),
        });
      }
      for (let i = 0; i < 150; i++) {
        const before = s.enemies.slice();
        const { kills } = s;
        s.player.hurt = 1;
        const at = before[0] || king;
        D.step(s, input(s, { aimX: at.x, aimY: at.y, shots: i % 8 ? 0 : 1 }), [1 / 60, 1 / 30, 0.1][n % 3]);
        const gone = before.filter((e) => !s.enemies.includes(e));
        const own = gone.filter((e) => !e.summoned).length;
        assert.eq(s.kills - kills, own, `seed ${n}, step ${i}: kills, ${gone.length} gone`);
        most = Math.max(most, own);
        fallen += own;
        minions += gone.length - own;
        if (gone.includes(king)) {
          kings++;
          assert.ok(!s.enemies.some((e) => e.summoned), `seed ${n}: minions outlive their king`);
        }
      }
    }
    assert.ok(most >= 2 && fallen > 100 && minions > 20 && kings >= 5, `too tame: ${most} at once, ${fallen}, ${minions} minions, ${kings} kings`);
  });

  test('stress kills: a king and his minions that burn to death in the same step are one kill, in any order', () => {
    for (const kingAt of [0, 2, 4]) {
      const s = arena(30, 18, 4, 8);
      for (let i = 0; i < 5; i++) {
        D.spawnEnemy(s, i === kingAt ? 'boss' : 'bat', 200 + i * 40, 140, { summoned: i !== kingAt, hp: 0.01, burn: 1, burnClock: 0.499, poison: 1, poisonClock: 0.499, poisonStacks: 3 });
      }
      s.player.hurt = 1;
      D.step(s, input(s), 1 / 60);
      assert.same([s.enemies.length, s.kills], [0, 1], `the king is number ${kingAt}: enemies and kills`);
    }
  });

  // ---- a storage that misbehaves ----

  test('stress board: random rubbish in the storage never throws, never shows, and never costs a good run', () => {
    const r = rng(9200);
    const pick = (list) => list[Math.floor(r() * list.length)];
    const ODD = ['-0', '-1', '1.5', '1e999', '-1e999', '1e-320', '"7"', '""', 'null', 'true', '[]', '[5]', '{}', '{"__proto__":{"floor":9}}', '1000000001', '9007199254740993'];
    for (let n = 0; n < 400; n++) {
      const good = Array.from({ length: Math.floor(r() * 7) }, () => run(1 + Math.floor(r() * 6), 1 + Math.floor(r() * 9), Math.floor(r() * 99) / 4));
      const parts = good.map((g) => JSON.stringify(g));
      for (let i = 0; i < 4; i++) {
        const value = { floor: '3', kills: '3', time: '3' };
        value[pick(['floor', 'kills', 'time'])] = pick(ODD.filter((v) => v !== '-0' && v !== '1.5' && v !== '1e-320'));
        const { floor, kills, time } = value;
        const bad = pick([`{"floor":${floor},"kills":${kills},"time":${time}}`, `{"__proto__":{"floor":9,"kills":9,"time":9}}`, `${'['.repeat(500)}${']'.repeat(500)}`, pick(ODD)]);
        parts.splice(Math.floor(r() * (parts.length + 1)), 0, bad);
      }
      const storage = fakeStorage({ [KEY]: `{"version":1,"runs":[${parts}]}` });
      const board = D.createBoard(storage);
      const wanted = good.slice().sort(D.compareRuns).slice(0, 5);
      assert.same(flat(board.list()), flat(wanted), `list ${n} of ${parts}`);
      const mine = run(1 + Math.floor(r() * 6), 1, 1);
      const place = board.add(mine);
      const after = [...wanted, mine].sort(D.compareRuns).slice(0, 5);
      assert.same(flat(D.createBoard(storage).list()), flat(after), `after add ${n}`);
      assert.eq(place, after.indexOf(mine) + 1 || null, `place ${n}`);
    }
    // Zero below zero is zero.
    const board = D.createBoard(fakeStorage({ [KEY]: '{"version":1,"runs":[{"floor":2,"kills":-0,"time":-0}]}' }));
    assert.same(D.runWords(board.list()[0]), ['FLOOR 2', '0 KILLS', '0:00'], 'words of -0');
    assert.eq({}.floor, undefined, 'Object.prototype');
  });

  test('stress board: reads and writes that fail now and then lose no run and double none', () => {
    const r = rng(9300);
    for (let n = 0; n < 60; n++) {
      const storage = fakeStorage({ [KEY]: textOf(OLD) });
      const board = D.createBoard(storage);
      const all = OLD.slice();
      for (let i = 0; i < 12; i++) {
        Object.assign(storage.fail, { get: r() < 0.4, set: r() < 0.4 });
        const mine = run(1 + Math.floor(r() * 12), 1 + i, i);
        all.push(mine);
        board.add(mine);
        board.list();
      }
      Object.assign(storage.fail, { get: false, set: false });
      const wanted = flat(all.sort(D.compareRuns).slice(0, 5));
      assert.same(flat(board.list()), wanted, `round ${n}: the list`);
      board.add(run(1, 1, 1e6));
      assert.same(flat(D.createBoard(storage).list()), wanted, `round ${n}: the storage once it works`);
    }
  });

  // DEFECT: write() believes a setItem that keeps nothing, so the run is gone at once. store.clear() does look again.
  test('board: a storage that takes a run without a word and drops it does not lose it for this visit', () => {
    const storage = { getItem: () => null, setItem() {}, removeItem() {} };
    const board = D.createBoard(storage);
    assert.eq(board.add(run(3, 3, 3)), 1, 'place');
    assert.same(flat(board.list()), [[3, 3, 3]], 'the list after it');
  });

  // ---- deaths ----

  pageTest('stress death: Space, Esc and long frames at the moment of death record one run, and the next one too', (page) => {
    const { board, menu } = page.running;
    const s = page.newRun();
    const { add } = board;
    let added = 0;
    board.add = (mine) => { added++; return add(mine); };
    try {
      for (const [code, ms] of [['Space', 17], ['Escape', 17], ['Space', 5000], ['KeyP', 0.1]]) {
        page.calm();
        page.storage.items.set(KEY, textOf([]));
        added = 0;
        s.kills = 2;
        doom(s);
        const late = code === 'Escape' || code === 'KeyP';
        if (!late) page.key('keydown', code);
        page.frame(ms);
        if (late) page.key('keydown', code);
        assert.same([s.mode, menu.screen, added], ['dead', null, 1], `${code}, ${ms} ms: mode, menu and runs in the frame of the death`);
        for (let i = 0; i < 5; i++) page.key('keydown', code, { repeat: true });
        page.frames(20, 5000);
        page.key('keyup', code);
        assert.same([s.mode, menu.screen, added], ['dead', null, 1], `${code}, ${ms} ms: two seconds later`);
        page.tap('Space');
        // Dies again in the first step of the new run.
        for (let i = 0; i < 100 && s.mode === 'play'; i++) {
          s.kills = 1;
          doom(s);
          page.frame(40);
        }
        assert.same([s.mode, added], ['dead', 2], `${code}, ${ms} ms: the second death`);
        const runs = kept(page);
        assert.same(runs.map((q) => q.kills), [2, 1], 'kills of both');
        assert.ok(runs[1].time < 1, `the second run lasted ${runs[1].time} s`);
        page.frames(20, 50);
        page.tap('Space');
      }
    } finally { board.add = add; }
  });

  pageTest('stress death: a run that is loaded and ends in its first step is recorded once', (page) => {
    const s = page.newRun();
    page.storage.items.set(KEY, textOf([]));
    die(page);
    page.frames(20, 50);
    page.tap('Escape');
    const other = D.createRun({ seed: 4, floor: 3 });
    Object.assign(other, { kills: 8, time: 70, began: 20 });
    doom(other);
    D.createStore(page.storage).save(other);
    page.send('storage', {});
    page.choose('LOAD GAME');
    for (let i = 0; i < 100 && s.mode === 'play'; i++) page.frame(40);
    page.frames(5, 50);
    const runs = kept(page);
    assert.same(runs.map((q) => [q.floor, q.kills]), [[3, 8]], 'runs');
    assert.between(runs[0].time, 50, 50.2, 'time');
    assert.ok(!page.saved(), 'the save');
  });

  test('stress death: two tabs that die together both get on the board, and the open board of a third shows them', async () => {
    const storage = fakeStorage({ [KEY]: textOf(OLD) });
    const tabs = [await openPage({ storage }), await openPage({ storage })];
    tabs.forEach((page, i) => {
      Object.assign(page.newRun(), { floor: 8 - i * 2, kills: 10 + i });
      page.calm();
    });
    const third = await sharedPage();
    const own = third.storage.items;
    tabs.forEach((page) => doom(page.running.state));
    tabs.forEach((page) => page.frame());
    const wanted = [[9, 40], [8, 10], [7, 50], [6, 11], [5, 5]];
    for (const page of tabs) assert.same(page.running.board.list().map((q) => [q.floor, q.kills]), wanted, 'the board');
    third.toMainMenu();
    own.delete(KEY);
    third.choose('BEST RUNS');
    assert.ok(third.shows('NO RUNS YET'), 'empty at first');
    own.set(KEY, storage.getItem(KEY));
    third.send('storage', {});
    third.frame();
    assert.same([third.running.menu.screen, third.running.menu.choice], ['best', 'back'], 'the third tab');
    assert.ok(third.shows('10') && third.shows('40'), `the third tab says: ${third.screen()}`);
    third.tap('Escape');
  });

  // ---- the menu ----

  pageTest('stress board: open or on the death screen, it is not read from the storage in every frame', (page) => {
    const s = page.calm();
    page.storage.items.set(KEY, textOf(OLD));
    s.kills = 3;
    const { getItem } = page.storage;
    let reads = 0;
    page.storage.getItem = (key) => { if (key === KEY) reads++; return getItem(key); };
    try {
      die(page);
      assert.between(reads, 1, 3, 'reads in the frame of the death');
      reads = 0;
      page.frames(60, 50);
      assert.eq(reads, 0, 'reads on the death screen');
      page.tap('Escape');
      page.choose('BEST RUNS');
      reads = 0;
      page.frames(60);
      assert.eq(reads, 0, 'reads with the board open');
    } finally { page.storage.getItem = getItem; }
  });

  pageTest('stress board: held keys, a dragged volume and a double click on BACK do nothing on the other screen', (page) => {
    page.toMainMenu();
    const { menu } = page.running;
    page.hover('BEST RUNS');
    page.key('keydown', 'Enter');
    for (let i = 0; i < 20; i++) {
      page.key('keydown', 'Enter', { repeat: true });
      page.frame();
      assert.eq(menu.screen, 'best', `Enter held for ${i} frames`);
    }
    page.key('keyup', 'Enter');
    page.key('keydown', 'Escape');
    for (let i = 0; i < 5; i++) page.key('keydown', 'Escape', { repeat: true });
    page.key('keyup', 'Escape');
    assert.same([menu.screen, menu.choice], ['main', 'best'], 'after Esc, held');
    page.frame();

    const { y } = page.at('MUSIC');
    let x = 0;
    for (; x < page.view().w && menu.dragging() !== 'music'; x++) {
      page.mouse('up', x, y);
      page.mouse('move', x, y);
      page.mouse('down', x, y);
    }
    assert.eq(menu.dragging(), 'music', 'dragging');
    const volumes = { ...menu.volumes };
    page.tap('ArrowUp');
    page.tap('Enter');
    assert.eq(menu.screen, 'best', 'Enter during a drag');
    for (let i = 0; i < 80; i += 7) page.mouse('move', x + i, y);
    assert.same(menu.volumes, volumes, 'volumes');
    page.mouse('up', x, y);
    page.tap('Escape');

    for (const [width, height] of [[400, 240], [500, 900], [360, 740], [640, 400], [854, 480], [1300, 500], [1920, 1080]]) {
      Object.assign(page, { width, height });
      page.frames(2);
      page.choose('BEST RUNS');
      const back = page.at('BACK');
      page.mouse('move', back.x, back.y);
      for (let i = 0; i < 2; i++) {
        page.mouse('down', back.x, back.y);
        page.mouse('up', back.x, back.y);
      }
      assert.same([menu.screen, menu.asked, menu.volumes], ['main', null, volumes], `${width}x${height}: after a double click on BACK`);
      page.frame();
    }
  });

  test('stress board: whatever is pressed, clicked and resized, each death is recorded once and nothing else is', async () => {
    const page = await openPage({ width: 420, height: 260 });
    const { state: s, menu, board } = page.running;
    const r = rng(77);
    const pick = (list) => list[Math.floor(r() * list.length)];
    const CODES = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Enter', 'Space', 'Escape', 'KeyP', 'KeyW', 'KeyS'];
    const down = new Set();
    const expected = [];
    const { add } = board;
    let added = 0;
    board.add = (mine) => { added++; return add(mine); };
    let [deaths, opened, last] = [0, 0, null];
    for (let i = 0; i < 500; i++) {
      if (i % 40 === 0) {
        page.reset();
        s.enemyBullets = [];
        page.frames(20, 50); // a card, and the pause menu that was called under it
        if (menu.screen === 'best') page.tap('Escape');
        page.play();
        down.clear();
      }
      const x = r();
      if (x < 0.3) {
        const code = pick(CODES);
        page.key('keydown', code, { repeat: down.has(code) });
        down.add(code);
      } else if (x < 0.55 && down.size) {
        const code = pick([...down]);
        page.key('keyup', code);
        down.delete(code);
      } else if (x < 0.75) {
        const words = page.texts();
        const best = words.find((t) => t.text === 'BEST RUNS' || t.text === 'BACK' || t.text === 'MAIN MENU' || t.text === 'YES');
        const t = best && r() < 0.5 ? best : words.length ? pick(words) : { x: r() * 220, y: r() * 130 };
        page.mouse('move', t.x + 3, t.y + 2);
        page.mouse('down', t.x + 3, t.y + 2);
        if (r() < 0.8) page.mouse('up', t.x + 3, t.y + 2);
      } else if (x < 0.77) page.blur();
      else if (x < 0.8) Object.assign(page, { width: 1 + Math.floor(r() * 900), height: 1 + Math.floor(r() * 700) });
      else if (x < 0.82) page.send('storage', {});
      else if (x < 0.9 && s.mode === 'play' && menu.screen === null) {
        s.kills += 1 + Math.floor(r() * 5);
        doom(s);
      } else if (x < 0.92) Object.assign(page.storage.fail, { set: r() < 0.5, get: r() < 0.3 });
      const alive = s.mode === 'play';
      if (menu.screen === 'best' && last !== 'best') opened++;
      last = menu.screen;
      page.frame(pick([17, 17, 17, 50, 900]));
      const where = `frame ${i}, ${last}`;
      if (alive && s.mode === 'dead') {
        deaths++;
        expected.push(D.runOf(s));
      }
      assert.eq(added, deaths, `${where}: runs recorded`);
      if (!page.storage.fail.get) {
        assert.same(flat(board.list()), flat(expected.slice().sort(D.compareRuns).slice(0, 5)), `${where}: the board`);
      }
      assert.ok(s.kills >= 0 && s.began >= 0 && s.began <= s.time, `${where}: kills ${s.kills}, began ${s.began}, time ${s.time}`);
    }
    assert.ok(deaths >= 6 && opened >= 4, `too tame: ${deaths} deaths, the board opened ${opened} times`);
  });

  test('stress saves: kills and time add up over many saves, loads, floors and restarts', () => {
    const r = rng(9400);
    const store = D.createStore(fakeStorage());
    const s = D.createRun({ seed: 12 });
    let [kills, time] = [0, 0];
    let mark = null;
    for (let i = 0; i < 120; i++) {
      const x = r();
      if (x < 0.35 && s.enemies.length) {
        const e = s.enemies.find((q) => q.type !== 'boss');
        if (e) {
          D.damageEnemy(s, e, 1e9);
          kills++;
        }
      } else if (x < 0.5) {
        assert.eq(store.save(s), true, `save ${i}`);
        mark = { kills, time };
      } else if (x < 0.62 && mark) {
        assert.eq(store.load(s), true, `load ${i}`);
        ({ kills, time } = mark);
      } else if (x < 0.7) D.startFloor(s, s.floor + 1);
      else if (x < 0.74) {
        D.startFloor(s, 1);
        [kills, time] = [0, 0];
      } else if (x < 0.76) {
        D.newRun(s, i);
        [kills, time] = [0, 0];
      }
      s.player.hurt = 1;
      D.step(s, input(s), 0.05);
      time += 0.05;
      const q = D.runOf(s);
      assert.eq(q.kills, kills, `kills after ${i}`);
      assert.near(q.time, time, 1e-6, `time after ${i}`);
    }
    assert.ok(SAVE_KEY && mark, 'never saved');
  });
})();
