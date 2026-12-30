(function () {
  'use strict';
  const { test, assert, D, room, start } = Harness;
  const ORIGIN = { x: 0, y: 0 };
  const KEYS = { KeyW: 'up', KeyA: 'left', KeyS: 'down', KeyD: 'right' };
  const held = (inp) => {
    const t = inp.take(ORIGIN);
    return ['up', 'left', 'down', 'right'].filter((k) => t[k]).join('+');
  };

  // ---- keyboard ----
  for (const [code, dir] of Object.entries(KEYS)) {
    test(`input: ${code} is ${dir} until released`, () => {
      const inp = D.createInput();
      assert.eq(held(inp), '', 'before');
      assert.eq(inp.keyDown(code), true, 'keyDown handled');
      assert.eq(held(inp), dir, 'first take');
      assert.eq(held(inp), dir, 'second take');
      assert.eq(inp.keyUp(code), true, 'keyUp handled');
      assert.eq(held(inp), '', 'after');
    });
  }

  test('input: other keys are not handled', () => {
    const inp = D.createInput();
    for (const code of ['KeyQ', 'Space', 'Escape', 'F5', 'w', '', 'constructor', 'toString', '__proto__']) {
      assert.eq(inp.keyDown(code), false, `keyDown ${code}`);
      assert.eq(inp.keyUp(code), false, `keyUp ${code}`);
    }
    assert.eq(held(inp), '');
  });

  test('input: key repeat needs only one release', () => {
    const inp = D.createInput();
    for (let i = 0; i < 5; i++) inp.keyDown('KeyD');
    inp.keyUp('KeyD');
    assert.eq(held(inp), '');
  });

  test('input: keys are independent', () => {
    const inp = D.createInput();
    inp.keyDown('KeyW');
    inp.keyDown('KeyD');
    assert.eq(held(inp), 'up+right');
    inp.keyUp('KeyW');
    assert.eq(held(inp), 'right');
  });

  // ---- mouse ----
  test('input: each click is one shot, taken once', () => {
    const inp = D.createInput();
    assert.eq(inp.take(ORIGIN).shots, 0, 'before');
    inp.mouseDown(0);
    assert.eq(inp.take(ORIGIN).shots, 1, 'after a click');
    assert.eq(inp.take(ORIGIN).shots, 0, 'button still held');
    for (let i = 0; i < 4; i++) inp.mouseDown(0);
    assert.eq(inp.take(ORIGIN).shots, 4, 'four clicks between frames');
  });

  test('input: only button 0 fires', () => {
    const inp = D.createInput();
    for (const b of [1, 2, 3, 4]) inp.mouseDown(b);
    assert.eq(inp.take(ORIGIN).shots, 0);
  });

  test('input: aim is the mouse position plus the camera', () => {
    const inp = D.createInput();
    inp.mouseMove(30.5, 40.25);
    let t = inp.take({ x: 100, y: 200 });
    assert.same([t.aimX, t.aimY], [130.5, 240.25]);
    t = inp.take({ x: -10, y: -20 }); // the camera moved, the mouse did not
    assert.same([t.aimX, t.aimY], [20.5, 20.25]);
  });

  test('input: works before the first mouse move', () => {
    const s = start(room(9, 9, 4, 4));
    const inp = D.createInput();
    inp.mouseDown(0);
    D.step(s, inp.take(ORIGIN), 0.01);
    assert.ok(Number.isFinite(s.player.angle), 'angle');
    assert.eq(s.bullets.length, 1, 'bullets');
  });

  test('input: blur releases keys and drops shots', () => {
    const inp = D.createInput();
    Object.keys(KEYS).forEach((code) => inp.keyDown(code));
    inp.mouseDown(0);
    inp.blur();
    const t = inp.take(ORIGIN);
    assert.same([t.up, t.left, t.down, t.right, t.shots], [false, false, false, false, 0]);
    inp.keyDown('KeyA');
    inp.mouseDown(0);
    assert.eq(inp.take(ORIGIN).shots, 1, 'click after blur');
    assert.eq(held(inp), 'left', 'key after blur');
  });

  test('input: losing focus with a key held stops the player', () => {
    const s = start(room(41, 41, 20, 20));
    const inp = D.createInput();
    inp.keyDown('KeyD');
    D.step(s, inp.take(ORIGIN), 0.05);
    assert.near(s.player.x, 332, 1e-6, 'x while held');
    inp.blur();
    D.step(s, inp.take(ORIGIN), 0.05);
    assert.near(s.player.x, 332, 1e-6, 'x after blur');
    assert.eq(s.player.moving, false, 'moving');
  });

  // ---- camera ----
  const cam = (s, x, y, w, h) => {
    s.player.x = x;
    s.player.y = y;
    const c = D.cameraFor(s, w, h);
    assert.ok(Number.isInteger(c.x) && Number.isInteger(c.y), `camera ${c.x},${c.y} is not whole pixels`);
    return c;
  };
  const big = () => start(room(100, 60, 50, 30)); // 1600x960

  test('camera: centres on the player in whole pixels', () => {
    for (const [x, y, w, h] of [[800, 480, 426, 240], [800.4, 480.7, 427, 241], [633.33, 500.5, 401, 299]]) {
      const c = cam(big(), x, y, w, h);
      assert.near(c.x, x - w / 2, 1, 'x');
      assert.near(c.y, y - h / 2, 1, 'y');
    }
  });

  test('camera: stays inside the map', () => {
    for (const [x, y, wantX, wantY] of [[21, 21, 0, 0], [1579, 21, 1173, 0], [21, 939, 0, 719], [1579, 939, 1173, 719]]) {
      const c = cam(big(), x, y, 427, 241);
      assert.near(c.x, wantX, 0, `x for player ${x},${y}`);
      assert.near(c.y, wantY, 0, `y for player ${x},${y}`);
    }
  });

  test('camera: a map smaller than the view is centred', () => {
    const small = start(room(5, 5, 1, 1)); // 80x80
    const c = cam(small, 24, 24, 426, 241);
    assert.near(c.x, -173, 1, 'x');
    assert.near(c.y, -80.5, 1, 'y');
    const moved = cam(small, 56, 56, 426, 241);
    assert.near(moved.x, c.x, 0, 'x after moving');
  });

  test('camera: each axis is handled on its own', () => {
    const wide = start(room(100, 5, 50, 2)); // 1600x80
    const c = cam(wide, 800, 40, 400, 200);
    assert.near(c.x, 600, 1, 'x');
    assert.near(c.y, -60, 1, 'y');
  });

  test('camera: a map exactly the size of the view does not scroll', () => {
    const c = cam(start(room(5, 5, 1, 1)), 24, 24, 80, 80);
    assert.near(c.x, 0, 0, 'x');
    assert.near(c.y, 0, 0, 'y');
  });

  // ---- view ----
  test('view: scale and size follow the formula', () => {
    for (const [cssW, cssH, dpr, scale, w, h] of [
      [1920, 1080, 1, 4, 480, 270], [1280, 720, 1, 3, 427, 240], [800, 600, 1, 2, 400, 300],
      [852, 480, 1, 2, 426, 240], [1278, 500, 1, 3, 426, 167], [1277, 400, 1, 2, 639, 200],
      [500, 2000, 1, 8, 63, 250], [320, 240, 1, 2, 160, 120], [1920, 1080, 2, 9, 427, 240],
      [1536, 864, 1.25, 4, 480, 270], [1280, 720, 1.5, 4, 480, 270], [1000, 600, 1.25, 3, 417, 250],
      [1, 1, 1, 2, 1, 1], [0, 0, 1, 2, 1, 1],
    ]) {
      const v = D.viewFor(cssW, cssH, dpr);
      assert.same([v.scale, v.w, v.h], [scale, w, h], `viewFor(${cssW}, ${cssH}, ${dpr})`);
    }
  });

  test('view: odd sizes and display scaling keep whole square pixels that cover the window', () => {
    for (const dpr of [1, 1.25, 1.5, 1.75, 2]) {
      for (const [cssW, cssH] of [[1001, 701], [1366, 657], [333, 999], [2559, 1301], [7, 3]]) {
        const v = D.viewFor(cssW, cssH, dpr);
        const at = `viewFor(${cssW}, ${cssH}, ${dpr})`;
        for (const k of ['scale', 'w', 'h']) assert.ok(Number.isInteger(v[k]), `${at}.${k} is ${v[k]}`);
        assert.ok(v.scale >= 2, `${at}.scale is ${v.scale}`);
        // One device pixel of slack, as a fractional window size may be rounded.
        assert.between(v.w * v.scale - cssW * dpr, -1, v.scale + 1, `${at} width overshoot`);
        assert.between(v.h * v.scale - cssH * dpr, -1, v.scale + 1, `${at} height overshoot`);
      }
    }
  });

  test('view: pointer, camera and aim agree at any display scaling', () => {
    for (const dpr of [1, 1.25, 1.5]) {
      const v = D.viewFor(1001, 701, dpr);
      const s = big();
      const c = cam(s, 900.5, 300.25, v.w, v.h);
      const inp = D.createInput();
      // A world point 60 right of and 45 below the player, as the mouse sees it.
      inp.mouseMove(900.5 + 60 - c.x, 300.25 + 45 - c.y);
      D.step(s, inp.take(c), 0);
      assert.angle(s.player.angle, Math.atan2(45, 60), `dpr ${dpr}`);
    }
  });
})();
