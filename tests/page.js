// Runs js/main.js inside the test page, as often as wanted, with everything around it held in hand:
// frames come when a test asks for them, storage is a plain object, sounds are written down, and
// the words on the screen can be read. Harness.openPage() gives a fresh copy that has just loaded.
//
// What main.js, menu.js and hud.js must keep to for this to work:
// - words are drawn with DS.drawText (looked up on DS at each call), in every frame that shows them,
//   straight onto the canvas of the view; ctx.scale and ctx.translate are fine
// - time comes from the frames, not from timers or the clock; window sizes are read as fit() does
// - storage is window.localStorage; sound is what DS.createSound() returns, its methods called on it
(function () {
  'use strict';
  const { assert, D } = Harness;
  let active = null; // the copy that is running now: only it gets events and frames

  function within(page, fn) {
    const before = active;
    active = page;
    try { return fn(); } finally { active = before; }
  }

  // ---- what a copy sees of the window ----
  const realRaf = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (fn) => (active ? active.queue.push(fn) : realRaf(fn));

  function stand(target, name, value) {
    const own = Object.getOwnPropertyDescriptor(target, name)
      || Object.getOwnPropertyDescriptor(Object.getPrototypeOf(target), name);
    Object.defineProperty(target, name, {
      configurable: true,
      get: () => (active ? value(active) : own.get.call(target)),
      set() {},
    });
  }
  stand(window, 'innerWidth', (p) => p.width);
  stand(window, 'innerHeight', (p) => p.height);
  stand(window, 'devicePixelRatio', () => 1);
  stand(document, 'hidden', (p) => p.hidden);
  stand(document, 'visibilityState', (p) => (p.hidden ? 'hidden' : 'visible'));
  stand(window, 'localStorage', (p) => {
    if (p.storage instanceof Error) throw p.storage;
    return p.storage;
  });

  // A listener belongs to the copy that added it and hears nothing while another one runs.
  const { addEventListener, removeEventListener } = EventTarget.prototype;
  const wrapped = new WeakMap();
  EventTarget.prototype.addEventListener = function (type, fn, options) {
    const owner = active;
    if (!owner || !fn) return addEventListener.call(this, type, fn, options);
    if (!wrapped.has(fn)) {
      wrapped.set(fn, function (e) {
        if (active !== owner) return undefined;
        return typeof fn === 'function' ? fn.call(this, e) : fn.handleEvent(e);
      });
    }
    return addEventListener.call(this, type, wrapped.get(fn), options);
  };
  EventTarget.prototype.removeEventListener = function (type, fn, options) {
    return removeEventListener.call(this, type, (fn && wrapped.get(fn)) || fn, options);
  };

  // ---- the words on the screen ----
  window.DS = window.DS || {};
  let drawText = null;
  Object.defineProperty(window.DS, 'drawText', {
    configurable: true,
    enumerable: true,
    set(fn) { drawText = fn; },
    get: () => drawText && function (ctx, text, x, y, colour, ...rest) {
      if (active) {
        const m = ctx.getTransform();
        active.words.push({
          text: String(text), canvas: ctx.canvas, x: m.e + x * m.a, y: m.f + y * m.d, scale: m.a, colour, alpha: ctx.globalAlpha,
        });
      }
      return drawText.call(this, ctx, text, x, y, colour, ...rest);
    },
  });

  // ---- storage and sound to hand in ----

  // Like localStorage. fail.set, fail.get and fail.remove make its methods throw.
  function fakeStorage(entries) {
    const items = new Map(Object.entries(entries || {}));
    const fail = { set: false, get: false, remove: false };
    const guard = (on) => { if (on) throw new DOMException('storage says no', 'QuotaExceededError'); };
    return {
      fail,
      items,
      getItem(key) { guard(fail.get); return items.has(String(key)) ? items.get(String(key)) : null; },
      setItem(key, value) { guard(fail.set); items.set(String(key), String(value)); },
      removeItem(key) { guard(fail.remove); items.delete(String(key)); },
      clear() { items.clear(); },
      key: (i) => [...items.keys()][i] || null,
      get length() { return items.size; },
    };
  }

  // Writes down what is asked of it: calls is [[method, argument]].
  function fakeSound() {
    const calls = [];
    const sound = { calls };
    for (const name of ['unlock', 'play', 'music', 'volume', 'pause', 'suspend']) {
      sound[name] = (arg) => { calls.push([name, arg && typeof arg === 'object' ? { ...arg } : arg]); };
    }
    sound.last = (name) => (calls.filter((c) => c[0] === name).pop() || [])[1];
    sound.played = () => calls.filter((c) => c[0] === 'play').map((c) => c[1]);
    return sound;
  }

  // ---- a copy of the game ----

  const SAVE_KEY = 'dungeon-shooter.save';

  function createPage({ storage = fakeStorage(), width = 640, height = 400 }) {
    const page = {
      storage, width, height, hidden: false, queue: [], words: [], loadWords: [], clock: 1000, canvas: null, running: null,
    };
    const need = () => {
      assert.ok(page.running && page.running.state, 'main.js did not start');
      return page.running;
    };
    const view = () => D.viewFor(page.width, page.height, 1);

    // Runs one frame and returns how many callbacks were waiting.
    page.frame = (ms = 1000 / 60) => within(page, () => {
      const due = page.queue;
      page.queue = [];
      page.words = [];
      page.clock += ms;
      due.forEach((fn) => fn(page.clock));
      return due.length;
    });
    page.frames = (n, ms) => { for (let i = 0; i < n; i++) page.frame(ms); };

    // ---- keys and mouse: real events, sent to where a browser sends them ----
    page.send = (type, init, target) => within(page, () => {
      const Kind = /^key/.test(type) ? KeyboardEvent : /^pointer/.test(type) ? PointerEvent
        : /^(mouse|click|context)/.test(type) ? MouseEvent : Event;
      const e = new Kind(type, { bubbles: true, cancelable: true, ...init });
      (target || (/^key/.test(type) ? document.body : /^(pointer|mouse|click|context)/.test(type) ? page.canvas : window)).dispatchEvent(e);
      return e;
    });
    const KEY = { Escape: 'Escape', Enter: 'Enter', Space: ' ', ArrowUp: 'ArrowUp', ArrowDown: 'ArrowDown', ArrowLeft: 'ArrowLeft', ArrowRight: 'ArrowRight' };
    page.key = (type, code, init) => page.send(type, { code, key: KEY[code] || code.replace(/^Key/, '').toLowerCase(), ...init });
    // A key pressed and let go, and the frame after each.
    page.tap = (code) => {
      page.key('keydown', code);
      page.frame();
      page.key('keyup', code);
      page.frame();
    };
    // Pressed and let go between two frames.
    page.press = (code) => {
      page.key('keydown', code);
      page.key('keyup', code);
    };
    // (x, y) in view pixels.
    const at = (x, y) => ({ clientX: x * view().scale, clientY: y * view().scale, button: 0 });
    page.mouse = (what, x, y) => {
      const init = at(x, y);
      if (what === 'move') {
        page.send('pointermove', { ...init, buttons: page.held ? 1 : 0 });
        page.send('mousemove', { ...init, buttons: page.held ? 1 : 0 });
      } else if (what === 'down') {
        page.held = true;
        page.send('pointerdown', { ...init, buttons: 1 });
        page.send('mousedown', { ...init, buttons: 1 });
      } else {
        page.held = false;
        page.send('pointerup', init);
        page.send('mouseup', init);
        page.send('click', init);
      }
    };
    page.click = (x, y) => {
      page.mouse('move', x, y);
      page.mouse('down', x, y);
      page.frame();
      page.mouse('up', x, y);
      page.frame();
    };
    page.reset = () => Object.assign(page, { width, height }); // the size of the window
    page.blur = () => page.send('blur', { bubbles: false });

    // ---- reading the screen ----
    page.view = view;
    page.texts = () => {
      const { w, h } = view();
      return page.words.filter((t) => t.canvas.width === w && t.canvas.height === h && t.alpha > 0);
    };
    // All of it in the order drawn; a text drawn several times over, as for an outline, counts once.
    page.screen = () => page.texts().map((t) => t.text).filter((t, i, all) => t !== all[i - 1]).join(' ').replace(/ +/g, ' ');
    page.shows = (text) => page.screen().includes(text);
    page.find = (label) => page.texts().find((t) => t.text.trim() === label) || page.texts().find((t) => t.text.includes(label)) || null;
    // The middle of a label, in view pixels.
    page.at = (label) => {
      const t = page.find(label);
      assert.ok(t, `'${label}' is not on the screen, which says: ${page.screen()}`);
      return { x: t.x + (D.textWidth(t.text) * t.scale) / 2, y: t.y + 2.5 * t.scale };
    };
    page.hover = (label) => {
      const { x, y } = page.at(label);
      page.mouse('move', x, y);
      page.frame();
    };
    page.choose = (label) => {
      const { x, y } = page.at(label);
      page.click(x, y);
    };

    // ---- getting somewhere ----
    page.inQuestion = () => page.shows('THIS DELETES YOUR SAVE') || page.shows('UNSAVED PROGRESS IS LOST');
    // Runs frames until the game goes on: a card covers it for a moment after each change of floor.
    page.settle = () => {
      const s = need().state;
      for (let i = 0, going = 0; going < 2; i++) {
        assert.ok(i < 300, `the game stands still for 5 s; the screen says: ${page.screen()}`);
        const { time } = s;
        page.frame(going ? undefined : 40); // quickly through a card
        going = s.time > time ? going + 1 : 0;
      }
      return s;
    };
    page.toMainMenu = () => {
      need();
      page.blur();
      page.frame();
      for (let i = 0; i < 20; i++) {
        if (page.inQuestion()) page.choose('YES');
        else if (page.shows('NEW GAME')) return;
        else if (page.shows('PRESS ANY KEY')) page.tap('Enter');
        else if (page.shows('RESUME')) page.choose('MAIN MENU');
        else {
          page.frames(20, 50); // a card, or the moment after death in which keys do nothing
          page.tap('Escape');
        }
      }
      assert.fail(`no way to the main menu; the screen says: ${page.screen()}`);
    };
    // A fresh run without a save, past its card. Returns the state.
    page.newRun = () => {
      page.toMainMenu();
      page.running.store.clear();
      page.choose('NEW GAME');
      if (page.inQuestion()) page.choose('YES'); // the menu had already looked for a save
      return page.settle();
    };
    // From wherever it is to a run that is being played, whichever that is.
    page.play = () => {
      const s = need().state;
      page.blur();
      page.frame();
      if (page.shows('RESUME')) page.tap('Escape');
      const menu = page.inQuestion() || page.shows('NEW GAME') || page.shows('PRESS ANY KEY');
      return s.mode === 'play' && !menu ? page.settle() : page.newRun();
    };
    // Play without anyone about, and the pause menu over it.
    page.calm = () => {
      const s = page.play();
      Object.assign(s, { enemies: [], enemyBullets: [], pickups: [], hazards: [], stairs: null });
      s.player.hp = s.player.maxHp;
      page.frame();
      return s;
    };
    page.pause = () => {
      const s = page.calm();
      page.tap('Escape');
      assert.ok(page.shows('RESUME'), `no pause menu after Esc; the screen says: ${page.screen()}`);
      return s;
    };
    page.saved = () => page.storage.getItem(SAVE_KEY) !== null;
    return page;
  }

  const realTimer = window.setTimeout.bind(window);

  // options: storage (an Error makes localStorage throw it), width, height in CSS pixels, and
  // sound: 'real' for the game's own createSound.
  function openPage(options = {}) {
    const page = createPage(options);
    const old = document.getElementById('game');
    if (old) old.removeAttribute('id');
    page.canvas = document.createElement('canvas');
    page.canvas.id = 'game';
    page.canvas.style.cssText = 'display:block;position:absolute;left:0;top:0;z-index:-1';
    document.body.appendChild(page.canvas);
    const { createSound } = window.DS;
    if (options.sound !== 'real') {
      page.sound = fakeSound();
      window.DS.createSound = () => page.sound;
    }
    window.DS.running = undefined;
    // Nothing else happens until the script has run: the tests wait for it.
    return new Promise((resolve) => {
      const script = document.createElement('script');
      script.src = '../js/main.js';
      script.onload = resolve;
      script.onerror = resolve;
      active = page;
      document.body.appendChild(script);
    }).then(() => {
      active = null;
      if (createSound) window.DS.createSound = createSound;
      else delete window.DS.createSound;
      page.loadWords = page.words;
      page.running = window.DS.running || null;
      assert.ok(page.running && page.running.state, 'main.js did not start');
      return page;
    });
  }

  // Is this picture the card between floors? One dark colour over nearly all of it, unlike a dungeon however dim, and something bright on it.
  function assertCard(data, where) {
    const colours = new Map();
    const pixels = new Uint32Array(data.buffer);
    for (const v of pixels) colours.set(v, (colours.get(v) || 0) + 1);
    const light = (v) => (v & 255) * 0.3 + ((v >> 8) & 255) * 0.59 + ((v >> 16) & 255) * 0.11;
    const [ground, count] = [...colours].reduce((a, b) => (b[1] > a[1] ? b : a));
    assert.ok(count >= pixels.length * 0.75, `${where}: no card, the commonest colour covers ${((count / pixels.length) * 100).toFixed(0)}%`);
    assert.ok(light(ground) < 60, `${where}: the card is not dark`);
    assert.ok([...colours.keys()].some((v) => light(v) > 110), `${where}: no text on the card`);
  }

  // One copy for all the tests of a browser that do not need their own.
  let shared = null;
  const sharedPage = () => {
    if (!shared) shared = openPage();
    return shared.then((page) => {
      page.reset(); // whatever a failed test left behind
      page.storage.fail.set = false;
      page.hidden = false;
      return page;
    });
  };

  Object.assign(Harness, { openPage, sharedPage, fakeStorage, fakeSound, assertCard, SAVE_KEY, realTimer });
})();
