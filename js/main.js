// The page: canvas size, keyboard and mouse, the frame loop, the controls hint, and what
// ties the game, its menus, the save and the sound together.
(function () {
  'use strict';
  const DS = window.DS;
  const canvas = document.getElementById('game');
  const screen = canvas.getContext('2d', { alpha: false });
  const low = document.createElement('canvas'); // one canvas pixel per game pixel
  const lowCtx = low.getContext('2d', { alpha: false });

  // One state and one renderer for the whole session: floors, doors and restarts
  // change the state in place.
  const state = DS.createRun({ seed: Math.floor(Math.random() * 4294967296) });
  const sprites = DS.bakeSprites();
  const renderer = DS.createRenderer(state, sprites);
  const hud = DS.createHud(sprites);
  const input = DS.createInput();
  // Even looking at the storage can fail, where it is blocked.
  let storage = null;
  try { storage = window.localStorage; } catch { /* the game goes on without saves */ }
  const store = DS.createStore(storage);
  const board = DS.createBoard(storage);
  const sound = DS.createSound();

  // ---- window size ----
  let view = null;
  let seen = '';
  let dpr = 1;
  let camera = { x: 0, y: 0 };
  let mouse = null; // last mouse position in CSS pixels
  const pointer = { x: 0, y: 0 }; // the same in view pixels

  function aim() {
    if (mouse) {
      pointer.x = (mouse.x * dpr) / view.scale;
      pointer.y = (mouse.y * dpr) / view.scale;
    } else {
      // Until the mouse moves, aim a little to the right of the player.
      pointer.x = state.player.x - camera.x + 48;
      pointer.y = state.player.y - camera.y;
    }
    input.mouseMove(pointer.x, pointer.y);
  }

  // Checked every frame: display scaling can change without a resize event.
  function fit() {
    const size = `${window.innerWidth},${window.innerHeight},${window.devicePixelRatio}`;
    if (size === seen) return;
    seen = size;
    dpr = window.devicePixelRatio || 1;
    const deviceW = Math.max(1, Math.round(window.innerWidth * dpr));
    const deviceH = Math.max(1, Math.round(window.innerHeight * dpr));
    view = DS.viewFor(window.innerWidth, window.innerHeight, dpr);
    canvas.width = deviceW;
    canvas.height = deviceH;
    canvas.style.width = `${deviceW / dpr}px`;
    canvas.style.height = `${deviceH / dpr}px`;
    low.width = view.w;
    low.height = view.h;
    // Resizing a canvas turns smoothing back on.
    screen.imageSmoothingEnabled = false;
    lowCtx.imageSmoothingEnabled = false;
    camera = DS.cameraFor(state, view.w, view.h);
    aim();
  }
  fit(); // before any listener: a click can arrive before the first frame

  // ---- input ----
  // Which spell of play or of a menu each key went down in. A key that is held on into the
  // next one repeats there, but was never pressed there.
  const pressedIn = new Map();
  let spell = 0;
  function press(e) {
    if (!e.repeat) pressedIn.set(e.code, spell);
    return !e.repeat || !pressedIn.has(e.code) || pressedIn.get(e.code) === spell;
  }
  // Between play and a menu: nothing held or waiting goes along.
  function changeHands() {
    spell++;
    input.blur();
  }

  const trackMouse = (e) => {
    mouse = { x: e.clientX, y: e.clientY };
    aim();
  };
  const plain = (e) => !e.ctrlKey && !e.metaKey && !e.altKey;
  window.addEventListener('keydown', (e) => {
    if (!plain(e)) return;
    const own = press(e);
    if (!e.repeat) sound.unlock();
    if (menu.screen === 'title') {
      if (!e.repeat) menu.open('main');
      if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
    } else if (menu.screen) {
      // A repeat of a key that was pressed before the menu came still must not scroll the page.
      if (own ? menu.key(e.code, e.repeat) : e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
    } else if (e.code === 'Escape' || e.code === 'KeyP') {
      if (!e.repeat) callMenu(e.code === 'Escape');
      e.preventDefault();
    } else if (e.code === 'Space') {
      // Never claimed by the input, so it is kept from scrolling the page here. A repeat
      // is not a press: after a blur the input no longer knows that Space is held.
      if (!e.repeat) input.keyDown(e.code);
      e.preventDefault();
    } else if (own && input.keyDown(e.code)) e.preventDefault();
  });
  window.addEventListener('keyup', (e) => {
    // Always release, even with Ctrl down, or the key would stick.
    if (input.keyUp(e.code) && plain(e)) e.preventDefault();
  });
  window.addEventListener('mousemove', (e) => {
    trackMouse(e);
    if (!menu.screen) return;
    if (!(e.buttons & 1)) menu.release(); // let go outside the window
    const id = menu.dragging();
    if (id) menu.drag(menuView.volumeAt(menu, view.w, view.h, id, pointer.x));
    else menu.hover(underMouse());
  });
  window.addEventListener('mouseup', (e) => { if (e.button === 0) menu.release(); });
  window.addEventListener('mousedown', (e) => {
    trackMouse(e);
    sound.unlock();
    if (!menu.screen) input.mouseDown(e.button);
    else if (e.button !== 0) return;
    else if (menu.screen === 'title') menu.open('main');
    else menu.press(underMouse());
  });
  window.addEventListener('contextmenu', (e) => e.preventDefault());
  window.addEventListener('blur', () => {
    input.blur();
    menu.release();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) input.blur();
    sound.suspend(document.hidden);
  });
  // Another tab has saved, or its player has died.
  window.addEventListener('storage', () => { if (menu.screen) menu.refresh(); });

  // ---- controls hint ----
  const MOUSE = [
    '..aaaaaaa..',
    '.auuuaggga.',
    'auuuuagggga',
    'auuuuagggga',
    'aaaaaaaaaaa',
    'aghhhhhhgga',
    'aghhhhhhgga',
    'aghhhhhhgga',
    'afgggggggfa',
    '.afgggggfa.',
    '..aaaaaaa..',
  ];
  const INK = { a: '#10111b', f: '#6c7689', g: '#a5afb8', h: '#d8ddd6', u: '#d4552c' };

  function buildHint() {
    const art = document.createElement('canvas');
    art.width = 192;
    art.height = 27;
    const ctx = art.getContext('2d');
    const rect = (x, y, w, h, colour) => {
      ctx.fillStyle = colour;
      ctx.fillRect(x, y, w, h);
    };
    const word = (text, x, y) => DS.drawText(ctx, text, x, y, INK.h);
    const key = (c, x, y, w = 13) => {
      rect(x + 1, y, w - 2, 13, INK.a);
      rect(x, y + 1, w, 11, INK.a);
      rect(x + 1, y + 1, w - 2, 11, INK.f);
      rect(x + 1, y + 1, w - 2, 9, INK.h);
      DS.drawText(ctx, c, x + Math.floor((w - DS.textWidth(c)) / 2), y + 3, INK.a, null);
    };
    key('W', 13, 0);
    key('A', 0, 13);
    key('S', 13, 13);
    key('D', 26, 13);
    word('MOVE', 44, 17);
    MOUSE.forEach((row, j) => [...row].forEach((c, i) => {
      if (c !== '.') rect(84 + i, 14 + j, 1, 1, INK[c]);
    }));
    word('AIM', 100, 12);
    word('SHOOT', 100, 20);
    key('SPACE', 133, 13, 30);
    word('TAKE', 166, 12);
    word('STAIRS', 166, 20);
    key('ESC', 133, 0, 30);
    word('MENU', 166, 3);
    return art;
  }
  const hint = buildHint();
  const HINT_SPLIT = 128; // moving and shooting to the left of it, the other keys to the right
  const controls = {
    height: (viewW) => (viewW < hint.width + 2 ? 2 * hint.height + 3 : hint.height),
    draw(ctx, viewW, bottom) {
      const { width: w, height: h } = hint;
      if (viewW >= w + 2) {
        ctx.drawImage(hint, Math.floor((viewW - w) / 2), bottom - h);
        return;
      }
      // Too narrow: one part above the other.
      const left = Math.floor((viewW - HINT_SPLIT) / 2);
      ctx.drawImage(hint, 0, 0, HINT_SPLIT, h, left, bottom - 2 * h - 3, HINT_SPLIT, h);
      ctx.drawImage(hint, HINT_SPLIT, 0, w - HINT_SPLIT, h, Math.floor((viewW - w + HINT_SPLIT) / 2), bottom - h, w - HINT_SPLIT, h);
    },
  };
  const HINT_TIME = 1.6; // seconds that it stays once the player has acted
  let hintLeft = HINT_TIME;
  let acted = false;

  function drawHint() {
    if (hintLeft <= 0 || dead) return; // in a low view it would lie on what the death screen says
    // Fade in four steps, in keeping with the rest of the art.
    lowCtx.globalAlpha = Math.max(0, Math.min(1, Math.ceil((hintLeft / 0.8) * 4) / 4));
    controls.draw(lowCtx, view.w, view.h - 8);
    lowCtx.globalAlpha = 1;
  }

  // ---- menus, saves and sound ----
  let savedAt = state.time; // the time in the run when it began, or was last saved or loaded
  let kept = false; // was it ever saved, or loaded?
  let fresh = false; // is this another run, that needs the card?
  let menuNext = false; // Esc under the card: the pause menu comes when play starts
  let dead = false;

  function begin(isKept) {
    savedAt = state.time;
    kept = isKept;
    dead = false; // or a death in the first step would not count as one
    fresh = true;
    menuNext = false;
    hud.reset();
    menu.close();
    changeHands();
  }

  const menu = DS.createMenu({
    info: () => store.info(),
    best: () => board.list(),
    // Another tab can have wiped or replaced the save of this run.
    hasProgress: () => state.time !== savedAt || (kept && !store.holdsMine()),
    save() {
      const saved = store.save(state);
      if (saved) {
        savedAt = state.time;
        kept = true;
      }
      return saved;
    },
    load() {
      if (!store.load(state)) return false;
      begin(true);
      return true;
    },
    newGame() {
      store.clear();
      DS.newRun(state, Math.floor(Math.random() * 4294967296));
      hintLeft = HINT_TIME;
      acted = false;
      begin(false);
    },
    resume() {
      menu.close();
      changeHands();
    },
    quit() { menu.open('main'); },
    volume(volumes) {
      sound.volume(volumes);
      store.saveSettings(volumes);
    },
    sound: (name) => sound.play(name),
  }, store.settings());
  const menuView = DS.createMenuView(sprites, renderer, controls);
  const underMouse = () => menuView.targetAt(menu, view.w, view.h, pointer.x, pointer.y);
  sound.volume({ ...menu.volumes });

  function openMenu(screen) {
    menu.open(screen);
    changeHands();
  }

  // Esc or P in the game.
  function callMenu(isEsc) {
    if (card || fresh || state.map !== map) menuNext = true;
    else if (state.mode !== 'dead') openMenu('pause');
    else if (isEsc && state.deadTime >= DS.CFG.restartDelay) openMenu('main');
  }

  // Tells the sound only what is new.
  let song;
  let hushed = false;
  function setMusic() {
    const paused = menu.screen === 'pause';
    if (paused !== hushed) sound.pause(paused);
    hushed = paused;
    if (menu.screen === 'title') return; // no sound is allowed yet
    let next = 'floor';
    if (menu.screen === 'main' || menu.screen === 'best') next = 'menu';
    else if (state.mode === 'dead') next = null;
    else if (state.doors.some((d) => d.sealed) && state.enemies.some((e) => e.type === 'boss')) next = 'boss';
    if (next !== song) sound.music(next);
    song = next;
  }

  let ended = null; // the last run that ended in death: { run, place, best }

  // In the same frame as the player's life the save goes, and the run is put on the board.
  // A new run after a death begins without anything to lose.
  function watchDeath() {
    const now = state.mode === 'dead';
    if (now && !dead) {
      store.clear();
      const run = DS.runOf(state);
      const place = board.add(run);
      ended = { run, place, best: board.list()[0] || null };
    }
    if (!now && dead) {
      savedAt = state.time;
      kept = false;
    }
    dead = now;
  }

  menu.open('title');
  DS.running = { state, menu, sound, store, board };

  // ---- the card between floors ----
  // Painting a new map takes a moment. A card covers it: it is on the screen before the
  // painting starts, no game time passes and no press counts under it, and then it fades.
  const CARD_TIME = 0.5; // seconds that it stays at least, painting included
  const CARD_FRAMES = 2; // shown before the painting starts
  const FADE_TIME = 0.4;
  const FADE_STEPS = 8;
  let map = state.map; // the one that is painted, or will be under the card
  let card = null; // { age, frames } while it is up
  let fade = 1; // from 0 when the card starts to fade to 1 when it is gone

  function underCard(dt) {
    input.take(camera); // dropped; keys that are held stay held
    if (card.frames === CARD_FRAMES) {
      camera = DS.cameraFor(state, view.w, view.h);
      renderer.draw(lowCtx, state, camera, view.w, view.h, pointer);
    }
    card.frames++;
    card.age += dt;
    hud.card(lowCtx, state.floor, view.w, view.h, 1);
    if (card.frames <= CARD_FRAMES || card.age < CARD_TIME) return;
    card = null;
    fade = 0;
  }

  // ---- loop ----
  let last = null;
  function frame(now) {
    requestAnimationFrame(frame); // first, so one failed frame cannot end the game
    const dt = last === null ? 0 : (now - last) / 1000;
    last = now;
    fit();
    if (!card && !fresh && state.map === map) {
      if (menu.screen) inMenu(dt);
      else play(dt);
    }
    if (fresh || state.map !== map) {
      map = state.map;
      fresh = false;
      card = { age: -dt, frames: 0 }; // the time before this frame does not count
    }
    if (card) underCard(dt);
    setMusic();
    screen.drawImage(low, 0, 0, view.w * view.scale, view.h * view.scale);
  }

  const clamped = (dt) => Math.min(Math.max(dt, 0), DS.CFG.maxDt);

  function inMenu(dt) {
    const t = clamped(dt);
    menu.tick(t);
    if (menu.screen === 'pause') drawGame(null);
    menuView.draw(lowCtx, menu, state.map, view.w, view.h, t, mouse && pointer);
  }

  // The game as it stands.
  function drawGame(at) {
    camera = DS.cameraFor(state, view.w, view.h);
    if (!mouse) aim();
    renderer.draw(lowCtx, state, camera, view.w, view.h, at);
    hud.draw(lowCtx, state, view.w, view.h, ended);
  }

  function play(dt) {
    const t = clamped(dt);
    if (menuNext) {
      menuNext = false;
      fade = 1;
      openMenu('pause');
      inMenu(0);
      return;
    }
    if (!mouse) aim();
    const actions = input.take(camera);
    // Pressed after the last picture of the card, so still under it.
    if (fade === 0) Object.assign(actions, { shots: 0, action: false });
    acted = acted || actions.shots > 0 || actions.up || actions.down || actions.left || actions.right;
    DS.step(state, actions, dt);
    watchDeath();
    for (const name of state.sounds) sound.play(name);
    if (state.map !== map) return; // the card comes instead
    drawGame(pointer);
    if (acted) hintLeft -= t;
    drawHint();
    if (fade < 1) {
      // In steps, in keeping with the rest of the art.
      hud.card(lowCtx, state.floor, view.w, view.h, 1 - (Math.floor(fade * FADE_STEPS) + 1) / (FADE_STEPS + 1));
      fade = Math.min(1, fade + Math.max(t, 0.001) / FADE_TIME);
    }
  }
  requestAnimationFrame(frame);
})();
