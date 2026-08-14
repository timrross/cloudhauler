/**
 * Per frame flight simulation and collision.
 *
 * The player never actually moves along z. The world streams toward them at
 * `LEG.forwardSpeed` while they steer inside a box. That keeps collision cheap
 * and the camera predictable.
 *
 * Every meaningful moment is emitted on the bus. Gameplay code here does not
 * play sounds or spawn effects beyond the base particle burst, it reports what
 * happened and lets the audio and effects modules decide.
 *
 * TWO THINGS TO KNOW BEFORE EDITING
 *
 * 1. Collision is swept, not sampled. A slug covers nearly ten units in a bad
 *    frame and a rock is four across, so a point test at the end of the step
 *    misses targets it flew straight through. Everything that moves fast is
 *    tested against the segment it covered this frame.
 *
 * 2. Several paths can end the leg mid frame, because damage can take the hull
 *    to zero. The moment that happens `leg` is null and anything that touches
 *    it throws. Every function that can reach `damage()` returns a boolean and
 *    every caller bails out on true. Keep that discipline in anything new.
 */

import * as THREE from 'three';
import {
  LEG, BOUNDS, SHIP, GUN, ROCKS, FOES, COLLISION, ORE, FX, CAMERA
} from '../data.js';
import { S, holdFree } from '../state.js';
import { stealableGood } from '../economy.js';
import { emit } from '../bus.js';
import {
  rocks, foes, bolts, slugs, puffs,
  spawnRock, spawnSlug, spawnBolt, puff, despawn,
  setRockDanger, pulseRockDanger, setGrabberLatched, pulseHaulerWeak, setFoeAiming
} from '../scene/entities.js';
import { flyShip } from '../scene/ship.js';
import { updateFlightCamera, lookDirection, resetLook } from '../scene/camera.js';
import { updateCockpit, stationActive } from '../scene/cockpit.js';
import { leg, startWave, waveCleared } from './leg.js';
import { readSteering, readFire, readLook, readThrottle } from './input.js';

/** Player position and velocity inside the steering box. */
export let px = 0, py = 0, vx = 0, vy = 0;

/** Airspeed, units per second. She starts and ends every leg stopped. */
let speed = 0;

let fireCool = 0;

/** Callback invoked when the leg should end. Set by main. @type {(crashed:boolean)=>void} */
let onEnd = null;

/** @param {(crashed:boolean)=>void} fn */
export function setLegEndHandler(fn) { onEnd = fn; }

/** Reset the player to the centre of the box. Called on cast off. */
export function resetFlight() {
  px = py = vx = vy = 0;
  speed = 0;
  fireCool = 0;
  resetLook();
}

/**
 * Advance one frame of flight.
 * @param {number} dt clamped delta seconds
 * @param {number} t  elapsed seconds
 */
export function stepFlight(dt, t) {
  if (!leg) return;
  leg.t += dt;

  updateThrottle(dt);
  const FWD = speed * dt;
  leg.dist += FWD;

  updateSystems(dt);
  steer(dt, t);
  fire(dt);
  streamOre(dt);
  scheduleWaves(dt);

  if (updateRocks(dt, FWD, t)) return;
  if (updateFoes(dt, t, FWD)) return;
  updateSlugs(dt);
  if (updateBolts(dt)) return;
  updatePuffs(dt, FWD);

  // This module owns the airspeed, so it hands it straight to the instruments
  // rather than having them import it back and make a cycle of it.
  updateCockpit(t, leg, vx, throttleFrac());

  // The leg ends when the clock runs out, the sky is clear, and the player has
  // had their few seconds of quiet run in. Without that tail the frame that
  // clears the last wave is also the frame that ends the leg, so the toast and
  // the ledger land together and anything flying away vanishes instead.
  //
  // The overrun is a safety valve: nothing, not a station keeping hauler and
  // not a bug, is allowed to leave a child flying forever.
  if (leg.dist >= LEG.distance) {
    // Stamp the moment she covered the ground, so the run in and the safety
    // valve are both measured from arriving rather than from cast off. A
    // pilot who dawdled for two minutes still gets their quiet approach.
    if (leg.arrivedAt < 0) leg.arrivedAt = leg.t;
    if (!leg.active && leg.t >= leg.runInUntil) { end(false); return; }
    if (leg.t >= leg.arrivedAt + LEG.overrun) { end(false); return; }
  }
}

/* ============================================================
   THROTTLE
   ============================================================ */

/**
 * Wind the engines up or let them run down.
 *
 * She is stationary until the pilot asks for way on, and she takes her time
 * about it in both directions. Rates are expressed as seconds to cross the
 * whole speed range, which is the way a person thinks about it, and converted
 * to units per second squared here.
 *
 * @param {number} dt
 */
