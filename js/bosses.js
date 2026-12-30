// The kings: who they are, how they walk, and the moves they fight with. Pure logic.
window.DS = window.DS || {};

(function (DS) {
  'use strict';

  const { CFG } = DS;
  const {
    boxBlocked, boxClear, lineClear, addEffect, hear, fieldFor, walk, walkTo, stand, shoot,
  } = DS.sim;

  const DEG = Math.PI / 180;

  // Distances in px, times in seconds. The part under a move's name belongs to that move:
  // tell is how long it is announced.
  const BOSS_CFG = {
    walk: 1.6,
    angryWalk: 1, // at half health or less
    angryTell: 0.8, // share of a tell's time
    hold: 12, // walks no closer to the player than this
    muzzle: 8,
    think: 0.25, // between looks for a better way
    fanStep: 15 * DEG, // between the bullets of a fan
    circle: { step: 30, slack: 20, turn: 14, think: 0.5 }, // for kings that keep their distance
    charge: { tell: 0.6, time: 0.7, speed: 190 },
    ring: { tell: 0.5, bullets: 12, angryBullets: 18 },
    volley: { tell: 0.5, fans: 2, every: 0.7, bullets: 5 },
    dash: { tell: 0.3, time: 0.3, speed: 220, bullets: 1, look: 120 },
    summon: { tell: 0.8, time: 0.4, count: 2, angryCount: 3, most: 3, near: 30, far: 70, clear: 40 },
    spiral: { tell: 0.5, time: 2, every: 0.14, turn: 25 * DEG, speed: 100 },
    strikes: { tell: 0.4, count: 4, angryCount: 6, every: 0.25, radius: 20, delay: 0.6 },
    blink: { tell: 0.4, near: 60, far: 90, wait: 0.35, bullets: 12 },
    slam: { tell: 0.5, leap: 0.8, radius: 34, bullets: 8 },
    wave: { tell: 0.6, lines: 2, every: 0.8, bullets: 9, missing: 3, spacing: 14, speed: 90 },
    life: { bolt: 0.25, shock: 0.3, smoke: 0.4, rise: 0.5 }, // of the effects
  };

  // One per floor, the last for every floor after. moves are used in turn; a king with
  // `draws` gets that many of its moves at random. keep: distance it likes to the player.
  // rest: share of the usual walk between its moves.
  const KINGS = [
    { id: 'skeleton', name: 'SKELETON KING', moves: ['charge', 'ring'] },
    { id: 'archer', name: 'BONE ARCHER', moves: ['volley', 'dash'], keep: 85, rest: 1.5 },
    { id: 'caller', name: 'GRAVE CALLER', moves: ['summon', 'spiral'], keep: 80, rest: 1.5 },
    { id: 'storm', name: 'STORM KING', moves: ['strikes', 'blink'] },
    { id: 'inferno', name: 'INFERNO KING', moves: ['slam', 'wave'] },
    {
      id: 'emperor',
      name: 'BONE EMPEROR',
      moves: ['charge', 'ring', 'volley', 'dash', 'summon', 'spiral', 'strikes', 'blink', 'slam', 'wave'],
      draws: 4,
      rest: 0.7,
    },
  ];

  const EPSILON = 1e-6;
  const BODY = CFG.enemies.boss;

  const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const angleTo = (a, b) => Math.atan2(b.y - a.y, b.x - a.x);
  const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);
  const pick = (state, list) => list[Math.floor(state.random() * list.length)];
  const nearest = (list, to) => list.reduce((best, n) => (best && distance(best, to) <= distance(n, to) ? best : n), null);

  const isAngry = (e) => e.hp <= e.maxHp / 2;
  const kingOf = (e) => KINGS.find((k) => k.id === e.king);
  const kingFor = (state) => KINGS[Math.min(state.floor, KINGS.length) - 1].id;
  const playerInRoom = (state, e) => !e.body.bounds
    || DS.roomAt(state.map, state.player.x, state.player.y) === e.body.bounds.name;

  // ---- places ----

  // Points from near to far px around a centre where a body fits, on a grid of the given step.
  function spotsAround(state, centre, near, far, body, step) {
    const out = [];
    const n = Math.floor(far / step);
    for (let j = -n; j <= n; j++) {
      for (let i = -n; i <= n; i++) {
        const d = Math.hypot(i, j) * step;
        if (d < near || d > far) continue;
        const at = { x: centre.x + i * step, y: centre.y + j * step };
        if (!boxBlocked(state, at.x, at.y, body)) out.push(at);
      }
    }
    return out;
  }

  // The boss is wider than a tile, so its ways run over tile corners: at such a node
  // its box covers the four tiles around it.
  const nodeAt = (x, y) => ({ x: x * DS.TILE, y: y * DS.TILE });

  // Every node of a room where the boss fits.
  function roomSpots(state, room, body) {
    const out = [];
    for (let y = room.y + 1; y < room.y + room.h; y++) {
      for (let x = room.x + 1; x < room.x + room.w; x++) {
        const at = nodeAt(x, y);
        if (!boxBlocked(state, at.x, at.y, body)) out.push(at);
      }
    }
    return out;
  }

  // Nodes of the room that the boss can walk to, nearest first, linked back by `from`.
  function bossNodes(state, start, body) {
    const { bounds } = body;
    const fits = (x, y) => !boxBlocked(state, x * DS.TILE, y * DS.TILE, body);
    let first = null;
    for (let y = bounds.y + 1; y < bounds.y + bounds.h; y++) {
      for (let x = bounds.x + 1; x < bounds.x + bounds.w; x++) {
        const at = { tx: x, ty: y, ...nodeAt(x, y), from: null };
        if (first && distance(at, start) >= distance(first, start)) continue;
        if (fits(x, y) && boxClear(state, start, at, body)) first = at;
      }
    }
    if (!first) return [];
    const nodes = [first];
    const seen = new Set([`${first.tx},${first.ty}`]);
    for (let i = 0; i < nodes.length; i++) {
      const { tx, ty } = nodes[i];
      for (const [x, y] of [[tx + 1, ty], [tx - 1, ty], [tx, ty + 1], [tx, ty - 1]]) {
        if (seen.has(`${x},${y}`) || !fits(x, y)) continue;
        seen.add(`${x},${y}`);
        nodes.push({ tx: x, ty: y, ...nodeAt(x, y), from: nodes[i] });
      }
    }
    return nodes;
  }

  // Middle of a room, moved to where the boss fits.
  function bossSpot(state, room) {
    const middle = { x: (room.x + room.w / 2) * DS.TILE, y: (room.y + room.h / 2) * DS.TILE };
    const body = { half: BODY.half, kind: 'player', bounds: room };
    if (!boxBlocked(state, middle.x, middle.y, body)) return middle;
    return nearest(roomSpots(state, room, body), middle) || middle;
  }

  // The point of its room closest to the player.
  function bossTarget(state, e) {
    const p = state.player;
    const b = e.body.bounds;
    if (!b) return { x: p.x, y: p.y };
    const h = e.body.half;
    return {
      x: clamp(p.x, b.x * DS.TILE + h, (b.x + b.w) * DS.TILE - h),
      y: clamp(p.y, b.y * DS.TILE + h, (b.y + b.h) * DS.TILE - h),
    };
  }

  // Where a leap at the player can end: on them, or as near as it fits. Null if nowhere.
  function landingSpot(state, e) {
    const on = bossTarget(state, e);
    if (!boxBlocked(state, on.x, on.y, e.body)) return on;
    const { player } = state;
    return nearest(spotsAround(state, player, 0, 40, e.body, 4), player)
      || (e.body.bounds && nearest(roomSpots(state, e.body.bounds, e.body), player));
  }

  // ---- walking ----

  // The boss's centre and points around the circle that bullets hit.
  const OUTLINE = [[0, 0]];
  for (let i = 0; i < 16; i++) {
    const a = (i * Math.PI) / 8;
    OUTLINE.push([Math.cos(a) * BODY.radius, Math.sin(a) * BODY.radius]);
  }

  // Can the player see any part of a boss standing here?
  function exposed(state, at) {
    return OUTLINE.some(([dx, dy]) => lineClear(state, state.player, { x: at.x + dx, y: at.y + dy }));
  }

  // Where to walk to get at the player.
  function bossGoal(state, e) {
    let target = bossTarget(state, e);
    if (!e.body.bounds) return target;
    let nodes = null;
    const inside = playerInRoom(state, e);
    if (!inside) {
      // Not on show for the corridor: wait out of sight for the player to come in.
      if (!exposed(state, e)) return { x: e.x, y: e.y };
      nodes = bossNodes(state, e, e.body);
      target = nearest(nodes.filter((n) => !exposed(state, n)), e) || target;
    }
    if (boxClear(state, e, target, e.body)) return target;
    nodes = nodes || bossNodes(state, e, e.body);
    let node = nearest(nodes, target);
    if (node && inside && distance(node, state.player) > BODY.radius + CFG.playerHalf) {
      // The player is in a corner too tight for it: stand where its bullets can reach them.
      node = nearest(nodes.filter((n) => lineClear(state, n, state.player)), target) || node;
    }
    // Back along the way to the furthest node that it can go straight to.
    while (node && node.from && !boxClear(state, e, node, e.body)) node = node.from;
    return node || target;
  }

  // Where to walk to circle the player at a distance: of the steps around it, the one that
  // comes closest to that distance in plain sight. Turning back counts against a step, or
  // it would dither between two that are equally good: a U-turn must gain twice `turn` px.
  function circleGoal(state, e, keep) {
    const p = state.player;
    const { step, slack, turn, think } = BOSS_CFG.circle;
    if (distance(e, p) > keep + slack || !lineClear(state, e, p)) return approach(state, e);
    let best = null;
    let least = Infinity;
    for (let i = 0; i < 16; i++) {
      const angle = (i * Math.PI) / 8;
      const at = { x: e.x + Math.cos(angle) * step, y: e.y + Math.sin(angle) * step, angle };
      const cost = Math.abs(distance(at, p) - keep) + turn * (1 - Math.cos(angle - e.heading));
      if (cost >= least || !boxClear(state, e, at, e.body) || !lineClear(state, at, p)) continue;
      best = at;
      least = cost;
    }
    if (!best) return approach(state, e);
    e.heading = best.angle;
    e.think = think; // changes its mind less often than one that is after the player
    return best;
  }

  function approach(state, e) {
    const goal = bossGoal(state, e);
    e.heading = angleTo(e, goal);
    return goal;
  }

  // At the player, unless they are outside where a charge cannot reach them: then it dashes
  // for cover instead of offering itself in front of the doorway.
  function chargeTarget(state, e) {
    const target = bossTarget(state, e);
    if (playerInRoom(state, e) || distance(target, state.player) <= BODY.radius + CFG.playerHalf) return target;
    const cover = bossGoal(state, e);
    return distance(e, cover) < 1 ? target : cover;
  }

  // ---- bullets ----

  // An even ring; one of its bullets always comes straight at the player.
  function fireRing(state, e, count) {
    const aim = angleTo(e, state.player);
    for (let i = 0; i < count; i++) shoot(state, e.x, e.y, aim + (i * 2 * Math.PI) / count, BOSS_CFG.muzzle);
  }

  function fireFan(state, e, count) {
    const aim = angleTo(e, state.player);
    for (let i = 0; i < count; i++) {
      shoot(state, e.x, e.y, aim + (i - (count - 1) / 2) * BOSS_CFG.fanStep, BOSS_CFG.muzzle);
    }
  }

  // Bullets side by side on their way to the player, with a gap to slip through.
  function fireLine(state, e) {
    const { bullets, missing, spacing, speed } = BOSS_CFG.wave;
    const aim = angleTo(e, state.player);
    const gap = Math.floor(state.random() * (bullets - missing + 1));
    for (let i = 0; i < bullets; i++) {
      if (i >= gap && i < gap + missing) continue;
      const side = (i - (bullets - 1) / 2) * spacing;
      const at = { x: e.x - Math.sin(aim) * side, y: e.y + Math.cos(aim) * side };
      const front = { x: at.x + Math.cos(aim) * BOSS_CFG.muzzle, y: at.y + Math.sin(aim) * BOSS_CFG.muzzle };
      // Beside a wall the line is shorter: nothing starts in it or beyond it.
      if (lineClear(state, e, front)) shoot(state, at.x, at.y, aim, BOSS_CFG.muzzle, speed);
    }
  }

  // ---- moves ----

  const facePlayer = (state, e) => { e.angle = angleTo(e, state.player); };

  // Does something `count` times, `every` seconds apart from the start of the act on. Counts by
  // the clock, so a long step catches up. True once all are done.
  function repeat(e, count, every, action) {
    const due = Math.min(count, Math.floor(e.modeTime / every + EPSILON) + 1);
    for (; e.plan.done < due; e.plan.done++) action(e.plan.done);
    return e.plan.done >= count;
  }

  const over = (e, seconds) => e.modeTime >= seconds - EPSILON;
  const summonedBy = (state) => state.enemies.filter((e) => e.summoned && e.hp > 0);

  // How far the boss could dash that way, up to a limit.
  function roomTowards(state, e, angle, limit) {
    let free = 0;
    while (free < limit
      && !boxBlocked(state, e.x + Math.cos(angle) * (free + 4), e.y + Math.sin(angle) * (free + 4), e.body)) free += 4;
    return free;
  }

  // The two ways to dash past the player, the one with more room first.
  function dashSides(state, e) {
    const aim = angleTo(e, state.player);
    return [aim + Math.PI / 2, aim - Math.PI / 2]
      .map((angle) => ({ angle, room: roomTowards(state, e, angle, BOSS_CFG.dash.look) }))
      .sort((a, b) => b.room - a.room);
  }

  // Raises one enemy at a free spot near the boss. False if there is none.
  function raise(state, e) {
    const { near, far, clear } = BOSS_CFG.summon;
    const type = pick(state, ['skeleton', 'bat']);
    // On the floor, for bats too, where the player can get at them, and in this room.
    const body = { half: CFG.enemies[type].half, kind: 'player', bounds: e.body.bounds };
    const field = fieldFor(state, 'player');
    const spots = spotsAround(state, e, near, far, body, 8).filter((at) => distance(at, state.player) >= clear
      && field[Math.floor(at.y / DS.TILE) * state.map.cols + Math.floor(at.x / DS.TILE)] >= 0);
    if (spots.length === 0) return false;
    const alone = spots.filter((at) => state.enemies.every((o) => distance(o, at) >= 16));
    const at = pick(state, alone.length > 0 ? alone : spots);
    const minion = DS.spawnEnemy(state, type, at.x, at.y, { awake: true, summoned: true });
    minion.angle = angleTo(minion, state.player);
    hear(state, 'summon');
    addEffect(state, 'rise', at.x, at.y, 0, BOSS_CFG.life.rise);
    return true;
  }

  // Moves a leaping boss along its way, over whatever is in it. True once it is down.
  function glide(e) {
    const { leap } = BOSS_CFG.slam;
    const { from, to } = e.plan;
    const share = over(e, leap) ? 1 : e.modeTime / leap;
    e.x = from.x + (to.x - from.x) * share;
    e.y = from.y + (to.y - from.y) * share;
    return share === 1;
  }

  // Every move is announced for its tell and then acts:
  //   ready(state, e)       optional; false passes the turn to the next move
  //   aim(state, e, dt, last)  optional; replaces facing the player during the tell
  //   start(state, e)       returns what the act must remember, e.plan; null ends it at once
  //   update(state, e, dt)  one step of the act, the first with dt 0; true when it is over
  //   tellMode, actMode     optional names of its modes
  //   steady                its tell stays as long when the boss is angry
  const MOVES = {
    charge: {
      tellMode: 'windup',
      actMode: 'charge',
      steady: true,
      aim(state, e, dt, last) {
        e.think -= dt;
        // Looking for cover is slow, so with the player outside it is done now and then.
        if (!last && e.think > 0 && !playerInRoom(state, e)) return;
        e.think = BOSS_CFG.think;
        e.angle = angleTo(e, chargeTarget(state, e));
      },
      start: () => ({}), // along e.angle, which stays fixed from now on
      update(state, e, dt) {
        const { time, speed } = BOSS_CFG.charge;
        const cos = Math.cos(e.angle);
        const sin = Math.sin(e.angle);
        const blocked = walk(state, e, cos * speed, sin * speed, dt);
        // Grazing a wall does not stop it, running into one does.
        const crashed = (blocked.x && Math.abs(cos) > 0.5) || (blocked.y && Math.abs(sin) > 0.5);
        return crashed || over(e, time);
      },
    },

    ring: {
      tellMode: 'cast',
      steady: true,
      start(state, e) {
        fireRing(state, e, isAngry(e) ? BOSS_CFG.ring.angryBullets : BOSS_CFG.ring.bullets);
        return null;
      },
    },

    volley: {
      start: () => ({ done: 0 }),
      update(state, e) {
        const { fans, every, bullets } = BOSS_CFG.volley;
        stand(e);
        facePlayer(state, e);
        return repeat(e, fans, every, () => fireFan(state, e, bullets));
      },
    },

    dash: {
      // Not where it would lose sight of the player, or one in an alcove was never shot at.
      ready(state, e) {
        const { time, speed } = BOSS_CFG.dash;
        const { angle, room } = dashSides(state, e)[0];
        const way = Math.min(room, time * speed);
        return lineClear(state, { x: e.x + Math.cos(angle) * way, y: e.y + Math.sin(angle) * way }, state.player);
      },
      start(state, e) {
        const [a, b] = dashSides(state, e);
        const even = a.room === b.room && state.random() < 0.5;
        return { angle: even ? b.angle : a.angle, left: BOSS_CFG.dash.time };
      },
      update(state, e, dt) {
        const { speed, bullets } = BOSS_CFG.dash;
        const t = Math.min(dt, e.plan.left); // just as far with long steps
        e.plan.left -= t;
        walk(state, e, Math.cos(e.plan.angle) * speed, Math.sin(e.plan.angle) * speed, t);
        facePlayer(state, e);
        if (e.plan.left > EPSILON) return false;
        fireFan(state, e, bullets);
        return true;
      },
    },

    summon: {
      ready: (state) => summonedBy(state).length < BOSS_CFG.summon.most,
      start(state, e) {
        const { count, angryCount, most } = BOSS_CFG.summon;
        const wanted = Math.min(isAngry(e) ? angryCount : count, most - summonedBy(state).length);
        let raised = 0;
        while (raised < wanted && raise(state, e)) raised++;
        return raised > 0 ? {} : null;
      },
      update(state, e) {
        stand(e);
        return over(e, BOSS_CFG.summon.time);
      },
    },

    spiral: {
      // Starts at the player, or a spot between its arms would be safe.
      start: (state, e) => ({ done: 0, from: angleTo(e, state.player), side: state.random() < 0.5 ? -1 : 1 }),
      update(state, e) {
        const { time, every, turn, speed } = BOSS_CFG.spiral;
        const arms = isAngry(e) ? 2 : 1;
        stand(e);
        facePlayer(state, e);
        return repeat(e, Math.round(time / every) + 1, every, (i) => {
          const angle = e.plan.from + e.plan.side * i * turn;
          for (let arm = 0; arm < arms; arm++) shoot(state, e.x, e.y, angle + arm * Math.PI, BOSS_CFG.muzzle, speed);
        });
      },
    },

    strikes: {
      start: (state, e) => ({ done: 0, count: isAngry(e) ? BOSS_CFG.strikes.angryCount : BOSS_CFG.strikes.count }),
      update(state, e) {
        const { every, radius, delay } = BOSS_CFG.strikes;
        const { x, y } = state.player;
        stand(e);
        facePlayer(state, e);
        return repeat(e, e.plan.count, every, () => state.hazards.push({ type: 'strike', x, y, radius, age: 0, delay }));
      },
    },

    blink: {
      start(state, e) {
        const { near, far } = BOSS_CFG.blink;
        const spots = spotsAround(state, state.player, near, far, e.body, 8);
        if (spots.length === 0) return null;
        const seen = spots.filter((at) => lineClear(state, at, state.player));
        const at = pick(state, seen.length > 0 ? seen : spots);
        hear(state, 'blink');
        addEffect(state, 'smoke', e.x, e.y, 0, BOSS_CFG.life.smoke);
        addEffect(state, 'smoke', at.x, at.y, 0, BOSS_CFG.life.smoke);
        e.x = at.x;
        e.y = at.y;
        return {};
      },
      update(state, e) {
        const { wait, bullets } = BOSS_CFG.blink;
        stand(e);
        facePlayer(state, e);
        if (!over(e, wait)) return false;
        fireRing(state, e, bullets);
        return true;
      },
    },

    slam: {
      start(state, e) {
        const to = landingSpot(state, e);
        if (!to) return null;
        const { radius, leap } = BOSS_CFG.slam;
        state.hazards.push({ type: 'slam', x: to.x, y: to.y, radius, age: e.modeTime, delay: leap });
        return { from: { x: e.x, y: e.y }, to: { x: to.x, y: to.y } };
      },
      update(state, e) {
        stand(e);
        facePlayer(state, e);
        if (!glide(e)) return false;
        fireRing(state, e, BOSS_CFG.slam.bullets);
        return true;
      },
    },

    wave: {
      start: () => ({ done: 0 }),
      update(state, e) {
        const { lines, every } = BOSS_CFG.wave;
        stand(e);
        facePlayer(state, e);
        return repeat(e, lines, every, () => fireLine(state, e));
      },
    },
  };

  // Over everyone's heads: nothing touches it and it touches nothing.
  const airborne = (e) => e.type === 'boss' && e.mode === 'act' && e.move === 'slam' && !over(e, BOSS_CFG.slam.leap);

  // With the player dead a leap still comes down, or the boss would hang in the air.
  function settle(e, dt) {
    if (!airborne(e) || !e.plan) return;
    e.modeTime += dt;
    glide(e);
  }

  // ---- turn by turn ----

  // Modes with a name of their own belong to one move.
  const MOVE_OF_MODE = {};
  for (const id of Object.keys(MOVES)) {
    for (const mode of [MOVES[id].tellMode, MOVES[id].actMode]) if (mode) MOVE_OF_MODE[mode] = id;
  }
  const tellModeOf = (id) => MOVES[id].tellMode || 'tell';
  const actModeOf = (id) => MOVES[id].actMode || 'act';

  function setMode(e, mode) {
    e.mode = mode;
    e.modeTime = 0;
    e.think = 0;
    e.plan = null;
  }

  // From the tell or act of one move to the walk before the next.
  const moveAfter = (e) => e.moves[(e.moves.indexOf(e.move) + 1) % e.moves.length];

  function rest(e) {
    e.move = moveAfter(e);
    setMode(e, 'walk');
  }

  function stroll(state, e, dt) {
    const inside = playerInRoom(state, e);
    e.think -= dt;
    if (e.think <= 0 || !e.goal) {
      e.think = BOSS_CFG.think;
      const { keep } = kingOf(e);
      e.goal = keep && inside ? circleGoal(state, e, keep) : bossGoal(state, e);
    }
    if (distance(e, state.player) <= BOSS_CFG.hold) stand(e);
    else walkTo(state, e, e.goal, e.speed, dt);
    const { rest: share = 1 } = kingOf(e);
    if (!over(e, share * (isAngry(e) ? BOSS_CFG.angryWalk : BOSS_CFG.walk))) return;
    if (!inside) {
      // Nothing but a charge at a player outside, and that not at a wall.
      if (!e.moves.includes('charge') || !exposed(state, e)) return;
      e.move = 'charge';
    }
    for (let i = 0; i < e.moves.length && MOVES[e.move].ready && !MOVES[e.move].ready(state, e); i++) e.move = moveAfter(e);
    setMode(e, tellModeOf(e.move));
    hear(state, 'tell');
  }

  function tell(state, e, dt) {
    const move = MOVES[e.move];
    stand(e);
    if (e.move !== 'charge' && !playerInRoom(state, e)) { // they slipped out before the doors shut
      setMode(e, 'walk');
      return;
    }
    const last = over(e, BOSS_CFG[e.move].tell * (isAngry(e) && !move.steady ? BOSS_CFG.angryTell : 1));
    if (move.aim) move.aim(state, e, dt, last);
    else facePlayer(state, e);
    if (!last) return;
    setMode(e, actModeOf(e.move));
    act(state, e, 0);
  }

  function act(state, e, dt) {
    const move = MOVES[e.move];
    if (e.move !== 'charge' && !airborne(e) && !playerInRoom(state, e)) { // as in tell
      rest(e);
      return;
    }
    if (!e.plan) e.plan = move.start(state, e);
    if (!e.plan || move.update(state, e, dt)) rest(e);
  }

  function updateBoss(state, e, dt) {
    e.modeTime += dt;
    e.move = MOVE_OF_MODE[e.mode] || e.move;
    if (e.mode === 'walk') stroll(state, e, dt);
    else if (e.mode === tellModeOf(e.move)) tell(state, e, dt);
    else act(state, e, dt);
  }

  // ---- beginning and end ----

  // Some of a king's moves at random, never the same set as the time before.
  function drawMoves(state, king) {
    const setOf = (moves) => moves.slice().sort().join();
    let moves;
    do {
      const left = king.moves.slice();
      moves = Array.from({ length: king.draws }, () => left.splice(Math.floor(state.random() * left.length), 1)[0]);
    } while (state.drawnMoves && setOf(moves) === setOf(state.drawnMoves));
    state.drawnMoves = moves;
    return moves;
  }

  // Makes a king of a new boss. What it was given already stays.
  function crown(state, e) {
    e.king = e.king || KINGS[0].id;
    const king = kingOf(e);
    if (!king) throw new Error(`Unknown king '${e.king}'`);
    e.moves = (e.moves || (king.draws ? drawMoves(state, king) : king.moves)).slice();
    e.mode = e.mode || 'walk';
    e.move = MOVE_OF_MODE[e.mode] || e.move || e.moves[0];
    e.modeTime = e.modeTime || 0;
    e.plan = null; // private, like heading
    e.heading = e.angle;
    // Kept inside the room it stands in, whatever room it is said to belong to.
    const here = DS.roomAt(state.map, e.x, e.y);
    e.body.bounds = state.map.rooms.find((r) => r.name === here) || null;
  }

  // Everything that ends with the boss: its summons, bullets, marks and the lock on the doors.
  function bossFell(state) {
    for (const e of summonedBy(state)) {
      e.hp = 0; // whoever still holds it in a list sees that it is gone
      addEffect(state, 'poof', e.x, e.y, 0, CFG.poofLife);
    }
    state.enemies = state.enemies.filter((e) => e.hp > 0);
    state.enemyBullets = [];
    state.hazards = [];
    DS.unseal(state);
    const at = state.map.stairs;
    if (at && !state.stairs) state.stairs = { x: at.x, y: at.y };
  }

  // Is this the boss behind its doors, with the player outside? No shot gets through to it
  // then: it cannot fight back, and has to be fought in its room.
  function shielded(state, e) {
    return e.type === 'boss' && state.doors.length > 0 && e.body.bounds !== null
      && e.body.bounds.name === state.map.boss
      // An open door means the room has not sealed yet: no sniping from the doorway either.
      && (!playerInRoom(state, e) || (state.mode === 'play' && state.doors.some((d) => d.open)));
  }

  // ---- hazards ----

  // Marks on the ground that hurt whoever stands there when their time comes.
  function updateHazards(state, dt) {
    for (const h of state.hazards) h.age += dt;
    const landed = state.hazards.filter((h) => h.age >= h.delay - EPSILON);
    // Taken off the list first: a hit may end the fight, which clears it.
    if (landed.length > 0) state.hazards = state.hazards.filter((h) => !landed.includes(h));
    for (const h of landed) {
      hear(state, h.type);
      if (h.type === 'slam') addEffect(state, 'shock', h.x, h.y, 0, BOSS_CFG.life.shock, { radius: h.radius });
      else addEffect(state, 'bolt', h.x, h.y, 0, BOSS_CFG.life.bolt);
      if (distance(h, state.player) <= h.radius + CFG.playerHalf) DS.damagePlayer(state, 1);
    }
  }

  DS.BOSS_CFG = BOSS_CFG;
  DS.KINGS = KINGS;
  DS.kingFor = kingFor;
  DS.updateHazards = updateHazards;
  // Shared with game.js, enemies.js, run.js and save.js only.
  DS.boss = { crown, update: updateBoss, fell: bossFell, spot: bossSpot, airborne, settle, shielded, tellModeOf, actModeOf, moveIds: Object.keys(MOVES) };
})(window.DS);
