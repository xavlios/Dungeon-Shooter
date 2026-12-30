// Gun upgrades: the table, their numbers, and what they make of a shot. Pure logic.
// Needs nothing from the other files while loading.
window.DS = window.DS || {};

(function (DS) {
  'use strict';

  const UPGRADES = [
    { id: 'double', name: 'DOUBLE SHOT', desc: 'TWO BULLETS SIDE BY SIDE' },
    { id: 'spread', name: 'TRIPLE SPREAD', desc: 'TWO MORE BULLETS AT ANGLES' },
    { id: 'rear', name: 'REAR SHOT', desc: 'ALSO SHOOTS BEHIND YOU' },
    { id: 'side', name: 'SIDE SHOTS', desc: 'ALSO SHOOTS LEFT AND RIGHT' },
    { id: 'burst', name: 'BURST FIRE', desc: 'EACH CLICK FIRES 3 TIMES' },
    { id: 'big', name: 'BIG BULLETS', desc: 'WIDER AND STRONGER' },
    { id: 'fast', name: 'FAST BULLETS', desc: 'QUICKER AND STRONGER' },
    { id: 'pierce', name: 'PIERCING', desc: 'PASSES THROUGH 2 ENEMIES' },
    { id: 'bounce', name: 'BOUNCING', desc: 'BOUNCES OFF WALLS TWICE' },
    { id: 'homing', name: 'HOMING', desc: 'BULLETS TURN TO ENEMIES' },
    { id: 'heavy', name: 'HEAVY ROUNDS', desc: 'HALF AS MUCH DAMAGE AGAIN' },
    { id: 'crit', name: 'CRITICAL HITS', desc: '1 IN 5 DOES TRIPLE DAMAGE' },
    { id: 'close', name: 'POINT BLANK', desc: 'MORE DAMAGE UP CLOSE' },
    { id: 'sniper', name: 'SNIPER', desc: 'MORE DAMAGE FROM FAR AWAY' },
    { id: 'last', name: 'LAST STAND', desc: 'DOUBLE DAMAGE AT 2 HEARTS' },
    { id: 'fire', name: 'FIRE ROUNDS', desc: 'SETS ENEMIES ON FIRE' },
    { id: 'frost', name: 'FROST ROUNDS', desc: 'SLOWS ENEMIES DOWN' },
    { id: 'poison', name: 'POISON ROUNDS', desc: 'POISON THAT ADDS UP' },
    { id: 'chain', name: 'CHAIN LIGHTNING', desc: 'JUMPS TO 2 MORE ENEMIES' },
    { id: 'boom', name: 'EXPLOSIVE', desc: 'BULLETS BLOW UP ON IMPACT' },
  ];

  const DEG = Math.PI / 180;

  // Distances in px, times in seconds. Keys with a common meaning, read for any upgrade:
  //   angles + share   adds a bullet at each angle, with this share of the damage
  //   power            multiplies the damage of every bullet when it is fired
  //   hitPower         multiplies the damage when it hits, if HIT_BONUS below says so
  const UPGRADE_CFG = {
    maxBullets: 300,
    maxEffects: 200, // only for show, so the oldest can go when a big fight makes too many
    tick: 0.5, // between two bites of fire or poison
    tickPerFloor: 0.35, // more fire and poison damage on each floor, as health grows
    double: { gap: 6, share: 0.7 },
    spread: { angles: [12 * DEG, -12 * DEG], share: 0.5 },
    rear: { angles: [Math.PI], share: 1 },
    side: { angles: [90 * DEG, -90 * DEG], share: 1 },
    burst: { repeats: 2, delay: 0.07, power: 0.5 },
    big: { radius: 3, power: 1.25 },
    fast: { speed: 1.6, power: 1.15 },
    pierce: { enemies: 2 },
    bounce: { walls: 2 },
    homing: { range: 90, turn: 4, cone: 60 * DEG },
    heavy: { power: 1.5 },
    crit: { chance: 0.2, factor: 3 },
    close: { within: 50, hitPower: 1.75 },
    sniper: { beyond: 70, hitPower: 1.75 },
    last: { hearts: 2, hitPower: 2 },
    fire: { time: 2, perSecond: 0.75 },
    frost: { time: 1.5, pace: 0.6, bossPace: 0.8 },
    poison: { time: 4, perSecond: 0.15, maxStacks: 5 },
    chain: { targets: 2, range: 60, share: 0.5, life: 0.12 },
    boom: { radius: 28, share: 0.5, life: 0.25 },
  };

  const HIT_BONUS = {
    close: (cfg, flown) => flown <= cfg.within,
    sniper: (cfg, flown) => flown >= cfg.beyond,
    last: (cfg, flown, player) => player.hp <= cfg.hearts,
  };

  const hasUpgrade = (state, id) => state.upgrades.includes(id);

  // Numbers of the upgrades owned. Goes by the table, so repeated or unknown ids count for nothing.
  const ownedCfgs = (state) => UPGRADES.filter((u) => hasUpgrade(state, u.id)).map((u) => UPGRADE_CFG[u.id]);

  // The bullets of one volley: {angle: from the aim, side: px to the right of it, damage: factor}.
  function shotPattern(state) {
    const { gap, share } = UPGRADE_CFG.double;
    const shots = hasUpgrade(state, 'double')
      ? [-gap / 2, gap / 2].map((side) => ({ angle: 0, side, damage: share }))
      : [{ angle: 0, side: 0, damage: 1 }];
    let power = 1;
    for (const cfg of ownedCfgs(state)) {
      if (cfg.angles) shots.push(...cfg.angles.map((angle) => ({ angle, side: 0, damage: cfg.share })));
      if (cfg.power) power *= cfg.power;
    }
    for (const shot of shots) shot.damage *= power;
    return shots;
  }

  // Factor on fire and poison, which would fade against growing health: stronger bullets burn more.
  function tickPower(state) {
    let factor = 1 + UPGRADE_CFG.tickPerFloor * (state.floor - 1);
    for (const id of ['big', 'fast', 'heavy']) if (hasUpgrade(state, id)) factor *= UPGRADE_CFG[id].power;
    return factor;
  }

  // Factor on a bullet's damage that is only known when it hits.
  function hitPower(state, flown) {
    let factor = 1;
    for (const id of Object.keys(HIT_BONUS)) {
      const cfg = UPGRADE_CFG[id];
      if (hasUpgrade(state, id) && HIT_BONUS[id](cfg, flown, state.player)) factor *= cfg.hitPower;
    }
    return factor;
  }

  // The dropped upgrade that Space would take now, or null.
  function nearUpgrade(state) {
    if (state.mode !== 'play') return null;
    let best = null;
    let bestDistance = DS.CFG.upgradeReach;
    for (const p of state.pickups) {
      const d = Math.hypot(p.x - state.player.x, p.y - state.player.y);
      if (p.type !== 'upgrade' || d > bestDistance || (best && d === bestDistance)) continue;
      best = p;
      bestDistance = d;
    }
    return best;
  }

  DS.UPGRADES = UPGRADES;
  DS.UPGRADE_CFG = UPGRADE_CFG;
  DS.hasUpgrade = hasUpgrade;
  DS.nearUpgrade = nearUpgrade;
  // Shared with game.js and enemies.js only.
  DS.gun = { shotPattern, hitPower, tickPower };
})(window.DS);