function updateThrottle(dt) {
  const want = readThrottle();
  const top = LEG.forwardSpeed;

  if (want > 0) {
    speed = Math.min(top, speed + (top / LEG.spoolUpSeconds) * dt);
  } else {
    const seconds = want < 0 ? LEG.brakeSeconds : LEG.spoolDownSeconds;
    speed = Math.max(0, speed - (top / seconds) * dt);
  }

  // Snap the last crawling fraction away so she comes to a proper stand, but
  // ONLY while coasting down. Applied on the way up it clamps each frame's
  // increment back to zero and she can never leave the dead zone at all.
  if (want <= 0 && speed < top * LEG.stoppedBelow) speed = 0;
}

/** Current airspeed, units per second. @returns {number} */
export function airspeed() { return speed; }

/** Airspeed as a fraction of full ahead. @returns {number} 0 to 1 */
export function throttleFrac() {
  return LEG.forwardSpeed > 0 ? speed / LEG.forwardSpeed : 0;
}

/* ============================================================
   BATTLE DAMAGE
   ============================================================ */

/**
 * Tick the ship's knocked out systems back to health.
 *
 * Damage here is always temporary. Design pillar three says no hard fail, and
 * a permanent handicap inside a run is a slow motion version of one, so the
 * crew always patch it and the player always gets their ship back.
 *
 * @param {number} dt
 */
function updateSystems(dt) {
  if (leg.systemGrace > 0) leg.systemGrace -= dt;
  if (leg.rockGrace > 0) leg.rockGrace -= dt;
  if (leg.holdFullCool > 0) leg.holdFullCool -= dt;

  if (leg.engineDown > 0) {
    leg.engineDown -= dt;
    if (leg.engineDown <= 0) { leg.engineDown = 0; systemRestored('engine'); }
  }
  if (leg.gunDown > 0) {
    leg.gunDown -= dt;
    if (leg.gunDown <= 0) { leg.gunDown = 0; systemRestored('gun'); }
  }
}

/** @param {'engine'|'gun'} system */
function systemRestored(system) {
  leg.systemGrace = SHIP.systemGraceSeconds;
  emit('ship:system', { system, down: false, seconds: 0 });
}

/**
 * Decide whether a hit knocked something loose.
 *
 * Only ever one system at a time, only from a hit that was genuinely solid,
 * and never twice in quick succession. A ten year old can hold one thing being
 * wrong with the ship in their head. Two is just noise.
 *
 * @param {number} plates the hit, in hull plates
 * @returns {'engine'|'gun'|null}
 */
function breakSystem(plates) {
  if (leg.systemGrace > 0) return null;
  if (plates < SHIP.systemHitPlates) return null;
  if (leg.engineDown > 0 || leg.gunDown > 0) return null;
  if (Math.random() >= SHIP.systemChance) return null;

  const system = Math.random() < SHIP.systemEngineShare ? 'engine' : 'gun';
  if (system === 'engine') leg.engineDown = SHIP.systemDownSeconds;
  else leg.gunDown = SHIP.systemDownSeconds;

  emit('ship:system', { system, down: true, seconds: SHIP.systemDownSeconds });
  return system;
}

/**
 * Apply hull damage.
 *
 * Emits the one event the cockpit and the effects layer build the whole
 * visible battle damage story on, so the shape of this payload is a contract.
 * See the catalogue in bus.js.
 *
 * @param {number} n hull points
 * @param {'rock'|'bolt'|'ram'|'grab'} source
 * @param {THREE.Vector3} [pos] where it landed, in world space
 * @returns {boolean} true if this ended the leg, and the caller must bail out
 */
export function damage(n, source, pos) {
  if (n <= 0) return false;

  S.hull -= n;
  const hull = Math.max(0, S.hull);
  const hullMax = S.hullMax;
  const frac = hullMax > 0 ? hull / hullMax : 0;

  // A word for how hard it landed, so effects do not have to invent a scale.
  // Judged on the plates it cost, not on the share of the hull, so a blow
  // means the same thing whatever armour is bolted on behind it.
  const severity = n >= SHIP.heavyHitPlates ? 'heavy'
    : (n <= SHIP.grazeHitPlates ? 'graze' : 'hit');

  // Nothing gets knocked loose by the blow that ends the run. The abort screen
  // is the story at that point.
  const system = hull > 0 ? breakSystem(n) : null;

  emit('ship:damage', {
    amount: n,
    hull,
    hullMax,
    frac,
    source,
    severity,
    system,
    pos: pos ? pos.clone() : null
  });

  if (S.hull <= 0) {
    S.hull = 0;
    emit('ship:abort', {});
    end(true);
    return true;
  }
  return false;
}

