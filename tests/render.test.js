(function () {
  'use strict';
  const { test, assert, D, room, start } = Harness;
  const frames = (name, n) => Array.from({ length: n }, (_, i) => name + i);
  const PLAYER = [...frames('playerDown', 4), ...frames('playerUp', 4), ...frames('playerSide', 4)];
  const OTHER = ['gun', 'bullet', 'flash', ...frames('puff', 3), 'crosshair'];
  let baked = null;
  const sprites = () => baked || (baked = D.bakeSprites());

  // ---- sprites ----
  test('palette: 1 to 32 colours written as #rrggbb', () => {
    assert.ok(Array.isArray(D.PALETTE), 'PALETTE is not an array');
    assert.between(D.PALETTE.length, 1, 32, 'colours');
    for (const c of D.PALETTE) assert.ok(/^#[0-9a-f]{6}$/i.test(c), `bad colour ${c}`);
  });

  test('sprites: every required name exists', () => {
    const missing = [...PLAYER, ...OTHER].filter((n) => !D.SPRITES[n]);
    assert.same(missing, [], 'missing sprites');
  });

  test('sprites: rows are equal in length and not empty', () => {
    for (const [name, rows] of Object.entries(D.SPRITES)) {
      assert.ok(Array.isArray(rows) && rows.length > 0 && rows[0].length > 0, `${name} is empty`);
      rows.forEach((r, i) => assert.eq(r.length, rows[0].length, `${name} row ${i} length`));
      assert.ok(/[^.]/.test(rows.join('')), `${name} is fully transparent`);
    }
  });

  test('sprites: player frames are 16x16', () => {
    for (const name of PLAYER) {
      const rows = D.SPRITES[name];
      assert.ok(rows, `${name} is missing`);
      assert.same([rows[0].length, rows.length], [16, 16], name);
    }
  });

  test('sprites: the walk changes between frames', () => {
    for (const name of ['playerDown', 'playerUp', 'playerSide']) {
      const looks = new Set(frames(name, 4).map((n) => (D.SPRITES[n] || []).join('\n')));
      assert.ok(looks.size >= 2, `${name} frames are all the same`);
    }
  });

  test('sprites: enough 16x16 tile sprites for the map characters', () => {
    // Tile names are up to the artist. S is floor, which leaves 12 characters.
    const tiles = Object.entries(D.SPRITES).filter(([n, r]) => ![...PLAYER, ...OTHER].includes(n)
      && r.length === 16 && r[0].length === 16);
    assert.ok(tiles.length >= 12, `only ${tiles.length} tile sprites`);
  });

  test('bake: one canvas per sprite at its own size', () => {
    const b = sprites();
    for (const [name, rows] of Object.entries(D.SPRITES)) {
      assert.ok(b[name] instanceof HTMLCanvasElement, `${name} is not a canvas`);
      assert.same([b[name].width, b[name].height], [rows[0].length, rows.length], `${name} size`);
    }
  });

  test('bake: pixels are transparent for "." and otherwise solid palette colours', () => {
    const b = sprites();
    const palette = new Set(D.PALETTE.map((c) => parseInt(c.slice(1), 16)));
    const colourOf = new Map();
    for (const [name, rows] of Object.entries(D.SPRITES)) {
      const w = rows[0].length;
      const px = b[name].getContext('2d').getImageData(0, 0, w, rows.length).data;
      for (let i = 0; i < w * rows.length; i++) {
        const key = rows[Math.floor(i / w)][i % w];
        const where = `${name} pixel ${i % w},${Math.floor(i / w)}`;
        if (key === '.') {
          assert.eq(px[i * 4 + 3], 0, `${where} alpha`);
          continue;
        }
        assert.eq(px[i * 4 + 3], 255, `${where} alpha`);
        const rgb = px[i * 4] * 65536 + px[i * 4 + 1] * 256 + px[i * 4 + 2];
        assert.ok(palette.has(rgb), `${where} is not a palette colour`);
        if (!colourOf.has(key)) colourOf.set(key, rgb);
        assert.eq(rgb, colourOf.get(key), `${where}: colour of key '${key}'`);
      }
    }
  });

  // ---- facing ----
  test('facing: one direction per 90-degree quadrant', () => {
    const q = Math.PI / 4 - 0.01;
    for (const [centre, want] of [[0, 'right'], [Math.PI / 2, 'down'], [-Math.PI / 2, 'up']]) {
      for (const d of [-q, 0, q]) assert.eq(D.facing(centre + d), want, `angle ${centre + d}`);
    }
    for (const a of [Math.PI, Math.PI - q, -Math.PI, -Math.PI + q]) assert.eq(D.facing(a), 'left', `angle ${a}`);
  });

  // ---- drawing ----
  const FAR = { x: 3, y: 3 };
  function painter(state, w, h) {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingEnabled = false;
    const renderer = D.createRenderer(state, sprites());
    return (camera, pointer) => {
      ctx.clearRect(0, 0, w, h);
      renderer.draw(ctx, state, camera, w, h, pointer || FAR);
      return ctx.getImageData(0, 0, w, h);
    };
  }
  function colours(img) {
    const set = new Set();
    for (let i = 0; i < img.data.length; i += 4) {
      if (img.data[i + 3]) set.add(img.data[i] * 65536 + img.data[i + 1] * 256 + img.data[i + 2]);
    }
    return set.size;
  }
  // Number of pixels that differ inside a rectangle (default: everywhere).
  function diff(a, b, x0, y0, w, h) {
    let n = 0;
    for (let y = y0 || 0; y < (h ? y0 + h : a.height); y++) {
      for (let x = x0 || 0; x < (w ? x0 + w : a.width); x++) {
        const i = (y * a.width + x) * 4;
        if (a.data[i] !== b.data[i] || a.data[i + 1] !== b.data[i + 1] || a.data[i + 2] !== b.data[i + 2]
          || a.data[i + 3] !== b.data[i + 3]) n++;
      }
    }
    return n;
  }

  test('draw: works at all four corners of the dungeon', () => {
    const s = start();
    const draw = painter(s, 426, 240);
    for (const x of [0, s.map.width - 426]) {
      for (const y of [0, s.map.height - 240]) {
        assert.ok(colours(draw({ x, y })) > 1, `view at ${x},${y} is blank`);
      }
    }
  });

  test('draw: works from the spawn camera', () => {
    const s = start();
    assert.ok(colours(painter(s, 426, 240)(D.cameraFor(s, 426, 240))) > 1, 'blank');
  });

  test('draw: works when the map is smaller than the view, and in a 1x1 view', () => {
    const s = start(['##T##', '#S~.#', '#####']);
    assert.ok(colours(painter(s, 426, 240)(D.cameraFor(s, 426, 240))) > 1, 'blank');
    painter(s, 1, 1)(D.cameraFor(s, 1, 1), { x: 0, y: 0 });
  });

  test('draw: every map character except void has its own look', () => {
    const at = (ch) => {
      const s = start(['#######', '#S....#', `#...${ch}.#`, '#.....#', '#######']);
      return painter(s, 112, 80)({ x: 0, y: 0 });
    };
    const floor = at('.');
    for (const ch of '#TPCB~,mbr=') assert.ok(diff(floor, at(ch), 64, 32, 16, 16) > 0, `'${ch}' looks like '.'`);
  });

  test('draw: the same state gives the same picture', () => {
    const s = start(room(12, 8, 2, 2));
    const draw = painter(s, 192, 128);
    const first = draw({ x: 0, y: 0 });
    assert.eq(diff(first, draw({ x: 0, y: 0 })), 0, 'changed pixels');
  });

  test('draw: water and torches animate over time', () => {
    for (const [name, rows] of [['water', ['######', '#S.~~#', '#..~~#', '######']],
      ['torch', ['###T##', '#S...#', '#....#', '######']]]) {
      const s = start(rows);
      const draw = painter(s, 96, 64);
      s.time = 0;
      const first = draw({ x: 0, y: 0 });
      let changed = false;
      for (let t = 0.05; t < 10 && !changed; t += 0.05) {
        s.time = t;
        changed = diff(first, draw({ x: 0, y: 0 })) > 0;
      }
      assert.ok(changed, `${name} never changes`);
    }
  });

  test('draw: torches give warm light and the dark stays readable', () => {
    // One torch above tile column 3; the far floor is 32 tiles away.
    const rows = room(40, 6, 20, 2);
    rows[0] = `###T${'#'.repeat(36)}`;
    const s = start(rows);
    const img = painter(s, 640, 96)({ x: 0, y: 0 }, { x: 320, y: 90 });
    const mean = (x0) => {
      const sum = [0, 0, 0];
      for (let y = 16; y < 48; y++) {
        for (let x = x0; x < x0 + 48; x++) {
          for (let c = 0; c < 3; c++) sum[c] += img.data[(y * 640 + x) * 4 + c] / (48 * 32);
        }
      }
      return sum;
    };
    const near = mean(32);
    const far = mean(560);
    const total = (c) => c[0] + c[1] + c[2];
    assert.ok(total(near) > total(far), `near ${near} is not brighter than far ${far}`);
    assert.ok(near[0] - near[2] > far[0] - far[2], `near ${near} is not warmer than far ${far}`);
    assert.ok(Math.max(...far) > 5, `far floor is black: ${far}`);
  });

  test('draw: shows the player, crosshair, bullets and effects', () => {
    const s = start(room(20, 12, 4, 5)); // 320x192, player 72,88
    const draw = painter(s, 320, 192);
    const zero = { x: 0, y: 0 };
    const base = draw(zero);
    assert.ok(diff(base, draw(zero, { x: 250, y: 60 }), 240, 50, 20, 20) > 0, 'no crosshair at the pointer');

    s.bullets = [{ x: 200, y: 100, vx: 260, vy: 0, life: 1 }];
    assert.ok(diff(base, draw(zero), 188, 88, 24, 24) > 0, 'no bullet');
    s.bullets = [];
    for (const [type, life] of [['flash', 0.06], ['puff', 0.25]]) {
      s.effects = [{ type, x: 200, y: 100, angle: 0, age: 0, life }];
      assert.ok(diff(base, draw(zero), 188, 88, 24, 24) > 0, `no ${type}`);
    }
    s.effects = [];
    s.player.x = 200;
    assert.ok(diff(base, draw(zero), 192, 80, 16, 16) > 0, 'no player');
  });

  test('draw: copes with every angle, walk time and effect age', () => {
    const s = start(room(20, 12, 4, 5));
    const draw = painter(s, 320, 192);
    for (let i = -16; i <= 16; i++) {
      s.player.angle = (i / 16) * Math.PI;
      s.player.moving = i % 2 === 0;
      s.player.walkTime = (i + 16) * 0.37;
      const t = (i + 16) / 32; // 0..1
      s.effects = [{ type: 'flash', x: 150, y: 90, angle: s.player.angle, age: 0.06 * t, life: 0.06 },
        { type: 'puff', x: 200, y: 90, angle: s.player.angle, age: 0.25 * t, life: 0.25 }];
      draw({ x: 0, y: 0 }, { x: 160 + i * 20, y: 90 });
    }
  });
})();
