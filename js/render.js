// Draws a state. Reads it and never changes it; every animation follows
// state.time, so the same state always gives the same picture. The one thing kept from
// the pictures before is when a door was seen to shut, because it then shakes.
//
// The dungeon and its torchlight are painted into map-sized canvases, once for each map: a
// new one in the state is painted over the last, so the canvases never grow in number.
// A frame copies the visible part of those, adds doors, pickups and actors, multiplies the
// light in, and puts glowing things on top.
(function () {
  'use strict';
  const DS = window.DS = window.DS || {};
  const T = 16;

  const VOID = '#10111b';
  // Light by band, from the dungeon's own gloom to right beside a flame.
  // The scene is multiplied by these, so white would leave it unchanged.
  const LIGHT = [
    [86, 98, 142], [122, 112, 134], [170, 130, 120], [214, 152, 114], [248, 176, 118], [255, 196, 128],
  ];
  const BANDS = LIGHT.length - 1;
  const TORCH_RADIUS = 92;
  const TORCH_REACH = TORCH_RADIUS * 1.06; // flicker included
  const FLICKER_FRAMES = 4;
  const FLICKER_RATE = 7;
  const FLAME_RATE = 9;
  const WATER_FRAMES = 4;
  const WATER_RATE = 2.5;
  const WALK_RATE = 8; // walk frames per second
  const TURNS = 48; // stored rotations of the gun and muzzle flash
  const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

  DS.facing = function (angle) {
    const quadrant = Math.round(angle / (Math.PI / 2));
    return ['right', 'down', 'left', 'up'][((quadrant % 4) + 4) % 4];
  };

  function makeCanvas(w, h) {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    return { canvas, ctx };
  }

  // Repeatable number in [0, 1) for a tile.
  function hash(x, y, salt) {
    let v = Math.imul(x + 1, 374761393) ^ Math.imul(y + 1, 668265263) ^ Math.imul(salt + 1, 1440662683);
    v = Math.imul(v ^ (v >>> 13), 1274126177);
    return ((v ^ (v >>> 16)) >>> 0) / 4294967296;
  }
  const pick = (names, x, y, salt) => names[Math.floor(hash(x, y, salt) * names.length)];
  const series = (name, n) => Array.from({ length: n }, (_, i) => name + i);

  const FLOORS = series('floor', 6);
  const CRACKED = series('cracked', 4);
  const MOSSY = series('mossy', 3);
  const BONES = series('bones', 3);
  const CAPS = series('wallCap', 3);
  const ROCKS = series('rock', 2);
  const FACES = series('wallFace', 4);
  // ---- actors ----
  const DARK = [128, 124, 158]; // least light on a sleeping enemy
  const RIM = [188, 178, 196]; // least light on a waking one
  const FULL = [255, 255, 255];
  const PALE = [255, 247, 210]; // a hit
  const VIEWS = { down: 'Down', up: 'Up', right: 'Side', left: 'Side' };
  const FEET = { bat: 4, boss: 10 }; // from centre to feet; the rest stand like the player
  const SPEEDS = { bat: 14, skeleton: 7, boss: 6 }; // frames per second
  const GLOWS = ['#b86ae6', '#ffd768', '#fff7d2', '#d4552c']; // eyes, crown and spells
  const VIOLET = [[0, 0, 0], [132, 96, 176], [168, 116, 214], [196, 144, 240], [216, 172, 255], [236, 204, 255]];
  const EMBER = [[0, 0, 0], [150, 92, 88], [204, 112, 78], [240, 138, 74], [255, 164, 88], [255, 196, 128]];
  const COOL = [[0, 0, 0], [96, 122, 164], [112, 160, 190], [140, 196, 214], [176, 224, 232], [216, 244, 246]];
  const VENOM = [[0, 0, 0], [92, 124, 118], [100, 160, 112], [120, 196, 120], [156, 226, 146], [200, 246, 184]];

  // ---- kings ----
  const KING_ART = new Map([['archer', 'bossArcher'], ['caller', 'bossCaller'], ['storm', 'bossStorm'],
    ['inferno', 'bossInferno'], ['emperor', 'bossEmperor']]); // any other is the skeleton king
  // For each move: the pose in its tell, the pose in its act and the light on it.
  const MOVES = {
    charge: { tell: 'Crouch', act: 'run', lamp: 'fire' },
    ring: { tell: 'Raise', act: 'Raise', lamp: 'cast' },
    volley: { tell: 'Aim', act: 'Aim', lamp: 'magic' },
    dash: { tell: 'Crouch', act: 'run', lamp: 'magic' },
    summon: { tell: 'Raise', act: 'Raise', lamp: 'cast' },
    spiral: { tell: 'Raise', act: 'Raise', lamp: 'cast' },
    strikes: { tell: 'Raise', act: 'Raise', lamp: 'flash' },
    blink: { tell: 'Crouch', act: 'Raise', lamp: 'magic' },
    slam: { tell: 'Crouch', act: 'Raise', lamp: 'fire' },
    wave: { tell: 'Aim', act: 'Aim', lamp: 'cast' },
  };
  const LEAP_HEIGHT = 36;
  // Where the inferno king burns, from between his feet: on both shoulders and the helm.
  const FIRES = { Down: [[-15, -23], [15, -23], [0, -31]], Up: [[-15, -23], [15, -23], [0, -31]], Side: [[-10, -23], [3, -31]] };
  const SHAKE = 0.3; // seconds that a door shakes after it shuts

  // The move that a king shows or makes now, or null when he walks.
  const moveOf = (e) => ({ windup: 'charge', cast: 'ring', charge: 'charge' }[e.mode]
    || ((e.mode === 'tell' || e.mode === 'act') && Object.hasOwn(MOVES, e.move) ? e.move : null));
  const isAngry = (e) => e.hp <= e.maxHp / 2;
  // How far a tell has come, 0 to 1; -1 when there is none.
  function tellShare(e) {
    if (!['windup', 'cast', 'tell'].includes(e.mode) || !moveOf(e)) return -1;
    const time = DS.BOSS_CFG[moveOf(e)].tell * (e.mode === 'tell' && isAngry(e) ? DS.BOSS_CFG.angryTell : 1);
    return Math.min(1, Math.max(0, e.modeTime || 0) / time);
  }
  // Height above the ground in a leap.
  function liftOf(e) {
    if (e.type !== 'boss' || !e.awake || e.mode !== 'act' || e.move !== 'slam') return 0;
    const t = Math.min(1, Math.max(0, e.modeTime || 0) / DS.BOSS_CFG.slam.leap);
    return Math.round(4 * t * (1 - t) * LEAP_HEIGHT);
  }

  // Marks on the ground where something is about to hit: rim and filling.
  const MARKS = { strike: [[255, 215, 104], [184, 106, 230]], slam: [[244, 154, 58], [212, 85, 44]] };
  const MARK_STEPS = 12;
  const SHOCK_COLOURS = [[255, 247, 210], [255, 215, 104], [216, 221, 214], [165, 175, 184], [108, 118, 137]];

  // ---- upgrades ----
  // How each element colours a bullet: sprite suffix, lamp, and the trail from near to far.
  const PLAIN = { suffix: '', lamp: 'bullet', trail: ['#f49a3a', '#d4552c', '#852c3f'] };
  const ELEMENTS = {
    fire: { suffix: 'Fire', lamp: 'fire', trail: ['#ffd768', '#f49a3a', '#d4552c'] },
    frost: { suffix: 'Frost', lamp: 'frost', trail: ['#72b8b4', '#317386', '#1d4b63'] },
    poison: { suffix: 'Poison', lamp: 'poison', trail: ['#3dab78', '#1f6b58', '#446639'] },
  };
  // The glow of one on the ground: its lamp and medal, and its motes. The rest shine gold.
  const GOLD_GLOW = ['Gold', '#ffd768'];
  const GLOW_OF = new Map([
    ...['heavy', 'crit', 'close', 'sniper', 'last', 'fire', 'boom'].map((id) => [id, ['Ember', '#f49a3a']]),
    ...['frost', 'homing'].map((id) => [id, ['Cool', '#72b8b4']]),
    ['poison', ['Venom', '#3dab78']],
  ]);
  // An ailing enemy keeps its shading but takes these colours, dark to light.
  const AILING = {
    ice: [[20, 49, 73], [29, 75, 99], [49, 115, 134], [114, 184, 180], [216, 221, 214]],
    sick: [[40, 67, 47], [40, 67, 47], [68, 102, 57], [114, 145, 66], [205, 192, 156]],
  };
  // The simulation does not limit effects, so only the newest of each kind are drawn.
  const MAX_ARCS = 40;
  const MAX_BLASTS = 24;
  const MAX_OTHERS = 60;
  const CROWD = 60; // from this many bullets on, neighbours share a light
  const ARC_JOINT = 7; // px between the corners of an arc
  const BLAST_FRAMES = 6;
  const BLAST_COLOURS = [[255, 247, 210], [255, 215, 104], [244, 154, 58], [212, 85, 44], [133, 44, 63]];

  const GRAND = new Set(['bolt', 'shock', 'smoke', 'rise']); // from the moves of kings, so there are few

  const PROPS = { C: 'crate', B: 'barrel', P: 'pillar' };

  const isWall = (ch) => ch === '#' || ch === 'T';
  const isSolid = (ch) => isWall(ch) || ch === ' ';

  // ---- the still dungeon ----

  // sheetAt(n) gives the nth canvas for this map.
  function createTiles(map, sprites, sheetAt) {
    const at = (x, y) => (map.grid[y] && map.grid[y][x]) || ' ';
    const isWet = (x, y) => {
      const ch = at(x, y);
      if (ch === '~' || ch === '=') return true;
      return ch === 'P' && [at(x - 1, y), at(x + 1, y), at(x, y - 1), at(x, y + 1)].filter((c) => c === '~').length >= 2;
    };
    // A wall shows its bricks where the ground below it is open.
    const isFace = (x, y) => isWall(at(x, y)) && !isSolid(at(x, y + 1));
    const eachTile = (fn) => {
      for (let y = 0; y < map.rows; y++) for (let x = 0; x < map.cols; x++) fn(x, y, at(x, y));
    };

    // With base, a finished picture of another water frame, only the water is painted.
    function paint(ctx, waterFrame, base) {
      const draw = (name, x, y) => ctx.drawImage(sprites[name], x * T, y * T);
      const shade = (x, y, dx, dy, w, h, alpha) => {
        ctx.fillStyle = `rgba(10,10,24,${alpha})`;
        ctx.fillRect(x * T + dx, y * T + dy, w, h);
      };

      function faceName(x, y) {
        const below = [1, 2, 3].map((d) => at(x, y + d));
        if (at(x, y) === 'T') return FACES[0];
        if (below.includes('r') && (x + y) % 2 === 0) return 'wallFaceBanner';
        const roll = hash(x, y, 1);
        const damp = below.includes('m') || at(x - 1, y + 1) === 'm' || at(x + 1, y + 1) === 'm';
        if (roll < (damp ? 0.75 : 0.06)) return 'wallFaceMossy';
        if (roll > 0.94) return 'wallFaceGrate';
        if (roll > 0.88) return 'wallFaceChain';
        if (roll > 0.8) return 'wallFaceCracked';
        return pick(FACES, x, y, 2);
      }

      function wall(x, y) {
        const face = isFace(x, y);
        let deep = true;
        for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) if (!isSolid(at(x + i, y + j))) deep = false;
        if (deep) {
          draw(pick(ROCKS, x, y, 3), x, y);
          return;
        }
        draw(face ? faceName(x, y) : pick(CAPS, x, y, 4), x, y);
        const north = !isSolid(at(x, y - 1));
        const west = !isSolid(at(x - 1, y));
        const east = !isSolid(at(x + 1, y));
        if (west) draw('edgeW', x, y);
        else if (!face && isFace(x - 1, y)) draw('edgeWLow', x, y);
        if (east) draw('edgeE', x, y);
        else if (!face && isFace(x + 1, y)) draw('edgeELow', x, y);
        if (north) draw('edgeN', x, y);
        else {
          if (!west && !isSolid(at(x - 1, y - 1))) draw('cornerNW', x, y);
          if (!east && !isSolid(at(x + 1, y - 1))) draw('cornerNE', x, y);
        }
        if (at(x, y) === 'T') draw(face ? 'torch' : 'brazier', x, y);
      }

      function water(x, y) {
        draw(`water${waterFrame}`, x, y);
        if (at(x, y - 1) === '=') draw('bridgeShade', x, y);
        const north = !isWet(x, y - 1);
        const south = !isWet(x, y + 1);
        const west = !isWet(x - 1, y);
        const east = !isWet(x + 1, y);
        if (south) draw('shoreS', x, y);
        if (north) draw('shoreN', x, y);
        if (west) draw('shoreW', x, y);
        if (east) draw('shoreE', x, y);
        // Join the kerb around inner corners.
        const join = (name, sx, sy, w, h) => ctx.drawImage(sprites[name], sx, sy, w, h, x * T + sx, y * T + sy, w, h);
        if (!north && !west && !isWet(x - 1, y - 1)) join('shoreN', 0, 0, 3, 5);
        if (!north && !east && !isWet(x + 1, y - 1)) join('shoreN', 13, 0, 3, 5);
        if (!south && !west && !isWet(x - 1, y + 1)) join('shoreS', 0, 13, 3, 3);
        if (!south && !east && !isWet(x + 1, y + 1)) join('shoreS', 13, 13, 3, 3);
      }

      function bridge(x, y) {
        const open = (i, j) => at(x + i, y + j) === '~';
        const vertical = (open(-1, 0) || open(1, 0)) && !open(0, -1) && !open(0, 1);
        draw(pick(series(vertical ? 'bridgeV' : 'bridgeH', 2), x, y, 5), x, y);
        if (vertical) {
          if (open(-1, 0)) draw('railW', x, y);
          if (open(1, 0)) draw('railE', x, y);
        } else {
          if (open(0, -1)) draw('railN', x, y);
          if (open(0, 1)) draw('railS', x, y);
        }
      }

      function rug(x, y) {
        const open = (i, j) => at(x + i, y + j) !== 'r';
        const [n, s, w, e] = [open(0, -1), open(0, 1), open(-1, 0), open(1, 0)];
        draw('rug', x, y);
        if (w) draw('rugW', x, y);
        if (e) draw('rugE', x, y);
        if (n) draw('rugN', x, y);
        if (s) draw('rugS', x, y);
        if (n && w) draw('rugNW', x, y);
        if (n && e) draw('rugNE', x, y);
        if (s && w) draw('rugSW', x, y);
        if (s && e) draw('rugSE', x, y);
      }

      function ground(x, y, ch) {
        if (isWet(x, y) && ch !== '=') water(x, y);
        else if (ch === '=') bridge(x, y);
        else if (ch === 'r') rug(x, y);
        else if (ch === ',') draw(pick(CRACKED, x, y, 6), x, y);
        else if (ch === 'm') draw(pick(MOSSY, x, y, 7), x, y);
        else draw(pick(FLOORS, x, y, 8), x, y);
        if (ch === 'b') draw(pick(BONES, x, y, 9), x, y);
      }

      // Short shadows from whatever stands above or to the left.
      function shadows(x, y) {
        const above = at(x, y - 1);
        const left = at(x - 1, y);
        if (isSolid(above)) {
          shade(x, y, 0, 0, T, 3, 0.5);
          shade(x, y, 0, 3, T, 2, 0.26);
          if (isSolid(left) && hash(x, y, 10) < 0.4) draw('web', x, y);
          else if (isSolid(at(x + 1, y)) && hash(x, y, 11) < 0.4) draw('webRight', x, y);
        } else if (PROPS[above] && !isWet(x, y)) {
          shade(x, y, 1, 0, 14, 2, 0.45);
          shade(x, y, 3, 2, 11, 1, 0.25);
        }
        if (isSolid(left)) shade(x, y, 0, 0, 2, T, 0.3);
      }

      function prop(x, y, ch) {
        if (PROPS[ch]) draw(PROPS[ch], x, y);
        if (at(x, y + 1) === 'P') draw('pillarTop', x, y);
      }

      if (base) {
        ctx.drawImage(base, 0, 0);
        eachTile((x, y, ch) => {
          if (!isWet(x, y) || ch === '=') return;
          water(x, y);
          shadows(x, y);
          prop(x, y, ch);
        });
        return;
      }
      ctx.fillStyle = VOID;
      ctx.fillRect(0, 0, map.width, map.height);
      eachTile((x, y, ch) => {
        if (ch === ' ') return;
        if (isWall(ch)) {
          wall(x, y);
          return;
        }
        ground(x, y, ch);
        shadows(x, y);
      });
      eachTile(prop);
    }

    const hasWater = map.grid.some((row) => row.includes('~') || row.includes('='));
    const layers = [];
    for (let f = 0; f < (hasWater ? WATER_FRAMES : 1); f++) {
      const { canvas, ctx } = sheetAt(f);
      paint(ctx, f, layers[0]);
      layers.push(canvas);
    }
    return { layers, at, isFace };
  }

  // ---- light ----

  const NUDGES = BAYER.map((n) => (n / 15 - 0.5) * 0.5);

  // Writes light (0 to 1 for each pixel) as flat colour bands with a dithered seam. The
  // lowest band is left clear on request.
  function bandImage(ctx, w, h, values, clear, colours = LIGHT) {
    const img = ctx.createImageData(w, h);
    const pixels = new Uint32Array(img.data.buffer);
    const packed = new Uint32Array(Uint8Array.from(colours.flatMap((c) => [...c, 255])).buffer);
    if (!clear) pixels.fill(packed[0]);
    for (let y = 0, i = 0; y < h; y++) {
      for (let x = 0; x < w; x++, i++) {
        const value = values[i];
        if (!(value > 0)) continue;
        const band = Math.floor(value * (BANDS + 0.6) + NUDGES[(y & 3) * 4 + (x & 3)]);
        if (band > 0) pixels[i] = packed[band < BANDS ? band : BANDS];
      }
    }
    ctx.putImageData(img, 0, 0);
  }

  // A round light that can be laid over the baked torchlight.
  function lamp(radius, strength, colours) {
    const size = radius * 2;
    const { canvas, ctx } = makeCanvas(size, size);
    const values = Float64Array.from({ length: size * size }, (_, i) => (
      strength * (1 - Math.hypot((i % size) + 0.5 - radius, Math.floor(i / size) + 0.5 - radius) / radius)));
    bandImage(ctx, size, size, values, true, colours);
    return canvas;
  }

  function createTorchlight(map, at, isFace, sheetAt) {
    const { width, height } = map;
    const frames = map.torches.length ? FLICKER_FRAMES : 1;
    const values = Array.from({ length: frames }, () => new Float32Array(width * height));
    // How strongly each tile soaks up light passing through it.
    const cost = Float32Array.from(map.grid.join(''), (ch) => (isSolid(ch) ? 9 : ch === 'P' ? 1.6 : ch === 'C' || ch === 'B' ? 0.5 : 0));

    // Props and walls in the rectangle from the map's corner to before each tile.
    const { cols, rows } = map;
    const things = new Int32Array((cols + 1) * (rows + 1));
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        things[(y + 1) * (cols + 1) + x + 1] = things[(y + 1) * (cols + 1) + x] + things[y * (cols + 1) + x + 1]
          - things[y * (cols + 1) + x] + (cost[y * cols + x] ? 1 : 0);
      }
    }
    // Is the whole rectangle of tiles with these corners empty?
    const clear = (ax, ay, bx, by) => {
      const [left, right] = ax < bx ? [ax, bx + 1] : [bx, ax + 1];
      const [top, bottom] = (ay < by ? [ay, by + 1] : [by, ay + 1]).map((y) => y * (cols + 1));
      return things[bottom + right] - things[bottom + left] - things[top + right] + things[top + left] === 0;
    };

    map.torches.forEach((torch, n) => {
      const tx = Math.floor(torch.x / T);
      const ty = Math.floor(torch.y / T);
      // The flame hangs just in front of its wall, on the open side.
      const [ox, oy] = [[0, 1], [0, -1], [1, 0], [-1, 0]].find(([i, j]) => !isSolid(at(tx + i, ty + j))) || [0, 0];
      const lx = torch.x + ox * 10;
      const ly = torch.y + oy * 10;
      const reach = values.map((_, f) => TORCH_RADIUS * (1 + (hash(n, f, 20) - 0.5) * 0.12));
      const x0 = Math.max(0, Math.floor(lx - TORCH_REACH));
      const x1 = Math.min(width, Math.ceil(lx + TORCH_REACH));
      const y0 = Math.max(0, Math.floor(ly - TORCH_REACH));
      const y1 = Math.min(height, Math.ceil(ly + TORCH_REACH));
      const [fx, fy] = [Math.floor(lx / T), Math.floor(ly / T)];
      const lightTile = (col, row) => {
        const solid = cost[row * cols + col] === 9;
        // Bricks are lit as if by the floor at their foot.
        const face = solid && isFace(col, row);
        const open = clear(col, row, fx, fy); // nothing stands in the way of the flame
        const right = Math.min(x1, (col + 1) * T);
        const bottom = Math.min(y1, (row + 1) * T);
        for (let y = Math.max(y0, row * T); y < bottom; y++) {
          const dy = y + 0.5 - ly;
          const py = face ? (row + 1) * T + 1 : y + 0.5;
          for (let x = Math.max(x0, col * T); x < right; x++) {
            const dx = x + 0.5 - lx;
            const straight = Math.sqrt(dx * dx + dy * dy); // Math.hypot is many times slower
            if (straight >= TORCH_REACH) continue;
            const blocked = open ? 0 : inTheWay(x + 0.5, py, solid && !face, TORCH_REACH - straight);
            const distance = straight + blocked;
            if (distance >= TORCH_REACH) continue;
            const i = y * width + x;
            for (let f = 0; f < frames; f++) {
              const v = 1 - distance / reach[f];
              if (v > values[f][i]) values[f][i] = v;
            }
          }
        }
      };
      // Walks from a place towards the flame and adds up what is in the way, until it is enough.
      const inTheWay = (px, py, inWall, enough) => {
        const steps = Math.ceil(Math.sqrt((px - lx) * (px - lx) + (py - ly) * (py - ly)) / 3);
        let blocked = 0;
        let ownWall = inWall ? 18 : 0; // light creeps over the top of a wall
        for (let s = 1; s < steps && blocked < enough; s++) {
          const tileX = Math.floor((px + (lx - px) * s / steps) / T);
          const tileY = Math.floor((py + (ly - py) * s / steps) / T);
          const c = cost[tileY * cols + tileX];
          if (!c) continue;
          if (ownWall > 0 && c === 9) {
            ownWall -= 3;
            blocked += 2;
          } else blocked += c * 3;
        }
        return blocked;
      };
      for (let row = Math.floor(y0 / T); row * T < y1; row++) {
        for (let col = Math.floor(x0 / T); col * T < x1; col++) lightTile(col, row);
      }
    });

    return values.map((value, f) => {
      const { canvas, ctx } = sheetAt(WATER_FRAMES + f);
      bandImage(ctx, width, height, value, false);
      return canvas;
    });
  }

  // ---- turning sprites ----

  // Turns a sprite about (0, pivotY) by whole pixels, so its edges stay hard.
  // Past vertical it is flipped, which keeps the gun's grip pointing down.
  function turnedFrames(sprite, pivotY, outline) {
    const size = 2 * (Math.ceil(Math.hypot(sprite.width, sprite.height)) + 2);
    const mid = size / 2;
    const src = sprite.getContext('2d').getImageData(0, 0, sprite.width, sprite.height).data;
    const frames = [];
    for (let n = 0; n < TURNS; n++) {
      const angle = (n / TURNS) * Math.PI * 2;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      const flip = cos < -1e-9 ? -1 : 1;
      const { canvas, ctx } = makeCanvas(size, size);
      const img = ctx.createImageData(size, size);
      const filled = new Uint8Array(size * size);
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          const dx = x + 0.5 - mid;
          const dy = y + 0.5 - mid;
          const sx = Math.floor(dx * cos + dy * sin + 1e-6);
          const sy = Math.floor((dy * cos - dx * sin) * flip + pivotY + 1e-6);
          if (sx < 0 || sy < 0 || sx >= sprite.width || sy >= sprite.height) continue;
          const from = (sy * sprite.width + sx) * 4;
          if (!src[from + 3]) continue;
          img.data.set(src.subarray(from, from + 4), (y * size + x) * 4);
          filled[y * size + x] = 1;
        }
      }
      if (outline) {
        for (let y = 1; y < size - 1; y++) {
          for (let x = 1; x < size - 1; x++) {
            const i = y * size + x;
            if (!filled[i] && (filled[i - 1] || filled[i + 1] || filled[i - size] || filled[i + size])) {
              img.data.set([16, 17, 27, 255], i * 4);
            }
          }
        }
      }
      ctx.putImageData(img, 0, 0);
      frames.push(canvas);
    }
    return (angle) => frames[((Math.round((angle / (Math.PI * 2)) * TURNS) % TURNS) + TURNS) % TURNS];
  }

  function mirrored(sprite) {
    const { canvas, ctx } = makeCanvas(sprite.width, sprite.height);
    ctx.scale(-1, 1);
    ctx.drawImage(sprite, -sprite.width, 0);
    return canvas;
  }

  // What is needed to light a sprite that must read in the dark: a stencil of the light
  // that falls on it at least, in which its glowing parts are fully lit, and a
  // pale copy for hits. Kept per set of sprites, facing right and left. Each is made when
  // it is first needed, as few are ever seen in one fight.
  const litArt = new WeakMap();
  function artFor(sprites) {
    if (litArt.has(sprites)) return litArt.get(sprites);
    const glows = new Set(GLOWS.map((c) => parseInt(c.slice(1), 16)));
    const outline = parseInt(VOID.slice(1), 16);
    // Sprites are read through one canvas made for reading, which is much faster.
    const reader = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    const recolour = (sprite, colourOf) => {
      reader.canvas.width = sprite.width; // clears it too
      reader.canvas.height = sprite.height;
      reader.drawImage(sprite, 0, 0);
      const img = reader.getImageData(0, 0, sprite.width, sprite.height);
      const { canvas, ctx } = makeCanvas(sprite.width, sprite.height);
      for (let i = 0; i < img.data.length; i += 4) {
        if (!img.data[i + 3]) continue;
        const c = colourOf((img.data[i] << 16) | (img.data[i + 1] << 8) | img.data[i + 2]);
        if (c) img.data.set(c, i);
      }
      ctx.putImageData(img, 0, 0);
      return canvas;
    };
    const ailing = (ramp) => (rgb) => {
      if (rgb === outline || glows.has(rgb)) return null;
      const bright = ((rgb >> 16) * 0.3 + ((rgb >> 8) & 255) * 0.59 + (rgb & 255) * 0.11) / 256;
      return ramp[Math.min(4, Math.floor(bright * 5.2))];
    };
    const KINDS = {
      pale: (rgb) => (rgb === outline ? null : PALE),
      asleep: (rgb) => (glows.has(rgb) ? RIM : DARK),
      awake: (rgb) => (glows.has(rgb) ? FULL : RIM),
      full: () => FULL,
      ice: ailing(AILING.ice),
      sick: ailing(AILING.sick),
    };
    const made = new Map();
    // kind is 'image' for the sprite itself, or one of the above.
    const art = (name, side, kind) => {
      const key = `${name} ${side} ${kind}`;
      let canvas = made.get(key);
      if (!canvas) {
        const image = side === 'left' ? mirrored(sprites[name]) : sprites[name];
        canvas = kind === 'image' ? image : recolour(image, KINDS[kind]);
        made.set(key, canvas);
      }
      return canvas;
    };
    litArt.set(sprites, art);
    return art;
  }

  function kingPose(e, king, view, side, beat) {
    const t = Math.max(0, e.modeTime || 0);
    const move = moveOf(e);
    const share = tellShare(e);
    const name = king + view;
    if (!move) return { name: name + ((beat + (e.moving ? 1 : 0)) % 4), side, dx: 0, dy: 0 };
    const { tell, act } = MOVES[move];
    if (share < 0) return { name: name + (act === 'run' ? Math.floor(t * 16) % 4 : act), side, dx: 0, dy: -liftOf(e) };
    const pose = { name: name + tell, side, dx: 0, dy: 0 };
    const shake = Math.floor(t * 24) % 2;
    if (tell === 'Raise') pose.dy = -Math.min(2, Math.round(share * 4));
    else if (tell === 'Aim' || move === 'charge') {
      // Leans away from where the shots, or he himself, will go.
      pose.dx = (move === 'charge' ? shake : 0) - Math.round(Math.cos(e.angle) * share * 3);
      pose.dy = -Math.round(Math.sin(e.angle) * share * 3);
    } else pose.dx = shake;
    return pose;
  }

  // The sprite and offset for an enemy at this moment.
  function poseOf(e, time) {
    const facing = DS.facing(e.angle);
    const side = facing === 'left' ? 'left' : 'right';
    const phase = (e.id || 0) * 0.37;
    if (!e.awake) return { name: `${KING_ART.get(e.king) || e.type}Sleep`, side: 'right', dx: 0, dy: 0 };
    const beat = Math.floor((e.moving ? e.walkTime : 0) * (SPEEDS[e.type] || 0));
    if (e.type === 'boss') {
      const view = VIEWS[facing];
      const king = KING_ART.get(e.king);
      if (king) return kingPose(e, king, view, side, beat);
      const t = Math.max(0, e.modeTime || 0);
      if (e.mode === 'windup') {
        // He rears back, away from where he will charge, and shakes.
        const back = Math.min(4, Math.round(t * 10));
        const shake = Math.floor(t * 24) % 2;
        return { name: `boss${view}Windup`, side, dx: shake - Math.round(Math.cos(e.angle) * back), dy: -Math.round(Math.sin(e.angle) * back) };
      }
      if (e.mode === 'cast') return { name: `boss${view}Cast`, side, dx: 0, dy: -Math.min(2, Math.round(t * 8)) };
      const stride = e.mode === 'charge' ? Math.floor(t * 16) : beat + (e.moving ? 1 : 0);
      return { name: `boss${view}${stride % 4}`, side, dx: 0, dy: 0 };
    }
    if (e.type === 'skeleton') return { name: `skeleton${VIEWS[facing]}${(beat + (e.moving ? 1 : 0)) % 4}`, side, dx: 0, dy: 0 };
    if (e.type === 'bat') {
      // Wings never rest, and it bobs as it beats them.
      const flap = Math.floor((time + phase) * SPEEDS.bat) % 4;
      return { name: `bat${flap}`, side, dx: 0, dy: [0, -1, -2, -1][flap] };
    }
    // A slime gathers itself for 0.4 s of each second, then leaps.
    const hop = (Number.isFinite(e.clock) ? e.clock : time + phase) % 1;
    return { name: `slime${hop < 0.08 ? 0 : hop < 0.4 ? 1 : hop < 0.85 ? 2 : 3}`, side, dx: 0, dy: 0 };
  }

  // Frames of a blast that ends at this radius: a disc of fire that opens into a
  // ragged ring, then breaks up.
  function blastFrames(radius, colours) {
    const size = radius * 2 + 1;
    return Array.from({ length: BLAST_FRAMES }, (_, n) => {
      const t = n / (BLAST_FRAMES - 1);
      const { canvas, ctx } = makeCanvas(size, size);
      const img = ctx.createImageData(size, size);
      const outer = radius * (0.4 + 0.6 * Math.sqrt(t));
      const thick = Math.max(2, radius * 0.32 * (1 - t));
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          const dx = x - radius;
          const dy = y - radius;
          const lick = hash(Math.round(Math.atan2(dy, dx) * 5), n, 40) * 3;
          const depth = (outer - lick - Math.hypot(dx, dy)) / thick; // 0 at the rim, 1 inside
          if (depth < 0 || depth > 1) continue;
          if (hash(x >> 1, y >> 1, 41 + n) < (t - 0.35) * 1.1) continue;
          const shade = Math.floor((1 - depth) * 2.4 + t * 2.6);
          img.data.set([...colours[Math.min(4, shade)], 255], (y * size + x) * 4);
        }
      }
      ctx.putImageData(img, 0, 0);
      return canvas;
    });
  }

  // A mark on the ground, by how full it is: a rim with dark edges round a dithered
  // disc that grows from the middle, and the light that lets it show in the dark.
  function markFrames(radius, [rim, fill]) {
    const size = radius * 2 + 3;
    return Array.from({ length: MARK_STEPS + 1 }, (_, n) => {
      const [image, glow] = [0, 1].map(() => makeCanvas(size, size));
      const [img, lit] = [image, glow].map(({ ctx }) => ctx.createImageData(size, size));
      const full = (radius * n) / MARK_STEPS;
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          const r = Math.hypot(x - radius - 1, y - radius - 1);
          if (r > radius + 1.4) continue;
          const i = (y * size + x) * 4;
          const step = BAYER[(y & 3) * 4 + (x & 3)];
          let colour = null;
          if (r > radius + 0.5 || (r > radius - 2.6 && r <= radius - 1.5)) colour = [16, 17, 27];
          else if (r > radius - 1.5) colour = rim;
          else if (r <= full) colour = r > full - 1.5 ? rim : step < 10 ? fill : null;
          else if (step < 3) colour = fill;
          if (colour) img.data.set([...colour, 255], i);
          lit.data.set(colour ? [255, 255, 255, 255] : [150, 130, 140, 255], i);
        }
      }
      image.ctx.putImageData(img, 0, 0);
      glow.ctx.putImageData(lit, 0, 0);
      return { image: image.canvas, glow: glow.canvas };
    });
  }

  // ---- renderer ----

  DS.createRenderer = function (state, sprites) {
    // What belongs to the map that was painted last.
    let map = null;
    let layers = [];
    let torchlight = [];
    let pillars = [];
    const sheets = [];
    function paintMap(next) {
      map = next;
      const sheetAt = (n) => {
        if (!sheets[n]) sheets[n] = makeCanvas(map.width, map.height);
        const { canvas, ctx } = sheets[n];
        if (canvas.width !== map.width || canvas.height !== map.height) {
          canvas.width = map.width;
          canvas.height = map.height;
          ctx.imageSmoothingEnabled = false; // resizing turns it back on
        }
        return sheets[n];
      };
      const tiles = createTiles(map, sprites, sheetAt);
      layers = tiles.layers;
      torchlight = createTorchlight(map, tiles.at, tiles.isFace, sheetAt);
      pillars = [];
      map.grid.forEach((row, y) => [...row].forEach((ch, x) => {
        if (ch === 'P') pillars.push({ x: x * T, y: y * T });
      }));
      wasSealed = [];
    }
    const gun = turnedFrames(sprites.gun, 2, true);
    const flash = turnedFrames(sprites.flash, 4.5, false);
    const player = {
      down: series('playerDown', 4).map((n) => sprites[n]),
      up: series('playerUp', 4).map((n) => sprites[n]),
      right: series('playerSide', 4).map((n) => sprites[n]),
      left: series('playerSide', 4).map((n) => mirrored(sprites[n])),
    };
    const boneGun = turnedFrames(sprites.boneGun, 2, true);
    const art = artFor(sprites);
    const lamps = {
      player: lamp(54, 0.66), flash: lamp(60, 0.95), bullet: lamp(20, 0.6), shine: lamp(24, 0.6),
      magic: lamp(18, 0.6, VIOLET), cast: lamp(64, 0.95, VIOLET),
      fire: lamp(22, 0.7, EMBER), frost: lamp(20, 0.6, COOL), poison: lamp(20, 0.6, VENOM),
      Gold: lamp(30, 0.8), Ember: lamp(30, 0.8, EMBER), Cool: lamp(30, 0.8, COOL), Venom: lamp(30, 0.8, VENOM),
      seal: lamp(34, 0.8, VIOLET),
      blast: lamp(52, 0.95), blastLow: lamp(44, 0.6, EMBER), arc: lamp(22, 0.7),
    };
    // Frames by kind and radius, made when first needed.
    const rounds = new Map();
    const roundOf = (kind, radius, make) => {
      const r = Math.max(4, Math.min(64, Math.round(radius) || 28));
      const key = `${kind}${r}`;
      if (!rounds.has(key)) rounds.set(key, make(r));
      return rounds.get(key);
    };
    const blastOf = (radius) => roundOf('blast', radius, (r) => blastFrames(r, BLAST_COLOURS));
    const shockOf = (radius) => roundOf('shock', radius, (r) => blastFrames(r, SHOCK_COLOURS));
    const markOf = (h) => {
      const kind = h.type === 'slam' ? 'slam' : 'strike';
      const share = Math.max(0, Math.min(1, h.age / h.delay || 0));
      return roundOf(kind, h.radius, (r) => markFrames(r, MARKS[kind]))[Math.floor(share * MARK_STEPS)];
    };
    let light = makeCanvas(1, 1); // this frame's light, kept at view size

    // By place in the list: was the door sealed in the last picture, and when did it shut.
    let wasSealed = [];
    const shutAt = [];
    function watchDoors(doors, time) {
      doors.forEach((d, i) => { if (d.sealed && wasSealed[i] === false) shutAt[i] = time; });
      wasSealed = doors.map((d) => !!d.sealed);
    }
    // Along the wall that the door is in.
    function doorShift(d, i, time) {
      const age = d.sealed ? time - shutAt[i] : -1;
      const by = age >= 0 && age < SHAKE ? [2, -2, 1, -1, 1, 0][Math.floor((age / SHAKE) * 6)] : 0;
      return d.h > d.w ? [0, by] : [by, 0];
    }

    // Without a player in the state, or without a pointer, those are left out: menus do that.
    function draw(ctx, now, camera, viewW, viewH, pointer) {
      if (now.map !== map) paintMap(now.map);
      const time = now.time;
      const p = now.player;
      // Rounding that matches the camera's, so the player never trembles
      // against the middle of the screen.
      const sx = viewW % 2 ? (x) => Math.floor(x) - camera.x : (x) => Math.round(x) - camera.x;
      const sy = viewH % 2 ? (y) => Math.floor(y) - camera.y : (y) => Math.round(y) - camera.y;
      const visible = (x, y, r) => x > -r && y > -r && x < viewW + r && y < viewH + r;

      // The part of the map in view.
      const left = Math.max(0, camera.x);
      const top = Math.max(0, camera.y);
      const w = Math.min(map.width, camera.x + viewW) - left;
      const h = Math.min(map.height, camera.y + viewH) - top;
      const copy = (target, layer) => {
        if (w > 0 && h > 0) target.drawImage(layer, left, top, w, h, left - camera.x, top - camera.y, w, h);
      };

      if (light.canvas.width !== viewW || light.canvas.height !== viewH) light = makeCanvas(viewW, viewH);

      ctx.save();
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      ctx.imageSmoothingEnabled = false;
      ctx.fillStyle = VOID;
      ctx.fillRect(0, 0, viewW, viewH);
      copy(ctx, layers[Math.floor(time * WATER_RATE) % layers.length]);

      const [px, py] = p ? [sx(p.x), sy(p.y)] : [0, 0];
      const doors = now.doors || [];
      watchDoors(doors, time);
      const doorAt = (d, i) => {
        const [dx, dy] = doorShift(d, i, time);
        return [d.x * T - camera.x + dx, d.y * T - camera.y + dy];
      };
      const pickups = (now.pickups || []).filter((k) => Object.hasOwn(sprites, k.type === 'upgrade' ? `up_${k.id}` : k.type));
      const shots = now.enemyBullets || [];
      const arcs = now.effects.filter((e) => e.type === 'arc').slice(-MAX_ARCS);
      const blasts = now.effects.filter((e) => e.type === 'blast').slice(-MAX_BLASTS);
      const grand = now.effects.filter((e) => GRAND.has(e.type));
      const others = now.effects.filter((e) => e.type !== 'arc' && e.type !== 'blast' && !GRAND.has(e.type)).slice(-MAX_OTHERS);
      const owned = now.upgrades || [];
      const elements = Object.keys(ELEMENTS).filter((id) => owned.includes(id)).map((id) => ELEMENTS[id]);
      const gunner = { elements, fast: owned.includes('fast'), bounce: owned.includes('bounce') };
      if (now.stairs) ctx.drawImage(sprites.stairs, sx(now.stairs.x) - 16, sy(now.stairs.y) - 14);
      const marks = (now.hazards || []).map((h) => {
        const { image, glow } = markOf(h);
        return { image, glow, x: sx(h.x) - (image.width >> 1), y: sy(h.y) - (image.height >> 1) };
      });
      for (const m of marks) ctx.drawImage(m.image, m.x, m.y);
      doors.forEach((d, i) => { if (!d.open) drawDoor(ctx, d, ...doorAt(d, i)); });
      for (const k of pickups) drawPickup(ctx, k, sx(k.x), sy(k.y), time);

      // Actors from back to front, by their feet; ids settle a tie.
      const actors = p ? [{ y: p.y + 5, id: -1, enemy: null }] : [];
      for (const e of now.enemies || []) {
        const x = sx(e.x);
        const y = sy(e.y);
        if (!visible(x, y, e.type === 'boss' ? 100 : 32)) continue;
        // A king in the air is in front of everything.
        actors.push({ y: e.y + (FEET[e.type] || 5) + (liftOf(e) ? map.height : 0), id: e.id, enemy: e, x, y0: y, pose: poseOf(e, time) });
      }
      actors.sort((a, b) => a.y - b.y || a.id - b.id);
      for (const a of actors) {
        if (a.enemy) drawEnemy(ctx, a.enemy, a.pose, a.x, a.y0);
        else drawPlayer(ctx, now, px, py);
      }
      // Actors walk behind the tops of columns.
      const behind = (q, c, more = 0) => q.y < c.y && c.y - q.y < T + more && Math.abs(c.x + T / 2 - q.x) < T + 4 + more;
      for (const c of pillars) {
        if ((p && behind(p, c)) || (now.enemies || []).some((e) => !liftOf(e) && behind(e, c, e.type === 'boss' ? 8 : 0))) {
          ctx.drawImage(sprites.pillarTop, c.x - camera.x, c.y - T - camera.y);
        }
      }

      // Light: torches first, then the brighter of those and each moving lamp.
      const lit = light.ctx;
      lit.globalCompositeOperation = 'source-over';
      lit.fillStyle = `rgb(${LIGHT[0]})`;
      lit.fillRect(0, 0, viewW, viewH);
      copy(lit, torchlight[Math.floor(time * FLICKER_RATE) % torchlight.length]);
      lit.globalCompositeOperation = 'lighten';
      const shine = (image, x, y) => {
        const r = image.width / 2;
        if (visible(x, y, r)) lit.drawImage(image, x - r, y - r);
      };
      if (p) shine(lamps.player, px, py);
      for (const m of marks) lit.drawImage(m.glow, m.x, m.y);
      // One light for each square of this size looks the same in a crowd and costs far less.
      const sharing = (bits) => {
        const seen = new Set();
        return (image, x, y) => {
          const cell = (y >> bits) * 4096 + (x >> bits);
          if (!seen.has(cell)) shine(image, x, y);
          seen.add(cell);
        };
      };
      const shineShot = now.bullets.length > CROWD ? sharing(4) : shine;
      for (const b of now.bullets) shineShot(lamps[elementOf(b, elements).lamp], sx(b.x), sy(b.y));
      const [shineFlash, shineBlast, shineArc] = [sharing(3), sharing(5), sharing(4)];
      for (const e of others) if (e.type === 'flash') shineFlash(lamps.flash, sx(e.x), sy(e.y));
      for (const e of blasts) shineBlast(e.age < e.life * 0.5 ? lamps.blast : lamps.blastLow, sx(e.x), sy(e.y));
      for (const e of arcs) shineArc(lamps.arc, sx(e.x2), sy(e.y2));
      for (const b of shots) shine(lamps.magic, sx(b.x), sy(b.y));
      for (const k of pickups) {
        shine(lamps[k.type === 'upgrade' ? glowOf(k.id)[0] : 'shine'], sx(k.x), sy(k.y));
        const image = art(artOf(k), 'right', 'full');
        lit.drawImage(image, sx(k.x) - (image.width >> 1), sy(k.y) - (image.height >> 1) + bobOf(time));
      }
      if (now.stairs) shine(lamps.shine, sx(now.stairs.x), sy(now.stairs.y));
      doors.forEach((d, i) => {
        if (d.open) return;
        if (d.sealed) shine(lamps.seal, (d.x + d.w / 2) * T - camera.x, (d.y + d.h / 2) * T - camera.y);
        lit.drawImage(art(doorOf(d), 'right', 'awake'), ...doorAt(d, i));
      });
      for (const e of grand) {
        shine({ bolt: lamps.flash, shock: lamps.blast }[e.type] || lamps.magic, sx(e.x), sy(e.y));
        if (e.type === 'bolt') shine(lamps.blast, sx(e.x), sy(e.y) - 44);
      }
      const shineBurn = sharing(4);
      for (const a of actors) {
        if (!a.enemy) continue;
        const { enemy: e, pose } = a;
        if (e.burn > 0) shineBurn(lamps.fire, a.x, a.y0);
        if (e.type === 'boss' && e.awake) {
          const move = KING_ART.has(e.king) ? moveOf(e) : e.mode === 'cast' && 'ring';
          if (e.king === 'inferno') shine(lamps.blastLow, a.x, a.y0 + pose.dy - 8);
          if (move) shine(lamps[MOVES[move].lamp], a.x, a.y0 + pose.dy - 8);
        }
        const image = art(pose.name, pose.side, e.hurt > 0 ? 'full' : e.awake ? 'awake' : 'asleep');
        lit.drawImage(image, a.x - image.width / 2 + pose.dx, a.y0 + topOf(e, image) + pose.dy);
      }
      ctx.globalCompositeOperation = 'multiply';
      ctx.drawImage(light.canvas, 0, 0);
      ctx.globalCompositeOperation = 'source-over';

      // Things that glow ignore the dark.
      map.torches.forEach((torch, n) => {
        const x = torch.x - camera.x;
        const y = torch.y - camera.y;
        if (visible(x, y, T)) ctx.drawImage(sprites[`flame${Math.floor(time * FLAME_RATE + n * 1.7) % 4}`], x - 4, y - 9);
      });
      for (const b of now.bullets) drawBullet(ctx, b, sx(b.x), sy(b.y), gunner, now);
      for (const k of pickups) {
        const spot = Math.floor(time * 2.5) % 4;
        const at = [[-4, -9], null, [1, -1], null][spot];
        if (k.type === 'key' && at) ctx.drawImage(sprites.sparkle, sx(k.x) + at[0], sy(k.y) + at[1]);
        if (k.type === 'upgrade') drawMotes(ctx, k, sx(k.x), sy(k.y), time);
      }
      for (const a of actors) {
        if (!a.enemy) continue;
        if (a.enemy.awake && KING_ART.has(a.enemy.king)) drawMight(ctx, a, time);
        drawAilments(ctx, a, time);
      }
      for (const b of shots) drawShot(ctx, b, sx(b.x), sy(b.y));
      for (const a of actors) if (a.enemy && !a.enemy.awake && a.enemy.type !== 'boss') drawSnore(ctx, a, time);
      for (const e of blasts) {
        const image = blastOf(e.radius)[Math.max(0, Math.min(BLAST_FRAMES - 1, Math.floor((e.age / e.life) * BLAST_FRAMES)))];
        ctx.drawImage(image, sx(e.x) - (image.width >> 1), sy(e.y) - (image.height >> 1));
      }
      for (const e of arcs) drawArc(ctx, e, sx(e.x), sy(e.y), sx(e.x2), sy(e.y2));
      for (const e of grand) drawGrand(ctx, e, sx(e.x), sy(e.y));
      for (const e of others) {
        const image = e.type === 'flash' ? flash(e.angle)
          : sprites[`${e.type === 'poof' ? 'poof' : 'puff'}${Math.max(0, Math.min(2, Math.floor((e.age / e.life) * 3)))}`];
        ctx.drawImage(image, sx(e.x) - (image.width >> 1), sy(e.y) - (image.height >> 1));
      }
      if (pointer) ctx.drawImage(sprites.crosshair, Math.floor(pointer.x) - 5, Math.floor(pointer.y) - 5);
      ctx.restore();
    }

    function drawPlayer(ctx, now, px, py) {
      const p = now.player;
      if (now.mode === 'dead') {
        ctx.fillStyle = 'rgba(10,10,24,0.45)';
        ctx.fillRect(px - 7, py + 5, 15, 2);
        ctx.drawImage(sprites.playerDead, px - 8, py - 10);
        return;
      }
      if (p.hurt > 0 && Math.floor(p.hurt * 12) % 2 === 1) return; // blinks while safe
      const facing = DS.facing(p.angle);
      const frame = p.moving ? (Math.floor(p.walkTime * WALK_RATE) + 1) % 4 : 0;
      ctx.fillStyle = 'rgba(10,10,24,0.45)';
      ctx.fillRect(px - 5, py + 3, 10, 4);
      ctx.fillRect(px - 6, py + 4, 1, 2);
      ctx.fillRect(px + 5, py + 4, 1, 2);

      // The gun kicks back while its flash is showing.
      const kick = now.effects.some((e) => e.type === 'flash') ? 1 : 0;
      const image = gun(p.angle);
      const gunX = px - image.width / 2 - Math.round(Math.cos(p.angle) * kick);
      const gunY = py - image.height / 2 - Math.round(Math.sin(p.angle) * kick);
      if (facing === 'up') ctx.drawImage(image, gunX, gunY);
      ctx.drawImage(player[facing][frame], px - 8, py - 10);
      if (facing !== 'up') ctx.drawImage(image, gunX, gunY);
    }

    // Top edge of an enemy's sprite, from its centre.
    function topOf(e, image) {
      return e.type === 'boss' ? 12 - image.height : -10; // kings differ in height, not in where they stand
    }

    // Before a dash a king flickers to both sides; in it he leaves copies behind.
    function drawGhosts(ctx, e, image, left, top) {
      const share = tellShare(e);
      const angle = share < 0 && e.plan ? e.plan.angle : e.angle + Math.PI / 2;
      const run = Math.max(0, e.modeTime || 0) * DS.BOSS_CFG.dash.speed;
      const copies = share < 0 ? [[-36, 0.2], [-24, 0.3], [-12, 0.45]].map(([d, alpha]) => [Math.max(d, -run), alpha])
        : [[-4 - share * 12, 0.4], [4 + share * 12, 0.4]];
      for (const [d, alpha] of copies) {
        ctx.globalAlpha = alpha;
        ctx.drawImage(image, Math.round(left + Math.cos(angle) * d), Math.round(top + Math.sin(angle) * d));
      }
      ctx.globalAlpha = 1;
    }

    function drawEnemy(ctx, e, pose, x, y) {
      const image = art(pose.name, pose.side, e.frost > 0 ? 'ice' : e.poison > 0 ? 'sick' : 'image');
      const move = e.type === 'boss' && e.awake ? moveOf(e) : null;
      const left = x - image.width / 2 + pose.dx;
      const top = y + topOf(e, image) + pose.dy;
      ctx.fillStyle = 'rgba(10,10,24,0.45)';
      if (e.type === 'boss') {
        // It stays on the ground when he leaps, and shrinks as he rises.
        const less = Math.round(liftOf(e) / 7);
        ctx.fillRect(x + pose.dx - 12 + less, y + 7, 24 - 2 * less, 6);
        ctx.fillRect(x + pose.dx - 14 + less, y + 8, 28 - 2 * less, 4);
        if (move === 'dash') drawGhosts(ctx, e, image, left, top);
      } else if (e.type === 'bat' && e.awake) {
        // Far below it, and smaller the higher it is.
        ctx.fillRect(x - 3 - (pose.dy > -2 ? 1 : 0), y + 6, 6 + (pose.dy > -2 ? 2 : 0), 2);
      } else {
        ctx.fillRect(x - 6, y + 3, 12, 4);
        ctx.fillRect(x - 7, y + 4, 14, 2);
      }
      if (e.type === 'boss' && e.awake && e.mode === 'charge') {
        // Two fading copies trail behind, no further back than he has come.
        const run = Math.max(0, e.modeTime || 0) * 190;
        for (const [back, alpha] of [[20, 0.25], [10, 0.45]]) {
          const d = Math.min(back, run);
          ctx.globalAlpha = alpha;
          ctx.drawImage(image, Math.round(left - Math.cos(e.angle) * d), Math.round(top - Math.sin(e.angle) * d));
        }
        ctx.globalAlpha = 1;
      }
      const armed = e.type === 'skeleton' && e.awake;
      const turned = armed && boneGun(e.angle);
      const behind = armed && DS.facing(e.angle) === 'up';
      if (behind) ctx.drawImage(turned, x - turned.width / 2, y - turned.height / 2);
      // Fades in and out before he vanishes.
      if (move === 'blink' && tellShare(e) > 0.25) ctx.globalAlpha = Math.floor(e.modeTime * 20) % 2 ? 0.35 : 0.8;
      ctx.drawImage(e.hurt > 0 ? art(pose.name, pose.side, 'pale') : image, left, top);
      ctx.globalAlpha = 1;
      if (armed && !behind) ctx.drawImage(turned, x - turned.width / 2, y - turned.height / 2);
    }

    // Flames on the burning, ice round the feet of the frozen, bubbles over the poisoned:
    // one for each stack.
    function drawAilments(ctx, { enemy: e, pose, x, y0 }, time) {
      const big = e.type === 'boss';
      const phase = (e.id || 0) * 0.37;
      const left = x + pose.dx;
      const top = y0 + pose.dy;
      if (e.frost > 0) {
        for (const i of big ? [-14, -5, 4] : [-6]) ctx.drawImage(sprites.ice, x + i, y0 + (big ? 9 : 4));
        const [i, j] = [[-6, -6], [3, -10], [4, 0]][Math.floor((time + phase) * 4) % 3];
        ctx.drawImage(sprites.sparkle, left + (big ? i * 2 : i), top + (big ? j * 2 : j));
      }
      if (e.burn > 0) {
        // Small ones get small flames, or they would vanish behind them.
        const flame = big ? 'flame' : 'ember';
        (big ? [[-9, 6], [8, 3], [-3, -9], [2, 11]] : [[-6, 3], [6, 1], [1, -6], [-1, 7]]).forEach(([i, j], n) => {
          const image = sprites[flame + (Math.floor((time + phase) * FLAME_RATE + n * 1.7) % 4)];
          ctx.drawImage(image, left + i - (image.width >> 1), top + j - image.height);
        });
      }
      if (e.poison > 0) {
        const count = Math.max(1, Math.min(5, Math.round(e.poisonStacks) || 1));
        for (let n = 0; n < count; n++) {
          const t = (time * 0.8 + phase + n * 0.41) % 1;
          const bubble = t < 0.25 || t > 0.8 ? sprites.bubbleSmall : sprites.bubble;
          const i = ((n * 5 + 3) % 11) - 7 + Math.round(Math.sin(t * 7 + n));
          ctx.drawImage(bubble, left + (big ? i * 2 : i), top - Math.round((big ? 10 : 7) + t * 11));
        }
      }
    }

    // ---- upgrades ----

    const glowOf = (id) => GLOW_OF.get(id) || GOLD_GLOW;
    const artOf = (k) => (k.type === 'upgrade' ? `medal${glowOf(k.id)[0]}` : k.type);

    // Specks of light that rise round a dropped upgrade.
    function drawMotes(ctx, k, x, y, time) {
      ctx.fillStyle = glowOf(k.id)[1];
      for (let n = 0; n < 5; n++) {
        const t = time * 0.55 + n * 0.2;
        const side = hash(n, Math.floor(t), 50) * 5 + 9;
        ctx.fillRect(x + Math.round(n % 2 ? side : -side), y + 5 - Math.round((t % 1) * 20), 1, t % 1 < 0.5 ? 2 : 1);
      }
    }

    // ---- the might of kings ----

    // A shot in the making; it grows with t from 0 to 1.
    function drawSpark(ctx, x, y, t) {
      const [i, j] = [Math.round(x), Math.round(y)];
      if (t > 0.75) {
        ctx.drawImage(sprites.enemyBullet, i - 3, j - 3);
        return;
      }
      const r = Math.round(t * 2);
      ctx.fillStyle = '#b86ae6';
      ctx.fillRect(i - r, j - r + 1, 2 * r + 1, Math.max(1, 2 * r - 1));
      ctx.fillRect(i - r + 1, j - r, Math.max(1, 2 * r - 1), 2 * r + 1);
      ctx.fillStyle = '#fff7d2';
      if (r) ctx.fillRect(i - r + 1, j - r + 1, 2 * r - 1, 2 * r - 1);
    }

    // What each tell shows round the king: x, y is the middle of his body, floor his
    // feet, t goes from 0 to 1 and aim is where the player is.
    const TELLS = {
      // Arrowheads light up one after another on the way he will run.
      charge(ctx, { x, y, t, aim }) {
        for (let n = 0; n < 4 && t * 5 >= n; n++) {
          ctx.fillStyle = n === Math.floor(t * 4.9) ? '#fff7d2' : '#f49a3a';
          for (let k = -5; k <= 5; k++) {
            const d = 28 + n * 9 - Math.abs(k);
            ctx.fillRect(Math.round(x + Math.cos(aim) * d - Math.sin(aim) * k) - 1, Math.round(y + Math.sin(aim) * d + Math.cos(aim) * k) - 1, 2, 2);
          }
        }
      },
      // A circle of sparks draws in.
      ring(ctx, { x, y, t }) {
        for (let n = 0; n < 12; n++) {
          const a = (n * Math.PI) / 6;
          const d = 38 - t * 14;
          drawSpark(ctx, x + Math.cos(a) * d, y + Math.sin(a) * d, t);
        }
      },
      // Five lines fan out along the first shots.
      volley(ctx, { x, y, t, aim }) {
        const end = 24 + t * 34;
        for (let n = -2; n <= 2; n++) {
          const a = aim + n * DS.BOSS_CFG.fanStep;
          for (let d = 24; d < end; d += 5) {
            ctx.fillStyle = d + 5 >= end ? '#fff7d2' : '#b86ae6';
            ctx.fillRect(Math.round(x + Math.cos(a) * d) - 1, Math.round(y + Math.sin(a) * d) - 1, 2, 2);
          }
        }
      },
      // Streaks of wind to both sides.
      dash(ctx, { x, y, t, aim }) {
        ctx.fillStyle = '#d8ddd6';
        for (const side of [-1, 1]) {
          for (let n = -1; n <= 1; n++) {
            for (let d = 22 + Math.abs(n) * 3; d < 24 + t * 22; d += 2) {
              ctx.fillRect(Math.round(x - Math.sin(aim) * side * d + Math.cos(aim) * n * 8), Math.round(y + Math.cos(aim) * side * d + Math.sin(aim) * n * 8), 2, 2);
            }
          }
        }
      },
      // A turning circle on the ground, and hands that push up through it.
      summon(ctx, { x, floor, t, time }) {
        for (let n = 0; n < 28 && n < t * 56; n++) {
          const a = (n * Math.PI) / 14 + time * 1.5;
          ctx.fillStyle = n % 4 ? '#b86ae6' : '#fff7d2';
          ctx.fillRect(Math.round(x + Math.cos(a) * 34) - 1, Math.round(floor - 4 + Math.sin(a) * 15) - 1, 2, 2);
        }
        [[-32, 2], [31, 0], [-19, 13], [20, 12]].forEach(([i, j], n) => drawHand(ctx, x + i, floor + j, t * 1.6 - n * 0.2));
      },
      // Arms of sparks wind round him; two when angry.
      spiral(ctx, { x, y, t, time, angry }) {
        for (let arm = 0; arm < (angry ? 2 : 1); arm++) {
          for (let n = 0; n < 11; n++) {
            const a = time * 7 - n * 0.42 + arm * Math.PI;
            const d = 18 + n * 2.6 * (0.3 + t * 0.7);
            drawSpark(ctx, x + Math.cos(a) * d, y + Math.sin(a) * d, (0.5 + t) * (1 - n / 16));
          }
        }
      },
      // Lightning runs down into him.
      strikes(ctx, { x, y, t, time }) {
        const beat = Math.floor(time * 16);
        for (let n = 0; n < 1 + Math.floor(t * 2.9); n++) {
          drawJagged(ctx, x + (hash(beat, n, 60) - 0.5) * 50, y - 66, x + (n - 1) * 8, y - 24, beat * 7 + n, false);
        }
      },
      // Smoke gathers.
      blink(ctx, { x, y, t, time }) {
        for (let n = 0; n < 8; n++) {
          const a = n * 0.8 + time * (n % 2 ? 3 : 2);
          const d = 30 - t * 16 + hash(n, 5, 64) * 8;
          const image = sprites[`smoke${Math.max(0, 2 - Math.floor(t * 3 + (n % 3) * 0.5))}`];
          ctx.drawImage(image, Math.round(x + Math.cos(a) * d) - 8, Math.round(y + Math.sin(a) * d * 0.8) - 8);
        }
      },
      // Dust and embers fly up from his feet, and arrows point where he will go.
      slam(ctx, { x, y, floor, t, time }) {
        for (const side of [-1, 1]) {
          ctx.drawImage(sprites[`puff${Math.floor(time * 12) % 3}`], Math.round(x + side * (12 + t * 10)) - 4, floor - 7);
          for (let n = 0; n < 3; n++) {
            const up = (time * 1.6 + n * 0.33) % 1;
            ctx.fillStyle = up < 0.5 ? '#ffd768' : '#d4552c';
            ctx.fillRect(x + side * (20 + n * 5), Math.round(floor - up * 30), 2, 2);
          }
        }
        for (let n = 0; n < 3 && t * 3.5 >= n + 0.4; n++) {
          ctx.fillStyle = Math.floor(time * 10) % 3 === n ? '#fff7d2' : '#f49a3a';
          for (let k = -6; k <= 6; k++) ctx.fillRect(x + k - 1, y - 38 - n * 6 + Math.abs(k), 2, 2);
        }
      },
      // The line of shots forms side by side in front of him.
      wave(ctx, { x, y, t, aim }) {
        for (let n = -4; n <= 4; n++) {
          const grown = Math.min(1, t * 2.2 - Math.abs(n) * 0.28);
          if (grown <= 0) continue;
          const across = n * DS.BOSS_CFG.wave.spacing;
          drawSpark(ctx, x + Math.cos(aim) * 24 - Math.sin(aim) * across, y + Math.sin(aim) * 24 + Math.cos(aim) * across, grown);
        }
      },
    };

    // What burns, crackles and shines on a king, and round him in a tell.
    function drawMight(ctx, { enemy: e, pose, x, y0 }, time) {
      const cx = x + pose.dx;
      const feet = y0 + 12 + pose.dy + (pose.name.endsWith('Crouch') ? 4 : 0);
      if (e.king === 'inferno') {
        FIRES[VIEWS[DS.facing(e.angle)]].forEach(([i, j], n) => {
          const image = sprites[`flame${Math.floor(time * FLAME_RATE + n * 1.7) % 4}`];
          ctx.drawImage(image, cx + (pose.side === 'left' ? -i : i) - 4, feet + j - 9);
        });
      } else if (e.king === 'storm') {
        // Now and then a spark leaps over him.
        const beat = Math.floor(time * 14);
        const n = Math.floor(beat / 5);
        if (beat % 5 < 2) {
          const [i, j] = [(hash(n, 1, 61) - 0.5) * 36, -8 - hash(n, 2, 61) * 34];
          drawJagged(ctx, cx + i, feet + j, cx + i + (hash(n, 3, 61) - 0.5) * 24, feet + j + 12, beat, false);
        }
      } else if (e.king === 'emperor' && Math.floor(time * 4) % 5 === 0) {
        ctx.drawImage(sprites.sparkle, cx + [-10, 4, -3][Math.floor(time * 0.8) % 3], feet - 42);
      }
      const move = moveOf(e);
      if (!move) return;
      const about = { x, y: y0 - 6, floor: y0 + 11, aim: e.angle, time, angry: isAngry(e), t: tellShare(e) };
      if (about.t >= 0) TELLS[move](ctx, about);
      else if (move === 'strikes') TELLS.strikes(ctx, { ...about, t: 0.6 }); // goes on while he calls the bolts
    }

    // A bony hand rising through the floor; t from 0 to 1.
    function drawHand(ctx, x, y, t) {
      const image = sprites.hand;
      const h = Math.round(Math.max(0, Math.min(1, t)) * image.height);
      if (h < 1) return;
      ctx.fillStyle = '#10111b';
      ctx.fillRect(x - 5, y - 1, 11, 3);
      ctx.fillStyle = '#b86ae6';
      ctx.fillRect(x - 6, y + 1, 13, 1);
      ctx.drawImage(image, 0, 0, image.width, h, x - (image.width >> 1), y - h + 1, image.width, h);
    }

    // Bolts, shock rings, smoke and the rising dead.
    function drawGrand(ctx, e, x, y) {
      const t = Math.max(0, Math.min(0.999, e.age / e.life || 0));
      const ring = (frames) => {
        const image = frames[Math.floor(t * BLAST_FRAMES)];
        ctx.drawImage(image, x - (image.width >> 1), y - (image.height >> 1));
      };
      if (e.type === 'shock') ring(shockOf(e.radius));
      else if (e.type === 'bolt') {
        const seed = Math.floor(e.age * 30) + Math.round(e.x);
        ring(blastOf(16));
        if (t > 0.75) return;
        const top = x + (hash(seed, 1, 62) - 0.5) * 40;
        drawJagged(ctx, top, y - 130, x, y, seed, t < 0.5);
        if (t < 0.5) drawJagged(ctx, (top + x) / 2, y - 60, x + (hash(seed, 2, 62) - 0.5) * 70, y - 28, seed + 9, false);
      } else if (e.type === 'smoke') {
        for (let n = 0; n < 7; n++) {
          const a = n * 0.9 + hash(Math.round(e.x), n, 63);
          const d = n ? 4 + t * (8 + hash(n, Math.round(e.y), 65) * 14) : 0;
          const image = sprites[`smoke${Math.min(2, Math.floor(t * 3 + (n % 3) * 0.3))}`];
          ctx.drawImage(image, Math.round(x + Math.cos(a) * d) - 8, Math.round(y - 8 + Math.sin(a) * d - t * 8) - 8);
        }
      } else drawHand(ctx, x, y + 6, t < 0.5 ? t * 2.4 : (1 - t) * 2.4);
    }

    // With several elements a bullet flickers through them.
    function elementOf(b, elements) {
      return elements.length ? elements[Math.max(0, Math.floor(b.life * 15)) % elements.length] : PLAIN;
    }

    // A jagged line from end to end that jumps about while it lasts.
    function drawArc(ctx, e, x, y, x2, y2) {
      drawJagged(ctx, x, y, x2, y2, Math.floor(e.age * 40), e.age <= e.life * 0.65, Math.round(e.x2), Math.round(e.y2));
    }

    // Thick with an orange halo, or thin. Its shape depends on jump and the salts.
    function drawJagged(ctx, x, y, x2, y2, jump, thick, salt = 0, salt2 = 0) {
      const length = Math.hypot(x2 - x, y2 - y);
      if (!(length >= 1)) return;
      const joints = Math.max(2, Math.round(length / ARC_JOINT));
      const points = [];
      let [fromX, fromY] = [x, y];
      for (let n = 1; n <= joints; n++) {
        const off = n === joints ? 0 : (hash(salt + n, salt2, jump) - 0.5) * 9;
        const toX = x + ((x2 - x) * n) / joints - ((y2 - y) / length) * off;
        const toY = y + ((y2 - y) * n) / joints + ((x2 - x) / length) * off;
        const steps = Math.max(1, Math.ceil(Math.max(Math.abs(toX - fromX), Math.abs(toY - fromY))));
        const steep = Math.abs(toY - fromY) > Math.abs(toX - fromX);
        for (let i = 0; i < steps; i++) {
          points.push([Math.round(fromX + ((toX - fromX) * i) / steps), Math.round(fromY + ((toY - fromY) * i) / steps), steep]);
        }
        [fromX, fromY] = [toX, toY];
      }
      if (thick) {
        ctx.fillStyle = '#f49a3a';
        for (const [i, j, steep] of points) ctx.fillRect(steep ? i - 1 : i, steep ? j : j - 1, steep ? 3 : 1, steep ? 1 : 3);
      }
      ctx.fillStyle = thick ? '#fff7d2' : '#ffd768';
      for (const [i, j] of points) ctx.fillRect(i, j, 1, 1);
    }

    // Letters drift up from a sleeper.
    function drawSnore(ctx, a, time) {
      const t = (time * 0.5 + (a.enemy.id || 0) * 0.37) % 1;
      if (t > 0.8) return;
      ctx.globalAlpha = t < 0.6 ? 0.75 : 0.4;
      ctx.drawImage(sprites.snore, a.x + 4 + Math.round(Math.sin(t * 8)), a.y0 - 9 - Math.round(t * 9));
      ctx.globalAlpha = 1;
    }

    const doorOf = (d) => (d.h > d.w ? 'doorV' : 'doorH') + (d.sealed ? 'Sealed' : '');
    function drawDoor(ctx, d, x, y) {
      ctx.drawImage(sprites[doorOf(d)], x, y);
      ctx.fillStyle = 'rgba(10,10,24,0.4)';
      if (d.h > d.w) ctx.fillRect(x + T, y, 2, d.h * T);
      else ctx.fillRect(x, y + T, d.w * T, 3);
    }

    const bobOf = (time) => Math.round(Math.sin(time * 4) * 1.5) - 2;
    function drawPickup(ctx, k, x, y, time) {
      const image = sprites[artOf(k)];
      const upgrade = k.type === 'upgrade';
      const top = y + bobOf(time);
      ctx.fillStyle = 'rgba(10,10,24,0.45)';
      if (upgrade) ctx.fillRect(x - 7, y + 10, 14, 2);
      else ctx.fillRect(x - 4, y + 6, 8, 2);
      ctx.drawImage(image, x - (image.width >> 1), top - (image.height >> 1));
      if (upgrade) ctx.drawImage(sprites[`up_${k.id}`], x - 6, top - 6);
    }

    function drawShot(ctx, b, x, y) {
      const speed = Math.hypot(b.vx, b.vy) || 1;
      ctx.fillStyle = '#b86ae6';
      ctx.fillRect(Math.round(x - (b.vx / speed) * 5) - 1, Math.round(y - (b.vy / speed) * 5) - 1, 2, 2);
      ctx.fillRect(Math.round(x - (b.vx / speed) * 8), Math.round(y - (b.vy / speed) * 8), 1, 1);
      ctx.drawImage(sprites.enemyBullet, x - 3, y - 3);
    }

    // Distance behind the bullet, size, and which trail colour. Fast bullets draw a longer one.
    const TRAIL = [[4, 2, 0], [7, 2, 1], [9, 1, 2]];
    const LONG_TRAIL = [[4, 2, 0], [6, 2, 0], [8, 2, 1], [10, 2, 1], [13, 1, 1], [16, 1, 2], [19, 1, 2], [22, 1, 2]];
    function drawBullet(ctx, b, x, y, { elements, fast, bounce }, now) {
      const speed = Math.hypot(b.vx, b.vy) || 1;
      const ux = b.vx / speed;
      const uy = b.vy / speed;
      const flown = (DS.CFG.bulletLife - b.life) * speed;
      const extra = b.radius > 0 ? 2 : 0;
      const trail = fast ? LONG_TRAIL : TRAIL;
      for (let n = 0; n < trail.length; n++) {
        const back = trail[n][0] + extra;
        const size = trail[n][1] + extra;
        if (flown < back) break; // the trail must not reach behind the muzzle
        // Just after a bounce it would run into the wall.
        if (bounce && DS.solidAt(now, b.x - ux * back, b.y - uy * back, 'bullet')) break;
        const look = elements.length ? elements[n % elements.length] : PLAIN;
        // Flames lick from side to side.
        const sway = look === ELEMENTS.fire ? Math.round(Math.sin(b.life * 40 + n * 2)) : 0;
        ctx.fillStyle = look.trail[trail[n][2]];
        ctx.fillRect(Math.round(x - ux * back - uy * sway - size / 2), Math.round(y - uy * back + ux * sway - size / 2), size, size);
      }
      const image = sprites[(extra ? 'bulletBig' : 'bullet') + elementOf(b, elements).suffix];
      ctx.drawImage(image, x - image.width / 2, y - image.height / 2);
      if (b.crit) ctx.drawImage(sprites.glint, x - 5, y - 5);
    }

    paintMap(state.map);
    return { draw };
  };
})();
