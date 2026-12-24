/**
 * Per frame flight simulation and collision.
 *
 * SHE FLIES THROUGH A WORLD THAT STAYS PUT. Ore, drifters and the dock sit at
 * fixed coordinates in the atmosphere; the ship has a position and a heading
 * and moves among them. See flight/pose.js for why it is that way round.
 *
 * The helm swings the nose, A and D for yaw and W and S for pitch, and the
 * throttle sends her wherever it is pointing. Nothing clamps where she may
 * go: off the straight line to the dock is a real place with real ore in it.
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
  LEG, WIND, DEEP, SHIP, GUN, BEAM, ROCKS, FOES, COLLISION, ORE, ORE_KEYS, FX, CAMERA, AIR, DOCK
} from '../data.js';
import { S, holdFree } from '../state.js';
import { stealableGood } from '../economy.js';
import { emit } from '../bus.js';
import {
  rocks, foes, bolts, slugs, shards,
  spawnRock, spawnSlug, drawSlug, spawnBolt, spawnShards, despawn,
  setRockDanger, pulseRockDanger, setGrabberLatched, pulseBargeWeak, setFoeAiming,
  killBargePod, takeBargeCargo
} from '../scene/entities.js';
import { burst, stepFx } from '../scene/fx.js';
import { ship, flyShip, setHelm } from '../scene/ship.js';
import { updateFlightCamera, lookDirection, eyePosition, resetLook } from '../scene/camera.js';
import { updateCockpit } from '../scene/cockpit.js';
import { leg, startWave, waveCleared, aimLeg } from './leg.js';
import { readSteering, readFire, readBeam, readBeamHeld, readLook, readThrottle, touchActive } from './input.js';
import { shipPos, shipQuat, shipFwd, shipRight, shipUp, resetPose, turnShip, advanceShip, levelShip } from './pose.js';
import { updateNav, bearingOf, wrapPi } from './nav.js';
import { stepSights } from './sights.js';
import { nearestTo, oreAt, dangerAt, windAt, pressureAt, heightOf } from './places.js';
import { fendOff } from './solid.js';

/**
 * How fast she is swinging: yaw and pitch, radians per second.
 *
 * These were a sideways drift when she was pinned in a box. They are turn
 * rates now, and they keep their names because the hull, the camera and the
 * yoke all read them to lean into a turn, which is exactly what they describe.
 */
export let vx = 0, vy = 0;

/** Scratch, reused every frame so the loop never allocates. */
const _rel = new THREE.Vector3();
const _v = new THREE.Vector3();

/** Airspeed, units per second. She starts and ends every leg stopped. */
let speed = 0;

/** Whether the pilot is asking for a climb or a dive this frame. See `levelShip`. */
let pitchHeld = false;

/**
 * The mining beam, as the things that draw it and sound it need to know it.
 *
 * Rewritten in place every frame of a leg by `mineBeam`. `on` is whether the
 * pilot is holding it, `hit` whether it is on a chunk, `from` and `to` its
 * two ends in the world, `progress` how far through the chunk it is (0 to 1),
 * `ore` what kind of chunk, and `full` whether the hold has no room, in which
 * case it is on the stone and cutting nothing.
 */
export const beam = {
  on: false, hit: false, full: false, progress: 0, ore: '',
  from: new THREE.Vector3(), to: new THREE.Vector3()
};
let beamChip = 0;
/** Seconds left of holding her pitch after the beam last had a chunk. */
let beamHold = 0;

let fireCool = 0;

/** Callback invoked when the leg should end. Set by main. @type {(crashed:boolean)=>void} */
let onEnd = null;

/** @param {(crashed:boolean)=>void} fn */
export function setLegEndHandler(fn) { onEnd = fn; }

/** Reset the player to the centre of the box. Called on cast off. */
export function resetFlight() {
  vx = vy = 0;
  speed = 0;
  carried = 0;
  fireCool = 0;
  pitchHeld = false;
  beamHold = 0;
  beamChip = 0;
  beam.on = false; beam.hit = false; beam.full = false; beam.progress = 0;
  resetPose();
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
  updateSystems(dt);
  steer(dt, t);

  // She turns, then flies along where she is now pointing.
  heavyNose();
  turnShip(vx * dt, vy * dt);
  // Then she rights herself: roll always, and her nose once the pilot has
  // let go of climb and dive. Worked out as the share of the lean to take off
  // this frame, so it is the same motion at any frame rate.
  // And not while she is working the beam: not while the pilot is holding
  // it, lining it up, and not for a moment after it last had a chunk. See
  // SHIP.levelPitchBeamHold.
  if (beam.hit || readBeamHeld()) beamHold = SHIP.levelPitchBeamHold;
  else if (beamHold > 0) beamHold -= dt;
  levelShip(
    1 - Math.exp(-SHIP.levelRoll * dt),
    (pitchHeld || beamHold > 0) ? 0 : 1 - Math.exp(-SHIP.levelPitch * dt),
    trim()
  );
  const way = speed;
  advanceShip(speed * dt);
  ride(dt);

  // A dock is solid: see flight/solid.js. What way she had on into it is gone.
  if (leg.dockGrace > 0) leg.dockGrace -= dt;
  const met = fendOff(leg);
  if (met) {
    speed = Math.min(speed, LEG.forwardSpeed * (1 - met.into));
    const hard = met.into * way / LEG.forwardSpeed;
    if (hard > DOCK.solid.bumpAbove && leg.dockGrace <= 0) {
      leg.dockGrace = DOCK.solid.grace;
      burst('clang', met.at, { dir: met.away });
      emit('dock:bump', { pos: met.at.clone(), hard, station: leg.near });
    }
  }

  // The dock is a place. How far it is now is simply how far apart the two
  // points are, which is why turning away from it makes it further off with
  // no code anywhere to say so.
  leg.toGo = leg.dest ? shipPos.distanceTo(leg.dest) : Infinity;
  const nearest = nearestTo(shipPos);
  leg.near = nearest.name;
  leg.nearGap = nearest.gap;
  if (!leg.away && (leg.near !== leg.from || leg.nearGap > LEG.leaveBeyond)) leg.away = true;
  if (sound(dt)) return;
  // Heading, height and the bearing to steer for, worked out once here so the
  // flat HUD and the brass in the cabin read the same figures.
  aimLeg();
  updateNav(leg.aim, speed);

  takeAim();
  fire(dt);
  mineBeam(dt, t);
  streamOre(dt);
  scheduleWaves(dt);

  if (updateRocks(dt, t)) return;
  if (updateFoes(dt, t)) return;
  updateSlugs(dt);
  if (updateBolts(dt)) return;
  // After the hostiles, so that it can count which of them are left.
  stepSights(leg, dt, t, beam);
  stepFx(dt);
  updateShards(dt);

  // This module owns the airspeed, so it hands it straight to the instruments
  // rather than having them import it back and make a cycle of it.
  updateCockpit(t, leg, vx, groundSpeed() / LEG.forwardSpeed);

  // The leg ends when she is at the dock, the sky is clear, and the player has
  // had their few seconds of quiet run in. Without that tail the frame that
  // clears the last wave is also the frame that ends the leg, so the toast and
  // the ledger land together and anything flying away vanishes instead.
  // ANY berth, not only the one she set a course for: a dock is a dock, and
  // she is welcome at all of them. First time she reaches one, note when.
  // Latched: having been there stays true even if she sails on past.
  if (leg.away && leg.nearGap <= LEG.arriveWithin && leg.arrivedAt < 0) {
    leg.arrivedAt = leg.t;
    leg.arrived = leg.near;
  }

  /*
   * GETTING THERE IS ARRIVING. Nothing else has a vote.
   *
   * Mooring used to wait for a clear sky and for the quiet tail after the last
   * wave. There is nearly always a wave up when she reaches the berth, so in
   * practice neither condition was met, the run fell through to a safety valve
   * eighteen seconds later, and what a player saw was flying straight through
   * their own destination and on into empty sky while nothing happened.
   *
   * A short settle so the ledger does not land in the same frame as the dock,
   * and then she is moored. Measured from the moment she first touched the
   * berth, not from where she is now, so flying through at speed still docks
   * her rather than needing a second pass.
   */
  if (leg.arrivedAt >= 0 && leg.t >= leg.arrivedAt + LEG.moorSettle) {
    end(false);
    return;
  }

}

