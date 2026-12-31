// Simulation, camera and input state. Pure logic: no DOM, no canvas.
// Units are world pixels and seconds; angles are radians, 0 = right, positive = down.
window.DS = window.DS || {};

(function (DS) {
  'use strict';

  const CFG = {
    playerSpeed: 80,
    playerHalf: 5,
    bulletSpeed: 260,
    bulletLife: 2,
    muzzle: 11,
    flashLife: 0.06,
    puffLife: 0.25,
    maxDt: 0.1,
    playerHp: 6,
    hurtTime: 1, // safety after a hit
    bulletDamage: 1,
    heartChance: 0.15,
    stairsHeal: 2,
    enemyBulletSpeed: 110,
    enemyBulletLife: 3,
    enemyBulletRadius: 2,
    enemyFlash: 0.12,
    poofLife: 0.35,
    restartDelay: 0.8,
    upgradeReach: 20, // for Space
    stairsReach: 20, // likewise
    stairsWait: 0.4, // seconds after an upgrade went out of reach before Space takes the stairs
    // Health per floor, to keep up with three more upgrades each. Once all are owned it grows slowly.
    growth: { ordinary: 1.75, boss: 1.9, lastUpgradeFloor: 7, after: 0.2 },
    // half: wall box; radius: hits and contact
    enemies: {
      slime: { hp: 3, speed: 34, half: 5, radius: 6 },
      skeleton: { hp: 3, speed: 28, half: 5, radius: 6 },
      bat: { hp: 1, speed: 70, half: 4, radius: 5 },
      boss: { hp: 60, speed: 26, half: 10, radius: 12 },
    },
  };

  const MAX_SUBSTEP = 4; // px; well under a tile, so nothing can skip over one
  const MUZZLE_PROBE = 0.5; // px between samples from the player's centre to the muzzle
  const HOMING_STEP = 1 / 60; // seconds between looks for a target
  const EDGE = 1e-4; // px; lets a box touch a tile edge without counting as inside it
  const TIME_EPSILON = 1e-9;

  // An empty sandbox. DS.createRun fills it with a floor's doors and enemies.
  function createState(map) {
    return {
      map,
      randomFloors: false, // createRun: does every floor get a map of its own?
      time: 0,
      began: 0, // the time when the run began: a restart after death does not reset the time
      kills: 0, // in this run, summoned enemies left out
      player: {
        x: map.spawn.x,
        y: map.spawn.y,
        angle: 0,
        moving: false,
        walkTime: 0,
        hp: CFG.playerHp,
        maxHp: CFG.playerHp,
        hurt: 0,
      },
      bullets: [],
      effects: [],
      sounds: [], // names of what could be heard in the last step, each once
      floor: 1,
      mode: 'play',
      deadTime: 0,
      hasKey: false,
      doors: [],
      enemies: [],
      enemyBullets: [],
      pickups: [],
      stairs: null,
      missed: 0, // seconds left in which Space was meant for an upgrade, not the stairs
      hazards: [], // marks about to hurt: {type, x, y, radius, age, delay}
      upgrades: [], // ids in the order taken
      volleys: [], // burst repeats still to be fired: {wait: seconds}
      drawnMoves: null, // of the last boss that got random ones
      nextId: 1,
      random: DS.createRng(0), // createRun replaces it with the run's own generator
      fields: null, // walking distances, cached by enemies.js
    };
  }

  // ---- solids ----

  function tileSolid(state, tx, ty, kind) {
    const row = state.map.grid[ty];
    const ch = (row && row[tx]) || ' ';
    if (kind === 'player' ? DS.blocksPlayer(ch) : DS.blocksBullet(ch)) return true;
    for (const d of state.doors) {
      if (!d.open && tx >= d.x && tx < d.x + d.w && ty >= d.y && ty < d.y + d.h) return true;
    }
    return false;
  }

  function solidAt(state, x, y, kind) {
    return tileSolid(state, Math.floor(x / DS.TILE), Math.floor(y / DS.TILE), kind);
  }

  // body: {half, kind, bounds?}; bounds is a tile rectangle the box must stay inside.
  function boxBlocked(state, x, y, body) {
    const h = body.half - EDGE;
    const left = Math.floor((x - h) / DS.TILE);
    const right = Math.floor((x + h) / DS.TILE);
    const top = Math.floor((y - h) / DS.TILE);
    const bottom = Math.floor((y + h) / DS.TILE);
    const b = body.bounds;
    if (b && (left < b.x || right >= b.x + b.w || top < b.y || bottom >= b.y + b.h)) return true;
    // Every tile under the box, not just its corners: the boss is wider than a tile.
    for (let ty = top; ty <= bottom; ty++) {
      for (let tx = left; tx <= right; tx++) if (tileSolid(state, tx, ty, body.kind)) return true;
    }
    return false;
  }

  // Centre coordinate that puts the box flush against the tile it ran into.
  function flushAgainst(centre, dir, half) {
    const tile = Math.floor((centre + dir * (half - EDGE)) / DS.TILE);
    return dir > 0 ? tile * DS.TILE - half : (tile + 1) * DS.TILE + half;
  }

  // Moves mover {x, y} as far as solids allow and says which axes were blocked.
  function moveBox(state, mover, dx, dy, body) {
    const steps = Math.ceil(Math.hypot(dx, dy) / MAX_SUBSTEP);
    const blocked = { x: false, y: false };
    for (let i = 0; i < steps; i++) {
      // One axis at a time, so a blocked axis still lets the other slide.
      if (dx !== 0) {
        const x = mover.x + dx / steps;
        const hit = boxBlocked(state, x, mover.y, body);
        mover.x = hit ? flushAgainst(x, Math.sign(dx), body.half) : x;
        blocked.x = blocked.x || hit;
      }
      if (dy !== 0) {
        const y = mover.y + dy / steps;
        const hit = boxBlocked(state, mover.x, y, body);
        mover.y = hit ? flushAgainst(y, Math.sign(dy), body.half) : y;
        blocked.y = blocked.y || hit;
      }
    }
    return blocked;
  }

  // Can the box slide straight from one point to another?
  function boxClear(state, from, to, body) {
    const steps = Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / MAX_SUBSTEP);
    for (let i = 1; i <= steps; i++) {
      const k = i / steps;
      if (boxBlocked(state, from.x + (to.x - from.x) * k, from.y + (to.y - from.y) * k, body)) return false;
    }
    return true;
  }

  // Can a bullet fly straight from one point to another?
  function lineClear(state, from, to) {
    return !traceBullet(state, from.x, from.y, to.x - from.x, to.y - from.y, MAX_SUBSTEP).hit;
  }

  // ---- player ----

  const PLAYER_BODY = { half: CFG.playerHalf, kind: 'player' };

  function movePlayer(state, input, dt) {
    const p = state.player;
    const dirX = (input.right ? 1 : 0) - (input.left ? 1 : 0);
    const dirY = (input.down ? 1 : 0) - (input.up ? 1 : 0);
    p.moving = dirX !== 0 || dirY !== 0;
    if (!p.moving) {
      p.walkTime = 0;
      return;
    }
    p.walkTime += dt;

    const distance = (CFG.playerSpeed * dt) / Math.hypot(dirX, dirY);
    moveBox(state, p, dirX * distance, dirY * distance, PLAYER_BODY);
  }

  function aimPlayer(player, input) {
    const dx = input.aimX - player.x;
    const dy = input.aimY - player.y;
    if (!Number.isFinite(dx) || !Number.isFinite(dy) || (dx === 0 && dy === 0)) return;
    player.angle = Math.atan2(dy, dx);
  }

  function damagePlayer(state, amount) {
    const p = state.player;
    if (!(amount > 0) || state.mode !== 'play' || p.hurt > 0) return;
    p.hp = Math.max(0, p.hp - amount);
    p.hurt = CFG.hurtTime;
    if (p.hp === 0) {
      hear(state, 'die');
      state.mode = 'dead';
      state.deadTime = 0;
      state.volleys = [];
      state.hazards = [];
      DS.unseal(state);
      p.moving = false;
      p.walkTime = 0;
    } else {
      hear(state, 'hurt');
    }
  }

  // Seconds left on a timer, ending on exactly 0.
  function countDown(seconds, dt) {
    const left = seconds - dt;
    return left > TIME_EPSILON ? left : 0;
  }

  // ---- bullets and effects ----

  function addEffect(state, type, x, y, angle, life, more) {
    state.effects.push({ type, x, y, angle, age: 0, life, ...more });
  }

  // Notes a sound for whoever plays them. Nothing in the simulation reads the list.
  function hear(state, name) {
    if (!state.sounds.includes(name)) state.sounds.push(name);
  }

  // Walks from (x, y) by (dx, dy) in equal samples no longer than maxStep.
  // Returns where it ended, or the last clear sample if a tile stopped it; wallX and
  // wallY are then the sample inside that tile.
  function traceBullet(state, x, y, dx, dy, maxStep) {
    const steps = Math.ceil(Math.hypot(dx, dy) / maxStep);
    let lastX = x;
    let lastY = y;
    for (let i = 1; i <= steps; i++) {
      const nextX = x + (dx * i) / steps;
      const nextY = y + (dy * i) / steps;
      if (solidAt(state, nextX, nextY, 'bullet')) {
        return { x: lastX, y: lastY, hit: true, wallX: nextX, wallY: nextY };
      }
      lastX = nextX;
      lastY = nextY;
    }
    return { x: lastX, y: lastY, hit: false };
  }

  // Distance along a path at which it enters a circle, or Infinity. 0 if it starts inside.
  function entryDistance(x, y, dx, dy, target, radius) {
    const cx = target.x - x;
    const cy = target.y - y;
    const outside = cx * cx + cy * cy - radius * radius;
    if (outside <= 0) return 0;
    const length = Math.hypot(dx, dy);
    if (length === 0) return Infinity;
    const along = (cx * dx + cy * dy) / length;
    const root = along * along - outside;
    if (along <= 0 || root < 0) return Infinity;
    const entry = along - Math.sqrt(root);
    return entry <= length ? entry : Infinity;
  }

  // First enemy that a bullet runs into between two points, with the point where it does, or null.
  // aheadOnly ignores enemies whose centre is behind the start.
  function firstEnemyHit(state, b, from, to, aheadOnly) {
    const { x, y } = from;
    const dx = to.x - x;
    const dy = to.y - y;
    let best = null;
    let bestEntry = Infinity;
    let bestAlong = Infinity; // settles ties between circles that both hold the start
    for (const enemy of state.enemies) {
      const entry = entryDistance(x, y, dx, dy, enemy, CFG.enemies[enemy.type].radius + b.radius);
      if (entry === Infinity || entry > bestEntry || b.struck.includes(enemy) || DS.boss.airborne(enemy)) continue;
      const along = (enemy.x - x) * dx + (enemy.y - y) * dy;
      if ((aheadOnly && along < 0) || (entry === bestEntry && along >= bestAlong)) continue;
      best = enemy;
      bestEntry = entry;
      bestAlong = along;
    }
    if (!best) return null;
    const k = bestEntry === 0 ? 0 : bestEntry / Math.hypot(dx, dy);
    return { enemy: best, x: x + dx * k, y: y + dy * k };
  }

  // Enemies with their centre within range of a point, nearest first. Walls are not
  // looked at: that is the slow part, so callers do it for as few as they need.
  // A boss in the air is out of reach.
  function enemiesNear(state, from, range, skip) {
    const near = [];
    for (const enemy of state.enemies) {
      const dx = enemy.x - from.x;
      const dy = enemy.y - from.y;
      const square = dx * dx + dy * dy;
      if (square <= range * range && !skip.includes(enemy) && !DS.boss.airborne(enemy)) near.push({ enemy, square });
    }
    return near.sort((a, b) => a.square - b.square).map((n) => n.enemy);
  }

  // Damage from the player's shots. False if it did not get through.
  function wound(state, enemy, damage) {
    if (DS.boss.shielded(state, enemy)) {
      enemy.awake = true; // but it notices
      return false;
    }
    DS.damageEnemy(state, enemy, damage);
    if (enemy.hp > 0) hear(state, 'hit'); // fire and poison bite in silence
    return true;
  }

  // Arcs and blasts only do damage. They never go through strike, so they cannot set off more.
  function chainFrom(state, enemy, damage) {
    const { targets, range, share, life } = DS.UPGRADE_CFG.chain;
    let left = targets;
    for (const other of enemiesNear(state, enemy, range, [enemy])) {
      if (left === 0) break;
      if (!lineClear(state, enemy, other)) continue;
      left--;
      hear(state, 'zap');
      addEffect(state, 'arc', enemy.x, enemy.y, 0, life, { x2: other.x, y2: other.y });
      wound(state, other, damage * share);
    }
  }

  function explode(state, at, damage, skip) {
    const { radius, share, life } = DS.UPGRADE_CFG.boom;
    hear(state, 'boom');
    addEffect(state, 'blast', at.x, at.y, 0, life, { radius });
    for (const enemy of enemiesNear(state, at, radius, skip)) {
      if (lineClear(state, at, enemy)) wound(state, enemy, damage * share);
    }
  }

  const headingOf = (b) => Math.atan2(b.vy, b.vx);

  // Everything a bullet does to the enemy it hits, and around it.
  function strike(state, b, hit, flown) {
    const damage = b.damage * DS.gun.hitPower(state, flown);
    addEffect(state, 'puff', hit.x, hit.y, headingOf(b), CFG.puffLife);
    if (wound(state, hit.enemy, damage)) DS.afflictEnemy(state, hit.enemy);
    if (DS.hasUpgrade(state, 'chain')) chainFrom(state, hit.enemy, damage);
    if (DS.hasUpgrade(state, 'boom')) explode(state, hit, b.damage, [hit.enemy]);
  }

  // Turns a bullet back from the wall it ran into. False if it has no bounces left.
  function bounceOff(state, b, end) {
    if (!DS.hasUpgrade(state, 'bounce') || b.bounces >= DS.UPGRADE_CFG.bounce.walls) return false;
    const sideways = solidAt(state, end.wallX, end.y, 'bullet');
    const upright = solidAt(state, end.x, end.wallY, 'bullet');
    // Neither alone is solid when it meets a corner exactly: straight back, then.
    // Not -b.vx: that makes -0 of 0, which a save cannot tell from 0, and it would change the heading.
    if (sideways || !upright) b.vx = 0 - b.vx;
    if (upright || !sideways) b.vy = 0 - b.vy;
    b.bounces++;
    b.passed += b.struck.length;
    b.struck = []; // on its way back it may hit the same enemies again
    return true;
  }

  // Moves a bullet along a straight stretch with everything it runs into.
  // Returns the share of the stretch it covered before a bounce, or -1 if the bullet is spent.
  // The stretch from the player's centre to the muzzle does not count as flown.
  function moveAlong(state, b, dx, dy, inMuzzle) {
    const end = traceBullet(state, b.x, b.y, dx, dy, inMuzzle ? MUZZLE_PROBE : MAX_SUBSTEP);
    const flownAt = (at) => (inMuzzle ? 0 : b.flown + Math.hypot(at.x - b.x, at.y - b.y));

    const passes = DS.hasUpgrade(state, 'pierce') ? DS.UPGRADE_CFG.pierce.enemies : 0;
    let from = b;
    for (let hit; (hit = firstEnemyHit(state, b, from, end, inMuzzle)); from = hit) {
      b.struck.push(hit.enemy);
      strike(state, b, hit, flownAt(hit));
      if (b.struck.length + b.passed > passes) return -1;
    }

    const length = Math.hypot(dx, dy);
    const covered = end.hit ? Math.hypot(end.x - b.x, end.y - b.y) / length : 1;
    b.flown = flownAt(end);
    b.x = end.x;
    b.y = end.y;
    if (!end.hit) return covered;
    addEffect(state, 'puff', b.x, b.y, headingOf(b), CFG.puffLife);
    if (DS.hasUpgrade(state, 'boom')) explode(state, b, b.damage, []);
    return bounceOff(state, b, end) ? covered : -1;
  }

  // Turns a homing bullet towards the nearest enemy that it sees and can still hit.
  function steer(state, b, dt) {
    const { range, turn, cone } = DS.UPGRADE_CFG.homing;
    const heading = headingOf(b);
    // Of the enemies ahead, the one closest to the line of flight: turning for one at the
    // side would spoil a good shot and miss both, since the turning circle is wide.
    let shortest = 0;
    let closest = Infinity;
    for (const e of enemiesNear(state, b, range, b.struck)) {
      const off = Math.atan2(e.y - b.y, e.x - b.x) - heading;
      const turnTo = Math.atan2(Math.sin(off), Math.cos(off));
      const aside = Math.abs(Math.sin(turnTo)) * Math.hypot(e.x - b.x, e.y - b.y);
      if (Math.abs(turnTo) > cone || aside >= closest || !lineClear(state, b, e)) continue;
      shortest = turnTo;
      closest = aside;
    }
    if (closest === Infinity) return;
    const angle = heading + Math.min(Math.max(shortest, -turn * dt), turn * dt);
    const speed = Math.hypot(b.vx, b.vy);
    b.vx = Math.cos(angle) * speed;
    b.vy = Math.sin(angle) * speed;
  }

  // What a bullet carries besides x, y, vx, vy and life. Also completes bullets put
  // into the state by hand with only those.
  function completeBullet(b) {
    if (b.struck) return b;
    const plain = { damage: CFG.bulletDamage, radius: 0, flown: 0, crit: false };
    // struck: enemies hit since the last bounce; passed: how many before that
    return Object.assign(b, { ...plain, ...b, struck: [], passed: 0, bounces: 0 });
  }

  // One bullet for one step. False when it is spent.
  function flyBullet(state, b, dt) {
    const homing = DS.hasUpgrade(state, 'homing');
    let left = Math.min(dt, b.life);
    b.life -= dt;
    do {
      // Long steps are cut up for homing, so that it curves the same at any frame rate.
      const t = homing ? Math.min(left, HOMING_STEP) : left;
      if (homing) steer(state, b, t);
      const covered = moveAlong(state, b, b.vx * t, b.vy * t, false);
      if (covered < 0) return false;
      left -= t * covered;
    } while (left > TIME_EPSILON); // ends: a bullet bounces only so often
    return b.life > TIME_EPSILON;
  }

  function moveBullets(state, dt) {
    state.bullets = state.bullets.filter((b) => flyBullet(state, completeBullet(b), dt));
  }

  function moveEnemyBullets(state, dt) {
    const reach = CFG.playerHalf + CFG.enemyBulletRadius;
    state.enemyBullets = state.enemyBullets.filter((b) => {
      const t = Math.min(dt, b.life);
      const end = traceBullet(state, b.x, b.y, b.vx * t, b.vy * t, MAX_SUBSTEP);
      if (entryDistance(b.x, b.y, end.x - b.x, end.y - b.y, state.player, reach) !== Infinity) {
        damagePlayer(state, 1);
        return false;
      }
      b.x = end.x;
      b.y = end.y;
      b.life -= dt;
      return !end.hit && b.life > TIME_EPSILON;
    });
  }

  function ageEffects(state, dt) {
    state.effects = state.effects.filter((e) => {
      e.age += dt;
      return e.age < e.life - TIME_EPSILON;
    });
  }

  // One bullet of a volley, from the player's centre through the muzzle.
  function fireBullet(state, shot) {
    const { x, y, angle: aim } = state.player;
    const angle = aim + shot.angle;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const { big, fast, crit } = DS.UPGRADE_CFG;
    const speed = CFG.bulletSpeed * (DS.hasUpgrade(state, 'fast') ? fast.speed : 1);
    const lucky = DS.hasUpgrade(state, 'crit') && state.random() < crit.chance;
    const b = completeBullet({
      x,
      y,
      vx: cos * speed,
      vy: sin * speed,
      life: CFG.bulletLife,
      damage: CFG.bulletDamage * shot.damage * (lucky ? crit.factor : 1),
      radius: DS.hasUpgrade(state, 'big') ? big.radius : 0,
      crit: lucky,
    });
    const covered = moveAlong(state, b, cos * CFG.muzzle - sin * shot.side, sin * CFG.muzzle + cos * shot.side, true);
    if (covered < 0) return;
    state.bullets.push(b);
  }

  // All the bullets of one shot, where the player is and aims now.
  function fireVolley(state) {
    const { x, y, angle } = state.player;
    hear(state, 'shoot');
    addEffect(state, 'flash', x + Math.cos(angle) * CFG.muzzle, y + Math.sin(angle) * CFG.muzzle, angle, CFG.flashLife);
    for (const shot of DS.gun.shotPattern(state)) fireBullet(state, shot);
    const extra = state.bullets.length - DS.UPGRADE_CFG.maxBullets;
    if (extra > 0) state.bullets.splice(0, extra); // the oldest come first
  }

  function pullTrigger(state) {
    fireVolley(state);
    if (!DS.hasUpgrade(state, 'burst')) return;
    const { repeats, delay } = DS.UPGRADE_CFG.burst;
    for (let i = 1; i <= repeats; i++) state.volleys.push({ wait: i * delay });
  }

  // Fires the burst repeats whose time has come.
  function fireWaiting(state, dt) {
    state.volleys = state.volleys.filter((v) => {
      v.wait = countDown(v.wait, dt);
      if (v.wait > 0) return true;
      fireVolley(state);
      return false;
    });
  }

  function step(state, input, dt) {
    const t = Number.isNaN(dt) ? 0 : Math.min(Math.max(dt, 0), CFG.maxDt);
    state.time += t;
    state.sounds = [];
    state.player.hurt = countDown(state.player.hurt, t);
    if (state.mode === 'dead') stepDead(state, input, t);
    else stepPlay(state, input, t);
    const { maxEffects } = DS.UPGRADE_CFG;
    if (state.effects.length > maxEffects) state.effects = state.effects.slice(-maxEffects);
  }

  function stepPlay(state, input, t) {
    movePlayer(state, input, t);
    aimPlayer(state.player, input);
    if (input.action && DS.useStairs(state)) return; // a new floor: whatever was about to hit is gone
    DS.openDoors(state);
    DS.sealRoom(state);
    // Existing bullets and effects advance first, so new ones start at the muzzle with age 0.
    ageEffects(state, t);
    moveBullets(state, t);
    moveEnemyBullets(state, t);
    // Any of these can end the player's life, and nothing may act for them after that.
    // Marks come before the boss: a leap and its mark, begun together, then end together.
    if (state.mode === 'play') DS.updateHazards(state, t);
    if (state.mode === 'play') DS.updateEnemies(state, t);
    if (state.mode === 'play') {
      const shots = Number.isFinite(input.shots) ? input.shots : 0;
      fireWaiting(state, t);
      for (let i = 0; i < shots; i++) pullTrigger(state);
      DS.touchEnemies(state);
    }
    if (state.mode === 'play') {
      DS.collectPickups(state);
      if (input.action) DS.takeUpgrade(state);
      state.missed = DS.nearUpgrade(state) ? CFG.stairsWait : countDown(state.missed, t);
    }
  }

  function stepDead(state, input, t) {
    state.deadTime += t;
    if (input.action && state.deadTime >= CFG.restartDelay) {
      DS.startFloor(state, 1);
      return;
    }
    ageEffects(state, t);
    moveBullets(state, t);
    moveEnemyBullets(state, t);
    DS.restEnemies(state, t);
    for (const e of state.enemies) DS.boss.settle(e, t);
  }

  // ---- view ----

  function cameraAxis(centre, view, size) {
    if (size <= view) return Math.round((size - view) / 2);
    return Math.min(Math.max(Math.round(centre - view / 2), 0), size - view);
  }

  function cameraFor(state, viewW, viewH) {
    return {
      x: cameraAxis(state.player.x, viewW, state.map.width),
      y: cameraAxis(state.player.y, viewH, state.map.height),
    };
  }

  // Integer pixel scale and view size that cover a window of the given CSS size.
  function viewFor(cssW, cssH, dpr) {
    const deviceW = cssW * dpr;
    const deviceH = cssH * dpr;
    const scale = Math.max(2, Math.floor(Math.max(deviceW / 426, deviceH / 240)));
    return {
      scale,
      w: Math.max(1, Math.ceil(deviceW / scale)),
      h: Math.max(1, Math.ceil(deviceH / scale)),
    };
  }

  // ---- input ----

  const KEYS = new Map([['KeyW', 'up'], ['KeyA', 'left'], ['KeyS', 'down'], ['KeyD', 'right']]);

  function createInput() {
    const held = new Set();
    let mouseX = 0;
    let mouseY = 0;
    let shots = 0;
    let spaceDown = false;
    let action = false;

    return {
      // Space is recorded but not reported as handled: it is an action, not a movement key.
      keyDown(code) {
        if (code === 'Space') {
          if (!spaceDown) action = true; // key repeat is not a new press
          spaceDown = true;
        }
        if (!KEYS.has(code)) return false;
        held.add(KEYS.get(code));
        return true;
      },
      keyUp(code) {
        if (code === 'Space') spaceDown = false;
        if (!KEYS.has(code)) return false;
        held.delete(KEYS.get(code));
        return true;
      },
      mouseDown(button) {
        if (button === 0) shots++;
      },
      mouseMove(x, y) {
        mouseX = x;
        mouseY = y;
      },
      blur() {
        held.clear();
        shots = 0;
        spaceDown = false;
        action = false;
      },
      // Mouse positions are view pixels, so the camera turns them into world pixels.
      take(camera) {
        const input = {
          up: held.has('up'),
          down: held.has('down'),
          left: held.has('left'),
          right: held.has('right'),
          aimX: mouseX + camera.x,
          aimY: mouseY + camera.y,
          shots,
          action,
        };
        shots = 0;
        action = false;
        return input;
      },
    };
  }

  DS.CFG = CFG;
  DS.createState = createState;
  DS.step = step;
  DS.solidAt = solidAt;
  DS.damagePlayer = damagePlayer;
  // Shared with enemies.js, bosses.js, run.js and save.js only.
  DS.sim = { tileSolid, moveBox, boxBlocked, boxClear, lineClear, addEffect, hear, countDown, completeBullet, PLAYER_BODY };
  DS.cameraFor = cameraFor;
  DS.viewFor = viewFor;
  DS.createInput = createInput;
})(window.DS);
