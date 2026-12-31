// The title, the main menu, the best runs and the pause menu. The first part is what they do:
// items, the choice, questions, and what keys and the mouse make of them. It knows nothing of
// the page or of drawing. The second part is where things stand on the screen and how they look.
(function () {
  'use strict';
  const DS = window.DS = window.DS || {};

  const MOST = 10; // the loudest volume
  const NOTE_TIME = 2.5; // seconds that SAVED stays

  // ---- what they do ----

  const ITEMS = {
    title: [],
    main: ['load', 'new', 'best', 'music', 'effects'],
    best: ['back'],
    pause: ['resume', 'save', 'load', 'music', 'effects', 'quit'],
  };
  const ANSWERS = ['yes', 'no'];
  const QUESTIONS = { new: 'THIS DELETES YOUR SAVE', load: 'UNSAVED PROGRESS IS LOST', quit: 'UNSAVED PROGRESS IS LOST' };
  const KEYS = new Map([
    ['KeyW', 'up'], ['ArrowUp', 'up'], ['KeyS', 'down'], ['ArrowDown', 'down'],
    ['KeyA', 'left'], ['ArrowLeft', 'left'], ['KeyD', 'right'], ['ArrowRight', 'right'],
    ['Enter', 'choose'], ['Space', 'choose'], ['Escape', 'back'], ['KeyP', 'pause'],
  ]);

  const isVolume = (id) => id === 'music' || id === 'effects';

  // actions is what a menu can ask for:
  //   info() the save or null, hasProgress() would leaving lose something,
  //   save() and load() say whether it worked, newGame(), resume(), quit(),
  //   best() the best runs, best first, volume({music, effects}), sound(name)
  // The menu is open while menu.screen is not null.
  DS.createMenu = function (actions, volumes) {
    const menu = {
      screen: null,
      asked: null, // the item that a question is about
      choice: null, // id of the item
      info: null, // the save, as last looked up
      runs: [], // the best ones, as last looked up
      note: null, // {text, good, left} after saving
      volumes: { music: volumes.music, effects: volumes.effects },
      time: 0,
    };

    const items = () => (menu.asked ? ANSWERS : ITEMS[menu.screen] || []);
    const enabled = (id) => id !== 'load' || !!menu.info;
    const sound = (name) => actions.sound(name);

    function lookUp() {
      menu.info = actions.info();
      if (menu.screen === 'best') menu.runs = actions.best();
    }

    function refresh() {
      lookUp();
      if (!enabled(menu.choice)) menu.choice = items().find(enabled) || null;
    }

    function open(screen) {
      Object.assign(menu, { screen, asked: null, note: null, choice: null });
      lookUp();
      menu.choice = items().find(enabled) || null;
    }

    function close() {
      Object.assign(menu, { screen: null, asked: null, note: null, choice: null });
    }

    function select(id) {
      if (id === menu.choice || !items().includes(id) || !enabled(id)) return;
      menu.choice = id;
      menu.note = null;
      sound('move');
    }

    function move(by) {
      const list = items().filter(enabled);
      if (!list.length) return;
      select(list[(list.indexOf(menu.choice) + by + list.length) % list.length]);
    }

    function setVolume(id, value) {
      const v = Math.max(0, Math.min(MOST, Math.round(value)));
      if (v === menu.volumes[id]) return;
      menu.volumes[id] = v;
      actions.volume({ ...menu.volumes });
      sound('move'); // at the new volume
    }

    function say(text, good) {
      menu.note = { text, good, left: NOTE_TIME };
    }

    function ask(id) {
      Object.assign(menu, { asked: id, choice: 'no', note: null });
      sound('select');
    }

    function answerNo() {
      Object.assign(menu, { asked: null, choice: menu.asked });
      refresh();
      sound('back');
    }

    function leave(id) {
      sound('select');
      if (id === 'new') actions.newGame();
      else if (id === 'quit') actions.quit();
      else if (!actions.load()) {
        // Gone or damaged since the menu looked, by another tab for one.
        menu.asked = null;
        menu.choice = id;
        refresh();
        say('COULD NOT LOAD', false);
      }
    }

    function resume() {
      sound('back');
      actions.resume();
    }

    function showBest() {
      sound('select');
      open('best');
    }

    function leaveBest() {
      sound('back');
      open('main');
      menu.choice = 'best';
    }

    function choose(id) {
      if (!items().includes(id) || !enabled(id)) return;
      if (id === 'no') answerNo();
      else if (id === 'yes') leave(menu.asked);
      else if (id === 'resume') resume();
      else if (id === 'best') showBest();
      else if (id === 'back') leaveBest();
      else if (id === 'save') {
        const saved = actions.save();
        refresh();
        say(saved ? 'SAVED' : 'COULD NOT SAVE', saved);
        sound(saved ? 'save' : 'back');
      } else if (!isVolume(id)) {
        refresh(); // another tab may have saved, or died
        if (!enabled(id)) return;
        const loses = menu.screen === 'main' ? id === 'new' && menu.info : actions.hasProgress();
        if (loses) ask(id);
        else leave(id);
      }
    }

    // A key press, or with repeat one that is still held. Says whether it is a menu key.
    function key(code, repeat = false) {
      const what = KEYS.get(code);
      if (!what) return false;
      if (what === 'up' || what === 'down') move(what === 'up' ? -1 : 1);
      else if (what === 'left' || what === 'right') {
        const by = what === 'left' ? -1 : 1;
        if (menu.asked) move(by);
        else if (isVolume(menu.choice)) setVolume(menu.choice, menu.volumes[menu.choice] + by);
      } else if (repeat) return true;
      else if (what === 'choose') choose(menu.choice);
      else if (menu.asked) {
        if (what === 'back') answerNo();
      } else if (menu.screen === 'pause') resume();
      else if (menu.screen === 'best' && what === 'back') leaveBest();
      return true;
    }

    // The mouse: a target is {id, value} from the layout, value being the volume there if it
    // is on a bar; null is beside everything.
    let dragged = null;
    function hover(target) {
      if (!dragged && target) select(target.id);
    }
    function press(target) {
      dragged = null;
      if (!target) return;
      select(target.id);
      if (isVolume(target.id)) {
        if (target.value === null) return;
        dragged = target.id;
        setVolume(target.id, target.value);
      } else choose(target.id);
    }

    return Object.assign(menu, {
      items,
      enabled,
      open,
      close,
      refresh,
      key,
      hover,
      press,
      dragging: () => dragged,
      // No value: the bar is not there, as a question has come up.
      drag: (value) => { if (dragged && value !== null) setVolume(dragged, value); },
      release: () => { dragged = null; },
      tick(dt) {
        menu.time += dt;
        if (menu.note && (menu.note.left -= dt) <= 0) menu.note = null;
      },
    });
  };

  // ---- where things stand ----

  const LABELS = {
    resume: 'RESUME', save: 'SAVE GAME', load: 'LOAD GAME', new: 'NEW GAME', best: 'BEST RUNS', back: 'BACK', music: 'MUSIC', effects: 'SOUNDS', quit: 'MAIN MENU', yes: 'YES', no: 'NO',
  };
  const PLACES = 5; // on the board of the best runs
  const middle = (all, part) => Math.floor((all - part) / 2);

  // Everything for this menu in a view of this size: a panel with rows, each with its label
  // and perhaps a bar, and above them the table of the best runs. big is the size of the letters.
  function layOut(menu, viewW, viewH, controlsH) {
    const big = viewW >= 300 && viewH >= 160 ? 2 : 1;
    const out = { big, panel: null, heading: null, table: null, rows: [], logo: null };
    if (menu.screen === 'title') {
      const h = Math.floor(viewH * 0.46);
      out.logo = { y: Math.max(4, Math.floor(viewH * 0.36 - h / 2)), h };
      return out;
    }
    const rowH = big === 2 ? 16 : viewH >= 200 ? 14 : 11;
    const main = menu.screen === 'main';
    const best = menu.screen === 'best';
    const list = menu.items();
    const headH = main && !menu.asked ? 0 : 5 * big + 9;
    const pad = 4;
    const runH = big === 2 ? 14 : viewH >= 200 ? 12 : 9;
    // With room for every place, however many are taken: BACK then stands below all the items
    // of the main menu, and a double click on either does not hit the other as well.
    const tableH = best ? runH * PLACES + 3 : 0;
    const w = Math.min(viewW - 4, big === 1 ? 168 : best ? 280 : 224);
    const h = headH + tableH + pad * 2 + rowH * (menu.asked ? 1 : list.length);
    let y = middle(viewH, h);
    // The answers come below LOAD GAME, so that a double click there does not answer as well.
    if (menu.asked && !main) y = middle(viewH, headH + pad * 2 + rowH * ITEMS.pause.length) + 3 * rowH;
    if (main || best) {
      // The lettering, the panel and the controls share the height. A question or the best
      // runs take the place of the items, so that nothing jumps.
      const itemsH = pad * 2 + rowH * ITEMS.main.length;
      const free = viewH - controlsH - 6 - itemsH;
      const gap = Math.min(10, Math.max(3, Math.floor(free * 0.08)));
      // No higher than two lines of the width there is.
      const logoH = Math.max(0, Math.min(free - gap - 3, Math.floor(viewH * 0.36), Math.floor(viewW * 0.8 * 0.39)));
      const top = Math.max(3, middle(free + itemsH, logoH + gap + itemsH));
      out.logo = { y: top, h: logoH };
      y = top + logoH + gap + (menu.asked ? middle(itemsH, h) : 0);
    }
    const x = middle(viewW, w);
    out.panel = { x, y, w, h };
    if (menu.asked) out.heading = QUESTIONS[menu.asked];
    else if (!main) out.heading = best ? LABELS.best : 'PAUSED';
    if (best) out.table = { x: x + 9, y: y + headH + pad, w: w - 18, rowH: runH };
    const textY = middle(rowH, 5 * big);
    list.forEach((id, i) => {
      const row = { id, x: x + 3, y: y + headH + tableH + pad + i * rowH, w: w - 6, h: rowH };
      if (menu.asked) {
        const each = Math.floor((w - 6) / 2);
        Object.assign(row, { x: x + 3 + i * each, y: y + headH + pad, w: each });
        row.textX = row.x + middle(each, DS.textWidth(LABELS[id]) * big);
      } else row.textX = row.x + 6 + 5 * big;
      row.textY = row.y + textY;
      if (isVolume(id)) {
        const step = big === 2 ? 9 : 6;
        row.bar = { x: row.x + row.w - 18 - step * MOST, step, y: row.textY, h: 5 * big };
      }
      out.rows.push(row);
    });
    return out;
  }

  const valueAt = (bar, x) => Math.max(0, Math.min(MOST, Math.ceil((x - bar.x) / bar.step)));

  // What is under this point of the view.
  function targetAt(layout, x, y) {
    const row = layout.rows.find((r) => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h);
    if (!row) return null;
    const { bar } = row;
    return { id: row.id, value: bar && x >= bar.x - 5 && x < bar.x + bar.step * MOST + 3 ? valueAt(bar, x) : null };
  }

  // ---- how they look ----

  const INK = '#10111b';
  const PAPER = '#d8ddd6';
  const GOLD = '#ffd768';
  const GREY = '#8a94a1';
  const FAINT = '#525a70';
  const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  const hash = (n, salt) => {
    let v = Math.imul(n + 1, 374761393) ^ Math.imul(salt + 1, 668265263);
    v = Math.imul(v ^ (v >>> 13), 1274126177);
    return ((v ^ (v >>> 16)) >>> 0) / 4294967296;
  };
  const rgbOf = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

  // The letters of the title, thirteen pixels high before they are cut to size.
  const LETTERS = {
    D: ['#########..', '##########.', '.####..####', '.####...###', '.####...###', '.####...###', '.####...###', '.####...###', '.####...###', '.####...###', '.####..####', '##########.', '#########..'],
    U: ['#####.#####', '#####.#####', '.###...###.', '.###...###.', '.###...###.', '.###...###.', '.###...###.', '.###...###.', '.###...###.', '.###...###.', '.####.####.', '..#######..', '....###....'],
    N: ['####..#####', '#####.#####', '.####..###.', '.#####.###.', '.#####.###.', '.#########.', '.#########.', '.###.#####.', '.###.#####.', '.###..####.', '.###..####.', '#####..###.', '#####...##.'],
    G: ['...######..', '.#########.', '.####..####', '####....##.', '###........', '###........', '###..######', '###..######', '###....###.', '####...###.', '.####.####.', '.#########.', '...####.##.'],
    E: ['##########', '##########', '.####...##', '.####....#', '.####.#...', '.#######..', '.#######..', '.####.#...', '.####.....', '.####....#', '.####...##', '##########', '##########'],
    O: ['...#####...', '.#########.', '.####.####.', '####...####', '###.....###', '###.....###', '###.....###', '###.....###', '###.....###', '####...####', '.####.####.', '.#########.', '...#####...'],
    S: ['..#####.##', '.#########', '####..####', '###.....##', '####......', '########..', '.#########', '..########', '......####', '##.....###', '####..####', '#########.', '##.#####..'],
    H: ['#####.#####', '#####.#####', '.###...###.', '.###...###.', '.###...###.', '.#########.', '.#########.', '.#########.', '.###...###.', '.###...###.', '.###...###.', '#####.#####', '#####.#####'],
    T: ['###########', '###########', '##..###..##', '#...###...#', '....###....', '....###....', '....###....', '....###....', '....###....', '....###....', '....###....', '...#####...', '...#####...'],
    R: ['#########..', '##########.', '.####..####', '.####...###', '.####...###', '.####..####', '.#########.', '.########..', '.####.###..', '.####.####.', '.####..###.', '######.####', '######..###'],
  };
  const TALL = 13;
  const DEPTH = 2.6; // of the letters, in the same measure
  const LEADING = 3.6; // between two lines
  const WORDS = ['DUNGEON', 'SHOOTER'];
  const wordWidth = (word) => [...word].reduce((sum, c) => sum + (c === ' ' ? 7 : LETTERS[c][0].length + 1), -1);

  function newCanvas(w, h) {
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, w);
    canvas.height = Math.max(1, h);
    return { canvas, ctx: canvas.getContext('2d') };
  }

  // The lettering in one or two lines, as large as fits: burnished gold on deep red.
  function buildLogo(maxW, maxH) {
    const shapes = [[WORDS.join(' ')], WORDS].map((lines) => {
      const w = Math.max(...lines.map(wordWidth));
      const h = lines.length * TALL + (lines.length - 1) * LEADING + DEPTH;
      return { lines, scale: Math.floor(Math.min((maxW - 4) / w, (maxH - 4) / h) * 4) / 4 };
    });
    const { lines, scale } = shapes[1].scale > shapes[0].scale ? shapes[1] : shapes[0];
    if (!(scale >= 0.75)) return null;
    const deep = Math.max(2, Math.round(DEPTH * scale));
    const lineH = Math.round(TALL * scale);
    const advance = Math.round((TALL + LEADING) * scale);
    const widths = lines.map((l) => Math.ceil(wordWidth(l) * scale));
    const w = Math.max(...widths) + 4;
    const h = (lines.length - 1) * advance + lineH + deep + 4;
    const face = new Uint8Array(w * h);
    const places = []; // of the words, for the shadow behind them
    lines.forEach((line, n) => {
      let at = middle(w, widths[n]);
      const top = 2 + n * advance;
      let start = at;
      for (const c of `${line} `) {
        if (c === ' ') {
          places.push({ word: WORDS[places.length], x: start, y: top, w: at - start, h: lineH });
          at += 7 * scale;
          start = at;
          continue;
        }
        const art = LETTERS[c];
        const wide = art[0].length;
        const solid = (i, j) => (art[j] && art[j][i] === '#' ? 1 : 0);
        const from = Math.round(at);
        // Between the pixels of the letter, so that its corners come out rounded.
        for (let y = 0; y < lineH; y++) {
          for (let x = 0; x < Math.round(wide * scale); x++) {
            const u = (x + 0.5) / scale - 0.5;
            const v = (y + 0.5) / scale - 0.5;
            const [i, j] = [Math.floor(u), Math.floor(v)];
            const [fu, fv] = [u - i, v - j];
            const cover = (solid(i, j) * (1 - fu) + solid(i + 1, j) * fu) * (1 - fv) + (solid(i, j + 1) * (1 - fu) + solid(i + 1, j + 1) * fu) * fv;
            if (cover >= 0.5 && from + x < w) face[(top + y) * w + from + x] = 1;
          }
        }
        at += (wide + 1) * scale;
      }
    });

    const is = (x, y) => x >= 0 && y >= 0 && x < w && y < h && face[y * w + x] === 1;
    const { canvas, ctx } = newCanvas(w, h);
    const img = ctx.createImageData(w, h);
    const put = (x, y, hex) => img.data.set([...rgbOf(hex), 255], (y * w + x) * 4);
    const RAMP = ['#fff7d2', '#ffd768', '#ffd768', '#f49a3a', '#f49a3a', '#d4552c'];
    const rim = scale >= 2.5 ? 2 : 1;
    for (let y = 0; y < h; y++) {
      const line = Math.min(lines.length - 1, Math.floor((y - 2) / advance));
      const down = (y - 2 - line * advance) / lineH;
      for (let x = 0; x < w; x++) {
        if (is(x, y)) {
          const nudge = (BAYER[(y & 3) * 4 + (x & 3)] / 15 - 0.5) * 0.9;
          const step = Math.max(0, Math.min(5, Math.round(down * 5.4 + nudge - 0.2)));
          let colour = RAMP[step];
          if (!is(x, y - 1) || (rim === 2 && !is(x - 1, y))) colour = '#fff7d2';
          else if (!is(x, y + rim) || (rim === 2 && !is(x + 1, y))) colour = down > 0.5 ? '#852c3f' : '#c9924e';
          // Nicks and scratches of old metal.
          else if (rim === 2 && hash(Math.floor(x / 3) + Math.floor(y / 2) * 997, 3) < 0.014) colour = '#c9924e';
          put(x, y, colour);
          continue;
        }
        let behind = 0; // how far below the face
        for (let k = 1; k <= deep && !behind; k++) if (is(x, y - k)) behind = k;
        if (behind) put(x, y, behind === deep ? '#34201f' : behind <= deep / 2 ? '#852c3f' : '#4d1c33');
        else {
          let near = false;
          for (let k = -1; k <= deep + 1 && !near; k++) near = is(x, y - k) || is(x - 1, y - k) || is(x + 1, y - k);
          if (near) put(x, y, INK);
        }
      }
    }
    ctx.putImageData(img, 0, 0);
    return { canvas, places, scale };
  }

  // ---- behind the menus ----

  const SHOT_TIME = 15; // seconds in each room
  const SHOT_FADE = 1.2;
  const DRIFT = 4.5; // px a second
  const VEILS = 3; // pictures of the torchlight, for its flicker
  const DARKEST = 0.86;

  // The dungeon asleep: a state of its own on the same map, with a king resting in each of
  // its rooms and nobody else about. The run is not touched.
  function createScenery(map) {
    const scene = DS.createState(map);
    scene.doors = map.doors.map((d) => ({ ...d, open: false, sealed: false }));
    const views = [];
    for (const room of map.rooms) {
      const centre = { x: (room.x + room.w / 2) * DS.TILE, y: (room.y + room.h / 2) * DS.TILE };
      let best = null;
      for (let y = room.y; y < room.y + room.h; y++) {
        for (let x = room.x; x < room.x + room.w; x++) {
          const at = { x: (x + 0.5) * DS.TILE, y: (y + 0.5) * DS.TILE };
          const far = Math.hypot(at.x - centre.x, at.y - centre.y);
          if ((!best || far < best.far) && !DS.sim.boxBlocked(scene, at.x, at.y, { half: 15, kind: 'player' })) best = { ...at, far };
        }
      }
      if (best) {
        const king = DS.KINGS[views.length % DS.KINGS.length].id;
        DS.spawnEnemy(scene, 'boss', best.x, best.y, { king });
        views.push(best);
      }
    }
    if (!views.length) views.push(map.spawn);
    scene.player = null;
    return { scene, views };
  }

  // Darkness with holes where light falls: around each lamp {x, y, r}, in dithered steps.
  function buildVeil(w, h, lamps, flicker) {
    const { canvas, ctx } = newCanvas(w, h);
    const img = ctx.createImageData(w, h);
    const pixels = new Uint32Array(img.data.buffer);
    const shades = Array.from({ length: 8 }, (_, n) => {
      const light = n / 7;
      return new Uint32Array(Uint8Array.of(16 + light * 24, 17 + light * 6, 27 - light * 6, Math.round(255 * (DARKEST - 0.66 * light))).buffer)[0];
    });
    for (let y = 0, i = 0; y < h; y++) {
      for (let x = 0; x < w; x++, i++) {
        // A little light in the middle of the view, more by the lamps.
        const [mx, my] = [(x / w - 0.5) * 2, (y / h - 0.6) * 2];
        let light = 0.5 - 0.42 * Math.sqrt(mx * mx + my * my);
        for (const lamp of lamps) {
          const [dx, dy] = [x - lamp.x, y - lamp.y];
          const near = 1 - Math.sqrt(dx * dx + dy * dy) / (lamp.r * flicker);
          if (near > 0) light += near * 0.8;
        }
        const step = Math.floor(light * 7 + BAYER[(y & 3) * 4 + (x & 3)] / 16);
        pixels[i] = shades[Math.max(0, Math.min(7, step))];
      }
    }
    ctx.putImageData(img, 0, 0);
    return canvas;
  }

  // controls is {draw(ctx, viewW, bottom), height(viewW)}: the picture of the keys.
  DS.createMenuView = function (sprites, renderer, controls) {
    let place = null; // { map, scene, views }
    let slide = 0; // 0 on the title to 1 in the main menu: the king moves out from behind it

    // The last few pictures that depend on the size of the view.
    const made = new Map();
    function keep(name, make) {
      if (!made.has(name)) {
        if (made.size >= 12) made.clear();
        made.set(name, make());
      }
      return made.get(name);
    }

    const layoutOf = (menu, viewW, viewH) => layOut(menu, viewW, viewH, controls.height(viewW));

    function write(ctx, text, x, y, colour, scale = 1, shadow = INK) {
      ctx.save();
      ctx.translate(Math.floor(x), Math.floor(y));
      ctx.scale(scale, scale);
      DS.drawText(ctx, text, 0, 0, colour, shadow);
      ctx.restore();
    }
    const centred = (ctx, text, viewW, y, colour, scale = 1) => (
      write(ctx, text, middle(viewW, DS.textWidth(text) * scale), y, colour, scale));

    // The sleeping dungeon and the darkness over it.
    function scenery(ctx, menu, map, viewW, viewH, lamps) {
      if (!place || place.map !== map) place = { map, ...createScenery(map) };
      const { scene, views } = place;
      scene.time = menu.time;
      const n = Math.floor(menu.time / SHOT_TIME);
      const t = menu.time - n * SHOT_TIME;
      const at = views[n % views.length];
      const drift = (t - SHOT_TIME / 2) * DRIFT * (n % 2 ? -1 : 1);
      const side = viewW >= 300 ? slide * 0.34 : 0;
      const camera = {
        x: Math.round(at.x + drift - viewW * (0.5 + side)),
        y: Math.round(at.y + 6 - viewH * (viewH < 160 ? 0.78 : 0.72)),
      };
      renderer.draw(ctx, scene, camera, viewW, viewH, null);
      const flicker = Math.floor(menu.time * 6) % 4; // there and back
      const f = flicker === 3 ? 1 : flicker;
      const name = `veil ${viewW} ${viewH} ${f} ${lamps.map((l) => `${l.x},${l.y}`)}`;
      ctx.drawImage(keep(name, () => buildVeil(viewW, viewH, lamps, 0.94 + f * 0.05)), 0, 0);
      // From one room to the next through the dark, in steps.
      const shown = Math.min(1, t / SHOT_FADE, (SHOT_TIME - t) / SHOT_FADE);
      const dark = 1 - Math.floor(Math.max(0, shown) * 8) / 8;
      if (dark > 0) {
        ctx.globalAlpha = dark;
        ctx.fillStyle = INK;
        ctx.fillRect(0, 0, viewW, viewH);
        ctx.globalAlpha = 1;
      }
    }

    // Embers that rise slowly from the torches.
    function embers(ctx, time, lamps, big) {
      lamps.forEach((lamp, i) => {
        for (let n = 0; n < 5; n++) {
          const age = time * 0.22 + n * 0.2 + i * 0.1;
          const t = age % 1;
          const salt = Math.floor(age) * 7 + n + i * 50;
          const x = lamp.x + Math.round((hash(salt, 1) - 0.5) * 12 + Math.sin(t * 6 + n) * 5 * t);
          ctx.fillStyle = t < 0.3 ? GOLD : t < 0.65 ? '#f49a3a' : '#852c3f';
          ctx.fillRect(x, Math.round(lamp.y - 6 * big - t * 46), t < 0.4 ? big : 1, t < 0.4 ? big : 1);
        }
      });
    }

    function torch(ctx, { x, y }, n, time, big) {
      const flame = sprites[`flame${Math.floor(time * 8 + n * 1.7) % 4}`];
      ctx.drawImage(sprites.torch, x - 8 * big, y - 8 * big, 16 * big, 16 * big);
      ctx.drawImage(flame, x - 4 * big, y - 9 * big, flame.width * big, flame.height * big);
    }

    // Lettering and torches, and the dungeon behind them.
    function front(ctx, menu, map, layout, viewW, viewH) {
      const { y, h } = layout.logo;
      const maxW = Math.min(viewW - 6, Math.floor(viewW * 0.8), 640);
      const logo = keep(`logo ${maxW} ${h}`, () => ({ art: buildLogo(maxW, h) })).art;
      const lamps = [];
      let left = 0;
      let top = y;
      let big = 1;
      if (logo) {
        const { width, height } = logo.canvas;
        left = middle(viewW, width);
        top = y + middle(h, height);
        big = logo.scale >= 2.5 ? 2 : 1;
        const away = 5 + 8 * big;
        if (left > away + 5 * big) {
          for (const x of [left - away, left + width + away]) lamps.push({ x, y: top + (height >> 1), r: 60 + 34 * big });
        } else lamps.push({ x: viewW >> 1, y: top + (height >> 1), r: 90 });
      }
      scenery(ctx, menu, map, viewW, viewH, lamps);
      if (lamps.length === 2) {
        embers(ctx, menu.time, lamps, big);
        lamps.forEach((lamp, n) => torch(ctx, lamp, n, menu.time, big));
      }
      if (!logo) return;
      for (const p of logo.places) {
        // The plain words, in the shadow of the lettering.
        const scale = Math.max(1, Math.floor(Math.min(p.w / DS.textWidth(p.word), p.h / 6)));
        write(ctx, p.word, left + p.x + (p.w - DS.textWidth(p.word) * scale) / 2, top + p.y + (p.h - 5 * scale) / 2, INK, scale, null);
      }
      ctx.drawImage(logo.canvas, left, top);
    }

    function volumeBar(ctx, row, value, chosen) {
      const { x, y, h, step } = row.bar;
      for (let i = 0; i < MOST; i++) {
        const on = i < value;
        ctx.fillStyle = on ? (chosen ? '#f49a3a' : '#935f38') : '#33394f';
        ctx.fillRect(x + i * step, y, step - 1, h);
        if (!on) continue;
        ctx.fillStyle = chosen ? GOLD : '#c9924e';
        ctx.fillRect(x + i * step, y, step - 1, h > 6 ? 2 : 1);
      }
      const text = value ? String(value) : 'OFF';
      write(ctx, text, row.x + row.w - 4 - DS.textWidth(text), y + middle(h, 5), chosen ? PAPER : GREY);
    }

    // What stands at the right of a row: a message or the save.
    function detailOf(menu, id) {
      if (menu.note && id === (menu.note.text === 'COULD NOT LOAD' ? 'load' : 'save')) {
        return { texts: [menu.note.text], colour: menu.note.good ? '#72b8b4' : '#d4552c' };
      }
      if (id !== 'load') return null;
      if (!menu.info) return menu.note ? null : { texts: ['NO SAVE'], colour: FAINT };
      const { floor, hp } = menu.info;
      return { texts: [`FLOOR ${floor} - ${hp} HEART${hp === 1 ? '' : 'S'}`, `FLOOR ${floor}`], colour: menu.choice === id ? PAPER : GREY };
    }

    function drawRow(ctx, menu, row, big) {
      const chosen = menu.choice === row.id;
      const enabled = menu.enabled(row.id);
      const label = LABELS[row.id];
      if (chosen) {
        ctx.fillStyle = '#33394f';
        ctx.fillRect(row.x, row.y, row.w, row.h - 1);
        ctx.fillStyle = GOLD;
        ctx.fillRect(row.x, row.y, big, row.h - 1);
        // An arrowhead beside the words.
        const y = row.textY + 2 * big;
        for (let i = 0; i < 3 * big; i++) ctx.fillRect(row.textX - 5 * big + i, y - (3 * big - 1 - i) + (big >> 1), 1, (3 * big - 1 - i) * 2 + 1);
      }
      write(ctx, label, row.textX, row.textY, chosen ? GOLD : enabled ? PAPER : FAINT, big);
      if (row.bar) volumeBar(ctx, row, menu.volumes[row.id], chosen);
      const detail = detailOf(menu, row.id);
      if (!detail) return;
      const room = row.x + row.w - 4 - (row.textX + DS.textWidth(label) * big + 5);
      const text = detail.texts.find((t) => DS.textWidth(t) <= room);
      if (text) write(ctx, text, row.x + row.w - 4 - DS.textWidth(text), row.textY + middle(5 * big, 5), detail.colour);
    }

    // The best runs in columns, with the largest letters and the most words that fit.
    function table(ctx, runs, { x, y, w, rowH }, big, viewW) {
      if (!runs.length) {
        centred(ctx, 'NO RUNS YET', viewW, y + middle(rowH * PLACES, 5 * big), GREY, big);
        return;
      }
      const full = runs.map((run, i) => [String(i + 1), ...DS.runWords(run)]);
      const bare = runs.map((run, i) => [String(i + 1), String(run.floor), String(run.kills), DS.clockText(run.time)]);
      const [cells, scale, widths] = [[full, big], [full, 1], [bare, 1]]
        .map(([rows, size]) => [rows, size, rows[0].map((_, n) => Math.max(...rows.map((r) => DS.textWidth(r[n]))) * size)])
        .find(([, size, wide], i) => i === 2 || wide.reduce((a, b) => a + b) + 3 * 7 * size <= w);
      const gap = Math.floor((w - widths.reduce((a, b) => a + b)) / 3);
      cells.forEach((row, i) => {
        let left = x;
        row.forEach((text, n) => {
          // Kills and time end in line, place and floor begin in line.
          const right = n === 3 ? x + w : left + widths[n];
          const at = n < 2 ? left : right - DS.textWidth(text) * scale;
          write(ctx, text, at, y + i * rowH + middle(rowH, 5 * scale), i === 0 ? GOLD : n === 0 ? GREY : PAPER, scale);
          left += widths[n] + gap;
        });
      });
    }

    function panel(ctx, menu, layout, viewW) {
      const { x, y, w, h } = layout.panel;
      const { big } = layout;
      DS.drawBox(ctx, x, y, w, h, menu.asked ? '#d4552c' : GREY);
      if (layout.heading) {
        centred(ctx, layout.heading, viewW, y + 5, menu.asked ? PAPER : GOLD, big);
        ctx.fillStyle = '#852c3f';
        ctx.fillRect(x + 6, y + 5 * big + 8, w - 12, 1);
      }
      if (layout.table) table(ctx, menu.runs, layout.table, big, viewW);
      for (const row of layout.rows) drawRow(ctx, menu, row, big);
    }

    // map is what lies behind the title, the main menu and the best runs; the pause menu
    // goes over a game that is drawn already. pointer is where the mouse is, or null.
    function draw(ctx, menu, map, viewW, viewH, dt, pointer) {
      const layout = layoutOf(menu, viewW, viewH);
      ctx.save();
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      ctx.imageSmoothingEnabled = false;
      if (menu.screen === 'pause') {
        ctx.fillStyle = 'rgba(16,17,27,0.62)';
        ctx.fillRect(0, 0, viewW, viewH);
      } else {
        slide = menu.screen === 'title' ? 0 : Math.min(1, slide + dt / 1.4);
        front(ctx, menu, map, layout, viewW, viewH);
      }
      if (menu.screen === 'title') {
        // Breathes in steps.
        ctx.globalAlpha = [1, 1, 1, 0.8, 0.6, 0.8][Math.floor(menu.time * 3) % 6];
        centred(ctx, 'PRESS ANY KEY', viewW, Math.floor(viewH * (viewH < 160 ? 0.9 : 0.87)), PAPER, layout.big);
        ctx.globalAlpha = 1;
      } else {
        if (menu.screen === 'main') controls.draw(ctx, viewW, viewH - 4);
        panel(ctx, menu, layout, viewW);
      }
      if (pointer) ctx.drawImage(sprites.pointer, Math.floor(pointer.x), Math.floor(pointer.y));
      ctx.restore();
    }

    return {
      draw,
      targetAt: (menu, viewW, viewH, x, y) => targetAt(layoutOf(menu, viewW, viewH), x, y),
      // The volume that a drag at x sets, on its bar or past its ends.
      volumeAt(menu, viewW, viewH, id, x) {
        const row = layoutOf(menu, viewW, viewH).rows.find((r) => r.id === id);
        return row && row.bar ? valueAt(row.bar, x) : null;
      },
    };
  };
})();
