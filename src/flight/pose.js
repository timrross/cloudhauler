/**
 * Where the ship is, and which way she is pointing.
 *
 * THE WORLD IS THE WORLD. Ore, drifters, bolts and the dock all sit at fixed
 * coordinates in a gas giant's atmosphere and stay exactly where they were
 * put. The ship moves through them. That is the opposite of how this game
 * began, when the ship was nailed to the origin and the sky was dragged past
 * it, and the swap is what makes an open atmosphere possible at all:
 *
 *   - A place stays a place. The dock does not drift because you took a long
 *     way round to reach it.
 *   - Nothing has to be told what the ship did. Under the old model every
 *     rock, every bolt and every particle had to be turned and shifted by the
 *     inverse of her motion, and each kind of thing needed a different rule
 *     about which half of it to take. In world space none of those cases
 *     exist: a thing has a position, she has a position, and that is all.
 *   - The transform is free. One group moves, the graphics card does the rest,
 *     instead of the processor rewriting a thousand coordinates a frame.
 *
 * This module is a LEAF. It imports nothing but three, so the camera, the
 * hull, the sky, the dock and the flight simulation can all read the pose
 * without any of them having to import each other.
 */

import * as THREE from 'three';

/** Her position in the atmosphere, in units. @type {THREE.Vector3} */
export const shipPos = new THREE.Vector3();

/** Which way she is pointing. @type {THREE.Quaternion} */
export const shipQuat = new THREE.Quaternion();

/**
 * The way the nose points, in world space, kept in step with `shipQuat`.
 * Read every frame by spawning, by the gun and by the camera, so it is worked
 * out once when the pose changes rather than by everyone who wants it.
 * @type {THREE.Vector3}
 */
export const shipFwd = new THREE.Vector3(0, 0, -1);

/** Her up, for the camera and for placing a chase seat above the bag. */
export const shipUp = new THREE.Vector3(0, 1, 0);

/** Her right, for spawning off the beam. */
export const shipRight = new THREE.Vector3(1, 0, 0);

const _q = new THREE.Quaternion();
const _e = new THREE.Euler(0, 0, 0, 'YXZ');
const FWD = new THREE.Vector3(0, 0, -1);
const UP = new THREE.Vector3(0, 1, 0);
const RIGHT = new THREE.Vector3(1, 0, 0);

/** Recompute the axes the rest of the game steers and spawns by. */
function refresh() {
  shipFwd.copy(FWD).applyQuaternion(shipQuat);
  shipUp.copy(UP).applyQuaternion(shipQuat);
  shipRight.copy(RIGHT).applyQuaternion(shipQuat);
}

/**
 * Put her back at the buoy, level and facing down the axis. Called on cast off.
 */
export function resetPose() {
  shipPos.set(0, 0, 0);
  shipQuat.identity();
  refresh();
}

/**
 * Swing the nose.
 *
 * Applied in her OWN frame rather than the world's, which is what makes this
 * flying rather than pointing: pitch is always about the wing line she
 * currently has, so a nose up while banked comes round the way a pilot
 * expects instead of lurching back toward some absolute vertical.
 *
 * @param {number} dYaw radians, positive swings the nose to port
 * @param {number} dPitch radians, positive lifts the nose
 */
export function turnShip(dYaw, dPitch) {
  if (!dYaw && !dPitch) return;
  _e.set(dPitch, dYaw, 0, 'YXZ');
  _q.setFromEuler(_e);
  shipQuat.multiply(_q).normalize();
  refresh();
}

/**
 * Send her along her nose.
 * @param {number} distance units this frame, negative for astern
 */
export function advanceShip(distance) {
  if (!distance) return;
  shipPos.addScaledVector(shipFwd, distance);
}
