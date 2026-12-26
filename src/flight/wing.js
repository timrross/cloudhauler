/**
 * How a drifter flies: a nose it can turn, an engine behind it, and weight.
 *
 * IT KEEPS THE WAY IT HAS ON. A drifter used to be moved along its nose by a
 * share of HER speed every frame, so it went round corners like a tram and
 * its throttle was in her hand. Now it has a velocity of its own. The engine
 * pushes along the nose and nowhere else, the air takes a little off it that
 * way and a good deal more off anything sideways, and that is all there is.
 * So it swings wide out of a hard turn, runs on past what it was after, and
 * has to brake and burn to come back, because nothing here can simply say
 * where it is to be.
 *
 * Only sums, with nothing drawn and nobody shot at. What it WANTS to do is in
 * tactics.js.
 */

import * as THREE from 'three';

const _axis = new THREE.Vector3(), _want = new THREE.Vector3(), _q = new THREE.Quaternion(), _side = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

/** What a thing that flies carries about with it. `dir` is its nose and is there already. */
export function giveWings(u, along = 0) {
  u.vel = u.dir.clone().multiplyScalar(along);
  /** how it is turning: which way about, and how fast, radians a second */
  u.turning = new THREE.Vector3();
  /** how far it is over, radians, and any rolling it is doing for the fun of it */
  u.bank = 0;
  u.roll = 0;
  /** what the engine is giving, 0 to 1 flat out and more with the boost in */
  u.burn = 0;
}

/**
 * Fly it for a moment.
 *
 * Every rate here dies away as an exponential and is worked out exactly over
 * the frame, so it is the same flight at thirty frames a second as at a
 * hundred and forty four.
 *
 * @param {THREE.Vector3} at where it is. Moved.
 * @param {object} u its `vel`, `dir`, `turning`, `bank` and `burn`. Changed.
 * @param {THREE.Vector3} toward the way it wants its nose, any length
 * @param {number} burn how hard the engine is pushing, 1 flat out. Less than nothing is air brakes
 * @param {{push:number, along:number, across:number, turn:number, turnEase:number, brake:number, bank:number, bankMost:number}} W
 * @param {number} dt
 * @param {number} [hard] how much harder than usual it may turn
 */
export function flyOn(at, u, toward, burn, W, dt, hard = 1) {
  /* ---------- the nose ---------- */
  _want.copy(toward);
  const size = _want.length();
  if (size > 1e-6) {
    _want.divideScalar(size);
    const off = Math.acos(Math.max(-1, Math.min(1, u.dir.dot(_want))));
    _axis.crossVectors(u.dir, _want);
    // Dead astern there is no shorter way round. Over the top of nothing: level.
    if (_axis.lengthSq() < 1e-8) _axis.copy(Math.abs(u.dir.y) < 0.9 ? UP : _side.set(1, 0, 0)).addScaledVector(u.dir, -_axis.dot(u.dir));
    _axis.normalize().multiplyScalar(off < 1e-4 ? 0 : Math.min(W.turn * hard, off * W.turnEase * 0.45));
  } else _axis.set(0, 0, 0);
  // It has to be got turning, and then it has to be stopped.
  u.turning.lerp(_axis, 1 - Math.exp(-W.turnEase * dt));
  const rate = u.turning.length();
  if (rate > 1e-6) {
    _q.setFromAxisAngle(_axis.copy(u.turning).divideScalar(rate), rate * dt);
    u.dir.applyQuaternion(_q).normalize();
  }

  /* ---------- the way it has on ---------- */
  u.burn = burn;
  const drag = W.along + (burn < 0 ? -burn * W.brake : 0), end = burn > 0 ? W.push * burn / W.along : 0;
  const ahead = u.vel.dot(u.dir);
  _side.copy(u.vel).addScaledVector(u.dir, -ahead);
  const a = Math.exp(-drag * dt), c = Math.exp(-W.across * dt);
  // As far as it goes while its speed is changing, and not at the speed it ends on.
  at.addScaledVector(u.dir, end * dt + (ahead - end) * (1 - a) / drag).addScaledVector(_side, (1 - c) / W.across);
  u.vel.copy(_side).multiplyScalar(c).addScaledVector(u.dir, end + (ahead - end) * a);

  /* ---------- over into the turn ---------- */
  const lean = Math.max(-W.bankMost, Math.min(W.bankMost, u.turning.y * W.bank));
  u.bank += (lean - u.bank) * (1 - Math.exp(-5 * dt));
}

/**
 * Something has hit it, or it has let go of something. What it weighs is how
 * little it minds.
 * @param {object} u @param {THREE.Vector3} way a unit vector @param {number} shove @param {number} mass
 */
export function knock(u, way, shove, mass) {
  u.vel.addScaledVector(way, shove / mass);
}
