// Enemies: finding a way, moving, attacking, being hurt. Pure logic. The boss is in bosses.js.
window.DS = window.DS || {};

(function (DS) {
  'use strict';

  const { CFG, UPGRADE_CFG } = DS;
  const { tileSolid, moveBox, boxClear, lineClear, addEffect, hear, countDown } = DS.sim;

  const THINK_TIME = 0.12; // seconds between looks for a better way
  const LOOK_AHEAD = 7; // tiles of the way ahead that a corner may be cut over
  const DIRECT_RANGE = 240; // px; further off, enemies follow the corridors
  const PUSH_SPEED = 70; // px/s; more than a lunging slime, so crowds spread out
  const JAM = { move: 6, after: 0.5, squeeze: 0.6 }; // px that count as getting on, and seconds
  const PUSH_SPACING = 0.85; // of the two hit radii

  const SLIME = { period: 1, crouch: 0.4, crawl: 0.15, hold: 8 };
  const SKELETON = { range: 70, slack: 15, orbit: 100, sight: 170, strafe: 0.5, reload: 1.6, first: 0.6, peek: 0.3 };
  const BAT = { swing: 0.9, beat: 6, strike: 9, away: 0.5, hover: 3 };

  const DEAD_BELOW = 1e-6; // health is fractional: what rounding leaves over is not life

  const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const angleTo = (a, b) => Math.atan2(b.y - a.y, b.x - a.x);
  const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);

  // ---- finding a way ----

  const STEP_X = [1, -1, 0, 0];
  const STEP_Y = [0, 0, 1, -1];

  // Steps from the player's tile to every tile, -1 where there is no way.
  function flood(state, tx, ty, kind) {
    const { cols, rows } = state.map;
    const field = new Int16Array(cols * rows).fill(-1);
    if (tx < 0 || ty < 0 || tx >= cols || ty >= rows || tileSolid(state, tx, ty, kind)) return field;
    const queue = [ty * cols + tx];
    field[queue[0]] = 0;
    for (let i = 0; i < queue.length; i++) {
      const x = queue[i] % cols;
      const y = (queue[i] - x) / cols;
      for (let d = 0; d < 4; d++) { // no arrays made per tile: this runs over the whole map
        const nx = x + STEP_X[d];
        const ny = y + STEP_Y[d];
        if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
        const next = ny * cols + nx;
        if (field[next] !== -1 || tileSolid(state, nx, ny, kind)) continue;
        field[next] = field[queue[i]] + 1;
        queue.push(next);
      }
    }
    return field;
  }

  // The flood for a kind, redone only when the map, the player's tile or a door has changed.
  function fieldFor(state, kind) {
    const tx = Math.floor(state.player.x / DS.TILE);
    const ty = Math.floor(state.player.y / DS.TILE);
    let key = `${tx},${ty}`;
    for (const d of state.doors) if (!d.open) key += `|${d.x},${d.y},${d.w},${d.h}`;
    const { fields, map } = state;
    if (!fields || fields.map !== map || fields.key !== key) state.fields = { map, key };
    if (!state.fields[kind]) state.fields[kind] = flood(state, tx, ty, kind);
    return state.fields[kind];
  }

  function hasWay(state, e) {
    const field = fieldFor(state, e.body.kind);
    return field[Math.floor(e.y / DS.TILE) * state.map.cols + Math.floor(e.x / DS.TILE)] >= 0;
  }

  // Furthest point along the shortest way that the enemy can go straight to, or null.
  function wayPoint(state, e) {
    const { cols } = state.map;
    const field = fieldFor(state, e.body.kind);
    let tx = Math.floor(e.x / DS.TILE);
    let ty = Math.floor(e.y / DS.TILE);
    let steps = field[ty * cols + tx];
    if (!(steps > 0)) return null;
    let best = null;
    for (let i = 0; i < LOOK_AHEAD && steps > 0; i++) {
      const next = [[1, 0], [-1, 0], [0, 1], [0, -1]]
        .find(([dx, dy]) => field[(ty + dy) * cols + tx + dx] === steps - 1);
      tx += next[0];
      ty += next[1];
      steps--;
      const at = { x: (tx + 0.5) * DS.TILE, y: (ty + 0.5) * DS.TILE };
      // The first tile always counts: sliding along the corner gets there.
      if (best && !boxClear(state, e, at, e.body)) break;
      best = at;
    }
    return best;
  }

  // Where to walk now to get to the player. Looked up a few times a second. With no way to
  // them, as when they are sealed in with the boss, it is where the enemy stands: {stay: true}.
  function chaseGoal(state, e, dt) {
    e.think -= dt;
    if (e.think <= 0 || (e.goal && !e.goal.stay && distance(e, e.goal) < 2)) {
      e.think = THINK_TIME;
      const direct = distance(e, state.player) < DIRECT_RANGE && boxClear(state, e, state.player, e.body);
      e.goal = direct ? null : wayPoint(state, e);
      if (!direct && !e.goal && !hasWay(state, e)) e.goal = { x: e.x, y: e.y, stay: true };
    }
    return e.goal || state.player;
  }

  // ---- moving ----

  // Frost slows every step, lunge and charge, but not the clocks that time the attacks.
  function paceOf(e) {
    if (!(e.frost > 0)) return 1;
    return e.type === 'boss' ? UPGRADE_CFG.frost.bossPace : UPGRADE_CFG.frost.pace;
  }

  // Moves by a velocity and keeps the walking fields up to date.
  function walk(state, e, wantX, wantY, dt) {
    const { x, y } = e;
    const pace = paceOf(e);
    const vx = wantX * pace;
    const vy = wantY * pace;
    const blocked = moveBox(state, e, vx * dt, vy * dt, e.body);
    // Pushing against a wall is not walking.
    const moved = Math.hypot(e.x - x, e.y - y);
    if (dt > 0) e.moving = moved > Math.hypot(vx, vy) * dt * 0.2;
    e.walkTime = e.moving ? e.walkTime + dt : 0;
    return blocked;
  }

  function walkTo(state, e, goal, speed, dt) {
    const d = distance(e, goal);
    if (d < 0.5) {
      stand(e);
      return;
    }
    e.angle = angleTo(e, goal);
    const v = dt > 0 ? Math.min(speed, d / dt) : speed; // no overshoot
    walk(state, e, Math.cos(e.angle) * v, Math.sin(e.angle) * v, dt);
  }

  function stand(e) {
    e.moving = false;
    e.walkTime = 0;
  }

  // Pushes awake enemies that overlap apart. Sleepers and the boss stay where they are,
  // and neither a boss in the air nor someone squeezing through a gap is in the way.
  function separate(state, dt) {
    const all = state.enemies.filter((e) => !DS.boss.airborne(e) && !(e.squeeze > 0));
    const loose = (e) => e.awake && e.type !== 'boss';
    for (let i = 0; i < all.length; i++) {
      for (let j = i + 1; j < all.length; j++) {
        const a = all[i];
        const b = all[j];
        const spacing = (CFG.enemies[a.type].radius + CFG.enemies[b.type].radius) * PUSH_SPACING;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        if (Math.abs(dx) >= spacing || Math.abs(dy) >= spacing) continue;
        const d = Math.hypot(dx, dy);
        if (d >= spacing || !(loose(a) || loose(b))) continue;
        // Two on the very same spot need some direction, different for each pair.
        const angle = d > 0.01 ? Math.atan2(dy, dx) : a.id * 2.4 + b.id;
        const push = Math.min((spacing - d) / 2, PUSH_SPEED * dt);
        const px = Math.cos(angle) * push;
        const py = Math.sin(angle) * push;
        if (loose(a)) moveBox(state, a, -px, -py, a.body);
        if (loose(b)) moveBox(state, b, px, py, b.body);
      }
    }
  }

  function shoot(state, x, y, angle, muzzle, speed = CFG.enemyBulletSpeed) {
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    hear(state, 'enemyShoot');
    state.enemyBullets.push({
      x: x + cos * muzzle,
      y: y + sin * muzzle,
      vx: cos * speed,
      vy: sin * speed,
      life: CFG.enemyBulletLife,
    });
  }

  // ---- ordinary enemies ----

  // Gathers itself, then lunges. Over a whole period it covers exactly its stated speed.
  function updateSlime(state, e, dt) {
    const goal = chaseGoal(state, e, dt);
    const phase = e.clock % SLIME.period;
    const lunge = (SLIME.period - SLIME.crouch * SLIME.crawl) / (SLIME.period - SLIME.crouch);
    const pace = phase < SLIME.crouch ? SLIME.crawl : lunge;
    if (distance(e, state.player) <= SLIME.hold) {
      e.angle = angleTo(e, state.player);
      stand(e);
      return;
    }
    walkTo(state, e, goal, e.speed * pace, dt);
  }

  // Keeps its distance and circles a little; comes looking when it has no clear shot.
  function updateSkeleton(state, e, dt) {
    const p = state.player;
    const d = distance(e, p);
    const sees = d <= SKELETON.sight && lineClear(state, e, p);
    if (sees !== e.sees) {
      if (!sees) e.side = -e.side; // circle back into view, not further behind the pillar
      e.sees = sees;
    }

    if (sees && d <= SKELETON.orbit) {
      const toward = clamp((d - SKELETON.range) / SKELETON.slack, -1, 1);
      const across = (1 - Math.abs(toward)) * SKELETON.strafe * e.side;
      e.angle = angleTo(e, p);
      const cos = Math.cos(e.angle);
      const sin = Math.sin(e.angle);
      const blocked = walk(state, e, (cos * toward - sin * across) * e.speed, (sin * toward + cos * across) * e.speed, dt);
      e.turn -= dt;
      if (e.turn <= 0 || ((blocked.x || blocked.y) && e.turn < 1)) {
        e.side = -e.side;
        e.turn = 1.4 + state.random() * 1.2;
      }
    } else {
      walkTo(state, e, chaseGoal(state, e, dt), e.speed, dt);
    }

    e.reload = countDown(e.reload, dt);
    if (!sees) {
      e.reload = Math.max(e.reload, SKELETON.peek); // no instant shot when the player steps out
    } else if (e.reload === 0 && lineClear(state, e, p)) {
      e.angle = angleTo(e, p);
      shoot(state, e.x, e.y, e.angle, Math.min(8, distance(e, p) / 2));
      e.reload = SKELETON.reload;
    }
  }

  // Weaves in, strikes, and swoops past before it comes round again.
  function updateBat(state, e, dt) {
    const p = state.player;
    let heading = e.angle;
    if (e.away > 0) {
      e.away = countDown(e.away, dt);
    } else {
      const goal = chaseGoal(state, e, dt);
      const swing = BAT.swing * Math.min(1, distance(e, p) / 40); // homes in at the end
      heading = angleTo(e, goal) + swing * Math.sin(e.clock * BAT.beat);
      if (goal.stay) heading = e.angle + BAT.hover * dt; // cut off: goes round in circles
      if (distance(e, p) < BAT.strike) e.away = BAT.away;
    }
    const blocked = walk(state, e, Math.cos(heading) * e.speed, Math.sin(heading) * e.speed, dt);
    // Bounces off walls while swooping away.
    if (e.away > 0 && blocked.x) heading = Math.PI - heading;
    if (e.away > 0 && blocked.y) heading = -heading;
    e.angle = Math.atan2(Math.sin(heading), Math.cos(heading));
  }

  // Two that reach a narrow gap together would push each other off its line for ever. One that
  // wants to go somewhere and gets nowhere is not pushed for a while, nor pushes.
  function unjam(e, dt) {
    e.squeeze = countDown(e.squeeze, dt);
    e.idle += dt;
    if (!e.mark || distance(e, e.mark) > JAM.move || !e.goal || e.goal.stay) {
      e.mark = { x: e.x, y: e.y };
      e.idle = 0;
    } else if (e.idle > JAM.after) {
      e.squeeze = JAM.squeeze;
      e.idle = 0;
    }
  }

  // ---- all of them ----

  const BRAINS = { slime: updateSlime, skeleton: updateSkeleton, bat: updateBat, boss: (state, e, dt) => DS.boss.update(state, e, dt) };

  // Health of a type on a floor.
  function healthOn(floor, type) {
    const { ordinary, boss, lastUpgradeFloor, after } = CFG.growth;
    const early = Math.min(floor, lastUpgradeFloor) - 1;
    const late = Math.max(0, floor - lastUpgradeFloor);
    return Math.round(CFG.enemies[type].hp * (type === 'boss' ? boss : ordinary) ** early * (1 + after * late));
  }

  // The box that walls stop. bounds: the room it is kept in, for a boss.
  const bodyOf = (type) => ({ half: CFG.enemies[type].half, kind: type === 'bat' ? 'flyer' : 'player', bounds: null });

  function spawnEnemy(state, type, x, y, props) {
    const stats = Object.hasOwn(CFG.enemies, type) ? CFG.enemies[type] : null;
    if (!stats) throw new Error(`Unknown enemy type '${type}'`);
    const id = state.nextId++;
    const spread = (id * 0.37) % 1; // keeps a group from hopping and shooting in step
    const hp = healthOn(state.floor, type);
    const enemy = {
      id,
      type,
      room: DS.roomAt(state.map, x, y),
      x,
      y,
      hp,
      maxHp: hp,
      awake: false,
      angle: Math.PI / 2,
      moving: false,
      walkTime: 0,
      hurt: 0,
      hasKey: false,
      upgrade: null, // id of the one it drops
      summoned: false, // raised by the boss: drops nothing and dies with it
      burn: 0, // seconds left, like frost and poison
      frost: 0,
      poison: 0,
      poisonStacks: 0,
      // private
      burnClock: 0, // seconds since the last tick
      poisonClock: 0,
      speed: stats.speed * Math.min(1.3, 1 + 0.06 * (state.floor - 1)),
      body: bodyOf(type),
      clock: spread * SLIME.period, // seconds awake, from a different start for each
      squeeze: 0, // see unjam
      idle: 0,
      mark: null,
      think: 0,
      goal: null,
    };
    if (type === 'skeleton') {
      Object.assign(enemy, { reload: SKELETON.first + spread * 0.8, side: id % 2 ? 1 : -1, turn: 1.5, sees: false });
    }
    if (type === 'bat') enemy.away = 0;
    Object.assign(enemy, props);
    if (type === 'boss') DS.boss.crown(state, enemy);
    state.enemies.push(enemy);
    return enemy;
  }

  function damageEnemy(state, enemy, amount) {
    if (!(amount > 0) || enemy.hp <= 0) return;
    const left = enemy.hp - amount;
    enemy.hp = left > DEAD_BELOW ? left : 0;
    enemy.awake = true;
    // The noise wakes the whole room. Corridors are no room: everyone there is on their own.
    if (enemy.room !== null) for (const e of state.enemies) if (e.room === enemy.room) e.awake = true;
    enemy.hurt = CFG.enemyFlash;
    if (enemy.hp > 0) return;
    state.enemies = state.enemies.filter((e) => e !== enemy);
    if (!enemy.summoned) state.kills++; // a king could raise them for ever
    addEffect(state, 'poof', enemy.x, enemy.y, 0, CFG.poofLife);
    hear(state, enemy.type === 'boss' ? 'bossDie' : 'kill');
    if (enemy.type === 'boss') DS.boss.fell(state);
    else DS.dropLoot(state, enemy);
  }

  // ---- burning, frozen, poisoned ----

  // Leaves on an enemy that a bullet has hit what the player's rounds carry. A new hit
  // restarts the time but not the tick clock, or rapid fire would hold the ticks off.
  function afflictEnemy(state, e) {
    if (e.hp <= 0) return;
    const { fire, frost, poison } = UPGRADE_CFG;
    if (DS.hasUpgrade(state, 'fire')) e.burn = fire.time;
    if (DS.hasUpgrade(state, 'frost')) e.frost = frost.time;
    if (DS.hasUpgrade(state, 'poison')) {
      e.poison = poison.time;
      e.poisonStacks = Math.min(poison.maxStacks, e.poisonStacks + 1);
    }
  }

  // Runs the timer in e[time] and does the damage of its ticks.
  function tickDown(state, e, time, clock, perSecond, dt) {
    if (!(e[time] > 0)) return;
    e[clock] += Math.min(dt, e[time]);
    e[time] = countDown(e[time], dt);
    while (e[clock] >= UPGRADE_CFG.tick - 1e-6) { // the last tick falls on the very end
      e[clock] -= UPGRADE_CFG.tick;
      damageEnemy(state, e, perSecond * UPGRADE_CFG.tick);
    }
    if (e[time] === 0) e[clock] = 0;
  }

  function updateAilments(state, e, dt) {
    e.frost = countDown(e.frost, dt);
    tickDown(state, e, 'burn', 'burnClock', UPGRADE_CFG.fire.perSecond * DS.gun.tickPower(state), dt);
    tickDown(state, e, 'poison', 'poisonClock', UPGRADE_CFG.poison.perSecond * e.poisonStacks * DS.gun.tickPower(state), dt);
    if (e.poison === 0) e.poisonStacks = 0;
  }

  function updateEnemies(state, dt) {
    const room = DS.roomAt(state.map, state.player.x, state.player.y);
    for (const e of state.enemies) {
      e.hurt = countDown(e.hurt, dt);
      updateAilments(state, e, dt);
      if (e.hp <= 0) continue; // burned or poisoned to death just now, or gone with the boss
      if (room !== null && e.room === room) e.awake = true;
      if (!e.awake) continue;
      e.clock += dt;
      BRAINS[e.type](state, e, dt);
      unjam(e, dt);
    }
    separate(state, dt);
  }

  // While the player is dead: nobody acts, but hit flashes still fade.
  function restEnemies(state, dt) {
    for (const e of state.enemies) {
      e.hurt = countDown(e.hurt, dt);
      stand(e);
    }
  }

  function touchEnemies(state) {
    const touching = state.enemies
      .some((e) => !DS.boss.airborne(e) && distance(e, state.player) <= CFG.enemies[e.type].radius + CFG.playerHalf);
    if (touching) DS.damagePlayer(state, 1);
  }

  DS.spawnEnemy = spawnEnemy;
  DS.damageEnemy = damageEnemy;
  DS.afflictEnemy = afflictEnemy;
  DS.updateEnemies = updateEnemies;
  DS.restEnemies = restEnemies;
  DS.touchEnemies = touchEnemies;
  Object.assign(DS.sim, { flood, fieldFor, walk, walkTo, stand, shoot, bodyOf });
})(window.DS);
