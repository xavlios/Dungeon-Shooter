// All art. Sprites are rows of palette keys; '.' is transparent.
// Characters and props are drawn by hand. Stone, water and moss are built once
// at load by small deterministic painters, so every load looks the same. The kings are put
// together at load from drawn parts.
(function () {
  'use strict';
  const DS = window.DS = window.DS || {};

  // One letter per colour, grouped in ramps from dark to light.
  const COLOURS = {
    // stone and steel
    a: '#10111b', b: '#1d2032', c: '#33394f', d: '#525a70',
    e: '#6c7689', f: '#8a94a1', g: '#a5afb8', h: '#d8ddd6',
    // wood, leather, hair
    i: '#34201f', j: '#603a2b', k: '#935f38', l: '#c9924e',
    // water
    m: '#143149', n: '#1d4b63', o: '#317386', p: '#72b8b4',
    // moss
    q: '#28432f', r: '#446639', s: '#729142',
    // fire
    u: '#d4552c', v: '#f49a3a', w: '#ffd768', x: '#fff7d2',
    // bone
    y: '#8b7e69', z: '#cdc09c',
    // rug and embers
    B: '#4d1c33', C: '#852c3f',
    // skin
    D: '#eab080', E: '#b06f50',
    // tunic
    F: '#1f6b58', G: '#3dab78',
    // enemy magic
    A: '#b86ae6',
  };
  DS.PALETTE = Object.values(COLOURS);

  // ---- painting helpers ----
  const S = 16;
  const EMPTY = '.'.repeat(S);
  const blank = (n) => Array(n).fill(EMPTY);
  const grid = (fill = '.') => Array.from({ length: S }, () => Array(S).fill(fill));
  const toRows = (g) => g.map((r) => r.join(''));
  const put = (g, x, y, key) => { if (g[y] && g[y][x] !== undefined) g[y][x] = key; };
  const rect = (g, x, y, w, h, key) => {
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) put(g, i, j, key);
  };
  const stamp = (g, rows, x0 = 0, y0 = 0) => rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) if (row[x] !== '.') put(g, x0 + x, y0 + y, row[x]);
  });
  const mirror = (rows) => rows.map((r) => [...r].reverse().join(''));
  const turn = (rows) => rows.map((_, y) => rows.map((r) => r[y]).join(''));
  const over = (base, top, y0 = 0) => {
    const g = base.map((r) => [...r]);
    stamp(g, top, 0, y0);
    return toRows(g);
  };
  // Repeatable pseudo-random number in [0, 1).
  const rnd = (n, seed) => {
    let v = Math.imul(n + 1, 374761393) ^ Math.imul(seed + 11, 668265263);
    v = Math.imul(v ^ (v >>> 13), 1274126177);
    return ((v ^ (v >>> 16)) >>> 0) / 4294967296;
  };

  const SPR = DS.SPRITES = {};

  // ---- player ----
  // Twelve rows of head and body; the legs come below in three or four rows,
  // so the body rises one pixel in the middle of a stride.
  const DOWN = [
    '.....aaaaaa.....',
    '....akkkkjja....',
    '...akkjkkkjja...',
    '...auuuuuuuCa...',
    '...ajjDDDDjja...',
    '...ajDDDDDDja...',
    '...aDDaDDaDEa...',
    '...aEDaDDaDEa...',
    '....aEDDDEEa....',
    '...aGGuuuCGFa...',
    '..aGFGGuCGFGFa..',
    '..aDEjjjwjjDEa..',
  ];
  const UP = [
    '.....aaaaaa.....',
    '....akkkkjja....',
    '...akkkkjjjja...',
    '...auuuuuuCCa...',
    '...akkkCCjjja...',
    '...akkkuCjjja...',
    '...akjuajCjja...',
    '...aijjjjjjia...',
    '....aaiiiiaa....',
    '...aGjGGGGFFa...',
    '..aGFGjGGGFGFa..',
    '..aDEjjjjjjDEa..',
  ];
  const SIDE = [
    '.....aaaaaa.....',
    '....akkkkkja....',
    '...akkkkkkjja...',
    '..aaCuuuuuuua...',
    '.aCuajjjDDDDa...',
    '.aCaajjDDaDDa...',
    '..a.ajEDDaDDDa..',
    '....aaEDDDDDa...',
    '.....aaEEEaa....',
    '....aCuuuuua....',
    '....aFFGGGGa....',
    '....aFjjjjwa....',
  ];
  const figure = (body, legs) => (legs.length === 4 ? [...body, ...legs] : [EMPTY, ...body, ...legs]);
  // Front and back share their legs: stand, left step, stand, right step.
  const stand = [
    '....aeedcdda....',
    '....aedaadda....',
    '....akjaajia....',
  ];
  const stepLeft = [
    '....aeedcdda....',
    '....aeedadda....',
    '....aeda.aja....',
    '....akja..a.....',
  ];
  const stepRight = [
    '....aeedcdda....',
    '....aeedadda....',
    '....aka.adda....',
    '.....a..ajia....',
  ];
  // On the second stand the scarf swings the other way.
  const DOWN2 = DOWN.slice();
  DOWN2[10] = '..aGFGuCGGFGFa..';
  const UP2 = UP.slice();
  UP2[5] = '...akkuuCjjja...';
  UP2[6] = '...ajuajjCjja...';
  [['playerDown', DOWN, DOWN2], ['playerUp', UP, UP2]].forEach(([name, body, body2]) => {
    SPR[`${name}0`] = figure(body, stand);
    SPR[`${name}1`] = figure(body, stepLeft);
    SPR[`${name}2`] = figure(body2, stand);
    SPR[`${name}3`] = figure(body, stepRight);
  });
  // Side view: near leg is light, far leg is dark. Pass, stride, pass, stride.
  const SIDE2 = SIDE.slice();
  SIDE2[4] = '..aCujjjDDDDa...';
  SIDE2[5] = '.aCaajjDDaDDa...';
  SIDE2[6] = '.a..ajEDDaDDDa..';
  SPR.playerSide0 = figure(SIDE, [
    '.....aeedda.....',
    '.....aeedda.....',
    '.....akkjja.....',
  ]);
  SPR.playerSide1 = figure(SIDE2, [
    '....acdeeeda....',
    '...acdaaeeda....',
    '..ajca..aeeda...',
    '...aa....akkja..',
  ]);
  SPR.playerSide2 = figure(SIDE, [
    '.....adeeca.....',
    '....ajaeeca.....',
    '.....aakkja.....',
  ]);
  SPR.playerSide3 = figure(SIDE2, [
    '....aeedcdca....',
    '...aeeaacdca....',
    '..akea..accca...',
    '...aa....ajjja..',
  ]);

  // The gun points right. Its left edge is the player's centre and its tip is
  // at the muzzle distance. The renderer adds the outline after rotating it.
  SPR.gun = [
    '......e....',
    '...ffggghhg',
    '..DDeeddkjd',
    '..DEji.DE..',
    '...ji......',
  ];
  SPR.bullet = [
    '.vv.',
    'vxxv',
    'vxxv',
    '.vv.',
  ];
  SPR.flash = [
    '..u.......',
    '..vu.u....',
    '.vwwvu....',
    'vwxxwwvu..',
    'wxxxxxwwvu',
    'vwxxwwvu..',
    '.vwwvu....',
    '..vu.u....',
    '..u.......',
  ];
  SPR.puff0 = [
    '..w..',
    '.wxw.',
    'wxxxw',
    '.wxw.',
    '..w..',
  ];
  SPR.puff1 = [
    '..g..v..',
    '.ghg..g.',
    'ghhhg...',
    '.ghhgg.v',
    'v.ghhhg.',
    '...ghg..',
    '.g..g...',
    '...v....',
  ];
  SPR.puff2 = [
    '.f....f...',
    'fgf.......',
    '.f...f..f.',
    '....fgf...',
    '.....f....',
    'f.......f.',
    '...f...fgf',
    '........f.',
    '..f..f....',
    '..........',
  ];
  SPR.crosshair = [
    '....aaa....',
    '....aha....',
    '....aha....',
    '....aaa....',
    'aaaa...aaaa',
    'ahha.u.ahha',
    'aaaa...aaaa',
    '....aaa....',
    '....aha....',
    '....aha....',
    '....aaa....',
  ];

  // ---- floors ----
  // Each entry lists slabs as x, y, w, h; the gap between slabs is mortar.
  const SLABS = [
    [[0, 0, 15, 15]],
    [[0, 0, 15, 7], [0, 8, 15, 7]],
    [[0, 0, 7, 15], [8, 0, 7, 7], [8, 8, 7, 7]],
    [[0, 0, 15, 15]],
    [[0, 0, 9, 7], [10, 0, 5, 7], [0, 8, 5, 7], [6, 8, 9, 7]],
    [[0, 0, 7, 7], [8, 0, 7, 15], [0, 8, 7, 7]],
  ];
  SLABS.forEach((slabs, v) => {
    const g = grid('c');
    slabs.forEach(([x, y, w, h], n) => {
      rect(g, x, y, w, h, 'd');
      // Worn top-left edge, broken here and there.
      for (let i = 0; i < w - 1; i++) if (rnd(i + n * 40, v) < 0.7) put(g, x + i, y, 'e');
      for (let j = 1; j < h - 1; j++) if (rnd(j + n * 40, v + 50) < 0.45) put(g, x, y + j, 'e');
      put(g, x + w - 1, y + h - 1, 'c');
      if (rnd(n, v + 90) < 0.5) put(g, x, y + h - 1, 'c');
    });
    for (let n = 0; n < 5; n++) {
      const x = 2 + Math.floor(rnd(n, v + 200) * 11);
      const y = 2 + Math.floor(rnd(n, v + 300) * 11);
      if (g[y][x] !== 'd') continue;
      put(g, x, y, n % 2 ? 'c' : 'e');
      if (n === 0) put(g, x + 1, y, 'c');
    }
    SPR[`floor${v}`] = toRows(g);
  });

  // A long crack, and a slab broken in three.
  const CRACKS = [[
    '...........c....',
    '..........cb....',
    '..........be....',
    '.........cb.....',
    '........cb......',
    '........be......',
    '.....c.cb.......',
    '......cbbe......',
    '......be.c......',
    '.....cb...c.....',
    '.....be.........',
    '....cb..........',
    '...cbe..........',
    '...be...........',
  ], [
    '................',
    '................',
    'cbb.............',
    '.eebbc..........',
    '....eebc........',
    '......ebc..cbbb.',
    '.......ebbbbeee.',
    '.......cbeee....',
    '.......be.......',
    '......cb........',
    '......be........',
    '.....cb.........',
    '.....be.........',
    '.....bc.........',
    '.....eb.........',
  ]];
  [...CRACKS, ...CRACKS.map(mirror)].forEach((c, i) => { SPR[`cracked${i}`] = over(SPR[`floor${[0, 3, 3, 1][i]}`], c); });

  // Moss grows in soft clumps, thickest in the mortar.
  [1, 4, 0].forEach((base, v) => {
    const g = SPR[`floor${base}`].map((r) => [...r]);
    const clumps = [0, 1, 2, 3].map((n) => [rnd(n, v + 400) * 15, rnd(n, v + 420) * 15, 2.4 + rnd(n, v + 440) * 2.6]);
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        let depth = -9;
        for (const [cx, cy, r] of clumps) depth = Math.max(depth, r - Math.hypot(x - cx, (y - cy) * 1.25));
        if (g[y][x] === 'c') depth += 1.2;
        depth += rnd(x + y * S, v + 460) * 1.4 - 0.7;
        if (depth > 0) g[y][x] = depth > 2.6 && rnd(x + y * S, v + 480) < 0.4 ? 's' : depth > 0.9 ? 'r' : 'q';
      }
    }
    SPR[`mossy${v}`] = toRows(g);
  });

  // Bones lie on top of any floor.
  SPR.bones0 = [
    '................',
    '................',
    '....aaaaa.......',
    '...ahhzzza......',
    '..ahhzzzzya.....',
    '..ahaazaaya.....',
    '..azaazaaya..aa.',
    '..aazzazzaa.azha',
    '...azzzzya.azzaa',
    '...ayayaya.aza..',
    '....aaaaa.aza...',
    '..aa.....aza....',
    '.ahza...azza....',
    '.aazzzzzzzya....',
    '...aaaaaaaa.....',
    '................',
  ];
  SPR.bones1 = [
    '................',
    '................',
    '.....aa..aa.....',
    '...aazzaazzaa...',
    '..azyaazzaayza..',
    '..azazzzyzzaya..',
    '...a.aazyaa.a...',
    '..azzzzzyzzzya..',
    '..azaaazyaaaya..',
    '...a.aazyaa.a...',
    '...azzzzyzzya...',
    '....aaazyaaa....',
    '.aa...azya......',
    'azza...aa..aaa..',
    '.aazzzzza.azzha.',
    '...aaaaa...aaa..',
  ];
  SPR.bones2 = [
    '................',
    '..aa............',
    '.azha......aa...',
    '.aazza....azza..',
    '...azza..aza....',
    '....azza.aa.....',
    '.....azha.......',
    '......aa..aaaa..',
    '.........ahzzza.',
    '...aa....azaaya.',
    '..azza...azzzya.',
    '..ayya....ayya..',
    '...aa......aa...',
    '......aaaaa.....',
    '.....azzzzha....',
    '......aaaaa.....',
  ];

  // ---- walls ----
  const cap = (v) => {
    const g = grid('c');
    for (let n = 0; n < 9; n++) {
      const x = Math.floor(rnd(n, v + 500) * 14);
      const y = Math.floor(rnd(n, v + 520) * S);
      put(g, x, y, n % 3 ? 'b' : 'd');
      if (n % 3 === 1) put(g, x + 1, y, 'b');
    }
    return g;
  };
  for (let v = 0; v < 3; v++) SPR[`wallCap${v}`] = toRows(cap(v));
  // Solid rock behind the walls: almost black, so the rooms stand out.
  for (let v = 0; v < 2; v++) {
    const g = grid('a');
    for (let n = 0; n < 5; n++) {
      rect(g, Math.floor(rnd(n, v + 540) * 13), Math.floor(rnd(n, v + 560) * S), 1 + (n % 3), 1, 'b');
    }
    SPR[`rock${v}`] = toRows(g);
  }

  // Wall edges, laid over a cap wherever the ground is lower.
  SPR.edgeN = ['a', 'g', 'e'].map((k) => k.repeat(S)).concat(blank(13));
  SPR.edgeW = Array(S).fill('afe.............');
  SPR.edgeE = mirror(SPR.edgeW);
  SPR.edgeWLow = blank(3).concat(SPR.edgeW.slice(3)); // beside a brick face, below its cap
  SPR.edgeELow = mirror(SPR.edgeWLow);
  SPR.cornerNW = ['aff.............', 'ffe.............', 'fe..............'].concat(blank(13));
  SPR.cornerNE = mirror(SPR.cornerNW);

  // A face tile: four rows of cap, a dark lip, then bricks.
  const face = (v) => {
    const g = cap(v + 5);
    rect(g, 0, 2, S, 1, 'f');
    rect(g, 0, 3, S, 1, 'g');
    rect(g, 0, 4, S, 12, 'b');
    rect(g, 0, 4, S, 1, 'a');
    [[5, 3, 0], [9, 3, 4], [13, 2, 0]].forEach(([y, h, shift], course) => {
      for (let b = 0; b < 2; b++) {
        const tone = rnd(course * 2 + b, v + 600);
        const [top, body] = tone < 0.25 ? ['d', 'c'] : tone > 0.8 ? ['f', 'e'] : ['e', 'd'];
        for (let i = 0; i < 7; i++) {
          const x = (shift + b * 8 + i) % S;
          rect(g, x, y, 1, h, body);
          put(g, x, y, i === 6 ? body : top);
        }
        if (rnd(course * 2 + b, v + 620) < 0.4) put(g, (shift + b * 8 + 3) % S, y + 1, 'c');
      }
    });
    return toRows(g);
  };
  for (let v = 0; v < 4; v++) SPR[`wallFace${v}`] = face(v);
  SPR.wallFaceCracked = over(SPR.wallFace1, [
    '.........a......',
    '........aa......',
    '........ae......',
    '.......aae......',
    '......aaae......',
    '.......aaa......',
    '........eaa.....',
    '.........eaa....',
    '..........ea....',
    '..........aa....',
    '..........a.....',
  ], 4);
  SPR.wallFaceMossy = over(SPR.wallFace2, [
    '..rr....q.......',
    '.rrsr..rrr...rr.',
    'rrssrrqrsrr.rsr.',
    'rsrrsrrrssrrrssr',
    'qrrqrrqqrrrqqrrq',
    '.rq.rs..qr...rq.',
    '.r..qr...r...s..',
    '.s...r...s...r..',
    '.r...s...r...q..',
    '.q...r...q......',
    '.....q..........',
    '................',
    '................',
    'q..........q....',
    'rq...q....qrq..q',
    'rrq.qrq.qqrsrqqr',
  ]);
  SPR.wallFaceGrate = over(SPR.wallFace3, [
    '...eeeeeeeeee...',
    '...eaaaaaaaad...',
    '...eafaafaafd...',
    '...eafaafaafd...',
    '...eadaadaadd...',
    '...eadaadaadd...',
    '...eadaadaadd...',
    '...edddddddcc...',
  ], 5);
  SPR.wallFaceChain = over(SPR.wallFace0, [
    '...ff.....ff....',
    '...ad.....ad....',
    '...f......f.....',
    '...d......d.....',
    '...f......f.....',
    '...d.....fff....',
    '..fff....f.d....',
    '..f.d....fdd....',
    '..fdd...........',
  ], 5);
  SPR.wallFaceBanner = over(SPR.wallFace0, [
    '...llllllllll...',
    '...aCCCCCCCBa...',
    '....CCvCCvCB....',
    '....CCvvvvCB....',
    '....CCCvvCCB....',
    '....CCvvvvCB....',
    '....CCCvvCCB....',
    '....CCCCCCCB....',
    '....vCCCCCBv....',
    '.....vCCBBv.....',
    '......vCBv......',
    '.......vv.......',
  ], 4);
  SPR.web = [
    'ggfgggfggf.f....',
    'g.g...f....d....',
    'ff.f.f....d.....',
    'g.fdf....d......',
    'g..f.d..d.......',
    'f.f...dd........',
    'gf....d.........',
    'g....d..........',
    'f...d...........',
    'f.dd............',
    'd...............',
    'd...............',
  ].concat(blank(4));
  SPR.webRight = mirror(SPR.web);

  // Torch holder, and the bowl used where a torch has no brick face to hang on.
  SPR.torch = blank(7).concat([
    '.....affffa.....',
    '.....aelkda.....',
    '......alka......',
    '......akja......',
    '.....addca......',
    '......akja......',
    '......ajia......',
    '.......aa.......',
    '................',
  ]);
  SPR.brazier = blank(7).concat([
    '...aaaaaaaaaa...',
    '..aguvvwwvvuda..',
    '..agfCuuuuCdda..',
    '..aaffeeeddcaa..',
    '....aeedddca....',
    '....aaeddcaa....',
    '...aea.aa.aca...',
    '...aa......aa...',
    '................',
  ]);
  SPR.flame0 = [
    '....u...',
    '...uu...',
    '...vuu..',
    '..uvvu..',
    '..vwvvu.',
    '.uvwwvu.',
    '.uwxxwu.',
    '.uwxxwu.',
    '..vwwv..',
  ];
  SPR.flame1 = [
    '..u.....',
    '........',
    '...uu...',
    '..uvu...',
    '..uvvu..',
    '.uvwwvu.',
    '.uvxwvu.',
    '.uwxxwu.',
    '..vwwv..',
  ];
  SPR.flame2 = [
    '........',
    '...u....',
    '..uu..u.',
    '..uvuu..',
    '.uvvvu..',
    '.uvwwvu.',
    '.uwwxvu.',
    '.uwxxwu.',
    '..vwwv..',
  ];
  SPR.flame3 = [
    '.....u..',
    '........',
    '....uu..',
    '...uvu..',
    '..uvvvu.',
    '.uvwwvu.',
    '.uvxxwu.',
    '.uwxxwu.',
    '..vwwv..',
  ];

  // ---- props ----
  // The column is taller than its tile: the top hangs over the tile above.
  SPR.pillar = [
    '...afgffeedca...',
    '...afgffeedca...',
    '...afgfeeedca...',
    '...afgffeedca...',
    '...aeffeedcba...',
    '...aaaaaaaaaa...',
    '...afgffeedca...',
    '...afgffeddca...',
    '...afgfeeedca...',
    '...aeffeedcba...',
    '..aaaaaaaaaaaa..',
    '..agggffffeeda..',
    '.aafeeeddddccaa.',
    '.agggfffffeeeda.',
    '.afeeeeddddccca.',
    '.aaaaaaaaaaaaaa.',
  ];
  SPR.pillarTop = blank(6).concat([
    '..aaaaaaaaaaaa..',
    '.ahhgggggggffea.',
    '.aggfffffffeeda.',
    '.aggfffffffeeda.',
    '.ahggggggfffeea.',
    '.aedddddddcccba.',
    '..aaaaaaaaaaaa..',
    '...afgffeedca...',
    '...aeffeedcba...',
    '...afgffeedca...',
  ]);
  SPR.crate = [
    '.aaaaaaaaaaaaaa.',
    'alllllllllllllka',
    'alkkkkkkkkkkkkja',
    'aljjjjjjjjjjjjja',
    'alkkkklkkkkkkkja',
    'alkkkkkkkkkkkkja',
    'aiiiiiiiiiiiiiia',
    'alllllllllllllka',
    'algkkkkkkkkkgkja',
    'alkjijjijjiljkja',
    'alkjijjijjljikja',
    'alkjijjiljjjikja',
    'alkjijljijjjikja',
    'algkkkkkkkkkgkja',
    'ajjjjjjjjjjjjjia',
    '.aaaaaaaaaaaaaa.',
  ];
  SPR.barrel = [
    '................',
    '....aaaaaaaa....',
    '..aagfffffedaa..',
    '..afkjkkjkjjda..',
    '..afjkkjkkjjda..',
    '..aegkjkkjjdda..',
    '..aaaeeedddaaa..',
    '..allkikkjijja..',
    '.agggfffeeeddca.',
    '.alllkikkjijjia.',
    '.alllkikkjijjia.',
    '.alllkikkjijjia.',
    '.agggfffeeeddca.',
    '..allkikkjijja..',
    '..aakkikkjijaa..',
    '....aaaaaaaa....',
  ];

  // ---- rug ----
  // One woven tile; borders are laid over it on the open sides.
  SPR.rug = [
    'CCCCCCCBBCCCCCCC',
    'CCCCCCBCCBCCCCCC',
    'CCCCCBCCCCBCCCCC',
    'CCCCBCCCCCCBCCCC',
    'CCCBCCCllCCCBCCC',
    'CCBCCClvvlCCCBCC',
    'CBCCClvCCvlCCCBC',
    'BCCClvCCCCvlCCCB',
    'BCCClvCCCCvlCCCB',
    'CBCCClvCCvlCCCBC',
    'CCBCCClvvlCCCBCC',
    'CCCBCCCllCCCBCCC',
    'CCCCBCCCCCCBCCCC',
    'CCCCCBCCCCBCCCCC',
    'CCCCCCBCCBCCCCCC',
    'CCCCCCCBBCCCCCCC',
  ];
  SPR.rugW = Array(S).fill('BBllB...........');
  SPR.rugE = mirror(SPR.rugW);
  SPR.rugN = [...'BBllB'].map((k) => k.repeat(S)).concat(blank(11));
  // Fringe at the near end.
  SPR.rugS = blank(9).concat([...'BllBB'].map((k) => k.repeat(S)), ['zyzyzyzyzyzyzyzy', 'z.y.z.y.z.y.z.y.']);
  SPR.rugNW = ['BBBBB', 'BBBBB', 'BBlll', 'BBllv', 'BBlvB'].map((r) => r.padEnd(S, '.')).concat(blank(11));
  SPR.rugNE = mirror(SPR.rugNW);
  SPR.rugSW = blank(9).concat(['BBlvB', 'BBllv', 'BBlll', 'BBBBB', 'BBBBB'].map((r) => r.padEnd(S, '.')), blank(2));
  SPR.rugSE = mirror(SPR.rugSW);

  // ---- water ----
  // Drifting ripples on a dark pool; four frames that loop.
  const RIPPLES = [[1, 3, 5], [9, 6, 4], [4, 10, 6], [12, 13, 3], [6, 0, 3]];
  for (let f = 0; f < 4; f++) {
    const g = grid('n');
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        if (Math.sin((x + 2 * y) * Math.PI / 8 + f * Math.PI / 2) + Math.sin((x - y) * Math.PI / 4) > 1.05) g[y][x] = 'm';
      }
    }
    RIPPLES.forEach(([x, y, len], n) => {
      const phase = (f + n) % 4;
      const length = len + [0, 1, 2, 1][phase];
      const from = x + [0, 0, -1, 1][phase];
      for (let i = 0; i < length - 1; i++) put(g, (from + i + S) % S, y, 'o');
      if (phase === 2) put(g, (from + 2) % S, y, 'p');
      put(g, (from + length - 1) % S, (y + 1) % S, 'o');
    });
    SPR[`water${f}`] = toRows(g);
  }
  // Pool edges. The far side shows its stone wall; the others are a kerb.
  SPR.shoreN = [
    'gggfgggggfgggggf',
    'eeeaeeeeeaeeeeea',
    'dddadddddadddddd',
    'cccaccccacccccca',
    'bbbbbbbbbbbbbbbb',
    'mmmmmmmmmmmmmmmm',
    'o.ooo.oo..ooo.oo',
  ].concat(blank(9));
  SPR.shoreW = Array.from({ length: S }, (_, y) => `${y % 8 === 7 ? 'ed' : 'gf'}b${y % 5 < 3 ? 'o' : 'm'}............`);
  SPR.shoreE = mirror(SPR.shoreW);
  SPR.shoreS = blank(12).concat(['o.oooo.ooo..oooo', 'bbbbbbbbbbbbbbbb', 'gggggfgggggggfgg', 'eeeeedeeeeeeedee']);
  SPR.bridgeShade = ['bbbbbbbbbbbbbbbb', 'mmmmmmmmmmmmmmmm', 'mmmmmmmmmmmmmmmm', 'm.mm.m.mm.mm.m.m'].concat(blank(12));

  // ---- bridge ----
  // Boards for walking left and right (H) and up and down (V).
  const boards = (v) => {
    const g = grid('k');
    for (let b = 0; b < 4; b++) {
      const x = b * 4;
      rect(g, x, 0, 1, S, 'l');
      rect(g, x + 3, 0, 1, S, 'i');
      const y = Math.floor(rnd(b, v + 700) * 9) + 3;
      rect(g, x + 1, y, 1, 4, 'j');
      put(g, x + 2, (y + 7) % S, 'j');
      put(g, x + 1, 2, 'a');
      put(g, x + 1, 13, 'a');
    }
    return toRows(g);
  };
  for (let v = 0; v < 2; v++) {
    SPR[`bridgeH${v}`] = boards(v);
    SPR[`bridgeV${v}`] = turn(boards(v + 2));
  }
  SPR.railN = [...'ij'].map((k) => k.repeat(S)).concat(blank(14));
  SPR.railS = blank(13).concat([...'jia'].map((k) => k.repeat(S)));
  SPR.railW = Array(S).fill('ij..............');
  SPR.railE = mirror(SPR.railW);

  // ---- the fallen player ----
  SPR.playerDead = blank(8).concat([
    '..aaaa..........',
    '.akkkjaaaaaaaaa.',
    'akkjDDCuGGGjeeda',
    'akjDDDuCGFGjedja',
    'aukDEDuuGGFwaaa.',
    '.auuEaaFDFjjeeda',
    '.aCuua.aaaajddja',
    '..aaa.....aaaaa.',
  ]);

  // ---- slime ----
  // Rest, squash, leap, land. It looks to the right.
  SPR.slime0 = blank(5).concat([
    '.....aaaaaa.....',
    '...aaGGGGGGaa...',
    '..aGphhGGGGGGa..',
    '..aGphGGGGGGFa..',
    '.aGGpGxxGGxxGFa.',
    '.aGGGGxaGGxaGFa.',
    '.aGGGGxaGGxaGFa.',
    '.aGGGGGGGGGGFFa.',
    '.aFGGGGaaaGFFFa.',
    '..aFFFFFFFFFFa..',
    '...aaaaaaaaaa...',
  ]);
  SPR.slime1 = blank(8).concat([
    '....aaaaaaaa....',
    '..aaGGGGGGGGaa..',
    '.aGphhGGGGGGGGa.',
    'aGGpGGxxGGxxGGFa',
    'aGGGGGxaGGxaGGFa',
    'aGGGGGGGGGGGGFFa',
    'aFFGGGGaaaGFFFFa',
    '.aaaaaaaaaaaaaa.',
  ]);
  SPR.slime2 = [
    '................',
    '......aaaa......',
    '....aaGGGGaa....',
    '...aGphGGGGGa...',
    '...aGphGGGGFa...',
    '...aGpGGGGGFa...',
    '...aGGxxGxxFa...',
    '...aGGxaGxaFa...',
    '...aGGxaGxaFa...',
    '...aGGGGGGGFa...',
    '...aGGGaaGFFa...',
    '...aFGGGGFFFa...',
    '....aFFFFFFa....',
    '.....aaaaaa.....',
    '................',
    '................',
  ];
  SPR.slime3 = [...SPR.slime0.slice(1, 13), '.aGGGGaaaaGFFFa.', '..aFFFFFFFFFFa..', '...aaaaaaaaaa...', EMPTY];
  SPR.slimeSleep = blank(9).concat([
    '.....aaaaaa.....',
    '...aaGGGGGGaa...',
    '.aaGphhGGGGGGaa.',
    'aGGGpGGGGGGGGGFa',
    'aGGGGaaaGGaaaGFa',
    'aFFGGGGGGGGGFFFa',
    '.aaaaaaaaaaaaaa.',
  ]);

  // ---- bat ----
  // Grey fur between red wings, so it shows on stone and on the rugs alike.
  // Wings up, level, down, level.
  SPR.bat0 = [
    '................',
    '.aa..........aa.',
    'aCCa..a..a..aCCa',
    'aCBCaafaaeaaCBCa',
    'aCBBCaffeeaCBBCa',
    'aCBBBfffeeeBBBCa',
    'aBBaBfwfeweBaBBa',
    '.aa.afwfewea.aa.',
    '.....affeea.....',
    '.....axfexa.....',
    '......adda......',
    '.......aa.......',
  ].concat(blank(4));
  SPR.bat1 = [
    '................',
    '................',
    '......a..a......',
    '.....afaaea.....',
    '.aaaaaffeeaaaaa.',
    'aCCCCfwfeweCCCCa',
    'aCBBBfwfeweBBBCa',
    'aBBBBfffeeeBBBBa',
    'aBaaBaxfexaBaaBa',
    '.a..a.adda.a..a.',
    '.......aa.......',
  ].concat(blank(5));
  SPR.bat2 = [
    '................',
    '................',
    '......a..a......',
    '.....afaaea.....',
    '....aaffeeaa....',
    '..aaCfwfeweCaa..',
    '.aCCBfwfeweBCCa.',
    '.aCBBfffeeeBBCa.',
    'aCBBBaxfexaBBBCa',
    'aCBBa.adda.aBBCa',
    'aCBa...aa...aBCa',
    'aCa..........aCa',
    '.a............a.',
  ].concat(blank(3));
  SPR.bat3 = SPR.bat1;
  // Asleep it stands wrapped in its wings.
  SPR.batSleep = blank(3).concat([
    '.....a....a.....',
    '....afa..aea....',
    '....affaaeea....',
    '....afffeeea....',
    '...aaaafeaaaa...',
    '...aCfffeeeCa...',
    '...aCddfeddCa...',
    '...aCddddddCa...',
    '...aCdfddedCa...',
    '...aBdfddedBa...',
    '....adfddeda....',
    '.....aaddaa.....',
    '.......aa.......',
  ]);

  // ---- skeleton ----
  // The same build as the player: twelve rows of body, legs below.
  const BONES_DOWN = [
    '.....aaaaaa.....',
    '....ahhhhhza....',
    '...ahhhhhzzya...',
    '...ahaahhaaya...',
    '...ahAahhAaya...',
    '...ahzzaazzya...',
    '....azzzzzya....',
    '....ahahahya....',
    '..aaaaaaaaaaaa..',
    '..ahzahhzzazya..',
    '..azaaazyaaaya..',
    '..azaahzzyaaya..',
  ];
  const BONES_UP = [
    '.....aaaaaa.....',
    '....ahhhhhza....',
    '...ahhhhhzzya...',
    '...ahhhhzzzya...',
    '...ahhzhzzzya...',
    '...azzzzzzyya...',
    '....azzzzyya....',
    '.....aazyaa.....',
    '..aaaaazyaaaaa..',
    '..ahzzahyazzya..',
    '..azaahzyyaaya..',
    '..azaaahyaaaya..',
  ];
  const BONES_SIDE = [
    '.....aaaaaa.....',
    '....ahhhhhza....',
    '..ahhhhhhhzzya..',
    '..ahhhhhzaazya..',
    '..ahhzhhzAaaya..',
    '..azzzzzhzzaya..',
    '...aayzzzzzza...',
    '.....aahahaha...',
    '....aaaaaaaa....',
    '....azhhzza.....',
    '....azaaayza....',
    '....azzhzzya....',
  ];
  const boneStand = [
    '....aazzyyaa....',
    '....aza..aya....',
    '...ahza..azya...',
  ];
  const boneLeft = [
    '....aazzyyaa....',
    '....aza..aya....',
    '....aza.ahya....',
    '...ahza..aa.....',
  ];
  [['skeletonDown', BONES_DOWN], ['skeletonUp', BONES_UP]].forEach(([name, body]) => {
    SPR[`${name}0`] = SPR[`${name}2`] = figure(body, boneStand);
    SPR[`${name}1`] = figure(body, boneLeft);
    SPR[`${name}3`] = figure(body, mirror(boneLeft));
  });
  SPR.skeletonSide0 = figure(BONES_SIDE, [
    '.....aazyaa.....',
    '......aza.......',
    '......azzya.....',
  ]);
  SPR.skeletonSide1 = figure(BONES_SIDE, [
    '.....aazyaa.....',
    '....ayaahza.....',
    '...aya..ahza....',
    '...ayya..azzya..',
  ]);
  SPR.skeletonSide2 = figure(BONES_SIDE, [
    '.....aazyaa.....',
    '....ayyahza.....',
    '.....aa.azzya...',
  ]);
  SPR.skeletonSide3 = figure(BONES_SIDE, [
    '.....aazyaa.....',
    '....ahzaaya.....',
    '...ahza..aya....',
    '...azzya.ayyya..',
  ]);
  // Slumped on the floor with its gun across its knees.
  SPR.skeletonSleep = blank(4).concat([
    '.....aaaaaa.....',
    '....ahhhhhza....',
    '...ahhhhhzzya...',
    '...ahhhhzzzya...',
    '...ahaahzaaya...',
    '...ahaahzaaya...',
    '....azzaazya....',
    '..aaahahahyaaa..',
    '.ahzaaaaaaaazya.',
    'akkjjeeeeeddfgfa',
    '.aahzzzaazzzyaa.',
    '..aaaaaaaaaaaa..',
  ]);
  // Turned and outlined by the renderer, like the player's gun.
  SPR.boneGun = [
    '.........g',
    '..jeeeefgd',
    '.zkjdddedA',
    '.zyji.z.gd',
    '..ii.....f',
  ];

  // ---- the skeleton king ----
  // Built from parts on a 32x32 grid, so that every pose shares one body.
  const BIG = 32;
  // The right half is the left one mirrored; its far side is a shade darker.
  const DARKER = { h: 'z', z: 'y', g: 'f', f: 'e', e: 'd', w: 'v', C: 'B' };
  const both = (half) => half.map((r) => r + [...r].reverse().map((k, i) => (i > 4 && DARKER[k]) || k).join(''));
  const KING_FRONT = both([
    '...............a',
    '.......a......aw',
    '......awa..a..aw',
    '......awwaawaaww',
    '......awvwwvwwvu',
    '......alvvvvvvvu',
    '......alllvlllvl',
    '......aaaaaaaaaa',
    '.....aahhhhhhhhh',
    '.....ahhhhhhhhhh',
    '.....ahhaaaaahhh',
    '.....ahaaaaaaahh',
    '.....ahaaAAaaahh',
    '.....ahaaAAaaaha',
    '.aaaaazhaaaaahaa',
    'aggggfazzhhhhhzh',
    'agfffeeaazhahaha',
    'agffeeedaahahaha',
    'aafeeeddaaaaaaaa',
    '..aaaaaaCCaazhhh',
    '.....aCCCCahaaah',
    '.....aCCCCazhhhh',
    '.....aCCCCaaaaah',
    '.....aCCBCCazhhh',
    '.....aCCBCaaaaah',
    '.....aCBBCalllvw',
    '.....aCBBCaCCCCl',
    '.....aCBBCaaCCCC',
    '.....aCBBCa.aCCC',
    '.....aBBCCa.aCBC',
    '......aBBa...aaB',
  ]);
  const KING_BACK = both([
    '...............a',
    '.......a......aw',
    '......awa..a..aw',
    '......awwaawaaww',
    '......awvwwvwwvw',
    '......alvvvvvvvv',
    '......alllvlllvl',
    '......aaaaaaaaaa',
    '.....aahhhhhhhhh',
    '.....ahhhhhhhhhh',
    '.....ahhhhhhhhhh',
    '.....ahhhhhhhhhz',
    '.....ahhhhhhhhzz',
    '.....azhhhhhzzzz',
    '.aaaaaazzzzzzzzz',
    'aggggfaaazzzzzyy',
    'agfffeeallaaaaaa',
    'agffeeedCallllll',
    'aafeeedCCCCCCCCC',
    '..aaaaCCCCCCCCCC',
    '.....aCCCBCCCCCC',
    '.....aCCCBCCCBCC',
    '.....aCCCBCCCBCC',
    '.....aCCBBCCCBCC',
    '.....aCCBCCCBBCC',
    '....aCCCBCCCBCCC',
    '....aCCCBCCCBCCB',
    '....aCCBBCCCBCCB',
    '....aCCBCCCBBCCB',
    '....allllCCBCllB',
    '.....aaaallllaal',
  ]);
  const KING_SIDE = [
    '..............a.................',
    '.........a...awa...a............',
    '........awa..awwa.awa...........',
    '........awwaawwwaawwa...........',
    '........awvwwvuuvwwva...........',
    '........alvvvvuuvvvla...........',
    '........allvllllvllla...........',
    '........aaaaaaaaaaaaa...........',
    '.......ahhhhhhhhhhhhza..........',
    '......ahhhhhhhhhhhhhhza.........',
    '......ahhhhhhhhhaaaahhza........',
    '......ahhhhhhhhaaaaaahza........',
    '......ahhzhhhhhaaaAAaaza........',
    '......azzzhhhhhaaaAAaaaa........',
    '......azzzzhhhhzaaaazaza........',
    '....aaaazzzzzzhhhhhhhhza........',
    '...aCCCaaazzzzzahahahaha........',
    '...aCCCCCaaazzzhahahahaa........',
    '..aCCCCaaaaaaaaaaaaaaaa.........',
    '..aCCCagggggfaazhhhza...........',
    '..aCCCaggfffeeaaaaaza...........',
    '..aCCCagffeeedazhhhza...........',
    '.aCCCBaafeeddaaaaaaza...........',
    '.aCCBBCaaaaaaazhhhzya...........',
    '.aCCBBCCCCCaaaaaaaza............',
    '.aCCBCCCCBCalllvwlla............',
    '.aCBBCCCBBCaCCCCCla.............',
    'aCCBBCCCBCCaaCCCCCa.............',
    'aCCBCCCBBCa..aCCBCa.............',
    'aCBBCCCBCCa..aCBBa..............',
    '.aaaaaaaaa....aaa...............',
  ];
  const KING_LEG = [
    'azzya..',
    'azyya..',
    'azzya..',
    'ahzzyaa',
    'ahhzzya',
    'aaaaaaa',
  ];
  const KING_ARM = [
    'aaaaa.',
    'azhya.',
    'azzya.',
    'azzya.',
    'ahzyaa',
    'ahhzya',
    'azhzya',
    '.aaaa.',
  ];
  const KING_ARM_UP = [
    '.aaaa.',
    'ahhzya',
    'azhzya',
    'aahzya',
    '.azya.',
    '.azya.',
    '.azya.',
    '.azzya',
    '..azya',
    '..aaaa',
  ];
  const KING_ARM_OUT = [
    '.aaaaaaaaa..',
    'azhhzzzaahza',
    'azzzyyyzhzza',
    '.aaaaaaazzya',
    '........aaa.',
  ];
  const KING_SWORD = [
    '..a..',
    '.aha.',
    'aghfa', 'aghfa', 'aghfa', 'aghfa', 'aghfa', 'aghfa', 'aghfa', 'aghfa', 'aghfa',
    'aghfa', 'aghfa', 'aghfa', 'aghfa', 'aghfa', 'aghfa', 'aghfa',
    'allva',
    'aakaa',
    '.aja.',
    '.aja.',
    '.awa.',
    '..a..',
  ];
  const KING_FIST = ['.aaaa.', 'ahhzya', 'azhzya', '.aaaa.'];
  const ORB = [
    '..A..',
    '.AxA.',
    'AxxxA',
    'AxxxA',
    '.AxA.',
  ];
  const shaded = (rows) => rows.map((r) => [...r].map((k) => DARKER[k] || k).join(''));
  const eyes = (rows, key) => rows.map((r) => r.replace(/A/g, key));
  // Stamps [rows, x, y] in order.
  const build = (...parts) => {
    const g = Array.from({ length: BIG }, () => Array(BIG).fill('.'));
    for (const [rows, x, y] of parts) stamp(g, rows, x, y);
    return toRows(g);
  };
  // Closes the outline where a crouch runs off the bottom of the grid.
  const grounded = (rows) => [...rows.slice(0, -1), rows[rows.length - 1].replace(/[^.]/g, 'a')];
  const LYING_SWORD = turn(KING_SWORD);
  const LEG_R = shaded(mirror(KING_LEG));
  const ARM_R = shaded(mirror(KING_ARM));
  const ARM_UP_R = shaded(mirror(KING_ARM_UP));
  [['bossDown', KING_FRONT], ['bossUp', KING_BACK]].forEach(([name, body]) => {
    const back = name === 'bossUp';
    // Whatever he holds is in front of him, and so behind him from the back.
    const pose = (legs, bodyY, arms) => (back
      ? build(...legs, ...arms, [body, 0, bodyY]) : build(...legs, [body, 0, bodyY], ...arms));
    const sword = (y) => (back
      ? [[mirror(KING_SWORD), 27, y], [shaded(mirror(KING_FIST)), 26, y + 18]]
      : [[KING_SWORD, 0, y], [KING_FIST, 0, y + 18]]);
    const free = (y) => (back ? [KING_ARM, 1, y + 18] : [ARM_R, 25, y + 18]);
    const stride = (left, right, y) => pose([[KING_LEG, 8, 26 - left], [LEG_R, 17, 26 - right]], y, [...sword(y + 1), free(y)]);
    SPR[`${name}0`] = stride(0, 0, 1);
    SPR[`${name}1`] = stride(2, 0, 0);
    SPR[`${name}2`] = stride(0, 0, 1);
    SPR[`${name}3`] = stride(0, 2, 0);
    const legs = [[KING_LEG, 7, 26], [LEG_R, 18, 26]];
    const up = [[KING_ARM_UP, 0, 5], [ARM_UP_R, 26, 5]];
    const red = eyes(body, 'u');
    // The sword is swung up level above the crown.
    SPR[`${name}Windup`] = grounded(build(...legs, [red, 0, 4], [LYING_SWORD, 4, 1], [KING_ARM_UP, 0, 2], [ARM_UP_R, 26, 2]));
    SPR[`${name}Cast`] = build(...legs, [eyes(body, 'x'), 0, 1], ...up, [ORB, 0, 0], [ORB, 27, 0]);
  });
  {
    const step = (near, far, nearUp, farUp, y) => build(
      [shaded(KING_LEG), 9 + far, 26 - farUp], [KING_LEG, 9 + near, 26 - nearUp], [KING_SIDE, 0, y],
      [KING_SWORD, 24, y + 2], [KING_ARM_OUT, 11, y + 20], [KING_FIST, 23, y + 20]);
    SPR.bossSide0 = step(1, 4, 0, 0, 1);
    SPR.bossSide1 = step(6, -3, 0, 1, 0);
    SPR.bossSide2 = step(3, 2, 0, 1, 1);
    SPR.bossSide3 = step(-3, 6, 1, 0, 0);
    // He leans back with the sword behind him.
    SPR.bossSideWindup = grounded(build([shaded(KING_LEG), 5, 26], [KING_LEG, 17, 26], [KING_SWORD, 1, 0],
      [eyes(KING_SIDE, 'u'), 3, 2], [KING_ARM_UP, 1, 14], [KING_FIST, 0, 16]));
    SPR.bossSideCast = build([shaded(KING_LEG), 7, 26], [KING_LEG, 14, 26], [eyes(KING_SIDE, 'x'), 0, 1],
      [KING_ARM_OUT, 13, 19], [KING_FIST, 24, 18], [ORB, 25, 12]);
  }
  // Kneeling, eyes dark, the sword laid down before him.
  SPR.bossSleep = grounded(build([eyes(KING_FRONT, 'a'), 0, 6], [LYING_SWORD, 4, 26]));

  // ---- the other kings ----
  // Each is a head, a body for every view and a weapon, put together in the same
  // poses. Coordinates are on a 40x40 field with the feet on its last row; the grid leaves
  // a margin round it for crowns and raised weapons.
  const FIELD = 40;
  const MARGIN_X = 4;
  const MARGIN_Y = 6;
  const pose = (...parts) => {
    const g = Array.from({ length: FIELD + MARGIN_Y }, () => Array(FIELD + 2 * MARGIN_X).fill('.'));
    for (const [rows, x, y] of parts) stamp(g, rows, x + MARGIN_X, y + MARGIN_Y);
    return toRows(g);
  };
  const dye = (rows, colours) => rows.map((r) => [...r].map((k) => colours[k] || k).join(''));
  const repeat = (n, ...rows) => Array.from({ length: n }, (_, i) => rows[i % rows.length]);
  // Lying on its side with the top to the left. The rows may be of any length.
  const lay = (rows) => Array.from({ length: rows[0].length }, (_, x) => rows.map((r) => r[x]).join(''));
  // Puts an outline round a drawing, which makes it two pixels wider and higher.
  const outlined = (rows) => {
    const wide = ['', ...rows, ''].map((r) => `.${r.padEnd(rows[0].length, '.')}.`);
    const inked = (x, y) => wide[y] && wide[y][x] !== undefined && wide[y][x] !== '.';
    return wide.map((row, y) => [...row].map((k, x) => (
      k === '.' && (inked(x - 1, y) || inked(x + 1, y) || inked(x, y - 1) || inked(x, y + 1)) ? 'a' : k)).join(''));
  };
  // A crown from the front, narrowed for the side by leaving out columns between its points.
  const narrowed = (rows) => rows.map((r) => r.slice(0, 13) + r.slice(17, 23) + r.slice(27));

  // The skeleton king's own skull, without his crown.
  const SKULL_FRONT = both([
    '.....aahhhhhhhhh',
    '.....ahhhhhhhhhh',
    '.....ahhaaaaahhh',
    '.....ahaaaaaaahh',
    '.....ahaaAAaaahh',
    '.....ahaaAAaaaha',
    '.....azhaaaaahaa',
    '......azzhhhhhzh',
    '.......aazhahaha',
    '........aahahaha',
    '.........aaaaaaa',
  ]);
  const SKULL_BACK = both([
    '.....aahhhhhhhhh',
    '.....ahhhhhhhhhh',
    '.....ahhhhhhhhhh',
    '.....ahhhhhhhhhz',
    '.....ahhhhhhhhzz',
    '.....azhhhhhzzzz',
    '......aazzzzzzzz',
    '.......aaazzzzyy',
    '.........aaaaaaa',
  ]);
  const SKULL_SIDE = KING_SIDE.slice(8, 15).concat([
    '.......azzzzzzhhhhhhhhza',
    '........aazzzzzahahahaha',
    '..........aazzzhahahahaa',
    '...........aaaaaaaaaaaaa',
  ]);

  // The archer: lean, in a hooded green cloak, with a bow as tall as he is.
  const ARCHER_FRONT = both([
    '..................aa',
    '................aass',
    '..............aarsss',
    '.............arrssss',
    '............arrsssss',
    '............arssssrr',
    '...........arrssrqqq',
    '...........arssqaaaa',
    '...........arsqahhhh',
    '...........arsqhhhhh',
    '...........arsqhaaah',
    '...........arsqhaAAh',
    '...........arsqhaAAa',
    '...........arrqzhhha',
    '............arqazhah',
    '............arrqahah',
    '...........aarrrqaaa',
    '.........aarrssrrqqq',
    '........arrsssrrrrqq',
    '........arssrqaaaarr',
    '........arsrqajkkaaq',
    '........aarqajkkkkaa',
    '..........aqajkllkkk',
    '..........aqajkkkllk',
    '..........aqajjkkkkl',
    '..........aqaajjjjjj',
    '..........aqalllwwvv',
    '..........aqajkkjkkk',
    '.........arqajkkjkkj',
    '.........arqajkkjkaj',
    '.........arqaajja.aa',
    '.........arrqaaa....',
    '..........aaaa......',
  ]);
  const ARCHER_BACK = both([
    '..................aa',
    '................aass',
    '..............aarsss',
    '.............arrssss',
    '............arrsssss',
    '............arssssss',
    '...........arrssssss',
    '...........arssssssr',
    '...........arsssssrr',
    '...........arrsssrrr',
    '...........arrssrrrr',
    '...........arrrsrrrq',
    '...........aqrrrrrqq',
    '...........aqqrrrqqq',
    '............aqqrrqqq',
    '............aaqqqqqq',
    '...........aarrqqqqq',
    '.........aarrsssrrrr',
    '........arrsssssssrr',
    '........arssrssssrrr',
    '........arsrqrsssrrq',
    '.........aarqrsssrrq',
    '..........arqrssrrrq',
    '..........arqrssrrqq',
    '..........arqrrsrrqq',
    '.........arrqrrsrrqr',
    '.........arrqrrsrqqr',
    '.........arqqrrsrqrr',
    '.........arqqrrrrqrr',
    '........arrqrrrrqqrs',
    '........arqqrrrrqrrs',
    '........aqqaqqqaaqqa',
    '.........aa.aaa..aaa',
  ]);
  const ARCHER_SIDE = [
    '................aaaaa',
    '.............aaarssssaa',
    '..........aaarrssssssssa',
    '........aarrrrsssssssssra',
    '.........aaarrrssssssssrra',
    '...........arrrssssssrrqqa',
    '...........arrrsssssrqaaaa',
    '...........arrrssssrqahhhha',
    '............arrssssrqhhhhha',
    '............arrrsssrqhaaaha',
    '............arrrsssrqhaAAza',
    '............aqrrrssrqhaAAaa',
    '.............aqrrrsrqzhaaza',
    '.............aqqrrrrqazhhhha',
    '..............aqqrrrqaahahaa',
    '...............aqqrrrqahahaa',
    '............aaaaaqqqrraaaa',
    '..........aarrsssrrqqqa',
    '.........arrrssssssrrqa',
    '........arrrsrrraaaarqa',
    '........arrsrqajkkklaa',
    '.......arrsrqaajkkkkla',
    '.......arrsrqajjkkkkka',
    '.......arrsqqajjjkkkla',
    '......arrsrqaajjjjkka',
    '......arrsrqaawllwlla',
    '......arrsrqajkkjkkka',
    '.....arrsrqqajjkjkkka',
    '.....arrsrqaajkajkja',
    '.....arrrqqa.ajaa.aa',
    '....arrrqqa..a',
    '....aqqqaa',
    '....aaaa',
  ];
  const QUIVER = outlined([
    'h..h..h',
    'gh.gh.gh',
    'g..g..g',
    '.k.k.k',
    '.aaaaaa',
    '.wllllv',
    '.lkkkkj',
    '.lkkkkj',
    '..lkkkj',
    '..lkkkj',
    '..wllvv',
    '...kkkj',
    '...jjji',
  ]);
  const LONG_LEG = ['.azya..', '.azya..', '.azya..', '.akkja.', '.akjja.', '.akkjaa', '.akkkja', '.aaaaaa'];
  // A bow bent to the right, its string drawn back by some pixels.
  const bow = (pull) => {
    const h = 34;
    const g = Array.from({ length: h }, () => Array(12 + pull).fill('.'));
    let last = null;
    for (let y = 0; y < h; y++) {
      const t = Math.abs((y + 0.5) / (h / 2) - 1);
      const x = pull + Math.round(8 * (1 - t ** 2.2));
      rect(g, x, y, 3, 1, 'k');
      put(g, x, y, t < 0.16 ? 'C' : 'l');
      if (t < 0.16) put(g, x + 1, y, 'u');
      put(g, x + 2, y, 'j');
      if (last !== null && Math.abs(last - x) > 1) rect(g, Math.min(last, x), y, Math.abs(last - x) + 2, 1, 'l');
      if (t > 0.9) rect(g, x, y, 3, 1, 'h');
      else if (y > 1 && y < h - 2) put(g, Math.round(pull * t), y, 'g');
      last = x;
    }
    return outlined(toRows(g));
  };
  const BOW = bow(0);
  const DRAWN_BOW = bow(8);
  const ARROW = ['h..................A..', 'ghllllllllllllllllAxA.', 'h..................A..'];

  // The caller: a horned skull over a long robe, with a skull-topped staff.
  const HORNS = both([
    '......aaa...........',
    '.....ahhza..........',
    '....ahhza...........',
    '...ahhza............',
    '...ahza.............',
    '...ahzya............',
    '...ahhzya...........',
    '...azhhzyaaa........',
    '....azzhhzzya.......',
    '.....aazzzzzya......',
    '.......aayyyya......',
    '.........aaaa.......',
  ]);
  const HORN_SIDE = [
    '...aaaa',
    '..ahhza',
    '.ahhza',
    '.ahza',
    '.ahzya',
    '.ahhzyaa',
    '..azhzzyaaa',
    '...azzhhzzyya',
    '....aazzhhzzzya',
    '......aaazzzyya',
    '.........aaaaa',
  ];
  const CALLER_FRONT = both([
    '......aaaaaa........',
    '.....aeeddccaaaaaaaa',
    '....aeeddccbbccccccc',
    '....aeddccbaeddccccc',
    '....aedccbaAeddccccA',
    '....aeddcbaAAeddccAx',
    '....aeddcbaeAAeddcAA',
    '....aeddcbaedcAAddcA',
    '....aeddcbaeddcAAddA',
    '....aeddcbaeddccbAAA',
    '....aeddccaeddccbbbA',
    '....aAAAAAaeddccbbbA',
    '.....aaaaaaeddccbbbA',
    '..........aeddccbcbA',
    '..........aeddccbcbA',
    '.........aeeddccbcbA',
    '.........aeddcccbcbA',
    '.........aeddccbbcbA',
    '........aeeddccbbcbA',
    '........aeddcccbccbA',
    '........aeddccbbccbA',
    '........aAAAAbAAAAbA',
    '.........aaaa.aaaa.a',
  ]);
  const CALLER_BACK = both([
    '......aaaaaa........',
    '.....aeeddccaaaaaaaa',
    '....aeeddccbbddddddd',
    '....aeddccbaeddddccc',
    '....aedccbaeddddcccc',
    '....aeddcbaeddddcccA',
    '....aeddcbaeddddccAA',
    '....aeddcbaeddddcAAc',
    '....aeddcbaedddcAAcA',
    '....aeddcbaeddddcAAc',
    '....aeddccaeddcdccAA',
    '....aAAAAAaeddcddccA',
    '.....aaaaaaeddcddcbA',
    '..........aeddcdccbc',
    '..........aeddcdccbd',
    '.........aeeddcdcbbd',
    '.........aeddccdcbcd',
    '.........aeddcddcbcd',
    '........aeeddcddcbcd',
    '........aeddccdccbcd',
    '........aeddcddcbbcd',
    '........aAAAAAAAAAAA',
    '.........aaaa.aaaa.a',
  ]);
  const CALLER_SIDE = [
    '..........aaaaaaaa',
    '.........aeedddccbaa',
    '........aeeddddccbbAa',
    '.......aeedddddccbbbAa',
    '.......aeddaaaaaacbbAa',
    '.......aedaeedddcaaaaaaa',
    '......aeedaeddddccccccbbaa',
    '......aeddaeddddcccccbbbAa',
    '......aeddaaedddccccbbbbAa',
    '......aedddaaaedccbbbbbAAa',
    '......aeddddcbaaaaaabbAAa',
    '.....aeedddcccbbaAcaaaaa',
    '.....aedddcccbbbaAca',
    '.....aedddcdccbbaAcca',
    '.....aedddcdccbbaAcca',
    '....aeeddccdccbbaAcca',
    '....aeddccddcbbbaAcca',
    '....aeddccdccbbaAccca',
    '...aeeddcddccbbaAccca',
    '...aedddcddcbbbaAcccba',
    '..aeedddcddcbbbaAcccba',
    '..aAAAAAAAAAAAAAAAAAAa',
    '...aaaa.aaaaa.aaa.aaa',
  ];
  const STAFF = [
    '.aa...aa.',
    'aha...aza',
    'ahzaaazya',
    'ahaAAAaya',
    'ahaAxAaya',
    'azaAAAaya',
    'aazhhzyaa',
    '..ahaza..',
    '..azzya..',
    '...aaa...',
    ...repeat(18, '...ala...', '...aka...', '...aka...', '...aja...'),
    '...aaa...',
  ];

  // The storm king: a jagged crown, a long white beard, steel plate and a bolt in his hand.
  const STORM_CROWN = both([
    '..................ax',
    '...........a......ax',
    '..........axa....axx',
    '..........axxa..aaxw',
    '...........axwaaxaxw',
    '...........aaxwaxwaw',
    '........a...axwwxwxw',
    '.......axa..awxwwxww',
    '.......axwaaapwwpwwp',
    '........axwwaoppoppp',
    '........aaopponoonoo',
    '.........aaaaaaaaaaa',
  ]);
  const BEARD = both([
    '...........agghhhhgg',
    '...........aghhghhhg',
    '...........aghhghghh',
    '............aghghhgh',
    '............agghghhg',
    '.............aghghhg',
    '.............aagghgh',
    '...............aghgg',
    '................agfg',
    '.................aff',
    '..................aa',
  ]);
  const BEARD_SIDE = [
    '..agghhhhgga',
    '..aghhghhgha',
    '...aghhghhga',
    '....aghghgha',
    '.....aghhga',
    '......aghga',
    '.......agga',
    '........aa',
  ];
  const STORM_FRONT = both([
    '.....a..............',
    '....axa.............',
    '...apxa.............',
    '..aoppaaaa..........',
    '..aoppoggfaaaaaaaaaa',
    '.aggfoogffeaefgggggg',
    '.agffeffeedaoefggggg',
    '..aeeeeeddaaoaefgggg',
    '...aaaaaaaaonadefggw',
    '........aoonadeffgwx',
    '........aoonnaadeefw',
    '........aonoonaaaaaa',
    '........aonooanppwwx',
    '........aonooaefgaef',
    '........aonooadefaef',
    '........aonnoaadeaad',
    '........aonoona.aa.a',
    '.........aonna......',
    '..........aaa.......',
  ]);
  const STORM_BACK = both([
    '.....a..............',
    '....axa........aaaaa',
    '...apxa......aaooooo',
    '..aoppaaaa..aoopoooo',
    '..aoppoggfaaaaaaaaaa',
    '.aggfoogffaooooooooo',
    '.agffeffeaooppoooooo',
    '..aeeeeeaooppooooonn',
    '...aaaaaaoopoooooonn',
    '........aoopooonoonx',
    '........aoonooonoowx',
    '........aoonooonowxw',
    '........aoonoonowxww',
    '........aoonoonoooxw',
    '........aonnoonoooxn',
    '........aonoonnooonn',
    '.......aoonoonoooono',
    '.......aonnoonoonnoo',
    '.......aonoonnoonooa',
    '.......aaoonaoonaaa.',
    '........aaa.aaaa....',
  ]);
  const STEEL = { h: 'g', z: 'f', y: 'e' };
  const SPIKED = ['.....a', '....axa', '...apxa', '..aoppa', '..aoppoaa', '.aggfoogfa', 'aggffeffeda', 'agfeeeeedda', '.aeeedddda', '..aaaaaaa'];
  const STORM_SIDE = dye(KING_SIDE.slice(15), { ...STEEL, C: 'o', B: 'n', l: 'p' });
  // Zigzag from top to bottom.
  const BOLT = outlined(Array.from({ length: 34 }, (_, y) => {
    const x = 5 - Math.floor((y % 9) / 2);
    const row = Array(8).fill('.');
    if (y % 9 === 8) row.fill('w', 1, 7);
    else row.splice(x, 2, ...(y < 2 || y > 31 ? 'w.' : 'xw'));
    return row.join('');
  }));

  // The inferno king: a furnace in dark iron. The renderer sets fire to him when he wakes.
  const INFERNO_FRONT = both([
    '.........a.........a',
    '........aea......aae',
    '........aeda..a..aee',
    '........aeddaaeaaeed',
    '.........aeddaeeaeed',
    '..........aadfeeeeee',
    '...........aeedddddd',
    '...........aeaaaaadd',
    '..aaaaaaaa.adauwuaad',
    '.aeffeeedaaadaavvaad',
    'aeffeeeedddaddaaaaaa',
    'aefeeeedddcaedduaudu',
    'aeeeeddduccacdduauda',
    'aeedddduvcccacccuacu',
    'aaddddduvcccaaaaaaaa',
    '.aaccccuccccacddeeee',
    '..aaaaaaaaaadueeeeee',
    '.........acdduvdeeee',
    '.........accdduvudde',
    '.........accdddduvvu',
    '.........abccdddduww',
    '.........aaaaaaaaaaa',
    '.........akkjkkkwvvw',
    '.........aaaaaaaaaaa',
    '.........acdducddduc',
    '.........acdduccdduc',
    '.........accducaccda',
    '..........aaaaa.aaaa',
  ]);
  const INFERNO_BACK = both([
    '.........a.........a',
    '........aea......aae',
    '........aeda..a..aee',
    '........aeddaaeaaeed',
    '.........aeddaeeaeed',
    '..........aadfeeeeee',
    '...........aeeeeeddd',
    '...........aeeeedddd',
    '..aaaaaaaa.aeeeddddd',
    '.aeffeeedaaaeedddddd',
    'aeffeeeedddaeddddddd',
    'aefeeeedddcaeddddddd',
    'aeeeeddduccacddddddc',
    'aeedddduvcccaccccccc',
    'aaddddduvcccaaaaaaaa',
    '.aaccccuccccaeeeeeee',
    '..aaaaaaaaaaeeeeuddd',
    '.........acddduvuddd',
    '.........acdddduvudd',
    '.........accddddduvu',
    '.........abccdddddud',
    '.........aaaaaaaaaaa',
    '.........akkjkkkjkkk',
    '.........aaaaaaaaaaa',
    '.........acdducddduc',
    '.........acdduccdduc',
    '.........accducaccda',
    '..........aaaaa.aaaa',
  ]);
  const INFERNO_SIDE = [
    '...............a',
    '..............aea...a',
    '.............aeda..aea...a',
    '.............aeddaaeda..aea',
    '..............aeddaeddaaeda',
    '...............aadffeeeeeeda',
    '................aeeeeeddddda',
    '................aeeedddaaaada',
    '................aeeedddaauwwa',
    '....aaaaaaaaa...aeedddaaavvaa',
    '..aaeffffeeedaaaaedddddaaaaada',
    '.aeffffeeeeeddaaeddddduadudua',
    '.aefffeeeeedddcaacddddudaduca',
    'aeffeeeeedddddccaaccccuacuaa',
    'aefeeeeuddddddcccaaaaaaaaaa',
    'aeeeeeduvddddccccaeeeeda',
    'aeeeeddduvudddccbaeeddda',
    'aeedddddduvdccccbaeduvda',
    'aaeddddddducccbbaeduvwda',
    '.aaddddcccccbbaaedduvdda',
    '..aaaaaaaaaaaaddddddduca',
    '......abccddddddddddccca',
    '......aaaaaaaaaaaaaaaaaa',
    '......akkjkkjkkjkkjwvvwa',
    '......aaaaaaaaaaaaaaaaaa',
    '......acdduccdducddducca',
    '......accuaccduaccduacca',
    '.......aaa.aaaa.aaaa.aa',
  ];
  const IRON = { h: 'e', z: 'd', y: 'c' };
  const THICK_LEG = ['.acdddca.', '.acuddca.', '.abdddca.', 'aeeeddcaa', 'aedddddca', 'aeeddddca', 'aaaaaaaaa'];
  const HAMMER = [
    '.....aaaa.....',
    '.....avla.....',
    ...repeat(17, '.....alja.....', '.....akja.....', '.....akia.....'),
    '.aaaaaaaaaaaa.',
    'affffffffeeeda',
    'afeeeeeeeeddca',
    'aeedduvvudddca',
    'aeeduvwwvuddca',
    'aeeduvwwvuddca',
    'aeedduvvudddca',
    'aedddddddddcca',
    'adccccccccccba',
    '.aaaaaaaaaaaa.',
  ];

  // The emperor: the tallest crown, a white fur collar and a mantle down to the floor.
  const TALL_CROWN = both([
    '...................a',
    '..................aA',
    '..................aA',
    '..................aw',
    '...........a.....aww',
    '..........aAa..a.awv',
    '..........awa.awaawv',
    '..........awwaawwaww',
    '..........awwaawwaww',
    '..........awwwawwwwv',
    '..........alwwawwvwv',
    '..........alvwwvwwvA',
    '.........aalvvwvvvAx',
    '.........allvvvvvvvA',
    '.........alwAwwAwwAw',
    '.........aaaaaaaaaaa',
  ]);
  const EMPEROR_FRONT = both([
    '.....aaaaa..........',
    '...aahhghhaaa.......',
    '..ahhahhghhhhaa.....',
    '.aghhhhahhghhhhaaaaa',
    '.awgghhhhhahhhahhhgh',
    'alBwwgghahhhghhhahhh',
    'aBCBBwwwgghhhhahhhgh',
    'aBCCBBBBwwwwgghhhhhh',
    'aBCCBCBBBBBBwwwwwwwA',
    'aBCCBCCBBaaazhhzaazh',
    'aBCCBBCCBa.aazzhyazh',
    'aBCCBBCCBa.azhhzaazh',
    'aBCCBBCCBa.aazzhaazh',
    'aBCCCBBCBa.azhhzaazh',
    'aBCCCBBCBaaalwvwlwvA',
    'aBCCCBBCBaCCvCCCvCCv',
    'aBCCCBBCBaCCvCCCvCCv',
    'aBBCCBBCBaBCvCCCvCCv',
    'aBBCCBBCBaBCvCCBvCCv',
    'aBBCCBBCBaaBvCBBvCBv',
    'awwwwwwwwaaaaaaaaaaa',
    'aghghahgha..........',
    '.aaaaaaaa...........',
  ]);
  const EMPEROR_BACK = both([
    '.....aaaaa..........',
    '...aahhghhaaa.......',
    '..ahhahhghhhhaaaaaaa',
    '.aghhhhahhghhhhhhahh',
    '.awgghhhhhahhhahhhhg',
    'alBwwgghahhhghhhahhh',
    'aBCBBwwwgghhhhahhhgh',
    'aBCCBBBBwwwwgghhhhhh',
    'aBCCBCBBBBBBwwwwwwww',
    'aBCCBCCBBCCBBBBBBBBB',
    'aBCCBBCCBBCCBBBBBBBB',
    'aBCCBBCCBBCCBBBBBBBB',
    'aBCCBBCCBBCCBBBwBBBw',
    'aBCCBBCCBBCCBBBwwBww',
    'aBCCBBCCBBCCBBBwvwvw',
    'aBCCCBBCCBBCCBBlvvvv',
    'aBCCCBBCCBBCCBBllvll',
    'aBCCCBBCCBBCCBBBBBBB',
    'aBBCCBBCCBBCCBBBBCCB',
    'aBBCCBBBCCBBCCBBBCCB',
    'awwwwwwwwwwwwwwwwwww',
    'aghghahghghahghghahg',
    '.aaaaaaaaaaaaaaaaaaa',
  ]);
  const EMPEROR_SIDE = [
    '..........aaaaaaaa',
    '........aahhhghhhhaa',
    '.......ahhghhhahhghha',
    '......ahhhhahhhhghhhha',
    '.....awgghhhhghhhahhga',
    '....alBwwgghhhhahhhggwa',
    '....aBCBBwwwwggghhgwwBa',
    '...aBCCBBBBBBwwwwwwBBBa',
    '...aBCCBBCCBBBBBBBBBaaa',
    '...aBCCBBCCBBCCBBBazhhza',
    '..aBCCCBBCCBBCCBBBaaaazaa',
    '..aBCCCBCCCBBCCCBBazhhza',
    '..aBCCCBCCCBBCCCBBaaazaa',
    '..aBCCBBCCCBBCCCBBazhhza',
    '..aBCCBBCCCBBCCCBBalwvwa',
    '..aBCCBBCCCBBBCCBBavCCva',
    '.aBCCCBBCCBBBBCCBBavCCva',
    '.aBCCBBCCCBBBBCCBBavCBva',
    '.aBCCBBCCCBBBBCCBaavCBva',
    'aBBCCBBCCBBBBBCCBa.aaaa',
    'awwwwwwwwwwwwwwwwa',
    'aghghahghghahghgha',
    '.aaaaaaaaaaaaaaaaa',
  ];
  const SCEPTRE = [
    '...a...',
    '..aAa..',
    '.aAxAa.',
    'awAxAwa',
    'awwAwva',
    'alwwvla',
    '.alvla.',
    ...repeat(23, '..awa..', '..awa..', '..ava..', '..ala..'),
    '..awa..',
    '...a...',
  ];
  const GILT = { h: 'w', z: 'v', y: 'l' };

  // Parts are [rows, x, y]. The weapon stands at its place in the front view, the fist holds it.
  const REGALIA = {
    Archer: {
      Down: [[ARCHER_FRONT, 0, 1]],
      Up: [[ARCHER_BACK, 0, 1], [QUIVER, 21, 12]],
      Side: [[QUIVER, 7, 10], [ARCHER_SIDE, 0, 1]],
      leg: LONG_LEG, legs: [12, 21], legY: 32,
      weapon: BOW, at: [0, 4], drawn: [DRAWN_BOW, ARROW],
      arm: {}, armAt: [8, 20], sideArm: [19, 20], sideAt: [28, 2],
    },
    Caller: {
      Down: [[HORNS, 0, 0], [CALLER_FRONT, 0, 17], [SKULL_FRONT, 4, 8]],
      Up: [[HORNS, 0, 0], [SKULL_BACK, 4, 8], [CALLER_BACK, 0, 17]],
      Side: [[CALLER_SIDE, 0, 17], [SKULL_SIDE, 4, 8], [HORN_SIDE, 3, 0]],
      weapon: STAFF, at: [0, 11], robe: 0,
      arm: { h: 'e', z: 'd', y: 'c' }, armAt: [3, 21], sideArm: null, sideAt: [26, 10],
    },
    Storm: {
      Down: [[STORM_FRONT, 0, 19], [SKULL_FRONT, 4, 10], [BEARD, 0, 17], [STORM_CROWN, 0, 0]],
      Up: [[SKULL_BACK, 4, 10], [STORM_CROWN, 0, 0], [STORM_BACK, 0, 18]],
      Side: [[STORM_SIDE, 4, 18], [SPIKED, 8, 18], [SKULL_SIDE, 4, 10], [BEARD_SIDE, 16, 18], [narrowed(STORM_CROWN), 3, 0]],
      leg: dye(KING_LEG, STEEL), legs: [12, 21], legY: 34,
      weapon: BOLT, at: [-1, 5],
      arm: STEEL, armAt: [4, 27], sideArm: [17, 28], sideAt: [27, 5],
    },
    Inferno: {
      Down: [[INFERNO_FRONT, 0, 7]],
      Up: [[INFERNO_BACK, 0, 7]],
      Side: [[INFERNO_SIDE, 0, 7]],
      leg: THICK_LEG, legs: [10, 21], legY: 33,
      weapon: HAMMER, at: [-3, 11], overhead: true,
      arm: IRON, armAt: [3, 23], sideArm: [15, 26], sideAt: [27, 11],
    },
    Emperor: {
      Down: [[EMPEROR_FRONT, 0, 17], [SKULL_FRONT, 4, 9], [TALL_CROWN, 0, -5]],
      Up: [[SKULL_BACK, 4, 9], [TALL_CROWN, 0, -5], [EMPEROR_BACK, 0, 17]],
      Side: [[EMPEROR_SIDE, 0, 17], [SKULL_SIDE, 4, 9], [narrowed(TALL_CROWN), 3, -5]],
      leg: KING_LEG, legs: [12, 21], legY: 34,
      weapon: SCEPTRE, at: [0, 7],
      arm: GILT, armAt: [2, 23], sideArm: [18, 26], sideAt: [28, 7],
    },
  };
  const FACES = [SKULL_FRONT, SKULL_SIDE, ARCHER_FRONT, ARCHER_SIDE];
  for (const [name, king] of Object.entries(REGALIA)) {
    const { weapon, at, armAt, sideAt, legs, legY } = king;
    const long = weapon.length;
    const wide = weapon[0].length;
    const lying = lay(weapon);
    const upright = king.overhead ? [...weapon].reverse() : weapon; // a hammer rests on its head
    const fist = dye(KING_FIST, king.arm);
    const farFist = shaded(mirror(fist));
    const arm = dye(KING_ARM, king.arm);
    const armUp = dye(KING_ARM_UP, king.arm);
    const armOut = dye(KING_ARM_OUT, king.arm);
    const farArm = shaded(mirror(arm));
    const farArmUp = shaded(mirror(armUp));
    const farLeg = king.leg && shaded(mirror(king.leg));
    const grip = at[1] + Math.floor(long * 0.55);
    // The hem of a robe swings from side to side; the others lift their feet.
    const body = (view, dy, look = 'A', swing = 0) => king[view].map(([rows, x, y]) => [
      (FACES.includes(rows) ? eyes(rows, look) : rows).map((r, j) => (king.leg || !swing || y < 17 || j < 13 ? r : swing > 0 ? `.${r}` : r.slice(1))), x, y + dy]);
    const feet = (left, right, spread = 0) => (king.leg
      ? [[king.leg, legs[0] - spread, legY - left], [farLeg, legs[1] + spread, legY - right]] : []);
    for (const view of ['Down', 'Up']) {
      const back = view === 'Up';
      const flipped = ([rows, x, y]) => [mirror(rows.map((r) => r.padEnd(rows[0].length, '.'))), FIELD - x - rows[0].length, y];
      // Whatever he holds is in front of him, and so behind him from the back.
      const put3 = (under, middle, held) => (back ? pose(...under, ...held.map(flipped), ...middle) : pose(...under, ...middle, ...held));
      const free = (dy) => [farArm, FIELD - 6 - armAt[0], armAt[1] + dy];
      for (let n = 0; n < 4; n++) {
        const dy = n % 2 ? -1 : 0;
        SPR[`boss${name}${view}${n}`] = put3(feet(n === 1 ? 2 : 0, n === 3 ? 2 : 0), body(view, dy, undefined, [0, 1, 0, -1][n]), [
          [weapon, at[0], at[1] + dy], [fist, at[0] + (wide >> 1) - 3, grip + dy], free(dy)]);
      }
      const up = armAt[1] - 10;
      const arms = [[armUp, armAt[0] - 3, up], [farArmUp, FIELD - 3 - armAt[0], up]];
      SPR[`boss${name}${view}Raise`] = king.overhead
        ? put3(feet(0, 0, 1), body(view, 0), [[lying, (FIELD - long) >> 1, -6], [armUp, 4, 2], [farArmUp, 30, 2]])
        : put3(feet(0, 0, 1), body(view, 0), [[weapon, armAt[0] - 1 - (wide >> 1), up - Math.floor(long * 0.3)], ...arms]);
      const chest = armAt[1] + (back ? -9 : 2); // from the back, what is in front of him is higher up
      const levelled = king.drawn
        ? [[mirror(lay(mirror(king.drawn[0]))), 2, chest - 8], [lay(mirror(king.drawn[1])), 18, chest - 9]] : [[lying, (FIELD - long) >> 1, chest + 2 - (wide >> 1)]];
      SPR[`boss${name}${view}Aim`] = put3(feet(0, 0, 1), body(view, 0), [...levelled, [fist, back ? 5 : 9, chest], [farFist, back ? 29 : 25, chest]]);
      SPR[`boss${name}${view}Crouch`] = king.drawn
        ? grounded(pose(...feet(0, 0, 2), [lying, (FIELD - long) >> 1, armAt[1] - (wide >> 1)],
          ...body(view, 4, 'u'), [arm, armAt[0] - 2, armAt[1] + 3], [farArm, FIELD - 4 - armAt[0], armAt[1] + 3]))
        : grounded(put3(feet(0, 0, 2), body(view, 4, 'u'), [[upright, at[0] - 3, king.overhead ? -4 : at[1] - 5],
          [fist, at[0] + (wide >> 1) - 6, armAt[1] + 2], [farArm, FIELD - 4 - armAt[0], armAt[1] + 4]]));
    }
    // From the side the near leg is light and the far one dark.
    const stride = (near, far, nearUp, farUp) => (king.leg
      ? [[shaded(king.leg), 13 + far, legY - farUp], [king.leg, 13 + near, legY - nearUp]] : []);
    const reach = (dx, dy) => (king.sideArm ? [[armOut, king.sideArm[0] + dx, king.sideArm[1] + dy]] : []);
    const sideGrip = sideAt[1] + Math.floor(long * 0.55);
    const hand = king.sideArm ? king.sideArm[1] : sideGrip;
    [[1, 4, 0, 0], [6, -3, 0, 1], [3, 2, 0, 1], [-3, 6, 1, 0]].forEach((step, n) => {
      const dy = n % 2 ? -1 : 0;
      SPR[`boss${name}Side${n}`] = pose(...stride(...step), ...body('Side', dy, undefined, [0, 1, 0, -1][n]),
        [weapon, sideAt[0], sideAt[1] + dy], ...reach(0, dy), [fist, sideAt[0] + (wide >> 1) - 3, hand + dy]);
    });
    const planted = stride(6, -3, 0, 0);
    SPR[`boss${name}SideRaise`] = pose(...planted, ...body('Side', 0), [upright, 31 - (wide >> 1), Math.max(-6, hand - 14 - Math.floor(long * 0.4))],
      [armUp, 28, hand - 12], [fist, 28, hand - 12]);
    SPR[`boss${name}SideAim`] = king.drawn
      ? pose(...planted, ...body('Side', 0), [king.drawn[0], 20, 5], [king.drawn[1], 20, 21], [armOut, 24, 20], [fist, 17, 20])
      : pose(...planted, ...body('Side', 0), [king.overhead ? lying : mirror(lying), 43 - long, hand + 2 - (wide >> 1)], ...reach(0, 0), [fist, 22, hand]);
    SPR[`boss${name}SideCrouch`] = grounded(pose(...stride(9, -6, 0, 0), [upright, 3 - (wide >> 1), Math.max(-6, sideAt[1] - 6)],
      ...body('Side', 4, 'u').map(([r, x, y]) => [r, x + 2, y]), [armUp, 1, hand - 6], [fist, 0, hand - 6]));
    // Kneeling, eyes dark, with the weapon on the floor before him.
    SPR[`boss${name}Sleep`] = grounded(pose(...body('Down', 6, 'a'), [lying, (FIELD - long) >> 1, FIELD - 1 - Math.min(wide, 10)]));
  }

  // ---- enemy shots, smoke and sleep ----
  SPR.enemyBullet = [
    '..AA..',
    '.AxxA.',
    'AxxxxA',
    'AxxxxA',
    '.AxxA.',
    '..AA..',
  ];
  SPR.poof0 = [
    '....hhhh....',
    '..hhxxxxhh..',
    '.hxxxxxxxxh.',
    '.hxxxxxxxxh.',
    'hxxxxxxxxxxh',
    'hxxxxxxxxxxh',
    'hxxxxxxxxxxh',
    'hxxxxxxxxxxh',
    '.hxxxxxxxxh.',
    '.hxxxxxxxxh.',
    '..hhxxxxhh..',
    '....hhhh....',
  ];
  SPR.poof1 = [
    '.....gghh.......',
    '...gghhhhg.gg...',
    '..ghhhhhhhghhg..',
    '..ghhhg.ghhhhhg.',
    '.gghhg....ghhhg.',
    'ghhgg......gggf.',
    'ghhhg........gg.',
    'ghhg.........ghg',
    'fhhg........ghhg',
    '.gg........gghhf',
    '.ghg......ghhhg.',
    'ghhhg....gghhhf.',
    'fhhhhg.gghhhgf..',
    '.fgghhghhhhgf...',
    '...ff.fghhgf....',
    '........fff.....',
  ];
  SPR.poof2 = [
    '......g.........',
    '.fg.........gf..',
    'fghf.......fggf.',
    '.ff.........ff..',
    '................',
    '................',
    'g..............f',
    '..............fg',
    'ff............ff',
    'gf..............',
    '................',
    '...........f....',
    '..f.......fgf...',
    '.fgg.......f....',
    '..ff..f.......f.',
    '.....fgf........',
  ];
  // Darker smoke for the blink, and a hand that reaches out of the ground.
  // The puffs are solid, and smaller as they thin out.
  SPR.smoke0 = [
    '......fff.......',
    '....ffgggff.....',
    '...fgggggggf.ff.',
    '..fggghggggffggf',
    '..fgghhggggggggf',
    '.ffgghggggggggge',
    'fggggggggggggfge',
    'fghhgggggggggffe',
    'fghggggggggggfe.',
    'fgggggggggfggfe.',
    '.fgggfggggffffe.',
    '.effffggggffee..',
    '..eefffggffe....',
    '....eeffffe.....',
    '......eeee......',
    '................',
  ];
  SPR.smoke1 = [
    '................',
    '................',
    '................',
    '......fff.......',
    '....ffgggf......',
    '...fgghggggff...',
    '...fghggggggge..',
    '...fgggggggggfe.',
    '....fgggggggffe.',
    '...fggfgggfffe..',
    '...efffggffee...',
    '....eeffffe.....',
    '......eeee......',
    '................',
    '................',
    '................',
  ];
  SPR.smoke2 = [
    '................',
    '................',
    '................',
    '................',
    '................',
    '..........ff....',
    '.....fff..fe....',
    '....fgggf.......',
    '....fggffe......',
    '....effffe......',
    '.....eeee.......',
    '...........f....',
    '..........fe....',
    '................',
    '................',
    '................',
  ];
  SPR.hand = outlined([
    '..h..h....',
    '.hz.hz.h..',
    '.hz.hz.hz.',
    '.hz.hzhz..',
    'h.hhhhhz..',
    'hzhhhhzy..',
    '.hhhhzzy..',
    '..hzzzy...',
    '...hzy....',
    '...hzy....',
    '...hzy....',
    '...hzy....',
  ]);
  SPR.snore = ['hhhh', '..h.', '.h..', 'hhhh'];

  // ---- pickups ----
  SPR.heart = [
    '..aaa.aaa..',
    '.auuuauuCa.',
    'auxxuuuuCCa',
    'auxuuuuuCCa',
    'auuuuuuuCCa',
    '.auuuuuCCa.',
    '..auuuCCa..',
    '...auCCa...',
    '....aCa....',
    '.....a.....',
  ];
  SPR.heartEmpty = SPR.heart.map((r) => r.replace(/[ux]/g, 'b').replace(/C/g, 'c'));
  SPR.key = [
    '..aaaa..',
    '.awxwva.',
    'awwaavva',
    'awa..ala',
    'avwaavla',
    '.avvvla.',
    '..awla..',
    '..awla..',
    '..awlaa.',
    '..awlvla',
    '..awlaa.',
    '..awlvla',
    '...aaaa.',
  ];
  SPR.sparkle = ['..x..', '..x..', 'xxhxx', '..x..', '..x..'];

  // ---- upgrade icons ----
  // Drawn on 10x10 and outlined here, which makes 12x12. Shot patterns are gold, bullet
  // traits gold and steel, damage red; each element has a colour of its own.
  const ICONS = {
    double: [
      '.vv....vv.',
      'vxxv..vxxv',
      'vxxv..vxxv',
      '.vv....vv.',
      '.vv....vv.',
      '.uu....uu.',
      '.uu....uu.',
      '.uu....uu.',
      '.C......C.',
      '.C......C.',
    ],
    spread: [
      '....vv....',
      '...vxxv...',
      'vv.vxxv.vv',
      'xxv.vv.vxx',
      'xxv.uu.vxx',
      '.vu.uu.uv.',
      '..uu..uu..',
      '...uCCu...',
      '....CC....',
      '....CC....',
    ],
    rear: [
      '..........',
      '..........',
      '..........',
      '.vv..ffggh',
      'vxxvueeddk',
      'vxxvu.kj..',
      '.vv...ji..',
      '..........',
      '..........',
      '..........',
    ],
    side: [
      '...vv.....',
      '..vxxv....',
      '..vxxv....',
      '...uu.....',
      'ffgggghhgh',
      'eeddddkjjd',
      '...uu.....',
      '..vxxv....',
      '..vxxv....',
      '...vv.....',
    ],
    burst: [
      '........uu',
      '........wv',
      '....uu..wv',
      '....wv..wv',
      'uu..wv..ll',
      'wv..wv....',
      'wv..ll....',
      'wv........',
      'll........',
      '..........',
    ],
    big: [
      'gg.vvvv.gg',
      'gvvwwwwvvg',
      '.vwxxxxwv.',
      'vwxxxxxxwv',
      'vwxxxxxxwv',
      'vwxxxxxxwv',
      'vwxxxxxxwv',
      '.vwxxxxwv.',
      'gvvwwwwvvg',
      'gg.vvvv.gg',
    ],
    fast: [
      '..........',
      'ggg..vvv..',
      '....vwwwv.',
      'hhhgvwxxxv',
      '..gguwxxxv',
      'hhhgvwxxxv',
      '....vwwwv.',
      'ggg..vvv..',
      '..........',
      '..........',
    ],
    pierce: [
      '...gf.....',
      '...gf.....',
      '...gf.....',
      '..g...vv..',
      'Cuuvvvxxxv',
      'Cuuvvvxxxv',
      '..g...vv..',
      '...gf.....',
      '...gf.....',
      '...gf.....',
    ],
    bounce: [
      'hhghhhhghh',
      'ffeffffeff',
      '....uu....',
      '...u..u...',
      '..u....v..',
      '.C.....vv.',
      'C.....vxxv',
      '......vxxv',
      '.......vv.',
      '..........',
    ],
    homing: [
      'hhg.vv.hhg',
      'hgg.xx.hgg',
      'poo....poo',
      'poo....poo',
      'poo....oon',
      'poo....oon',
      'ppoo..ooon',
      '.pooooooon',
      '..oooooon.',
      '...nnnn...',
    ],
    heavy: [
      '....uu....',
      '...uuuC...',
      '..uvuuCC..',
      '..uvuuCC..',
      '..uuuuCC..',
      '..lwvvll..',
      '..wxvvll..',
      '..wxvvll..',
      '..lwvvlk..',
      '.kkkkkkkj.',
    ],
    crit: [
      'u...uu...u',
      '.uu.uu.uu.',
      '.uvvwwvvu.',
      '..vwxxwv..',
      'uuwxxxxwuu',
      'uuwxxxxwuu',
      '..vwxxwv..',
      '.uvvwwvvu.',
      '.uu.uu.uu.',
      'u...uu...u',
    ],
    close: [
      '......u..u',
      '.....uv.u.',
      'gggg.vwvu.',
      'hhhhgwxxvu',
      'ffffexxxwv',
      'eeeedwxxvu',
      'jk...vwvu.',
      'jk...uv.u.',
      'jk....u..u',
      '..........',
    ],
    sniper: [
      '...uuuu...',
      '.uubhhbuu.',
      '.ubbhhbbu.',
      'ubbbbbbbbu',
      'uhhbwwbhhu',
      'uhhbwwbhhu',
      'CbbbbbbbbC',
      '.CbbhhbbC.',
      '.CCbhhbCC.',
      '...CCCC...',
    ],
    last: [
      '.uuu..ccc.',
      'uxxu..cccc',
      'uxuuu.cccc',
      'uuuu.ccccc',
      'uuuuu.cccc',
      '.uuu.cccc.',
      '..uuu.cc..',
      '...u.cc...',
      '....u.....',
      '..........',
    ],
    fire: [
      '.....u....',
      '....uu....',
      '...uvu..u.',
      '...uvvu.u.',
      '.u.uvvuuu.',
      '.uuvwwvuu.',
      '.uvwwwvvu.',
      '.uvwxxwvu.',
      '.uvwxxwvu.',
      '..vwxxwv..',
    ],
    frost: [
      '....pp....',
      '.p.hpph.p.',
      '..p.hh.p..',
      '.h.phhp.h.',
      'pphhxxhhpp',
      'pphhxxhhpp',
      '.h.phhp.h.',
      '..p.hh.p..',
      '.p.hpph.p.',
      '....pp....',
    ],
    poison: [
      '..GGGGGG..',
      '.GppGGGGF.',
      'GGpGGGGGGF',
      'GaaGGGaaGF',
      'GaaGGGaaGF',
      'GGGGaaGGFF',
      '.FGGGGGFF.',
      '..GaGaGF..',
      '..GaGaGF..',
      '..........',
    ],
    chain: [
      '......www.',
      '.....wxv..',
      '....wxv...',
      '...wxv....',
      '..wxxwww..',
      '.....wxv..',
      '....wxv...',
      '...wxv....',
      '..wv......',
      '..v.......',
    ],
    boom: [
      '.......u.w',
      '.....ll.x.',
      '....l..w.u',
      '...deed...',
      '.dgheeddd.',
      '.dhgeeedc.',
      '.deeeeddc.',
      '.ddeeddcc.',
      '..ddddcc..',
      '...cccc...',
    ],
  };
  for (const [id, rows] of Object.entries(ICONS)) SPR[`up_${id}`] = outlined(rows);

  // ---- upgrades on the ground ----
  // A dark medal behind the icon, so that it shows on any floor. The rim tells the kind.
  {
    const RIMS = { Gold: 'wvl', Ember: 'vuC', Cool: 'hpo', Venom: 'sGF' };
    for (const [name, [light, rim, shade]] of Object.entries(RIMS)) {
      SPR[`medal${name}`] = toRows(Array.from({ length: 20 }, (_, y) => Array.from({ length: 20 }, (_, x) => {
        const r = Math.hypot(x - 9.5, y - 9.5);
        if (r > 9.9) return '.';
        if (r > 8.8) return 'a';
        if (r > 7.3) return x + y < 14 ? light : x + y > 23 ? shade : rim;
        return r > 6.4 || x + y < 14 ? 'a' : 'b';
      })));
    }
  }

  // ---- bullet variants ----
  SPR.bulletBig = [
    '..vvvv..',
    '.vwwwwv.',
    'vwxxxxwv',
    'vwxxxxwv',
    'vwxxxxwv',
    'vwxxxxwv',
    '.vwwwwv.',
    '..vvvv..',
  ];
  // Rim, halo and core for each element. The small bullet has no room for all three.
  const TINTS = { Fire: 'uvw', Frost: 'oph', Poison: 'FGx' };
  for (const [name, [rim, halo, core]] of Object.entries(TINTS)) {
    const edge = name === 'Fire' ? rim : halo;
    SPR[`bullet${name}`] = SPR.bullet.map((r) => r.replace(/v/g, edge).replace(/x/g, core));
    SPR[`bulletBig${name}`] = SPR.bulletBig.map((r) => r.replace(/[vwx]/g, (k) => ({ v: rim, w: halo, x: core })[k]));
  }
  // A star laid over a critical bullet.
  SPR.glint = [
    '.....w.....',
    '.....w.....',
    '.....x.....',
    '....xxx....',
    '...xxxxx...',
    'wwxxxxxxxww',
    '...xxxxx...',
    '....xxx....',
    '.....x.....',
    '.....w.....',
    '.....w.....',
  ];

  // ---- ailments ----
  // Small flames for burning enemies.
  SPR.ember0 = ['..u..', '.uv..', '.uvu.', 'uvwvu', 'uwxwu', '.vwv.'];
  SPR.ember1 = ['...u.', '..u..', '.uvu.', '.uvvu', 'uvxwu', '.vwv.'];
  SPR.ember2 = ['.u...', '..vu.', '.uvu.', 'uvwu.', 'uwxvu', '.vwv.'];
  SPR.ember3 = ['.....', '..u..', '.vuu.', 'uvvu.', 'uwxwu', '.vwv.'];
  SPR.bubble = ['.ss.', 'sxGs', 'sGGs', '.ss.'];
  SPR.bubbleSmall = ['.s.', 'sxs', '.s.'];
  SPR.ice = [
    '..p......p..',
    '.phop..phhop',
    'phhooppphoon',
    'ohoonnohoonn',
  ];

  // ---- stairs down ----
  // A stone kerb round a shaft; each step is lower and darker than the last.
  {
    const g = Array.from({ length: 28 }, () => Array(BIG).fill('a'));
    rect(g, 1, 1, 30, 26, 'f');
    rect(g, 1, 1, 30, 1, 'h');
    rect(g, 1, 1, 1, 26, 'g');
    rect(g, 30, 2, 1, 25, 'd');
    rect(g, 1, 26, 30, 1, 'd');
    for (let x = 8; x < 30; x += 8) { put(g, x, 2, 'd'); put(g, x, 3, 'd'); put(g, x, 1, 'g'); }
    for (let y = 9; y < 25; y += 8) { rect(g, 2, y, 2, 1, 'd'); rect(g, 28, y, 2, 1, 'd'); }
    rect(g, 4, 4, 24, 23, 'a');
    // Side walls of the shaft narrow with depth.
    [['g', 'e'], ['f', 'd'], ['e', 'd'], ['d', 'c'], ['c', 'b'], ['b', 'a']].forEach(([lip, face], n) => {
      const y = 24 - n * 3;
      rect(g, 4 + n, y - 1, 24 - 2 * n, 1, lip);
      rect(g, 4 + n, y, 24 - 2 * n, n ? 2 : 3, face);
    });
    g[0][0] = g[0][31] = g[27][0] = g[27][31] = '.';
    SPR.stairs = toRows(g);
  }

  // ---- locked doors ----
  // Oak in iron. The lock sits where the two leaves meet.
  const LOCK = [
    '.aaaaaa.',
    'awwwvvla',
    'awvaavla',
    'awvaavla',
    'avvaalla',
    'avlaalla',
    'alllllla',
    '.aaaaaa.',
  ];
  // Boards run up and down, five pixels wide.
  const oak = (g, x, y, w, h, seed) => {
    for (let i = 0; i < w; i++) {
      const n = i % 5;
      rect(g, x + i, y, 1, h, n === 0 ? 'l' : n === 4 ? 'i' : 'k');
      if (n === 2) rect(g, x + i, y + Math.floor(rnd(i, seed) * h * 0.6), 1, Math.ceil(h / 3), 'j');
    }
  };
  const band = (g, x, y, w) => {
    rect(g, x, y, w, 1, 'g');
    rect(g, x, y + 1, w, 1, 'e');
    rect(g, x, y + 2, w, 1, 'i');
    for (let i = 2; i < w; i += 4) { put(g, x + i, y, 'h'); put(g, x + i, y + 1, 'c'); }
  };
  {
    // Seen from the front, under an iron beam as deep as the wall's own top.
    const g = Array.from({ length: S }, () => Array(BIG).fill('a'));
    rect(g, 0, 1, BIG, 1, 'g');
    rect(g, 0, 2, BIG, 1, 'e');
    rect(g, 0, 3, BIG, 1, 'd');
    oak(g, 2, 5, 13, 10, 1);
    oak(g, 17, 5, 13, 10, 2);
    band(g, 1, 6, 30);
    band(g, 1, 12, 30);
    rect(g, 15, 5, 2, 10, 'a');
    stamp(g, LOCK, 12, 6);
    SPR.doorH = toRows(g);
  }
  {
    const g = Array.from({ length: BIG }, () => Array(S).fill('a'));
    oak(g, 2, 1, 12, 30, 3);
    rect(g, 1, 0, 1, BIG, 'g');
    rect(g, 2, 0, 1, BIG, 'e');
    rect(g, 13, 0, 1, BIG, 'e');
    rect(g, 14, 0, 1, BIG, 'd');
    [4, 24].forEach((y) => band(g, 1, y, 14));
    rect(g, 1, 15, 14, 1, 'a');
    stamp(g, LOCK, 4, 12);
    SPR.doorV = toRows(g);
  }

  // ---- sealed doors ----
  // Bars of light in the same frames, with a skull where the lock would be.
  const SEAL = [
    '..aaaaaa..',
    '.ahhhhhza.',
    'ahhhhhhzza',
    'ahaahhaaza',
    'ahaAhhAaza',
    'azhhaahzya',
    '.azhzhzya.',
    '..ahahaa..',
    '..aaaaaa..',
  ];
  {
    const g = Array.from({ length: S }, () => Array(BIG).fill('a'));
    rect(g, 0, 1, BIG, 1, 'g');
    rect(g, 0, 2, BIG, 1, 'e');
    rect(g, 0, 3, BIG, 1, 'd');
    for (let x = 2; x < BIG; x += 5) {
      rect(g, x, 5, 3, 11, 'A');
      rect(g, x + 1, 5, 1, 11, 'x');
    }
    rect(g, 0, 14, BIG, 1, 'e');
    rect(g, 0, 15, BIG, 1, 'a');
    stamp(g, SEAL, 11, 5);
    SPR.doorHSealed = toRows(g);
  }
  {
    const g = Array.from({ length: BIG }, () => Array(S).fill('a'));
    for (let y = 2; y < BIG; y += 5) {
      rect(g, 2, y, 12, 3, 'A');
      rect(g, 2, y + 1, 12, 1, 'x');
    }
    rect(g, 1, 0, 1, BIG, 'g');
    rect(g, 2, 0, 1, BIG, 'e');
    rect(g, 13, 0, 1, BIG, 'e');
    rect(g, 14, 0, 1, BIG, 'd');
    stamp(g, SEAL, 3, 11);
    SPR.doorVSealed = toRows(g);
  }

  // The mouse in the menus; its tip is the top left corner.
  SPR.pointer = [
    'aa........',
    'axa.......',
    'axwa......',
    'axwwa.....',
    'axwwva....',
    'axwwvva...',
    'axwwvvva..',
    'axwvaaaaa.',
    'axvaa.....',
    'aaa.......',
  ];

  DS.bakeSprites = function () {
    // Colours as whole pixels, which is much faster than setting them byte by byte.
    const pixel = {};
    for (const [key, colour] of Object.entries(COLOURS)) {
      const rgb = parseInt(colour.slice(1), 16);
      [pixel[key]] = new Uint32Array(Uint8Array.of(rgb >> 16, (rgb >> 8) & 255, rgb & 255, 255).buffer);
    }
    const out = {};
    for (const [name, rows] of Object.entries(SPR)) {
      const canvas = document.createElement('canvas');
      const width = canvas.width = rows[0].length;
      canvas.height = rows.length;
      const ctx = canvas.getContext('2d');
      const img = ctx.createImageData(width, canvas.height);
      const pixels = new Uint32Array(img.data.buffer);
      rows.forEach((row, y) => {
        for (let x = 0; x < width; x++) if (row[x] !== '.') pixels[y * width + x] = pixel[row[x]];
      });
      ctx.putImageData(img, 0, 0);
      out[name] = canvas;
    }
    return out;
  };
})();