/* ============================================================
   PLAYER
   ============================================================ */

function steer(dt, t) {
  const { ax, ay } = readSteering(px, py);
  const look = readLook();

  // A coughing engine does not stop the ship, it makes it heavy. The player
  // can still fly, they just cannot dart, which is legible the instant they
  // try to dodge something.
  const thrust = leg.engineDown > 0 ? SHIP.engineSteerFactor : 1;

  vx += ax * SHIP.accelX * thrust * dt;
  vy += ay * SHIP.accelY * thrust * dt;

  // Damping is expressed per 60fps frame, so normalise it to the real step.
  const damp = Math.pow(SHIP.damping, dt * 60);
  vx *= damp;
  vy *= damp;

  px += vx * dt;
  py += vy * dt;

  if (px < -BOUNDS.x) { px = -BOUNDS.x; vx = 0; }
  if (px > BOUNDS.x) { px = BOUNDS.x; vx = 0; }
  if (py < -BOUNDS.y) { py = -BOUNDS.y; vy = 0; }
  if (py > BOUNDS.y) { py = BOUNDS.y; vy = 0; }

  flyShip(px, py, vx, vy, t);
  updateFlightCamera(dt, t, px, py, vx, vy, look);
}

const _aim = new THREE.Vector3();

function fire(dt) {
  fireCool -= dt;
  // Hands off the gun while the pilot is turned round working a bench.
  // That is the cost of leaving the controls, and it is what makes
  // choosing the moment to craft or patch an actual decision.
  if (stationActive()) return;
  if (!readFire() || fireCool > 0) return;

  let rate = Math.max(
    GUN.minCooldown,
    GUN.baseCooldown - (S.gunLevel - 1) * GUN.cooldownPerLevel
  );
  // A jammed gun still fires, it just labours. Taking the gun away entirely
  // would leave a child with nothing to do but wait.
  if (leg.gunDown > 0) rate *= GUN.jamFactor;
  fireCool = rate;

  // In the cockpit the gun follows the pilot's eye, so where you look is
  // where you shoot. In chase view it fires straight down the hull.
  if (S.view === 'cockpit' && CAMERA.look.fireAlongLook) {
    _aim.copy(lookDirection());
  } else {
    _aim.set(0, 0, -1);
  }

  // Start the slug just clear of the nose so it is never spawned inside
  // the ship's own geometry.
  const mx = px + GUN.muzzle.x + _aim.x * GUN.muzzleStandoff;
  const my = py + GUN.muzzle.y + _aim.y * GUN.muzzleStandoff;
  const mz = GUN.muzzle.z + _aim.z * GUN.muzzleStandoffZ;

  spawnSlug(mx, my, mz, _aim);
  emit('gun:fire', { x: mx, y: my, z: mz, level: S.gunLevel, jammed: leg.gunDown > 0 });
}

/* ============================================================
   SPAWNING
   ============================================================ */

function streamOre(dt) {
  // New ore arrives because the ship is flying into it. Parked, the field
  // she is already in is all there is, which is why the cap matters.
  if (speed <= 0 || rocks.length >= ROCKS.maxLive) return;
  leg.rockTimer -= dt;
  if (leg.rockTimer <= 0) {
    spawnRock();
    leg.rockTimer = ROCKS.spawnMin + Math.random() * (ROCKS.spawnMax - ROCKS.spawnMin);
  }
}

function scheduleWaves(dt) {
  // No wave may be launched once the dock is in reach, or the run cannot end.
  if (leg.active || leg.wave >= leg.maxWaves || leg.dist >= LEG.distance) return;

  const before = leg.countdown;
  leg.countdown -= dt;

  if (before > LEG.waveWarnAt && leg.countdown <= LEG.waveWarnAt) {
    emit('wave:warn', { wave: leg.wave + 1 });
  }
  if (leg.countdown <= 0) startWave();
}

/* ============================================================
   ENTITIES
   ============================================================ */

/** Scratch for swept tests. Reused every frame, never allocated in the loop. */
const _prev = new THREE.Vector3();
const _hitPos = new THREE.Vector3();

