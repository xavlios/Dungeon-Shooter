// Text and the heads-up display. Drawn after the light, so it stays bright.
// Reads the state and never changes it.
(function () {
  'use strict';
  const DS = window.DS = window.DS || {};
  const INK = '#10111b';
  const PAPER = '#d8ddd6';
  const T = 16;

  // Five pixels high, as wide as each needs. '|' ends a row.
  const FONT = {
    A: '.##.|#..#|####|#..#|#..#',
    B: '###.|#..#|###.|#..#|###.',
    C: '.###|#...|#...|#...|.###',
    D: '###.|#..#|#..#|#..#|###.',
    E: '###|#..|##.|#..|###',
    F: '###|#..|##.|#..|#..',
    G: '.###|#...|#.##|#..#|.###',
    H: '#..#|#..#|####|#..#|#..#',
    I: '#|#|#|#|#',
    J: '..#|..#|..#|#.#|.#.',
    K: '#..#|#.#.|##..|#.#.|#..#',
    L: '#..|#..|#..|#..|###',
    M: '#...#|##.##|#.#.#|#...#|#...#',
    N: '#..#|##.#|#.##|#..#|#..#',
    O: '.##.|#..#|#..#|#..#|.##.',
    P: '###.|#..#|###.|#...|#...',
    Q: '.##.|#..#|#..#|#.#.|.#.#',
    R: '###.|#..#|###.|#.#.|#..#',
    S: '.###|#...|.##.|...#|###.',
    T: '###|.#.|.#.|.#.|.#.',
    U: '#..#|#..#|#..#|#..#|.##.',
    V: '#...#|#...#|.#.#.|.#.#.|..#..',
    W: '#...#|#...#|#.#.#|#.#.#|.#.#.',
    X: '#..#|#..#|.##.|#..#|#..#',
    Y: '#.#|#.#|.#.|.#.|.#.',
    Z: '####|...#|.##.|#...|####',
    0: '.#.|#.#|#.#|#.#|.#.',
    1: '.#|##|.#|.#|.#',
    2: '##.|..#|.#.|#..|###',
    3: '##.|..#|.#.|..#|##.',
    4: '#.#|#.#|###|..#|..#',
    5: '###|#..|##.|..#|##.',
    6: '.##|#..|##.|#.#|.#.',
    7: '###|..#|.#.|.#.|.#.',
    8: '.#.|#.#|.#.|#.#|.#.',
    9: '.#.|#.#|.##|..#|##.',
    '-': '...|...|###|...|...',
    '!': '#|#|#|.|#',
    '.': '.|.|.|.|#',
    ':': '.|#|.|#|.',
    ' ': '..|..|..|..|..',
  };
  // Each glyph as its width and a list of runs: x, y, length.
  const GLYPHS = new Map(Object.entries(FONT).map(([c, art]) => {
    const rows = art.split('|');
    const runs = rows.flatMap((row, y) => [...row.matchAll(/#+/g)].map((m) => [m.index, y, m[0].length]));
    return [c, { width: rows[0].length, runs }];
  }));
  const glyph = (c) => GLYPHS.get(c) || GLYPHS.get(' '); // unknown characters leave a gap

  DS.textWidth = function (text) {
    let width = 0;
    for (const c of String(text)) width += glyph(c).width + 1;
    return Math.max(0, width - 1);
  };

  // (x, y) is the top left corner. The shadow falls one pixel lower; null for none.
  DS.drawText = function (ctx, text, x, y, colour, shadow = INK) {
    const before = ctx.fillStyle;
    for (const [dy, ink] of [[1, shadow], [0, colour]]) {
      if (!ink) continue;
      ctx.fillStyle = ink;
      let at = x;
      for (const c of String(text)) {
        const { width, runs } = glyph(c);
        for (const [i, j, length] of runs) ctx.fillRect(at + i, y + j + dy, length, 1);
        at += width + 1;
      }
    }
    ctx.fillStyle = before;
  };

  // A panel: dark, with a thin edge and its corners cut off.
  DS.drawBox = function (ctx, x, y, w, h, edge) {
    ctx.fillStyle = INK;
    ctx.fillRect(x + 1, y, w - 2, h);
    ctx.fillRect(x, y + 1, w, h - 2);
    ctx.fillStyle = edge;
    ctx.fillRect(x + 2, y + 1, w - 4, 1);
    ctx.fillRect(x + 2, y + h - 2, w - 4, 1);
    ctx.fillRect(x + 1, y + 2, 1, h - 4);
    ctx.fillRect(x + w - 2, y + 2, 1, h - 4);
  };

  const NEAR_DOOR = 22; // px from the player's centre to the door
  const BOSS_BAR = 150;
  const BOSS_ROOM = 26; // px at the bottom taken by the boss bar and its title
  const PROMPT_H = 15;
  const PANEL_H = 31; // with one line of description
  const ICON = 12;
  const GOT_TIME = 2.5; // seconds
  const NAME_TIME = 2.2; // seconds that a king's name stays when his room seals
  const LOCKED = { text: 'LOCKED - FIND THE KEY', edge: '#935f38', colour: '#ffd768' };
  const SEALED = { text: 'SEALED - DEFEAT THE BOSS', edge: '#b86ae6', colour: '#fff7d2' };
  const STAIRS = { text: 'SPACE - GO DOWN', edge: '#8a94a1', colour: '#72b8b4' };

  DS.createHud = function (sprites) {
    const centred = (ctx, text, viewW, y, colour) => (
      DS.drawText(ctx, text, Math.floor((viewW - DS.textWidth(text)) / 2), y, colour));

    // What the shut door beside the player says, if there is one. With the key in hand a
    // locked door opens by itself, so it says nothing.
    function doorPrompt(state) {
      const { x, y } = state.player;
      const near = (state.doors || []).filter((d) => {
        const dx = Math.max(d.x * T - x, 0, x - (d.x + d.w) * T);
        const dy = Math.max(d.y * T - y, 0, y - (d.y + d.h) * T);
        return !d.open && Math.hypot(dx, dy) <= NEAR_DOOR;
      });
      if (near.some((d) => d.sealed)) return SEALED;
      return near.length && !state.hasKey ? LOCKED : null;
    }

    const kingName = (boss) => (DS.KINGS.find((k) => k.id === boss.king) || DS.KINGS[0]).name;

    function hearts(ctx, { hp, maxHp }) {
      for (let i = 0; i < maxHp; i++) ctx.drawImage(sprites[i < hp ? 'heart' : 'heartEmpty'], 5 + i * 11, 5);
    }

    function bossBar(ctx, boss, viewW, viewH) {
      const w = Math.min(BOSS_BAR, viewW - 24);
      if (w < 10) return;
      const x = Math.floor((viewW - w) / 2);
      const y = viewH - 15;
      const part = Math.max(0, Math.min(1, boss.hp / boss.maxHp)) || 0;
      const full = Math.ceil((w - 4) * part);
      const bar = (i, j, width, height, colour) => {
        ctx.fillStyle = colour;
        ctx.fillRect(x + i, y + j, width, height);
      };
      centred(ctx, kingName(boss), viewW, y - 8, PAPER);
      bar(0, 0, w, 8, INK);
      bar(1, 1, w - 2, 6, '#8a94a1');
      bar(2, 2, w - 4, 4, '#1d2032');
      bar(2, 2, full, 4, boss.hurt > 0 ? '#fff7d2' : '#d4552c');
      if (!(boss.hurt > 0)) {
        bar(2, 2, full, 1, '#f49a3a');
        bar(2, 5, full, 1, '#852c3f');
      }
      // At half health he grows angrier; a notch marks it.
      bar(Math.floor(w / 2), 1, 1, 6, '#8a94a1');
    }

    // Rows of icons under the floor number, filled from the right and clear of the key.
    // Returns where they end.
    function ownedRow(ctx, ids, viewW) {
      const perRow = Math.max(1, Math.floor((viewW - 24) / ICON));
      ids.forEach((id, i) => {
        const row = Math.floor(i / perRow);
        const inRow = Math.min(perRow, ids.length - row * perRow);
        ctx.drawImage(sprites[`up_${id}`], viewW - 6 - (inRow - (i % perRow)) * ICON, 16 + row * ICON);
      });
      return 16 + Math.ceil(ids.length / perRow) * ICON;
    }

    // Breaks text into lines no wider than this, at its gaps; a single long word is left as it is.
    function wrap(text, width, gap = ' ') {
      const lines = [];
      for (const word of text.split(gap)) {
        const longer = lines.length ? `${lines[lines.length - 1]}${gap}${word}` : word;
        if (lines.length && DS.textWidth(longer) <= width) lines[lines.length - 1] = longer;
        else lines.push(word);
      }
      return lines;
    }

    // What the upgrade within reach does. Its lower edge is at bottom.
    function panel(ctx, id, viewW, bottom) {
      const upgrade = DS.UPGRADES.find((u) => u.id === id);
      const icon = upgrade && sprites[`up_${id}`];
      if (!icon) return;
      const lines = wrap(upgrade.desc, viewW - 34);
      const w = 28 + Math.max(...[upgrade.name, 'SPACE - TAKE', ...lines].map(DS.textWidth));
      const h = PANEL_H + (lines.length - 1) * 7;
      const x = Math.floor((viewW - w) / 2);
      const y = bottom - h;
      DS.drawBox(ctx, x, y, w, h, '#8a94a1');
      ctx.drawImage(icon, x + 5, y + Math.floor((h - ICON) / 2));
      const write = (text, dy, colour) => DS.drawText(ctx, text, x + 22, y + dy, colour);
      write(upgrade.name, 4, '#ffd768');
      lines.forEach((line, i) => write(line, 12 + i * 7, PAPER));
      write('SPACE - TAKE', h - 10, '#72b8b4');
    }

    // The upgrades owned at the last draw, to notice a new one.
    let known = null;
    let got = null; // {name, at}
    function notice(state, ids) {
      const lost = known && known.some((id) => !ids.includes(id)); // a new run
      if (lost || (got && (state.time < got.at || state.time - got.at > GOT_TIME))) got = null;
      if (known && !lost) {
        const id = ids.filter((i) => !known.includes(i)).pop();
        const upgrade = id && DS.UPGRADES.find((u) => u.id === id);
        if (upgrade) got = { name: upgrade.name, at: state.time };
      }
      known = ids;
    }

    function gotMessage(ctx, state, viewW, viewH, rowsEnd) {
      const age = state.time - got.at;
      // Slides up into place, and fades in steps at the end.
      const y = Math.max(rowsEnd + 5, Math.floor(viewH * 0.26)) + Math.max(0, 4 - Math.floor(age * 30));
      ctx.globalAlpha = Math.max(0, Math.min(1, Math.ceil(((GOT_TIME - age) / 0.4) * 4) / 4));
      centred(ctx, `GOT ${got.name}`, viewW, y, '#ffd768');
      ctx.globalAlpha = 1;
    }

    // When the doors were seen to seal, and whether they were at the last draw.
    let sealedAt = null;
    let wasSealed = null;
    function watchDoors(state) {
      const sealed = (state.doors || []).some((d) => d.sealed);
      if (sealed && wasSealed === false) sealedAt = state.time;
      if (!sealed || !(state.time - sealedAt < NAME_TIME && state.time >= sealedAt)) sealedAt = null;
      wasSealed = sealed;
    }

    // The king's name in large letters on a dark band. Returns where it ends.
    function kingBanner(ctx, boss, age, viewW, viewH, rowsEnd) {
      const name = kingName(boss);
      const width = DS.textWidth(name);
      const scale = Math.max(1, Math.min(3, Math.floor((viewW * 0.8) / width)));
      const h = 5 * scale + 13;
      const y = Math.max(rowsEnd + 4, Math.floor(viewH * 0.12));
      // It opens from the middle, and fades in steps at the end.
      const open = Math.min(1, Math.ceil(age * 24) / 5);
      const half = Math.floor(Math.min(viewW / 2 - 2, (width * scale) / 2 + 16) * open);
      const middle = Math.floor(viewW / 2);
      const shown = Math.max(0, Math.min(1, Math.ceil(((NAME_TIME - age) / 0.4) * 4) / 4));
      ctx.globalAlpha = shown * 0.75;
      ctx.fillStyle = INK;
      ctx.fillRect(middle - half, y, half * 2, h);
      ctx.globalAlpha = shown;
      ctx.fillStyle = '#852c3f';
      ctx.fillRect(middle - half, y + 1, half * 2, 1);
      ctx.fillRect(middle - half, y + h - 2, half * 2, 1);
      if (open === 1) {
        ctx.save();
        ctx.translate(Math.floor((viewW - width * scale) / 2), y + 6);
        ctx.scale(scale, scale);
        DS.drawText(ctx, name, 0, 0, '#ffd768');
        ctx.restore();
      }
      ctx.globalAlpha = 1;
      return y + h;
    }

    // Higher up where the view is too low for the boss bar as well.
    const promptTop = (viewH, boss) => Math.min(Math.floor(viewH * 0.72), viewH - (boss ? BOSS_ROOM : 0) - PROMPT_H - 2);

    function prompt(ctx, { text, edge, colour }, viewW, y) {
      const w = DS.textWidth(text) + 12;
      const x = Math.floor((viewW - w) / 2);
      DS.drawBox(ctx, x, y, w, PROMPT_H, edge);
      centred(ctx, text, viewW, y + 5, colour);
    }

    // How a run compares with the best: a line and its colour, or null.
    function verdict({ place, best }) {
      if (place === 1) return ['NEW BEST!', '#ffd768'];
      if (place) return [`NUMBER ${place} OF YOUR BEST`, '#72b8b4'];
      return best && [`BEST: ${DS.runWords(best).join(' - ')}`, '#8a94a1'];
    }

    // What the run was worth, from y down.
    function result(ctx, ended, viewW, y) {
      let at = y;
      for (const said of [[DS.runWords(ended.run).join(' - '), PAPER], verdict(ended)]) {
        if (!said) continue;
        for (const line of wrap(said[0], viewW - 8, ' - ')) {
          centred(ctx, line, viewW, at, said[1]);
          at += 8;
        }
        at += 3;
      }
    }

    function death(ctx, state, viewW, viewH, ended) {
      const shown = Math.min(1, Math.max(0, state.deadTime || 0) / 0.6);
      // Darkens in four steps, in keeping with the rest of the art.
      ctx.fillStyle = `rgba(16,17,27,${0.2 + (0.52 * Math.floor(shown * 4)) / 4})`;
      ctx.fillRect(0, 0, viewW, viewH);
      const title = 'YOU DIED';
      const scale = viewW >= 200 ? 3 : viewW >= 90 ? 2 : 1;
      const top = Math.floor(viewH * 0.24);
      ctx.save();
      ctx.translate(Math.floor((viewW - DS.textWidth(title) * scale) / 2), top);
      ctx.scale(scale, scale);
      DS.drawText(ctx, title, 0, 0, '#d4552c');
      ctx.restore();
      const wait = DS.CFG && DS.CFG.restartDelay >= 0 ? DS.CFG.restartDelay : 0.8;
      if (!(state.deadTime >= wait)) return;
      const under = top + 5 * scale + 12;
      centred(ctx, 'SPACE - TRY AGAIN', viewW, under, PAPER);
      centred(ctx, 'ESC - MAIN MENU', viewW, under + 11, '#8a94a1');
      if (ended) result(ctx, ended, viewW, under + 27);
    }

    // ended is what the death screen tells of the run: { run, place, best }, or nothing.
    function draw(ctx, state, viewW, viewH, ended) {
      ctx.save();
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      ctx.imageSmoothingEnabled = false;
      const dead = state.mode === 'dead';
      if (dead) death(ctx, state, viewW, viewH, ended);
      hearts(ctx, state.player);
      if (state.hasKey) ctx.drawImage(sprites.key, 6, 19);
      const floor = `FLOOR ${state.floor}`;
      DS.drawText(ctx, floor, viewW - DS.textWidth(floor) - 7, 7, PAPER);
      const ids = [...new Set(state.upgrades || [])].filter((id) => sprites[`up_${id}`]);
      const rowsEnd = ownedRow(ctx, ids, viewW);
      notice(state, ids);
      watchDoors(state);
      if (!dead) {
        const boss = (state.enemies || []).find((e) => e.type === 'boss' && e.awake);
        const door = doorPrompt(state);
        const upgrade = DS.nearUpgrade(state);
        if (boss) bossBar(ctx, boss, viewW, viewH);
        if (door) prompt(ctx, door, viewW, promptTop(viewH, boss));
        else if (!upgrade && DS.nearStairs(state)) prompt(ctx, STAIRS, viewW, promptTop(viewH, boss));
        const named = boss && sealedAt !== null;
        const top = named ? kingBanner(ctx, boss, state.time - sealedAt, viewW, viewH, rowsEnd) : rowsEnd;
        // The panel goes above whatever else is at the bottom.
        if (upgrade) panel(ctx, upgrade.id, viewW, door ? promptTop(viewH, boss) - 2 : viewH - (boss ? BOSS_ROOM : 8));
        if (got && !upgrade) gotMessage(ctx, state, viewW, viewH, top);
      }
      ctx.restore();
    }

    // What covers the change to another floor: its number on a dark ground. Shown from 1
    // to 0, so that the new floor comes up behind it.
    function card(ctx, floor, viewW, viewH, shown) {
      const text = `FLOOR ${floor}`;
      const width = DS.textWidth(text);
      const scale = Math.max(1, Math.min(4, Math.floor((viewW * 0.6) / width)));
      const x = Math.floor((viewW - width * scale) / 2);
      const y = Math.floor((viewH - 5 * scale) / 2);
      ctx.save();
      ctx.globalAlpha = shown;
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = INK;
      ctx.fillRect(0, 0, viewW, viewH);
      ctx.fillStyle = '#852c3f';
      for (const edge of [y - 3 * scale, y + 8 * scale - 1]) ctx.fillRect(x - 4 * scale, edge, (width + 8) * scale, 1);
      ctx.translate(x, y);
      ctx.scale(scale, scale);
      DS.drawText(ctx, text, 0, 0, '#ffd768', null);
      ctx.restore();
    }

    // Forgets the run drawn so far: what another one owns or has sealed is no news.
    function reset() {
      known = null;
      got = null;
      sealedAt = null;
      wasSealed = null;
    }

    return { draw, card, reset };
  };
})();
