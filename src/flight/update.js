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
 */

import * as THREE from 'three';
import {
  LEG, BOUNDS, SHIP, GUN, ROCKS, FOES, COLLISION, ORE, FX, CAMERA
} from '../data.js';
import { S, holdFree } from '../state.js';
import { emit } from '../bus.js';
import {
  rocks, foes, bolts, slugs, puffs,
  spawnRock, spawnSlug, spawnBolt, puff, despawn
} from '../scene/entities.js';
import { flyShip, muzzle } from '../scene/ship.js';
import { updateFlightCamera, lookDirection, resetLook } from '../scene/camera.js';
import { updateCockpit } from '../scene/cockpit.js';
import { leg, startWave, waveCleared } from './leg.js';
import { readSteering, readFire, readLook } from './input.js';

/** Player position and velocity inside the steering box. */
export let px = 0, py = 0, vx = 0, vy = 0;

let fireCool = 0;

/** Callback invoked when the leg should end. Set by main. @type {(crashed:boolean)=>void} */
let onEnd = null;

/** @param {(crashed:boolean)=>void} fn */
export function setLegEndHandler(fn) { onEnd = fn; }

/** Reset the player to the centre of the box. Called on cast off. */
export function resetFlight() {
  px = py = vx = vy = 0;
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

  const FWD = LEG.forwardSpeed * dt;

  steer(dt, t);
  fire(dt);
  streamOre(dt);
  scheduleWaves(dt);

  if (updateRocks(dt, FWD)) return;
  if (updateFoes(dt, t, FWD)) return;
  updateSlugs(dt);
  if (updateBolts(dt)) return;
  updatePuffs(dt, FWD);

  updateCockpit(t, leg, vx);

  if (leg.t >= leg.len && !leg.active) end(false);
}

/* ============================================================
   PLAYER
   ============================================================ */

function steer(dt, t) {
  const { ax, ay } = readSteering(px, py);
  const look = readLook();

  vx += ax * SHIP.accelX * dt;
  vy += ay * SHIP.accelY * dt;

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
  if (!readFire() || fireCool > 0) return;

  const rate = GUN.baseCooldown - (S.gunLevel - 1) * GUN.cooldownPerLevel;
  fireCool = Math.max(GUN.minCooldown, rate);

  // In the cockpit the gun follows the pilot's eye, so where you look is
  // where you shoot. In chase view it fires straight down the hull.
  if (S.view === 'cockpit' && CAMERA.look.fireAlongLook) {
    _aim.copy(lookDirection());
  } else {
    _aim.set(0, 0, -1);
  }

  // Start the slug just clear of the nose so it is never spawned inside
  // the ship's own geometry.
  const mx = px + GUN.muzzle.x + _aim.x * 2.4;
  const my = py + GUN.muzzle.y + _aim.y * 2.4;
  const mz = GUN.muzzle.z + _aim.z * 0.6;

  spawnSlug(mx, my, mz, _aim);
  emit('gun:fire', { x: mx, y: my, z: mz, level: S.gunLevel });
}

/* ============================================================
   SPAWNING
   ============================================================ */

function streamOre(dt) {
  leg.rockTimer -= dt;
  if (leg.rockTimer <= 0) {
    spawnRock();
    leg.rockTimer = ROCKS.spawnMin + Math.random() * (ROCKS.spawnMax - ROCKS.spawnMin);
  }
}

function scheduleWaves(dt) {
  if (leg.active || leg.wave >= leg.maxWaves) return;
  leg.countdown -= dt;
  if (leg.countdown <= 0) startWave();
}

/* ============================================================
   ENTITIES
   ============================================================ */