/** @returns {boolean} true if the leg ended and the frame must bail out */
function updateRocks(dt, FWD, t) {
  pulseRockDanger(t);

  for (let i = rocks.length - 1; i >= 0; i--) {
    const o = rocks[i];
    const u = o.userData;

    _prev.copy(o.position);
    o.position.z += FWD;
    o.rotation.x += u.spin.x * dt;
    o.rotation.y += u.spin.y * dt;

    if (o.position.z > ROCKS.despawnZ) {
      despawn(o); rocks.splice(i, 1);
      continue;
    }

    // A chunk that is lined up with the ship lights up. Chunks do not move in
    // x or y, so this tracks live as the player steers, which turns it into an
    // instruction rather than a warning: get out of the way.
    const dx = o.position.x - px;
    const dy = o.position.y - py;
    const onLine = o.position.z > ROCKS.warnZ &&
      o.position.z < COLLISION.slabFar &&
      (dx * dx + dy * dy) < u.warnR * u.warnR;
    setRockDanger(o, onLine);

    if (onLine && !leg.rockWarned) {
      leg.rockWarned = true;
      emit('rock:near', { ore: u.ore, pos: o.position.clone() });
    }

    if (sweptHitShip(_prev, o.position, u.hitR)) {
      // The hull shoulders through a cluster. Without this a single bad drift
      // through three chunks costs a third of the ship.
      const bites = leg.rockGrace <= 0;

      _hitPos.copy(o.position);
      puff(o.position, ORE[u.ore].col, FX.puffRockCrash);
      emit('rock:crash', { ore: u.ore, pos: o.position.clone(), damaged: bites });
      despawn(o); rocks.splice(i, 1);

      if (bites) {
        leg.rockGrace = ROCKS.crashGrace;
        if (damage(ROCKS.crashDamage, 'rock', _hitPos)) return true;
      }
    }
  }
  return false;
}

/** @returns {boolean} true if the leg ended */
function updateFoes(dt, t, FWD) {
  for (let i = foes.length - 1; i >= 0; i--) {
    const o = foes[i];
    const u = o.userData;
    const cfg = FOES[u.kind];

    if (u.fleeing) {
      o.position.z += FOES.fleeSpeed * dt;
      o.position.y += FOES.fleeRise * dt;
      o.rotation.z += dt * FOES.fleeSpin;
      if (o.position.z > FOES.despawnZ + FOES.fleeDespawnPad) {
        despawn(o); foes.splice(i, 1);
      }
      continue;
    }

    // A grabber on the hull is its own little scene and skips everything else.
    if (u.latched > 0) {
      if (updateLatched(o, dt)) return true;
      continue;
    }

    if (u.kind === 'hauler') {
      if (updateHauler(o, dt, t)) return true;
      continue;
    }

    _prev.copy(o.position);

    // Closing is the player's motion plus the hostile's own engines, floored
    // so a stopped ship is still something they can reach.
    o.position.z += Math.max(speed * cfg.closeSpeed, cfg.minClose || 0) * dt;

    if (u.kind === 'grabber') {
      // It comes in from the flank and only turns for the ship late, weaving
      // as it comes. Flying straight at the player from the moment it spawns
      // is flying straight down the barrel, which is why the latch below never
      // used to happen: every grabber died on the approach.
      const G = FOES.grabber;
      const closing = o.position.z > G.trackFromZ;
      const weave = Math.sin(t * G.weaveRate + u.phase) * G.weaveAmp;
      const aimX = closing ? px + weave * G.weaveCloseScale : px + weave;
      const pull = closing ? G.track : G.track * G.trackFarScale;
      o.position.x += (aimX - o.position.x) * pull * dt;
      o.position.y += (py - o.position.y) * G.track * dt;
    } else {
      o.position.x += (px - o.position.x) * cfg.track * dt;
      o.position.y += (py - o.position.y) * cfg.track * dt;
    }

    o.position.y += Math.sin(t * FOES.bobRate + u.phase) * FOES.bobAmp * dt;
    o.rotation.z += dt * cfg.spin;

    if (u.kind === 'stinger') stingerGun(o, u, dt);

    if (sweptHitShip(_prev, o.position, SHIP.hitRadius + u.r)) {
      if (u.kind === 'grabber') {
        // It does not steal on contact any more. It grabs hold, and for one
        // second the player can shoot it off. That second is the whole point.
        // The shell that got it here opens to grab, so it is soft now: the
        // approach armour never carries into the window it is meant to create.
        u.latched = FOES.grabber.latchSeconds;
        u.hp = Math.min(u.hp, FOES.grabber.latchHp);
        u.latchAngle = Math.atan2(o.position.y - py, o.position.x - px);
        setGrabberLatched(o, true);
        emit('grabber:latch', {
          pos: o.position.clone(),
          seconds: FOES.grabber.latchSeconds
        });
        continue;
      }

      const pos = o.position.clone();
      _hitPos.copy(o.position);
      puff(o.position, 0xff8a5c, FX.puffRam);
      despawn(o); foes.splice(i, 1);
      leg.alive--;
      emit('foe:die', { kind: u.kind, pos });

      if (damage(FOES.stinger.ramDamage, 'ram', _hitPos)) return true;
      if (leg.alive <= 0) waveCleared();
      continue;
    }

    if (o.position.z > FOES.despawnZ) {
      despawn(o); foes.splice(i, 1);
      leg.alive--;
      emit('foe:escape', { kind: u.kind });
      if (leg.alive <= 0) waveCleared();
    }
  }
  return false;
}

