// Floors: random numbers, filling the rooms, key, doors, drops, stairs. Pure logic.
window.DS = window.DS || {};

(function (DS) {
  'use strict';

  const { CFG } = DS;
  const { hear } = DS.sim;
  const PICKUP_REACH = 12;
  const DOOR_REACH = 2;
  const STAIRS_CLEAR = 16; // px between them and anything dropped
  const MAX_PER_ROOM = 5;
  const CARRIERS = 3; // enemies with an upgrade on each floor
  const DROP_SPACING = 14; // px between a key or upgrade and whatever drops next
  const SEAL_GAP = 4; // px between the player and every door before they shut
  const EDGE = 1e-4; // px; the same as for boxes in game.js
  const ORDINARY = ['slime', 'slime', 'skeleton', 'bat']; // slimes twice: they are the common one

  // Repeatable numbers in [0, 1) (mulberry32). seed() is the one with which another goes on from here.
  function createRng(seed) {
    let a = seed >>> 0;
    const next = () => {
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    next.seed = () => a >>> 0;
    return next;
  }

  const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const pick = (state, list) => list[Math.floor(state.random() * list.length)];

  // ---- floors ----

  // Pixel centres of the room's tiles that the player can walk to.
  function openTiles(state, room) {
    const { cols } = state.map;
    const field = DS.sim.fieldFor(state, 'player');
    const out = [];
    for (let y = room.y; y < room.y + room.h; y++) {
      for (let x = room.x; x < room.x + room.w; x++) {
        if (field[y * cols + x] >= 0) out.push({ x: (x + 0.5) * DS.TILE, y: (y + 0.5) * DS.TILE });
      }
    }
    return out;
  }

  // Removes a random entry from a list and returns it.
  const draw = (state, list) => list.splice(Math.floor(state.random() * list.length), 1)[0];

  function fillRoom(state, room) {
    const tiles = openTiles(state, room);
    const count = Math.min(tiles.length, 1 + Math.floor(state.random() * MAX_PER_ROOM));
    for (let i = 0; i < count; i++) {
      const at = draw(state, tiles);
      DS.spawnEnemy(state, pick(state, ORDINARY), at.x, at.y, { room: room.name });
    }
  }

  // Gives one enemy the key, and others an upgrade each that the player does not own yet.
  function handOut(state) {
    const empty = state.enemies.slice();
    if (empty.length > 0) draw(state, empty).hasKey = true;
    const ids = DS.UPGRADES.map((u) => u.id).filter((id) => !DS.hasUpgrade(state, id));
    for (let i = 0; i < CARRIERS && empty.length > 0 && ids.length > 0; i++) {
      draw(state, empty).upgrade = draw(state, ids);
    }
  }

  // Starts a floor, on a new map if the run makes its own.
  function startFloor(state, floor) {
    if (state.randomFloors) state.map = DS.createFloor(state.random);
    setUpFloor(state, floor);
  }

  // Resets everything that belongs to a floor. The state and player objects stay the same.
  function setUpFloor(state, floor) {
    const { map, player } = state;
    Object.assign(state, {
      floor,
      mode: 'play',
      deadTime: 0,
      hasKey: false,
      doors: map.doors.map((d) => ({ x: d.x, y: d.y, w: d.w, h: d.h, open: false, sealed: false })),
      enemies: [],
      enemyBullets: [],
      bullets: [],
      effects: [],
      pickups: [],
      stairs: null,
      hazards: [],
      missed: 0,
      volleys: [],
    });
    // Floor 1 is always a new run: full health and an ordinary gun.
    if (floor === 1) {
      state.kills = 0;
      state.began = state.time;
      state.upgrades = [];
      state.drawnMoves = null;
    }
    const hp = floor === 1 ? player.maxHp : player.hp;
    Object.assign(player, { x: map.spawn.x, y: map.spawn.y, moving: false, walkTime: 0, hurt: 0, hp });

    const ordinary = map.rooms.filter((r) => r.name !== map.start && r.name !== map.boss);
    for (const room of ordinary) fillRoom(state, room);
    handOut(state);

    const lair = map.rooms.find((r) => r.name === map.boss);
    if (lair) {
      const at = DS.boss.spot(state, lair);
      DS.spawnEnemy(state, 'boss', at.x, at.y, { room: lair.name, king: DS.kingFor(state) });
    }
  }

  // With a map, that one is used on every floor. Without, each floor gets a new one, made
  // with the run's own random numbers, so that a seed repeats the whole run.
  function createRun({ seed = 0, map = null, floor = 1 } = {}) {
    const random = createRng(seed);
    const state = DS.createState(map || DS.createFloor(random));
    state.random = random;
    state.randomFloors = !map;
    setUpFloor(state, floor);
    return state;
  }

  // ---- things on the floor ----

  const isSealed = (state) => state.doors.some((d) => d.sealed);

  // Tiles where something dropped at a position may lie, 0 or more in the result: those that
  // the player can walk to. From outside a sealed room that is everything they can walk to
  // once it opens, on that side of the doors.
  function dropField(state, x, y) {
    const { map, player, doors } = state;
    if (!isSealed(state) || DS.roomAt(map, x, y) === map.boss) return DS.sim.fieldFor(state, 'player');
    const open = { map, doors: [] };
    const field = DS.sim.flood(open, Math.floor(player.x / DS.TILE), Math.floor(player.y / DS.TILE), 'player');
    for (const r of [...map.rooms.filter((q) => q.name === map.boss), ...doors]) {
      for (let ty = r.y; ty < r.y + r.h; ty++) field.fill(-1, ty * map.cols + r.x, ty * map.cols + r.x + r.w);
    }
    return field;
  }

  // Where something dropped at a position can be picked up: right there, or the middle of
  // the nearest tile that will do. Clear of the stairs, keys and upgrades, unless they are everywhere.
  function dropSpot(state, x, y) {
    const { cols } = state.map;
    const field = dropField(state, x, y);
    const { stairs } = state.map;
    // Nor on the stairs: the two would lie on top of each other.
    const crowded = (at) => (stairs && distance(stairs, at) < STAIRS_CLEAR)
      || state.pickups.some((i) => i.type !== 'heart' && distance(i, at) < DROP_SPACING);
    const here = { x, y };
    const reachable = field[Math.floor(y / DS.TILE) * cols + Math.floor(x / DS.TILE)] >= 0;
    if (reachable && !crowded(here)) return here;
    let best = null;
    let fallback = reachable ? here : null;
    field.forEach((steps, i) => {
      if (steps < 0) return;
      const at = { x: ((i % cols) + 0.5) * DS.TILE, y: (Math.floor(i / cols) + 0.5) * DS.TILE };
      const d = distance(at, here);
      if (!fallback || d < distance(fallback, here)) fallback = at;
      if ((!best || d < distance(best, here)) && !crowded(at)) best = at;
    });
    return best || fallback || here;
  }

  function dropLoot(state, enemy) {
    if (enemy.summoned) return;
    // Whoever carries something drops only that.
    const heart = state.random() < CFG.heartChance;
    let item = heart ? { type: 'heart' } : null;
    if (enemy.upgrade) item = { type: 'upgrade', id: enemy.upgrade };
    if (enemy.hasKey) item = { type: 'key' };
    if (item) state.pickups.push({ ...item, ...dropSpot(state, enemy.x, enemy.y) });
  }

  function collectPickups(state) {
    const p = state.player;
    state.pickups = state.pickups.filter((item) => {
      if (distance(item, p) > PICKUP_REACH) return true;
      if (item.type === 'key') {
        state.hasKey = true;
        hear(state, 'key');
        return false;
      }
      if (item.type !== 'heart' || p.hp >= p.maxHp) return true; // upgrades wait for Space
      p.hp = Math.min(p.maxHp, p.hp + 1);
      hear(state, 'heart');
      return false;
    });
  }

  function takeUpgrade(state) {
    const item = DS.nearUpgrade(state);
    if (!item) return;
    state.pickups = state.pickups.filter((i) => i !== item);
    state.upgrades.push(item.id);
    hear(state, 'upgrade');
    state.missed = 0;
  }

  // Gap in pixels between the player's box and a door.
  function doorGap(p, door) {
    const gap = (centre, start, size) => Math.max(
      start * DS.TILE - (centre + CFG.playerHalf),
      centre - CFG.playerHalf - (start + size) * DS.TILE,
      0,
    );
    return Math.hypot(gap(p.x, door.x, door.w), gap(p.y, door.y, door.h));
  }

  function openDoors(state) {
    if (!state.hasKey) return;
    if (!state.doors.some((d) => !d.open && !d.sealed && doorGap(state.player, d) <= DOOR_REACH)) return;
    for (const d of state.doors) d.open = true;
    hear(state, 'door');
    state.hasKey = false;
  }

  // Puts an enemy out of a door that has shut on it, to the nearest place on the outer side.
  function putOutside(state, door, e) {
    const { half } = e.body;
    const [left, top] = [door.x * DS.TILE, door.y * DS.TILE];
    const [right, bottom] = [left + door.w * DS.TILE, top + door.h * DS.TILE];
    const reach = CFG.enemies[e.type].half - EDGE;
    if (e.x + reach <= left || e.x - reach >= right || e.y + reach <= top || e.y - reach >= bottom) return;
    const x = Math.min(Math.max(e.x, left + half), right - half);
    const y = Math.min(Math.max(e.y, top + half), bottom - half);
    const sides = [{ x: left - half, y }, { x: right + half, y }, { x, y: top - half }, { x, y: bottom + half }]
      .filter((at) => DS.roomAt(state.map, at.x, at.y) !== state.map.boss && !DS.sim.boxBlocked(state, at.x, at.y, e.body));
    const middle = dropSpot(state, (left + right) / 2, (top + bottom) / 2); // if it fits at no side
    const at = sides.reduce((a, b) => (distance(b, e) < distance(a, e) ? b : a), sides[0] || middle);
    e.x = at.x;
    e.y = at.y;
  }

  // Shuts the boss's room behind the player, and opens it again when the boss is gone.
  function sealRoom(state) {
    const { map, doors, player } = state;
    const boss = state.enemies.find((e) => e.type === 'boss' && e.body.bounds && e.body.bounds.name === map.boss);
    if (!boss) {
      unseal(state);
      return;
    }
    // Doors that the key has not opened yet stay as they are.
    if (isSealed(state) || !doors.some((d) => d.open)) return;
    if (DS.roomAt(map, player.x, player.y) !== map.boss || doors.some((d) => doorGap(player, d) < SEAL_GAP)) return;
    for (const d of doors) Object.assign(d, { open: false, sealed: true });
    hear(state, 'seal');
    boss.awake = true;
    // Summons shut outside would count as his and keep him from raising more.
    const lost = state.enemies.filter((e) => e.summoned && DS.roomAt(map, e.x, e.y) !== map.boss);
    for (const e of lost) DS.sim.addEffect(state, 'poof', e.x, e.y, 0, CFG.poofLife);
    state.enemies = state.enemies.filter((e) => !lost.includes(e));
    for (const d of doors) for (const e of state.enemies) if (e !== boss) putOutside(state, d, e);
    const flying = (b) => !doors.some((d) => b.x >= d.x * DS.TILE && b.x < (d.x + d.w) * DS.TILE
      && b.y >= d.y * DS.TILE && b.y < (d.y + d.h) * DS.TILE);
    state.bullets = state.bullets.filter(flying);
    state.enemyBullets = state.enemyBullets.filter(flying);
  }

  function unseal(state) {
    // After the player's death the doors open too, but that is no news to anyone.
    if (isSealed(state) && state.mode === 'play') hear(state, 'unseal');
    for (const d of state.doors) if (d.sealed) Object.assign(d, { open: true, sealed: false });
  }

  // Could the player take the stairs from here? Not just after walking away from an upgrade:
  // a press a moment late would end the floor without it.
  function nearStairs(state) {
    return state.mode === 'play' && !!state.stairs && !(state.missed > 0) && distance(state.stairs, state.player) <= CFG.stairsReach;
  }

  // For a press of Space: starts the next floor and returns true, if the stairs are in reach.
  function useStairs(state) {
    if (!nearStairs(state) || DS.nearUpgrade(state)) return false; // the upgrade goes first
    const p = state.player;
    p.hp = Math.min(p.maxHp, p.hp + CFG.stairsHeal);
    startFloor(state, state.floor + 1);
    hear(state, 'stairs');
    return true;
  }

  DS.createRng = createRng;
  DS.createRun = createRun;
  DS.startFloor = startFloor;
  DS.dropLoot = dropLoot;
  DS.collectPickups = collectPickups;
  DS.takeUpgrade = takeUpgrade;
  DS.openDoors = openDoors;
  DS.sealRoom = sealRoom;
  DS.unseal = unseal;
  DS.nearStairs = nearStairs;
  DS.useStairs = useStairs;
})(window.DS);