/**
 * Call for a tow: the trip is over and she is back at the berth she left, with
 * everything she was carrying. Nothing else ends a trip but a berth or a
 * wreck, so this is the way home for a pilot who is lost or has had enough.
 *
 * @returns {boolean} false if she is not flying
 */
export function callTow() {
  if (!leg || leg.arrivedAt >= 0) return false;
  leg.towed = true;
  end(true);
  return true;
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
  let want = readThrottle();
  const top = LEG.forwardSpeed;
  // Easing by a rock the finger has the beam on. See BEAM.fingerWay.
  if (want > 0 && beamHold > 0 && fingerMines() && !beam.full && speed > top * BEAM.fingerWay) want = -1;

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

/* ============================================================
   THE AIR SHE IS IN: THE WINDS, THE COUNTRY AND THE DEEP
   ============================================================ */

/**
 * The angle her nose settles at when the pilot lets go of climb and dive: the
 * line to the berth she is bound for, if it is more or less ahead of her, the
 * run of the wind if she is riding one, and the horizon otherwise.
 * @returns {number} radians above the horizon
 */
function trim() {
  if (leg.riding && !leg.via && leg.toGo > WIND.shelter * 2) return Math.asin(windAt(shipPos).way.y) * Math.sign(shipFwd.dot(windAt(shipPos).way));
  if (!leg.aim) return 0;
  const dx = leg.aim.x - shipPos.x, dy = leg.aim.y - shipPos.y, dz = leg.aim.z - shipPos.z;
  if (Math.abs(wrapPi(bearingOf(dx, dz) - bearingOf(shipFwd.x, shipFwd.z))) > SHIP.trimAhead) return 0;
  const line = Math.atan2(dy, Math.max(1, Math.hypot(dx, dz)));
  return Math.max(-SHIP.trimMost, Math.min(SHIP.trimMost, line));
}

/** The helm goes heavy as her nose nears as high or low as it will go. */
function heavyNose() {
  if (shipUp.y <= 0) return;
  const nose = Math.asin(Math.max(-1, Math.min(1, shipFwd.y))) * Math.sign(vy);
  if (nose <= SHIP.noseMost - SHIP.noseHeavy) return;
  vy *= Math.max(0, Math.min(1, (SHIP.noseMost - nose) / SHIP.noseHeavy));
}

/** Her way over the ground with the wind's share in it, units per second. */
let carried = 0;

/** Speed over the ground, wind and all, units per second. @returns {number} */
export function groundSpeed() { return speed + carried; }

/**
 * Be carried by a river of wind, if she is in one.
 *
 * In proportion to the way she has on, so it never takes a stopped ship off
 * the rock she is mining. And only flying more or less along it, when she is
 * also eased toward the middle. Crossing one she goes straight through: a wind
 * that shoved every ship that met it would be a thing to be stuck in and not a
 * thing to use, and four of the short runs cross one.
 */
function ride(dt) {
  const w = windAt(shipPos);
  const under = throttleFrac();
  leg.wind = 0;
  leg.river = w.name;
  carried = 0;
  if (w.strength > 0 && under > 0 && leg.nearGap > WIND.shelter) {
    const share = Math.max(0, Math.min(1, (shipFwd.dot(w.way) - WIND.across) / (WIND.along - WIND.across)));
    const take = w.strength * under * share;
    shipPos.addScaledVector(w.way, WIND.push * take * dt);
    shipPos.addScaledVector(w.off, Math.min(1, WIND.hold * take * dt));
    carried = WIND.push * take;
    leg.wind = w.strength * share;
  }
  // Said on the way in and the way out, with a gap between the two levels and a
  // wait before the second, so that a ship on the edge of it does not chatter.
  leg.slack = leg.wind < 0.15 ? leg.slack + dt : 0;
  if (!leg.riding && leg.wind > 0.5) { leg.riding = true; emit('wind:in', { river: w.name }); }
  else if (leg.riding && leg.slack > AIR.slack) { leg.riding = false; emit('wind:out', { river: w.name }); }
}

/**
 * Whose sky she is in, and how deep.
 * @returns {boolean} true if the pressure ended the trip
 */
function sound(dt) {
  const d = dangerAt(shipPos);
  if (d.level > 0.5 && leg.country !== d.name) { leg.country = d.name; emit('country:in', { name: d.name }); }
  else if (d.level <= 0 && leg.country) { emit('country:out', { name: leg.country }); leg.country = ''; }
  leg.danger = d.level;

  leg.pressure = pressureAt(shipPos);
  const h = heightOf(shipPos);
  if (!leg.deep && h < DEEP.warn) { leg.deep = true; leg.creak = DEEP.slow; emit('deep:in', {}); }
  else if (leg.deep && h > DEEP.ore) { leg.deep = false; emit('deep:out', {}); }
  if (leg.pressure <= 0) return false;
  leg.creak -= dt;
  if (leg.creak > 0) return false;
  leg.creak = DEEP.slow + (DEEP.fast - DEEP.slow) * leg.pressure;
  return damage(1, 'pressure');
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
  if (leg.hitGrace > 0) leg.hitGrace -= dt;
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
 * @param {'rock'|'bolt'|'ram'|'grab'|'pressure'} source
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

/** Is she being flown by finger, and at the rocks and not at her mark. See BEAM.fingerCourse. */
function fingerMines() {
  if (!touchActive || leg.riding) return false;
  if (readThrottle() <= 0 || !leg.dest || !leg.aim) return true;
  _v.copy(leg.aim).sub(shipPos);
  return _v.dot(shipFwd) < Math.cos(BEAM.fingerCourse) * _v.length();
}

const _pull = { x: 0, y: 0 };

/**
 * The little helm that brings her nose onto a rock it is nearly on, for a
 * finger, which cannot be put down as finely as a key can be tapped.
 * @returns {{x:number,y:number}|null} helm to add, shared, or null for no rock
 */
function drawToRock() {
  const H = BEAM.fingerHelp;
  let best = null, least = H.cone;
  for (let i = 0; i < rocks.length; i++) {
    _v.copy(rocks[i].position).sub(_sightFrom);
    const far = _v.length();
    if (far > H.range || far < 1) continue;
    const off = Math.acos(Math.max(-1, Math.min(1, _v.dot(_aim) / far)));
    if (off < least) { least = off; best = rocks[i]; }
  }
  if (!best) return null;
  _v.copy(best.position).sub(_sightFrom).normalize().sub(_aim);
  _pull.x = Math.max(-H.most, Math.min(H.most, -_v.dot(shipRight) * H.pull));
  _pull.y = Math.max(-H.most, Math.min(H.most, _v.dot(shipUp) * H.pull));
  return _pull;
}

function steer(dt, t) {
  let { ax, ay } = readSteering();
  const drawn = readThrottle() > 0 && fingerMines() && drawToRock();
  if (drawn) { ax = Math.max(-1, Math.min(1, ax + drawn.x)); ay = Math.max(-1, Math.min(1, ay + drawn.y)); }
  // Whether she is being asked to climb or dive, for the levelling above.
  pitchHeld = !!drawn || Math.abs(ay) > SHIP.levelPitchBelow;
  setHelm(ax, ay);
  const look = readLook(dt);

  // A coughing engine does not stop the ship, it makes her heavy. The player
  // can still fly, they just cannot swing her about, which is legible the
  // instant they try to come round onto something.
  const thrust = leg.engineDown > 0 ? SHIP.engineSteerFactor : 1;

  // A and D swing the nose, W and S bring it up and down. The helm asks for a
  // RATE of turn, the way a rudder does, and she carries it a little way past
  // the key coming up.
  vx += ax * SHIP.yawAccel * thrust * dt;
  vy += ay * SHIP.pitchAccel * thrust * dt;

  const damp = Math.pow(SHIP.turnDamping, dt * 60);
  vx *= damp;
  vy *= damp;

  // How far she leans into it. From inside a cockpit with no horizon to speak
  // of, the lean is the only thing that makes a turn read as a turn.
  // And how far depends on how fast she is going. See SHIP.bankAtRest.
  const way = throttleFrac();
  const bank = SHIP.bankAtRest + (SHIP.bankAtFull - SHIP.bankAtRest) * way;
  /*
   * INTO the turn. `vx` is positive when her nose is swinging to port, and a
   * positive roll about her own long axis puts her port side down, so the
   * two have the same sign. This carried a minus from the days when `vx` was
   * a sideways slide across a lane and pointed the other way, and ever since
   * she was given a helm she has leaned OUT of every turn she made: turn left
   * and she rolled right. It was slight enough to miss until the lean was
   * made to grow with speed.
   */
  flyShip(vx * SHIP.bankPerYaw * bank, vy * SHIP.tiltPerPitch, t);
  updateFlightCamera(dt, t, vx, vy, look, throttleFrac());
}

const _aim = new THREE.Vector3();
const _sightFrom = new THREE.Vector3();
const _mouth = new THREE.Vector3();

/**
 * Where the tools are pointing, for the reticle.
 *
 * `at` is a place in the world: the far end of the beam while it is on, and
 * otherwise the end of its reach along the line of sight. The reticle is
 * drawn on that place and nowhere else (scene/reticle.js), so the cross and
 * the end of the beam are one point by construction and cannot drift apart.
 */
export const sight = { at: new THREE.Vector3() };

/**
 * A place on her hull, in the world, leaning and bobbing as she does.
 *
 * The hull banks inside the frame she is flown by, so a place worked out from
 * that frame alone came away from the ship in every turn: the beam ran from a
 * point beside its own tube.
 * @param {{ahead:number, below:number}} p
 * @param {THREE.Vector3} out
 */
function onHull(p, out) {
  return out.set(0, -p.below, -p.ahead)
    .applyQuaternion(ship.quaternion).add(ship.position)
    .applyQuaternion(shipQuat).add(shipPos);
}

/**
 * Take aim for the frame: `_aim` is the way the tools point and `_sightFrom`
 * is where that line starts.
 *
 * FROM THE CABIN THE LINE STARTS AT THE PILOT'S EYE. It used to start at the
 * middle of the ship and run parallel to where she was looking, which is a
 * different line: beside the one she sees down, by however far her head is
 * from the middle of the hull. Starting at the eye, the line of sight and the
 * line the beam cuts along are the same line, so whatever is under the cross
 * is what is cut, at any range.
 *
 * From outside there is no eye to sight along and the tools point straight
 * down the hull, as they always have.
 */
function takeAim() {
  if (S.view === 'cockpit' && CAMERA.look.fireAlongLook) {
    _aim.copy(lookDirection());
    _sightFrom.copy(eyePosition());
  } else {
    _aim.copy(shipFwd);
    _sightFrom.copy(shipPos).addScaledVector(_aim, GUN.muzzleStandoff);
  }
  sight.at.copy(_sightFrom).addScaledVector(_aim, BEAM.range);
}

/** Shut the beam off, and say so once. */
function beamOff() {
  if (!beam.on) return;
  beam.on = false; beam.hit = false; beam.full = false; beam.progress = 0;
  emit('beam:stop', {});
}

/**
 * The mining beam.
 *
 * A STRAIGHT LINE THE WAY SHE IS LOOKING, and a chunk is mined by holding
 * that line on it for a few seconds. It does not bend toward anything and it
 * has no scatter: the line has to pass through the stone as it is drawn, give
 * or take the width of the beam. Slip off and the work done so far is kept,
 * so coming back to a half cut chunk finishes it. It takes the nearest chunk
 * on the line, so one can hide behind another, and it does nothing whatever
 * to a hostile.
 *
 * @param {number} dt
 * @param {number} t elapsed seconds
 */
function mineBeam(dt, t) {
  if (!readBeam()) { beamOff(); return; }

  /*
   * The line it CUTS along is the line of sight (see takeAim): from her eye
   * the way she is looking. It is DRAWN from the emitter, which is a place on the
   * ship: under the cabin's chin, where the gun is slung, ahead of and below
   * the dashboard.
   *
   * It used to be drawn from a point worked out from where she was LOOKING,
   * a little below the line of sight. So when the pilot looked up or round,
   * the beginning of the beam came up and round with her eye and hung in the
   * windscreen, attached to nothing. Fixed to the hull, its beginning is
   * always under the deck and behind the console, out of sight, and what she
   * sees is a beam coming up from the ship past the bottom of the glass.
   */
  onHull(BEAM.emitter, beam.from);

  if (!beam.on) { beam.on = true; emit('beam:start', {}); }

  // The nearest chunk the line actually passes through.
  let best = -1, bestAlong = BEAM.range;
  for (let j = rocks.length - 1; j >= 0; j--) {
    const r = rocks[j];
    _v.copy(r.position).sub(_sightFrom);
    const along = _v.dot(_aim);
    if (along <= 0 || along >= bestAlong) continue;
    const off2 = _v.lengthSq() - along * along;
    const grip = r.scale.x * BEAM.grip + BEAM.pad + (touchActive ? BEAM.fingerPad : 0);
    if (off2 < grip * grip) { best = j; bestAlong = along; }
  }

  // Straight out to whatever it reached: the chunk, or the end of its range.
  beam.to.copy(_sightFrom).addScaledVector(_aim, bestAlong);
  // And that is where the reticle goes, so the cross sits on the end of it.
  sight.at.copy(beam.to);

  if (best < 0) {
    beam.hit = false; beam.full = false; beam.progress = 0;
    return;
  }

  const rock = rocks[best];
  const u = rock.userData;
  beam.hit = true;
  beam.ore = u.ore;

  // No room aboard. It still cuts, because a beam that sat on a chunk and
  // did nothing at all read as a beam that was broken: the chunk breaks up
  // the same, and none of it comes home. The beam goes amber for as long as
  // that is so, and `mine` says why when the chunk gives.
  beam.full = holdFree() <= 0;

  // A few seconds of holding it there, fewer as the beam is tuned up at the
  // dock, and a big chunk is a longer hold than a small one.
  const level = Math.max(1, Math.min(BEAM.maxLevel, S.beamLevel || 1));
  const big = (u.size - ROCKS.radiusMin) / Math.max(1e-6, ROCKS.radiusMax - ROCKS.radiusMin);
  const need = BEAM.mineSeconds[level - 1]
    * (BEAM.sizeSpan[0] + (BEAM.sizeSpan[1] - BEAM.sizeSpan[0]) * Math.max(0, Math.min(1, big))) * (u.tough || 1);
  u.cut += dt;
  beam.progress = Math.min(1, u.cut / need);
  rock.scale.setScalar(u.size * (1 - BEAM.shrink * beam.progress));

  beamChip -= dt;
  if (beamChip <= 0) {
    beamChip = BEAM.chipEvery;
    // Off the face it is cutting, back toward her.
    burst('beamChip', beam.to, { colour: ORE[u.ore].col, stone: FX.dust[u.ore], dir: _back.copy(beam.from).sub(beam.to).normalize() });
  }

  // It comes apart as it is cut: a few pieces at a time on the way through.
  const S_ = ROCKS.shards;
  while (u.broke < S_.breakAt.length && beam.progress >= S_.breakAt[u.broke]) {
    u.broke++;
    spawnShards(rock.position, u.ore, u.size, S_.perBreak, 0);
  }

  if (u.cut >= need) {
    // And then all at once. The share that is ore turns for the ship; if
    // there is no room for it, all of it is rubble.
    spawnShards(rock.position, u.ore, u.size, S_.atEnd, beam.full ? 0 : S_.collect);
    mine(rock);
    despawn(rock); rocks.splice(best, 1);
    beam.hit = false; beam.progress = 0;
  }
}

/** Is there a drifter near enough the cross for a finger's gun to be wanted. */
function foeAhead() {
  const F = BEAM.fingerFoe;
  for (let i = 0; i < foes.length; i++) {
    _v.copy(foes[i].position).sub(_sightFrom);
    const far = _v.length();
    if (far < F.range && _v.dot(_aim) > Math.cos(F.cone) * far) return true;
  }
  return false;
}

function fire(dt) {
  fireCool -= dt;
  if (!readFire() || fireCool > 0) return;
  if (fingerMines() && (beam.hit || drawToRock()) && !foeAhead()) return;

  let rate = Math.max(
    GUN.minCooldown,
    GUN.baseCooldown - (S.gunLevel - 1) * GUN.cooldownPerLevel
  );
  // A jammed gun still fires, it just labours.
  if (leg.gunDown > 0) rate *= GUN.jamFactor;
  fireCool = rate;

  // In the cockpit the gun follows the pilot's eye, so where you look is
  // where you shoot. In chase view it fires straight down the hull. `_aim`
  // was taken for the frame by takeAim.

  // It HITS along the line of sight, starting clear of her own nose, and is
  // DRAWN from the mouth of the barrel. The same bargain as the beam's.
  _v.copy(_sightFrom);
  if (S.view === 'cockpit') _v.addScaledVector(_aim, GUN.muzzleStandoff);
  onHull(GUN.muzzle, _mouth);
  spawnSlug(_v.x, _v.y, _v.z, _aim, _mouth);
  burst('muzzle', _mouth, { colour: GUN.laser.colour, dir: _aim, vel: _way.copy(shipFwd).multiplyScalar(speed / FX.keepsWay) });
  emit('gun:fire', { x: _mouth.x, y: _mouth.y, z: _mouth.z, level: S.gunLevel, jammed: leg.gunDown > 0 });
}

/* ============================================================
   SPAWNING
   ============================================================ */

/**
 * Keep the atmosphere around her stocked with ore.
 *
 * ORE IS EVERYWHERE, not in a corridor. She can go anywhere, so a field that
 * only seeded itself ahead of the nose would punish the one thing free flight
 * is for: leaving the straight line to go and get something. Chunks are laid
 * down all around her instead, out to `ROCKS.fieldRadius`, so turning off at
 * an angle finds fresh ore rather than empty sky.
 *
 * They arrive in POCKETS of a single ore. An even scatter of every type would
 * make one direction as good as any other, and then there is nothing to
 * choose; a pocket of aetherite off the port bow is a reason to go there.
 */
function streamOre(dt) {
  // Thick where few pilots go: in drifter country, and down in the deep.
  const rich = leg.danger > 0.5 || heightOf(shipPos) < DEEP.ore;
  const F = rich ? ROCKS.rich : ROCKS;
  if (rocks.length >= F.maxLive) return;
  leg.rockTimer -= rich ? dt * F.hurry : dt;
  if (leg.rockTimer > 0) return;

  /*
   * Ore comes in POCKETS, and a pocket is a place.
   *
   * Scattering chunks evenly through the sky sounds like an open world and
   * plays like an empty one: spread thinly over a sphere a couple of hundred
   * units across, the odds of any one of them passing close enough to shoot
   * are almost nil, and a leg can be flown end to end without mining a thing.
   *
   * So the field lays down CLUMPS. A pocket centre is chosen out ahead of her,
   * off to one side or the other, and a handful of chunks of one ore go down
   * around it. That gives a clump you can see from a distance, tell the type
   * of by its colour, and decide whether it is worth turning for, which is
   * the whole point of being able to turn.
   */
  if (leg.pocketLeft <= 0) {
    leg.pocketLeft = F.pocketMin +
      ((Math.random() * (F.pocketMax - F.pocketMin + 1)) | 0);

    // Out in front, but off the nose by up to `pocketSpreadAngle`, so most
    // pockets are a short detour rather than something she flies through
    // without steering.
    const yaw = (Math.random() - 0.5) * 2 * ROCKS.pocketSpreadAngle;
    const pitch = (Math.random() - 0.5) * ROCKS.pocketSpreadAngle;
    const dist = ROCKS.fieldNear + Math.random() * (ROCKS.fieldRadius - ROCKS.fieldNear);
    leg.pocketAt.copy(shipPos)
      .addScaledVector(shipFwd, Math.cos(yaw) * dist)
      .addScaledVector(shipRight, Math.sin(yaw) * dist)
      .addScaledVector(shipUp, Math.sin(pitch) * dist);
    // What it is depends on where it is. See `oreAt`.
    leg.pocketOre = oreAt(leg.pocketAt, Math.random());
  }
  /*
   * THE WHOLE POCKET GOES DOWN AT ONCE. It used to be laid a chunk at a time,
   * a second or so apart, which was fine when a new chunk came every second.
   * With ore scarce the gaps are several seconds, and at full ahead she had
   * flown clean past a pocket's centre before its second chunk arrived, so
   * the rest of it was seeded astern of her where nobody would ever find it.
   * Now a pocket is there, whole, when she first sees it, and the wait is
   * between one pocket and the next.
   */
  while (leg.pocketLeft > 0 && rocks.length < F.maxLive) {
    leg.pocketLeft--;
    _v.copy(leg.pocketAt).set(
      leg.pocketAt.x + (Math.random() - 0.5) * ROCKS.pocketSpread,
      leg.pocketAt.y + (Math.random() - 0.5) * ROCKS.pocketSpread,
      leg.pocketAt.z + (Math.random() - 0.5) * ROCKS.pocketSpread
    );
    const rock = spawnRock(_v.x, _v.y, _v.z, leg.pocketOre);
    rock.userData.grow = 0;
    rock.scale.setScalar(0.001);
  }
  leg.pocketLeft = 0;
  leg.rockTimer = ROCKS.spawnMin + Math.random() * (ROCKS.spawnMax - ROCKS.spawnMin);
}

function scheduleWaves(dt) {
  // No wave may be launched once the dock is in reach, or the run cannot end.
  // Nothing new is launched once the dock is close. A wave that arrives with
  // her would be spawning hostiles into the berth she is about to moor in.
  if (leg.active || leg.nearGap <= LEG.noWavesWithin) return;

  const before = leg.countdown;
  // Slowly in open sky and quickly in drifter country. Once they have been
  // called in at the top of the screen they are coming, wherever she turns.
  leg.countdown -= before <= LEG.waveAlertAt ? dt
    : dt * (LEG.quietRate + (LEG.wildRate - LEG.quietRate) * leg.danger);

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
/** Scratch for where a burst is, or which way it goes. */
const _back = new THREE.Vector3();
const _way = new THREE.Vector3();

/** How a drifter was moving when it was hit, so its pieces carry on that way. */
function heading(u) {
  if (u.latched > 0) return _way.copy(shipFwd).multiplyScalar(speed);
  return _way.copy(u.dir).multiplyScalar(u.pace || 0);
}

/** Smoke behind something that is on fire, a puff at a time. */
function trail(u, dt, at) {
  u.smoke = (u.smoke || 0) - dt;
  if (u.smoke > 0) return;
  u.smoke = FX.trailEvery;
  burst('trail', at);
}

/** @returns {boolean} true if the leg ended and the frame must bail out */
function updateRocks(dt, t) {
  pulseRockDanger(t);

  for (let i = rocks.length - 1; i >= 0; i--) {
    const o = rocks[i];
    const u = o.userData;

    // A chunk of rock hanging in an atmosphere does not go anywhere. It only
    // turns, and she flies past it. Everything below is about her, not it.
    o.rotation.x += u.spin.x * dt;
    o.rotation.y += u.spin.y * dt;
    if (u.grow < 1 && !u.cut) {
      u.grow = Math.min(1, u.grow + dt / ROCKS.growIn);
      o.scale.setScalar(Math.max(0.001, u.size * u.grow * (2 - u.grow)));
    }

    _rel.copy(o.position).sub(shipPos);
    const range = _rel.length();

    // Out of the world she is in. Dropped in ANY direction, because there is
    // no longer a behind for things to fall off the back of.
    if (range > ROCKS.cullRadius) {
      // Left behind and not used up, so a mother lode has it again when she is back.
      u.behind = true;
      despawn(o); rocks.splice(i, 1);
      continue;
    }

    // A chunk she is actually going to hit lights up. Judged on where she
    // will be rather than where she is: near enough, in front of her, and
    // close to the line she is flying.
    const closing = _rel.dot(shipFwd);
    const offLine = Math.sqrt(Math.max(0, range * range - closing * closing));
    const onLine = closing > 0 && closing < ROCKS.warnRange && offLine < u.warnR;
    if (!u.heart) setRockDanger(o, onLine);

    if (onLine && !u.heart && !leg.rockWarned) {
      leg.rockWarned = true;
      emit('rock:near', { ore: u.ore, pos: o.position.clone() });
    }

    if (u.heart && range < u.hitR) {
      // The great rock of a mother lode does not break up on her bow. It
      // throws her off, with a clang and no harm done.
      if (range > 1e-3) shipPos.addScaledVector(_rel, -(u.hitR - range) / range);
      if (leg.rockGrace > 0) continue;
      leg.rockGrace = ROCKS.crashGrace;
      _hitPos.copy(shipPos).addScaledVector(_rel, SHIP.hitRadius / Math.max(range, 1e-3));
      burst('rockHit', _hitPos, { colour: ORE[u.ore].col, stone: FX.dust[u.ore], dir: _back.copy(_rel).negate().normalize() });
      emit('rock:crash', { ore: u.ore, pos: _hitPos.clone(), damaged: false });
      continue;
    }

    if (range < u.hitR) {
      const bites = leg.rockGrace <= 0;
      _hitPos.copy(o.position);
      burst('rockCrash', o.position, { colour: ORE[u.ore].col, stone: FX.dust[u.ore], size: u.size / FX.rockSize });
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
function updateFoes(dt, t) {
  for (let i = foes.length - 1; i >= 0; i--) {
    const o = foes[i];
    const u = o.userData;
    const cfg = FOES[u.kind];

    if (u.wreck) {
      // A barge with no engines left. Down into the cloud, slowly at first,
      // rolling over as it goes, and still carrying the way it had on.
      const B = FOES.barge;
      u.sink += B.sinkGravity * dt;
      o.position.addScaledVector(u.dir, B.speed * B.crippled * dt);
      o.position.y -= u.sink * dt;
      trail(u, dt, _back.copy(o.position).addScaledVector(u.dir, Math.sin(u.sink * 9) * FX.bargeBangReach * 0.7));
      o.rotateZ(B.wreckRoll * dt);
      o.rotateX(-B.wreckPitch * dt);
      if (u.baseY - o.position.y > B.wreckDrop || o.position.distanceTo(shipPos) > FOES.cullRadius) {
        despawn(o); foes.splice(i, 1);
      }
      continue;
    }

    if (u.fleeing) {
      // Away from her, whichever way that is, and up. Dropped once it is out
      // of the world she can see rather than once it is behind her, because
      // there is no behind any more.
      _rel.copy(o.position).sub(shipPos);
      if (_rel.lengthSq() < 1e-6) _rel.copy(shipFwd).negate();
      _rel.normalize();
      o.position.addScaledVector(_rel, FOES.fleeSpeed * dt);
      o.position.addScaledVector(shipUp, FOES.fleeRise * dt);
      o.rotation.z += dt * FOES.fleeSpin;
      if (o.position.distanceTo(shipPos) > FOES.cullRadius) {
        despawn(o); foes.splice(i, 1);
      }
      continue;
    }

    // A grabber on the hull is its own little scene and skips everything else.
    if (u.latched > 0) {
      if (updateLatched(o, dt)) return true;
      continue;
    }

    if (u.kind === 'barge') {
      if (updateBarge(o, dt, t)) return true;
      continue;
    }

    _prev.copy(o.position);

    /*
     * It flies its own heading and TURNS toward her at a limited rate.
     *
     * Not straight at her. A thing that simply moves along the bearing to the
     * ship every frame is a homing missile: it cannot be dodged, only
     * outrun, and measured that way it latched on nine times out of ten and
     * rammed her constantly. Giving it a heading it has to steer means a hard
     * turn genuinely throws it wide and it has to come round again, which is
     * the whole reason to have a helm.
     */
    _rel.copy(shipPos).sub(o.position);
    const range = _rel.length();
    if (range > 1e-4) _rel.divideScalar(range);

    /*
     * A STINGER BREAKS OFF. It does not fly into her.
     *
     * Inside its own firing range a stinger used to hold its fire and keep
     * coming, and since it is steering for the ship that meant it rammed,
     * for the heaviest blow in the game. Now, once it is close and not in the
     * middle of a shot, it swings wide and goes by, and has to come about
     * before it can do anything else. The way out is chosen when it breaks
     * and then held: across her beam to whichever side it is already on, and
     * a little up, so it clears the bag rather than the keel.
     */
    let turn = cfg.track;
    if (u.kind === 'stinger') {
      /*
       * AND ONE THAT HAS BEEN LEFT BEHIND GIVES UP.
       *
       * It used to end its run by ramming her, which at least ended it. Now
       * that it goes by instead, a stinger she has outrun would trail along
       * astern for most of a minute, too slow to catch her and too close to
       * be dropped, holding the wave open the whole time with nothing in it
       * left to fight. Once it has made a pass and she has put this much sky
       * between them with it on her tail, it turns for home and the wave can
       * clear. `_rel` runs from it to her, so along her heading means astern.
       */
      if (u.passes > 0 && range > cfg.giveUpRange && _rel.dot(shipFwd) > 0) {
        u.fleeing = true;
        leg.alive--;
        emit('foe:escape', { kind: u.kind });
        if (leg.alive <= 0) waveCleared();
        continue;
      }
      if (u.breaking > 0) {
        u.breaking -= dt;
      } else if (u.aiming <= 0 && range < cfg.breakRange) {
        u.breaking = cfg.breakSeconds;
        u.passes++;
        const side = _v.copy(o.position).sub(shipPos).dot(shipRight) >= 0 ? 1 : -1;
        u.breakDir.copy(_rel).multiplyScalar(0.3)
          .addScaledVector(shipRight, side)
          .addScaledVector(shipUp, 0.45)
          .normalize();
      }
      if (u.breaking > 0) {
        _rel.copy(u.breakDir);
        turn = cfg.track * cfg.breakTurn;
      }
    }
    u.dir.lerp(_rel, Math.min(1, turn * dt)).normalize();

    const close = Math.max(speed * cfg.closeSpeed, cfg.minClose || 0);
    o.position.addScaledVector(u.dir, close * dt);
    u.pace = close;

    if (u.kind === 'grabber') {
      // It weaves across her line on the way in rather than coming straight
      // down the barrel, which is why it survives the approach at all. The
      // weave is across her beam, and it shrinks once the thing commits.
      const G = FOES.grabber;
      const committed = range < G.commitRange;
      const amp = G.weaveAmp * (committed ? G.weaveCloseScale : 1);
      o.position.addScaledVector(shipRight, Math.cos(t * G.weaveRate + u.phase) * amp * dt);
    }

    // The gentle wallow everything out here flies with.
    o.position.addScaledVector(shipUp, Math.sin(t * FOES.bobRate + u.phase) * FOES.bobAmp * dt);
    o.rotation.z += dt * cfg.spin;

    /*
     * Point it the way it is going, so a drifter has a nose.
     *
     * THE MARK IS ASTERN OF IT, NOT AHEAD. `lookAt` turns an object's plus z
     * toward the mark, and every hostile is built nose to minus z. Looking at
     * a point ahead therefore flew them all tail first: engine bells and
     * flames leading, and the eye that lights before a shot, which is the
     * one warning a bolt gives, on the end facing away from her. The same
     * for a grabber, whose claws are the whole of how it is told apart and
     * were trailing behind it.
     */
    _v.copy(o.position).sub(u.dir);
    o.lookAt(_v);

    if (u.kind === 'stinger') stingerGun(o, u, dt);

    if (sweptHitShip(_prev, o.position, SHIP.hitRadius + u.r)) {
      if (u.kind === 'grabber') {
        // It does not steal on contact any more. It grabs hold, and for one
        // second the player can shoot it off. That second is the whole point.
        // The shell that got it here opens to grab, so it is soft now: the
        // approach armour never carries into the window it is meant to create.
        u.latched = FOES.grabber.latchSeconds;
        u.hp = Math.min(u.hp, FOES.grabber.latchHp);
        u.latchAngle = Math.random() * Math.PI * 2;
        setGrabberLatched(o, true);
        emit('grabber:latch', {
          pos: o.position.clone(),
          seconds: FOES.grabber.latchSeconds
        });
        continue;
      }

      const pos = o.position.clone();
      _hitPos.copy(o.position);
      burst('ram', _back.copy(o.position).lerp(shipPos, 0.5));
      burst('foeDie', o.position, { vel: heading(u) });
      despawn(o); foes.splice(i, 1);
      leg.alive--;
      emit('foe:die', { kind: u.kind, pos });

      // One blow at a time. See SHIP.hitGrace.
      if (leg.hitGrace <= 0) {
        leg.hitGrace = SHIP.hitGrace;
        if (damage(FOES.stinger.ramDamage, 'ram', _hitPos)) return true;
      }
      if (leg.alive <= 0) waveCleared();
      continue;
    }

    // Lost her. In an open sky that means it has fallen a long way behind or
    // been left standing, not that it crossed a line.
    if (o.position.distanceTo(shipPos) > FOES.cullRadius) {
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
 *   1. It is fired from far enough away to leave time to react. Inside
 *      `fireFromRange` a stinger holds fire and closes instead.
 *   0. Its nose is ON her. The gun points where the ship flies, so one that
 *      has been flown past has to come about before it can shoot at all.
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

  if (u.aiming > 0) {
    // Once it has committed it fires, wherever the nose has ended up by then.
    // Cancelling would make charging straight at a stinger the safest thing in
    // the game, and it is also what lets a hard turn beat a shot: the bolt
    // still goes, it just goes where the drifter was pointing.
    u.aiming -= dt;
    if (u.aiming > 0) return;
    u.aiming = 0;
    setFoeAiming(o, false);
    // Scattered, so a shot can miss a ship that did nothing. See `spread`.
    spawnBolt(o, u.dir, S_.spread);
    burst('muzzle', _back.copy(o.position).addScaledVector(u.dir, 2), { colour: FOES.bolt.colour, dir: u.dir, size: 2 });
    emit('bolt:fire', { kind: 'stinger', pos: o.position.clone() });
    u.cool = S_.fireCoolMin + Math.random() * (S_.fireCoolMax - S_.fireCoolMin);
    return;
  }

  u.cool -= dt;
  if (u.cool > 0) return;

  /*
   * It may only start a shot when its nose is ACTUALLY ON HER, and from far
   * enough out to be dodged.
   *
   * The gun points where the ship flies. So a drifter that has been flown past
   * has to come about before it can do anything at all, and the time that
   * takes is the time she has to get away. Crossing its bow is now an evasion
   * in itself, which is the whole reason to be able to steer.
   *
   * The range test used to read `o.position.z < -48`, which was a distance
   * back when the ship sat at the origin. Out in an open sky it is a world
   * coordinate: fifty units down the axis and it was true of every hostile
   * alive, so the rule against point blank shots had quietly stopped existing.
   */
  _rel.copy(shipPos).sub(o.position);
  const range = _rel.length();
  if (range < S_.fireFromRange) return;
  // Not while it is swinging wide, or it would shoot on its way past.
  if (u.breaking > 0) return;

  _rel.divideScalar(range);
  if (u.dir.dot(_rel) < Math.cos(S_.aimCone)) return;
  // And only from where she can see it coming. `_rel` runs from the stinger
  // to the ship, so its reverse is where the stinger lies from her.
  if (-_rel.dot(shipFwd) < S_.seenFrom) return;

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
  // Clinging just off the nose, in HER frame, so it stays there through every
  // turn she makes trying to shake it.
  o.position.copy(shipPos)
    .addScaledVector(shipFwd, -G.latchZ)
    .addScaledVector(shipRight, Math.cos(u.latchAngle) * G.latchRadius)
    .addScaledVector(shipUp, Math.sin(u.latchAngle) * G.latchRadius);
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
 * The barge. See FOES.barge for what it is for.
 *
 * It holds a course of its own across the sky, slower with every engine it
 * loses and heeling toward the side that lost one. It shoots at a ship that
 * is inside its gun's reach and can see the shot coming, and it is solid:
 * flying into it costs her plates. It never chases, so it cannot corner
 * anybody, and a pilot who leaves it far enough astern has seen the last of
 * it.
 *
 * @param {THREE.Group} o
 * @param {number} dt @param {number} t
 * @returns {boolean} true if the leg ended
 */
function updateBarge(o, dt, t) {
  const u = o.userData;
  const B = FOES.barge;

  _rel.copy(shipPos).sub(o.position);
  const range = _rel.length();

  // Left behind. Going after it was always her choice, and so is not.
  if (range > B.giveUpRange) {
    u.fleeing = true;
    u.aiming = 0;
    setFoeAiming(o, false);
    leg.boss = null;
    leg.bossReady = false;
    leg.alive--;
    emit('foe:escape', { kind: 'barge' });
    if (leg.alive <= 0) waveCleared();
    return false;
  }

  // On its way, at whatever its engines still give it, with a slow heave.
  const pace = B.speed * (B.crippled + (1 - B.crippled) * u.podsLeft / u.pods.length);
  o.position.addScaledVector(u.dir, pace * dt);
  o.position.y = u.baseY + Math.sin(t * B.heaveRate + u.phase) * B.heave;

  // Nose down its course. `lookAt` points an object's BACK at the mark, so
  // the mark is astern of it.
  _v.copy(o.position).sub(u.dir);
  o.lookAt(_v);
  // And over toward whichever quarter has lost its engine.
  let heel = 0;
  for (let k = 0; k < u.pods.length; k++) if (u.pods[k].hp <= 0) heel -= u.pods[k].side;
  u.list += (heel * B.list - u.list) * Math.min(1, B.listRate * dt);
  o.rotateZ(u.list);

  // Where its engines, its plating and its gun are in the world this frame,
  // worked out once so every slug can be tested against them without
  // walking the scene graph again.
  o.updateMatrixWorld();
  for (let k = 0; k < u.pods.length; k++) u.pods[k].pos.copy(u.pods[k].at).applyMatrix4(o.matrixWorld);
  for (let k = 0; k < u.armour.length; k++) u.armour[k].pos.copy(u.armour[k].at).applyMatrix4(o.matrixWorld);
  u.muzzle.position.copy(u.gunAt).applyMatrix4(o.matrixWorld);

  // The bar at the top only names it once it is close enough to see. Any
  // earlier and it is pointing the player at a wall of cloud.
  if (!leg.bossReady && range < B.sightRange) leg.bossReady = true;
  pulseBargeWeak(t, u.hp / u.hpMax, u.road);

  // It is a great deal of iron, and she can fly into it.
  if (leg.hitGrace <= 0) {
    const reach = SHIP.hitRadius;
    for (let k = 0; k < u.armour.length; k++) {
      const a = u.armour[k];
      if (a.pos.distanceToSquared(shipPos) >= (a.r + reach) * (a.r + reach)) continue;
      leg.hitGrace = SHIP.hitGrace;
      _hitPos.copy(a.pos);
      burst('ram', _back.copy(a.pos).sub(shipPos).setLength(reach).add(shipPos));
      if (damage(B.ramDamage, 'ram', _hitPos)) return true;
      break;
    }
  }

  // A salvo is announced, like every other shot in the game: the eye of the
  // gun lights, the mark round the barge turns, and there is the sound.
  if (u.aiming > 0) {
    u.aiming -= dt;
    if (u.aiming > 0) return false;
    u.aiming = 0;
    setFoeAiming(o, false);
    // Aimed as it goes, not as the eye lit, so moving is what saves her.
    _v.copy(shipPos).sub(u.muzzle.position).normalize();
    for (let s = 0; s < B.salvo; s++) spawnBolt(u.muzzle, _v, B.salvoSpread);
    emit('bolt:fire', { kind: 'barge', pos: u.muzzle.position.clone() });
    u.cool = B.fireCoolMin + Math.random() * (B.fireCoolMax - B.fireCoolMin);
    return false;
  }

  u.cool -= dt;
  if (u.cool > 0) return false;
  // Only at something inside its reach, far enough off for the shot to be
  // dodged, and where she can see it coming. `_rel` runs from the barge to
  // her, so its reverse is where the barge lies from her.
  if (range > B.gunRange || range < B.fireFromRange) return false;
  if (-_rel.dot(shipFwd) < B.seenFrom * range) return false;

  u.aiming = B.aimSeconds;
  setFoeAiming(o, true);
  emit('foe:aim', { kind: 'barge', pos: o.position.clone(), seconds: B.aimSeconds });
  return false;
}

/**
 * Some of a barge's cargo goes over the side: the next chunks off the heap,
 * left hanging in the sky below and astern of it for whoever wants them.
 * @param {THREE.Group} f the barge
 * @param {number} n how many chunks
 */
function spillCargo(f, n) {
  const B = FOES.barge;
  const u = f.userData;
  for (let k = 0; k < n; k++) {
    const ore = takeBargeCargo(f);
    if (!ore) return;
    spawnRock(
      f.position.x - u.dir.x * B.dropAstern + (Math.random() - 0.5) * B.dropSpread,
      f.position.y - B.dropBelow + (Math.random() - 0.5) * B.dropSpread * 0.5,
      f.position.z - u.dir.z * B.dropAstern + (Math.random() - 0.5) * B.dropSpread,
      ore
    );
  }
}

/**
 * A slug has reached a barge.
 *
 * On the plating it clangs and that is all. On an engine it counts, and the
 * engine that has had enough goes out: the barge slows, heels, and gives up
 * some of what it is carrying. The last engine is the end of it.
 *
 * @param {number} j index into foes
 * @param {number} k which engine, or -1 for the plating
 * @param {THREE.Vector3} at where the slug was
 */
function hitBarge(j, k, at) {
  const f = foes[j];
  const u = f.userData;
  const B = FOES.barge;

  if (k < 0) {
    // Armour. No damage, but it has to make a noise or it reads as a bug.
    burst('clang', at, { dir: _back.copy(shipPos).sub(at).normalize() });
    emit('foe:hit', { kind: 'barge', pos: at.clone(), hp: u.hp, blocked: true });
    return;
  }

  const pod = u.pods[k];
  pod.hp--;
  u.hp--;
  burst('foeHit', at, { dir: _back.copy(shipPos).sub(at).normalize(), size: 1.3 });
  emit('foe:hit', { kind: 'barge', pos: at.clone(), hp: u.hp, blocked: false });
  if (pod.hp > 0) return;

  u.podsLeft--;
  killBargePod(f, k);
  burst('podDie', pod.pos);

  if (u.podsLeft > 0) {
    spillCargo(f, B.cargoPerPod);
    emit('barge:pod', { pos: pod.pos.clone(), left: u.podsLeft });
    return;
  }

  // The last of them. Everything still in the hopper comes out, and the
  // barge itself goes down into the cloud. See the wreck in `updateFoes`.
  // One bang after another down the length of her, and not all of her at once.
  for (const [delay, along, size] of FX.bargeBangs) {
    burst('bargeDie', _back.copy(f.position).addScaledVector(u.dir, along * FX.bargeBangReach), { delay, size });
  }
  spillCargo(f, u.cargo);
  emit('foe:die', { kind: 'barge', pos: f.position.clone() });
  S.stats.hostilesDowned++;
  leg.downed++;

  u.aiming = 0;
  setFoeAiming(f, false);
  u.fleeing = true;
  u.wreck = true;
  u.sink = 0;
  u.baseY = f.position.y;
  leg.boss = null;
  leg.bossReady = false;
  leg.alive--;
  if (leg.alive <= 0) waveCleared();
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

    const from = u.travelled;
    u.prev.copy(u.at);
    u.at.addScaledVector(u.dir, step);
    u.travelled += step;
    drawSlug(o, from);

    // Range limited rather than plane limited, because a slug fired sideways
    // out of the cockpit would otherwise live forever.
    if (u.travelled > GUN.slugRange) {
      despawn(o); slugs.splice(i, 1);
      continue;
    }

    // Whatever the slug reached FIRST along the segment wins, chunk or
    // hostile, so a chunk only shields a hostile when it really is in front
    // of it. The chunk has to be HIT: the stone as drawn and the width of a
    // slug, with none of the old slack that grew with range.
    let hitRock = -1, hitRockT = 2;
    for (let j = rocks.length - 1; j >= 0; j--) {
      const r = rocks[j];
      const rad = r.scale.x * GUN.slugRockGrip + GUN.slugRockPad;
      if (segDistSq(u.prev, u.at, r.position) < rad * rad && segT < hitRockT) {
        hitRockT = segT;
        hitRock = j;
      }
    }

    // `hitPod` is which of a barge's engines the slug found, or -1.
    let hitFoe = -1, hitFoeT = 2, hitPod = -1;
    for (let j = foes.length - 1; j >= 0; j--) {
      const f = foes[j];
      const fu = f.userData;
      if (fu.fleeing) continue;

      if (fu.kind === 'barge') {
        // The engines are the only thing worth hitting. Anywhere else the
        // slug clangs off the plating and dies, which is how the lesson
        // lands. Whichever it reached first, so the far engine cannot be
        // shot through the hull, and an engine that is already out is a hole.
        const weak = GUN.slugWeakRadius * GUN.slugWeakRadius;
        for (let k = 0; k < fu.pods.length; k++) {
          if (fu.pods[k].hp <= 0) continue;
          if (segDistSq(u.prev, u.at, fu.pods[k].pos) < weak && segT < hitFoeT) {
            hitFoeT = segT; hitFoe = j; hitPod = k;
          }
        }
        for (let k = 0; k < fu.armour.length; k++) {
          const a = fu.armour[k];
          if (segDistSq(u.prev, u.at, a.pos) < a.r * a.r && segT < hitFoeT) {
            hitFoeT = segT; hitFoe = j; hitPod = -1;
          }
        }
        continue;
      }

      if (segDistSq(u.prev, u.at, f.position) < GUN.slugFoeRadius * GUN.slugFoeRadius) {
        if (segT < hitFoeT) { hitFoeT = segT; hitFoe = j; hitPod = -1; }
      }
    }

    if (hitRock >= 0 && hitRockT <= hitFoeT) {
      shootRock(hitRock);
      despawn(o); slugs.splice(i, 1);
      continue;
    }

    if (hitFoe >= 0) {
      hitHostile(hitFoe, hitPod, u.at);
      despawn(o); slugs.splice(i, 1);
    }
  }
}

/**
 * Land a slug on a hostile.
 * @param {number} j index into foes
 * @param {number} pod which engine it found, if this is a barge, or -1
 * @param {THREE.Vector3} at where the slug was
 */
function hitHostile(j, pod, at) {
  const f = foes[j];
  const u = f.userData;

  if (u.kind === 'barge') { hitBarge(j, pod, at); return; }

  u.hp--;
  burst('foeHit', at, { dir: _back.copy(shipPos).sub(at).normalize() });
  emit('foe:hit', { kind: u.kind, pos: at.clone(), hp: u.hp, blocked: false });

  if (u.hp > 0) return;

  const pos = f.position.clone();
  burst('foeDie', f.position, { vel: heading(u) });

  // Shot off the hull with nothing to show for it. This is the save, and it
  // deserves its own event so it can be celebrated properly.
  if (u.latched > 0) emit('grabber:shakeoff', { pos });

  emit('foe:die', { kind: u.kind, pos });
  S.stats.hostilesDowned++;
  leg.downed++;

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

    u.travelled += step;
    if (u.travelled > FOES.bolt.range) {
      despawn(o); bolts.splice(i, 1);
      continue;
    }

    // A bolt covers three units in a bad frame, so it is tested against the
    // line it flew rather than the point it landed on.
    if (sweptHitShip(u.prev, o.position, SHIP.hitRadius + FOES.bolt.hitRadius)) {
      _hitPos.copy(o.position);
      burst('boltHit', o.position, { colour: FOES.bolt.colour });
      despawn(o); bolts.splice(i, 1);
      // One blow at a time. A bolt that arrives inside the grace of the last
      // is spent on the hull for nothing. See SHIP.hitGrace.
      if (leg.hitGrace > 0) continue;
      leg.hitGrace = SHIP.hitGrace;
      if (damage(FOES.bolt.damage, 'bolt', _hitPos)) return true;
    }
  }
  return false;
}

/**
 * A slug has hit a chunk of ore.
 *
 * THE GUN BREAKS ORE, IT DOES NOT MINE IT. A few slugs and the chunk is
 * rubble, all of it, and none of it comes aboard. That is what the gun is for
 * where ore is concerned: clearing a chunk off her line. Getting anything out
 * of one is the beam's job.
 *
 * @param {number} j index into `rocks`
 */
function shootRock(j) {
  const rock = rocks[j];
  const u = rock.userData;
  u.hp--;
  // Off the near face of it, where the slug went in.
  _back.copy(shipPos).sub(rock.position).normalize();
  const near = _hitPos.copy(rock.position).addScaledVector(_back, u.size * 0.85);
  if (u.hp > 0) burst('rockHit', near, { colour: ORE[u.ore].col, stone: FX.dust[u.ore], dir: _back });
  else burst('rockBreak', rock.position, { colour: ORE[u.ore].col, stone: FX.dust[u.ore], size: u.size / FX.rockSize });

  if (u.hp > 0) {
    spawnShards(rock.position, u.ore, u.size, ROCKS.shards.perBreak, 0);
    emit('rock:chip', { ore: u.ore, pos: rock.position.clone() });
    return;
  }

  spawnShards(rock.position, u.ore, u.size, ROCKS.shards.atEnd, 0);
  emit('rock:shatter', { ore: u.ore, pos: rock.position.clone() });
  despawn(rock); rocks.splice(j, 1);
}

/**
 * The pieces of broken chunk. Rubble tumbles off and shrinks to nothing; ore
 * hangs for a moment and then comes home to the ship.
 * @param {number} dt
 */
function updateShards(dt) {
  const R = ROCKS.shards;
  const drag = Math.pow(R.drag, dt);
  for (let i = shards.length - 1; i >= 0; i--) {
    const o = shards[i];
    const u = o.userData;
    u.life += dt;
    o.rotation.x += u.spin.x * dt;
    o.rotation.y += u.spin.y * dt;
    o.rotation.z += u.spin.z * dt;

    if (u.home && u.life > R.homeAfter) {
      // Closing on her faster the longer it has been at it, so it arrives
      // however fast she is going rather than trailing along behind.
      const pull = 1 - Math.exp(-R.homeRate * (u.life - R.homeAfter + 0.4) * dt * 4);
      o.position.lerp(shipPos, Math.min(1, pull));
      const left = o.position.distanceTo(shipPos);
      o.scale.setScalar(u.size * Math.min(1, 0.35 + left / 14));
      if (left < R.homeWithin || u.life > R.homeAfter + 3) { despawn(o); shards.splice(i, 1); }
      continue;
    }

    o.position.addScaledVector(u.vel, dt);
    u.vel.multiplyScalar(drag);
    if (!u.home) {
      const gone = u.life / u.ttl;
      if (gone >= 1) { despawn(o); shards.splice(i, 1); continue; }
      o.scale.setScalar(u.size * (1 - gone * gone));
    }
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
 * The ship is a sphere at a point, and the hazard is the SEGMENT it covered
 * this frame rather than the spot it happened to land on, which is what stops
 * a fast bolt stepping straight over her between two frames.
 *
 * This used to clip the hazard's path to a slab of z either side of her and
 * then measure in two dimensions, because she could only ever be somewhere
 * along one axis and the slab made the test cheap. She can be anywhere now,
 * and pointing anywhere, so an axis aligned box around her is meaningless.
 * A sphere has no orientation to be wrong about, and it is both simpler and
 * cheaper than the thing it replaces.
 *
 * @param {THREE.Vector3} prev where it was
 * @param {THREE.Vector3} pos  where it is
 * @param {number} rad combined radius of the ship and the hazard
 * @returns {boolean}
 */
export function sweptHitShip(prev, pos, rad) {
  return segDistSq(prev, pos, shipPos) < rad * rad;
}

/* ============================================================
   INTERACTIONS
   ============================================================ */

/** A chunk the beam has finished with. */
function broken(rock) {
  const u = rock.userData;
  burst('rockBreak', rock.position, { colour: ORE[u.ore].col, stone: FX.dust[u.ore], size: u.size / FX.rockSize });
}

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
    broken(rock);
    emit('rock:mine', { ore: key, amount: got, pos: rock.position.clone() });
  } else {
    broken(rock);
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
