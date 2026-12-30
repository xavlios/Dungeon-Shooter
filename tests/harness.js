// Tiny test library. Everything lives on window.Harness; test files wrap themselves in an IIFE.
(function () {
  'use strict';

  const tests = [];
  const loadProblems = []; // broken scripts: reported as failures
  const OWNER = {
    TILE: 'map', createMap: 'map', tileAt: 'map', blocksPlayer: 'map', blocksBullet: 'map',
    createFloor: 'floors', startFloor: 'run', sim: 'game',
    CFG: 'game', createState: 'game', step: 'game', cameraFor: 'game', viewFor: 'game', createInput: 'game',
    PALETTE: 'sprites', SPRITES: 'sprites', bakeSprites: 'sprites',
    createRenderer: 'render', facing: 'render',
    roomAt: 'map', solidAt: 'game', damagePlayer: 'game', damageEnemy: 'enemies', spawnEnemy: 'enemies',
    createRng: 'run', createRun: 'run', nearStairs: 'run', createHud: 'hud', drawText: 'hud', textWidth: 'hud', running: 'main',
    UPGRADES: 'upgrades', UPGRADE_CFG: 'upgrades', hasUpgrade: 'upgrades', nearUpgrade: 'upgrades',
    KINGS: 'bosses', kingFor: 'bosses', BOSS_CFG: 'bosses',
    snapshot: 'save', restore: 'save', newRun: 'save', createStore: 'save',
    SONGS: 'audio', EFFECTS: 'audio', createSound: 'audio',
  };

  window.addEventListener('error', (e) => {
    if (e.target && e.target.tagName === 'SCRIPT') {
      // A game file that does not exist yet is not an extra failure: each test
      // that needs it fails on its own. A missing test file must not go unnoticed.
      const src = e.target.getAttribute('src') || '';
      if (!src.startsWith('../js/')) loadProblems.push(`could not load ${src}`);
    } else {
      loadProblems.push(`script error: ${e.message} (${e.filename || 'unknown file'}:${e.lineno})`);
    }
  }, true);

  // D.name is DS.name, or a clear error when it is not implemented.
  const D = new Proxy({}, {
    get(_, name) {
      if (!window.DS || window.DS[name] === undefined) {
        throw new Error(`DS.${String(name)} is missing (expected from js/${OWNER[name] || '?'}.js)`);
      }
      return window.DS[name];
    },
  });

  const show = (v) => {
    if (typeof v === 'number') return String(v);
    try { return JSON.stringify(v); } catch (_) { return String(v); }
  };
  function fail(msg) { throw new Error(msg); }

  const assert = {
    fail,
    ok(cond, msg) { if (!cond) fail(msg || 'expected a true value'); },
    eq(actual, expected, msg) {
      if (actual !== expected) fail(`${msg || 'value'}: expected ${show(expected)}, got ${show(actual)}`);
    },
    same(actual, expected, msg) {
      if (JSON.stringify(actual) !== JSON.stringify(expected)) {
        fail(`${msg || 'value'}: expected ${show(expected)}, got ${show(actual)}`);
      }
    },
    near(actual, expected, tol, msg) {
      if (typeof actual !== 'number' || !(Math.abs(actual - expected) <= tol)) {
        fail(`${msg || 'value'}: expected ${expected} +/- ${tol}, got ${show(actual)}`);
      }
    },
    between(actual, lo, hi, msg) {
      if (typeof actual !== 'number' || !(actual >= lo && actual <= hi)) {
        fail(`${msg || 'value'}: expected ${lo}..${hi}, got ${show(actual)}`);
      }
    },
    // Compares directions, so PI and -PI are equal.
    angle(actual, expected, msg) {
      const d = Math.atan2(Math.sin(actual - expected), Math.cos(actual - expected));
      if (typeof actual !== 'number' || !(Math.abs(d) <= 1e-6)) {
        fail(`${msg || 'angle'}: expected ${expected}, got ${show(actual)}`);
      }
    },
    throws(fn, msg) {
      try { fn(); } catch (e) {
        if (!(e instanceof Error)) fail(`${msg || 'call'}: threw something that is not an Error`);
        return;
      }
      fail(`${msg || 'call'}: expected an Error to be thrown`);
    },
  };

  // Repeatable random numbers in [0, 1).
  function rng(seed) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // Closed room of the given size with S on tile (sx, sy).
  function room(cols, rows, sx, sy) {
    const out = [];
    for (let y = 0; y < rows; y++) {
      let line = '';
      for (let x = 0; x < cols; x++) {
        const edge = x === 0 || y === 0 || x === cols - 1 || y === rows - 1;
        line += edge ? '#' : (x === sx && y === sy ? 'S' : '.');
      }
      out.push(line);
    }
    return out;
  }

  // Idle input aiming far to the right of the player, unless overridden.
  function input(state, over) {
    return Object.assign({
      up: false, down: false, left: false, right: false,
      aimX: state.player.x + 1000, aimY: state.player.y, shots: 0,
    }, over);
  }

  const start = (rows) => D.createState(D.createMap(rows));
  const ofType = (state, type) => state.effects.filter((e) => e.type === type);

  // Fails if the player's box is inside a blocking tile. Touching is allowed.
  function assertPlayerClear(state, where) {
    const p = state.player;
    const h = 5 - 0.001;
    assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y), `${where || ''} player position is not finite`);
    for (const [dx, dy] of [[-h, -h], [h, -h], [-h, h], [h, h]]) {
      const ch = D.tileAt(state.map, p.x + dx, p.y + dy);
      assert.ok(!D.blocksPlayer(ch), `${where || ''} player at (${p.x}, ${p.y}) overlaps ${show(ch)}`);
    }
  }

  // ---- maps, enemies and time ----

  // Walls with rectangles [x, y, w, h] of floor cut out; marks is {'x,y': character}.
  function carve(cols, rows, rects, marks) {
    const grid = Array.from({ length: rows }, () => Array(cols).fill('#'));
    for (const [x, y, w, h] of rects) {
      for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) grid[j][i] = '.';
    }
    for (const [at, ch] of Object.entries(marks || {})) {
      const [x, y] = at.split(',').map(Number);
      grid[y][x] = ch;
    }
    return grid.map((r) => r.join(''));
  }

  // Sandbox state: one closed room called 'den', no enemies.
  function arena(cols, rows, sx, sy) {
    return D.createState(D.createMap(room(cols, rows, sx, sy), {
      rooms: [{ name: 'den', x: 1, y: 1, w: cols - 2, h: rows - 2 }], doors: [], start: null, boss: null, stairs: null,
    }));
  }

  // start room -- corridor -- den -|door|- lair, in 41x14 tiles. Spawn is pixel (72, 104).
  const MINI_META = {
    rooms: [{ name: 'home', x: 1, y: 1, w: 8, h: 12 }, { name: 'den', x: 13, y: 1, w: 12, h: 12 },
      { name: 'lair', x: 26, y: 1, w: 14, h: 12 }],
    doors: [{ x: 25, y: 6, w: 1, h: 2 }],
    start: 'home',
    boss: 'lair',
    stairs: { x: 33, y: 6 },
  };
  const miniMap = () => D.createMap(carve(41, 14,
    [[1, 1, 8, 12], [9, 6, 4, 2], [13, 1, 12, 12], [25, 6, 1, 2], [26, 1, 14, 12]], { '4,6': 'S' }),
  JSON.parse(JSON.stringify(MINI_META)));

  // Steps for some seconds. over may be a function of the state; each(state, i) runs after a step.
  function go(state, seconds, over, each, dt = 1 / 60) {
    const n = Math.round(seconds / dt);
    for (let i = 0; i < n; i++) {
      D.step(state, input(state, typeof over === 'function' ? over(state) : over), dt);
      if (each && each(state, i) === false) return;
    }
  }
  // The same with a player whom nothing can hurt.
  function goSafe(state, seconds, over, each, dt) {
    state.player.hurt = 1;
    go(state, seconds, over, (s, i) => {
      s.player.hurt = 1;
      return each ? each(s, i) : undefined;
    }, dt);
  }

  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const tileOf = (p) => ({ x: Math.floor(p.x / 16), y: Math.floor(p.y / 16) });
  const inDoor = (doors, x, y) => doors.some((d) => !d.open && x >= d.x && x < d.x + d.w && y >= d.y && y < d.y + d.h);

  // A boss in the middle of its leap: over the ground, so nothing on it is in its way.
  const airborne = (state, e) => e.type === 'boss' && e.mode === 'act' && e.move === 'slam'
    && (e.modeTime < 0.8 - 1e-6 || (state.hazards || []).some((h) => h.type === 'slam'));

  // Fails if an enemy's wall box is inside a tile or closed door that stops it. Touching is allowed.
  function assertEnemyClear(state, e, where) {
    const name = `${where || ''} ${e.type}`;
    assert.ok(Number.isFinite(e.x) && Number.isFinite(e.y), `${name} position is not finite`);
    if (airborne(state, e)) return;
    const h = { slime: 5, skeleton: 5, bat: 4, boss: 10 }[e.type] - 0.01;
    for (let j = 0; j <= 4; j++) {
      for (let i = 0; i <= 4; i++) {
        const x = e.x - h + (i * h) / 2;
        const y = e.y - h + (j * h) / 2;
        const ch = D.tileAt(state.map, x, y);
        const solid = e.type === 'bat' ? D.blocksBullet(ch) : D.blocksPlayer(ch);
        assert.ok(!solid, `${name} at (${e.x}, ${e.y}) overlaps ${show(ch)}`);
        assert.ok(!inDoor(state.doors, Math.floor(x / 16), Math.floor(y / 16)), `${name} at (${e.x}, ${e.y}) is in a closed door`);
      }
    }
  }
  const assertEnemiesClear = (state, where) => state.enemies.forEach((e) => assertEnemyClear(state, e, where));

  // Walking distance in tiles from a pixel position, by index y * cols + x; -1 is out of reach.
  function flood(state, from, throughDoors) {
    const { cols, rows, grid } = state.map;
    const out = new Int32Array(cols * rows).fill(-1);
    const open = (x, y) => x >= 0 && y >= 0 && x < cols && y < rows && !D.blocksPlayer(grid[y][x])
      && (throughDoors || !inDoor(state.doors, x, y));
    const t = tileOf(from);
    if (!open(t.x, t.y)) return out;
    const queue = [t.y * cols + t.x];
    out[queue[0]] = 0;
    for (let i = 0; i < queue.length; i++) {
      const x = queue[i] % cols;
      const y = (queue[i] - x) / cols;
      for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
        if (!open(nx, ny) || out[ny * cols + nx] !== -1) continue;
        out[ny * cols + nx] = out[queue[i]] + 1;
        queue.push(ny * cols + nx);
      }
    }
    return out;
  }
  const reaches = (state, field, p) => {
    const t = tileOf(p);
    return field[t.y * state.map.cols + t.x] >= 0;
  };

  // Runs fn while any use of Math.random is an error.
  function withoutMathRandom(fn) {
    const real = Math.random;
    Math.random = () => { throw new Error('Math.random was used'); };
    try { return fn(); } finally { Math.random = real; }
  }

  // The browser prints the page once it has loaded, and it has not while a frame is still being
  // written. That gives tests the time to wait for scripts and for rendered sound.
  function holdLoading() {
    const frame = document.createElement('iframe');
    frame.style.display = 'none';
    document.body.appendChild(frame);
    frame.contentDocument.open();
    return () => frame.contentDocument.close();
  }

  const LONGEST = 30000; // ms that a test may wait
  const realTimeout = window.setTimeout.bind(window);
  const inTime = (promise) => new Promise((resolve, reject) => {
    realTimeout(() => reject(new Error(`not finished after ${LONGEST / 1000} s`)), LONGEST);
    promise.then(resolve, reject);
  });

  // Tests that return a promise are waited for; the others run one after the other as before.
  async function run() {
    const release = holdLoading();
    const failures = loadProblems.map((message) => ({ name: 'page scripts', message }));
    let pass = 0;
    const times = [];
    // index.html?part=1/4 runs every fourth test from the second on; run.py starts all the parts.
    const [part, parts] = (/[?&]part=(\d+)\/(\d+)/.exec(window.location.search) || [0, 0, 1]).slice(1).map(Number);
    // A group stays together, in the part of its first test.
    const place = (t, i) => (t.group ? tests.findIndex((o) => o.group === t.group) : i);
    const mine = tests.filter((t, i) => place(t, i) % parts === part);
    for (const t of mine) {
      console.log(`RUN ${t.name}`); // lets run.py name the test that hangs
      const began = performance.now();
      try {
        const waiting = t.fn();
        if (waiting && typeof waiting.then === 'function') await inTime(waiting);
        pass++;
      } catch (e) {
        failures.push({ name: t.name, message: String((e && e.message) || e) });
      }
      times.push([Math.round(performance.now() - began), t.name]);
    }
    const el = document.getElementById('results');
    el.textContent = JSON.stringify({ tests: mine.length, all: tests.length, pass, fail: failures.length, failures, times }, null, 1);
    el.setAttribute('data-done', 'true');
    document.title = `PASS ${pass} / FAIL ${failures.length}`;
    release();
  }

  window.Harness = {
    // Tests of one group (optional) run in the same browser, so they can share what is slow to make.
    test: (name, fn, group) => tests.push({ name, fn, group }),
    run, assert, D, rng, room, input, start, ofType, assertPlayerClear,
    carve, arena, miniMap, MINI_META, go, goSafe, dist, tileOf, airborne, assertEnemyClear, assertEnemiesClear,
    flood, reaches, withoutMathRandom,
  };
})();
