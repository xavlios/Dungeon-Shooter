// Random floors: where the rooms lie, the corridors between them and how each is dressed.
// Pure logic: every choice comes from the random numbers it is given.
//
// The way of a map: rooms are laid out in three bands, joined by corridors, then dressed from
// the recipes below. Whatever goes wrong is tried again a few times and then done in the
// plainest way, which always works, so making a map always ends.
window.DS = window.DS || {};

(function (DS) {
  'use strict';

  const SMALLEST = { cols: 52, rows: 38 };
  const LARGEST = { cols: 72, rows: 54 };
  const LAYOUT_TRIES = 30;
  const DRESS_TRIES = 6;
  const WATERY = new Set(['pool', 'stream', 'basins']);
  const ROUTE_TRIES = 14; // ways looked at for each corridor
  const LONG = 9; // tiles; a straight corridor longer than this is dull
  const TOO_LONG = 20;
  const FEWEST_TORCHES = 14;
  const TORCH_SPACING = 4; // tiles
  const SECOND_DOOR = 0.7;

  // Rooms in each band. Bands lie below each other, or side by side.
  const BANDS = [
    [3, 3, 3], [3, 4, 3], [3, 2, 3], [2, 4, 3], [3, 4, 2], [2, 3, 3], [3, 3, 2], [4, 3, 3], [3, 3, 4], [4, 2, 3], [3, 2, 4],
  ];

  // What rooms can look like. w and h are the inside in tiles, from and to. Each room takes one
  // of its looks: steps of [feature, options], done in turn. A step that finds no place is left
  // out, but of a few tries the one that misses least is kept; water is missed most.
  // A range [from, to] in the options is a number drawn anew each time.
  // wear: how many mossy patches, runs of cracks and bones lie about at the end.
  const RECIPES = {
    entry: {
      w: [11, 15], h: [9, 10],
      looks: [
        [['cut', { size: [1, 2] }], ['rug', { w: 3, h: 4, at: 'top', foot: 1 }], ['pillars', { x: [2, 3], y: 2 }], ['stacks', { corners: 'bottom', size: 3 }]],
        [['rug', { w: 5, h: 3, at: 'top' }], ['pillars', { x: 2, y: [2, 3] }], ['stacks', { corners: 'any', size: 2 }], ['pilasters', {}]],
        [['alcoves', { side: 'top', depth: 1 }], ['cut', { size: 2, corners: 'bottom' }], ['rug', { w: 3, h: 3, at: 'top' }], ['stacks', { corners: 'bottom', size: 2 }]],
      ],
      wear: { moss: [0, 1], cracks: [2, 4], bones: [0, 0] },
    },
    crypt: {
      w: [13, 16], h: [10, 12],
      looks: [
        [['alcoves', { side: 'top', depth: 2, room: 9 }], ['cut', { size: [1, 2], corners: 'bottom' }]],
        [['cut', { size: 2 }], ['pilasters', {}]],
        [['alcoves', { side: 'top', depth: 1 }], ['cut', { size: 1, corners: 'bottom' }], ['rug', { w: 5, h: 4 }]],
        [['cut', { size: [2, 3], corners: 'top' }], ['alcoves', { side: 'bottom', depth: 1 }]],
        [['cut', { size: [1, 2] }], ['pilasters', {}], ['rug', { w: 3, h: 4 }]],
      ],
      wear: { moss: [1, 2], cracks: [3, 6], bones: [3, 5] },
    },
    shrine: {
      w: [9, 13], h: [8, 10],
      looks: [
        [['cut', { size: 2 }], ['rug', { w: 5, h: 3 }], ['pillars', { x: 2, y: 2 }]],
        [['alcoves', { side: 'top', depth: 1 }], ['cut', { size: 1, corners: 'bottom' }], ['rug', { w: 3, h: 5, at: 'top', foot: 1 }], ['pillars', { x: 2, y: 3 }]],
        [['cut', { size: [2, 3] }], ['pool', { x: 3, y: 3, corners: 0 }], ['pillars', { x: 2, y: 2 }]],
        [['pilasters', {}], ['cut', { size: 1 }], ['rug', { w: 3, h: 4 }], ['basins', { w: 2, h: 2 }]],
      ],
      wear: { moss: [0, 1], cracks: [2, 4], bones: [0, 1] },
    },
    armoury: {
      w: [11, 15], h: [7, 9],
      looks: [
        [['lined', { side: 'top', run: [2, 3] }], ['stacks', { corners: 'bottom', size: 2 }], ['pillars', { x: 3, y: [3, 4] }]],
        [['cut', { size: 1 }], ['lined', { side: 'bottom', run: [2, 4] }], ['rug', { w: 5, h: 2 }], ['stacks', { corners: 'top', size: 2 }]],
        [['alcoves', { side: 'top', depth: 1 }], ['stacks', { corners: 'any', size: 3 }], ['pillars', { x: 3, y: 3 }], ['lined', { side: 'bottom', run: 2 }]],
      ],
      wear: { moss: [0, 1], cracks: [3, 5], bones: [0, 1] },
    },
    guard: {
      w: [8, 11], h: [7, 9],
      looks: [
        [['cut', { size: [1, 2] }], ['stacks', { corners: 'top', size: 3 }], ['rug', { w: 4, h: 2 }]],
        [['rug', { w: 4, h: 3 }], ['pilasters', {}], ['stacks', { corners: 'bottom', size: 2 }]],
        [['cut', { size: 1, corners: 'bottom' }], ['lined', { side: 'top', run: 2 }], ['pillars', { x: 2, y: 3 }]],
      ],
      wear: { moss: [0, 1], cracks: [2, 4], bones: [1, 2] },
    },
    hall: {
      w: [15, 20], h: [9, 12],
      looks: [
        [['cut', { size: [1, 2] }], ['colonnade', { y: 2, every: [4, 5] }], ['rug', { w: 9, h: 2 }], ['stacks', { corners: 'bottom', size: 3 }]],
        [['pilasters', {}], ['colonnade', { y: [2, 3], every: 4 }], ['stacks', { corners: 'any', size: 2 }], ['rug', { w: 3, h: 4 }]],
        [['alcoves', { side: 'top', depth: 1 }], ['cut', { size: 2, corners: 'bottom' }], ['colonnade', { y: 3, every: [3, 4] }]],
        [['cut', { size: 2 }], ['colonnade', { y: 2, every: 5 }], ['pool', { x: 5, y: 4, corners: 1 }]],
      ],
      wear: { moss: [1, 2], cracks: [5, 8], bones: [1, 2] },
    },
    flooded: {
      w: [13, 17], h: [10, 12],
      looks: [
        [['cut', { size: [2, 3] }], ['pool', { x: 2, y: 2, corners: 2, bridge: 'across', pillars: true }]],
        [['cut', { size: [1, 2] }], ['pool', { x: [2, 3], y: 2, corners: 2, bridge: 'down' }], ['stacks', { corners: 'any', size: 2 }]],
        [['stream', { width: [3, 4] }], ['cut', { size: 1 }], ['stacks', { corners: 'any', size: 2 }]],
        [['cut', { size: 2 }], ['pilasters', {}], ['pool', { x: 3, y: 3, corners: 1, pillars: true }]],
      ],
      wear: { moss: [3, 4], cracks: [1, 2], bones: [0, 1] },
    },
    storeroom: {
      w: [9, 13], h: [7, 9],
      looks: [
        [['islands', { w: 3, h: 2 }], ['stacks', { corners: 'any', size: 3 }]],
        [['stacks', { corners: 'all', size: 3 }], ['lined', { side: 'top', run: [1, 2] }]],
        [['cut', { size: 1, corners: 'bottom' }], ['lined', { side: 'top', run: [2, 3] }], ['stacks', { corners: 'bottom', size: 3 }], ['pillars', { x: 3, y: 3 }]],
        [['islands', { w: 2, h: 2 }], ['stacks', { corners: 'any', size: 2 }], ['pilasters', {}]],
      ],
      wear: { moss: [0, 1], cracks: [2, 4], bones: [0, 1] },
    },
    cave: {
      w: [12, 17], h: [9, 12],
      looks: [
        [['rocks', { corners: [2, 4], bumps: [3, 5], lumps: 1 }]],
        [['rocks', { corners: [1, 4], bumps: [4, 6], lumps: 2 }], ['stacks', { corners: 'any', size: 2 }]],
        [['rocks', { corners: [2, 4], bumps: [2, 4], lumps: 0 }], ['pool', { x: 4, y: 3, corners: 2 }]],
      ],
      wear: { moss: [3, 5], cracks: [4, 7], bones: [1, 3] },
    },
    library: {
      w: [11, 15], h: [8, 10],
      looks: [
        [['shelves', { aisle: 3 }], ['rug', { w: 3, h: 99 }]],
        [['cut', { size: 1 }], ['shelves', { aisle: 3 }]],
        [['alcoves', { side: 'top', depth: 1 }], ['shelves', { aisle: 4 }], ['rug', { w: 2, h: 99 }]],
        [['pilasters', {}], ['lined', { side: 'top', run: [2, 4] }], ['rug', { w: 5, h: 3 }], ['lined', { side: 'bottom', run: [2, 3] }]],
      ],
      wear: { moss: [0, 0], cracks: [2, 3], bones: [0, 1] },
    },
  };
  const THEMES = Object.keys(RECIPES).filter((name) => name !== 'entry' && name !== 'crypt');

  // Crates and barrels piled in a corner, seen in the top left one.
  const PILES = {
    2: [['CB', 'B'], ['CC', 'B'], ['BC', 'C'], ['BB', 'C'], ['CB']],
    3: [['CCB', 'CB', 'C'], ['CBB', 'CB', 'B'], ['BCC', 'CB'], ['CCB', 'BC'], ['CB', 'CC', 'B']],
  };

  // ---- choices ----

  function createDice(random) {
    const int = (from, to) => from + Math.floor(random() * (to - from + 1));
    return {
      int,
      num: (n) => (Array.isArray(n) ? int(n[0], n[1]) : n),
      chance: (share) => random() < share,
      pick: (list) => list[Math.floor(random() * list.length)],
      middling: (from, to) => Math.floor((int(from, to) + int(from, to) + 1) / 2), // more often about halfway
      shuffled(list) {
        const out = list.slice();
        for (let i = out.length - 1; i > 0; i--) {
          const j = int(0, i);
          [out[i], out[j]] = [out[j], out[i]];
        }
        return out;
      },
    };
  }

  // ---- the board ----

  const CORRIDOR = 255;
  const AROUND = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]];
  const SIDES = [[1, 0], [-1, 0], [0, 1], [0, -1]];

  // cells: characters, void to begin with. owner: whose tile it is, 0 for nobody's, the
  // number of a room from 1 on, or CORRIDOR.
  function createBoard(cols, rows, rooms) {
    const board = { cols, rows, rooms, links: [], doors: [], cells: Array(cols * rows).fill(' '), owner: new Uint8Array(cols * rows) };
    rooms.forEach((r, i) => {
      r.id = i + 1;
      r.mouths = []; // the two rows of tiles inside each of its openings: nothing may stand there
      eachTile(r, (x, y) => {
        board.owner[y * cols + x] = r.id;
        board.cells[y * cols + x] = '.';
      });
    });
    return board;
  }

  function eachTile(rect, fn) {
    for (let y = rect.y; y < rect.y + rect.h; y++) for (let x = rect.x; x < rect.x + rect.w; x++) fn(x, y);
  }

  const within = (r, x, y) => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h;
  const charAt = (board, x, y) => (x < 0 || y < 0 || x >= board.cols || y >= board.rows ? ' ' : board.cells[y * board.cols + x]);
  const isShell = (ch) => ch === ' ' || ch === '#' || ch === 'T';
  const isFree = (board, x, y) => !DS.blocksPlayer(charAt(board, x, y));

  // ---- where the rooms lie ----

  // Is a place far enough from another to put rooms between them? In shares of the map.
  const farApart = (a, b) => Math.abs(a.u - b.u) + Math.abs(a.v - b.v) > 0.5;

  // Names for the places of the layout: the crypt anywhere, the entry anywhere away from it.
  function nameRooms(bands, dice) {
    const crypt = dice.pick(dice.pick(bands));
    const places = bands.flat();
    const entry = dice.pick(places.filter((p) => farApart(p, crypt)));
    const themes = dice.shuffled(THEMES);
    for (const p of places) p.name = p === crypt ? 'crypt' : p === entry ? 'entry' : themes.pop();
  }

  // Places as {u, v}: along and across the bands, from 0 to 1.
  const createBands = (counts) => counts.map((n, b) => Array.from({ length: n }, (_, i) => ({ band: b, place: i, u: (i + 0.5) / n, v: (b + 0.5) / counts.length })));

  // Rooms in three bands with gaps of different sizes, or null if they do not fit. Along
  // the bands go x and w, or y and h if they stand upright.
  function layOut(dice) {
    const upright = dice.chance(0.5);
    const [at, size, across, depth] = upright ? ['y', 'h', 'x', 'w'] : ['x', 'w', 'y', 'h'];
    const [most, least] = [LARGEST, SMALLEST].map((s) => ({ x: s.cols - 2, y: s.rows - 2 }));
    const bands = createBands(dice.pick(BANDS));
    nameRooms(bands, dice);

    const lengthOf = (band) => band.reduce((sum, r) => sum + r[size] + r.gap, 0);
    for (const band of bands) {
      band.forEach((r, i) => {
        r.w = dice.num(RECIPES[r.name].w);
        r.h = dice.num(RECIPES[r.name].h);
        r.gap = i ? dice.int(3, 6) : 0; // before it
      });
      // Too long: the rooms with the most to spare give way.
      const spare = (r) => r[size] - RECIPES[r.name][size][0];
      while (lengthOf(band) > most[at]) {
        const widest = band.reduce((a, b) => (spare(b) > spare(a) ? b : a));
        if (spare(widest) <= 0) return null;
        widest[size]--;
      }
    }
    // Short bands get larger rooms, then wider gaps, and what is left goes to their ends.
    const long = Math.max(least[at], ...bands.map(lengthOf));
    let edge = 0;
    for (const band of bands) {
      for (const r of band) {
        while (r[size] < RECIPES[r.name][size][1] && lengthOf(band) < long) r[size]++;
      }
      for (const r of band.slice(1)) r.gap += dice.int(0, Math.min(3, long - lengthOf(band)));
      let next = 1 + dice.int(0, long - lengthOf(band));
      const thick = Math.max(...band.map((r) => r[depth]));
      for (const r of band) {
        r[at] = next + r.gap;
        next = r[at] + r[size];
        r[across] = edge + dice.int(0, thick - r[depth]);
      }
      edge += thick + dice.int(4, 6);
    }
    const rooms = bands.flat();
    const wide = Math.max(...rooms.map((r) => r[across] + r[depth]));
    if (wide > most[across]) return null;
    const shift = 1 + dice.int(0, Math.max(0, least[across] - wide));
    for (const r of rooms) r[across] += shift;
    const extent = { [at]: long + 2, [across]: Math.max(least[across], wide) + 2 };
    return { board: createBoard(extent.x, extent.y, rooms), pairs: neighbours(rooms, at, size) };
  }

  // Pairs of rooms that a corridor could join.
  function neighbours(rooms, at, size) {
    const pairs = [];
    for (const a of rooms) {
      for (const b of rooms) {
        const next = a.band === b.band && b.place === a.place + 1;
        const below = b.band === a.band + 1 && a[at] < b[at] + b[size] + 3 && b[at] < a[at] + a[size] + 3;
        if (next || below) pairs.push([a, b]);
      }
    }
    return pairs;
  }

  // ---- corridors ----

  // Ways are worked out from a room to one on its right, or below it on the right. These turn
  // rectangles so that any two rooms lie like that, and back.
  const TURNS = {
    swap: (r) => ({ x: r.y, y: r.x, w: r.h, h: r.w }),
    flipX: (r) => ({ ...r, x: -r.x - r.w }),
    flipY: (r) => ({ ...r, y: -r.y - r.h }),
  };

  // First and last place for an opening in a wall, clear of the corners.
  function span(start, size, width) {
    const corner = size < 8 ? 1 : 2;
    return [start + corner, start + size - corner - width];
  }

  // A way from the right side of one room to the left of another: straight, or with two bends.
  function wayAcross(a, b, width, dice) {
    const from = a.x + a.w;
    if (b.x - from < 3) return null;
    const [ys, zs] = [span(a.y, a.h, width), span(b.y, b.h, width)];
    const [top, bottom] = [Math.max(ys[0], zs[0]), Math.min(ys[1], zs[1])];
    let y = dice.middling(...ys);
    let z = dice.middling(...zs);
    if (top <= bottom && dice.chance(0.6)) y = z = dice.middling(top, bottom);
    const legs = [{ x: from, y, w: b.x - from, h: width }];
    if (y !== z) {
      if (Math.abs(y - z) < 3 || b.x - from < width + 2) return null;
      const bend = dice.int(from + 1, b.x - 1 - width);
      legs[0].w = bend + width - from;
      legs.push({ x: bend, y: Math.min(y, z), w: width, h: Math.abs(y - z) + width }, { x: bend, y: z, w: b.x - bend, h: width });
    }
    return {
      legs,
      length: b.x - from + Math.abs(y - z),
      ends: [
        { outer: { x: from, y, w: 1, h: width }, inner: { x: from - 2, y, w: 2, h: width } },
        { outer: { x: b.x - 1, y: z, w: 1, h: width }, inner: { x: b.x, y: z, w: 2, h: width } },
      ],
    };
  }

  // A way from the right side of one room to the top of another, with one bend.
  function wayRound(a, b, width, dice) {
    const from = a.x + a.w;
    const y = dice.middling(...span(a.y, a.h, width));
    const x = dice.middling(...span(b.x, b.w, width));
    if (x < from + 1 || y + width > b.y - 1) return null;
    return {
      legs: [{ x: from, y, w: x + width - from, h: width }, { x, y, w: width, h: b.y - y }],
      length: x - from + b.y - y,
      ends: [
        { outer: { x: from, y, w: 1, h: width }, inner: { x: from - 2, y, w: 2, h: width } },
        { outer: { x, y: b.y - 1, w: width, h: 1 }, inner: { x, y: b.y, w: width, h: 2 } },
      ],
    };
  }

  // Some way between two rooms, as rectangles on the board, or null if this try has none.
  function someWay(a, b, width, dice) {
    const turns = [];
    let [p, q] = [a, b];
    const turn = (name) => {
      turns.unshift(TURNS[name]);
      [p, q] = [TURNS[name](p), TURNS[name](q)];
    };
    if (dice.chance(0.5)) turn('swap');
    if (q.x < p.x) turn('flipX');
    const round = dice.chance(0.4);
    if (round && q.y < p.y) turn('flipY');
    const way = (round ? wayRound : wayAcross)(p, q, width, dice);
    if (!way) return null;
    const back = (rect) => turns.reduce((r, f) => f(r), rect);
    return {
      length: way.length,
      legs: way.legs.map(back),
      ends: way.ends.map((e, i) => ({ room: [a, b][i], outer: back(e.outer), inner: back(e.inner) })),
    };
  }

  // Would a corridor there keep a wall between itself and everything but its own two openings?
  function isClear(board, way) {
    const { cols, rows, owner } = board;
    return way.legs.every((leg) => {
      for (let y = leg.y; y < leg.y + leg.h; y++) {
        for (let x = leg.x; x < leg.x + leg.w; x++) {
          if (x < 1 || y < 1 || x >= cols - 1 || y >= rows - 1 || owner[y * cols + x]) return false;
          for (const [dx, dy] of AROUND) {
            const other = owner[(y + dy) * cols + x + dx];
            if (other && !way.ends.some((e) => e.room.id === other && within(e.outer, x, y))) return false;
          }
        }
      }
      return true;
    });
  }

  function dig(board, way) {
    for (const leg of way.legs) {
      eachTile(leg, (x, y) => {
        board.owner[y * board.cols + x] = CORRIDOR;
        board.cells[y * board.cols + x] = '.';
      });
    }
    for (const e of way.ends) {
      e.room.mouths.push(e.inner);
      if (e.room.name === 'crypt') board.doors.push(e.outer);
    }
    board.links.push(way);
  }

  // Digs the best of a few ways between two rooms. False if there is none.
  function join(board, [a, b], dice, longest = Infinity) {
    const width = [a, b].some((r) => r.name === 'crypt') || dice.chance(0.7) ? 2 : 3;
    let best = null;
    let least = Infinity;
    for (let i = 0; i < ROUTE_TRIES; i++) {
      const way = someWay(a, b, width, dice);
      if (!way || way.length > longest) continue;
      const dull = way.legs.length === 1 && way.length > LONG ? 8 : 0;
      const cost = way.length + dull + dice.int(0, 6);
      if (cost < least && isClear(board, way)) {
        best = way;
        least = cost;
      }
    }
    if (best) dig(board, best);
    return !!best;
  }

  // Joins the rooms: a way to every one that never leads through the crypt, one or two
  // doors of the crypt, and at least one way round. False if that cannot be done.
  function joinRooms({ board, pairs }, dice) {
    const isCrypt = (r) => r.name === 'crypt';
    const doors = dice.shuffled(pairs.filter((p) => p.some(isCrypt) && !p.some((r) => r.name === 'entry')))
      .map((p) => (isCrypt(p[0]) ? p : [p[1], p[0]]));
    const ways = dice.shuffled(pairs.filter((p) => !p.some(isCrypt)));

    const first = doors.findIndex((p) => join(board, p, dice));
    if (first < 0) return false;
    const group = new Map(board.rooms.map((r) => [r, r.id]));
    const spare = [];
    for (const [a, b] of ways) {
      const [from, to] = [group.get(a), group.get(b)];
      if (from === to || !join(board, [a, b], dice)) spare.push([a, b]);
      else for (const [r, id] of group) if (id === from) group.set(r, to);
    }
    if (new Set(board.rooms.filter((r) => !isCrypt(r)).map((r) => group.get(r))).size > 1) return false;
    if (dice.chance(SECOND_DOOR)) doors.slice(first + 1).some((p) => join(board, p, dice, TOO_LONG));

    // Ways round, best where a room is a dead end.
    const wanted = dice.int(2, 4);
    let loops = 0;
    const ends = ([a, b]) => Math.min(a.mouths.length, b.mouths.length);
    for (const p of spare.sort((p, q) => ends(p) - ends(q))) if (loops < wanted && join(board, p, dice, TOO_LONG)) loops++;
    return loops > 0;
  }

  // Nine rooms of one size in rows of three, with straight corridors between all neighbours.
  // This needs no luck: it is for when the other way does not work out.
  function plainLayout(dice) {
    const [w, h] = [14, 10];
    const bands = createBands([3, 3, 3]);
    nameRooms(bands, dice);
    const rooms = bands.flat();
    for (const r of rooms) Object.assign(r, { x: 1 + r.place * (w + 5), y: 1 + r.band * (h + 4), w, h });
    const board = createBoard(3 * w + 12, 3 * h + 10, rooms);
    for (const a of rooms) {
      for (const b of rooms) {
        const beside = a.band === b.band && b.place === a.place + 1;
        const below = a.place === b.place && b.band === a.band + 1;
        const names = [a.name, b.name];
        if (!(beside || below) || (names.includes('crypt') && (names.includes('entry') || board.doors.length === 2))) continue;
        dig(board, beside ? {
          legs: [{ x: a.x + w, y: a.y + 4, w: 5, h: 2 }],
          ends: [
            { room: a, outer: { x: a.x + w, y: a.y + 4, w: 1, h: 2 }, inner: { x: a.x + w - 2, y: a.y + 4, w: 2, h: 2 } },
            { room: b, outer: { x: b.x - 1, y: b.y + 4, w: 1, h: 2 }, inner: { x: b.x, y: b.y + 4, w: 2, h: 2 } },
          ],
        } : {
          legs: [{ x: a.x + 6, y: a.y + h, w: 2, h: 4 }],
          ends: [
            { room: a, outer: { x: a.x + 6, y: a.y + h, w: 2, h: 1 }, inner: { x: a.x + 6, y: a.y + h - 2, w: 2, h: 2 } },
            { room: b, outer: { x: b.x + 6, y: b.y - 1, w: 2, h: 1 }, inner: { x: b.x + 6, y: b.y, w: 2, h: 2 } },
          ],
        });
      }
    }
    return board;
  }

  // ---- dressing rooms ----

  // A room with its own coordinates, from 0 in the top left corner of its inside.
  function createDecor(board, room, dice) {
    const { w, h } = room;
    const index = (x, y) => (y + room.y) * board.cols + x + room.x;
    const inside = (x, y) => x >= 0 && y >= 0 && x < w && y < h;
    const kept = new Uint8Array(w * h); // tiles where nothing may stand
    const keep = (x, y) => { if (inside(x, y)) kept[y * w + x] = 1; };
    for (const m of room.mouths) eachTile(m, (x, y) => keep(x - room.x, y - room.y));
    if (room.spawn) {
      eachTile({ x: room.spawn.x - 1, y: room.spawn.y - 1, w: 3, h: 3 }, keep);
      for (const [dx, dy] of SIDES) keep(room.spawn.x + 2 * dx, room.spawn.y + 2 * dy);
    }
    const d = {
      w, h, dice, inside,
      top: 0, // first row below any alcoves
      at: (x, y) => (inside(x, y) ? board.cells[index(x, y)] : '#'),
      put: (x, y, ch) => { board.cells[index(x, y)] = ch; },
      isPlain: (x, y) => inside(x, y) && d.at(x, y) === '.',
      canBlock: (x, y) => d.isPlain(x, y) && !kept[y * w + x],
      // Puts all of [x, y, character] or, if anything is in the way, none.
      place(tiles) {
        if (!tiles.every(([x, y]) => d.canBlock(x, y))) return false;
        for (const [x, y, ch] of tiles) d.put(x, y, ch);
        return true;
      },
    };
    return d;
  }

  const mirrorX = (d, tiles) => tiles.map(([x, y, ch]) => [d.w - 1 - x, y, ch]);
  const mirrorY = (d, tiles) => tiles.map(([x, y, ch]) => [x, d.h - 1 - y, ch]);
  // The same on the left and right, leaving out what would be there twice.
  const bothSides = (d, tiles) => tiles.concat(mirrorX(d, tiles).filter(([x, y]) => !tiles.some((t) => t[0] === x && t[1] === y)));

  // A pillar needs floor all around it, or its top would cover a wall and gaps would look odd.
  const standsFree = (d, [x, y]) => AROUND.every(([dx, dy]) => d.inside(x + dx, y + dy) && !DS.blocksPlayer(d.at(x + dx, y + dy)));

  function growFrom(d, x, y, size, ch, fits) {
    const patch = [[x, y]];
    if (!fits(x, y)) return;
    d.put(x, y, ch);
    for (let i = 0; i < size * 4 && patch.length < size; i++) {
      const [px, py] = d.dice.pick(patch);
      const [dx, dy] = d.dice.pick(SIDES);
      if (!fits(px + dx, py + dy)) continue;
      d.put(px + dx, py + dy, ch);
      patch.push([px + dx, py + dy]);
    }
  }

  // Each says whether it found room for all of itself.
  const FEATURES = {
    // Corners cut off in steps, alike on the left and right.
    cut(d, { size, corners = 'all' }) {
      const n = d.dice.num(size);
      const corner = [];
      for (let y = 0; y < n; y++) for (let x = 0; x < n - y; x++) corner.push([x, y, '#']);
      const upper = corners === 'bottom' || d.place(bothSides(d, corner));
      const lower = corners === 'top' || d.place(bothSides(d, mirrorY(d, corner)));
      return upper && lower;
    },

    // A thick wall with evenly spaced niches in it. room: rows that must be left beside it.
    alcoves(d, { side, depth, room = 7 }) {
      if (d.h - depth < room) return false;
      const plans = [];
      for (const wide of [2, 3]) {
        for (const pier of [1, 2]) {
          for (let n = 2; n <= 5; n++) {
            const rest = d.w - n * wide - (n - 1) * pier;
            if (rest >= 2 && rest <= 6 && rest % 2 === 0) plans.push({ wide, pier, end: rest / 2 });
          }
        }
      }
      if (plans.length === 0) return false;
      const { wide, pier, end } = d.dice.pick(plans);
      const tiles = [];
      for (let x = 0; x < d.w; x++) {
        const along = (x - end) % (wide + pier);
        if (x >= end && x < d.w - end && along < wide) continue;
        for (let y = 0; y < depth; y++) tiles.push([x, y, '#']);
      }
      if (!d.place(side === 'top' ? tiles : mirrorY(d, tiles))) return false;
      if (side === 'top') d.top = depth;
      return true;
    },

    // A stub of wall on each side, about halfway down. It holds a torch for the lower half.
    pilasters(d) {
      if (d.h < 8) return true; // low enough for the light from above
      const middle = Math.floor(d.h / 2);
      return [middle, middle - 1, middle + 1].some((y) => d.place(bothSides(d, [[0, y, '#']])));
    },

    pillars(d, { x, y }) {
      const [px, py] = [d.dice.num(x), d.dice.num(y)];
      const rows = d.h - 1 - 2 * py >= 3 ? [py, d.h - 1 - py] : [py];
      const placed = rows.filter((row) => {
        const pair = bothSides(d, [[px, row, 'P']]);
        return pair.length === 2 && d.w - 1 - 2 * px >= 3 && pair.every((t) => standsFree(d, t)) && d.place(pair);
      });
      return placed.length === rows.length;
    },

    // Two rows of pillars along the room.
    colonnade(d, { y, every }) {
      const row = d.dice.num(y);
      const step = d.dice.num(every);
      let missing = 0;
      for (let x = Math.floor((d.w - 1 - step) / 2); x >= 2; x -= step) {
        for (const at of [row, d.h - 1 - row]) {
          const pair = bothSides(d, [[x, at, 'P']]);
          if (!pair.every((t) => standsFree(d, t)) || !d.place(pair)) missing++;
        }
      }
      return missing === 0;
    },

    // foot: so much wider on each side in its lower half.
    rug(d, { w, h, at = 'centre', foot = 0 }) {
      const wide = w + ((d.w - w) % 2 ? 1 : 0); // as even or odd as the room, to lie in its middle
      const high = Math.min(h, d.h - d.top - 2);
      const top = at === 'top' ? d.top + 1 : d.top + Math.floor((d.h - d.top - high) / 2);
      const left = (d.w - wide) / 2;
      const tiles = [];
      for (let y = 0; y < high; y++) {
        const more = y >= high / 2 ? foot : 0;
        for (let x = -more; x < wide + more; x++) tiles.push([left + x, top + y, 'r']);
      }
      // People may walk on it, so it can lie in front of an opening too.
      if (!tiles.every(([x, y]) => d.isPlain(x, y))) return false;
      for (const [x, y, ch] of tiles) d.put(x, y, ch);
      return true;
    },

    stacks(d, { corners, size }) {
      let places = [0, 1, 2, 3]; // 1 is right, 2 is bottom
      if (corners === 'top') places = [0, 1];
      if (corners === 'bottom') places = [2, 3];
      if (corners === 'any') places = d.dice.shuffled(places).slice(0, d.dice.int(1, 3));
      const placed = places.filter((place) => {
        const pile = d.dice.pick(PILES[size]).flatMap((row, y) => [...row].map((ch, x) => [x, y, ch]));
        // Out of a cut corner it stands along the wall, a little further in.
        for (let shift = 0; shift < 3; shift++) {
          let tiles = pile.map(([x, y, ch]) => [x + shift, y, ch]);
          if (place & 1) tiles = mirrorX(d, tiles);
          if (place & 2) tiles = mirrorY(d, tiles);
          if (d.place(tiles)) return true;
        }
        return false;
      });
      return placed.length === places.length;
    },

    // Crates and barrels in a row along a wall, alike on both sides.
    lined(d, { side, run }) {
      const n = d.dice.num(run);
      const from = d.dice.int(1, Math.max(1, Math.floor(d.w / 2) - n - 2));
      const tiles = Array.from({ length: n }, (_, i) => [from + i, d.top, d.dice.chance(0.65) ? 'C' : 'B']);
      return d.place(bothSides(d, side === 'top' ? tiles : tiles.map(([x, , ch]) => [x, d.h - 1, ch])));
    },

    // Blocks of goods with ways between them.
    islands(d, { w, h }) {
      const x = Math.floor((d.w / 2 - 1 - w) / 2) + (d.w >= 2 * w + 6 ? 1 : 0);
      const block = [];
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) block.push([Math.max(2, x) + i, j, d.dice.chance(0.7) ? 'C' : 'B']);
      const rows = d.h >= 3 * 2 + 2 * h + 2 ? [2, d.h - 2 - h] : [Math.floor((d.h - h) / 2)];
      return rows.filter((y) => d.place(bothSides(d, block.map(([i, j, ch]) => [i, j + y, ch])))).length === rows.length;
    },

    // Rows of shelves on both sides of an aisle, with ways two tiles wide between them.
    shelves(d, { aisle }) {
      const middle = aisle + ((d.w - aisle) % 2);
      const end = (d.w - middle) / 2;
      const start = d.dice.int(0, 1) ? 0 : 2; // against the walls or clear of them
      let placed = 0;
      for (let y = d.top + 2; y < d.h - 2; y++) {
        const row = [];
        for (let x = start; x < end; x++) row.push([x, y, d.dice.chance(0.12) ? 'B' : 'C']);
        if (!d.place(bothSides(d, row))) continue; // an opening is there: a little further on
        placed++;
        y += 2;
      }
      return placed > 1;
    },

    // Water in the middle, x and y tiles from the walls, its corners cut in steps.
    pool(d, { x, y, corners, bridge = null, pillars = false }) {
      const [left, top] = [d.dice.num(x), d.dice.num(y) + d.top];
      const [right, bottom] = [d.w - 1 - left, d.h - 1 - d.dice.num(y)];
      if (right - left < 2 || bottom - top < 1) return false;
      const tiles = [];
      for (let j = top; j <= bottom; j++) {
        for (let i = left; i <= right; i++) {
          const corner = Math.min(i - left, right - i) + Math.min(j - top, bottom - j);
          if (corner >= Math.min(corners, Math.floor((bottom - top) / 2))) tiles.push([i, j, '~']);
        }
      }
      if (!d.place(tiles)) return false;
      const [cx, cy] = [Math.floor((d.w - 1) / 2), Math.floor((top + bottom) / 2)];
      for (const [i, j] of tiles) {
        if ((bridge === 'across' && (j === cy || j === cy + 1)) || (bridge === 'down' && (i === cx || i === cx + 1 || i === d.w - 1 - cx))) d.put(i, j, '=');
      }
      if (!pillars) return true;
      const px = left + Math.max(2, Math.floor((right - left) / 4));
      for (const j of [top + 1, bottom - 1]) {
        const pair = bothSides(d, [[px, j]]);
        // In deep water only, where they look like they stand in it.
        if (pair.every(([i]) => SIDES.every(([dx, dy]) => d.at(i + dx, j + dy) === '~'))) for (const [i] of pair) d.put(i, j, 'P');
      }
      return true;
    },

    // Water from wall to wall, with one or two bridges.
    stream(d, { width }) {
      const wide = d.dice.num(width);
      const bridges = d.h >= 11 ? [2, d.h - 4] : [d.dice.int(2, d.h - 4)];
      const tiles = [];
      let drift = 0;
      for (let y = 0; y < d.h; y++) {
        const crossing = bridges.some((b) => y >= b - 1 && y <= b + 2);
        if (!crossing && y > 0 && d.dice.chance(0.4)) drift = d.dice.int(0, 1); // its banks are not quite straight
        const planks = bridges.some((b) => y === b || y === b + 1);
        for (let x = 0; x < wide; x++) tiles.push([drift + x, y, planks ? '=' : '~']);
      }
      const lefts = Array.from({ length: d.w - 5 - wide }, (_, i) => i + 3);
      return d.dice.shuffled(lefts).some((left) => d.place(tiles.map(([x, y, ch]) => [left + x, y, ch])));
    },

    // Two small basins at the sides.
    basins(d, { w, h }) {
      const tiles = [];
      const y = d.top + Math.floor((d.h - d.top - h) / 2);
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) tiles.push([1 + i, y + j, '~']);
      return d.w >= 2 * w + 7 && d.place(bothSides(d, tiles));
    },

    // Uneven walls: every corner cut its own way, bulges between them, and rocks in the open.
    rocks(d, { corners, bumps, lumps }) {
      for (let place = 0; place < 4; place++) {
        const [across, down] = [d.dice.num(corners), d.dice.num(corners)];
        let tiles = [];
        for (let y = 0; y < down; y++) for (let x = 0; x < Math.ceil((across * (down - y)) / down); x++) tiles.push([x, y, '#']);
        if (place & 1) tiles = mirrorX(d, tiles);
        if (place & 2) tiles = mirrorY(d, tiles);
        d.place(tiles);
      }
      for (let i = d.dice.num(bumps); i > 0; i--) {
        const n = d.dice.int(2, 4);
        const upright = d.dice.chance(0.4);
        const from = d.dice.int(2, (upright ? d.h : d.w) - 2 - n);
        const far = d.dice.chance(0.5);
        d.place(Array.from({ length: n }, (_, k) => (upright
          ? [far ? d.w - 1 : 0, from + k, '#'] : [from + k, far ? d.h - 1 : 0, '#'])));
      }
      for (let i = 0; i < lumps; i++) {
        const [x, y] = [d.dice.int(4, d.w - 6), d.dice.int(3, d.h - 5)];
        const rock = [[x, y, '#'], [x + 1, y, '#'], d.dice.pick([[x, y + 1, '#'], [x + 1, y + 1, '#'], [x + 2, y, '#'], [x - 1, y, '#']])];
        if (rock.every(([i2, j]) => AROUND.every(([dx, dy]) => d.isPlain(i2 + dx, j + dy)))) d.place(rock);
      }
      return true; // no two need to look alike, so nothing is ever missing
    },
  };

  // ---- pillars of the crypt ----

  // Every way to set them up, as [columns from the side, rows from the top or bottom].
  const RINGS = [[3, 2], [2, 2], [3, 3], [4, 2], [2, 3], [4, 3], [5, 2]];

  // Two or four pillars, clear of the doors and of the middle where the king sleeps.
  function raisePillars(d, room, doors) {
    const middle = [(d.w - 1) / 2, (d.h - 1) / 2];
    const clearOf = [middle];
    for (const door of doors) eachTile(door, (x, y) => clearOf.push([x - room.x, y - room.y]));
    const good = (t) => standsFree(d, t) && clearOf.every(([x, y]) => Math.hypot(t[0] - x, t[1] - y) > 2.2);
    const plans = d.dice.shuffled(RINGS).flatMap(([x, y]) => {
      const [upper, lower] = [bothSides(d, [[x, d.top + y, 'P']]), bothSides(d, [[x, d.h - 1 - y, 'P']])];
      return [upper.concat(lower), [upper[0], lower[1]], [upper[1], lower[0]], upper, lower];
    });
    // Four if possible; pairs come at other times.
    const four = d.dice.chance(0.7);
    const works = (p) => p.every(good) && d.place(p);
    return (four && plans.some((p) => p.length === 4 && works(p))) || plans.some((p) => p.length === 2 && works(p));
  }

  // ---- signs of age ----

  function wearDown(d, { moss, cracks, bones }) {
    const plain = d.isPlain;
    const spots = [];
    for (let y = 0; y < d.h; y++) for (let x = 0; x < d.w; x++) if (plain(x, y)) spots.push([x, y]);
    if (spots.length === 0) return;
    const sides = ([x, y], test) => SIDES.filter(([dx, dy]) => test(d.at(x + dx, y + dy))).length;
    const isWet = (ch) => ch === '~';
    // Damp: beside water, and in corners.
    for (const t of spots) if (sides(t, isWet) > 0 && d.dice.chance(0.35)) d.put(...t, 'm');
    const corners = spots.filter((t) => sides(t, isShell) >= 2);
    const from = (list) => d.dice.pick(list.length > 0 ? list : spots);
    for (let i = d.dice.num(moss); i > 0; i--) growFrom(d, ...from(corners), d.dice.int(3, 7), 'm', plain);
    for (let i = d.dice.num(cracks); i > 0; i--) growFrom(d, ...d.dice.pick(spots), d.dice.int(1, 3), ',', plain);
    const edges = spots.filter((t) => sides(t, DS.blocksPlayer) > 0);
    for (let i = d.dice.num(bones); i > 0; i--) growFrom(d, ...from(edges), 1, 'b', plain);
  }

  // ---- is a room still sound? ----

  // Someone two tiles wide must get from each opening to every other, everyone else to every
  // free tile, and enough of the room must be left. The king needs most of the crypt.
  function isSound(board, room) {
    const { w, h } = room;
    const free = new Uint8Array(w * h);
    let open = 0;
    eachTile(room, (x, y) => { if (isFree(board, x, y)) { free[(y - room.y) * w + x - room.x] = 1; open++; } });
    const flood = (start, fits) => {
      const seen = new Uint8Array(w * h);
      const queue = [];
      const visit = (x, y) => {
        if (x < 0 || y < 0 || x >= w || y >= h || seen[y * w + x] || !fits(x, y)) return;
        seen[y * w + x] = 1;
        queue.push(y * w + x);
      };
      visit(...start);
      for (let i = 0; i < queue.length; i++) for (const [dx, dy] of SIDES) visit((queue[i] % w) + dx, Math.floor(queue[i] / w) + dy);
      return queue;
    };
    const isOpen = (x, y) => free[y * w + x] === 1;
    const fitsTwo = (x, y) => x < w - 1 && y < h - 1 && isOpen(x, y) && isOpen(x + 1, y) && isOpen(x, y + 1) && isOpen(x + 1, y + 1);
    const start = [room.mouths[0].x - room.x, room.mouths[0].y - room.y];
    const wide = new Set(flood(start, fitsTwo).flatMap((i) => [i, i + 1, i + w, i + w + 1]));
    const reached = (x, y) => wide.has((y - room.y) * w + x - room.x);
    const share = room.name === 'crypt' ? 0.75 : 0.6;
    let sound = open >= 34 && flood(start, isOpen).length === open && wide.size >= open * share;
    for (const m of room.mouths) eachTile(m, (x, y) => { sound = sound && reached(x, y); });
    if (room.name === 'crypt') sound = sound && reached(room.x + Math.floor(w / 2), room.y + Math.floor(h / 2));
    if (room.spawn) sound = sound && reached(room.x + room.spawn.x, room.y + room.spawn.y);
    return sound;
  }

  function dressRoom(board, room, dice) {
    const { looks, wear } = RECIPES[room.name];
    if (room.name === 'entry') room.spawn = { x: Math.floor((room.w - 1) / 2), y: room.h - 3 };
    const read = () => {
      const out = [];
      eachTile(room, (x, y) => out.push(board.cells[y * board.cols + x]));
      return out;
    };
    const write = (chars) => {
      let i = 0;
      eachTile(room, (x, y) => { board.cells[y * board.cols + x] = chars[i++]; });
    };
    const bare = read();
    let best = null;
    let least = Infinity;
    // The last time, if nothing was any good, it stays bare.
    for (let i = 0; i <= DRESS_TRIES && least > 0 && (i < DRESS_TRIES || !best); i++) {
      write(bare);
      const d = createDecor(board, room, dice);
      let missing = 0;
      for (const [feature, options] of i < DRESS_TRIES ? dice.pick(looks) : []) {
        if (!FEATURES[feature](d, options)) missing += WATERY.has(feature) ? 10 : 1;
      }
      if (room.name === 'crypt') raisePillars(d, room, board.doors);
      if (missing >= least || !isSound(board, room)) continue;
      best = read();
      least = missing;
    }
    write(best || bare);
    wearDown(createDecor(board, room, dice), wear);
  }

  // ---- walls and torches ----

  // A wall wherever something that is not floor touches floor.
  function raiseWalls(board) {
    const { cols, cells } = board;
    const floor = [];
    cells.forEach((ch, i) => { if (!isShell(ch)) floor.push(i); });
    for (const i of floor) for (const [dx, dy] of AROUND) if (cells[i + dy * cols + dx] === ' ') cells[i + dy * cols + dx] = '#';
    // What was filled inside a room but touches no floor is solid rock.
    const bare = [];
    cells.forEach((ch, i) => {
      if (ch !== '#') return;
      const [x, y] = [i % cols, Math.floor(i / cols)];
      if (AROUND.every(([dx, dy]) => isShell(charAt(board, x + dx, y + dy)))) bare.push(i);
    });
    for (const i of bare) cells[i] = ' ';
  }

  // Can a torch hang there, seen from the floor below it?
  const isFace = (board, x, y) => charAt(board, x, y) === '#' && !isShell(charAt(board, x, y + 1));

  const nearestTorch = (board, x, y) => board.torches.reduce((d, t) => Math.min(d, Math.hypot(t.x - x, t.y - y)), Infinity);

  function hang(board, x, y) {
    board.cells[y * board.cols + x] = 'T';
    board.torches.push({ x, y });
  }

  function lightRoom(board, room, dice) {
    const faces = [];
    eachTile(room, (x, y) => { if (isFace(board, x, y - 1)) faces.push({ x, y: y - 1 }); });
    const upper = faces.filter((f) => f.y < room.y + 3);
    // Evenly along the wall at the top, alike on both sides.
    const n = room.w < 14 ? 2 : room.w < 18 ? 3 : 4;
    const nudge = dice.int(0, 1);
    for (let i = 0; i < n; i++) {
      const left = i < n / 2 ? i : n - 1 - i;
      const from = Math.round(((left + 0.5) * room.w) / n - 0.5) + (n === 2 || i !== left ? nudge : 0);
      const x = room.x + (i === left ? from : room.w - 1 - from);
      const at = upper.filter((f) => nearestTorch(board, f.x, f.y) >= TORCH_SPACING - 1)
        .reduce((a, b) => (!a || Math.abs(b.x - x) < Math.abs(a.x - x) ? b : a), null);
      if (at) hang(board, at.x, at.y);
    }
    // Lower down on whatever wall stands out into the room.
    for (const f of faces) if (f.y >= room.y + 3 && nearestTorch(board, f.x, f.y) >= TORCH_SPACING) hang(board, f.x, f.y);
  }

  // Long corridors get torches: on their upper walls, and in upright ones over a niche.
  function lightCorridors(board, dice) {
    const { cols, rows, owner, cells } = board;
    const isAlone = (rect) => {
      let alone = true;
      eachTile({ x: rect.x - 1, y: rect.y - 1, w: rect.w + 2, h: rect.h + 2 }, (x, y) => {
        if (x < 0 || y < 0 || x >= cols || y >= rows || (owner[y * cols + x] && owner[y * cols + x] !== CORRIDOR)) alone = false;
      });
      return alone && rect.x > 0 && rect.x + rect.w < cols && rect.y > 1;
    };
    for (const leg of board.links.flatMap((l) => l.legs)) {
      if (leg.w >= leg.h) {
        const middle = leg.x + Math.floor(leg.w / 2);
        const at = Array.from({ length: leg.w }, (_, i) => leg.x + i)
          .filter((x) => isFace(board, x, leg.y - 1) && nearestTorch(board, x, leg.y - 1) >= TORCH_SPACING + 1)
          .reduce((a, b) => (a === null || Math.abs(b - middle) < Math.abs(a - middle) ? b : a), null);
        if (at !== null) hang(board, at, leg.y - 1);
      } else if (leg.h >= 7) {
        const niche = { x: dice.chance(0.5) ? leg.x - 1 : leg.x + leg.w, y: leg.y + Math.floor(leg.h / 2) - 1, w: 1, h: 2 };
        // Solid all round but for the corridor that it belongs to.
        const outside = { x: niche.x < leg.x ? niche.x - 1 : niche.x, y: niche.y - 1, w: 2, h: 4 };
        let solid = isAlone(niche);
        if (solid) eachTile(outside, (x, y) => { if (owner[y * cols + x]) solid = false; });
        if (!solid || nearestTorch(board, niche.x, niche.y - 1) < TORCH_SPACING + 1) continue;
        eachTile(niche, (x, y) => {
          owner[y * cols + x] = CORRIDOR;
          cells[y * cols + x] = '.';
        });
        raiseWalls(board);
        hang(board, niche.x, niche.y - 1);
      }
    }
  }

  function lightUp(board, dice) {
    board.torches = [];
    for (const room of board.rooms) lightRoom(board, room, dice);
    lightCorridors(board, dice);
    for (let y = 0; y < board.rows && board.torches.length < FEWEST_TORCHES; y++) {
      for (let x = 0; x < board.cols; x++) {
        if (isFace(board, x, y) && board.torches.length < FEWEST_TORCHES && nearestTorch(board, x, y) >= 2) hang(board, x, y);
      }
    }
  }

  function wearCorridors(board, dice) {
    const { cols, cells } = board;
    for (const leg of board.links.flatMap((l) => l.legs)) {
      const d = {
        dice,
        put: (x, y, ch) => { cells[y * cols + x] = ch; },
      };
      const plain = (x, y) => within(leg, x, y) && cells[y * cols + x] === '.';
      const somewhere = () => [dice.int(leg.x, leg.x + leg.w - 1), dice.int(leg.y, leg.y + leg.h - 1)];
      for (let n = Math.ceil((leg.w * leg.h) / 14); n > 0; n--) growFrom(d, ...somewhere(), dice.int(1, 3), dice.chance(0.7) ? ',' : 'm', plain);
      if (dice.chance(0.2)) growFrom(d, ...somewhere(), 1, 'b', plain);
    }
  }

  // ---- all of it ----

  function findLayout(dice) {
    for (let i = 0; i < LAYOUT_TRIES; i++) {
      const layout = layOut(dice);
      if (layout && joinRooms(layout, dice)) return layout.board;
    }
    return plainLayout(dice);
  }

  // A new map of the shape that DS.createMap returns. The same numbers give the same map.
  function createFloor(random) {
    const dice = createDice(random);
    const board = findLayout(dice);
    for (const room of board.rooms) dressRoom(board, room, dice);
    raiseWalls(board);
    wearCorridors(board, dice);
    lightUp(board, dice);

    const { cols, rows, cells } = board;
    const named = (name) => board.rooms.find((r) => r.name === name);
    const [entry, crypt] = [named('entry'), named('crypt')];
    cells[(entry.y + entry.spawn.y) * cols + entry.x + entry.spawn.x] = 'S';
    const grid = Array.from({ length: rows }, (_, y) => cells.slice(y * cols, (y + 1) * cols).join(''));
    return DS.createMap(grid, {
      rooms: board.rooms.map(({ name, x, y, w, h }) => ({ name, x, y, w, h })),
      doors: board.doors.map(({ x, y, w, h }) => ({ x, y, w, h })),
      start: 'entry',
      boss: 'crypt',
      stairs: { x: crypt.x + Math.floor((crypt.w - 1) / 2), y: crypt.y + Math.floor((crypt.h - 1) / 2) },
    });
  }

  DS.createFloor = createFloor;
})(window.DS);
