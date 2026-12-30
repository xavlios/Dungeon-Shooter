// Maps and tile queries, and the hand-made dungeon. Random ones are made in floors.js.
// Pure logic: no DOM, no canvas.
window.DS = window.DS || {};

(function (DS) {
  'use strict';

  const TILE = 16;

  // # wall   T wall with torch   P pillar   C crate   B barrel   ~ water   (space) void
  // . floor  , cracked floor     m moss     b bones   r rug      = plank bridge   S spawn
  //
  //   crypt ------ shrine ------ armoury
  //     |            |              |
  //   guard room - pillared hall - flooded chamber (bridge links its two banks)
  //     |            |              |
  //   storeroom -- entry hall --- cave-in
  const DUNGEON = [
    ' #### #### ####                                             ',
    ' #bb# #b.# #,b#          ##T###T##          #####T####      ',
    '##..#T#..#T#..##        ##.......##   ####T##BCC....C#      ',
    '#..............#       ##...,.,...##  #..............##T### ',
    '#..P...,....P..####T####.P.rrrrr.P.####....,..........,...##',
    '#....b.....................rrrrr.....,...####..,...........#',
    '#......,,.........,........rrrrr.........#  #..............#',
    '#..P........P..#########.P.......P.#######  ##...P....P....#',
    '#.........b....#       ##...,.....##         ##.......,,...#',
    '#mm............#        ##.......##           ##########..##',
    '#bmm.....,...,b#         ###...###                     #.,# ',
    '##bm..........##           #...#                       #..# ',
    ' #####..#######            #..,#             ##T#######T..# ',
    '     #m.#                  #.,.#            ##m.~~~~~~~...# ',
    '     #.m#                  #...#           ##m..~~~~~~~~..##',
    '     #..#          ###T###T#...#T###T###   #mm.~~~~~~~~~...#',
    '  ###T..T###      ##...................##  #m..~~P~~~P~~...#',
    ' ##CC.....B##     #....,..........m.....#  #...~~~~~~~~~..m#',
    ' #C........B#     #..........,......mm..#  #..~~~~~~~~~~~..#',
    ' #..........#     #...P...P.....P...P...#  #...~~~~~~~~~...#',
    ' #...rrrr...###T###.......,.............##T#....~~~~~~~....#',
    ' #...rrrr......,............,,.............m.,.=========...#',
    ' #............,..............,,...........m....=========.,.#',
    ' #,........b#######..,..................####...~~~~~~~~....#',
    ' ##,,.....b##     #...P...P.....P..,,,..#  #..~~~P~~~P~~...#',
    '  ###..#####      #................,....#  ##m.~~~~~~~~~..##',
    '    #.,#          #.C............,,...bB#   ##mm~~~~~~~...# ',
    '    #..T##        ##CB...............bB##    ###########..# ',
    '    #..b.#         #########...#########               #.,# ',
    '    #...b#                 #...#                       #m.# ',
    '    #,.###                 #,..#                       #.m# ',
    '####T..##T#####            #...#            ###T## ###T#..# ',
    '#CCB...C..CCBB#      #####T#...#T#####     ##mm..###,...,.##',
    '#CB.........CB#      #BC....rrr....,C#    ##mm......,,...,m#',
    '#C............#      #B.....rrr......#   ##mmm....#...,...m#',
    '#...CCB..BCC..####T###...P..rrr..P...#   #mm.....##,.....m##',
    '#...BCC..CCB.....,.........rrrrr.....##T##.m..,..###,......#',
    '#...............,..........rrrrr.........m.....,..#..,.....#',
    '#C,..........B########.....rrrrr....,...m.....,...........m#',
    '#CB..,....B.BC#      #...P.......P...######m....,,....mm...#',
    '##CCB...,CCBC##      #,......S......B#    ##mm...C..,..mmm##',
    ' #############       ##,...........B##     ##mm..#,....mm## ',
    '                      ###############       ###..##..mm###  ',
    '                                              ##########    ',
  ];

  // In tiles. Rooms cover the interiors only: corridors and doorways belong to no room.
  const DUNGEON_META = {
    rooms: [
      { name: 'crypt', x: 1, y: 1, w: 14, h: 11 },
      { name: 'shrine', x: 24, y: 2, w: 11, h: 8 },
      { name: 'armoury', x: 45, y: 2, w: 14, h: 7 },
      { name: 'guard', x: 2, y: 17, w: 10, h: 8 },
      { name: 'hall', x: 19, y: 16, w: 21, h: 12 },
      { name: 'flooded', x: 44, y: 13, w: 15, h: 14 },
      { name: 'storeroom', x: 1, y: 32, w: 13, h: 9 },
      { name: 'entry', x: 22, y: 33, w: 15, h: 9 },
      { name: 'cave', x: 42, y: 32, w: 17, h: 11 },
    ],
    doors: [{ x: 15, y: 5, w: 1, h: 2 }, { x: 6, y: 12, w: 2, h: 1 }],
    start: 'entry',
    boss: 'crypt',
    stairs: { x: 7, y: 6 },
  };

  const KNOWN = new Set('#TPCB~ .,mbr=S');
  const PLAYER_BLOCKERS = new Set('#TPCB~ ');
  const BULLET_BLOCKERS = new Set('#TPCB '); // bullets fly over water

  const tileCentre = (x, y) => ({ x: (x + 0.5) * TILE, y: (y + 0.5) * TILE });

  function createMap(rows = DUNGEON, meta = rows === DUNGEON ? DUNGEON_META : {}) {
    if (!Array.isArray(rows) || rows.length === 0 || !rows[0]) {
      throw new Error('Map has no tiles');
    }
    const cols = rows[0].length;
    const torches = [];
    let spawn = null;

    rows.forEach((row, y) => {
      if (typeof row !== 'string' || row.length !== cols) {
        throw new Error(`Map row ${y} must be a string of ${cols} characters`);
      }
      for (let x = 0; x < cols; x++) {
        const ch = row[x];
        if (!KNOWN.has(ch)) throw new Error(`Unknown map character '${ch}' at ${x},${y}`);
        if (ch !== 'S' && ch !== 'T') continue;
        const centre = tileCentre(x, y);
        if (ch === 'T') {
          torches.push(centre);
        } else if (spawn) {
          throw new Error(`Second spawn at ${x},${y}`);
        } else {
          spawn = centre;
        }
      }
    });
    if (!spawn) throw new Error('Map has no spawn');

    return {
      cols,
      rows: rows.length,
      width: cols * TILE,
      height: rows.length * TILE,
      grid: rows.slice(),
      spawn,
      torches,
      rooms: (meta.rooms || []).map((r) => ({ ...r })),
      doors: (meta.doors || []).map((d) => ({ ...d })),
      start: meta.start || null,
      boss: meta.boss || null,
      stairs: meta.stairs ? tileCentre(meta.stairs.x, meta.stairs.y) : null,
    };
  }

  // Tile character at a pixel position; void outside the map.
  function tileAt(map, x, y) {
    const row = map.grid[Math.floor(y / TILE)];
    const ch = row && row[Math.floor(x / TILE)];
    return ch || ' ';
  }

  // Name of the room at a pixel position, or null in corridors and outside.
  function roomAt(map, x, y) {
    const tx = x / TILE;
    const ty = y / TILE;
    const room = map.rooms.find((r) => tx >= r.x && tx < r.x + r.w && ty >= r.y && ty < r.y + r.h);
    return room ? room.name : null;
  }

  DS.TILE = TILE;
  DS.createMap = createMap;
  DS.tileAt = tileAt;
  DS.roomAt = roomAt;
  DS.blocksPlayer = (ch) => PLAYER_BLOCKERS.has(ch);
  DS.blocksBullet = (ch) => BULLET_BLOCKERS.has(ch);
})(window.DS);
