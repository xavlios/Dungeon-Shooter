(function () {
  'use strict';
  const { test, assert, D } = Harness;
  const FLOORS = ['.', ',', 'm', 'b', 'r', '=', 'S'];
  const SOLIDS = ['#', 'T', 'P', 'C', 'B', ' '];

  test('map: TILE is 16', () => assert.eq(D.TILE, 16));

  test('map: custom map reports its size in tiles and pixels', () => {
    const m = D.createMap(['#####', '#S..#', '#####']);
    assert.same([m.cols, m.rows, m.width, m.height], [5, 3, 80, 48]);
  });

  test('map: grid keeps the characters it was given', () => {
    const rows = ['#T#P#', '#S.,#', 'mbr=~', 'CB  #'];
    const m = D.createMap(rows);
    assert.eq(m.grid.length, 4, 'grid rows');
    for (let y = 0; y < 4; y++) {
      assert.eq(m.grid[y].length, 5, `length of row ${y}`);
      for (let x = 0; x < 5; x++) {
        if (rows[y][x] !== 'S') assert.eq(m.grid[y][x], rows[y][x], `tile ${x},${y}`);
      }
    }
  });

  test('map: spawn is the centre of the S tile', () => {
    const m = D.createMap(['#####', '#..S#', '#####']);
    assert.same([m.spawn.x, m.spawn.y], [56, 24]);
  });

  test('map: torches are the centres of the T tiles', () => {
    const m = D.createMap(['#T##T', '#S..#', '##T##']);
    const got = m.torches.map((t) => [t.x, t.y]).sort((a, b) => a[1] - b[1] || a[0] - b[0]);
    assert.same(got, [[24, 8], [72, 8], [40, 40]]);
  });

  test('map: no T tiles means no torches', () => {
    assert.eq(D.createMap(['###', '#S#', '###']).torches.length, 0);
  });

  test('map: a single S tile is a valid map', () => {
    const m = D.createMap(['S']);
    assert.same([m.cols, m.rows, m.spawn.x, m.spawn.y], [1, 1, 8, 8]);
  });

  for (const [name, rows] of [
    ['no rows', []], ['one empty row', ['']], ['several empty rows', ['', '']],
    ['a short row', ['####', '#S#', '####']], ['a long row', ['###', '#S##', '###']],
    ['an unknown character', ['###', '#S?', '###']], ['a lower-case s', ['####', '#Ss#', '####']],
    ['no S', ['###', '#.#', '###']], ['two S in one row', ['####', '#SS#', '####']],
    ['two S in different rows', ['###', '#S#', '#S#', '###']],
  ]) {
    test(`map: throws for ${name}`, () => {
      const create = D.createMap; // fail as "missing", not as a passing throw
      assert.throws(() => create(rows), `createMap(${JSON.stringify(rows)})`);
    });
  }

  test('map: tileAt uses half-open tile bounds', () => {
    const m = D.createMap(['#T#', 'PSC', '#~#']);
    assert.eq(D.tileAt(m, 0, 0), '#', '0,0');
    assert.eq(D.tileAt(m, 15.99, 15.99), '#', '15.99,15.99');
    assert.eq(D.tileAt(m, 16, 0), 'T', '16,0');
    assert.eq(D.tileAt(m, 0, 16), 'P', '0,16');
    assert.eq(D.tileAt(m, 32, 31.99), 'C', '32,31.99');
    assert.eq(D.tileAt(m, 31.99, 47.99), '~', '31.99,47.99');
  });

  test('map: tileAt outside the map is void', () => {
    const m = D.createMap(['###', '#S#', '###']);
    for (const [x, y] of [[-0.01, 24], [24, -0.01], [48, 24], [24, 48], [-500, -500], [9999, 9999],
      [Infinity, 24], [24, -Infinity]]) {
      assert.eq(D.tileAt(m, x, y), ' ', `tileAt ${x},${y}`);
    }
  });

  test('map: walls, props, water and void block the player', () => {
    for (const ch of [...SOLIDS, '~']) assert.eq(D.blocksPlayer(ch), true, `blocksPlayer '${ch}'`);
  });
  test('map: floors do not block the player', () => {
    for (const ch of FLOORS) assert.eq(D.blocksPlayer(ch), false, `blocksPlayer '${ch}'`);
  });
  test('map: walls, props and void block bullets', () => {
    for (const ch of SOLIDS) assert.eq(D.blocksBullet(ch), true, `blocksBullet '${ch}'`);
  });
  test('map: floors and water do not block bullets', () => {
    for (const ch of [...FLOORS, '~']) assert.eq(D.blocksBullet(ch), false, `blocksBullet '${ch}'`);
  });

  // ---- the dungeon ----
  const at = (m, x, y) => (x < 0 || y < 0 || x >= m.cols || y >= m.rows ? ' ' : m.grid[y][x]);
  const count = (m, ch) => m.grid.join('').split(ch).length - 1;

  // Flood fill over tile coordinates. Returns a Set of "x,y".
  function flood(sx, sy, open) {
    const seen = new Set([`${sx},${sy}`]);
    const todo = [[sx, sy]];
    while (todo.length) {
      const [x, y] = todo.pop();
      for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
        const key = `${nx},${ny}`;
        if (!seen.has(key) && open(nx, ny)) { seen.add(key); todo.push([nx, ny]); }
      }
    }
    return seen;
  }

  // Props and water stand inside rooms, so only walls and void bound a room or corridor.
  const isShell = (ch) => ch === '#' || ch === 'T' || ch === ' ';
  // True when the k x k block with top-left tile (x, y) holds no wall or void.
  function blockOpen(m, x, y, k) {
    for (let j = 0; j < k; j++) for (let i = 0; i < k; i++) if (isShell(at(m, x + i, y + j))) return false;
    return true;
  }

  test('dungeon: at least 56x40 tiles with consistent sizes', () => {
    const m = D.createMap();
    assert.ok(m.cols >= 56, `cols ${m.cols}`);
    assert.ok(m.rows >= 40, `rows ${m.rows}`);
    assert.same([m.width, m.height], [m.cols * 16, m.rows * 16]);
    assert.eq(m.grid.length, m.rows, 'grid rows');
    m.grid.forEach((r, y) => assert.eq(r.length, m.cols, `length of row ${y}`));
  });

  test('dungeon: is the same every time', () => assert.same(D.createMap().grid, D.createMap().grid));

  test('dungeon: at least 14 torches, one per T tile', () => {
    const m = D.createMap();
    assert.ok(m.torches.length >= 14, `torches ${m.torches.length}`);
    assert.eq(m.torches.length, count(m, 'T'), 'torch count');
    for (const t of m.torches) assert.eq(D.tileAt(m, t.x, t.y), 'T', `tile under torch ${t.x},${t.y}`);
  });

  test('dungeon: spawn is a tile centre on walkable floor', () => {
    const m = D.createMap();
    assert.same([m.spawn.x % 16, m.spawn.y % 16], [8, 8]);
    assert.eq(D.blocksPlayer(D.tileAt(m, m.spawn.x, m.spawn.y)), false, 'spawn blocks');
  });

  test('dungeon: the edge is fully closed', () => {
    const m = D.createMap();
    for (let y = 0; y < m.rows; y++) {
      for (let x = 0; x < m.cols; x++) {
        if (x === 0 || y === 0 || x === m.cols - 1 || y === m.rows - 1) {
          assert.ok(D.blocksPlayer(at(m, x, y)), `edge tile ${x},${y} is open`);
        }
      }
    }
  });

  test('dungeon: every walkable tile is reachable from spawn', () => {
    const m = D.createMap();
    const seen = flood(Math.floor(m.spawn.x / 16), Math.floor(m.spawn.y / 16),
      (x, y) => !D.blocksPlayer(at(m, x, y)));
    for (let y = 0; y < m.rows; y++) {
      for (let x = 0; x < m.cols; x++) {
        if (!D.blocksPlayer(at(m, x, y))) assert.ok(seen.has(`${x},${y}`), `tile ${x},${y} is cut off`);
      }
    }
  });

  test('dungeon: has the features of all six rooms', () => {
    const m = D.createMap();
    for (const [ch, what] of [['r', 'rug'], ['P', 'pillars'], ['~', 'water'], ['=', 'plank bridge'],
      ['C', 'crates'], ['B', 'barrels'], ['b', 'bones'], ['m', 'moss']]) {
      assert.ok(count(m, ch) > 0, `no ${what} ('${ch}')`);
    }
  });

  test('dungeon: the plank bridge touches water', () => {
    const m = D.createMap();
    let touching = 0;
    m.grid.forEach((row, y) => [...row].forEach((ch, x) => {
      if (ch === '=' && [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([i, j]) => at(m, x + i, y + j) === '~')) touching++;
    }));
    assert.ok(touching > 0, 'no plank is next to water');
  });

  test('dungeon: at least six distinct rooms', () => {
    // A room is a connected area wide enough for a k x k block; narrower corridors
    // drop out and separate them. Any of k = 3, 4, 5 may show the six rooms.
    const m = D.createMap();
    const counts = [3, 4, 5].map((k) => {
      const seen = new Set();
      let rooms = 0;
      for (let y = 0; y < m.rows; y++) {
        for (let x = 0; x < m.cols; x++) {
          if (seen.has(`${x},${y}`) || !blockOpen(m, x, y, k)) continue;
          rooms++;
          flood(x, y, (i, j) => blockOpen(m, i, j, k)).forEach((key) => seen.add(key));
        }
      }
      return rooms;
    });
    assert.ok(Math.max(...counts) >= 6, `rooms found with 3, 4 and 5 tile blocks: ${counts}`);
  });

  test('dungeon: every themed room can be reached through openings two tiles wide', () => {
    const m = D.createMap();
    const sx = Math.floor(m.spawn.x / 16);
    const sy = Math.floor(m.spawn.y / 16);
    const from = [[sx, sy], [sx - 1, sy], [sx, sy - 1], [sx - 1, sy - 1]].find(([x, y]) => blockOpen(m, x, y, 2));
    assert.ok(from, 'spawn is not in a space two tiles wide');
    const found = new Set();
    flood(from[0], from[1], (x, y) => blockOpen(m, x, y, 2)).forEach((key) => {
      const [x, y] = key.split(',').map(Number);
      for (const [i, j] of [[0, 0], [1, 0], [0, 1], [1, 1]]) found.add(at(m, x + i, y + j));
    });
    for (const ch of 'rP~=CBbm') assert.ok(found.has(ch), `no two-tile-wide way to '${ch}'`);
  });

  test('dungeon: no corridor is only one tile wide', () => {
    // Three or more tiles in a line, each squeezed between walls on both sides.
    const m = D.createMap();
    const pinched = (x, y, dx, dy) => !isShell(at(m, x, y))
      && isShell(at(m, x + dy, y + dx)) && isShell(at(m, x - dy, y - dx));
    for (let y = 0; y < m.rows; y++) {
      for (let x = 0; x < m.cols; x++) {
        for (const [dx, dy] of [[1, 0], [0, 1]]) {
          const narrow = [0, 1, 2].every((i) => pinched(x + dx * i, y + dy * i, dx, dy));
          assert.ok(!narrow, `one-tile-wide corridor at ${x},${y}`);
        }
      }
    }
  });
})();