/**
 * A stinger's gun, which announces itself before it goes off.
 *
 * Three things have to be true for a shot to be fair to a ten year old, and
 * only the third one is about the bolt:
 *
 *   1. It is fired from far enough away to leave time to react. Under
 *      `fireBeyondZ` a stinger holds fire and closes instead.
 *   2. It is TELEGRAPHED. The eye lights and the ship holds its aim for
 *      `aimSeconds` before anything leaves the muzzle. A bolt that simply
 *      appears cannot be dodged however slowly it flies, because by the time
 *      the player knows about it, it is already on its way.
 *   3. It travels slowly enough to be got out of the way of.
 *
 * The aim is taken at the moment the shot goes, not when the eye lights, so
 * moving during the wind up is what actually saves you. Standing still and
 * watching the light is not a dodge.
 *
 * @param {THREE.Group} o @param {Object} u its userData @param {number} dt
 */
function stingerGun(o, u, dt) {
  const S_ = FOES.stinger;
  const inRange = o.position.z < S_.fireBeyondZ;

  if (u.aiming > 0) {
    // Once it has committed it fires, even if the player has since closed the
    // range. Cancelling here would make charging straight at a stinger the
    // safest thing in the game.
    u.aiming -= dt;
    if (u.aiming > 0) return;
    u.aiming = 0;
    setFoeAiming(o, false);
    spawnBolt(o, px, py);
    emit('bolt:fire', { kind: 'stinger', pos: o.position.clone() });
    u.cool = S_.fireCoolMin + Math.random() * (S_.fireCoolMax - S_.fireCoolMin);
    return;
  }

  u.cool -= dt;
  if (u.cool > 0 || !inRange) return;

  u.aiming = S_.aimSeconds;
  setFoeAiming(o, true);
  emit('foe:aim', { kind: 'stinger', pos: o.position.clone(), seconds: S_.aimSeconds });
}

/**
 * A grabber riding the hull.
 *
 * It clings just ahead of the nose at a fixed angle, well inside the gun's
 * hit radius, so firing straight ahead in chase view connects and in the
 * cockpit the player only has to look at it.
 *
 * @param {THREE.Group} o
 * @param {number} dt
 * @returns {boolean} true if the leg ended
 */
function updateLatched(o, dt) {
  const u = o.userData;
  const G = FOES.grabber;

  u.latched -= dt;
  o.position.set(
    px + Math.cos(u.latchAngle) * G.latchRadius,
    py + Math.sin(u.latchAngle) * G.latchRadius,
    G.latchZ
  );
  o.rotation.z += dt * G.latchSpin;

  if (u.latched > 0) return false;

  // Time is up. It takes what it came for and peels off.
  u.latched = 0;
  u.fleeing = true;
  setGrabberLatched(o, false);
  leg.alive--;

  const pos = o.position.clone();
  _hitPos.copy(o.position);
  if (steal(pos, _hitPos)) return true;

  if (leg.alive <= 0) waveCleared();
  return false;
}

/**
 * The hauler. It holds station ahead of the ship and shells it, and the only
 * thing that hurts it is the drive pod glowing on its flank.
 *
 * It never rams and it never chases, so it cannot corner anybody. If it is
 * still up when the dock comes into reach it breaks off, which means a player
 * who cannot beat it still finishes the run and still gets paid.
 *
 * @param {THREE.Group} o
 * @param {number} dt @param {number} t
 * @returns {boolean} true if the leg ended
 */
