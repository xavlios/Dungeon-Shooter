// The title, the menus and what main.js makes of them: through real keys and clicks on a running
// copy of the page (see page.js), reading the words on the screen, the state, the storage and the
// calls on the sound. Items are found by their words, so where they stand is free.
(function () {
  'use strict';
  const { test, assert, D, openPage, sharedPage, fakeStorage, assertCard, SAVE_KEY } = Harness;
  const PAUSE = ['RESUME', 'SAVE GAME', 'LOAD GAME', 'MUSIC', 'SOUNDS', 'MAIN MENU'];
  const LOST = 'UNSAVED PROGRESS IS LOST';
  const DELETES = 'THIS DELETES YOUR SAVE';
  const HEARD = ['shoot', 'enemyShoot', 'hit', 'kill', 'hurt', 'die', 'heart', 'key', 'upgrade', 'door', 'seal', 'unseal', 'stairs',
    'boom', 'zap', 'tell', 'strike', 'slam', 'blink', 'summon', 'bossDie', 'move', 'select', 'back', 'save'];

  const pageTest = (name, fn) => test(name, async () => fn(await sharedPage()));
  const text = (s) => JSON.stringify(D.snapshot(s));
  const volumes = (page) => { const { music, effects } = page.running.store.settings(); return [music, effects]; };
  const assertShows = (page, words, where) => assert.ok(page.shows(words), `${where || 'screen'}: no '${words}' on the screen, which says: ${page.screen()}`);
  const assertMain = (page, where) => {
    assertShows(page, 'NEW GAME', where);
    assert.ok(!page.shows('RESUME') && !page.inQuestion(), `${where}: not the main menu but: ${page.screen()}`);
  };
  const assertPaused = (page, where) => {
    assertShows(page, 'RESUME', where);
    assert.ok(!page.inQuestion(), `${where}: a question: ${page.screen()}`);
  };
  const picture = (page) => page.canvas.getContext('2d').getImageData(0, 0, page.canvas.width, page.canvas.height).data;
  // How bright the places are that are lit in a picture of the game: there, and in a later picture.
  function litPlaces(game, later) {
    const sums = [0, 0];
    for (let i = 0; i < game.length; i += 4) {
      const light = game[i] + game[i + 1] + game[i + 2];
      if (light < 150) continue;
      sums[0] += light;
      sums[1] += later[i] + later[i + 1] + later[i + 2];
    }
    return sums;
  }
  const shots = (s) => s.bullets.length + s.effects.filter((e) => e.type === 'flash').length;
  // Leaves the main menu on the screen, with a save of this floor or without any. The store is
  // changed first: a menu may look only once, when it opens.
  function mainMenu(page, floor) {
    page.calm();
    const { store } = page.running;
    store.clear();
    if (floor) assert.eq(store.save(D.createRun({ seed: 5, floor })), true, 'save');
    page.toMainMenu();
    assert.eq(page.saved(), !!floor, 'is there a save');
  }
  // Plays for a moment, so that there is progress.
  function progress(page) {
    page.key('keydown', 'KeyD');
    page.frames(30);
    page.key('keyup', 'KeyD');
    page.send('mousedown', { button: 0, clientX: 300, clientY: 100 });
    page.frames(5);
  }

  // ---- title ----
  test('menu: the page opens on a title over a drifting dungeon; the first key brings music and the main menu', async () => {
    const storage = fakeStorage();
    const store = D.createStore(storage);
    store.save(D.createRun({ seed: 5, floor: 3 }));
    store.saveSettings({ music: 2, effects: 9 });
    const page = await openPage({ storage });
    const { state } = page.running;
    for (const k of ['state', 'menu', 'sound', 'store']) assert.ok(page.running[k], `DS.running.${k}`);
    const { time } = state;
    page.frames(3);
    for (const w of ['DUNGEON', 'SHOOTER', 'PRESS ANY KEY']) assertShows(page, w, 'title');
    assert.ok(!page.shows('NEW GAME'), 'the menu shows before any key');
    const first = picture(page);
    // It may drift through the dark for a while.
    let moved = false;
    for (let i = 0; i < 8 && !moved; i++) {
      page.frames(40, 75);
      const later = picture(page);
      moved = first.some((v, k) => v !== later[k]);
    }
    assert.ok(moved, 'nothing moves behind the title in 24 s');
    page.tap('Enter');
    assertMain(page, 'after the first key');
    assertShows(page, 'FLOOR 3', 'the save');
    assert.ok(/\b6\b/.test(page.screen()), `the hearts of the save are not in: ${page.screen()}`);
    page.frames(10);
    assertMain(page, 'a moment later');
    const { calls } = page.sound;
    const unlock = calls.findIndex((c) => c[0] === 'unlock');
    assert.ok(unlock >= 0, 'sound was not unlocked');
    assert.eq(page.sound.last('music'), 'menu', 'music');
    const { music, effects } = page.sound.last('volume') || {};
    assert.same([music, effects], [2, 9], 'the stored volumes');
    assert.same([state.time, page.saved()], [time, true], 'time in the run behind it, and the save');

    // The save of the last visit goes on.
    const want = JSON.stringify(D.snapshot(D.createRun({ seed: 5, floor: 3 })));
    page.choose('LOAD GAME');
    assert.eq(text(state), want, 'the loaded run');
    page.settle();
    assert.eq(state.floor, 3, 'floor');
    assert.ok(page.saved(), 'loading has used up the save');
  });

  // ---- main menu ----
  pageTest('menu: without a save LOAD GAME is grey and passed over, by keys and by mouse', (page) => {
    mainMenu(page, 2);
    const { colour, alpha } = page.find('LOAD GAME');
    page.hover('NEW GAME');
    const usual = page.find('LOAD GAME');
    mainMenu(page, 0);
    page.hover('NEW GAME');
    const grey = page.find('LOAD GAME');
    assert.ok(grey.colour !== usual.colour || grey.alpha !== usual.alpha, `LOAD GAME looks the same with a save (${colour}, ${alpha}) and without`);
    assert.ok(!page.shows('HEARTS'), 'a save is described');
    page.choose('LOAD GAME');
    page.frames(10, 60);
    assertMain(page, 'after a click on the grey item');
    // Up from NEW GAME is SOUNDS, and down from there NEW GAME again.
    page.hover('NEW GAME');
    page.tap('ArrowUp');
    page.tap('KeyD'); // so that it is not 0
    const [music, effects] = volumes(page);
    page.tap('KeyA');
    const [m, e] = volumes(page);
    assert.ok(m === music && e === effects - 1, `up from NEW GAME and left: volumes from ${[music, effects]} to ${[m, e]}`);
    page.tap('ArrowDown');
    page.tap('Enter');
    page.settle();
    assert.eq(page.running.state.floor, 1, 'down again and Enter: a new game on floor');
  });

  pageTest('menu: a new game over a save asks first, NO is chosen, and Esc is NO; the hint names the way back', (page) => {
    mainMenu(page, 2);
    const ask = () => {
      page.hover('NEW GAME');
      page.tap('Enter');
      for (const w of [DELETES, 'YES', 'NO']) assertShows(page, w, 'question');
    };
    for (const answer of [() => page.tap('Enter'), () => page.tap('Escape'), () => page.choose('NO')]) {
      ask();
      answer();
      assertMain(page, 'after NO');
      assert.ok(page.saved(), 'the save is gone after NO');
    }
    ask();
    page.tap('ArrowUp'); // two items: up and down are the same
    page.tap('Space');
    assert.ok(!page.saved(), 'the save is still there after YES');
    assertCard(picture(page), 'a new game');
    const s = page.settle();
    assert.same([s.floor, s.player.hp, s.upgrades.length], [1, 6, 0], 'floor, health, upgrades');
    // The hint may have been painted once, while the page loaded.
    const words = [...page.loadWords, ...page.words].map((t) => t.text).join(' ');
    assert.ok(/ESC/.test(words) && /MENU/.test(words), `neither the hint nor the screen says ESC - MENU: ${words}`);
    assert.eq(page.sound.last('music'), 'floor', 'music');
  });

  // ---- pause ----
  pageTest('menu: Esc and P open and close the pause menu; the game stands still and dim behind it', (page) => {
    const s = page.calm();
    for (const key of ['Escape', 'KeyP']) {
      D.spawnEnemy(s, 'slime', s.player.x + 100, s.player.y, { awake: true });
      page.frames(2);
      const playing = picture(page);
      page.key('keydown', key);
      page.frame();
      page.key('keyup', key);
      assertPaused(page, `after ${key}`);
      const before = text(s);
      for (const item of PAUSE) assertShows(page, item, 'pause menu');
      page.frames(20, 50);
      assert.eq(text(s), before, `the state after a second of pause by ${key}`);
      const [lit, dim] = litPlaces(playing, picture(page));
      assert.ok(lit > 0 && dim < lit * 0.85, `the game behind is not dimmed: ${(dim / lit).toFixed(2)} of its light`);
      assert.eq(page.sound.last('pause'), true, 'the music knows of the pause');
      page.tap(key);
      assert.ok(!page.shows('RESUME'), `${key} does not close it`);
      page.frames(3);
      assert.ok(text(s) !== before, 'the game does not go on');
      assert.ok(!page.sound.last('pause'), 'the music is still in the pause');
      s.enemies = [];
    }
  });

  pageTest('menu: up and down go round, by letters and arrows, and choose what they show', (page) => {
    page.pause();
    const { store } = page.running;
    store.clear();
    // From RESUME: down is SAVE GAME, whatever the resting mouse points at.
    for (const [down, up, choose] of [['KeyS', 'KeyW', 'Enter'], ['ArrowDown', 'ArrowUp', 'Space']]) {
      page.hover('RESUME');
      page.tap(down);
      page.frames(5);
      page.tap(choose);
      assertShows(page, 'SAVED', `${down} and ${choose}`);
      assert.ok(page.saved(), 'no save');
      store.clear();
      page.tap(up);
      page.tap(choose);
      assert.ok(!page.shows('RESUME'), `${up} and ${choose} do not resume`);
      page.tap('Escape');
      page.hover('MAIN MENU');
      page.tap(down);
      page.tap(choose);
      assert.ok(!page.shows('RESUME') && !page.inQuestion(), `${down} from the last item is not the first: ${page.screen()}`);
      page.tap('Escape');
    }
    page.hover('RESUME');
    page.tap('ArrowUp'); // round to MAIN MENU
    page.tap('Enter');
    if (page.inQuestion()) page.choose('YES');
    assertMain(page, 'up from the first item');
  });

  pageTest('menu: SAVE GAME says SAVED, or COULD NOT SAVE when storage is full', (page) => {
    page.pause();
    page.running.store.clear();
    page.storage.fail.set = true;
    try {
      page.choose('SAVE GAME');
      assertShows(page, 'COULD NOT SAVE', 'full storage');
      assert.ok(!page.saved(), 'a save in full storage');
    } finally { page.storage.fail.set = false; }
    page.choose('SAVE GAME');
    assertShows(page, 'SAVED', 'with room');
    assert.ok(!page.shows('COULD NOT SAVE'), 'the old message is still there');
    assert.ok(page.saved(), 'no save');
    assertPaused(page, 'after saving');
  });

  pageTest('menu: LOAD GAME goes back to the save, and asks first when something would be lost', (page) => {
    page.calm();
    page.running.store.clear();
    const s = page.pause();
    page.choose('LOAD GAME');
    page.frames(3);
    assertPaused(page, 'LOAD GAME without a save');
    page.choose('SAVE GAME');
    const saved = text(s);
    page.choose('LOAD GAME');
    assert.ok(!page.inQuestion(), 'asks although nothing has happened since the save');
    assert.eq(text(s), saved, 'loaded at once');
    assertCard(picture(page), 'loading');
    page.settle();
    progress(page);
    page.tap('Escape');
    const now = text(s);
    for (const no of [() => page.tap('Enter'), () => page.tap('Escape'), () => page.choose('NO')]) {
      page.choose('LOAD GAME');
      assertShows(page, LOST, 'after progress');
      no();
      assertPaused(page, 'after NO');
      assert.eq(text(s), now, 'the run after NO');
    }
    page.choose('LOAD GAME');
    page.choose('YES');
    assert.eq(text(s), saved, 'the run after YES');
    page.settle();
    assert.ok(page.saved(), 'loading has used up the save');
    assert.ok(!page.sound.last('pause'), 'the music is still in the pause');
    assert.eq(page.sound.last('music'), 'floor', 'music');
  });

  pageTest('menu: MAIN MENU asks first when something would be lost, and keeps the save', (page) => {
    page.pause();
    page.choose('SAVE GAME');
    page.choose('MAIN MENU');
    assertMain(page, 'right after saving');
    assert.eq(page.sound.last('music'), 'menu', 'music');
    assert.ok(!page.sound.last('pause'), 'the music is still in the pause');
    page.choose('LOAD GAME');
    page.settle();
    progress(page);
    page.tap('Escape');
    page.choose('MAIN MENU');
    assertShows(page, LOST, 'after progress');
    page.tap('Escape');
    assertPaused(page, 'after Esc');
    page.choose('MAIN MENU');
    page.choose('YES');
    assertMain(page, 'after YES');
    assert.ok(page.saved(), 'the save is gone');
  });

  // ---- volume ----
  pageTest('menu: left and right change a volume by one, from 0 to 10, heard and stored at once', (page) => {
    const both = (where) => {
      for (const [label, i, left, right] of [['MUSIC', 0, 'KeyA', 'KeyD'], ['SOUNDS', 1, 'ArrowLeft', 'ArrowRight']]) {
        page.hover(label);
        const other = volumes(page)[1 - i];
        for (let n = 0; n < 12; n++) page.tap(right);
        assert.eq(volumes(page)[i], 10, `${where}, ${label}: all the way up`);
        for (let want = 9; want >= -1; want--) {
          page.key('keydown', left);
          page.frame();
          const v = Math.max(0, want);
          assert.eq(volumes(page)[i], v, `${where}, ${label}: down`);
          const { music, effects } = page.sound.last('volume');
          assert.eq([music, effects][i], v, `${where}, ${label}: heard`);
          page.key('keyup', left);
        }
        page.tap(right);
        page.tap(right);
        assert.same([volumes(page)[i], volumes(page)[1 - i]], [2, other], `${where}, ${label}: this and the other one`);
      }
    };
    page.pause();
    both('pause');
    assertPaused(page, 'after all that');
    page.choose('MAIN MENU');
    if (page.inQuestion()) page.choose('YES');
    both('main menu');
    assert.same(volumes({ running: { store: D.createStore(page.storage) } }), [2, 2], 'for the next visit');
  });

  pageTest('menu: a click or a drag on a bar sets the volume', (page) => {
    Object.assign(page, { width: 426, height: 250 }); // fewer places to try
    page.pause();
    const { w } = page.view();
    for (const [label, i] of [['MUSIC', 0], ['SOUNDS', 1]]) {
      const { y } = page.at(label);
      page.hover(label);
      for (let n = 0; n < 11; n++) page.tap('KeyA');
      const other = volumes(page)[1 - i];
      // Where on this line, or just below it, do clicks change something?
      let hits = [];
      let row = y;
      for (row of [y, y + 7]) {
        hits = [];
        for (let x = 2; x < w; x += 4) {
          page.click(x, row);
          assertPaused(page, `a click beside ${label}`);
          hits.push([x, volumes(page)[i]]);
        }
        if (hits.some((h) => h[1] > 0)) break;
      }
      const values = hits.map((h) => h[1]);
      assert.eq(Math.max(...values), 10, `${label}: the most that a click sets`);
      assert.ok(values.every((v, n) => n === 0 || v >= values[n - 1]), `${label}: further right is not louder: ${values}`);
      assert.ok(new Set(values).size >= 8, `${label}: clicks reach only ${[...new Set(values)]}`);
      const xOf = (v) => hits.find((h) => h[1] >= v)[0];
      page.mouse('move', xOf(9), row);
      page.mouse('down', xOf(9), row);
      page.frame();
      page.mouse('move', xOf(5), row);
      page.frame();
      assert.near(volumes(page)[i], 5, 1, `${label}: dragged to the middle`);
      page.mouse('move', xOf(3), row);
      page.frame();
      assert.near(volumes(page)[i], 3, 1, `${label}: dragged on`);
      const { music, effects } = page.sound.last('volume');
      assert.eq([music, effects][i], volumes(page)[i], `${label}: heard`);
      page.mouse('up', xOf(3), row);
      page.frame();
      const left = volumes(page)[i];
      page.mouse('move', xOf(8), row);
      page.frame();
      assert.same([volumes(page)[i], volumes(page)[1 - i]], [left, other], `${label}: after letting go, and the other volume`);
    }
    page.reset();
  });

  // ---- presses stay where they belong ----
  pageTest('menu: nothing pressed in a menu reaches the game', (page) => {
    const s = page.calm();
    for (const close of [() => page.tap('Space'), () => page.tap('Enter'), () => page.choose('RESUME')]) {
      s.stairs = { x: s.player.x, y: s.player.y };
      page.frame();
      s.bullets = [];
      s.effects = [];
      const { floor } = s;
      page.tap('Escape');
      page.click(3, page.view().h - 3); // beside everything
      page.hover('RESUME');
      close();
      assert.ok(!page.shows('RESUME'), 'still paused');
      page.frames(8);
      assert.same([s.floor, shots(s)], [floor, 0], 'floor and shots after the menu');
    }
    s.stairs = null;
    // A key that is still down from the menu, repeating.
    page.tap('Escape');
    page.hover('MAIN MENU');
    page.key('keydown', 'KeyS');
    page.frame();
    page.tap('Enter');
    assert.ok(!page.shows('RESUME'), 'still paused');
    const { y } = s.player;
    for (let i = 0; i < 10; i++) {
      page.key('keydown', 'KeyS', { repeat: true });
      page.frame();
    }
    assert.eq(s.player.y, y, 'S held since the menu: y');
    page.key('keyup', 'KeyS');
    page.key('keydown', 'KeyW');
    page.frames(5);
    page.key('keyup', 'KeyW');
    assert.ok(s.player.y < y, 'a new press does not move');
  });

  pageTest('menu: nothing held when the menu opens acts in it, or after it', (page) => {
    const s = page.calm();
    page.key('keydown', 'KeyA');
    page.frames(3);
    assert.ok(s.player.moving, 'A does not move');
    page.send('mousedown', { button: 0, clientX: 300, clientY: 100 }); // not yet fired
    page.key('keydown', 'Escape');
    page.frame();
    assertPaused(page, 'Esc');
    for (let i = 0; i < 10; i++) {
      page.key('keydown', 'Escape', { repeat: true });
      page.frame();
      assertPaused(page, 'Esc held');
    }
    page.key('keyup', 'Escape');
    page.tap('Escape');
    page.frames(12); // whatever was fired before the menu
    s.bullets = [];
    s.effects = [];
    const { x } = s.player;
    for (let i = 0; i < 10; i++) {
      page.key('keydown', 'KeyA', { repeat: true });
      page.frame();
    }
    assert.same([s.player.x, shots(s)], [x, 0], 'x and shots with A held since before the menu');
    page.key('keyup', 'KeyA');

    page.key('keydown', 'Space');
    page.frame();
    page.tap('Escape');
    page.hover('RESUME');
    for (let i = 0; i < 5; i++) {
      page.key('keydown', 'Space', { repeat: true });
      page.frame();
    }
    assertPaused(page, 'Space held since before the menu');
    page.key('keyup', 'Space');
    page.tap('Space');
    assert.ok(!page.shows('RESUME'), 'a new press does not choose');
  });

  pageTest('menu: Esc during the card waits until play starts', (page) => {
    mainMenu(page, 0);
    const s = page.running.state;
    page.choose('NEW GAME');
    assertCard(picture(page), 'a new game');
    const { time } = s;
    page.tap('Escape');
    assert.ok(!page.shows('RESUME'), 'the pause menu over the card');
    assert.eq(s.time, time, 'time under the card');
    for (let i = 0; i < 120 && !page.shows('RESUME'); i++) page.frame();
    assertPaused(page, 'once play has started');
    assert.ok(s.time - time < 1, `only after ${s.time - time} s of play`);
    page.tap('Escape');
    page.settle();
  });

  // ---- death ----
  // Dies in the next frame, of a bullet.
  function die(page) {
    const s = page.running.state;
    Object.assign(s.player, { hp: 1, hurt: 0 });
    s.enemyBullets = [{ x: s.player.x, y: s.player.y, vx: 1, vy: 0, life: 1 }];
    page.frame();
    assert.eq(s.mode, 'dead', 'mode');
  }

  pageTest('menu: the save goes in the frame of the death, and Esc leads to the main menu', (page) => {
    page.pause();
    page.choose('SAVE GAME');
    page.choose('LOAD GAME');
    page.settle();
    assert.ok(page.saved(), 'no save');
    const before = volumes(page);
    die(page);
    assert.eq(page.storage.getItem(SAVE_KEY), null, 'the save in the frame of the death');
    assert.same(volumes(page), before, 'volumes');
    assert.eq(page.sound.last('music'), null, 'music');
    page.frames(30, 50);
    for (const w of ['YOU DIED', 'SPACE', 'ESC']) assertShows(page, w, 'death screen');
    assert.eq(page.sound.last('music'), null, 'music a moment later');
    page.tap('Escape');
    assertMain(page, 'after Esc');
    assert.eq(page.sound.last('music'), 'menu', 'music in the menu');
    page.choose('LOAD GAME');
    page.frames(3);
    assertMain(page, 'LOAD GAME after a death');
  });

  // ---- sound ----
  pageTest('menu: the boss has his music from the sealing until he falls, after loading too', (page) => {
    const s = page.newRun();
    const lair = s.map.rooms.find((r) => r.name === s.map.boss);
    const boss = s.enemies.find((e) => e.type === 'boss');
    s.enemies = [boss];
    assert.eq(page.sound.last('music'), 'floor', 'at the start');
    for (const d of s.doors) d.open = true;
    page.frames(2);
    assert.eq(page.sound.last('music'), 'floor', 'with the doors open');
    let place = null;
    for (let y = lair.y + 1; y < lair.y + lair.h - 1; y++) {
      for (let x = lair.x + 1; x < lair.x + lair.w - 1; x++) {
        const at = { x: x * 16 + 8, y: y * 16 + 8 };
        const far = Math.hypot(at.x - boss.x, at.y - boss.y);
        if (!D.sim.boxBlocked(s, at.x, at.y, { half: 5, kind: 'player' }) && (!place || far > place.far)) place = { ...at, far };
      }
    }
    const safe = (n) => {
      for (let i = 0; i < n; i++) {
        Object.assign(s.player, { hp: 6, hurt: 1 });
        page.frame();
      }
    };
    Object.assign(s.player, { x: place.x, y: place.y });
    safe(2);
    assert.ok(s.doors.some((d) => d.sealed), 'the room is not sealed');
    assert.eq(page.sound.last('music'), 'boss', 'sealed');
    page.tap('Escape');
    assert.eq(page.sound.last('music'), 'boss', 'paused');
    page.choose('SAVE GAME');
    page.choose('MAIN MENU');
    if (page.inQuestion()) page.choose('YES');
    assert.eq(page.sound.last('music'), 'menu', 'in the main menu');
    page.choose('LOAD GAME');
    for (let i = 0; i < 45; i++) safe(1);
    assert.eq(page.sound.last('music'), 'boss', 'loaded');
    const again = s.enemies.find((e) => e.type === 'boss');
    D.damageEnemy(s, again, 1e9);
    safe(3);
    assert.eq(page.sound.last('music'), 'floor', 'after his fall');
  });

  pageTest('menu: what the simulation lists is played, once, and menus have sounds of their own', (page) => {
    const s = page.calm();
    s.player.hurt = 0;
    const heard = [];
    for (let i = 0; i < 40; i++) {
      if (i % 10 === 0) page.send('mousedown', { button: 0, clientX: 300, clientY: 100 });
      if (i === 5) s.enemyBullets = [{ x: s.player.x, y: s.player.y, vx: 1, vy: 0, life: 1 }];
      const before = page.sound.played().length;
      page.frame();
      const now = page.sound.played().slice(before);
      assert.same(now.slice().sort(), s.sounds.slice().sort(), `frame ${i}: played, compared with state.sounds`);
      heard.push(...now);
    }
    assert.same([heard.filter((n) => n === 'shoot').length, heard.filter((n) => n === 'hurt').length], [4, 1], 'shots and hurts');
    page.tap('Escape');
    page.hover('RESUME');
    const after = (fn) => {
      const before = page.sound.played().length;
      fn();
      return page.sound.played().slice(before);
    };
    assert.ok(after(() => page.tap('ArrowDown')).length > 0, 'moving through the menu is silent');
    assert.ok(after(() => page.tap('Enter')).length > 0, 'saving is silent');
    const still = after(() => page.frames(30));
    assert.same(still, [], 'played while nothing happens in the menu');
    assert.same([...new Set(page.sound.played())].filter((n) => !HEARD.includes(n)), [], 'names that do not exist');
  });

  pageTest('menu: a hidden tab stops the sound, and coming back starts it again', (page) => {
    page.calm();
    for (const hidden of [true, false]) {
      page.hidden = hidden;
      page.send('visibilitychange', {}, document);
      page.frame();
      assert.eq(page.sound.last('suspend'), hidden, 'suspend');
    }
    page.play();
  });

  // ---- drawing ----
  // All of a word is in the view, and none of these words lies on another.
  function assertReadable(page, labels, where) {
    const { w, h } = page.view();
    const box = (t) => ({ text: t.text, x: t.x, y: t.y, r: t.x + D.textWidth(t.text) * t.scale, b: t.y + 5 * t.scale });
    const all = page.texts().filter((t) => t.text.trim()).map(box);
    for (const t of all) {
      assert.ok(t.x >= 0 && t.y >= 0 && t.r <= w && t.b <= h, `${where}: '${t.text}' at ${t.x},${t.y} leaves the view`);
    }
    const own = labels.map((label) => {
      assertShows(page, label, where);
      const t = page.find(label);
      return t && box(t);
    }).filter(Boolean);
    own.forEach((a, i) => own.slice(i + 1).forEach((b) => {
      if (a.text === b.text) return;
      assert.ok(a.r <= b.x || b.r <= a.x || a.b <= b.y || b.b <= a.y, `${where}: '${a.text}' and '${b.text}' lie on each other`);
    }));
  }

  test('menu: everything fits and can be read in views from 200x120 up, after a click on the title', async () => {
    const storage = fakeStorage();
    D.createStore(storage).save(D.createRun({ seed: 5, floor: 12 }));
    const page = await openPage({ storage, width: 400, height: 240 });
    const SIZES = [[400, 240], [426, 250], [500, 900], [854, 480], [1300, 500]];
    const everySize = (labels, where) => {
      for (const [width, height] of SIZES) {
        Object.assign(page, { width, height });
        page.frames(2);
        const { w, h } = page.view();
        assertReadable(page, labels, `${where} at ${w}x${h}`);
      }
      Object.assign(page, { width: 400, height: 240 });
      page.frames(2);
    };
    page.frame();
    assert.same([page.view().w, page.view().h], [200, 120], 'the smallest view');
    everySize(['PRESS ANY KEY'], 'title');
    // A click is as good as a key, and does no more: not even on an item that comes up under it.
    const { state } = page.running;
    const { time } = state;
    page.click(100, 60);
    assertMain(page, 'after the first click');
    page.frames(3);
    assert.same([state.time, shots(state), page.sound.calls.some((c) => c[0] === 'unlock')], [time, 0, true], 'time, shots, unlocked');
    everySize(['LOAD GAME', 'FLOOR 12', 'NEW GAME', 'MUSIC', 'SOUNDS'], 'main menu');
    page.choose('NEW GAME');
    everySize([DELETES, 'YES', 'NO'], 'question');
    page.choose('NO');
    page.choose('LOAD GAME');
    page.settle();
    const s = page.calm();
    s.upgrades = D.UPGRADES.map((u) => u.id);
    page.frame();
    page.tap('Escape');
    everySize(PAUSE, 'pause menu');
    page.choose('MAIN MENU');
    everySize([LOST, 'YES', 'NO'], 'question over the game');
    page.choose('NO');
    page.choose('SAVE GAME');
    assertReadable(page, [...PAUSE, 'SAVED'], 'saved');
    // The mouse finds the items after a change of size too.
    Object.assign(page, { width: 854, height: 480 });
    page.frames(2);
    page.choose('RESUME');
    assert.ok(!page.shows('RESUME'), 'a click on RESUME after a change of size');
    die(page);
    page.frames(20, 50);
    everySize(['YOU DIED', 'SPACE', 'ESC'], 'death screen');
  });

  // ---- without anything ----
  test('menu: with storage blocked and no audio device the game can still be played', async () => {
    const real = Object.getOwnPropertyDescriptor(window, 'AudioContext');
    Object.defineProperty(window, 'AudioContext', { value() { throw new Error('no device'); }, configurable: true, writable: true });
    try {
      const page = await openPage({ storage: new DOMException('blocked', 'SecurityError'), sound: 'real' });
      page.frame();
      page.tap('Space');
      assertMain(page, 'main menu');
      page.hover('MUSIC');
      page.tap('KeyA');
      page.choose('NEW GAME');
      const s = page.settle();
      page.send('mousedown', { button: 0, clientX: 300, clientY: 100 });
      page.frame();
      assert.ok(shots(s) > 0, 'no shot');
      page.tap('Escape');
      page.choose('SAVE GAME');
      assertShows(page, 'COULD NOT SAVE', 'blocked storage');
      page.choose('RESUME');
      page.settle();
      Object.assign(s, { enemies: [] });
      die(page);
      page.frames(20, 50);
      page.tap('Escape');
      assertMain(page, 'after death');
    } finally { Object.defineProperty(window, 'AudioContext', real); }
  });
})();