/** @returns {boolean} true if the leg ended and the frame must bail out */
function updateRocks(dt, FWD) {
  for (let i = rocks.length - 1; i >= 0; i--) {
    const o = rocks[i];
    const u = o.userData;

    o.position.z += FWD;
    o.rotation.x += u.spin.x * dt;
    o.rotation.y += u.spin.y * dt;

    if (o.position.z > ROCKS.despawnZ) {
      despawn(o); rocks.splice(i, 1);
      continue;
    }

    if (hitShip(o, ROCKS.shipHitRadius)) {
      puff(o.position, ORE[u.ore].col, FX.puffRockCrash);
      emit('rock:crash', { ore: u.ore, pos: o.position.clone() });
      despawn(o); rocks.splice(i, 1);
      if (damage(ROCKS.crashDamage, 'rock')) return true;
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
      o.position.z += 140 * dt;
      o.position.y += 20 * dt;
      if (o.position.z > FOES.despawnZ + 10) { despawn(o); foes.splice(i, 1); }
      continue;
    }

    o.position.z += FWD * cfg.closeSpeed;
    o.position.x += (px - o.position.x) * cfg.track * dt;
    o.position.y += (py - o.position.y) * cfg.track * dt + Math.sin(t * 3 + u.phase) * 2 * dt;
    o.rotation.z += dt * (u.kind === 'grabber' ? 2.2 : 0.6);

    if (u.kind === 'stinger') {
      u.cool -= dt;
      if (u.cool <= 0 && o.position.z < FOES.stinger.fireBeyondZ) {
        spawnBolt(o, px, py);
        emit('bolt:fire', { pos: o.position.clone() });
        u.cool = FOES.stinger.fireCoolMin +
          Math.random() * (FOES.stinger.fireCoolMax - FOES.stinger.fireCoolMin);
      }
    }

    if (hitShip(o, cfg.hitRadius)) {
      const pos = o.position.clone();
      puff(o.position, 0xff8a5c, FX.puffRam);
      despawn(o); foes.splice(i, 1);
      leg.alive--;

      if (u.kind === 'grabber') {
        // A grab can itself end the leg, when the hold is empty and the
        // grabber takes it out on the hull instead.
        if (steal(pos)) return true;
      } else {
        emit('foe:die', { kind: u.kind, pos });
        if (damage(FOES.stinger.ramDamage, 'ram')) return true;
      }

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

function updateSlugs(dt) {
  const step = GUN.slugSpeed * dt;

  for (let i = slugs.length - 1; i >= 0; i--) {
    const o = slugs[i];
    o.position.addScaledVector(o.userData.dir, step);
    o.userData.travelled += step;

    // Range limited rather than plane limited, because a slug fired sideways
    // out of the cockpit would otherwise live forever.
    if (o.userData.travelled > GUN.slugRange) {
      despawn(o); slugs.splice(i, 1);
      continue;
    }

    let consumed = false;

    // Rocks first, so a chunk in front of a hostile shields it.
    for (let j = rocks.length - 1; j >= 0; j--) {
      const r = rocks[j];
      if (o.position.distanceTo(r.position) < r.userData.r + GUN.slugRockPad) {
        mine(r);
        despawn(r); rocks.splice(j, 1);
        consumed = true;
        break;
      }
    }

    if (!consumed) {
      for (let j = foes.length - 1; j >= 0; j--) {
        const f = foes[j];
        if (f.userData.fleeing) continue;
        if (o.position.distanceTo(f.position) >= GUN.slugFoeRadius) continue;

        f.userData.hp--;
        puff(o.position, 0xbdf5d8, FX.puffFoeHit);
        emit('foe:hit', { kind: f.userData.kind, pos: o.position.clone(), hp: f.userData.hp });

        if (f.userData.hp <= 0) {
          const pos = f.position.clone();
          puff(f.position, 0xff8a5c, FX.puffFoeDie);
          emit('foe:die', { kind: f.userData.kind, pos });
          S.stats.hostilesDowned++;
          leg.downed++;
          despawn(f); foes.splice(j, 1);
          leg.alive--;
          if (leg.alive <= 0) waveCleared();
        }
        consumed = true;
        break;
      }
    }

    if (consumed) { despawn(o); slugs.splice(i, 1); }
  }
}

/** @returns {boolean} true if the leg ended */
function updateBolts(dt) {
  for (let i = bolts.length - 1; i >= 0; i--) {
    const o = bolts[i];
    o.userData.prev.copy(o.position);
    o.position.addScaledVector(o.userData.dir, FOES.bolt.speed * dt);

    if (o.position.z > FOES.bolt.despawnZ || o.position.z < FOES.bolt.maxRangeZ) {
      despawn(o); bolts.splice(i, 1);
      continue;
    }

    if (hitShip(o, FOES.bolt.hitRadius)) {
      puff(o.position, 0xff5a3c, FX.puffBolt);
      despawn(o); bolts.splice(i, 1);
      if (damage(FOES.bolt.damage, 'bolt')) return true;
    }
  }
  return false;
}

function updatePuffs(dt, FWD) {
  for (let i = puffs.length - 1; i >= 0; i--) {
    const o = puffs[i];
    const u = o.userData;
    u.life -= dt;

    const pos = o.geometry.attributes.position;
    for (let k = 0; k < u.vel.length; k++) {
      pos.array[k * 3] += u.vel[k].x * dt;
      pos.array[k * 3 + 1] += u.vel[k].y * dt;
      pos.array[k * 3 + 2] += u.vel[k].z * dt + FWD;
    }
    pos.needsUpdate = true;
    o.material.opacity = Math.max(0, u.life / FX.puffLife);

    if (u.life <= 0) { despawn(o); puffs.splice(i, 1); }
  }
}

/* ============================================================
   INTERACTIONS
   ============================================================ */

/**
 * Cheap 2D radial test inside a z slab around the ship.
 * @param {THREE.Object3D} obj
 * @param {number} rad
 * @returns {boolean}
 */
export function hitShip(obj, rad) {
  const z = obj.position.z;
  if (z < COLLISION.slabNear || z > COLLISION.slabFar) return false;
  const dx = obj.position.x - px;
  const dy = obj.position.y - py;
  return (dx * dx + dy * dy) < rad * rad * COLLISION.forgiveness;
}

/** @param {THREE.Mesh} rock */
function mine(rock) {
  const key = rock.userData.ore;
  const got = Math.min(rock.userData.yield, holdFree());

  if (got > 0) {
    S.ore[key] += got;
    S.stats.oreMined += got;
    leg.oreMined += got;
    puff(rock.position, ORE[key].col, FX.puffRockMine);
    emit('rock:mine', { ore: key, amount: got, pos: rock.position.clone() });
  } else {
    puff(rock.position, 0x888888, 12);
    emit('hold:full', { ore: key, pos: rock.position.clone() });
  }
}

/**
 * A grabber reached the ship.
 * @param {THREE.Vector3} pos
 * @returns {boolean} true if this ended the leg
 */
function steal(pos) {
  const oreOptions = Object.keys(S.ore).filter(k => S.ore[k] > 0);

  if (oreOptions.length) {
    const k = oreOptions[(Math.random() * oreOptions.length) | 0];
    const amt = Math.min(S.ore[k], FOES.grabber.stealMax);
    S.ore[k] -= amt;
    emit('grabber:steal', { kind: 'ore', ore: k, amount: amt, pos });
    return false;
  }

  const goodOptions = Object.keys(S.goods).filter(g => S.goods[g] > 0);
  if (goodOptions.length) {
    const gk = goodOptions[0];
    S.goods[gk]--;
    emit('grabber:steal', { kind: 'good', good: gk, amount: 1, pos });
    return false;
  }

  emit('grabber:steal', { kind: 'nothing', amount: 0, pos });
  return damage(FOES.grabber.emptyHandedDamage, 'grab');
}

/**
 * Apply hull damage.
 * @param {number} n
 * @param {string} source
 * @returns {boolean} true if this ended the leg
 */
export function damage(n, source) {
  S.hull -= n;
  emit('ship:damage', { amount: n, hull: Math.max(0, S.hull), hullMax: S.hullMax, source });

  if (S.hull <= 0) {
    S.hull = 0;
    emit('ship:abort', {});
    end(true);
    return true;
  }
  return false;
}

/** @param {boolean} crashed */
function end(crashed) {
  if (onEnd) onEnd(crashed);
}
