// Saves: a run as plain data and back, and where it is kept. Pure logic, except for the
// storage that is handed in.
window.DS = window.DS || {};

(function (DS) {
  'use strict';

  const { CFG, UPGRADE_CFG, BOSS_CFG, TILE } = DS;
  const { sim, boss: kings } = DS;

  const VERSION = 1;
  const SAVE_KEY = 'dungeon-shooter.save';
  const SETTINGS_KEY = 'dungeon-shooter.settings';
  const LOUDEST = 10;
  const DEFAULTS = { music: 7, effects: 8 };

  // Limits that no run comes near. They keep a damaged save from hanging or drowning the game.
  const MOST = { side: 200, rooms: 50, enemies: 300, bullets: 1000, pickups: 500, hazards: 100, volleys: 200, struck: 100 };
  const LONG = 1e9; // seconds, points of health, ids

  // ---- kinds of values ----
  // Each kind has write(value, owner, root), which gives plain data, and read(data, owner, root),
  // which gives the value back or throws. Owner is the object that the value belongs to, with the
  // fields that come before it in the table; root is the state, just as far along.

  function must(fine, what) {
    if (!fine) throw new Error(`Not a good save: ${what}`);
  }

  const isRecord = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
  const isWithin = (v, lo, hi) => typeof v === 'number' && v >= lo && v <= hi; // false for NaN

  // A value that is written as it is.
  const simple = (what, isFine) => ({
    write: (v) => v,
    read(v, owner, root) {
      must(isFine(v, root), what);
      return v;
    },
  });
  const number = (lo, hi) => simple(`number from ${lo} to ${hi}`, (v) => isWithin(v, lo, hi));
  const whole = (lo, hi) => simple(`whole number from ${lo} to ${hi}`, (v) => isWithin(v, lo, hi) && Number.isInteger(v));
  const oneOf = (list) => simple(`one of ${list}`, (v) => list.includes(v));
  const yesNo = { ...simple('yes or no', (v) => typeof v === 'boolean'), write: Boolean }; // left out means no

  const orNull = (kind) => ({
    write: (v, owner, root) => (v === null || v === undefined ? null : kind.write(v, owner, root)),
    read: (v, owner, root) => (v === null ? null : kind.read(v, owner, root)),
  });

  const listOf = (kind, least, most) => ({
    write: (list, owner, root) => list.map((v) => kind.write(v, owner, root)),
    read(list, owner, root) {
      must(Array.isArray(list) && list.length >= least && list.length <= most, `a list of ${least} to ${most}`);
      return Array.from(list, (v) => kind.read(v, owner, root));
    },
  });

  function writeFields(fields, from, root) {
    const out = {};
    for (const key of Object.keys(fields)) out[key] = fields[key].write(from[key], from, root);
    return out;
  }

  // Goes by the table and never by the names in the data, so those can reach nothing.
  function readFields(fields, data, out, root) {
    must(isRecord(data), 'an object');
    for (const key of Object.keys(fields)) {
      must(Object.hasOwn(data, key), `'${key}' is missing`);
      out[key] = fields[key].read(data[key], out, root);
    }
    return out;
  }

  const record = (fields) => ({
    write: (v, owner, root) => writeFields(fields, v, root),
    read: (data, owner, root) => readFields(fields, data, {}, root),
  });

  // Objects whose fields depend on their type.
  const byType = (types) => ({
    write: (v, owner, root) => ({ type: v.type, ...writeFields(types[v.type], v, root) }),
    read(data, owner, root) {
      must(isRecord(data) && Object.hasOwn(data, 'type') && typeof data.type === 'string' && Object.hasOwn(types, data.type), 'a known type');
      return readFields(types[data.type], data, { type: data.type }, root);
    },
  });

  // ---- the shape of a save ----

  const TIME = number(0, LONG);
  const SOON = number(0, 10); // timers
  const TICKS = number(-1, 1); // rounding can leave a tick clock a hair below 0
  const ANGLE = number(-100, 100);
  const SPEED = number(-1000, 1000);
  const HEALTH = number(Number.MIN_VALUE, LONG);
  const UPGRADE = oneOf(DS.UPGRADES.map((u) => u.id));
  const MOVE = oneOf(kings.moveIds);
  const TILES = whole(0, MOST.side - 1);
  const NAME = simple('a name', (v) => typeof v === 'string' && /^[a-z]{1,20}$/.test(v));

  const AT = { // pixels on the map
    x: simple('a place on the map', (v, { map }) => isWithin(v, 0, map.width)),
    y: simple('a place on the map', (v, { map }) => isWithin(v, 0, map.height)),
  };
  const PLACE = record(AT);

  const roomNamed = (map, name) => map.rooms.find((r) => r.name === name);
  const ROOM = simple('a room of the map', (v, { map }) => typeof v === 'string' && !!roomNamed(map, v));

  // Of a body only the room that it is kept in is saved; the rest follows from the type.
  const BODY = {
    write: ({ bounds }) => (bounds ? bounds.name : null),
    read(name, { type }, root) {
      const room = orNull(ROOM).read(name, null, root);
      return { ...sim.bodyOf(type), bounds: room && roomNamed(root.map, room) };
    },
  };

  // An enemy that a bullet has been through, by its id. One that is gone still counts: 0, then null.
  const STRUCK = {
    write: (e, owner, state) => (state.enemies.includes(e) ? e.id : 0),
    read(id, owner, { enemies }) {
      const enemy = enemies.find((e) => e.id === id);
      must(id === 0 || enemy, 'an enemy that was hit');
      return enemy || null;
    },
  };

  // What a king remembers in the middle of each move. The ring is over at once.
  const DONE = whole(0, 100);
  const PLANS = {
    charge: {},
    volley: { done: DONE },
    dash: { angle: ANGLE, left: number(0, BOSS_CFG.dash.time) },
    summon: {},
    spiral: { done: DONE, from: ANGLE, side: oneOf([-1, 1]) },
    strikes: { done: DONE, count: DONE },
    blink: {},
    slam: { from: PLACE, to: PLACE },
    wave: { done: DONE },
  };
  const PLAN = {
    write: (plan, king, root) => writeFields(PLANS[king.move], plan, root),
    read(data, king, root) {
      must(Object.hasOwn(PLANS, king.move), 'a move with a plan');
      return readFields(PLANS[king.move], data, {}, root);
    },
  };

  const ENEMY = {
    id: whole(1, LONG),
    room: orNull(ROOM),
    ...AT,
    hp: HEALTH,
    maxHp: HEALTH,
    awake: yesNo,
    angle: ANGLE,
    moving: yesNo,
    walkTime: TIME,
    hurt: SOON,
    hasKey: yesNo,
    upgrade: orNull(UPGRADE),
    summoned: yesNo,
    burn: SOON,
    frost: SOON,
    poison: SOON,
    poisonStacks: whole(0, UPGRADE_CFG.poison.maxStacks),
    burnClock: TICKS,
    poisonClock: TICKS,
    speed: number(0, 1000),
    body: BODY,
    clock: TIME,
    squeeze: SOON,
    idle: SOON,
    mark: orNull(PLACE),
    think: number(-1, 1),
    goal: orNull(record({ ...AT, stay: yesNo })), // the way there is left out: nothing looks at it again
  };
  const ENEMIES = {
    slime: ENEMY,
    skeleton: { ...ENEMY, reload: SOON, side: oneOf([-1, 1]), turn: number(-1, 10), sees: yesNo },
    bat: { ...ENEMY, away: SOON },
    boss: {
      ...ENEMY,
      king: oneOf(DS.KINGS.map((k) => k.id)),
      moves: listOf(MOVE, 1, kings.moveIds.length),
      move: MOVE,
      mode: oneOf(['walk', ...new Set(kings.moveIds.flatMap((id) => [kings.tellModeOf(id), kings.actModeOf(id)]))]),
      modeTime: TIME,
      heading: ANGLE,
      plan: orNull(PLAN),
    },
  };

  const BULLET = record({
    ...AT,
    vx: SPEED,
    vy: SPEED,
    life: number(0, CFG.bulletLife),
    damage: number(0, 1000),
    radius: number(0, UPGRADE_CFG.big.radius),
    flown: number(0, 1e5),
    crit: yesNo,
    struck: listOf(STRUCK, 0, MOST.struck),
    passed: whole(0, MOST.struck),
    bounces: whole(0, UPGRADE_CFG.bounce.walls),
  });
  const MARK = { ...AT, radius: number(0, 100), age: SOON, delay: SOON };
  const RECT = { x: TILES, y: TILES, w: whole(1, MOST.side), h: whole(1, MOST.side) };

  const MAP = {
    grid: listOf(simple('a row of tiles', (v) => typeof v === 'string' && v.length <= MOST.side), 1, MOST.side),
    rooms: listOf(record({ name: NAME, ...RECT }), 1, MOST.rooms),
    doors: listOf(record(RECT), 0, MOST.rooms),
    start: NAME,
    boss: NAME,
    stairs: { // a tile, as DS.createMap wants it
      write: (at) => at && { x: Math.floor(at.x / TILE), y: Math.floor(at.y / TILE) },
      read: record({ x: TILES, y: TILES }).read,
    },
  };

  // Fields of the state. Enemies come before the bullets that have hit them. What is not here is
  // not saved: walking distances are worked out again, and what is only seen or heard passes.
  const RUN = {
    randomFloors: yesNo,
    time: TIME,
    began: simple('a time that has been', (v, { time }) => isWithin(v, 0, time)),
    kills: whole(0, LONG),
    floor: whole(1, 1e6),
    hasKey: yesNo,
    missed: SOON,
    nextId: whole(1, LONG),
    upgrades: listOf(UPGRADE, 0, DS.UPGRADES.length),
    drawnMoves: orNull(listOf(MOVE, 1, kings.moveIds.length)),
    volleys: listOf(record({ wait: SOON }), 0, MOST.volleys),
    player: record({
      ...AT,
      angle: ANGLE,
      moving: yesNo,
      walkTime: TIME,
      hp: whole(1, 100),
      maxHp: whole(1, 100),
      hurt: SOON,
    }),
    doors: listOf(record({ ...RECT, open: yesNo, sealed: yesNo }), 0, MOST.rooms),
    stairs: orNull(PLACE),
    enemies: listOf(byType(ENEMIES), 0, MOST.enemies),
    bullets: {
      ...listOf(BULLET, 0, UPGRADE_CFG.maxBullets),
      write: (list, owner, root) => list.map((b) => BULLET.write(sim.completeBullet({ ...b }), owner, root)),
    },
    enemyBullets: listOf(record({ ...AT, vx: SPEED, vy: SPEED, life: number(0, CFG.enemyBulletLife) }), 0, MOST.bullets),
    pickups: listOf(byType({ heart: AT, key: AT, upgrade: { ...AT, id: UPGRADE } }), 0, MOST.pickups),
    hazards: listOf(byType({ strike: MARK, slam: MARK }), 0, MOST.hazards),
  };

  // ---- what the shape does not say ----

  const noneTwice = (list) => new Set(list).size === list.length;
  const inside = (r, map) => r.x + r.w <= map.cols && r.y + r.h <= map.rows;

  // DS.createMap has seen to the tiles, the rows and the one place to start from.
  function checkMap(map) {
    const { grid, rooms, doors, start, boss, stairs } = map;
    const shut = (line) => [...line].every((ch) => DS.blocksPlayer(ch) && DS.blocksBullet(ch));
    must(shut(grid[0]) && shut(grid[map.rows - 1]) && grid.every((row) => shut(row[0] + row[map.cols - 1])), 'a closed edge');
    must([...rooms, ...doors].every((r) => inside(r, map)), 'rooms and doors on the map');
    must(noneTwice(rooms.map((r) => r.name)), 'one room of each name');
    must(!!roomNamed(map, start) && DS.roomAt(map, stairs.x, stairs.y) === boss, 'stairs in the room of the king');
  }

  function checkDoors({ doors, map }) {
    const same = (d, m) => d.x === m.x && d.y === m.y && d.w === m.w && d.h === m.h;
    must(doors.length === map.doors.length && doors.every((d, i) => same(d, map.doors[i])), 'the doors of the map');
    // They open and shut together, and a sealed one is shut.
    must(doors.every((d) => d.open === doors[0].open && d.sealed === doors[0].sealed && !(d.open && d.sealed)), 'doors that agree');
  }

  // Can the player walk, or a bat fly, from where the player is to a place, once the doors are open?
  function wayFinder({ map, player }) {
    const open = { map, doors: [] };
    const fields = {};
    const tile = (at) => [Math.floor(at.x / TILE), Math.floor(at.y / TILE)];
    return (at, kind) => {
      fields[kind] = fields[kind] || sim.flood(open, ...tile(player), kind);
      const [x, y] = tile(at);
      return x < map.cols && y < map.rows && fields[kind][y * map.cols + x] >= 0;
    };
  }

  function checkEnemy(state, e, hasWay) {
    must(e.hp <= e.maxHp && e.id < state.nextId, 'an enemy that can be');
    if (e.type === 'boss') {
      const acting = e.mode === kings.actModeOf(e.move);
      must(acting || e.mode === 'walk' || e.mode === kings.tellModeOf(e.move), 'a mode of the move');
      must(acting || !e.plan, 'a plan only while it acts');
    } else {
      must(hasWay(e, e.body.kind), 'an enemy within reach');
    }
    // A king in the air may be over anything, but not come down in it.
    const at = kings.airborne(e) && e.plan ? e.plan.to : e;
    must(!sim.boxBlocked(state, at.x, at.y, e.body), 'an enemy on free ground');
  }

  function checkRun(state) {
    const { map, player, stairs, pickups, enemies } = state;
    checkDoors(state);
    must(noneTwice(state.upgrades) && noneTwice(enemies.map((e) => e.id)), 'nothing twice');
    must(player.hp <= player.maxHp, 'health');
    must(!sim.boxBlocked(state, player.x, player.y, sim.PLAYER_BODY), 'a player on free ground');
    const hasWay = wayFinder(state);
    must([map.spawn, map.stairs, ...(stairs ? [stairs] : []), ...pickups].every((at) => hasWay(at, 'player')), 'things within reach');
    for (const e of enemies) checkEnemy(state, e, hasWay);
  }

  // ---- there and back ----

  // A run as plain data, or null when the player is dead.
  function snapshot(state) {
    if (state.mode !== 'play' || !(state.player.hp > 0)) return null;
    return {
      version: VERSION,
      seed: state.random.seed(),
      map: writeFields(MAP, state.map, state),
      run: writeFields(RUN, state, state),
    };
  }

  // Saves from before the best runs know neither of these. With only one, a save is damaged.
  const withTally = (run) => (Object.hasOwn(run, 'kills') || Object.hasOwn(run, 'began') ? run : { ...run, kills: 0, began: 0 });

  // A new state from a snapshot. Throws at anything wrong with it.
  function build(data) {
    must(isRecord(data) && Object.hasOwn(data, 'version') && data.version === VERSION, 'the version');
    const { seed, map, run } = readFields({
      seed: whole(0, 4294967295),
      map: record(MAP),
      run: simple('a run', isRecord),
    }, data, {}, null);
    const state = DS.createState(DS.createMap(map.grid, map));
    checkMap(state.map);
    state.random = DS.createRng(seed);
    readFields(RUN, withTally(run), state, state);
    checkRun(state);
    return state;
  }

  // Turns a state into another. The state and player objects stay the same, as others hold them.
  function become(state, other) {
    const player = Object.assign(state.player, other.player);
    Object.assign(state, other, { player });
  }

  // Goes on from a snapshot. False, with nothing changed, if it is not a good one.
  function restore(state, data) {
    let loaded;
    try {
      loaded = build(data);
    } catch (_) {
      return false;
    }
    become(state, loaded);
    return true;
  }

  function newRun(state, seed) {
    become(state, DS.createRun({ seed }));
  }

  // ---- the store ----

  // Storage can be missing, blocked, full or hold anything.
  function attempt(fn, otherwise) {
    try {
      return fn();
    } catch (_) {
      return otherwise;
    }
  }

  const volume = (v, otherwise) => (Number.isFinite(v) ? Math.min(Math.max(Math.round(v), 0), LOUDEST) : otherwise);

  function createStore(storage) {
    let known = { text: null, info: null }; // menus ask for info() all the time
    let mine = null; // the text that was last saved or loaded here
    let unsaved = null; // volumes that the storage did not take

    function describe(text) {
      const { floor, player, upgrades } = build(JSON.parse(text));
      return { floor, hp: player.hp, maxHp: player.maxHp, upgrades: upgrades.length };
    }

    const readSave = () => attempt(() => storage.getItem(SAVE_KEY), null);

    const store = {
      // Only what can be loaded again is written: better no new save than a broken one over a good one.
      save: (state) => attempt(() => {
        const data = snapshot(state);
        if (!data) return false;
        const text = JSON.stringify(data);
        build(data);
        storage.setItem(SAVE_KEY, text);
        mine = text;
        return true;
      }, false),

      load(state) {
        const text = readSave();
        if (!restore(state, attempt(() => JSON.parse(text), null))) return false;
        mine = text;
        return true;
      },

      // Is the save still the one that was last saved or loaded here? Tabs share it.
      holdsMine: () => mine !== null && readSave() === mine,

      info() {
        const text = readSave();
        if (typeof text !== 'string') return null;
        if (text !== known.text) known = { text, info: attempt(() => describe(text), null) };
        return known.info && { ...known.info };
      },

      clear() {
        attempt(() => storage.removeItem(SAVE_KEY));
        // Whatever the storage does, a dead player keeps no save.
        if (readSave() !== null) attempt(() => storage.setItem(SAVE_KEY, ''));
      },

      settings() {
        const kept = unsaved || attempt(() => JSON.parse(storage.getItem(SETTINGS_KEY)), null) || {};
        return { music: volume(kept.music, DEFAULTS.music), effects: volume(kept.effects, DEFAULTS.effects) };
      },

      // What is no volume leaves the old one.
      saveSettings(wanted) {
        const { music, effects } = wanted || {};
        const old = store.settings();
        const now = { music: volume(music, old.music), effects: volume(effects, old.effects) };
        unsaved = attempt(() => {
          storage.setItem(SETTINGS_KEY, JSON.stringify(now));
          return null;
        }, now);
      },
    };
    return store;
  }

  DS.snapshot = snapshot;
  DS.restore = restore;
  DS.newRun = newRun;
  DS.createStore = createStore;
})(window.DS);