function updateHauler(o, dt, t) {
  const u = o.userData;
  const H = FOES.hauler;

  // It is guaranteed its window. leg.breakOff is set when the wave launches,
  // and the leg cannot end before it, so a hauler can no longer be announced
  // and then snatched away before the player has seen it.
  if (leg.t >= leg.breakOff) {
    u.fleeing = true;
    leg.boss = null;
    leg.bossReady = false;
    leg.alive--;
    emit('foe:escape', { kind: 'hauler' });
    if (leg.alive <= 0) waveCleared();
    return false;
  }

  o.position.z += (H.holdZ - o.position.z) * H.approachRate * dt;
  o.position.x = u.baseX + Math.sin(t * H.driftRate * Math.PI * 2 + u.phase) * H.driftX;
  o.position.y = u.baseY +
    Math.sin(t * H.driftRate * H.driftRateY * Math.PI * 2 + u.phase) * H.driftY;

  // The wave bar only calls it out once it is close enough to see. The fog is
  // opaque well before the spawn point, so announcing it any earlier points
  // the player at a wall of cloud.
  if (!leg.bossReady && o.position.z > H.onStationZ) leg.bossReady = true;

  // Cached once a frame so every slug can test against it without walking the
  // scene graph again.
  u.weak.getWorldPosition(u.weakPos);
  pulseHaulerWeak(t, u.hp / u.hpMax);

  u.cool -= dt;
  if (u.cool <= 0) {
    for (let s = 0; s < H.salvo; s++) spawnBolt(o, px, py, H.salvoSpread);
    emit('bolt:fire', { kind: 'hauler', pos: o.position.clone() });
    u.cool = H.fireCoolMin + Math.random() * (H.fireCoolMax - H.fireCoolMin);
  }
  return false;
}

/**
 * Player slugs.
 *
 * Cannot end the leg, so it returns nothing. Do not add anything here that
 * calls damage() without changing that.
 *
 * @param {number} dt
 */
function updateSlugs(dt) {
  const step = GUN.slugSpeed * dt;

  for (let i = slugs.length - 1; i >= 0; i--) {
    const o = slugs[i];
    const u = o.userData;

    u.prev.copy(o.position);
    o.position.addScaledVector(u.dir, step);
    u.travelled += step;

    // Range limited rather than plane limited, because a slug fired sideways
    // out of the cockpit would otherwise live forever.
    if (u.travelled > GUN.slugRange) {
      despawn(o); slugs.splice(i, 1);
      continue;
    }

    // Whatever the slug reached FIRST along the segment wins, chunk or
    // hostile. Resolving chunks before the hostile list was tested at all gave
    // every hostile a dead zone behind it the length of one frame's travel,
    // nine and a half units at the worst frame step, and it was worst on
    // exactly the slow phone the swept test exists to serve.
    let hitRock = -1, hitRockT = 2;
    for (let j = rocks.length - 1; j >= 0; j--) {
      const r = rocks[j];
      const rad = r.userData.r + GUN.slugRockPad;
      if (segDistSq(u.prev, o.position, r.position) < rad * rad && segT < hitRockT) {
        hitRockT = segT;
        hitRock = j;
      }
    }

    let hitFoe = -1, hitFoeT = 2, hitWeak = false;
    for (let j = foes.length - 1; j >= 0; j--) {
      const f = foes[j];
      const fu = f.userData;
      if (fu.fleeing) continue;

      if (fu.kind === 'hauler') {
        // The pod is the only thing worth hitting. Anywhere else the slug
        // clangs off the plating and dies, which is how the lesson lands.
        if (segDistSq(u.prev, o.position, fu.weakPos) < GUN.slugWeakRadius * GUN.slugWeakRadius) {
          if (segT < hitFoeT) { hitFoeT = segT; hitFoe = j; hitWeak = true; }
        } else if (segDistSq(u.prev, o.position, f.position) < fu.r * fu.r) {
          if (segT < hitFoeT) { hitFoeT = segT; hitFoe = j; hitWeak = false; }
        }
        continue;
      }

      if (segDistSq(u.prev, o.position, f.position) < GUN.slugFoeRadius * GUN.slugFoeRadius) {
        if (segT < hitFoeT) { hitFoeT = segT; hitFoe = j; hitWeak = false; }
      }
    }

    // A chunk only shields a hostile when it really is in front of it.
    if (hitRock >= 0 && hitRockT <= hitFoeT) {
      const r = rocks[hitRock];
      mine(r);
      despawn(r); rocks.splice(hitRock, 1);
      despawn(o); slugs.splice(i, 1);
      continue;
    }

    if (hitFoe >= 0) {
      hitHostile(hitFoe, hitWeak, o.position);
      despawn(o); slugs.splice(i, 1);
    }
  }
}

/**
 * Land a slug on a hostile.
 * @param {number} j index into foes
 * @param {boolean} weak did it find a hauler's drive pod
 * @param {THREE.Vector3} at where the slug was
 */
function hitHostile(j, weak, at) {
  const f = foes[j];
  const u = f.userData;

  if (u.kind === 'hauler' && !weak) {
    // Armour. No damage, but it has to make a noise or it reads as a bug.
    puff(at, FOES.hauler.clangColour, FX.puffFoeHit);
    emit('foe:hit', { kind: 'hauler', pos: at.clone(), hp: u.hp, blocked: true });
    return;
  }

  u.hp--;
  puff(at, 0xbdf5d8, FX.puffFoeHit);
  emit('foe:hit', { kind: u.kind, pos: at.clone(), hp: u.hp, blocked: false });

  if (u.hp > 0) return;

  const pos = f.position.clone();
  puff(f.position, 0xff8a5c, u.kind === 'hauler' ? FOES.hauler.dieBurst : FX.puffFoeDie);

  // Shot off the hull with nothing to show for it. This is the save, and it
  // deserves its own event so it can be celebrated properly.
  if (u.latched > 0) emit('grabber:shakeoff', { pos });

  emit('foe:die', { kind: u.kind, pos });
  S.stats.hostilesDowned++;
  leg.downed++;

  if (u.kind === 'hauler') {
    // The hold splits open. Free ore, right where the player is already
    // pointing, which is the reward for winning the fight.
    const H = FOES.hauler;
    for (let k = 0; k < H.dropRocks; k++) {
      spawnRock(
        f.position.x + (Math.random() - 0.5) * H.dropSpreadX,
        f.position.y + (Math.random() - 0.5) * H.dropSpreadY,
        f.position.z + (Math.random() - 0.5) * H.dropSpreadZ
      );
    }
    leg.boss = null;
  }

  despawn(f); foes.splice(j, 1);
  leg.alive--;
  if (leg.alive <= 0) waveCleared();
}

/** @returns {boolean} true if the leg ended */
function updateBolts(dt) {
  const step = FOES.bolt.speed * dt;

  for (let i = bolts.length - 1; i >= 0; i--) {
    const o = bolts[i];
    const u = o.userData;

    u.prev.copy(o.position);
    o.position.addScaledVector(u.dir, step);

    if (o.position.z > FOES.bolt.despawnZ || o.position.z < FOES.bolt.maxRangeZ) {
      despawn(o); bolts.splice(i, 1);
      continue;
    }

    // A bolt covers three units in a bad frame, so it is tested against the
    // line it flew rather than the point it landed on.
    if (sweptHitShip(u.prev, o.position, SHIP.hitRadius + FOES.bolt.hitRadius)) {
      _hitPos.copy(o.position);
      puff(o.position, 0xff5a3c, FX.puffBolt);
      despawn(o); bolts.splice(i, 1);
      if (damage(FOES.bolt.damage, 'bolt', _hitPos)) return true;
    }
  }
  return false;
}

function updatePuffs(dt, FWD) {
  for (let i = puffs.length - 1; i >= 0; i--) {
    const o = puffs[i];
    const u = o.userData;
    u.life -= dt;

    // Positions and velocities are both flat float arrays on a pooled burst,
    // so this walks two buffers and allocates nothing.
    const pos = o.geometry.attributes.position;
    const arr = pos.array;
    const vel = u.vel;
    const n = u.count * 3;
    for (let k = 0; k < n; k += 3) {
      arr[k] += vel[k] * dt;
      arr[k + 1] += vel[k + 1] * dt;
      arr[k + 2] += vel[k + 2] * dt + FWD;
    }
    pos.needsUpdate = true;
    o.material.opacity = Math.max(0, u.life / FX.puffLife);

    if (u.life <= 0) { despawn(o); puffs.splice(i, 1); }
  }
}

/* ============================================================
   COLLISION
   ============================================================ */

/**
 * Where along the last segment test the closest approach happened, 0 to 1.
 * Written by `segDistSq`, read immediately after. Module scoped so the test
 * can return a number without allocating a result object per call, and there
 * are thousands of these calls a second.
 */
let segT = 0;

/**
 * Squared distance from a point to the segment a to b.
 * @param {THREE.Vector3} a @param {THREE.Vector3} b @param {THREE.Vector3} p
 * @returns {number}
 */
function segDistSq(a, b, p) {
  const abx = b.x - a.x, aby = b.y - a.y, abz = b.z - a.z;
  const apx = p.x - a.x, apy = p.y - a.y, apz = p.z - a.z;
  const denom = abx * abx + aby * aby + abz * abz;

  let t = denom > 1e-9 ? (apx * abx + apy * aby + apz * abz) / denom : 0;
  if (t < 0) t = 0; else if (t > 1) t = 1;
  segT = t;

  const cx = a.x + abx * t - p.x;
  const cy = a.y + aby * t - p.y;
  const cz = a.z + abz * t - p.z;
  return cx * cx + cy * cy + cz * cz;
}

/**
 * Does a moving hazard touch the ship this frame.
 *
 * The ship is modelled as a vertical column at (px, py) spanning the collision
 * slab in z, and the hazard as the segment it covered this frame rather than
 * the point it happened to land on. The segment is clipped to the slab first,
 * then the closest approach in x and y decides the hit.
 *
 * This is what stops a fast bolt or a fast slug from stepping straight over
 * the player between two frames.
 *
 * @param {THREE.Vector3} prev where it was
 * @param {THREE.Vector3} pos  where it is
 * @param {number} rad
 * @param {number} [scale] squared radius scale, defaults to COLLISION.forgiveness
 * @returns {boolean}
 */
export function sweptHitShip(prev, pos, rad, scale) {
  const dz = pos.z - prev.z;
  let t0 = 0, t1 = 1;

  if (Math.abs(dz) < 1e-6) {
    if (prev.z < COLLISION.slabNear || prev.z > COLLISION.slabFar) return false;
  } else {
    let ta = (COLLISION.slabNear - prev.z) / dz;
    let tb = (COLLISION.slabFar - prev.z) / dz;
    if (ta > tb) { const swap = ta; ta = tb; tb = swap; }
    t0 = ta > 0 ? ta : 0;
    t1 = tb < 1 ? tb : 1;
    if (t0 > t1) return false;
  }

  const ax = prev.x + (pos.x - prev.x) * t0;
  const ay = prev.y + (pos.y - prev.y) * t0;
  const bx = prev.x + (pos.x - prev.x) * t1;
  const by = prev.y + (pos.y - prev.y) * t1;

  const abx = bx - ax, aby = by - ay;
  const denom = abx * abx + aby * aby;
  let t = denom > 1e-9 ? ((px - ax) * abx + (py - ay) * aby) / denom : 0;
  if (t < 0) t = 0; else if (t > 1) t = 1;

  const cx = ax + abx * t - px;
  const cy = ay + aby * t - py;
  const s = scale === undefined ? COLLISION.forgiveness : scale;
  return (cx * cx + cy * cy) < rad * rad * s;
}

/* ============================================================
   INTERACTIONS
   ============================================================ */

/** @param {THREE.Mesh} rock */
function mine(rock) {
  const key = rock.userData.ore;
  const got = Math.min(rock.userData.yield, holdFree());

  if (got > 0) {
    // Space again, so the next fill is worth calling out immediately.
    leg.holdWasFull = false;
    S.ore[key] += got;
    S.stats.oreMined += got;
    leg.oreMined += got;
    puff(rock.position, ORE[key].col, FX.puffRockMine);
    emit('rock:mine', { ore: key, amount: got, pos: rock.position.clone() });
  } else {
    puff(rock.position, ROCKS.fullColour, FX.puffFoeHit);
    // Said at once when the hold fills, then only now and then. Once full,
    // every chunk mined reports it, so a wreck shedding five loads used to
    // fire five identical toasts that overwrote each other as the reward for
    // winning the fight, and the rest of the leg was a toast every second.
    if (!leg.holdWasFull || leg.holdFullCool <= 0) {
      leg.holdWasFull = true;
      leg.holdFullCool = ROCKS.holdFullQuiet;
      emit('hold:full', { ore: key, pos: rock.position.clone() });
    }
  }
}

/**
 * A grabber finished its wind up and took something.
 * @param {THREE.Vector3} pos cloned, for the event
 * @param {THREE.Vector3} hitPos scratch, for the damage event
 * @returns {boolean} true if this ended the leg
 */
function steal(pos, hitPos) {
  const oreOptions = Object.keys(S.ore).filter(k => S.ore[k] > 0);

  if (oreOptions.length) {
    const k = oreOptions[(Math.random() * oreOptions.length) | 0];
    const amt = Math.min(S.ore[k], FOES.grabber.stealMax);
    S.ore[k] -= amt;
    emit('grabber:steal', { kind: 'ore', ore: k, amount: amt, pos });
    return false;
  }

  // Never the contract's crates. The mid flight workbench drains the hold, so
  // the pilot who works it hardest is the one whose only cargo is crates, and
  // losing the contract crate to a coin flip loses a leg they could not have
  // saved. The economy owns that rule, this only obeys it.
  const gk = stealableGood();
  if (gk) {
    S.goods[gk]--;
    emit('grabber:steal', { kind: 'good', good: gk, amount: 1, pos });
    return false;
  }

  // Nothing aboard it is allowed to carry off, so it takes it out on the hull.
  // This can end the leg, and the boolean has to survive all the way up.
  emit('grabber:steal', { kind: 'nothing', amount: 0, pos });
  return damage(FOES.grabber.emptyHandedDamage, 'grab', hitPos);
}

/** @param {boolean} crashed */
function end(crashed) {
  if (onEnd) onEnd(crashed);
}
